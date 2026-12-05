package com.buymed.rfidtag;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/**
 * Read-only calls to the Nextwaves (NW) public API, answering "how many RFID tags (EPCs) of this
 * product are in stock in this NW warehouse". NW has no public endpoint returning that count
 * (/tags ignores its product filter; the per-product tag endpoints only accept user tokens), so
 * it is counted as in the NW brief of 16/11/2026:
 *  1. GET /products/by-external/{circaProductId}               Circa id -> NW product UUID
 *  2. GET /stock/summary?productId=&warehouseId=                rfidStock = base units on tags
 *  3. GET /stock/ledger?productId=&warehouseId=&limit=1000&afterLedgerNumber=N   (paged)
 *     each row's quantity split evenly over its EPCs; an EPC with balance > 0 is in stock
 *  4. GET /integrations/circa/epcs/{epc}  per EPC, only when 3 does not add up to 2
 * Parsing is split from transport so it can be unit-tested on the JVM.
 */
public final class NextwavesClient {
    public static final String BASE_URL = "https://api-circa.nextwaves.app/api/v1/public";
    static final String WH_LUMINA = "3f7bd541-7370-4ce0-9048-231cf061e91a";
    static final String WH_FLORITA = "eb5e2b4f-6f92-413b-90ef-6be1730b94c0";
    /**
     * Circa POS code, store name, NW warehouse id: the two lists the user gave on 24/11/2026 (21 +
     * 4 stores), checked against GET /warehouses the same day. A store missing here is looked up by name at run
     * time (see warehouses / matchByName), so a new store does not need a new build.
     */
    static final String[][] WAREHOUSES = {
            {"POS0009", "CIRCA CENTRAL", "4c497495-cdb6-4a20-84ee-7e0c782c89e8"},
            {"POS0011", "CIRCA URBAN", "97563c80-bc03-4991-adb9-9663c7040ac0"},
            {"POS0012", "CIRCA LUMINA", WH_LUMINA},
            {"POS0013", "CIRCA MIZUKI", "8617cafb-d313-4fee-ae83-2f346b7ba913"},
            {"POS0014", "CIRCA SUNRISE", "6db33055-069d-4253-ade5-39fc73e0555d"},
            {"POS0015", "CIRCA ELANA", "ccf5fad3-1193-4986-be65-049c428f514c"},
            {"POS0016", "CIRCA THỐNG NHẤT", "3c945a78-bccb-489f-83b0-bb029762c913"},
            {"POS0017", "CIRCA MORA", "ec4ace20-ba6a-478d-bf33-214fa8a1543b"},
            {"POS0018", "CIRCA SIGNATURE", "57394639-c2df-4a35-bb68-ba1aa4ca2809"},
            {"POS0019", "CIRCA MIRA", "768078f6-cd51-476b-93cb-16f4ec10044e"},
            {"POS0058", "CIRCA BEVERLY", "2ab5a265-00ca-42f0-95e9-85e16bf9ecfa"},
            {"POS0059", "CIRCA TAM VIET", "7b9fde8f-a55a-4c48-ac58-0e3b4cdbd2b7"},
            {"POS0060", "CIRCA TAM AN", "d8bb1a4d-f9f4-4e3e-91fd-c2e7695eed76"},
            {"POS0062", "CIRCA ASTORIA", "bb291e05-46ce-4500-b3ac-2990d713a9c6"},
            {"POS0063", "CIRCA MEDLY", "1a885841-79fc-4bc6-85a3-831e15bbb60d"},
            {"POS0065", "CIRCA SYMPHONY", "e1292fda-e430-4b27-ac08-b8f937755127"},
            {"POS0066", "CIRCA PHARMA ONE", "e85eca0b-7321-4b22-a6a1-ac11ab61b081"},
            {"POS0067", "CIRCA CELADON", "94d91f53-fdad-4265-91a0-5a160ed65bee"},
            {"POS0068", "CIRCA FLORITA", WH_FLORITA},
            {"POS0069", "CIRCA RAINBOW", "e2c792c1-a4ce-4505-9f4b-5cef40c5a440"},
            {"POS0070", "CIRCA CITYLAND", "33635b2a-a209-45c6-a57c-66abc3ca8fa8"},
            {"POS0073", "CIRCA ECO GREEN", "a4405766-c80c-4857-aa40-49a3694b82ff"},
            {"POS0077", "CIRCA NAM VIET", "dee2bb5c-74ad-4378-a848-d8d6226f458b"},
            {"POS0079", "CIRCA EHOME", "94d37170-ad6e-4dbf-ac7e-a9381dbf73f2"},
            {"POS0080", "CIRCA AKARI", "a35b730a-7c92-4bad-833d-61e70f4d858f"},
    };
    /** Step 4 costs one call per EPC ever seen in the ledger; above this it is skipped on a PDA. */
    static final int MAX_VERIFY = 200;
    /** 1000 ledger rows per page; a cap so a server that never ends paging cannot loop forever. */
    static final int MAX_LEDGER_PAGES = 50;
    /** NW answers 429 when called in bursts: back off 1 s, 2 s, 3 s… (brief: at most 6 tries). */
    private static final int MAX_ATTEMPTS = 6;
    private static final double EPS = 0.01;

