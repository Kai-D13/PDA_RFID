package com.buymed.rfidtag;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UnsupportedEncodingException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.text.Collator;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Calls to the Circa POS API (api.v2.circa.vn) with a personal/service API key. All read-only,
 * except saving the RFID tag configuration of a product (v1.4.0):
 *  - GET /v1/authz/me                              stores the key can see
 *  - GET /v1/pos/{store}/qr/{code}                 QR code -> product, SKU, lot, expiry
 *  - GET /v1/inventory/admin/stock/search          stock of one product in one store
 *  - GET /v1/pos/{store}/product/{id}              name, pack size, images, unit conversions
 *  - POST /v1/inventory/history                    every stock movement of one product in one store
 *  - POST /v1/product/admin/[client-]rfid-tag-types/list     RFID tag type + tag unit of products
 *  - PUT  /v1/product/admin/{id}/[client-]rfid-tag-type      save them (global / this chain)
 *  - GET  /v1/product?query=name_or_id=…           product search for the tag screen
 * Parsing is split from transport so it can be unit-tested on the JVM.
 */
public final class CircaClient {
    public static final String BASE_URL = "https://api.v2.circa.vn";

    private CircaClient() {}

    // ------------------------------------------------------------------ models

    /** What a call needs from the settings; separate so the HTTP code also runs on a plain JVM. */
    public static final class Auth {
        final String header;
        final String storeId;
        final long clientId;
        final String storeName;

        public Auth(String header, String storeId, long clientId, String storeName) {
            this.header = header == null ? "" : header;
            this.storeId = storeId == null ? "" : storeId;
            this.clientId = clientId > 0 ? clientId : 1;
            this.storeName = storeName == null ? "" : storeName;
        }

        public static Auth of(Settings s) {
            return new Auth(s.circaAuthorizationHeader(), s.storeId(), s.circaClientId(), s.storeName());
        }
    }

    /** Outcome of one call; {@code value} is set only when {@code ok}. */
    public static final class Reply<T> {
        public boolean ok;
        public int http;
        public String errorCode;
        public String message;
        public boolean networkError;
        public long elapsedMs;
        public T value;
    }

    public static final class Store {
        public String id;
        public String code;
        public String name;
        public long clientId;

        /** Label used in lists and the header. */
        public String label() {
            return code == null || code.isEmpty() ? name : name + " (" + code + ")";
        }
    }

    public static final class QrInfo {
        public long productId = -1;
        public String productName;
        public String sku;
        public String lot;
        public String expiry;
        public String unit;
        public final ArrayList<String> images = new ArrayList<String>();
    }

    public static final class Unit {
        public String name;
        public double rate;
        public boolean base;
        public boolean rfid;
    }

    public static final class Detail {
        public long productId = -1;
        public String name;
        public String volumes;
        public String registration;
        public final ArrayList<String> images = new ArrayList<String>();
        public final ArrayList<Unit> units = new ArrayList<Unit>();

        /** Unit flagged for RFID on Circa, or null. */
        public Unit rfidUnit() {
            for (Unit u : units) if (u.rfid) return u;
            return null;
        }

        /** Unit by name (case-insensitive), or null. */
        public Unit unit(String name) {
            if (name == null) return null;
            for (Unit u : units) if (u.name != null && u.name.equalsIgnoreCase(name.trim())) return u;
            return null;
        }
    }

    /** One unit a product's RFID tag can be put on (tag configuration screen). */
    public static final class TagUnit {
        /** Unit conversion id; what the per-chain save sends. */
        public String id;
        public String name;
        /** Master unit code ("box", "lot"); what the global save sends. */
        public String code;
        public double rate;
        public boolean base;
        /** Currently the RFID unit. */
        public boolean selected;
    }

    /** RFID tag configuration of one product in one scope (global, or the chain of the key). */
    public static final class TagConfig {
        public long productId = -1;
        /** "temthuong" / "temgap", or null when not configured. */
        public String typeTag;
        public boolean configured;
        public String unitCode;
        public String unitName;
        /** "GLOBAL" / "CUSTOMER" as Circa reports it; may be null. */
        public String scope;
        /** Asked from the global list (true) or the per-chain list (false). */
        public boolean global;
        public long fetchedAt;
        public final ArrayList<TagUnit> units = new ArrayList<TagUnit>();

        public boolean hasTag() {
            return typeTag != null;
        }

        /** The unit flagged as RFID unit, else the one named like {@link #unitName}, else null. */
        public TagUnit selectedUnit() {
            for (TagUnit u : units) if (u.selected) return u;
            if (unitName != null) {
                for (TagUnit u : units) if (unitName.equalsIgnoreCase(u.name)) return u;
            }
            return null;
        }

        /** Name of the RFID unit: the configured name, else the flagged unit. */
        public String unitLabel() {
            if (unitName != null) return unitName;
            TagUnit u = selectedUnit();
            return u == null ? null : u.name;
        }

        /** The values really come from the global configuration (also when read through the chain list). */
        public boolean fromGlobal() {
            return scope != null ? "GLOBAL".equalsIgnoreCase(scope) : global;
        }
    }

    /** One product found by the search of the tag screen. */
    public static final class ProductHit {
        public long productId = -1;
        public String name;
        public String volumes;
    }

    public static final class Lot {
        /** Circa's "lot_date" as sent, e.g. "429457-080930". */
        public String lot;
        /** Lot number without the date suffix ("429457"); the whole lot_date when it has no date. */
        public String number;
        /** Expiry "dd/MM/yyyy" taken from the lot_date suffix, or null. */
        public String expiry;
        public String doc;
        public double onHand;
    }

    /** One lot in one location of one SKU: a line of the "Theo lô" list. */
    public static final class LotRow {
        public String lot;
        public String expiry;
        public String sku;
        public String location;
        public double onHand;
        /** yyyyMMdd for sorting; Integer.MAX_VALUE when the expiry is unknown. */
        int expiryKey = Integer.MAX_VALUE;
    }

