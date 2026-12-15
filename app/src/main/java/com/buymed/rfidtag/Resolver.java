package com.buymed.rfidtag;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Scan text -> tag type. Order of attempts, cheapest first:
 *  1. product id in the scanned text            (offline)
 *  2. QR code seen before                       (offline, local cache)
 *  3. another code from the same mint batch     (offline, only if enabled)
 *  4. Circa POS QR lookup, result cached        (online, needs Circa key + store)
 *  5. Buymed check API, result cached           (online fallback, needs Buymed token)
 * The tag type and the RFID unit come from Circa's tag configuration when it can be read (v1.4.0:
 * the chain's own, else the global one; cached {@link #TAG_TTL_MS}), because the packaged table
 * goes stale. Offline, or when Circa fails or refuses, the local table answers as before; after
 * a Buymed call its answer (which is per customer) is shown and a mismatch with the local table
 * is flagged.
 *
 * Stock and product details (images, pack size, unit conversions) are fetched separately by
 * {@link #fetchExtra} after the tag type is on screen, so a slow stock call never delays it.
 */
public final class Resolver {
    /** Scanning many cartons of one product in a row should not hit the stock API each time. */
    static final long STOCK_TTL_MS = 60000;
    /** A product whose details Circa does not have is not asked for again for this long. */
    static final long DETAIL_RETRY_MS = 10 * 60000;

    /** How long Circa's tag configuration of a product is reused before it is read again. */
    static final long TAG_TTL_MS = 10 * 60000;
    /** After a network failure of the tag call, scans use the local table for this long. */
    static final long TAG_DOWN_MS = 30000;

    private final ProductRepository repo;
    private final ScanCache cache;
    private final Settings settings;
    private final Map<String, CircaClient.Stock> stockCache = Collections.synchronizedMap(new Lru<String, CircaClient.Stock>(200));
    private final Map<String, CircaClient.History> historyCache = Collections.synchronizedMap(new Lru<String, CircaClient.History>(20));
    private final Map<Long, CircaClient.Detail> detailCache = Collections.synchronizedMap(new Lru<Long, CircaClient.Detail>(300));
    private final Map<Long, Long> detailMiss = Collections.synchronizedMap(new Lru<Long, Long>(300));
    private final Map<String, NextwavesClient.EpcStock> nwStockCache = Collections.synchronizedMap(new Lru<String, NextwavesClient.EpcStock>(200));
    private final Map<Long, NextwavesClient.Product> nwProducts = Collections.synchronizedMap(new Lru<Long, NextwavesClient.Product>(300));
    /** Circa products NW does not have (404), asked again after {@link #DETAIL_RETRY_MS}. */
    private final Map<Long, Long> nwMiss = Collections.synchronizedMap(new Lru<Long, Long>(300));
    /** Print run (parent QR, UID, EPC) per scanned code. */
    private final Map<String, NextwavesClient.LabelRun> runCache = Collections.synchronizedMap(new Lru<String, NextwavesClient.LabelRun>(500));
    /** GET /warehouses of this session (null = not asked yet) and when it was fetched. */
    private volatile List<NextwavesClient.Warehouse> nwWarehouses;
    private volatile long nwWarehousesAt;

    /** Effective tag configuration per "clientId/productId"; one without a tag type = Circa has none. */
    private final Map<String, CircaClient.TagConfig> tagCache = Collections.synchronizedMap(new Lru<String, CircaClient.TagConfig>(500));
    /** The key may not read tag configurations (401 / 403): not asked again until the key changes. */
    private volatile boolean tagDenied;
    /** Same for the global list only (a key limited to its chain). */
    private volatile boolean tagGlobalDenied;
    private volatile long tagDownAt;
    /** Counts saves from the tag screen, so the main screen knows its result may be outdated. */
    private volatile int tagEdits;

    /** Shown with a result when the list of products without a label could not be read at all. */
    static final String NO_TAG_LIST_MISSING = "Chưa đọc được danh sách không dán tem.";

    /** Products that get no RFID label; null = no such list (tests). */
    private final NoTagStore noTag;

    public Resolver(ProductRepository repo, ScanCache cache, Settings settings) {
        this(repo, cache, settings, null);
    }

    Resolver(ProductRepository repo, ScanCache cache, Settings settings, NoTagStore noTag) {
        this.repo = repo;
        this.cache = cache;
        this.settings = settings;
        this.noTag = noTag;
    }

    public LookupResult resolve(String raw) {
        long start = System.currentTimeMillis();
        LookupResult r = new LookupResult();
        QrParser.Parsed p = QrParser.parse(raw);
        r.input = p.text;
        r.storeLabel = settings.storeLabel();

        if (p.kind == QrParser.EMPTY) {
            return fail(r, start, "Mã quét rỗng");
        }
        if (p.kind == QrParser.CONFIG) {
            try {
                int n = settings.applyConfig(p.code);
                // A new key or warehouse: numbers fetched with the old ones must not be reused.
                clearStockCache();
                r.status = LookupResult.CONFIG;
                r.source = "QR cài đặt: đã áp dụng " + n + " mục";
                r.input = "RFIDCFG";
            } catch (Exception e) {
                fail(r, start, "QR cài đặt không hợp lệ: " + e.getMessage());
                r.input = "RFIDCFG";
            }
            r.elapsedMs = System.currentTimeMillis() - start;
            return r;
        }
        if (!repo.awaitReady(15000)) {
            return fail(r, start, "Dữ liệu local chưa tải xong, thử lại sau vài giây");
        }

        ApiClient.Response api = null;
        CircaClient.QrInfo circa = null;
        long pid;
        if (p.kind == QrParser.PRODUCT_ID) {
            pid = p.productId;
            r.source = "Product ID";
            r.byProductId = true;
        } else {
            r.code = p.code;
            if (p.thuocsi) {
                // Minted once: the label is its own parent, no lookup needed.
                r.parentQr = p.code;
                r.parentSelf = true;
            }
            pid = -1;
            ScanCache.Hit hit = cache.lookup(p.code);
            if (hit != null) {
                pid = hit.productId;
                r.sku = hit.sku;
                r.lot = hit.lot;
                r.expiry = hit.expiry;
                r.qrUnit = hit.unit;
                r.source = "Local · mã đã quét trước đó";
            }
            if (pid < 0 && settings.batchInference()) {
                pid = cache.productIdForBatch(p.code);
                r.source = "Local · suy ra từ lô in cùng máy";
            }
            if (pid < 0) {
                if (!settings.online()) {
                    return fail(r, start, "Mã QR không chứa product_id và chưa có trong cache. "
                            + "Bật tra cứu online trong Cài đặt, hoặc nhập product ID.");
                }
                String circaError = null;
                boolean offline = false;
                if (settings.canCallCirca()) {
                    // Set before the call so a failure is not labelled with a local step.
                    r.source = "Circa";
                    CircaClient.Reply<CircaClient.QrInfo> q = CircaClient.qr(CircaClient.Auth.of(settings), p.code);
                    if (q.ok) {
                        circa = q.value;
                        pid = circa.productId;
                        r.sku = circa.sku;
                        r.lot = circa.lot;
                        r.expiry = circa.expiry;
                        r.qrUnit = circa.unit;
                        r.images.addAll(circa.images);
                        cache.rememberCirca(p.code, circa);
                        // The total time is appended where the source is shown; a second figure confused operators.
                        r.source = "Circa · đã lưu cache";
                    } else {
                        circaError = q.message;
                        // No HTTP answer at all (no Internet, timeout, captive Wi-Fi): Buymed would
                        // fail the same way and double the wait, so do not try it.
                        offline = q.networkError;
                    }
                }
                if (pid < 0 && !offline && settings.canCallBuymed()) {
                    r.source = "API Buymed";
                    api = ApiClient.check(settings, p.code);
                    if (api.ok) {
                        pid = api.productId;
                        cache.remember(p.code, pid, api.machineCode);
                        r.source = "API Buymed · đã lưu cache";
                    } else {
                        String b = api.networkError ? api.message
                                : "API Buymed lỗi " + api.errorCode
                                + (api.message == null || api.message.isEmpty() ? "" : " — " + api.message);
                        return fail(r, start, (circaError != null ? circaError + "\n" : "") + b
                                + " Hoặc bấm ABC để nhập product ID.");
                    }
                }
                if (pid < 0) {
                    return fail(r, start, circaError != null ? circaError + " Hoặc bấm ABC để nhập product ID."
                            : missingSetupMessage());
                }
            }
        }

        r.productId = pid;
        Product local = repo.get(pid);
        // The list of products without a label wins over every tag source below (Circa, the local
        // table, and the Buymed API, which answers "tem gập" by default); Circa is not even asked.
        NoTagList none = noTag != null ? noTag.list() : null;
        if (markIfListed(r, none)) {
            r.productName = local != null && !local.name.isEmpty() ? local.name
                    : circa != null ? circa.productName : api != null ? api.productName : null;
            r.elapsedMs = System.currentTimeMillis() - start;
            return r;
        }
        CircaClient.TagConfig cfg = effectiveTagConfig(pid, false);
        if (applyTag(r, cfg, local, settings.circaClientId())) {
            r.productName = local != null && !local.name.isEmpty() ? local.name
                    : circa != null ? circa.productName : api != null ? api.productName : null;
        } else if (api != null) {
            r.tagType = api.rfidTagType;
            r.productName = api.productName != null ? api.productName : local != null ? local.name : null;
            r.rfidUnit = api.rfidUnit != null ? api.rfidUnit : local != null ? local.rfidUnit : null;
            r.status = LookupResult.statusForTag(r.tagType);
            StringBuilder w = new StringBuilder();
            if (api.isNotFound) w.append("Circa chưa cấu hình sản phẩm, API dùng mặc định. ");
            String localTag = local == null ? null : local.typeTag;
            if (local == null) {
                w.append("Sản phẩm chưa có trong dữ liệu local.");
            } else if (localTag == null ? r.tagType != null : !localTag.equalsIgnoreCase(String.valueOf(r.tagType))) {
                w.append("Dữ liệu local ghi ").append(localTag == null ? "chưa cấu hình" : localTag)
                        .append(", khác API. Nên cập nhật file dữ liệu.");
            }
            if (w.length() > 0) r.warning = w.toString().trim();
        } else if (local == null) {
            r.status = LookupResult.NOT_IN_DATA;
            r.productName = circa != null ? circa.productName : null;
            r.warning = cfg != null
                    ? "Product " + pid + " chưa cấu hình tem trên Circa và không có trong dữ liệu local."
                    : "Product " + pid + " không có trong dữ liệu local (" + repo.size() + " SP), "
                    + "chưa biết loại tem. Nên cập nhật file dữ liệu.";
        } else {
            r.tagType = local.typeTag;
            r.productName = local.name;
            r.rfidUnit = local.rfidUnit;
            r.status = LookupResult.statusForTag(local.typeTag);
            r.tagSource = "dữ liệu local";
            if (cfg != null && local.typeTag != null) {
                r.warning = "Circa chưa cấu hình tem cho sản phẩm này; đang hiện theo dữ liệu local.";
            }
        }
        if (noTag != null && none == null) {
            r.warning = (r.warning != null ? r.warning + " " : "") + NO_TAG_LIST_MISSING;
        }
        r.elapsedMs = System.currentTimeMillis() - start;
        return r;
    }

    /**
     * True, with {@code r} marked KHÔNG DÁN TEM, when its product is on {@code list}; false (and
     * {@code r} untouched) when it is not, or there is no list.
     */
    static boolean markIfListed(LookupResult r, NoTagList list) {
        if (list == null || r.productId < 0 || !list.contains(r.productId)) return false;
        applyNoTag(r, list.sourceLabel());
        return true;
    }

    /** Marks {@code r} as a product that gets no RFID label; {@code source} names the list and its date. */
    static void applyNoTag(LookupResult r, String source) {
        r.status = LookupResult.NO_TAG;
        r.tagType = null;
        r.rfidUnit = null;
        r.localTag = null;
        r.warning = null;
        r.tagSource = source;
    }

    // ------------------------------------------------------------------ tag configuration on Circa

    /**
     * Circa's tag configuration that applies to this chain: its own, else the global one. Returns
     * a configuration without a tag type when Circa has none, and null when Circa could not be
     * asked (offline, no key, refused, failing) — the caller then uses the local table. Blocking.
     */
    public CircaClient.TagConfig effectiveTagConfig(long productId, boolean force) {
        if (!settings.online() || !settings.hasCircaKey()) return null;
        CircaClient.Auth auth = CircaClient.Auth.of(settings);
        String key = settings.circaClientId() + "/" + productId;
        long now = System.currentTimeMillis();
        CircaClient.TagConfig cached = tagCache.get(key);
        if (!force) {
            if (cached != null && now - cached.fetchedAt < TAG_TTL_MS) return cached;
            if (tagDenied || now - tagDownAt < TAG_DOWN_MS) return cached;
        }
        CircaClient.Reply<CircaClient.TagConfig> c = CircaClient.tagConfig(auth, productId, false, true);
        if (!c.ok) {
            if (c.http == 401 || c.http == 403) tagDenied = true;
            if (c.networkError || c.http >= 500) tagDownAt = now;
            // "Not found" in the chain list still leaves the global one to ask.
            if (!"NOT_FOUND".equals(c.errorCode)) return cached;
        } else {
            tagDenied = false;
        }
        CircaClient.TagConfig client = c.ok ? c.value : null;
        CircaClient.TagConfig global = null;
        if ((client == null || !client.hasTag()) && (force || !tagGlobalDenied)) {
            CircaClient.Reply<CircaClient.TagConfig> g = CircaClient.tagConfig(auth, productId, true, true);
            if (g.ok) {
                global = g.value;
                tagGlobalDenied = false;
            } else {
                if (g.http == 401 || g.http == 403) tagGlobalDenied = true;
                if (g.networkError || g.http >= 500) {
                    tagDownAt = now;
                    return cached;
                }
            }
        }
        CircaClient.TagConfig eff = CircaClient.effective(client, global);
        if (eff == null) {
            // Nothing configured (or the product is unknown to Circa): remembered like an answer.
            eff = new CircaClient.TagConfig();
            eff.productId = productId;
            eff.fetchedAt = now;
        }
        tagCache.put(key, eff);
        return eff;
    }

    /**
     * Puts Circa's tag type and RFID unit on the result. False (nothing changed) when
     * {@code cfg} has no tag type; the caller then keeps what the local table says. Also false
     * for a result already marked KHÔNG DÁN TEM: the list decides there, not Circa (a refresh or a
     * save on the tag screen must not turn it back into a tag type).
     */
    static boolean applyTag(LookupResult r, CircaClient.TagConfig cfg, Product local, long clientId) {
        if (r.status == LookupResult.NO_TAG) return false;
        if (cfg == null || !cfg.hasTag()) return false;
        String unit = cfg.unitLabel();
        r.tagType = cfg.typeTag;
        r.rfidUnit = unit != null ? unit : local != null ? local.rfidUnit : null;
        r.status = LookupResult.statusForTag(cfg.typeTag);
        r.tagSource = "Circa · " + (cfg.fromGlobal() ? "Global" : "Client " + clientId);
        r.localTag = null;
        if (local != null) {
            boolean sameTag = cfg.typeTag.equalsIgnoreCase(String.valueOf(local.typeTag));
            boolean sameUnit = unit == null || local.rfidUnit == null || unit.equalsIgnoreCase(local.rfidUnit);
            if (!sameTag || !sameUnit) r.localTag = CircaClient.tagLine(local.typeTag, local.rfidUnit);
        }
        return true;
    }

    /** The tag screen saved a configuration of this product: the next scan must read it again. */
    public void tagChanged(long productId) {
        tagCache.remove(settings.circaClientId() + "/" + productId);
        tagEdits++;
    }

    public int tagEdits() {
        return tagEdits;
    }

    private String missingSetupMessage() {
        if (!settings.hasCircaKey() && settings.token().isEmpty()) {
            return "Mã QR chưa có trong cache và chưa có khóa API Circa. Quét QR cài đặt hoặc vào Cài đặt, "
                    + "hoặc bấm ABC để nhập product ID.";
        }
        if (settings.hasCircaKey() && !settings.hasStore()) {
            return "Chưa chọn kho Circa. Bấm dòng \"Kho\" ở đầu màn hình để chọn, hoặc bấm ABC để nhập product ID.";
        }
        return "Không tra được mã QR. Hoặc bấm ABC để nhập product ID.";
    }

    private static LookupResult fail(LookupResult r, long start, String error) {
        r.status = LookupResult.ERROR;
        r.error = error;
        r.elapsedMs = System.currentTimeMillis() - start;
        return r;
    }

    // ------------------------------------------------------------------ stock + details

    /** Stock and product details for one result; applied to the result on the UI thread. */
    public static final class Extra {
        public CircaClient.Stock stock;
        public CircaClient.Detail detail;
        public String error;
        /** Circa's tag configuration, read again on a forced refresh; null = not read. */
        public CircaClient.TagConfig tag;
    }

    /**
     * Fetches stock in the current store (cached {@link #STOCK_TTL_MS}, unless {@code force})
     * and product details (cached for the session). Blocking; call off the UI thread.
     */
    public Extra fetchExtra(long productId, boolean force) {
        Extra x = new Extra();
        if (!settings.online()) {
            x.error = "Đang tắt tra cứu online (Cài đặt)";
            return x;
        }
        if (!settings.hasCircaKey()) {
            x.error = "Chưa có khóa API Circa (Cài đặt)";
            return x;
        }
        // LÀM MỚI also re-reads the tag configuration (it does not depend on the store).
        if (force) x.tag = effectiveTagConfig(productId, true);
        if (!settings.hasStore()) {
            x.error = "Chưa chọn kho";
            return x;
        }
        CircaClient.Auth auth = CircaClient.Auth.of(settings);
        // Stock first: it is what the operator is waiting for.
        String key = auth.storeId + "/" + productId;
        CircaClient.Stock cached = stockCache.get(key);
        boolean networkDown = false;
        if (!force && cached != null && System.currentTimeMillis() - cached.fetchedAt < STOCK_TTL_MS) {
            x.stock = cached;
        } else {
            CircaClient.Reply<CircaClient.Stock> s = CircaClient.stock(auth, productId);
            if (s.ok) {
                x.stock = s.value;
                stockCache.put(key, s.value);
            } else {
                x.error = s.message;
                networkDown = s.networkError;
            }
        }
        x.detail = detailCache.get(productId);
        Long missedAt = detailMiss.get(productId);
        boolean recentlyMissing = missedAt != null && System.currentTimeMillis() - missedAt < DETAIL_RETRY_MS;
        if (x.detail == null && !networkDown && !recentlyMissing) {
            CircaClient.Reply<CircaClient.Detail> d = CircaClient.detail(auth, productId);
            // Details are a nice-to-have; a failure here must not hide the stock.
            if (d.ok) {
                x.detail = d.value;
                detailCache.put(productId, d.value);
                detailMiss.remove(productId);
            } else if (!d.networkError) {
                // e.g. 404 for a product Circa does not have: do not ask again on every scan.
                detailMiss.put(productId, System.currentTimeMillis());
            }
        }
        return x;
    }

    /** Result of {@link #fetchNw}: {@code stock} or {@code error}; {@code setup} = not configured. */
    public static final class NwExtra {
        public NextwavesClient.EpcStock stock;
        public String error;
        public boolean setup;
    }

    /**
     * Number of RFID tags (EPCs) of the product in the NW warehouse matching the current store
     * (cached {@link #STOCK_TTL_MS} per warehouse + product, unless {@code force}). Blocking.
     */
    public NwExtra fetchNw(long productId, boolean force) {
        NwExtra x = new NwExtra();
        if (!settings.online()) {
            x.error = "đang tắt tra cứu online";
            x.setup = true;
            return x;
        }
        if (!settings.hasNwKey()) {
            x.error = "chưa có khóa Nextwaves (Cài đặt)";
            x.setup = true;
            return x;
        }
        long now = System.currentTimeMillis();
        String header = settings.nwAuthorizationHeader();
        if (settings.nwWarehouseMatched().isEmpty()) {
            // Not in the built-in list: look the store up by name on NW (kept for this store).
            String failed = findNwWarehouse(header, force, now);
            if (failed != null && settings.nwWarehouseId().isEmpty()) {
                x.error = failed;
                return x;
            }
        }
        String wh = settings.nwWarehouseId();
        if (wh.isEmpty()) {
            String store = settings.storeName();
            x.error = store.isEmpty() ? "chưa chọn kho" : "không tìm thấy kho Nextwaves trùng tên " + store;
            x.setup = true;
            return x;
        }
        String whName = settings.nwWarehouseLabel();
        String key = wh + "/" + productId;
        NextwavesClient.EpcStock cached = nwStockCache.get(key);
        if (!force && cached != null && now - cached.fetchedAt < STOCK_TTL_MS) {
            x.stock = cached;
            return x;
        }
        NextwavesClient.Product p = nwProducts.get(productId);
        if (p == null) {
            Long missedAt = nwMiss.get(productId);
            if (force || missedAt == null || now - missedAt >= DETAIL_RETRY_MS) {
                CircaClient.Reply<NextwavesClient.Product> pr = NextwavesClient.product(header, productId);
                if (!pr.ok) {
                    x.error = pr.message;
                    return x;
                }
                p = pr.value;
                if (p != null) {
                    nwProducts.put(productId, p);
                    nwMiss.remove(productId);
                } else {
                    nwMiss.put(productId, now);
                }
            }
            if (p == null) {
                NextwavesClient.EpcStock none = new NextwavesClient.EpcStock();
                none.warehouseId = wh;
                none.warehouseName = whName;
                none.consistent = true;
                none.fetchedAt = now;
                x.stock = none;
                return x;
            }
        }
        CircaClient.Reply<NextwavesClient.EpcStock> sr = NextwavesClient.epcStock(header, p, wh);
        if (!sr.ok) {
            x.error = sr.message;
            return x;
        }
        sr.value.warehouseName = whName;
        nwStockCache.put(key, sr.value);
        x.stock = sr.value;
        return x;
    }

    /**
     * Finds the NW warehouse named like the current Circa store and saves it for that store.
     * One call per session for the list; a store with no match is looked for again after
     * {@link #DETAIL_RETRY_MS} (or at once when {@code force}), in case NW has just added it.
     * Returns null, or the message of a failed call.
     */
    private String findNwWarehouse(String header, boolean force, long now) {
        String storeId = settings.storeId();
        String storeName = settings.storeName();
        if (storeId.isEmpty() || storeName.isEmpty()) return null;
        List<NextwavesClient.Warehouse> list = nwWarehouses;
        NextwavesClient.Warehouse w = NextwavesClient.matchByName(list, storeName);
        if (w == null && (list == null || force || now - nwWarehousesAt >= DETAIL_RETRY_MS)) {
            CircaClient.Reply<List<NextwavesClient.Warehouse>> r = NextwavesClient.warehouses(header);
            if (!r.ok) return r.message;
            nwWarehouses = r.value;
            nwWarehousesAt = now;
            w = NextwavesClient.matchByName(r.value, storeName);
        }
        // The store may have been switched while the list was loading: save for the one asked about.
        if (w != null) settings.saveNwWarehouseFound(storeId, w.id, w.name);
        return null;
    }

    /** Result of {@link #fetchParent}: {@code run} or {@code error}; {@code setup} = not configured. */
    public static final class ParentExtra {
        public NextwavesClient.LabelRun run;
        public String error;
        public boolean setup;
    }

    /**
     * Parent QR of a scanned label, from its print run on Nextwaves (one call, no warehouse
     * needed). A run does not change, so it is kept for the session; a code NW does not know yet,
     * or a label not yet bound to an EPC, is asked again after {@link #DETAIL_RETRY_MS}. Blocking.
     */
    public ParentExtra fetchParent(String code, boolean force) {
        ParentExtra x = new ParentExtra();
        if (!settings.online()) {
            x.error = "đang tắt tra cứu online";
            x.setup = true;
            return x;
        }
        if (!settings.hasNwKey()) {
            x.error = "chưa có khóa Nextwaves (Cài đặt)";
            x.setup = true;
            return x;
        }
        long now = System.currentTimeMillis();
        NextwavesClient.LabelRun cached = runCache.get(code);
        if (cached != null && !force) {
            boolean settled = cached.found && (cached.epc != null || cached.unitUid == null);
            if (settled || now - cached.fetchedAt < DETAIL_RETRY_MS) {
                x.run = cached;
                return x;
            }
        }
        CircaClient.Reply<NextwavesClient.LabelRun> r = NextwavesClient.labelRun(settings.nwAuthorizationHeader(), code);
        if (!r.ok) {
            x.error = r.message;
            // A failed refresh keeps what was known.
            x.run = cached;
            return x;
        }
        runCache.put(code, r.value);
        x.run = r.value;
        return x;
    }

    /** Result of {@link #fetchHistory}: {@code history} or {@code error}. */
    public static final class HistoryExtra {
        public CircaClient.History history;
        public String error;
    }

    /**
     * Stock movements of the product in the current store (cached {@link #STOCK_TTL_MS}, unless
     * {@code force}). Needs the current stock too: it names the sellers to ask for and is the
     * closing balance the opening one is worked back from. Blocking; call off the UI thread.
     */
    public HistoryExtra fetchHistory(long productId, boolean force) {
        HistoryExtra x = new HistoryExtra();
        if (!settings.online()) {
            x.error = "Đang tắt tra cứu online (Cài đặt)";
            return x;
        }
        if (!settings.hasCircaKey()) {
            x.error = "Chưa có khóa API Circa (Cài đặt)";
            return x;
        }
        if (!settings.hasStore()) {
            x.error = "Chưa chọn kho";
            return x;
        }
        CircaClient.Auth auth = CircaClient.Auth.of(settings);
        String key = auth.storeId + "/" + productId;
        long now = System.currentTimeMillis();
        CircaClient.History cached = historyCache.get(key);
        if (!force && cached != null && now - cached.fetchedAt < STOCK_TTL_MS) {
            x.history = cached;
            return x;
        }
        CircaClient.Stock stock = stockCache.get(key);
        if (force || stock == null || now - stock.fetchedAt >= STOCK_TTL_MS) {
            CircaClient.Reply<CircaClient.Stock> s = CircaClient.stock(auth, productId);
            if (!s.ok) {
                x.error = s.message;
                return x;
            }
            stock = s.value;
            stockCache.put(key, stock);
        }
        CircaClient.History all = new CircaClient.History();
        for (String seller : CircaClient.sellers(stock)) {
            CircaClient.Reply<CircaClient.History> h = CircaClient.history(auth, productId, seller);
            if (!h.ok) {
                // The stock call just worked with this key, so 401/403 here is about this endpoint
                // (the web POS calls it with a login session), not a wrong or expired key.
                x.error = h.http == 401 || h.http == 403
                        ? "Khóa API Circa không xem được lịch sử tồn kho (HTTP " + h.http + "). "
                        + "Tồn kho vẫn xem được; cần Circa cấp quyền lịch sử cho khóa này."
                        : h.message;
                return x;
            }
            all.moves.addAll(h.value.moves);
        }
        all.onHandNow = stock.onHand;
        all.baseUnit = stock.baseUnit;
        all.fetchedAt = System.currentTimeMillis();
        all.storeId = auth.storeId;
        all.storeName = auth.storeName;
        historyCache.put(key, all);
        x.history = all;
        return x;
    }

    /** Drops cached stock, e.g. after switching store or key. */
    public void clearStockCache() {
        historyCache.clear();
        stockCache.clear();
        nwStockCache.clear();
        nwProducts.clear();
        nwMiss.clear();
        runCache.clear();
        nwWarehouses = null;
        tagCache.clear();
        tagDenied = false;
        tagGlobalDenied = false;
        tagDownAt = 0;
    }

    private static final class Lru<K, V> extends LinkedHashMap<K, V> {
        private final int max;

        Lru(int max) {
            super(16, 0.75f, true);
            this.max = max;
        }

        @Override
        protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
            return size() > max;
        }
    }
}
