package com.buymed.rfidtag;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** Plain-JVM tests for the daily sync of the local tag table with Circa's global configuration. */
public class GlobalSyncTest {
    /** A pretend Circa: a catalogue served two products a page and a global tag list. */
    private static final class Fake implements GlobalSync.Source {
        final TreeMap<Long, String> catalogue = new TreeMap<Long, String>();
        /** id -> {type_tag, rfid_unit_name}; an id not in here is left out of the answer. */
        final HashMap<Long, String[]> tags = new HashMap<Long, String[]>();
        final ArrayList<Integer> batchSizes = new ArrayList<Integer>();
        int pageCalls, tagCalls;
        /** Tag call number (1-based) that fails, with this HTTP status; 0 = none. */
        int failCall, failHttp;
        /** How many times that call fails before it works; -1 = always. */
        int failTimes = -1;
        boolean failNetwork;

        @Override public CircaClient.Reply<CircaClient.ProductPage> page(String cursor, boolean withTotal) {
            pageCalls++;
            CircaClient.Reply<CircaClient.ProductPage> r = new CircaClient.Reply<CircaClient.ProductPage>();
            r.ok = true;
            r.value = new CircaClient.ProductPage();
            long after = cursor == null ? Long.MIN_VALUE : Long.parseLong(cursor);
            for (Map.Entry<Long, String> e : catalogue.tailMap(after, false).entrySet()) {
                if (r.value.items.size() == 2) {
                    r.value.next = String.valueOf(r.value.items.get(1).productId);
                    break;
                }
                CircaClient.ProductHit h = new CircaClient.ProductHit();
                h.productId = e.getKey();
                h.name = e.getValue();
                r.value.items.add(h);
            }
            if (withTotal) r.value.total = catalogue.size();
            return r;
        }

        @Override public CircaClient.Reply<List<CircaClient.TagConfig>> tags(List<Long> ids) {
            tagCalls++;
            batchSizes.add(ids.size());
            CircaClient.Reply<List<CircaClient.TagConfig>> r = new CircaClient.Reply<List<CircaClient.TagConfig>>();
            if (tagCalls == failCall && failTimes != 0) {
                if (failTimes > 0) failTimes--;
                // A retry is the same call again.
                tagCalls--;
                r.http = failHttp;
                r.networkError = failNetwork;
                r.message = "Circa lỗi HTTP " + failHttp;
                return r;
            }
            r.ok = true;
            r.value = new ArrayList<CircaClient.TagConfig>();
            for (Long id : ids) {
                String[] t = tags.get(id);
                if (t == null) continue;
                CircaClient.TagConfig c = new CircaClient.TagConfig();
                c.productId = id;
                c.typeTag = t[0];
                c.unitName = t[1];
                c.global = true;
                r.value.add(c);
            }
            return r;
        }
    }

    private static final class Quiet implements GlobalSync.Monitor {
        int pauses;
        /** Becomes true after this many progress reports; -1 = never. */
        int cancelAfter = -1;
        int reports;

        @Override public void progress(String phase, int done, int total) { reports++; }
        @Override public boolean cancelled() { return cancelAfter >= 0 && reports >= cancelAfter; }
        @Override public boolean pause(long ms) { pauses++; return true; }
    }

    private static Map<Long, Product> local() {
        HashMap<Long, Product> m = new HashMap<Long, Product>();
        m.put(10L, new Product(10, "temthuong", "hộp", "Thuốc A"));
        m.put(20L, new Product(20, "temgap", "chai", "Thuốc B"));
        m.put(30L, new Product(30, null, null, "Thuốc C"));
        return m;
    }

    private static Fake circa() {
        Fake f = new Fake();
        f.catalogue.put(10L, "Thuốc A");
        f.catalogue.put(20L, "Thuốc B (tên mới)");
        f.catalogue.put(30L, "Thuốc C");
        f.catalogue.put(40L, "Thuốc D");
        f.catalogue.put(50L, "Thuốc E");
        f.tags.put(10L, new String[] {"temgap", "hộp"});     // tag type changed
        f.tags.put(20L, new String[] {"temgap", "lốc"});     // unit changed
        f.tags.put(30L, new String[] {null, null});          // still not configured
        f.tags.put(40L, new String[] {"temthuong", "tuýp"}); // new product
        // 50 is in the catalogue but the tag list does not answer it
        return f;
    }

