package com.buymed.rfidtag;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** Plain-JVM tests for the check for a newer APK (the version file tools/publish_apk.mjs writes). */
public class UpdateTest {
    /** Made-up address: the real one is in the local-only BuiltinKeys and never in the repo. */
    private static final String URL = "https://storage.example.com/bucket/public-docs/app-0123456789ab/version.json";
    private static final String BASE = "https://storage.example.com/bucket/public-docs/app-0123456789ab/";

    public static final class WithUrl {
        public static final String NW_KEY = " key ";
        public static final String UPDATE_URL = "  " + URL + "\n";
        public static final int NOT_TEXT = 7;
    }

    @Test public void readsTheVersionFile() {
        UpdateInfo v = UpdateInfo.parse("{\"versionCode\":10,\"versionName\":\"1.6.0\",\"apk\":\"rfid-tem-check-1.6.0-10.apk\","
                + "\"sha256\":\"ab\",\"size\":123,\"published\":\"2026-12-15\",\"notes\":[\"a\",\"b\"]}");
        assertNotNull(v);
        assertEquals(10, v.versionCode);
        assertEquals("1.6.0", v.versionName);
        assertNotNull(UpdateInfo.parse("{\n  \"versionName\": \"2.0.0-rc1\",\n  \"versionCode\": 31\n}\n"));
    }

    @Test public void refusesAnythingElse() {
        String[] bad = {
            null, "", "  ", "not json", "[]", "null",
            "<!DOCTYPE html><html><body>Not found</body></html>",
            "{\"versionCode\":10,\"versionName\":\"1.6.0\"",
            "{\"versionName\":\"1.6.0\"}",
            "{\"versionCode\":10}",
            "{\"versionCode\":\"10\",\"versionName\":\"1.6.0\"}",
            "{\"versionCode\":10.5,\"versionName\":\"1.6.0\"}",
            "{\"versionCode\":0,\"versionName\":\"1.6.0\"}",
            "{\"versionCode\":-3,\"versionName\":\"1.6.0\"}",
            "{\"versionCode\":99999999999,\"versionName\":\"1.6.0\"}",
            "{\"versionCode\":10,\"versionName\":160}",
            "{\"versionCode\":10,\"versionName\":\"\"}",
            // The name goes on the scan screen: no markup, no line breaks, no long text.
            "{\"versionCode\":10,\"versionName\":\"1.6.0 <b>\"}",
            "{\"versionCode\":10,\"versionName\":\"1.6.0\\nx\"}",
            "{\"versionCode\":10,\"versionName\":\"1234567890123456789012345678901\"}",
        };
        for (String text : bad) assertNull(String.valueOf(text), UpdateInfo.parse(text));
        StringBuilder big = new StringBuilder("{\"versionCode\":10,\"versionName\":\"1.6.0\"");
        while (big.length() <= UpdateInfo.MAX_CHARS) big.append("                ");
        assertNull(UpdateInfo.parse(big.append('}').toString()));
    }

    @Test public void comparesWithTheInstalledVersion() {
        assertTrue(UpdateInfo.isNewer(11, 10));
        assertFalse(UpdateInfo.isNewer(10, 10));
        assertFalse("an older file on the server is not an update", UpdateInfo.isNewer(9, 10));
        assertFalse("never checked", UpdateInfo.isNewer(0, 10));
        assertFalse("installed version unknown: say nothing", UpdateInfo.isNewer(11, 0));
    }

    @Test public void theDownloadPageIsNextToTheVersionFile() {
        assertEquals(BASE, UpdateInfo.baseUrl(URL));
        assertEquals(BASE + "index.html", UpdateInfo.pageUrl(URL));
        String[] none = {null, "", "http://storage.example.com/a/version.json", "https://storage.example.com/a/v.json",
                "https://storage.example.com/version.json", "version.json"};
        for (String u : none) {
            assertEquals(String.valueOf(u), "", UpdateInfo.baseUrl(u));
            assertEquals(String.valueOf(u), "", UpdateInfo.pageUrl(u));
        }
    }

    @Test public void recognisesTheUpdateQr() {
        assertTrue(UpdateInfo.isUpdateLink(BASE + "index.html", URL));
        assertTrue(UpdateInfo.isUpdateLink("  " + BASE + "index.html\n", URL));
        assertTrue(UpdateInfo.isUpdateLink(BASE, URL));
        assertTrue(UpdateInfo.isUpdateLink(BASE.substring(0, BASE.length() - 1), URL));
        assertTrue(UpdateInfo.isUpdateLink(BASE + "rfid-tem-check-1.6.0-10.apk", URL));
        // Another folder of the same bucket, a product QR, a settings QR: not ours.
        assertFalse(UpdateInfo.isUpdateLink("https://storage.example.com/bucket/public-docs/app-0123456789abc/index.html", URL));
        assertFalse(UpdateInfo.isUpdateLink("https://storage.example.com/bucket/public-docs/other/index.html", URL));
        assertFalse(UpdateInfo.isUpdateLink("16731", URL));
        assertFalse(UpdateInfo.isUpdateLink("", URL));
        assertFalse(UpdateInfo.isUpdateLink(null, URL));
        // A build without the address recognises nothing.
        assertFalse(UpdateInfo.isUpdateLink(BASE + "index.html", ""));
        assertFalse(UpdateInfo.isUpdateLink(BASE + "index.html", null));
        assertFalse(UpdateInfo.isUpdateLink("", ""));
    }

    @Test public void theAddressIsOptional() {
        // CI and fresh clones have no (gitignored) BuiltinKeys, older local copies have no UPDATE_URL.
        assertEquals("", Settings.builtinField("com.buymed.rfidtag.NoSuchKeysClass", "UPDATE_URL"));
        assertEquals("", Settings.builtinField("java.lang.String", "UPDATE_URL"));
        String holder = WithUrl.class.getName();
        assertEquals(URL, Settings.builtinField(holder, "UPDATE_URL"));
        assertEquals("", Settings.builtinField(holder, "NOT_TEXT"));
        assertEquals("", Settings.builtinField(holder, "MISSING"));
        assertEquals("the Nextwaves key still reads the same way", "key", Settings.builtinKey(holder));
        // Whatever this machine has, the field is a string and, when set, a usable https address.
        String real = Settings.BUILTIN_UPDATE_URL;
        assertNotNull(real);
        if (!real.isEmpty()) assertFalse("UPDATE_URL must end with /version.json", UpdateInfo.pageUrl(real).isEmpty());
    }
}
