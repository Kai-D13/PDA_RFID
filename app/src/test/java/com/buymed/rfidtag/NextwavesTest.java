package com.buymed.rfidtag;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** Plain-JVM tests for the Nextwaves EPC count (parsing + the ledger algorithm of the NW brief). */
public class NextwavesTest {
    private static final String WH = NextwavesClient.WH_LUMINA;
    private static final String OTHER = NextwavesClient.WH_FLORITA;

    @Test public void matchesCircaStoresToNwWarehouses() {
        // By POS code first: the name does not matter, nor does the case of the code.
        assertEquals("7b9fde8f-a55a-4c48-ac58-0e3b4cdbd2b7", NextwavesClient.warehouseFor("POS0059", "CIRCA TAM VIET"));
        assertEquals("7b9fde8f-a55a-4c48-ac58-0e3b4cdbd2b7", NextwavesClient.warehouseFor(" pos0059 ", "tên khác"));
        assertEquals(NextwavesClient.WH_LUMINA, NextwavesClient.warehouseFor("POS0012", null));
        assertEquals(NextwavesClient.WH_FLORITA, NextwavesClient.warehouseFor("POS0068", ""));
        // Unknown code: the whole name, ignoring case, accents and extra spaces.
        assertEquals(NextwavesClient.WH_LUMINA, NextwavesClient.warehouseFor("", "CIRCA LUMINA"));
        assertEquals(NextwavesClient.WH_FLORITA, NextwavesClient.warehouseFor("POS9999", " Circa  Florita "));
        assertEquals("dee2bb5c-74ad-4378-a848-d8d6226f458b", NextwavesClient.warehouseFor(null, "Circa Nam Việt"));
        // A name that merely contains a known one is another store.
        assertEquals("", NextwavesClient.warehouseFor("", "CIRCA LUMINA 2"));
        assertEquals("", NextwavesClient.warehouseFor("POS0084", "CIRCA KHO BẮC NINH"));
        assertEquals("", NextwavesClient.warehouseFor(null, null));
        assertEquals("LUMINA", NextwavesClient.warehouseLabel(WH));
        assertEquals("FLORITA", NextwavesClient.warehouseLabel(OTHER.toUpperCase()));
        assertEquals("TAM VIET", NextwavesClient.warehouseLabel("7b9fde8f-a55a-4c48-ac58-0e3b4cdbd2b7"));
        assertEquals("0a1b2c3d…", NextwavesClient.warehouseLabel("0a1b2c3d-0000-0000-0000-000000000000"));
        assertEquals("", NextwavesClient.warehouseLabel(null));
        assertEquals("3c945a78-bccb-489f-83b0-bb029762c913", NextwavesClient.warehouseFor("", "Circa Thong Nhat"));
        assertEquals("THỐNG NHẤT", NextwavesClient.shortName("CIRCA THỐNG NHẤT"));
        assertEquals("In transit", NextwavesClient.shortName("In transit"));
        assertTrue(NextwavesClient.isUuid(WH));
        assertFalse(NextwavesClient.isUuid("Lumina"));
        assertFalse(NextwavesClient.isUuid(""));
    }

    @Test public void builtInWarehouseListIsWellFormed() {
        java.util.Set<String> codes = new java.util.HashSet<String>();
        java.util.Set<String> names = new java.util.HashSet<String>();
        java.util.Set<String> ids = new java.util.HashSet<String>();
        assertEquals(25, NextwavesClient.WAREHOUSES.length);
        for (String[] w : NextwavesClient.WAREHOUSES) {
            assertEquals(3, w.length);
            assertTrue(w[0], w[0].matches("POS[0-9]{4}"));
            assertTrue(w[1], w[1].startsWith("CIRCA "));
            assertTrue(w[2], NextwavesClient.isUuid(w[2]));
            assertEquals(w[2], w[2].toLowerCase());
            assertTrue("mã POS trùng " + w[0], codes.add(w[0]));
            assertTrue("tên trùng " + w[1], names.add(NextwavesClient.nameKey(w[1])));
            assertTrue("UUID trùng " + w[2], ids.add(w[2]));
            assertEquals(w[2], NextwavesClient.warehouseByCode(w[0]));
            assertEquals(w[2], NextwavesClient.warehouseByName(w[1]));
        }
    }