    @Test public void firstRunWalksTheCatalogueAndTakesTheGlobalConfiguration() {
        Fake f = circa();
        Map<Long, Product> before = local();
        GlobalSync.Result r = GlobalSync.run(f, before, -1, false, new Quiet());
        assertTrue(r.error, r.ok);
        assertTrue(r.walked);
        assertEquals(5, r.remoteTotal);
        assertEquals(3, f.pageCalls);
        assertEquals(1, f.tagCalls);
        assertEquals(Arrays.asList(5), f.batchSizes);

        assertEquals(5, r.products.size());
        assertEquals("temgap", r.products.get(10L).typeTag);
        assertEquals("hộp", r.products.get(10L).rfidUnit);
        assertEquals("lốc", r.products.get(20L).rfidUnit);
        assertEquals("Thuốc B (tên mới)", r.products.get(20L).name);
        assertNull(r.products.get(30L).typeTag);
        assertEquals("temthuong", r.products.get(40L).typeTag);
        assertEquals("tuýp", r.products.get(40L).rfidUnit);
        assertEquals("Thuốc D", r.products.get(40L).name);
        // Known to the catalogue only: kept with its name, no tag type.
        assertEquals("Thuốc E", r.products.get(50L).name);
        assertNull(r.products.get(50L).typeTag);

        assertEquals(2, r.changed);
        assertEquals(2, r.added);
        assertEquals(5, r.asked);
        assertEquals(4, r.answered);
        // The table in use is never touched; the caller swaps the new one in.
        assertEquals("temthuong", before.get(10L).typeTag);
        assertEquals(3, before.size());
        assertEquals("5 SP · 2 SP đổi loại tem / đơn vị · 2 SP mới · 1 SP Circa không trả về (giữ như cũ)", r.summary());
    }

    @Test public void sameCatalogueSizeSkipsTheWalkButStillRefreshesTags() {
        Fake f = circa();
        GlobalSync.Result r = GlobalSync.run(f, local(), 5, false, new Quiet());
        assertTrue(r.ok);
        assertFalse(r.walked);
        // Only the first page, for the count.
        assertEquals(1, f.pageCalls);
        assertEquals(Arrays.asList(3), f.batchSizes);
        assertEquals(3, r.products.size());
        assertEquals("temgap", r.products.get(10L).typeTag);
        // Without a walk the name of a known product stays what it was.
        assertEquals("Thuốc B", r.products.get(20L).name);
        assertEquals(2, r.changed);
        assertEquals(0, r.added);
        assertEquals("3 SP · 2 SP đổi loại tem / đơn vị", r.summary());

        // Asked to walk anyway (weekly, or the catalogue grew): the new products come in.
        f = circa();
        r = GlobalSync.run(f, local(), 5, true, new Quiet());
        assertTrue(r.walked);
        assertEquals(5, r.products.size());
        f = circa();
        r = GlobalSync.run(f, local(), 4, false, new Quiet());
        assertTrue(r.walked);
    }

    @Test public void nothingChangedSaysSo() {
        Fake f = new Fake();
        f.catalogue.put(10L, "Thuốc A");
        f.tags.put(10L, new String[] {"TEMTHUONG", "hộp"});
        HashMap<Long, Product> one = new HashMap<Long, Product>();
        one.put(10L, new Product(10, "temthuong", "hộp", "Thuốc A"));
        GlobalSync.Result r = GlobalSync.run(f, one, 1, false, new Quiet());
        assertTrue(r.ok);
        assertEquals(0, r.changed);
        assertEquals("1 SP · không SP nào đổi", r.summary());
    }

    @Test public void idsGoOutInBatches() {
        Fake f = new Fake();
        HashMap<Long, Product> big = new HashMap<Long, Product>();
        for (long id = 1; id <= 1200; id++) {
            big.put(id, new Product(id, "temthuong", "hộp", "SP " + id));
            f.tags.put(id, new String[] {"temthuong", "hộp"});
        }
        f.catalogue.put(1L, "SP 1");
        GlobalSync.Result r = GlobalSync.run(f, big, 1, false, new Quiet());
        assertTrue(r.ok);
        assertEquals(Arrays.asList(500, 500, 200), f.batchSizes);
        assertEquals(1200, r.answered);
        assertEquals(0, r.changed);
        assertEquals(4, r.calls);
    }