    /** One stock movement from /v1/inventory/history. */
    public static final class Move {
        public long time;
        public String type;
        /** +1 stock in, -1 stock out, 0 neither. */
        public int sign;
        public double qty;
        public String lot;
        public String expiry;
        public String sku;
        public String location;
        public String ref;
        public String doc;
        /** The move is in the lost-stock location, which is not part of the store's stock. */
        public boolean missing;
        /** A shelf move whose other half is in the lost-stock location: stock written off as lost, or found again. */
        public boolean lost;

        public double signed() { return sign * qty; }
    }

    /** Every movement Circa has for one product in one store (it has no date filter). */
    public static final class History {
        public final ArrayList<Move> moves = new ArrayList<Move>();
        public double onHandNow;
        public String baseUnit;
        public long fetchedAt;
        public String storeId = "";
        public String storeName;
    }

    /** The last {@code days} days of a {@link History}, newest first, with the totals shown on top. */
    public static final class HistoryView {
        public final ArrayList<Move> moves = new ArrayList<Move>();
        public int days;
        public long from;
        public long to;
        public double opening;
        public double in;
        public double out;
        /** Net of moves inside the store (inbound -> shelf, shelf -> shelf); 0 unless Circa's log is incomplete. */
        public double internalNet;
        public double closing;
    }

    public static final class Location {
        public String code;
        public String name;
        public double onHand;
        /** The lost-stock location ({@link #MISSING_LOCATION}): shown, but not counted as stock. */
        public boolean missing;
        public final ArrayList<Lot> lots = new ArrayList<Lot>();
    }

    public static final class SkuStock {
        public String sku;
        /** Owner of the SKU ("CIRCA"); the history call needs it. */
        public String sellerCode;
        /** What the store holds: Circa's on-hand quantity less the lost stock. */
        public double onHand;
        /** Quantity in the lost-stock location. */
        public double missing;
        public final ArrayList<Location> locations = new ArrayList<Location>();
    }

    /**
     * Location Circa moves stock to when a count does not find it ("Kho thất lạc"). Circa keeps
     * that quantity in a SKU's on_hand_qty; the store does not have it, so it is taken out here.
     */
    static final String MISSING_LOCATION = "WH-MISSING";

    /** Stock of one product in one store, summed over its SKUs (one per seller). */
    public static final class Stock {
        public long productId = -1;
        public String baseUnit;
        /** What the store holds: Circa's on-hand quantity less the lost stock. */
        public double onHand;
        /** Quantity in the lost-stock location, over all SKUs. */
        public double missing;
        public double available;
        public final ArrayList<SkuStock> skus = new ArrayList<SkuStock>();
        public long fetchedAt;
        /** Store the numbers belong to; stock from another store must never be shown as current. */
        public String storeId = "";
        public String storeName;
    }

    // ------------------------------------------------------------------ calls