    @Test public void findsAWarehouseByNameInTheNwList() throws Exception {
        String json = "[{\"id\":\"97563C80-bc03-4991-adb9-9663c7040ac0\",\"name\":\"CIRCA MỚI MỞ\",\"code\":\"407052\","
                + "\"locationType\":\"warehouse\",\"closedAt\":null},"
                + "{\"id\":\"3c945a78-bccb-489f-83b0-bb029762c913\",\"name\":\"CIRCA THỐNG NHẤT\",\"code\":\"406977\","
                + "\"locationType\":\"warehouse\",\"closedAt\":null},"
                + "{\"id\":\"e7c83efa-1af1-4b92-8431-538af304e8de\",\"name\":\"In transit\",\"code\":null,\"locationType\":\"transit\"},"
                + "{\"id\":\"11111111-1111-1111-1111-111111111111\",\"name\":\"CIRCA CŨ\",\"locationType\":\"warehouse\","
                + "\"closedAt\":\"2026-11-01T00:00:00.000Z\"},"
                + "{\"id\":\"not-a-uuid\",\"name\":\"CIRCA HỎNG\"}, null]";
        java.util.List<NextwavesClient.Warehouse> list = NextwavesClient.parseWarehouses(json);
        assertEquals(2, list.size());                       // transit, closed and malformed rows left out
        assertEquals("97563c80-bc03-4991-adb9-9663c7040ac0", list.get(0).id);
        assertEquals("407052", list.get(0).code);
        assertEquals("CIRCA THỐNG NHẤT", NextwavesClient.matchByName(list, "Circa Thong Nhat").name);
        assertEquals("CIRCA MỚI MỞ", NextwavesClient.matchByName(list, "circa moi mo").name);
        assertNull(NextwavesClient.matchByName(list, "CIRCA MỚI MỞ 2"));
        assertNull(NextwavesClient.matchByName(list, "In transit"));
        assertNull(NextwavesClient.matchByName(list, ""));
        assertNull(NextwavesClient.matchByName(null, "CIRCA MỚI MỞ"));
        assertEquals(1, NextwavesClient.parseWarehouses("{\"data\":[{\"id\":\"" + WH + "\",\"name\":\"CIRCA LUMINA\"}]}").size());
        assertEquals(0, NextwavesClient.parseWarehouses("{}").size());
    }

    @Test public void listsTheTagsInStock() throws Exception {
        NextwavesClient.Ledger led = new NextwavesClient.Ledger();
        NextwavesClient.parseLedgerPage("{\"data\":["
                + "{\"warehouseId\":\"" + WH + "\",\"quantity\":9,\"epcs\":[\"E3\",\"E1\",\"E2\"]},"   // 3 each
                + "{\"warehouseId\":\"" + WH + "\",\"quantity\":-3,\"epcs\":[\"E2\"]},"                // E2 sold out
                + "{\"warehouseId\":\"" + WH + "\",\"quantity\":-1,\"epcs\":[\"E3\"]},"                // E3 partly sold
                + "{\"warehouseId\":\"" + OTHER + "\",\"quantity\":5,\"epcs\":[\"E9\"]}"               // other warehouse
                + "],\"nextAfter\":4}", WH, led);
        java.util.List<NextwavesClient.Epc> in = led.inStock();
        assertEquals(2, in.size());
        assertEquals(led.inStockCount(), in.size());
        assertEquals("E1", in.get(0).epc);                  // sorted by EPC
        assertEquals(3, in.get(0).quantity, 1e-9);
        assertEquals("E3", in.get(1).epc);
        assertEquals(2, in.get(1).quantity, 1e-9);
        double sum = 0;
        for (NextwavesClient.Epc e : in) sum += e.quantity;
        assertEquals(led.inStockQuantity(), sum, 1e-9);
        assertTrue(new NextwavesClient.EpcStock().epcs.isEmpty());
    }