    @Test public void aFailureLeavesNothingHalfDone() {
        Fake f = new Fake();
        HashMap<Long, Product> big = new HashMap<Long, Product>();
        for (long id = 1; id <= 1200; id++) {
            big.put(id, new Product(id, "temthuong", "hộp", "SP " + id));
            f.tags.put(id, new String[] {"temgap", "hộp"});
        }
        f.catalogue.put(1L, "SP 1");
        f.failCall = 2;
        f.failHttp = 403;
        GlobalSync.Result r = GlobalSync.run(f, big, 1, false, new Quiet());
        assertFalse(r.ok);
        assertTrue(r.denied);
        assertNull(r.products);
        assertEquals("Circa lỗi HTTP 403", r.error);
        // Not retried: the key will not gain the permission by asking again.
        assertEquals(2, f.batchSizes.size());
        assertEquals("temthuong", big.get(1L).typeTag);
    }

    @Test public void serverErrorsAreRetriedThenGivenUp() {
        Fake f = circa();
        f.failCall = 1;
        f.failHttp = 502;
        f.failTimes = 2;
        Quiet q = new Quiet();
        GlobalSync.Result r = GlobalSync.run(f, local(), 5, false, q);
        assertTrue(r.error, r.ok);
        assertEquals(2, q.pauses);
        assertEquals("temgap", r.products.get(10L).typeTag);

        f = circa();
        f.failCall = 1;
        f.failHttp = 0;
        f.failNetwork = true;
        q = new Quiet();
        r = GlobalSync.run(f, local(), 5, false, q);
        assertFalse(r.ok);
        assertTrue(r.networkError);
        assertFalse(r.denied);
        assertEquals(GlobalSync.ATTEMPTS, f.batchSizes.size());
        assertEquals(GlobalSync.ATTEMPTS - 1, q.pauses);
    }

    @Test public void stoppingKeepsTheOldTable() {
        Fake f = circa();
        Quiet q = new Quiet();
        q.cancelAfter = 1;
        GlobalSync.Result r = GlobalSync.run(f, local(), -1, false, q);
        assertFalse(r.ok);
        assertTrue(r.cancelled);
        assertNull(r.products);
        assertEquals(0, f.tagCalls);
    }

    @Test public void cataloguePageAndRequestShapes() throws Exception {
        assertEquals("/v1/product/products?limit=100&include_total=true", CircaClient.productPagePath(null, true));
        assertEquals("/v1/product/products?limit=100&cursor=eyJhIjoxMjIwfQ%3D%3D",
                CircaClient.productPagePath("eyJhIjoxMjIwfQ==", false));
        assertEquals("{\"product_ids\":[1,20,300]}", CircaClient.tagListBody(Arrays.asList(1L, 20L, 300L)));

        CircaClient.ProductPage p = CircaClient.parseProductPage("{\"success\":true,\"data\":{\"items\":["
                + "{\"product_id\":1,\"name\":\"Phụ phí\",\"status\":\"ACTIVE\",\"unit_names\":[\"lần\"]},"
                + "{\"product_id\":1220,\"name\":\"Amlor 5mg\"},{\"name\":\"không có id\"}],"
                + "\"next_cursor\":\"eyJhIjoxMjIwfQ\",\"total\":73077}}");
        assertEquals(2, p.items.size());
        assertEquals(1220, p.items.get(1).productId);
        assertEquals("Amlor 5mg", p.items.get(1).name);
        assertEquals("eyJhIjoxMjIwfQ", p.next);
        assertEquals(73077, p.total);

        // Last page: no cursor; a page asked without the count has none.
        p = CircaClient.parseProductPage("{\"success\":true,\"data\":{\"items\":[],\"next_cursor\":\"\"}}");
        assertTrue(p.items.isEmpty());
        assertNull(p.next);
        assertEquals(-1, p.total);
    }

    @Test public void headerShowsTheSyncShortly() {
        assertEquals("đồng bộ 35%", MainActivity.syncShort("Đang đọc cấu hình tem Global 35%"));
        assertEquals("đồng bộ…", MainActivity.syncShort("Đang kiểm tra danh mục Circa"));
    }
}
