package com.buymed.rfidtag;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.io.File;
import java.io.FileInputStream;

/**
 * Plain-JVM tests for the list of products that get no RFID label. The parse cases are the ones
 * the web app runs (web/test/fixtures/notag-cases.json), so both readers accept and refuse the
 * same files; the published list itself (web/data/no-rfid.json, also the APK's asset) is read too.
 */
public class NoTagTest {
    /** Gradle runs tests from app/, tools/build_win.sh from the repo root. */
    static String repoFile(String path) throws Exception {
        File f = new File(path);
        if (!f.exists()) f = new File("../" + path);
        assertTrue("missing " + path, f.exists());
        return ApiClient.readAll(new FileInputStream(f));
    }

    private static final String ONE = "{\"rev\":4,\"updated\":\"2026-12-15\",\"count\":2,\"ids\":[5984,16731]}";

    @Test public void readsTheSameCasesAsTheWebApp() throws Exception {
        JSONArray cases = new JSONArray(repoFile("web/test/fixtures/notag-cases.json"));
        assertTrue(cases.length() >= 38);
        int good = 0;
        for (int i = 0; i < cases.length(); i++) {
            JSONObject c = cases.getJSONObject(i);
            String name = c.getString("name");
            NoTagList l = NoTagList.parse(c.getString("text"));
            if (!c.getBoolean("ok")) {
                assertNull(name, l);
                continue;
            }
            good++;
            assertNotNull(name, l);
            assertEquals(name, c.getInt("rev"), l.rev);
            assertEquals(name, c.getString("updated"), l.updated);
            assertEquals(name, c.getInt("count"), l.count);
            JSONArray has = c.getJSONArray("has");
            for (int k = 0; k < has.length(); k++) assertTrue(name + " has " + has.getLong(k), l.contains(has.getLong(k)));
            JSONArray hasNot = c.getJSONArray("hasNot");
            for (int k = 0; k < hasNot.length(); k++) assertFalse(name + " has not " + hasNot.getLong(k), l.contains(hasNot.getLong(k)));
        }
        assertTrue(good >= 5);
    }

    @Test public void refusesNullAndOversizedText() {
        assertNull(NoTagList.parse(null));
        StringBuilder big = new StringBuilder("{\"rev\":1,\"updated\":\"2026-12-15\",\"count\":0,\"ids\":[]");
        while (big.length() <= NoTagList.MAX_CHARS) big.append("                                ");
        big.append('}');
        assertNull(NoTagList.parse(big.toString()));
    }

    @Test public void thePublishedListIsWellFormed() throws Exception {
        String text = repoFile("web/data/no-rfid.json");
        NoTagList l = NoTagList.parse(text);
        assertNotNull("web/data/no-rfid.json must be a list the app accepts", l);
        assertTrue(l.rev >= 1);
        assertTrue(l.count >= 1);
        // Two products of the first list (15/12/2026); a product that was never on it.
        JSONArray ids = new JSONObject(text).getJSONArray("ids");
        assertEquals(l.count, ids.length());
        long before = 0;
        for (int i = 0; i < ids.length(); i++) {
            long id = ids.getLong(i);
            assertTrue("ids sorted ascending at " + id, id > before);
            assertTrue(l.contains(id));
            before = id;
        }
        assertFalse(l.contains(0));
        assertFalse(l.contains(-1));
    }

    @Test public void labels() {
        NoTagList l = NoTagList.parse(ONE);
        assertEquals("15/12/2026", l.updatedLabel());
        assertEquals("Danh sách không dán tem · cập nhật 15/12/2026", l.sourceLabel());
        assertEquals("2 SP · cập nhật 15/12/2026", l.infoLabel());
    }