    @Test public void parsesProductAndSummary() throws Exception {
        NextwavesClient.Product p = NextwavesClient.parseProduct("{\"id\":\"45bd0fc9-c0cc-4ac5-8bee-d9b84468845e\","
                + "\"productIdentifier\":\"CIRCA-10871\",\"title\":\"Bao cao su durex\",\"baseUnitOfMeasure\":\"cái\"}");
        assertEquals("45bd0fc9-c0cc-4ac5-8bee-d9b84468845e", p.id);
        assertEquals("CIRCA-10871", p.identifier);
        assertEquals("cái", p.baseUnit);
        // Same object wrapped in {"data": …}
        NextwavesClient.Product w = NextwavesClient.parseProduct("{\"data\":{\"id\":\"x\",\"baseUnitOfMeasure\":\"viên\"}}");
        assertEquals("x", w.id);
        assertEquals("viên", w.baseUnit);

        NextwavesClient.Summary s = NextwavesClient.parseSummary(
                "{\"systemStock\":93,\"remoteStock\":0,\"rfidStock\":93,\"untaggedStock\":0,\"discrepancy\":0}");
        assertEquals(93, s.rfidStock, 1e-9);
        assertEquals(93, s.systemStock, 1e-9);
        NextwavesClient.Summary empty = NextwavesClient.parseSummary("{\"rfidStock\":null}");
        assertEquals(0, empty.rfidStock, 1e-9);
    }

    @Test public void countsTagsFromTheLedger() throws Exception {
        NextwavesClient.Ledger led = new NextwavesClient.Ledger();
        long next = NextwavesClient.parseLedgerPage("{\"data\":["
                // one receipt of 6 over two tags: 3 each
                + "{\"ledgerNumber\":1,\"warehouseId\":\"" + WH + "\",\"quantity\":6,\"epcs\":[\"E1\",\"E2\"]},"
                // E1 sold out
                + "{\"ledgerNumber\":2,\"warehouseId\":\"" + WH.toUpperCase() + "\",\"quantity\":-3,\"epcs\":[\"E1\"]},"
                // another warehouse: ignored
                + "{\"ledgerNumber\":3,\"warehouseId\":\"" + OTHER + "\",\"quantity\":10,\"epcs\":[\"E3\"]},"
                // one tag holding a whole box of 1104, then 2 sold from it: still 1 tag, 1102 left
                + "{\"ledgerNumber\":4,\"warehouseId\":\"" + WH + "\",\"quantity\":1104,\"epcs\":[\"E4\"]},"
                + "{\"ledgerNumber\":5,\"warehouseId\":\"" + WH + "\",\"quantity\":-2,\"epcs\":[\"E4\"]},"
                // rows without EPCs do not count
                + "{\"ledgerNumber\":6,\"warehouseId\":\"" + WH + "\",\"quantity\":50,\"epcs\":[]}"
                + "],\"nextAfter\":6}", WH, led);
        assertEquals(6, next);
        assertEquals(6, led.rows);
        // page 2 (cursor 6): EPCs as objects, then the empty page that ends paging
        next = NextwavesClient.parseLedgerPage("{\"data\":[{\"ledgerNumber\":7,\"warehouseId\":\"" + WH
                + "\",\"quantity\":2,\"epcs\":[{\"epc\":\"E5\"},{\"epc\":\"E6\"}]}],\"nextAfter\":7}", WH, led);
        assertEquals(7, next);
        assertEquals(-1, NextwavesClient.parseLedgerPage("{\"data\":[],\"nextAfter\":7}", WH, led));

        assertEquals(4, led.inStockCount());                 // E2, E4, E5, E6
        assertEquals(3 + 1102 + 1 + 1, led.inStockQuantity(), 1e-9);
        assertEquals(5, led.epcs().size());                  // E1..E6 without E3
        assertFalse(led.epcs().contains("E3"));
    }

