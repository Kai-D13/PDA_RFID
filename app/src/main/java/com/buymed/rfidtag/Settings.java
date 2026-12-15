package com.buymed.rfidtag;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONObject;

/** All user settings, in one SharedPreferences file. */
public final class Settings {
    public static final String DEFAULT_BASE_URL = "https://open-apis.buymed.com";
    public static final long DEFAULT_CUSTOMER_ID = 32145;
    public static final String CHECK_PATH = "/api/v1/circa/rfid-qr/check";

    private static final String K_BASE = "base_url";
    private static final String K_TOKEN = "token";
    private static final String K_CUSTOMER = "customer_id";
    private static final String K_ONLINE = "online";
    private static final String K_BATCH = "batch_inference";
    private static final String K_ACTION = "scan_action";
    private static final String K_EXTRA = "scan_extra";
    private static final String K_SOUND = "sound";
    private static final String K_VIBRATE = "vibrate";
    private static final String K_CIRCA_KEY = "circa_key";
    private static final String K_STORE_ID = "store_id";
    private static final String K_STORE_CODE = "store_code";
    private static final String K_STORE_NAME = "store_name";
    private static final String K_CLIENT_ID = "circa_client_id";
    private static final String K_NW_KEY = "nw_key";
    private static final String K_NW_WAREHOUSE = "nw_warehouse_id";
    /** "storeId\nwarehouseId\nwarehouseName": the NW warehouse found by name for one Circa store. */
    private static final String K_NW_FOUND = "nw_warehouse_found";
    private static final String K_SYNC_AUTO = "sync_auto";
    /** Last successful sync / last attempt (ms), catalogue size and time of the last catalogue walk. */
    private static final String K_SYNC_AT = "sync_at";
    private static final String K_SYNC_TRY = "sync_try_at";
    private static final String K_SYNC_TOTAL = "sync_total";
    private static final String K_SYNC_WALK = "sync_walk_at";
    private static final String K_SYNC_MSG = "sync_msg";
    private static final String K_SYNC_FAILED = "sync_failed";
    /** List of products without a label: last good download / last attempt (ms). */
    private static final String K_NOTAG_AT = "notag_at";
    private static final String K_NOTAG_TRY = "notag_try_at";
    /** App update check: last answer / last attempt (ms) and the newest version it reported. */
    private static final String K_UPDATE_AT = "update_at";
    private static final String K_UPDATE_TRY = "update_try_at";
    private static final String K_UPDATE_CODE = "update_code";
    private static final String K_UPDATE_NAME = "update_name";

    private final SharedPreferences sp;

    public Settings(Context ctx) {
        sp = ctx.getSharedPreferences("settings", Context.MODE_PRIVATE);
    }

    public String baseUrl() {
        String s = sp.getString(K_BASE, DEFAULT_BASE_URL).trim();
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        return s.isEmpty() ? DEFAULT_BASE_URL : s;
    }

    /** Buymed check API token (fallback lookup). */
    public String token() { return sp.getString(K_TOKEN, "").trim(); }
    public long customerId() { return sp.getLong(K_CUSTOMER, DEFAULT_CUSTOMER_ID); }
    /** Call online APIs when a QR code cannot be resolved locally, and for stock. */
    public boolean online() { return sp.getBoolean(K_ONLINE, true); }
    /** Infer product from other codes minted in the same batch (same timestamp + machine). */
    public boolean batchInference() { return sp.getBoolean(K_BATCH, false); }
    public String scanAction() { return sp.getString(K_ACTION, "").trim(); }
    public String scanExtra() { return sp.getString(K_EXTRA, "").trim(); }
    public boolean sound() { return sp.getBoolean(K_SOUND, true); }
    public boolean vibrate() { return sp.getBoolean(K_VIBRATE, true); }

    /** Circa POS API key ("ck_u_..."), sent as a Bearer token to api.v2.circa.vn only. */
    public String circaKey() { return headerSafe(sp.getString(K_CIRCA_KEY, "")); }
    public String storeId() { return headerSafe(sp.getString(K_STORE_ID, "")); }
    public String storeCode() { return sp.getString(K_STORE_CODE, "").trim(); }
    public String storeName() { return sp.getString(K_STORE_NAME, "").trim(); }
    public long circaClientId() { return sp.getLong(K_CLIENT_ID, 1); }

    /** Nextwaves key compiled into this build (gitignored BuiltinKeys), or "" (CI, fresh clones). */
    static final String BUILTIN_NW_KEY = builtinKey("com.buymed.rfidtag.BuiltinKeys");
    /**
     * Address of the version file of the published APK (BuiltinKeys.UPDATE_URL), or "" when this
     * build has none: the published APK carries the Nextwaves key, so its address stays out of the
     * public repo like the key itself. See {@link UpdateChecker}.
     */
    static final String BUILTIN_UPDATE_URL = builtinField("com.buymed.rfidtag.BuiltinKeys", "UPDATE_URL");