    @Test public void picksTheNewerRevision() {
        NoTagList packed = NoTagList.parse(ONE);
        NoTagList older = NoTagList.parse("{\"rev\":3,\"updated\":\"2026-12-01\",\"count\":1,\"ids\":[5984]}");
        NoTagList same = NoTagList.parse("{\"rev\":4,\"updated\":\"2026-12-15\",\"count\":1,\"ids\":[5984]}");
        NoTagList newer = NoTagList.parse("{\"rev\":5,\"updated\":\"2026-12-20\",\"count\":1,\"ids\":[5984]}");
        assertNull(NoTagList.pick(null, null));
        assertSame(packed, NoTagList.pick(packed, null));
        assertSame(newer, NoTagList.pick(null, newer));
        assertSame(newer, NoTagList.pick(packed, newer));
        // An APK update installed over an old download: the packed list is the newer one.
        assertSame(packed, NoTagList.pick(packed, older));
        assertSame("on a tie the downloaded copy is used", same, NoTagList.pick(packed, same));
    }

    @Test public void marksAResultAsNoLabel() {
        LookupResult r = new LookupResult();
        r.productId = 16731;
        r.status = LookupResult.TEM_GAP;
        r.tagType = "temgap";
        r.rfidUnit = "hộp";
        r.localTag = "Tem thường · hộp";
        r.warning = "Circa chưa cấu hình tem cho sản phẩm này; đang hiện theo dữ liệu local.";
        r.tagSource = "Circa · Global";
        Resolver.applyNoTag(r, NoTagList.parse(ONE).sourceLabel());
        assertEquals(LookupResult.NO_TAG, r.status);
        assertNull(r.tagType);
        assertNull(r.rfidUnit);
        assertNull(r.localTag);
        assertNull(r.warning);
        assertEquals("Danh sách không dán tem · cập nhật 15/12/2026", r.tagSource);
        assertEquals("KHÔNG DÁN TEM", r.headline());
        assertEquals("KHÔNG DÁN", r.shortTag());
        assertEquals(0xFF6A1B9A, r.color());
        assertFalse("not a tag type: no 'Dán tem trên'", r.isTag());
        assertTrue("stock, history and the tag screen still work", r.hasProduct());
        assertEquals(9, LookupResult.NO_TAG);
    }

    /** Circa configures this product as tem gập, lốc (shape of the admin page's global list). */
    private static CircaClient.TagConfig circaSaysTemGap(long productId) throws Exception {
        String json = "{\"success\":true,\"data\":{\"items\":[{\"product_id\":" + productId + ",\"type_tag\":\"temgap\","
                + "\"configured\":true,\"rfid_unit_code\":\"lot\",\"rfid_unit_name\":\"lốc\",\"rfid_config_scope\":\"GLOBAL\","
                + "\"retail_units\":[],\"rfid_unit_options\":[{\"id\":\"u1\",\"unit\":\"lốc\",\"base_unit\":true,\"convert_rate\":1,"
                + "\"code\":\"\",\"master_unit_code\":\"lot\",\"status\":\"ACTIVE\",\"is_rfid_unit\":true}]}]}}";
        CircaClient.TagConfig cfg = CircaClient.parseTagConfigs(json, true).get(0);
        assertTrue(cfg.hasTag());
        return cfg;
    }