    public static Reply<List<Store>> stores(Auth s) {
        Reply<List<Store>> r = new Reply<List<Store>>();
        String text = get(s, "/v1/authz/me", r);
        if (text == null) return r;
        try {
            r.value = parseStores(text);
            r.ok = true;
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    public static Reply<QrInfo> qr(Auth s, String code) {
        Reply<QrInfo> r = new Reply<QrInfo>();
        String text = get(s, "/v1/pos/" + enc(s.storeId) + "/qr/" + enc(code), r);
        if (text == null) {
            // Circa answers unknown codes with a generic HTTP 500, so say both possibilities.
            if (!r.networkError && r.http >= 500) {
                r.message = "Circa không tra được mã này (mã chưa có trên Circa, hoặc hệ thống Circa đang lỗi).";
            }
            return r;
        }
        try {
            r.value = parseQr(text);
            r.ok = r.value.productId >= 0;
            if (!r.ok) {
                r.errorCode = "NO_PRODUCT";
                r.message = "Circa không trả về product_id cho mã này.";
            }
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    public static Reply<Stock> stock(Auth s, long productId) {
        Reply<Stock> r = new Reply<Stock>();
        String text = get(s, stockPath(s.storeId, productId), r);
        if (text == null) return r;
        try {
            r.value = parseStock(text, productId);
            r.value.fetchedAt = System.currentTimeMillis();
            r.value.storeId = s.storeId;
            r.value.storeName = s.storeName;
            r.ok = true;
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    public static Reply<Detail> detail(Auth s, long productId) {
        Reply<Detail> r = new Reply<Detail>();
        String text = get(s, "/v1/pos/" + enc(s.storeId) + "/product/" + productId, r);
        if (text == null) return r;
        try {
            r.value = parseDetail(text);
            r.ok = true;
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    /**
     * All stock movements of one product of one seller in the store. The API returns the whole
     * log (no date filter, no paging), so the caller cuts it down with {@link #historyView}.
     */
    public static Reply<History> history(Auth s, long productId, String sellerCode) {
        Reply<History> r = new Reply<History>();
        String body;
        try {
            body = new JSONObject().put("pos_id", s.storeId).put("product_id", productId)
                    .put("seller_code", sellerCode == null ? "" : sellerCode).toString();
        } catch (Exception e) {
            bad(r, e);
            return r;
        }
        String text = request(s, "POST", "/v1/inventory/history", body, MAX_HISTORY_BYTES, r);
        if (text == null) {
            if (TOO_LARGE.equals(r.errorCode)) {
                r.message = "Sản phẩm có quá nhiều giao dịch để tải trên máy này. Xem lịch sử trên Circa POS.";
            }
            return r;
        }
        try {
            r.value = parseHistory(text, productId);
            r.value.fetchedAt = System.currentTimeMillis();
            r.value.storeId = s.storeId;
            r.value.storeName = s.storeName;
            r.ok = true;
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    // ------------------------------------------------------------------ RFID tag configuration

    static final String TAG_DENIED = "Khóa API Circa không có quyền với cấu hình tem RFID";

    static String tagListPath(boolean global) {
        return "/v1/product/admin/" + (global ? "rfid-tag-types" : "client-rfid-tag-types") + "/list";
    }

    static String tagSavePath(long productId, boolean global) {
        return "/v1/product/admin/" + productId + (global ? "/rfid-tag-type" : "/client-rfid-tag-type");
    }

    /**
     * Tag type + RFID unit of one product, global or of the chain of the key. {@code fast} uses
     * short timeouts: it runs inside a scan, where the local table is the fallback.
     */
    public static Reply<TagConfig> tagConfig(Auth s, long productId, boolean global, boolean fast) {
        Reply<TagConfig> r = new Reply<TagConfig>();
        String body = "{\"product_ids\":[" + productId + "]}";
        String text = tagRequest(s, "POST", tagListPath(global), body, fast, r);
        if (text == null) return r;
        try {
            List<TagConfig> all = parseTagConfigs(text, global);
            for (TagConfig c : all) {
                if (c.productId == productId) r.value = c;
            }
            if (r.value == null) {
                r.errorCode = "NOT_FOUND";
                r.message = "Circa không có sản phẩm " + productId + ".";
                return r;
            }
            r.value.fetchedAt = System.currentTimeMillis();
            r.ok = true;
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    /** Saves tag type + RFID unit; the value is the configuration as Circa stored it. */
    public static Reply<TagConfig> saveTagConfig(Auth s, long productId, boolean global, String typeTag, TagUnit unit) {
        Reply<TagConfig> r = new Reply<TagConfig>();
        String body;
        try {
            body = tagBody(productId, global, typeTag, unit);
        } catch (Exception e) {
            bad(r, e);
            return r;
        }
        String text = tagRequest(s, "PUT", tagSavePath(productId, global), body, false, r);
        if (text == null) return r;
        try {
            r.value = parseTagConfig(new JSONObject(text).getJSONObject("data"), global);
            r.value.fetchedAt = System.currentTimeMillis();
            r.ok = true;
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    /** Body of the save call, field for field what the Circa admin page sends. */
    static String tagBody(long productId, boolean global, String typeTag, TagUnit unit) throws Exception {
        JSONObject o = new JSONObject().put("product_id", productId).put("type_tag", typeTag);
        if (global) {
            o.put("rfid_unit_code", unit.code == null ? "" : unit.code);
            o.put("rfid_unit_name", unit.name == null ? "" : unit.name);
        } else {
            o.put("rfid_unit_id", unit.id == null ? "" : unit.id);
        }
        return o.toString();
    }

    /** Products whose name or id matches {@code text} (first 20). */
    public static Reply<List<ProductHit>> searchProducts(Auth s, String text) {
        Reply<List<ProductHit>> r = new Reply<List<ProductHit>>();
        // "," separates the filters of the query parameter.
        String q = "order-product-id=asc,name_or_id=" + (text == null ? "" : text.replace(',', ' ').trim());
        String out = get(s, "/v1/product?page=1&limit=20&query=" + enc(q), r);
        if (out == null) {
            if (r.http == 403) r.message = "Khóa API Circa không có quyền tìm sản phẩm theo tên. Nhập product ID.";
            return r;
        }
        try {
            r.value = parseProducts(out);
            r.ok = true;
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    // ------------------------------------------------------------------ sync of the local table

    /** One page of the chain's catalogue, ids and names only ({@code GET /v1/product/products}). */
    public static final class ProductPage {
        public final ArrayList<ProductHit> items = new ArrayList<ProductHit>();
        /** Cursor of the next page; null on the last one. */
        public String next;
        /** Number of products in the catalogue; -1 when it was not asked for. */
        public int total = -1;
    }

    /** The most the catalogue list returns per call. */
    static final int PAGE_LIMIT = 100;

    static String productPagePath(String cursor, boolean withTotal) {
        return "/v1/product/products?limit=" + PAGE_LIMIT + (withTotal ? "&include_total=true" : "")
                + (cursor == null || cursor.isEmpty() ? "" : "&cursor=" + enc(cursor));
    }

    /**
     * Catalogue page after {@code cursor} (null = first page), ordered by product id. It is the
     * light list (~500 bytes a product); the one the admin page uses sends ~20 KB a product.
     */
    public static Reply<ProductPage> productPage(Auth s, String cursor, boolean withTotal) {
        Reply<ProductPage> r = new Reply<ProductPage>();
        String text = get(s, productPagePath(cursor, withTotal), r);
        if (text == null) return r;
        try {
            r.value = parseProductPage(text);
            r.ok = true;
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    static ProductPage parseProductPage(String text) throws Exception {
        JSONObject data = new JSONObject(text).getJSONObject("data");
        ProductPage p = new ProductPage();
        JSONArray items = data.optJSONArray("items");
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject o = items.optJSONObject(i);
            if (o == null) continue;
            ProductHit h = new ProductHit();
            h.productId = o.optLong("product_id", -1);
            h.name = str(o, "name");
            if (h.productId >= 0) p.items.add(h);
        }
        p.next = str(data, "next_cursor");
        p.total = data.has("total") && !data.isNull("total") ? data.optInt("total", -1) : -1;
        return p;
    }

    static String tagListBody(List<Long> ids) {
        StringBuilder b = new StringBuilder(ids.size() * 8 + 20).append("{\"product_ids\":[");
        for (int i = 0; i < ids.size(); i++) {
            if (i > 0) b.append(',');
            b.append(ids.get(i).longValue());
        }
        return b.append("]}").toString();
    }

    /**
     * Tag configuration of many products in one call (the list endpoint has no paging of its
     * own: it answers exactly the ids it is sent). Ids Circa does not know are left out.
     */
    public static Reply<List<TagConfig>> tagConfigs(Auth s, List<Long> ids, boolean global) {
        Reply<List<TagConfig>> r = new Reply<List<TagConfig>>();
        String text = tagRequest(s, "POST", tagListPath(global), tagListBody(ids), false, r);
        if (text == null) return r;
        try {
            r.value = parseTagConfigs(text, global);
            r.ok = true;
        } catch (Exception e) {
            bad(r, e);
        }
        return r;
    }

    /**
     * The admin page calls these endpoints as app "admin"; this app is "pos" everywhere else. Not
     * known which one an API key needs here, so a refusal as "pos" is tried once more as "admin".
     */
    private static String tagRequest(Auth s, String method, String path, String body, boolean fast, Reply<?> r) {
        String text = request(s, method, path, body, 0, "pos", fast, r);
        if (text == null && r.http == 403) {
            Reply<Object> second = new Reply<Object>();
            text = request(s, method, path, body, 0, "admin", fast, second);
            r.http = second.http;
            r.errorCode = second.errorCode;
            r.message = second.message;
            r.networkError = second.networkError;
            r.elapsedMs += second.elapsedMs;
        }
        if (text == null && r.http == 403) r.message = TAG_DENIED + ".";
        return text;
    }

    static List<TagConfig> parseTagConfigs(String text, boolean global) throws Exception {
        JSONObject data = new JSONObject(text).getJSONObject("data");
        ArrayList<TagConfig> out = new ArrayList<TagConfig>();
        JSONArray items = data.optJSONArray("items");
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject o = items.optJSONObject(i);
            if (o != null) out.add(parseTagConfig(o, global));
        }
        return out;
    }

    static TagConfig parseTagConfig(JSONObject o, boolean global) {
        TagConfig c = new TagConfig();
        c.global = global;
        c.productId = o.optLong("product_id", -1);
        c.typeTag = normalizeTag(str(o, "type_tag"));
        c.configured = o.optBoolean("configured", c.typeTag != null);
        c.unitCode = str(o, "rfid_unit_code");
        c.unitName = str(o, "rfid_unit_name");
        c.scope = str(o, "rfid_config_scope");
        // The global list sends the units as "rfid_unit_options", the chain list as "retail_units".
        JSONArray units = o.optJSONArray(global ? "rfid_unit_options" : "retail_units");
        if (units == null || units.length() == 0) units = o.optJSONArray(global ? "retail_units" : "rfid_unit_options");
        for (int i = 0; units != null && i < units.length(); i++) {
            JSONObject u = units.optJSONObject(i);
            if (u == null) continue;
            String status = str(u, "status");
            if (status != null && !"ACTIVE".equalsIgnoreCase(status)) continue;
            TagUnit x = new TagUnit();
            x.id = str(u, "id");
            x.name = str(u, "unit");
            x.code = str(u, "master_unit_code");
            if (x.code == null) x.code = str(u, "code");
            x.rate = u.optDouble("convert_rate", 0);
            x.base = u.optBoolean("base_unit", false);
            x.selected = u.optBoolean("is_rfid_unit", false);
            if (x.name != null) c.units.add(x);
        }
        // Smallest unit first, like the pack hierarchy: hộp, lốc, thùng.
        Collections.sort(c.units, new Comparator<TagUnit>() {
            @Override public int compare(TagUnit a, TagUnit b) { return Double.compare(a.rate, b.rate); }
        });
        return c;
    }

    static List<ProductHit> parseProducts(String text) throws Exception {
        JSONObject data = new JSONObject(text).getJSONObject("data");
        ArrayList<ProductHit> out = new ArrayList<ProductHit>();
        JSONArray list = data.optJSONArray("products");
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o == null) continue;
            ProductHit h = new ProductHit();
            h.productId = o.optLong("product_id", -1);
            h.name = str(o, "name");
            h.volumes = str(o, "volumes");
            if (h.productId > 0) out.add(h);
        }
        return out;
    }

    /** "temthuong" / "temgap" in whatever spelling Circa has stored; null = not configured. */
    static String normalizeTag(String v) {
        if (v == null) return null;
        String n = v.trim().toLowerCase(Locale.ROOT);
        if (n.isEmpty()) return null;
        if (n.equals("temthuong") || n.equals("0") || n.equals("tem thường") || n.equals("tem thuong")) return "temthuong";
        if (n.equals("temgap") || n.equals("1") || n.equals("tem gập") || n.equals("tem gap")) return "temgap";
        return n;
    }

    /** "Tem thường" / "Tem gập" / "Chưa cấu hình". */
    public static String tagLabel(String typeTag) {
        if (typeTag == null) return "Chưa cấu hình";
        if ("temthuong".equalsIgnoreCase(typeTag)) return "Tem thường";
        if ("temgap".equalsIgnoreCase(typeTag)) return "Tem gập";
        return typeTag;
    }

    /** "Tem gập · lốc", "Tem gập" (no unit) or "Chưa cấu hình". */
    public static String tagLine(String typeTag, String unitName) {
        if (typeTag == null) return tagLabel(null);
        return tagLabel(typeTag) + (unitName == null || unitName.isEmpty() ? "" : " · " + unitName);
    }

    /** "1 lốc = 4 hộp", "đơn vị nhỏ nhất" for the base unit, or "" when the conversion is unknown. */
    public static String unitNote(TagUnit u, List<TagUnit> all) {
        if (u == null) return "";
        if (u.base) return "đơn vị nhỏ nhất";
        TagUnit base = null;
        for (TagUnit x : all) if (x.base) base = x;
        if (base == null || base.name == null || u.rate <= 0) return "";
        return "1 " + u.name + " = " + qty(u.rate) + " " + base.name;
    }

    /**
     * What a save would change, e.g. "Tem gập → Tem thường · lốc → hộp"; only the parts that
     * differ. Empty when nothing changes.
     */
    public static String changeSummary(TagConfig c, String typeTag, TagUnit unit) {
        StringBuilder b = new StringBuilder();
        String oldTag = c == null ? null : c.typeTag;
        if (typeTag != null && !typeTag.equalsIgnoreCase(String.valueOf(oldTag))) {
            b.append(tagLabel(oldTag)).append(" → ").append(tagLabel(typeTag));
        }
        TagUnit old = c == null ? null : c.selectedUnit();
        if (unit != null && !sameUnit(old, unit)) {
            if (b.length() > 0) b.append(" · ");
            String oldName = old != null ? old.name : c != null && c.unitName != null ? c.unitName : "chưa chọn";
            b.append(oldName).append(" → ").append(unit.name);
        }
        return b.toString();
    }

    static boolean sameUnit(TagUnit a, TagUnit b) {
        if (a == null || b == null) return a == b;
        if (a.id != null && b.id != null) return a.id.equals(b.id);
        return a.name != null && a.name.equalsIgnoreCase(b.name);
    }

    /**
     * The configuration that applies to the chain: its own when it has a tag type, else the
     * global one; null when neither has a tag type.
     */
    public static TagConfig effective(TagConfig client, TagConfig global) {
        if (client != null && client.hasTag()) return client;
        if (global != null && global.hasTag()) return global;
        return null;
    }

    /** Stock search filtered by exact product id (the API ignores a "product_id" filter; "product_ids" works). */
    static String stockPath(String storeId, long productId) {
        String query = "pos_id=" + storeId + ",product_ids=" + productId + ",include_negative_qty=true,";
        return "/v1/inventory/admin/stock/search?query=" + enc(query) + "&limit=50&page=1";
    }

    // ------------------------------------------------------------------ transport

    /** The history of a fast-moving product is the one answer that can get big (~2 KB per movement). */
    static final int MAX_HISTORY_BYTES = 8 * 1024 * 1024;
    static final String TOO_LARGE = "TOO_LARGE";

    /** GET and return the body on HTTP 2xx with success=true; otherwise fill the error fields and return null. */
    private static String get(Auth s, String path, Reply<?> r) {
        return request(s, "GET", path, null, 0, r);
    }

    private static String request(Auth s, String method, String path, String body, int maxBytes, Reply<?> r) {
        return request(s, method, path, body, maxBytes, "pos", false, r);
    }

    /**
     * One call; {@code body} (JSON) is sent when not null. {@code maxBytes} > 0 refuses a longer
     * answer with {@link #TOO_LARGE} instead of filling the heap of a small PDA.
     */
    private static String request(Auth s, String method, String path, String body, int maxBytes, String app,
            boolean fast, Reply<?> r) {
        long start = System.currentTimeMillis();
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(BASE_URL + path).openConnection();
            c.setConnectTimeout(fast ? 3000 : 6000);
            c.setReadTimeout(fast ? 4000 : body != null ? 20000 : 12000);
            c.setRequestMethod(method);
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("Authorization", s.header);
            c.setRequestProperty("X-Circa-App", app);
            c.setRequestProperty("X-Client-Id", String.valueOf(s.clientId));
            if (!s.storeId.isEmpty()) c.setRequestProperty("X-Store-Id", s.storeId);
            if (body != null) {
                byte[] out = body.getBytes("UTF-8");
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.setFixedLengthStreamingMode(out.length);
                OutputStream os = c.getOutputStream();
                try {
                    os.write(out);
                } finally {
                    os.close();
                }
            }
            r.http = c.getResponseCode();
            InputStream in = r.http >= 400 ? c.getErrorStream() : c.getInputStream();
            String text;
            if (in == null) {
                text = "";
            } else if (maxBytes > 0) {
                text = readLimited(in, maxBytes);
                if (text == null) {
                    r.ok = false;
                    r.errorCode = TOO_LARGE;
                    r.message = "Phản hồi Circa quá lớn.";
                    return null;
                }
            } else {
                text = ApiClient.readAll(in);
            }
            if (r.http >= 200 && r.http < 300 && isSuccess(text)) return text;
            describeError(r.http, text, r);
            return null;
        } catch (IOException e) {
            ApiClient.Response tmp = new ApiClient.Response();
            tmp.http = r.http;
            ApiClient.describeFailure(e, ApiClient.hostOf(BASE_URL), "Circa", tmp);
            r.ok = false;
            r.errorCode = tmp.errorCode;
            r.message = tmp.message;
            r.networkError = tmp.networkError;
            return null;
        } catch (RuntimeException e) {
            // Android's HTTP stack throws IllegalArgumentException for a header value it rejects
            // (e.g. a key with characters Settings.headerSafe did not catch); never crash on it.
            r.ok = false;
            r.errorCode = "BAD_REQUEST";
            r.message = e instanceof IllegalArgumentException
                    ? "Khóa API Circa hoặc mã kho có ký tự không hợp lệ. Nhập lại khóa trong Cài đặt."
                    : "Không gọi được Circa: " + e;
            return null;
        } finally {
            if (c != null) c.disconnect();
            r.elapsedMs = System.currentTimeMillis() - start;
        }
    }

    /** Body as text, or null (stream closed) once it passes {@code max} bytes. */
    private static String readLimited(InputStream in, int max) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        try {
            while ((n = in.read(buf)) > 0) {
                if (b.size() + n > max) return null;
                b.write(buf, 0, n);
            }
        } finally {
            in.close();
        }
        return new String(b.toByteArray(), ProductStore.UTF8);
    }

    private static boolean isSuccess(String text) {
        try {
            return new JSONObject(text).optBoolean("success", false);
        } catch (Exception e) {
            return false;
        }
    }

    /** Turns an HTTP error / success=false body into a message a warehouse user can act on. */
    static void describeError(int http, String text, Reply<?> r) {
        r.ok = false;
        String code = null, msg = null;
        try {
            JSONObject o = new JSONObject(text);
            JSONArray errs = o.optJSONArray("errors");
            JSONObject e = errs != null && errs.length() > 0 ? errs.optJSONObject(0) : null;
            if (e != null) {
                code = str(e, "code");
                msg = str(e, "message");
            }
        } catch (Exception ignored) {
            // non-JSON body (proxy page etc.)
        }
        r.errorCode = code != null ? code : "HTTP_" + http;
        if (http == 401 || "invalid_token".equalsIgnoreCase(code)) {
            r.message = "Khóa API Circa sai hoặc đã hết hạn. Quét QR cài đặt mới hoặc sửa trong Cài đặt.";
        } else if (http == 403) {
            r.message = "Khóa API Circa không có quyền với kho này. Chọn kho khác hoặc xin cấp quyền.";
        } else if (http == 429) {
            r.message = "Circa đang giới hạn số lần gọi. Đợi vài giây rồi quét lại.";
        } else {
            r.message = "Circa lỗi " + (http > 0 ? "HTTP " + http : "") + (msg != null ? " — " + msg : "");
        }
    }

    private static void bad(Reply<?> r, Exception e) {
        r.ok = false;
        r.value = null;
        r.errorCode = "BAD_RESPONSE";
        r.message = "Phản hồi Circa không hợp lệ: " + e.getMessage();
    }

    static String enc(String s) {
        try {
            return URLEncoder.encode(s == null ? "" : s, "UTF-8").replace("+", "%20");
        } catch (UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }

    // ------------------------------------------------------------------ parsing

    static List<Store> parseStores(String text) throws Exception {
        JSONObject data = new JSONObject(text).getJSONObject("data");
        ArrayList<Store> out = new ArrayList<Store>();
        JSONArray clients = data.optJSONArray("clients");
        for (int i = 0; clients != null && i < clients.length(); i++) {
            JSONObject c = clients.getJSONObject(i);
            long clientId = c.optLong("client_id", 1);
            JSONArray stores = c.optJSONArray("stores");
            for (int j = 0; stores != null && j < stores.length(); j++) {
                JSONObject o = stores.getJSONObject(j);
                Store st = new Store();
                st.id = str(o, "id");
                st.code = str(o, "code");
                st.name = str(o, "name");
                if (st.name == null) st.name = st.code != null ? st.code : st.id;
                st.clientId = clientId;
                if (st.id != null) out.add(st);
            }
        }
        final Collator coll = Collator.getInstance(new Locale("vi"));
        Collections.sort(out, new Comparator<Store>() {
            @Override public int compare(Store a, Store b) { return coll.compare(a.name, b.name); }
        });
        return out;
    }

    static QrInfo parseQr(String text) throws Exception {
        JSONObject d = new JSONObject(text).getJSONObject("data");
        QrInfo q = new QrInfo();
        q.productId = d.optLong("product_id", -1);
        if (q.productId == 0) q.productId = -1;
        q.productName = str(d, "product_name");
        q.sku = str(d, "sku");
        q.lot = str(d, "lot");
        q.expiry = str(d, "expired_date");
        q.unit = str(d, "unit_name");
        strings(d.optJSONArray("image_urls"), q.images);
        return q;
    }

    static Detail parseDetail(String text) throws Exception {
        JSONObject d = new JSONObject(text).getJSONObject("data");
        Detail p = new Detail();
        p.productId = d.optLong("product_id", -1);
        p.name = str(d, "name");
        p.volumes = str(d, "volumes");
        p.registration = str(d, "registration_number");
        strings(d.optJSONArray("image_urls"), p.images);
        JSONArray units = d.optJSONArray("retail_units");
        for (int i = 0; units != null && i < units.length(); i++) {
            JSONObject u = units.optJSONObject(i);
            if (u == null) continue;
            Unit x = new Unit();
            x.name = str(u, "unit");
            x.rate = u.optDouble("convert_rate", 0);
            x.base = u.optBoolean("base_unit", false);
            x.rfid = u.optBoolean("is_rfid_unit", false);
            if (x.name != null) p.units.add(x);
        }
        return p;
    }

    static Stock parseStock(String text, long productId) throws Exception {
        JSONObject data = new JSONObject(text).getJSONObject("data");
        Stock s = new Stock();
        s.productId = productId;
        JSONArray list = data.optJSONArray("list");
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject o = list.getJSONObject(i);
            // Belt and braces: never sum another product's stock if the filter is ignored.
            if (o.optLong("product_id", -1) != productId) continue;
            SkuStock k = new SkuStock();
            k.sku = str(o, "sku");
            k.sellerCode = str(o, "seller_code");
            k.onHand = o.optDouble("on_hand_qty", 0);
            if (s.baseUnit == null) s.baseUnit = str(o, "base_unit");
            JSONArray items = o.optJSONArray("items");
            for (int j = 0; items != null && j < items.length(); j++) {
                JSONObject it = items.getJSONObject(j);
                Location loc = new Location();
                loc.code = str(it, "location_code");
                loc.name = str(it, "location_name");
                loc.onHand = it.optDouble("on_hand_qty", 0);
                loc.missing = MISSING_LOCATION.equalsIgnoreCase(loc.code);
                if (loc.missing) k.missing += loc.onHand;
                JSONArray det = it.optJSONArray("details");
                for (int m = 0; det != null && m < det.length(); m++) {
                    JSONObject l = det.getJSONObject(m);
                    Lot lot = new Lot();
                    lot.lot = str(l, "lot_date");
                    String[] parts = splitLot(lot.lot);
                    lot.number = parts[0];
                    lot.expiry = parts[1];
                    lot.doc = str(l, "doc_code");
                    lot.onHand = l.optDouble("on_hand_qty", 0);
                    loc.lots.add(lot);
                }
                k.locations.add(loc);
            }
            k.onHand -= k.missing;
            s.onHand += k.onHand;
            s.missing += k.missing;
            s.available += o.optDouble("available_qty", 0);
            s.skus.add(k);
        }
        return s;
    }

    /**
     * Circa writes a lot as "lot number-ddMMyy" ("429457-080930" expires 08/09/2030).
     * Returns {number, "dd/MM/yyyy"}; {lotDate, null} when there is no valid date suffix.
     */
    static String[] splitLot(String lotDate) {
        if (lotDate == null) return new String[] {null, null};
        int dash = lotDate.lastIndexOf('-');
        if (dash > 0 && lotDate.length() - dash - 1 == 6) {
            String d = lotDate.substring(dash + 1);
            boolean digits = true;
            for (int i = 0; i < 6; i++) if (d.charAt(i) < '0' || d.charAt(i) > '9') digits = false;
            if (digits) {
                int day = Integer.parseInt(d.substring(0, 2));
                int month = Integer.parseInt(d.substring(2, 4));
                if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
                    return new String[] {lotDate.substring(0, dash),
                            d.substring(0, 2) + "/" + d.substring(2, 4) + "/20" + d.substring(4)};
                }
            }
        }
        return new String[] {lotDate, null};
    }

    /** "dd/MM/yyyy" -> yyyyMMdd, or Integer.MAX_VALUE so unknown dates sort last. */
    private static int expiryKey(String expiry) {
        if (expiry == null || expiry.length() != 10) return Integer.MAX_VALUE;
        try {
            return Integer.parseInt(expiry.substring(6)) * 10000 + Integer.parseInt(expiry.substring(3, 5)) * 100
                    + Integer.parseInt(expiry.substring(0, 2));
        } catch (NumberFormatException e) {
            return Integer.MAX_VALUE;
        }
    }

    /**
     * The stock as a flat list, one row per lot in a location of a SKU, nearest expiry first
     * (the one to pick first). Rows without stock are left out, and so is lost stock: nobody
     * can pick it.
     */
    public static List<LotRow> lotRows(Stock s) {
        ArrayList<LotRow> out = new ArrayList<LotRow>();
        if (s == null) return out;
        for (SkuStock k : s.skus) {
            for (Location loc : k.locations) {
                if (loc.missing) continue;
                for (Lot lot : loc.lots) {
                    if (Math.abs(lot.onHand) < 1e-9) continue;
                    LotRow r = new LotRow();
                    r.lot = lot.number != null ? lot.number : lot.lot;
                    r.expiry = lot.expiry;
                    r.expiryKey = expiryKey(lot.expiry);
                    r.sku = k.sku;
                    r.location = loc.name != null ? loc.name : loc.code;
                    r.onHand = lot.onHand;
                    out.add(r);
                }
            }
        }
        Collections.sort(out, new Comparator<LotRow>() {
            @Override public int compare(LotRow a, LotRow b) {
                if (a.expiryKey != b.expiryKey) return a.expiryKey < b.expiryKey ? -1 : 1;
                int c = cmp(a.lot, b.lot);
                if (c != 0) return c;
                c = cmp(a.sku, b.sku);
                return c != 0 ? c : cmp(a.location, b.location);
            }
        });
        return out;
    }

    private static int cmp(String a, String b) {
        return (a == null ? "" : a).compareTo(b == null ? "" : b);
    }

    /**
     * Seller codes to ask the history for. A product with no stock left has no SKU row to read
     * the seller from; an empty code is tried then.
     */
    static List<String> sellers(Stock stock) {
        ArrayList<String> out = new ArrayList<String>();
        for (SkuStock k : stock.skus) {
            String seller = k.sellerCode;
            // SKU codes are "<seller>.<code>" ("CIRCA.NUL-XYZ-001").
            if (seller == null && k.sku != null && k.sku.indexOf('.') > 0) seller = k.sku.substring(0, k.sku.indexOf('.'));
            if (seller != null && !out.contains(seller)) out.add(seller);
        }
        if (out.isEmpty()) out.add("");
        return out;
    }

    static History parseHistory(String text, long productId) throws Exception {
        JSONObject data = new JSONObject(text).getJSONObject("data");
        History h = new History();
        JSONArray rows = data.optJSONArray("allocations");
        // "ref|sku|lot|sign" of every move in the lost-stock location, to find its other half.
        ArrayList<String> lostKeys = new ArrayList<String>();
        ArrayList<String> keys = new ArrayList<String>();
        for (int i = 0; rows != null && i < rows.length(); i++) {
            JSONObject o = rows.optJSONObject(i);
            // Same guard as the stock: never mix in another product if the filter is ignored.
            if (o == null || o.optLong("product_id", productId) != productId) continue;
            Move m = new Move();
            String at = str(o, "created_at");
            if (at == null) at = str(o, "updated_at");
            m.time = parseIso(at);
            if (m.time <= 0) continue;
            m.type = str(o, "type");
            String dir = str(o, "quantity_change_direction");
            m.sign = "INCREASE".equalsIgnoreCase(dir) ? 1 : "DECREASE".equalsIgnoreCase(dir) ? -1 : 0;
            m.qty = o.optDouble("base_quantity", 0);
            String lotDate = str(o, "lot_date");
            String[] lot = splitLot(lotDate);
            m.lot = lot[0];
            m.expiry = lot[1];
            m.sku = str(o, "sku_code");
            JSONObject loc = o.optJSONObject("location");
            if (loc != null) {
                m.location = str(loc, "name");
                String code = str(loc, "code");
                if (m.location == null) m.location = code;
                m.missing = MISSING_LOCATION.equalsIgnoreCase(code);
            }
            m.ref = str(o, "ref_number");
            JSONObject sd = o.optJSONObject("simple_location_detail");
            if (sd != null) m.doc = str(sd, "doc_code");
            h.moves.add(m);
            // The other half of a move has the same document, SKU and lot, and the opposite direction.
            String key = m.ref == null || m.sign == 0 ? null : m.ref + "|" + m.sku + "|" + lotDate + "|";
            keys.add(key == null ? null : key + m.sign);
            if (key != null && m.missing) lostKeys.add(key + (-m.sign));
        }
        for (int i = 0; i < h.moves.size(); i++) {
            Move m = h.moves.get(i);
            m.lost = !m.missing && isAdjustment(m.type) && keys.get(i) != null && lostKeys.contains(keys.get(i));
        }
        return h;
    }

    /** A quantity correction (document "ADQ..."): a stock count, or stock moved to / from the lost-stock location. */
    static boolean isAdjustment(String type) {
        return "CHANGE_QUANTITY_INCREASE".equals(type) || "CHANGE_QUANTITY_DECREASE".equals(type);
    }

    /**
     * "2026-11-11T07:49:22.833965Z" (also "+07:00" style offsets) -> epoch ms, 0 when unreadable.
     * Done by hand: SimpleDateFormat has no pattern for 6 fraction digits on API 21.
     */
    static long parseIso(String s) {
        if (s == null || s.length() < 19) return 0;
        try {
            Calendar c = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
            c.clear();
            c.set(Integer.parseInt(s.substring(0, 4)), Integer.parseInt(s.substring(5, 7)) - 1,
                    Integer.parseInt(s.substring(8, 10)), Integer.parseInt(s.substring(11, 13)),
                    Integer.parseInt(s.substring(14, 16)), Integer.parseInt(s.substring(17, 19)));
            long ms = c.getTimeInMillis();
            int i = 19;
            if (i < s.length() && s.charAt(i) == '.') {
                int start = ++i;
                while (i < s.length() && s.charAt(i) >= '0' && s.charAt(i) <= '9') i++;
                String frac = (s.substring(start, i) + "000").substring(0, 3);
                ms += Integer.parseInt(frac);
            }
            if (i < s.length() && (s.charAt(i) == '+' || s.charAt(i) == '-') && s.length() >= i + 6) {
                int off = Integer.parseInt(s.substring(i + 1, i + 3)) * 60 + Integer.parseInt(s.substring(i + 4, i + 6));
                ms -= (s.charAt(i) == '+' ? 1 : -1) * off * 60000L;
            }
            return ms;
        } catch (RuntimeException e) {
            return 0;
        }
    }

    /** Moves that only shift stock inside the store; they do not change what the store holds. */
    static boolean isInternal(String type) {
        return "COMPLETED_PURCHASE_ORDER".equals(type) || "COMPLETED_PUT".equals(type)
                || "COMPLETED_TRANSFER_IN".equals(type) || "TRANSFER_LOCATION_IN".equals(type)
                || "TRANSFER_LOCATION_OUT".equals(type);
    }

    /** Vietnamese name of a movement type; an unknown type is shown as Circa sends it. */
    public static String moveLabel(String type) {
        if (type == null) return "Không rõ loại";
        if ("PURCHASE_ORDER".equals(type)) return "Nhận hàng PO";
        if ("COMPLETED_PURCHASE_ORDER".equals(type)) return "Rời khu nhận (PO)";
        if ("COMPLETED_PUT".equals(type)) return "Cất lên kệ";
        if ("SALE_ORDERED".equals(type)) return "Bán hàng";
        if ("TRANSFER_OUT".equals(type)) return "Chuyển kho đi";
        if ("TRANSFER_IN".equals(type)) return "Nhận chuyển kho";
        if ("COMPLETED_TRANSFER_IN".equals(type)) return "Rời khu nhận (chuyển kho)";
        if ("TRANSFER_LOCATION_IN".equals(type)) return "Chuyển vị trí (đến)";
        if ("TRANSFER_LOCATION_OUT".equals(type)) return "Chuyển vị trí (đi)";
        if ("CHANGE_QUANTITY_INCREASE".equals(type)) return "Điều chỉnh tăng";
        if ("CHANGE_QUANTITY_DECREASE".equals(type)) return "Điều chỉnh giảm";
        return type;
    }

    /** Name of a movement line: stock written off as lost, or found again, is said in so many words. */
    public static String moveTitle(Move m) {
        if (m.lost && m.sign < 0) return "Chuyển sang thất lạc";
        if (m.lost && m.sign > 0) return "Tìm lại từ thất lạc";
        return moveLabel(m.type);
    }

    /** "thất lạc 25 viên" when Circa holds lost stock of the product in this store, else null. */
    public static String missingNote(Stock s) {
        if (s == null || Math.abs(s.missing) < 1e-9) return null;
        return "thất lạc " + qty(s.missing) + (s.baseUnit != null ? " " + s.baseUnit : "");
    }

    /**
     * The movements of the last {@code days} days before {@code now}, newest first, and the totals:
     * opening = stock now - everything that happened in the period; "in"/"out" count only moves
     * that cross the store's door, so opening + in - out (+ internalNet) = closing.
     * Moves in the lost-stock location are left out: that stock is not the store's (the stock
     * now does not count it either), so stock written off as lost is one "out" from the shelf.
     */
    public static HistoryView historyView(History h, long now, int days) {
        HistoryView v = new HistoryView();
        v.days = days;
        v.to = now;
        v.from = now - days * 24L * 3600000L;
        v.closing = h.onHandNow;
        double net = 0;
        for (Move m : h.moves) {
            if (m.time < v.from || m.time > now || m.missing) continue;
            v.moves.add(m);
            net += m.signed();
            if (isInternal(m.type)) v.internalNet += m.signed();
            else if (m.sign > 0) v.in += m.qty;
            else if (m.sign < 0) v.out += m.qty;
        }
        v.opening = h.onHandNow - net;
        Collections.sort(v.moves, new Comparator<Move>() {
            @Override public int compare(Move a, Move b) {
                return a.time == b.time ? 0 : a.time > b.time ? -1 : 1;
            }
        });
        return v;
    }

    /** "+20" / "-10" / "0" for a movement line. */
    public static String signedQty(double v) {
        if (Math.abs(v) < 1e-9) return "0";
        return (v > 0 ? "+" : "-") + qty(Math.abs(v));
    }

    private static void strings(JSONArray a, List<String> out) {
        for (int i = 0; a != null && i < a.length(); i++) {
            String v = a.optString(i, "");
            if (v.startsWith("https://")) out.add(v);
        }
    }

    private static String str(JSONObject o, String key) {
        if (o.isNull(key)) return null;
        String v = o.optString(key, "").trim();
        return v.isEmpty() ? null : v;
    }

    // ------------------------------------------------------------------ formatting

    /** "3.312" / "2,5" — Vietnamese grouping, at most one decimal. */
    public static String qty(double v) {
        double r = Math.rint(v * 10) / 10;
        if (Math.abs(r - Math.rint(r)) < 1e-9) {
            return String.format(Locale.US, "%,d", (long) Math.rint(r)).replace(',', '.');
        }
        String s = String.format(Locale.US, "%,.1f", r);
        return s.replace(',', ' ').replace('.', ',').replace(' ', '.');
    }

    /**
     * "3.312 viên = 3 hộp" — stock in the base unit, plus the RFID tag unit when the
     * conversion is known and differs from the base unit.
     */
    public static String stockLine(Stock s, Detail d, String rfidUnitName) {
        if (s == null) return null;
        String base = s.baseUnit != null ? s.baseUnit : "";
        StringBuilder b = new StringBuilder(qty(s.onHand));
        if (!base.isEmpty()) b.append(' ').append(base);
        Unit u = d == null ? null : d.unit(rfidUnitName);
        if (u == null && d != null) u = d.rfidUnit();
        if (u != null && u.rate > 1 && s.onHand != 0 && !u.name.equalsIgnoreCase(base)) {
            double n = s.onHand / u.rate;
            if ("0".equals(qty(Math.abs(n)))) {
                // e.g. 30 viên of a 1104-viên box: "≈ 0 hộp" would read as out of stock
                b.append(" (< 0,1 ").append(u.name).append(')');
            } else {
                b.append(Math.abs(n - Math.rint(n)) < 1e-9 ? " = " : " ≈ ").append(qty(n)).append(' ').append(u.name);
            }
        }
        return b.toString();
    }
}