    static String builtinKey(String className) {
        return headerSafe(builtinField(className, "NW_KEY"));
    }

    /** Reflection, so the code compiles whether or not the local-only class (or the field) exists. */
    static String builtinField(String className, String field) {
        try {
            Object v = Class.forName(className).getField(field).get(null);
            return v instanceof String ? ((String) v).trim() : "";
        } catch (Exception e) {
            return "";
        } catch (LinkageError e) {
            return "";
        }
    }

    public static boolean hasBuiltinNwKey() { return !BUILTIN_NW_KEY.isEmpty(); }

    /** NW key typed in Settings or brought by a settings QR; "" = use the built-in one. */
    public String nwKeyOverride() { return headerSafe(sp.getString(K_NW_KEY, "")); }

    /**
     * Nextwaves public API key ("nwc_pk_…:nwc_sk_…"), sent as a Bearer token to
     * NextwavesClient.BASE_URL only: the override, else the key built into the APK.
     */
    public String nwKey() {
        String k = nwKeyOverride();
        return k.isEmpty() ? BUILTIN_NW_KEY : k;
    }
    /** NW warehouse UUID typed in Settings / a settings QR: used only for a store nothing else matches. */
    public String nwWarehouseOverride() { return headerSafe(sp.getString(K_NW_WAREHOUSE, "")); }

    /** How {@link #nwWarehouseId} found its answer. */
    public static final int NW_WH_NONE = 0, NW_WH_BY_CODE = 1, NW_WH_BY_NAME = 2, NW_WH_FOUND = 3, NW_WH_TYPED = 4;

    /**
     * NW warehouse for the chosen Circa store, "" if none: the built-in list by POS code, then by
     * store name, then the one found on NW for this store (saveNwWarehouseFound), and only then
     * the UUID typed in Settings. Typed last, so a UUID entered for one store is not used for
     * every store chosen afterwards.
     */
    public String nwWarehouseId() {
        String id = nwWarehouseMatched();
        return !id.isEmpty() ? id : nwWarehouseOverride().toLowerCase(java.util.Locale.ROOT);
    }

    /** {@link #nwWarehouseId} without the typed UUID: what the app matched by itself. */
    public String nwWarehouseMatched() {
        String id = NextwavesClient.warehouseFor(storeCode(), storeName());
        return !id.isEmpty() ? id : nwWarehouseFound()[0];
    }

    public int nwWarehouseSource() {
        if (!NextwavesClient.warehouseByCode(storeCode()).isEmpty()) return NW_WH_BY_CODE;
        if (!NextwavesClient.warehouseByName(storeName()).isEmpty()) return NW_WH_BY_NAME;
        if (!nwWarehouseFound()[0].isEmpty()) return NW_WH_FOUND;
        return nwWarehouseOverride().isEmpty() ? NW_WH_NONE : NW_WH_TYPED;
    }

    /** "TAM VIET", or the start of the UUID when the name is not known. */
    public String nwWarehouseLabel() {
        String id = nwWarehouseId();
        String[] found = nwWarehouseFound();
        if (!id.isEmpty() && id.equals(found[0]) && !found[1].isEmpty()) return NextwavesClient.shortName(found[1]);
        return NextwavesClient.warehouseLabel(id);
    }

    /** {id, name} of the NW warehouse found by name for the current store, or {"", ""}. */
    private String[] nwWarehouseFound() {
        String[] p = sp.getString(K_NW_FOUND, "").split("\n", -1);
        String store = storeId();
        if (p.length == 3 && !store.isEmpty() && p[0].equals(store) && NextwavesClient.isUuid(p[1])) {
            return new String[] {p[1].toLowerCase(java.util.Locale.ROOT), p[2]};
        }
        return new String[] {"", ""};
    }

    /** Remembers the NW warehouse matched by name for one Circa store (see Resolver.fetchNw). */
    public void saveNwWarehouseFound(String storeId, String warehouseId, String warehouseName) {
        String name = warehouseName == null ? "" : warehouseName.replace('\n', ' ').trim();
        sp.edit().putString(K_NW_FOUND, storeId + "\n" + warehouseId + "\n" + name).apply();
    }

    public boolean hasNwKey() { return !nwKey().isEmpty(); }

    /** Refresh the local tag table from Circa's global configuration once a day (v1.5.0). */
    public boolean syncAuto() { return sp.getBoolean(K_SYNC_AUTO, true); }
    public void setSyncAuto(boolean on) { sp.edit().putBoolean(K_SYNC_AUTO, on).apply(); }
    public long syncAt() { return sp.getLong(K_SYNC_AT, 0); }
    public long syncTryAt() { return sp.getLong(K_SYNC_TRY, 0); }
    public int syncTotal() { return sp.getInt(K_SYNC_TOTAL, -1); }
    public long syncWalkAt() { return sp.getLong(K_SYNC_WALK, 0); }
    public String syncMessage() { return sp.getString(K_SYNC_MSG, ""); }
    /** The last attempt did not finish; {@link #syncMessage} says why. */
    public boolean syncFailedLast() { return sp.getBoolean(K_SYNC_FAILED, false); }