    @Test public void theListWinsOverCirca() throws Exception {
        NoTagList list = NoTagList.parse(ONE);
        CircaClient.TagConfig cfg = circaSaysTemGap(16731);

        // On the list: marked before Circa is asked (Resolver.resolve returns right after this).
        LookupResult listed = new LookupResult();
        listed.productId = 16731;
        assertTrue(Resolver.markIfListed(listed, list));
        assertEquals(LookupResult.NO_TAG, listed.status);
        assertEquals("Danh sách không dán tem · cập nhật 15/12/2026", listed.tagSource);

        // LÀM MỚI and a save on the tag screen bring Circa's answer later: it must not be applied.
        assertFalse(Resolver.applyTag(listed, cfg, null, 1));
        assertEquals(LookupResult.NO_TAG, listed.status);
        assertNull(listed.tagType);
        assertNull(listed.rfidUnit);
        assertEquals("Danh sách không dán tem · cập nhật 15/12/2026", listed.tagSource);

        // Off the list: untouched by the list, and Circa's configuration applies as before.
        LookupResult other = new LookupResult();
        other.productId = 4751;
        other.status = LookupResult.UNCONFIGURED;
        assertFalse(Resolver.markIfListed(other, list));
        assertEquals(LookupResult.UNCONFIGURED, other.status);
        assertNull(other.tagSource);
        assertTrue(Resolver.applyTag(other, circaSaysTemGap(4751), null, 1));
        assertEquals(LookupResult.TEM_GAP, other.status);
        assertEquals("lốc", other.rfidUnit);

        // No list at all (asset unreadable), or a result without a product: nothing is marked.
        LookupResult noList = new LookupResult();
        noList.productId = 16731;
        assertFalse(Resolver.markIfListed(noList, null));
        LookupResult noProduct = new LookupResult();
        assertFalse(Resolver.markIfListed(noProduct, list));
    }

    @Test public void statusNumbersDoNotCollide() {
        int[] all = {LookupResult.TEM_THUONG, LookupResult.TEM_GAP, LookupResult.OTHER_TAG, LookupResult.UNCONFIGURED,
                LookupResult.NOT_IN_DATA, LookupResult.ERROR, LookupResult.CONFIG, LookupResult.NO_TAG};
        for (int i = 0; i < all.length; i++) {
            // 8 is TAG_UNKNOWN in the web app.
            assertTrue(all[i] != 8);
            for (int k = i + 1; k < all.length; k++) assertTrue(all[i] != all[k]);
        }
    }

    @Test public void countersHaveTheirOwnEntry() {
        String t = MainActivity.countersText(3, 2, 1, 0);
        assertEquals("Thường 3  ·  Gập 2  ·  Không dán 1  ·  Khác/lỗi 0", t.replace(' ', ' '));
        // Wraps between items only: every space inside an item is a no-break space.
        assertTrue(t.contains("Không dán 1"));
        assertFalse(t.contains("Không dán"));
    }

    @Test public void dailyScheduleOfAPublicFile() {
        long now = 1800000000000L;
        long hour = 60L * 60 * 1000;
        assertTrue("never read", PublicFile.due(now, 0, 0));
        assertFalse("read 23 h ago", PublicFile.due(now, now - 23 * hour, now - 23 * hour));
        assertTrue("read 24 h ago", PublicFile.due(now, now - 24 * hour, now - 24 * hour));
        assertFalse("a day old, but a try failed 10 minutes ago", PublicFile.due(now, now - 30 * hour, now - hour / 6));
        assertTrue("a day old, the failed try was an hour ago", PublicFile.due(now, now - 30 * hour, now - hour));
        assertTrue("never read, the failed try was an hour ago", PublicFile.due(now, 0, now - hour));
        assertFalse("never read, a try a minute ago", PublicFile.due(now, 0, now - 60000));
        // The clock of the PDA was set back: times in the future never block.
        assertTrue(PublicFile.due(now, now + 5 * hour, 0));
        assertTrue(PublicFile.due(now, 0, now + 5 * hour));
    }

    @Test public void onlyHttpsIsRead() {
        String[] bad = {null, "", "http://kai-d13.github.io/PDA_RFID/data/no-rfid.json", "file:///sdcard/x.json", "ftp://x/y"};
        for (String url : bad) {
            try {
                PublicFile.get(url, 1000);
                assertTrue("must refuse " + url, false);
            } catch (java.io.IOException expected) {
                assertTrue(expected.getMessage().contains("https"));
            }
        }
        assertTrue(NoTagStore.URL.startsWith("https://"));
        assertTrue(NoTagStore.URL.endsWith("/data/" + NoTagStore.ASSET));
    }
}