    private NextwavesClient() {}

    // ------------------------------------------------------------------ models

    public static final class Product {
        public String id;
        public String identifier;
        public String title;
        public String baseUnit;
    }

    public static final class Summary {
        public double systemStock;
        public double rfidStock;
        public double untaggedStock;
    }

    /** Balance per EPC from the ledger of one product in one warehouse. */
    public static final class Ledger {
        final LinkedHashMap<String, Double> balance = new LinkedHashMap<String, Double>();
        int rows;
        boolean truncated;

        /** EPCs whose balance, rounded to 3 decimals, is above 0. */
        int inStockCount() {
            int n = 0;
            for (Double v : balance.values()) if (round3(v) > 0) n++;
            return n;
        }

        double inStockQuantity() {
            double q = 0;
            for (Double v : balance.values()) {
                double r = round3(v);
                if (r > 0) q += r;
            }
            return round3(q);
        }

        /** Every EPC the ledger mentions (candidates for step 4). */
        List<String> epcs() { return new ArrayList<String>(balance.keySet()); }

        /** The tags in stock (balance above 0) with what is left on each, sorted by EPC. */
        List<Epc> inStock() {
            List<Epc> out = new ArrayList<Epc>();
            for (java.util.Map.Entry<String, Double> e : balance.entrySet()) {
                double r = round3(e.getValue());
                if (r > 0) out.add(new Epc(e.getKey(), r));
            }
            sortEpcs(out);
            return out;
        }
    }

    /** One RFID tag in stock: its EPC and the base units still on it. */
    public static final class Epc {
        public final String epc;
        public final double quantity;

        Epc(String epc, double quantity) {
            this.epc = epc;
            this.quantity = quantity;
        }
    }

    static void sortEpcs(List<Epc> list) {
        java.util.Collections.sort(list, new java.util.Comparator<Epc>() {
            @Override public int compare(Epc a, Epc b) { return a.epc.compareTo(b.epc); }
        });
    }

    /** A warehouse as listed by GET /warehouses. */
    public static final class Warehouse {
        public String id;
        public String name;
        public String code;
    }

    /** Tag count of one product in one NW warehouse. */
    public static final class EpcStock {
        /** false: the product does not exist on NW (HTTP 404 in step 1); counts are 0. */
        public boolean found;
        public String warehouseId = "";
        /** Display name of the warehouse when the caller knows it (Resolver), else null. */
        public String warehouseName;
        /** The tags counted in epcCount, sorted by EPC. */
        public List<Epc> epcs = new ArrayList<Epc>();
        public String baseUnit;
        public int epcCount;
        public double epcQuantity;
        public double rfidStock;
        public double systemStock;
        public double untaggedStock;
        /** epcQuantity matches NW's own rfidStock. */
        public boolean consistent;
        /** Counted by asking NW about each EPC (step 4), not from the ledger alone. */
        public boolean verified;
        public long fetchedAt;
    }

    // ------------------------------------------------------------------ warehouses