    @Test public void ledgerEdgeCases() throws Exception {
        NextwavesClient.Ledger led = new NextwavesClient.Ledger();
        // Without afterLedgerNumber NW answers a bare array: read it, but there is no cursor.
        assertEquals(-1, NextwavesClient.parseLedgerPage("[{\"warehouseId\":\"" + WH
                + "\",\"quantity\":1,\"epcs\":[\"A\",\"B\",\"C\"]}]", WH, led));
        // 1/3 each, rounded to 3 decimals, still > 0
        assertEquals(3, led.inStockCount());
        assertEquals(0.999, led.inStockQuantity(), 1e-9);
        // A balance that only rounds to 0 is not in stock.
        NextwavesClient.Ledger tiny = new NextwavesClient.Ledger();
        NextwavesClient.parseLedgerPage("{\"data\":[{\"warehouseId\":\"" + WH + "\",\"quantity\":1,\"epcs\":[\"T\"]},"
                + "{\"warehouseId\":\"" + WH + "\",\"quantity\":-0.9999,\"epcs\":[\"T\"]}]}", WH, tiny);
        assertEquals(0, tiny.inStockCount());
        assertTrue(NextwavesClient.ledgerPath("p-1", WH, 0).endsWith("&limit=1000&afterLedgerNumber=0"));
    }

    @Test public void readsSingleEpcAnswers() throws Exception {
        double[] a = NextwavesClient.parseEpc("{\"status\":\"active\",\"warehouseId\":\"" + WH
                + "\",\"circaProductId\":\"1467\",\"unit\":\"hộp\",\"baseQuantity\":1104}", WH);
        assertEquals(1, a[0], 0);
        assertEquals(1104, a[1], 1e-9);
        assertEquals(0, NextwavesClient.parseEpc("{\"status\":\"sold\",\"warehouseId\":\"" + WH + "\"}", WH)[0], 0);
        assertEquals(0, NextwavesClient.parseEpc("{\"status\":\"active\",\"warehouseId\":\"" + OTHER + "\"}", WH)[0], 0);
    }

    @Test public void formatsTheTagLine() {
        NextwavesClient.EpcStock s = new NextwavesClient.EpcStock();
        s.found = true;
        s.epcCount = 31;
        s.epcQuantity = 93;
        s.rfidStock = 93;
        s.baseUnit = "cái";
        s.consistent = true;
        assertEquals("31 thẻ · 93 cái", NextwavesClient.line(s));
        s.consistent = false;
        assertEquals("31 thẻ · 93 cái (chưa khớp NW)", NextwavesClient.line(s));
        NextwavesClient.EpcStock zero = new NextwavesClient.EpcStock();
        zero.found = true;
        zero.consistent = true;
        assertEquals("0 thẻ", NextwavesClient.line(zero));
        assertEquals("0 thẻ (sản phẩm chưa có trên NW)", NextwavesClient.line(new NextwavesClient.EpcStock()));
        assertNull(NextwavesClient.line(null));
    }

    @Test public void builtInKeyIsOptional() {
        // CI and fresh clones have no (gitignored) BuiltinKeys class: no key, no crash.
        assertEquals("", Settings.builtinKey("com.buymed.rfidtag.NoSuchKeysClass"));
        assertEquals("", Settings.builtinKey("java.lang.String")); // class without NW_KEY
    }

    @Test public void explainsHttpErrors() {
        CircaClient.Reply<Void> r = new CircaClient.Reply<Void>();
        NextwavesClient.describeError(401, "{\"code\":\"UNAUTHORIZED\",\"message\":\"Invalid API key\"}", r);
        assertFalse(r.ok);
        assertEquals("UNAUTHORIZED", r.errorCode);
        assertTrue(r.message.contains("Khóa Nextwaves sai"));
        NextwavesClient.describeError(500, "{\"error\":{\"code\":\"X\",\"message\":\"boom\"}}", r);
        assertEquals("X", r.errorCode);
        assertEquals("Nextwaves lỗi HTTP 500 — boom", r.message);
        NextwavesClient.describeError(502, "<html>bad gateway</html>", r);
        assertEquals("HTTP_502", r.errorCode);
        NextwavesClient.describeError(429, "", r);
        assertTrue(r.message.contains("giới hạn"));
    }
}
