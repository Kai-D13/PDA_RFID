package com.buymed.rfidtag;

import org.json.JSONObject;

/**
 * The version file published next to the APK (tools/publish_apk.mjs writes it):
 * <pre>{ "versionCode": 10, "versionName": "1.6.0", "apk": "rfid-tem-check-1.6.0-10.apk", ... }</pre>
 * The app only needs the two version fields; the download page next to it (index.html) holds the
 * link, the notes and the steps for the operator.
 */
final class UpdateInfo {
    static final int MAX_CHARS = 64 * 1024;

    final int versionCode;
    final String versionName;

    private UpdateInfo(int versionCode, String versionName) {
        this.versionCode = versionCode;
        this.versionName = versionName;
    }

    /** The version in {@code text}, or null when it is not a well-formed version file. Never throws. */
    static UpdateInfo parse(String text) {
        if (text == null || text.isEmpty() || text.length() > MAX_CHARS) return null;
        try {
            JSONObject o = new JSONObject(text);
            Object code = o.opt("versionCode");
            if (!(code instanceof Integer) || (Integer) code < 1) return null;
            Object name = o.opt("versionName");
            // Shown on the scan screen: digits, letters, dot, dash only.
            if (!(name instanceof String) || !((String) name).matches("[0-9A-Za-z][0-9A-Za-z._-]{0,29}")) return null;
            return new UpdateInfo((Integer) code, (String) name);
        } catch (Exception e) {
            // JSONException is checked on Android and unchecked in the JVM library of the tests.
            return null;
        }
    }

    /** Folder of the published files ("https://.../prefix/") from the address of version.json, or "". */
    static String baseUrl(String versionUrl) {
        if (versionUrl == null || !versionUrl.startsWith("https://")) return "";
        if (!versionUrl.endsWith("/version.json")) return "";
        String base = versionUrl.substring(0, versionUrl.length() - "version.json".length());
        // "https://host/" alone is not a folder of ours.
        return base.indexOf('/', "https://".length()) < base.length() - 1 ? base : "";
    }

    /** The download page the operator is sent to, or "" when this build has no update address. */
    static String pageUrl(String versionUrl) {
        String base = baseUrl(versionUrl);
        return base.isEmpty() ? "" : base + "index.html";
    }

    /** {@code text} is the update QR (the download page, or anything else in its folder). */
    static boolean isUpdateLink(String text, String versionUrl) {
        String base = baseUrl(versionUrl);
        if (base.isEmpty() || text == null) return false;
        String t = text.trim();
        return t.startsWith(base) || t.equals(base.substring(0, base.length() - 1));
    }

    /** True when the published version is newer than the installed one. */
    static boolean isNewer(int publishedCode, int installedCode) {
        return installedCode > 0 && publishedCode > installedCode;
    }
}