    /** NW warehouse of the Circa store with this POS code ("POS0059"), from the built-in list; "" if unknown. */
    static String warehouseByCode(String posCode) {
        String c = posCode == null ? "" : posCode.trim();
        if (c.isEmpty()) return "";
        for (String[] w : WAREHOUSES) if (w[0].equalsIgnoreCase(c)) return w[2];
        return "";
    }

    /** NW warehouse of the Circa store with exactly this name (case and accents ignored); "" if unknown. */
    static String warehouseByName(String circaStoreName) {
        String n = nameKey(circaStoreName);
        if (n.isEmpty()) return "";
        for (String[] w : WAREHOUSES) if (nameKey(w[1]).equals(n)) return w[2];
        return "";
    }

    /** Built-in NW warehouse for a Circa store: by POS code, else by name; "" if unknown. */
    static String warehouseFor(String posCode, String circaStoreName) {
        String id = warehouseByCode(posCode);
        return !id.isEmpty() ? id : warehouseByName(circaStoreName);
    }

    /** The warehouse of {@code list} named like the Circa store, or null. */
    static Warehouse matchByName(List<Warehouse> list, String circaStoreName) {
        String n = nameKey(circaStoreName);
        if (n.isEmpty() || list == null) return null;
        for (Warehouse w : list) if (nameKey(w.name).equals(n)) return w;
        return null;
    }

    /** "TAM VIET" for a built-in warehouse, else the first block of the UUID. */
    static String warehouseLabel(String id) {
        if (id == null || id.isEmpty()) return "";
        for (String[] w : WAREHOUSES) if (w[2].equalsIgnoreCase(id)) return shortName(w[1]);
        int dash = id.indexOf('-');
        return dash > 0 ? id.substring(0, dash) + "…" : id;
    }

    /** "CIRCA TAM VIET" -> "TAM VIET". */
    static String shortName(String name) {
        String n = name == null ? "" : name.trim();
        return n.length() > 6 && n.regionMatches(true, 0, "CIRCA ", 0, 6) ? n.substring(6).trim() : n;
    }

    /** Lower case, no accents, runs of anything but letters and digits as one space. */
    static String nameKey(String s) {
        return fold(s).replaceAll("[^a-z0-9]+", " ").trim();
    }

    static boolean isUuid(String s) {
        return s != null && s.matches("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");
    }

