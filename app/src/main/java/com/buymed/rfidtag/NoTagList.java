package com.buymed.rfidtag;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;

/**
 * Products that get no RFID label at all ("không dán tem"). One file, web/data/no-rfid.json, is
 * the source for both apps: it is packed into the APK as an asset and read again from the
 * published web app once a day ({@link NoTagStore}); the web app reads it from its own site
 * (web/js/notag.js, same rules as here). A product on the list shows KHÔNG DÁN TEM whatever
 * Circa's tag configuration says.
 *
 * <p>File format; anything else is refused, so a cut-off download or an error page is never taken
 * for a list:
 * <pre>{ "rev": 3, "updated": "2026-12-15", "count": 2, "ids": [5984, 10729] }</pre>
 * rev grows with every change, count must equal the number of ids, ids are product ids without
 * repeats, whole numbers written without a fraction or an exponent.
 */
final class NoTagList {
    /** Product ids have at most 10 digits (QrParser). */
    static final long MAX_ID = 9999999999L;
    /** Far above any real list; a bigger answer is not ours. */
    static final int MAX_CHARS = 2 * 1024 * 1024;

    final int rev;
    /** Day of the last change, "2026-12-15". */
    final String updated;
    final int count;
    private final HashSet<Long> ids;

    private NoTagList(int rev, String updated, HashSet<Long> ids) {
        this.rev = rev;
        this.updated = updated;
        this.count = ids.size();
        this.ids = ids;
    }

    /** The list in {@code text}, or null when it is not a well-formed list file. Never throws. */
    static NoTagList parse(String text) {
        if (text == null || text.isEmpty() || text.length() > MAX_CHARS) return null;
        // org.json stops reading at the closing brace; the web app's JSON.parse refuses text after it.
        String t = text.trim();
        if (!t.startsWith("{") || !t.endsWith("}")) return null;
        try {
            JSONObject o = new JSONObject(t);
            long rev = whole(o.opt("rev"));
            if (rev < 1 || rev > Integer.MAX_VALUE) return null;
            Object updated = o.opt("updated");
            if (!(updated instanceof String) || !((String) updated).matches("\\d{4}-\\d{2}-\\d{2}")) return null;
            Object list = o.opt("ids");
            if (!(list instanceof JSONArray)) return null;
            JSONArray a = (JSONArray) list;
            long count = whole(o.opt("count"));
            if (count != a.length()) return null;
            HashSet<Long> ids = new HashSet<Long>(a.length() * 2 + 1);
            for (int i = 0; i < a.length(); i++) {
                long id = whole(a.opt(i));
                if (id < 1 || id > MAX_ID || !ids.add(id)) return null;
            }
            return new NoTagList((int) rev, (String) updated, ids);
        } catch (Exception e) {
            // JSONException is checked on Android and unchecked in the JVM library of the tests.
            return null;
        }
    }

    /** A JSON whole number, or -1 for anything else (text, a fraction, true, null, missing). */
    private static long whole(Object v) {
        if (v instanceof Integer || v instanceof Long) return ((Number) v).longValue();
        return -1;
    }

    boolean contains(long productId) {
        return ids.contains(productId);
    }

    /** "2026-12-15" -> "15/12/2026". */
    String updatedLabel() {
        return updated.substring(8, 10) + "/" + updated.substring(5, 7) + "/" + updated.substring(0, 4);
    }

    /** Text of the "Nguồn cấu hình tem" row of a product on the list (same words as the web app). */
    String sourceLabel() {
        return "Danh sách không dán tem · cập nhật " + updatedLabel();
    }

    /** "55 SP · cập nhật 15/12/2026" for the Settings screen. */
    String infoLabel() {
        return count + " SP · cập nhật " + updatedLabel();
    }

    /**
     * Which list to use: the downloaded one unless the APK packs a newer revision (an update
     * installed over an old download). Either may be null; null when both are.
     *
     * <p>The web app differs on purpose: it has no packed copy and takes whatever its site serves.
     * So rev must never go back: undo a change by running tools/no_rfid_update.mjs again (it raises
     * rev), not by reverting the file, or PDAs packing the higher rev keep the undone entries.
     */
    static NoTagList pick(NoTagList packed, NoTagList downloaded) {
        if (downloaded == null) return packed;
        if (packed == null) return downloaded;
        return downloaded.rev >= packed.rev ? downloaded : packed;
    }
}