    public void syncAttempt(long at) { sp.edit().putLong(K_SYNC_TRY, at).apply(); }

    public void syncDone(long at, int total, boolean walked, String message) {
        SharedPreferences.Editor e = sp.edit().putLong(K_SYNC_AT, at).putInt(K_SYNC_TOTAL, total)
                .putString(K_SYNC_MSG, message == null ? "" : message).putBoolean(K_SYNC_FAILED, false);
        if (walked) e.putLong(K_SYNC_WALK, at);
        e.apply();
    }

    /** {@code retrySoon}: stopped by hand, so the automatic run need not wait out the back-off. */
    public void syncFailed(String message, boolean retrySoon) {
        SharedPreferences.Editor e = sp.edit().putString(K_SYNC_MSG, message == null ? "" : message)
                .putBoolean(K_SYNC_FAILED, true);
        if (retrySoon) e.putLong(K_SYNC_TRY, 0);
        e.apply();
    }

    public long noTagAt() { return sp.getLong(K_NOTAG_AT, 0); }
    public long noTagTryAt() { return sp.getLong(K_NOTAG_TRY, 0); }
    public void noTagAttempt(long at) { sp.edit().putLong(K_NOTAG_TRY, at).apply(); }
    public void noTagDone(long at) { sp.edit().putLong(K_NOTAG_AT, at).apply(); }

    public long updateAt() { return sp.getLong(K_UPDATE_AT, 0); }
    public long updateTryAt() { return sp.getLong(K_UPDATE_TRY, 0); }
    /** versionCode / versionName of the newest published APK the last check saw; 0 / "" = never checked. */
    public int updateCode() { return sp.getInt(K_UPDATE_CODE, 0); }
    public String updateName() { return sp.getString(K_UPDATE_NAME, ""); }
    public void updateAttempt(long at) { sp.edit().putLong(K_UPDATE_TRY, at).apply(); }
    public void updateDone(long at, int code, String name) {
        sp.edit().putLong(K_UPDATE_AT, at).putInt(K_UPDATE_CODE, code).putString(K_UPDATE_NAME, name == null ? "" : name).apply();
    }

    /** NW Authorization header; a bare key gets the "Bearer " scheme. */
    public String nwAuthorizationHeader() {
        String k = nwKey();
        if (k.isEmpty()) return k;
        if (k.indexOf(' ') > 0) return k;
        return "Bearer " + k;
    }

    public boolean hasCircaKey() { return !circaKey().isEmpty(); }

    /**
     * The id part of the Circa key ("ck_u_abcd1234…", up to the dot; never the secret after it),
     * so an operator can tell which key this PDA holds when Circa refuses a call.
     */
    public String circaKeyHint() {
        return keyHint(circaKey());
    }

    static String keyHint(String key) {
        if (key == null || key.isEmpty()) return "";
        int dot = key.indexOf('.');
        int n = dot > 0 ? Math.min(dot, 16) : Math.min(key.length() / 3, 8);
        return key.substring(0, n) + "…";
    }
    public boolean hasStore() { return !storeId().isEmpty(); }
    /** Circa lookups (QR, stock, product detail) need a key and a chosen store. */
    public boolean canCallCirca() { return online() && hasCircaKey() && hasStore(); }
    public boolean canCallBuymed() { return online() && !token().isEmpty(); }
    public boolean canCallApi() { return canCallCirca() || canCallBuymed(); }

    /** "POS0084 · CIRCA KHO BẮC NINH", or "" when no store is chosen. */
    public String storeLabel() {
        String name = storeName().isEmpty() ? storeId() : storeName();
        if (name.isEmpty()) return "";
        return storeCode().isEmpty() ? name : storeCode() + " · " + name;
    }

    /** Authorization header value; a bare token gets the "Basic " scheme the gateway expects. */
    public String authorizationHeader() {
        String t = token();
        if (t.isEmpty()) return t;
        if (t.indexOf(' ') > 0) return t; // already "Basic xxx" / "Bearer xxx"
        return "Basic " + t;
    }