    private static String fold(String s) {
        if (s == null) return "";
        String d = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}+", "");
        return d.replace('đ', 'd').replace('Đ', 'D').toLowerCase(Locale.ROOT);
    }

    // ------------------------------------------------------------------ calls

    /** Step 1. On HTTP 404 the reply is ok with a null value: the product is not on NW. */
    public static CircaClient.Reply<Product> product(String header, long circaProductId) {
        CircaClient.Reply<Product> r = new CircaClient.Reply<Product>();
        // The bare Circa id: "CIRCA-1467" answers 404.
        String text = get(header, "/products/by-external/" + circaProductId, r);
        if (text == null) {
            if (r.http == 404) {
                r.ok = true;
                r.errorCode = null;
                r.message = null;
            }
            return r;
        }
        try {
            r.value = parseProduct(text);
            r.ok = r.value.id != null;
            if (!r.ok) bad(r, new IllegalStateException("thiếu id sản phẩm"));
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    /** Every open NW warehouse the key can see (one call). */
    public static CircaClient.Reply<List<Warehouse>> warehouses(String header) {
        CircaClient.Reply<List<Warehouse>> r = new CircaClient.Reply<List<Warehouse>>();
        String text = get(header, "/warehouses", r);
        if (text == null) return r;
        try {
            r.value = parseWarehouses(text);
            r.ok = true;
            r.errorCode = null;
            r.message = null;
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    /** Steps 2-4 for a product found in step 1. Blocking; several calls. */
    public static CircaClient.Reply<EpcStock> epcStock(String header, Product p, String warehouseId) {
        long start = System.currentTimeMillis();
        CircaClient.Reply<EpcStock> r = new CircaClient.Reply<EpcStock>();
        String wh = warehouseId.toLowerCase(Locale.ROOT);
        try {
            String text = get(header, "/stock/summary?productId=" + CircaClient.enc(p.id)
                    + "&warehouseId=" + CircaClient.enc(wh), r);
            if (text == null) return r;
            Summary sum;
            try {
                sum = parseSummary(text);
            } catch (Exception e) {
                bad(r, e);
                return r;
            }

            Ledger led = new Ledger();
            long after = 0;
            for (int page = 0; ; page++) {
                if (page >= MAX_LEDGER_PAGES) {
                    led.truncated = true;
                    break;
                }
                text = get(header, ledgerPath(p.id, wh, after), r);
                if (text == null) return r;
                long next;
                try {
                    next = parseLedgerPage(text, wh, led);
                } catch (Exception e) {
                    bad(r, e);
                    return r;
                }
                if (next <= after) break;
                after = next;
            }

            EpcStock s = new EpcStock();
            s.found = true;
            s.warehouseId = wh;
            s.baseUnit = p.baseUnit;
            s.rfidStock = sum.rfidStock;
            s.systemStock = sum.systemStock;
            s.untaggedStock = sum.untaggedStock;
            s.epcs = led.inStock();
            s.epcCount = led.inStockCount();
            s.epcQuantity = led.inStockQuantity();
            s.consistent = Math.abs(s.epcQuantity - s.rfidStock) <= EPS;
            if (!s.consistent && led.balance.size() <= MAX_VERIFY) {
                List<Epc> v = verify(header, led.epcs(), wh);
                if (v != null) {
                    double q = 0;
                    for (Epc e : v) q += e.quantity;
                    s.epcs = v;
                    s.epcCount = v.size();
                    s.epcQuantity = round3(q);
                    s.verified = true;
                    s.consistent = Math.abs(s.epcQuantity - s.rfidStock) <= EPS;
                }
            }
            s.fetchedAt = System.currentTimeMillis();
            r.value = s;
            r.ok = true;
            r.errorCode = null;
            r.message = null;
            return r;
        } finally {
            r.elapsedMs = System.currentTimeMillis() - start;
        }
    }

    static String ledgerPath(String productId, String wh, long after) {
        // afterLedgerNumber must always be sent: without it NW returns the latest 200 rows as a
        // bare array instead of paging from the start.
        return "/stock/ledger?productId=" + CircaClient.enc(productId) + "&warehouseId=" + CircaClient.enc(wh)
                + "&limit=1000&afterLedgerNumber=" + after;
    }

    /**
     * Step 4: the active tags and the base quantity on each, asking NW about each EPC, 4 at a
     * time. null when any call fails, so the caller keeps the ledger count instead of a partial one.
     */
    private static List<Epc> verify(final String header, final List<String> epcs, final String wh) {
        if (epcs.isEmpty()) return new ArrayList<Epc>();
        ExecutorService pool = Executors.newFixedThreadPool(Math.min(4, epcs.size()));
        try {
            List<Future<double[]>> parts = new ArrayList<Future<double[]>>();
            for (final String epc : epcs) {
                parts.add(pool.submit(new Callable<double[]>() {
                    @Override public double[] call() {
                        CircaClient.Reply<Void> rr = new CircaClient.Reply<Void>();
                        String text = get(header, "/integrations/circa/epcs/" + CircaClient.enc(epc), rr);
                        if (text == null) return rr.http == 404 ? new double[] {0, 0} : null;
                        try {
                            return parseEpc(text, wh);
                        } catch (Exception e) {
                            return null;
                        }
                    }
                }));
            }
            List<Epc> active = new ArrayList<Epc>();
            for (int i = 0; i < parts.size(); i++) {
                double[] v = parts.get(i).get();
                if (v == null) return null;
                if (v[0] > 0) active.add(new Epc(epcs.get(i), round3(v[1])));
            }
            sortEpcs(active);
            return active;
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            return null;
        } finally {
            pool.shutdownNow();
        }
    }

    // ------------------------------------------------------------------ parent QR of a label

    /**
     * The print run a scanned code belongs to: the QR every label of the run was made from (the
     * "parent QR", which is what ties a unit UID to its EPC) and what the scanned code is in it.
     */
    public static final class LabelRun {
        /** False: NW has no print run for the code. */
        public boolean found;
        public String parentQr;
        /** Unit UID and EPC of the scanned label; null when the code is the parent of several labels. */
        public String unitUid;
        public String epc;
        public String tagStatus;
        /** Labels of the run, and how many of them already carry an EPC. */
        public int total;
        public int mapped;
        public long fetchedAt;
    }

    static String labelRunPath(String code) {
        return "/printing/labels/generations/" + CircaClient.enc(code);
    }

    /**
     * Parent QR of a scanned label: its code, its URL, or the EPC it was bound to. One call. A
     * code NW has no run for (HTTP 404) is an ok reply with {@code found} false.
     */
    public static CircaClient.Reply<LabelRun> labelRun(String header, String code) {
        CircaClient.Reply<LabelRun> r = new CircaClient.Reply<LabelRun>();
        String text = get(header, labelRunPath(code), r);
        if (text == null) {
            if (r.http == 404) {
                r.ok = true;
                r.errorCode = null;
                r.message = null;
                r.value = new LabelRun();
                r.value.fetchedAt = System.currentTimeMillis();
            }
            return r;
        }
        try {
            r.value = parseLabelRun(text, code);
            r.value.fetchedAt = System.currentTimeMillis();
            r.ok = true;
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    static LabelRun parseLabelRun(String text, String code) throws Exception {
        JSONObject o = body(text);
        LabelRun run = new LabelRun();
        run.parentQr = str(o, "parentQr");
        run.found = run.parentQr != null;
        JSONArray children = o.optJSONArray("children");
        int n = children == null ? 0 : children.length();
        JSONObject mine = null;
        for (int i = 0; i < n; i++) {
            JSONObject c = children.optJSONObject(i);
            if (c == null) continue;
            run.total++;
            if (c.optBoolean("mapped", false) && str(c, "epc") != null) run.mapped++;
            if (mine == null && (sameCode(code, str(c, "unitUid")) || sameCode(code, str(c, "epc")))) mine = c;
        }
        JSONObject summary = o.optJSONObject("summary");
        if (summary != null) {
            run.total = Math.max(run.total, summary.optInt("total", 0));
            run.mapped = Math.max(run.mapped, summary.optInt("mapped", 0));
        }
        // Scanning the parent of a single label names that label too.
        if (mine == null && n == 1 && sameCode(code, run.parentQr)) mine = children.optJSONObject(0);
        if (mine != null) {
            run.unitUid = str(mine, "unitUid");
            run.epc = str(mine, "epc");
            run.tagStatus = str(mine, "tagStatus");
        }
        return run;
    }

    /** Same label code; a scan may carry the URL, NW answers the bare code. */
    static boolean sameCode(String scanned, String code) {
        if (scanned == null || code == null) return false;
        String s = scanned.trim();
        int cut = s.indexOf('?');
        if (cut >= 0) s = s.substring(0, cut);
        int slash = s.lastIndexOf('/');
        if (slash >= 0) s = s.substring(slash + 1);
        return s.equalsIgnoreCase(code.trim());
    }

    /** "12 tem · 12 đã gắn EPC" of the run, or null for a run of one label. */
    public static String runLine(LabelRun run) {
        if (run == null || !run.found || run.total <= 1) return null;
        return run.total + " tem · " + run.mapped + " đã gắn EPC";
    }

    // ------------------------------------------------------------------ transport

    /** GET with back-off on 429; the body on HTTP 2xx, otherwise null with the error fields filled. */
    private static String get(String header, String path, CircaClient.Reply<?> r) {
        try {
            for (int attempt = 1; ; attempt++) {
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(BASE_URL + path).openConnection();
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(20000);
                    c.setRequestProperty("Accept", "application/json");
                    c.setRequestProperty("Authorization", header);
                    r.http = c.getResponseCode();
                    InputStream in = r.http >= 400 ? c.getErrorStream() : c.getInputStream();
                    String text = in == null ? "" : ApiClient.readAll(in);
                    if (r.http == 429 && attempt < MAX_ATTEMPTS) {
                        Thread.sleep(1000L * attempt);
                        continue;
                    }
                    if (r.http >= 200 && r.http < 300) return text;
                    describeError(r.http, text, r);
                    return null;
                } finally {
                    if (c != null) c.disconnect();
                }
            }
        } catch (IOException e) {
            ApiClient.Response tmp = new ApiClient.Response();
            tmp.http = r.http;
            ApiClient.describeFailure(e, ApiClient.hostOf(BASE_URL), "Nextwaves", tmp);
            r.ok = false;
            r.errorCode = tmp.errorCode;
            r.message = tmp.message;
            r.networkError = tmp.networkError;
            return null;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            r.ok = false;
            r.errorCode = "CANCELLED";
            r.message = "Đã hủy";
            return null;
        } catch (RuntimeException e) {
            // Android's HTTP stack throws IllegalArgumentException for a header value it rejects.
            r.ok = false;
            r.errorCode = "BAD_REQUEST";
            r.message = e instanceof IllegalArgumentException
                    ? "Khóa Nextwaves có ký tự không hợp lệ. Nhập lại khóa trong Cài đặt."
                    : "Không gọi được Nextwaves: " + e;
            return null;
        }
    }

    static void describeError(int http, String text, CircaClient.Reply<?> r) {
        r.ok = false;
        String code = null, msg = null;
        try {
            JSONObject o = new JSONObject(text);
            code = str(o, "code");
            msg = str(o, "message");
            JSONObject err = o.optJSONObject("error");
            if (err != null) {
                if (code == null) code = str(err, "code");
                if (msg == null) msg = str(err, "message");
            } else if (msg == null) {
                msg = str(o, "error");
            }
        } catch (Exception ignored) {
            // non-JSON body (proxy page etc.)
        }
        r.errorCode = code != null ? code : "HTTP_" + http;
        if (http == 401) {
            r.message = "Khóa Nextwaves sai hoặc đã hết hạn. Quét QR cài đặt mới hoặc sửa trong Cài đặt.";
        } else if (http == 403) {
            r.message = "Khóa Nextwaves không có quyền với kho này.";
        } else if (http == 429) {
            r.message = "Nextwaves đang giới hạn số lần gọi. Bấm LÀM MỚI sau ít giây.";
        } else {
            r.message = "Nextwaves lỗi " + (http > 0 ? "HTTP " + http : "") + (msg != null ? " — " + msg : "");
        }
    }

    private static void bad(CircaClient.Reply<?> r, Exception e) {
        r.ok = false;
        r.value = null;
        r.errorCode = "BAD_RESPONSE";
        r.message = "Phản hồi Nextwaves không hợp lệ: " + e.getMessage();
    }

    // ------------------------------------------------------------------ parsing

    /** The object itself, or its "data" member when NW wraps it. */
    private static JSONObject body(String text) throws Exception {
        JSONObject o = new JSONObject(text);
        JSONObject d = o.optJSONObject("data");
        return d != null && !o.has("id") && !o.has("rfidStock") && !o.has("status") ? d : o;
    }

    static Product parseProduct(String text) throws Exception {
        JSONObject o = body(text);
        Product p = new Product();
        p.id = str(o, "id");
        p.identifier = str(o, "productIdentifier");
        p.title = str(o, "title");
        p.baseUnit = str(o, "baseUnitOfMeasure");
        return p;
    }

    /** GET /warehouses: a bare array (or {data:[…]}); transit and closed locations are left out. */
    static List<Warehouse> parseWarehouses(String text) throws Exception {
        String t = text.trim();
        JSONArray rows = t.startsWith("[") ? new JSONArray(t) : new JSONObject(t).optJSONArray("data");
        List<Warehouse> out = new ArrayList<Warehouse>();
        if (rows == null) return out;
        for (int i = 0; i < rows.length(); i++) {
            JSONObject o = rows.optJSONObject(i);
            if (o == null) continue;
            String id = str(o, "id");
            String name = str(o, "name");
            if (!isUuid(id) || name == null || str(o, "closedAt") != null) continue;
            String type = str(o, "locationType");
            if (type != null && !"warehouse".equalsIgnoreCase(type)) continue;
            Warehouse w = new Warehouse();
            w.id = id.toLowerCase(Locale.ROOT);
            w.name = name;
            w.code = str(o, "code");
            out.add(w);
        }
        return out;
    }

    static Summary parseSummary(String text) throws Exception {
        JSONObject o = body(text);
        Summary s = new Summary();
        s.systemStock = o.optDouble("systemStock", 0);
        s.rfidStock = o.optDouble("rfidStock", 0);
        s.untaggedStock = o.optDouble("untaggedStock", 0);
        if (Double.isNaN(s.systemStock)) s.systemStock = 0;
        if (Double.isNaN(s.rfidStock)) s.rfidStock = 0;
        if (Double.isNaN(s.untaggedStock)) s.untaggedStock = 0;
        return s;
    }

    /**
     * Adds one ledger page to {@code led}: each row of warehouse {@code wh} splits its quantity
     * (positive in, negative out) evenly over its EPCs. Returns the cursor for the next page, or
     * -1 when there is none (empty page, or a bare array without a cursor).
     */
    static long parseLedgerPage(String text, String wh, Ledger led) throws Exception {
        String t = text.trim();
        JSONArray rows;
        long next = -1;
        if (t.startsWith("[")) {
            rows = new JSONArray(t);
        } else {
            JSONObject o = new JSONObject(t);
            rows = o.optJSONArray("data");
            if (!o.isNull("nextAfter")) next = o.optLong("nextAfter", -1);
        }
        if (rows == null || rows.length() == 0) return -1;
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row == null) continue;
            led.rows++;
            if (!wh.equalsIgnoreCase(row.optString("warehouseId", ""))) continue;
            JSONArray epcs = row.optJSONArray("epcs");
            if (epcs == null || epcs.length() == 0) continue;
            double per = row.optDouble("quantity", 0) / epcs.length();
            if (Double.isNaN(per)) continue;
            for (int k = 0; k < epcs.length(); k++) {
                Object e = epcs.opt(k);
                String epc = e instanceof JSONObject ? str((JSONObject) e, "epc") : e == null ? null : e.toString().trim();
                if (epc == null || epc.isEmpty() || "null".equals(epc)) continue;
                Double prev = led.balance.get(epc);
                led.balance.put(epc, (prev == null ? 0 : prev) + per);
            }
        }
        return next;
    }

    /** Step 4 answer: {1, baseQuantity} for an active tag in {@code wh}, else {0, 0}. */
    static double[] parseEpc(String text, String wh) throws Exception {
        JSONObject o = body(text);
        boolean active = "active".equalsIgnoreCase(o.optString("status", ""))
                && wh.equalsIgnoreCase(o.optString("warehouseId", ""));
        if (!active) return new double[] {0, 0};
        double q = o.optDouble("baseQuantity", 0);
        return new double[] {1, Double.isNaN(q) ? 0 : q};
    }

    static double round3(double v) {
        return Math.round(v * 1000) / 1000.0;
    }

    private static String str(JSONObject o, String key) {
        if (o.isNull(key)) return null;
        Object v = o.opt(key);
        if (v instanceof JSONObject || v instanceof JSONArray) return null;
        String s = o.optString(key, "").trim();
        return s.isEmpty() ? null : s;
    }

    // ------------------------------------------------------------------ formatting

    /** "31 thẻ · 93 cái", "0 thẻ (chưa có trên NW)". */
    public static String line(EpcStock s) {
        if (s == null) return null;
        if (!s.found) return "0 thẻ (sản phẩm chưa có trên NW)";
        StringBuilder b = new StringBuilder().append(s.epcCount).append(" thẻ");
        if (s.epcQuantity > 0) {
            b.append(" · ").append(CircaClient.qty(s.epcQuantity));
            if (s.baseUnit != null) b.append(' ').append(s.baseUnit);
        }
        if (!s.consistent) b.append(" (chưa khớp NW)");
        return b.toString();
    }
}