    /**
     * Keeps only printable ASCII. A key pasted from chat often carries U+00A0 / U+200B / IME
     * diacritics that trim() leaves in, and Android's HTTP stack throws on such header values.
     */
    static String headerSafe(String s) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= 0x20 && c <= 0x7E) b.append(c);
        }
        return b.toString().trim();
    }

    /** String field of a settings QR; JSON null or missing -> "" (Android's optString gives "null"). */
    static String jsonStr(JSONObject o, String key) {
        return o.isNull(key) ? "" : o.optString(key, "").trim();
    }

    /** Circa Authorization header; a bare key gets the "Bearer " scheme. */
    public String circaAuthorizationHeader() {
        String k = circaKey();
        if (k.isEmpty()) return k;
        if (k.indexOf(' ') > 0) return k;
        return "Bearer " + k;
    }

    public void save(String baseUrl, String token, long customerId, boolean online, boolean batch,
                     String action, String extra, boolean sound, boolean vibrate, String circaKey,
                     String nwKey, String nwWarehouse) {
        sp.edit()
                .putString(K_BASE, baseUrl)
                .putString(K_TOKEN, token)
                .putLong(K_CUSTOMER, customerId)
                .putBoolean(K_ONLINE, online)
                .putBoolean(K_BATCH, batch)
                .putString(K_ACTION, action)
                .putString(K_EXTRA, extra)
                .putBoolean(K_SOUND, sound)
                .putBoolean(K_VIBRATE, vibrate)
                .putString(K_CIRCA_KEY, headerSafe(circaKey))
                .putString(K_NW_KEY, headerSafe(nwKey))
                .putString(K_NW_WAREHOUSE, headerSafe(nwWarehouse))
                .apply();
    }

    public void saveStore(String id, String code, String name, long clientId) {
        sp.edit()
                .putString(K_STORE_ID, id == null ? "" : id)
                .putString(K_STORE_CODE, code == null ? "" : code)
                .putString(K_STORE_NAME, name == null ? "" : name)
                .putLong(K_CLIENT_ID, clientId > 0 ? clientId : 1)
                .apply();
    }

    /**
     * Applies a settings QR: "RFIDCFG:" followed by JSON with any of
     * baseUrl, token, customerId, online, batchInference, scanAction, scanExtra,
     * circaKey, storeId, storeCode, storeName, nwKey, nwWarehouseId.
     * Lets an admin configure many PDAs by scanning one code instead of typing a key.
     */
    public int applyConfig(String json) throws JSONException {
        JSONObject o = new JSONObject(json);
        SharedPreferences.Editor e = sp.edit();
        int n = 0;
        if (o.has("baseUrl")) {
            String base = jsonStr(o, "baseUrl");
            if (!base.startsWith("https://")) throw new JSONException("baseUrl phải là https://");
            // A code that points the app at another server must bring its own token; otherwise
            // a stray QR could make the app send the stored Buymed token somewhere else.
            if (!o.has("token") && !base.equals(baseUrl())) e.putString(K_TOKEN, "");
            e.putString(K_BASE, base);
            n++;
        }
        if (o.has("token")) { e.putString(K_TOKEN, headerSafe(jsonStr(o, "token"))); n++; }
        if (o.has("customerId")) { e.putLong(K_CUSTOMER, o.getLong("customerId")); n++; }
        if (o.has("online")) { e.putBoolean(K_ONLINE, o.getBoolean("online")); n++; }
        if (o.has("batchInference")) { e.putBoolean(K_BATCH, o.getBoolean("batchInference")); n++; }
        if (o.has("scanAction")) { e.putString(K_ACTION, jsonStr(o, "scanAction")); n++; }
        if (o.has("scanExtra")) { e.putString(K_EXTRA, jsonStr(o, "scanExtra")); n++; }
        // The Circa base URL is fixed in the app, so a settings QR can only change the key, not
        // where it is sent.
        if (o.has("circaKey")) { e.putString(K_CIRCA_KEY, headerSafe(jsonStr(o, "circaKey"))); n++; }
        // Like Circa, the NW address is fixed in the app; a QR only changes the key / warehouse.
        if (o.has("nwKey")) { e.putString(K_NW_KEY, headerSafe(jsonStr(o, "nwKey"))); n++; }
        if (o.has("nwWarehouseId")) {
            String wh = headerSafe(jsonStr(o, "nwWarehouseId"));
            if (!wh.isEmpty() && !NextwavesClient.isUuid(wh)) throw new JSONException("nwWarehouseId phải là UUID");
            e.putString(K_NW_WAREHOUSE, wh);
            n++;
        }
        if (o.has("storeId")) {
            e.putString(K_STORE_ID, headerSafe(jsonStr(o, "storeId")));
            e.putString(K_STORE_CODE, jsonStr(o, "storeCode"));
            e.putString(K_STORE_NAME, jsonStr(o, "storeName"));
            // Never keep the client of a previously chosen store with a new store.
            e.putLong(K_CLIENT_ID, o.isNull("clientId") ? 1 : Math.max(1, o.optLong("clientId", 1)));
            n++;
        }
        e.apply();
        return n;
    }
}
