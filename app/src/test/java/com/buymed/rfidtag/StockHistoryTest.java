package com.buymed.rfidtag;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Assume;
import org.junit.Test;

import java.io.File;
import java.io.FileInputStream;
import java.util.List;

/**
 * v1.3: lots of a product looked up by id, and the 30-day stock history
 * (POST /v1/inventory/history). Bodies follow the shape of real answers; values are made up.
 */
public class StockHistoryTest {
    private static final long DAY = 24L * 3600000L;

    @Test public void splitsLotNumberAndExpiry() {
        assertEquals("429457", CircaClient.splitLot("429457-080930")[0]);
        assertEquals("08/09/2030", CircaClient.splitLot("429457-080930")[1]);
        assertEquals("25074KN", CircaClient.splitLot("25074KN-181027")[0]);
        assertEquals("18/10/2027", CircaClient.splitLot("25074KN-181027")[1]);
        // A dash inside the lot number: only the last 6-digit part is the date.
        assertEquals("AB-12", CircaClient.splitLot("AB-12-010128")[0]);
        assertEquals("01/01/2028", CircaClient.splitLot("AB-12-010128")[1]);
        // Not a date: keep the text as the lot, no expiry.
        assertEquals("LOT-2024", CircaClient.splitLot("LOT-2024")[0]);
        assertNull(CircaClient.splitLot("LOT-2024")[1]);
        assertEquals("X-991399", CircaClient.splitLot("X-991399")[0]);
        assertNull(CircaClient.splitLot("X-991399")[1]);
        assertEquals("NOLOT", CircaClient.splitLot("NOLOT")[0]);
        assertNull(CircaClient.splitLot(null)[0]);
        assertNull(CircaClient.splitLot(null)[1]);
    }

    private static final String STOCK = "{\"success\":true,\"data\":{\"list\":["
            + "{\"sku\":\"CIRCA.AAA-001\",\"product_id\":4751,\"base_unit\":\"viên\",\"on_hand_qty\":29,\"available_qty\":29,"
            + "\"seller_code\":\"CIRCA\",\"items\":["
            + "{\"location_code\":\"General\",\"location_name\":\"General\",\"on_hand_qty\":29,\"details\":["
            + "{\"lot_date\":\"429457-080930\",\"on_hand_qty\":20,\"doc_code\":\"PO2\"},"
            + "{\"lot_date\":\"416797-140330\",\"on_hand_qty\":9,\"doc_code\":\"PO1\"},"
            + "{\"lot_date\":\"400000-010129\",\"on_hand_qty\":0,\"doc_code\":\"PO0\"}]},"
            + "{\"location_code\":\"2C\",\"location_name\":\"2C\",\"on_hand_qty\":0,\"details\":[]}]},"
            + "{\"sku\":\"OTHER.BBB-002\",\"product_id\":4751,\"base_unit\":\"viên\",\"on_hand_qty\":5,\"available_qty\":5,"
            + "\"items\":[{\"location_code\":\"3D\",\"location_name\":\"3D\",\"on_hand_qty\":5,\"details\":["
            + "{\"lot_date\":\"NODATE\",\"on_hand_qty\":5,\"doc_code\":\"PO9\"}]}]}"
            + "],\"total\":2,\"limit\":50,\"page\":1}}";

    @Test public void listsLotsNearestExpiryFirst() throws Exception {
        CircaClient.Stock s = CircaClient.parseStock(STOCK, 4751);
        assertEquals("CIRCA", s.skus.get(0).sellerCode);
        assertNull(s.skus.get(1).sellerCode);
        CircaClient.Lot first = s.skus.get(0).locations.get(0).lots.get(0);
        assertEquals("429457-080930", first.lot);
        assertEquals("429457", first.number);
        assertEquals("08/09/2030", first.expiry);

        List<CircaClient.LotRow> rows = CircaClient.lotRows(s);
        // The empty lot is left out; the lot without a date goes last.
        assertEquals(3, rows.size());
        assertEquals("416797", rows.get(0).lot);
        assertEquals("14/03/2030", rows.get(0).expiry);
        assertEquals("CIRCA.AAA-001", rows.get(0).sku);
        assertEquals("General", rows.get(0).location);
        assertEquals(9, rows.get(0).onHand, 0);
        assertEquals("429457", rows.get(1).lot);
        assertEquals("NODATE", rows.get(2).lot);
        assertNull(rows.get(2).expiry);
        assertEquals("OTHER.BBB-002", rows.get(2).sku);

        assertTrue(CircaClient.lotRows(null).isEmpty());
        assertTrue(CircaClient.lotRows(CircaClient.parseStock("{\"success\":true,\"data\":{\"list\":[]}}", 1)).isEmpty());
    }

    @Test public void asksTheHistoryOfEverySellerOfTheProduct() throws Exception {
        CircaClient.Stock s = CircaClient.parseStock(STOCK, 4751);
        // seller_code when Circa sends it, otherwise the prefix of the SKU code.
        assertEquals("[CIRCA, OTHER]", CircaClient.sellers(s).toString());
        CircaClient.Stock none = CircaClient.parseStock("{\"success\":true,\"data\":{\"list\":[]}}", 1);
        assertEquals(1, CircaClient.sellers(none).size());
        assertEquals("", CircaClient.sellers(none).get(0));
    }

    private static String move(String at, String type, String dir, int qty, String lot, String loc, String ref, String doc) {
        return "{\"id\":\"x\",\"product_id\":4751,\"base_quantity\":" + qty + ",\"lot_date\":\"" + lot + "\","
                + "\"type\":\"" + type + "\",\"ref_number\":\"" + ref + "\",\"location\":{\"name\":\"" + loc + "\",\"code\":\"c\"},"
                + "\"created_at\":\"" + at + "\",\"updated_at\":\"" + at + "\","
                + "\"simple_location_detail\":{\"doc_code\":\"" + doc + "\",\"seller_code\":\"CIRCA\",\"sku_code\":\"\"},"
                + "\"sku_code\":\"CIRCA.AAA-001\",\"location_detail\":{\"on_hand_qty\":0},"
                + "\"quantity_change_direction\":\"" + dir + "\"}";
    }

    private static final String HISTORY = "{\"success\":true,\"data\":{\"allocations\":["
            + move("2026-11-11T07:49:22.833965Z", "COMPLETED_PURCHASE_ORDER", "DECREASE", 20, "429457-080930", "Kho Inbound", "PUT1", "PO2") + ","
            + move("2026-11-11T07:49:22.833965Z", "COMPLETED_PUT", "INCREASE", 20, "429457-080930", "General", "PUT1", "PO2") + ","
            + move("2026-11-11T07:49:18.368567Z", "PURCHASE_ORDER", "INCREASE", 20, "429457-080930", "Kho Inbound", "GR1", "PO2") + ","
            + move("2026-11-07T07:07:01.655045Z", "TRANSFER_OUT", "DECREASE", 30, "421322-220530", "General", "TRF1", "PO1") + ","
            + move("2026-11-05T01:00:00Z", "SOMETHING_NEW", "INCREASE", 2, "421322-220530", "General", "ADJ1", "PO1") + ","
            + move("2026-11-04T01:00:00Z", "STOCK_CHECK", "NEUTRAL", 7, "421322-220530", "General", "CHK1", "PO1") + ","
            + move("2026-04-28T11:07:32.698845Z", "SALE_ORDERED", "DECREASE", 10, "416797-140330", "General", "DHC1", "PO1") + ","
            + "{\"id\":\"other\",\"product_id\":999,\"base_quantity\":5,\"type\":\"SALE_ORDERED\","
            + "\"created_at\":\"2026-11-10T00:00:00Z\",\"quantity_change_direction\":\"DECREASE\"},"
            + "{\"id\":\"nodate\",\"product_id\":4751,\"base_quantity\":5,\"type\":\"SALE_ORDERED\","
            + "\"quantity_change_direction\":\"DECREASE\"}"
            + "]}}";

    @Test public void parsesHistoryRows() throws Exception {
        CircaClient.History h = CircaClient.parseHistory(HISTORY, 4751);
        // Another product's row and a row without a time are dropped.
        assertEquals(7, h.moves.size());
        CircaClient.Move m = h.moves.get(0);
        assertEquals("COMPLETED_PURCHASE_ORDER", m.type);
        assertEquals(-1, m.sign);
        assertEquals(20, m.qty, 0);
        assertEquals(-20, m.signed(), 0);
        assertEquals("429457", m.lot);
        assertEquals("08/09/2030", m.expiry);
        assertEquals("Kho Inbound", m.location);
        assertEquals("PUT1", m.ref);
        assertEquals("PO2", m.doc);
        assertEquals("CIRCA.AAA-001", m.sku);
        assertEquals(CircaClient.parseIso("2026-11-11T07:49:22.833Z"), m.time);
        assertEquals(0, h.moves.get(5).sign);

        assertTrue(CircaClient.parseHistory("{\"success\":true,\"data\":{\"allocations\":[]}}", 1).moves.isEmpty());
        assertTrue(CircaClient.parseHistory("{\"success\":true,\"data\":{}}", 1).moves.isEmpty());
    }

    @Test public void readsIsoTimes() {
        // 2026-11-11T07:49:22Z
        long base = 1794383362000L;
        assertEquals(base, CircaClient.parseIso("2026-11-11T07:49:22Z"));
        assertEquals(base + 833, CircaClient.parseIso("2026-11-11T07:49:22.833965Z"));
        assertEquals(base + 500, CircaClient.parseIso("2026-11-11T07:49:22.5Z"));
        assertEquals(base, CircaClient.parseIso("2026-11-11T14:49:22+07:00"));
        assertEquals(base, CircaClient.parseIso("2026-11-11T05:49:22.000-02:00"));
        assertEquals(0, CircaClient.parseIso(null));
        assertEquals(0, CircaClient.parseIso("hôm qua"));
        assertEquals(0, CircaClient.parseIso("2026-11-11"));
    }

    @Test public void summarisesTheLastThirtyDays() throws Exception {
        CircaClient.History h = CircaClient.parseHistory(HISTORY, 4751);
        h.onHandNow = 29;
        long now = CircaClient.parseIso("2026-11-22T10:00:00Z");
        CircaClient.HistoryView v = CircaClient.historyView(h, now, 30);
        // The April sale is outside the window.
        assertEquals(6, v.moves.size());
        assertEquals(now - 30 * DAY, v.from);
        assertEquals(now, v.to);
        // Newest first.
        assertTrue(v.moves.get(0).time >= v.moves.get(1).time);
        assertEquals("STOCK_CHECK", v.moves.get(5).type);
        // In: PO 20 + the unknown type 2. Out: transfer 30. Inbound -> shelf nets to zero.
        assertEquals(22, v.in, 0);
        assertEquals(30, v.out, 0);
        assertEquals(0, v.internalNet, 0);
        assertEquals(29, v.closing, 0);
        assertEquals(37, v.opening, 0);
        assertEquals(v.closing, v.opening + v.in - v.out + v.internalNet, 1e-9);

        // One day back: nothing happened, opening = closing.
        CircaClient.HistoryView quiet = CircaClient.historyView(h, now, 1);
        assertTrue(quiet.moves.isEmpty());
        assertEquals(29, quiet.opening, 0);
        assertEquals(0, quiet.in, 0);

        // A half-logged internal move shows up instead of silently bending the totals.
        CircaClient.History broken = CircaClient.parseHistory("{\"success\":true,\"data\":{\"allocations\":["
                + move("2026-11-20T00:00:00Z", "COMPLETED_PUT", "INCREASE", 4, "1-010130", "General", "PUT", "PO") + "]}}", 4751);
        broken.onHandNow = 10;
        CircaClient.HistoryView b = CircaClient.historyView(broken, now, 30);
        assertEquals(4, b.internalNet, 0);
        assertEquals(6, b.opening, 0);
        assertEquals(0, b.in, 0);
    }

    @Test public void namesMovementTypes() {
        assertEquals("Bán hàng", CircaClient.moveLabel("SALE_ORDERED"));
        assertEquals("Nhận hàng PO", CircaClient.moveLabel("PURCHASE_ORDER"));
        assertEquals("Cất lên kệ", CircaClient.moveLabel("COMPLETED_PUT"));
        assertEquals("SOMETHING_NEW", CircaClient.moveLabel("SOMETHING_NEW"));
        assertEquals("Không rõ loại", CircaClient.moveLabel(null));
        assertTrue(CircaClient.isInternal("TRANSFER_LOCATION_OUT"));
        assertTrue(CircaClient.isInternal("COMPLETED_TRANSFER_IN"));
        assertFalse(CircaClient.isInternal("TRANSFER_OUT"));
        assertFalse(CircaClient.isInternal("SOMETHING_NEW"));
        assertFalse(CircaClient.isInternal(null));
        assertEquals("+20", CircaClient.signedQty(20));
        assertEquals("-1.250", CircaClient.signedQty(-1250));
        assertEquals("+2,5", CircaClient.signedQty(2.5));
        assertEquals("0", CircaClient.signedQty(0));
    }

    // ---- lost stock: location WH-MISSING ("Kho thất lạc"), which Circa keeps in on_hand_qty

    /** The shape of product 2271 in BEVERLY on 23/12/2026: 100 on the shelf, 25 lost. */
    private static final String LOST_STOCK = "{\"success\":true,\"data\":{\"list\":["
            + "{\"sku\":\"CIRCA.STA-SCA-002\",\"product_id\":2271,\"base_unit\":\"viên\",\"on_hand_qty\":125,\"available_qty\":100,"
            + "\"seller_code\":\"CIRCA\",\"items\":["
            + "{\"location_code\":\"WH-MISSING\",\"location_name\":\"Kho thất lạc\",\"on_hand_qty\":25,\"available_qty\":25,\"details\":["
            + "{\"lot_date\":\"060425-290428\",\"on_hand_qty\":5,\"doc_code\":\"PO1\"},"
            + "{\"lot_date\":\"440626-270629\",\"on_hand_qty\":20,\"doc_code\":\"PO2\"}]},"
            + "{\"location_code\":\"General\",\"location_name\":\"General\",\"on_hand_qty\":100,\"available_qty\":100,\"details\":["
            + "{\"lot_date\":\"490726-150729\",\"on_hand_qty\":100,\"doc_code\":\"PO3\"}]}]}"
            + "],\"total\":1,\"limit\":50,\"page\":1}}";

    /** Product 879872 the same day: everything Circa has is lost. */
    private static final String ONLY_LOST_STOCK = "{\"success\":true,\"data\":{\"list\":["
            + "{\"sku\":\"CIRCA.AKC62AXH\",\"product_id\":879872,\"base_unit\":\"miếng\",\"on_hand_qty\":40,\"available_qty\":0,"
            + "\"seller_code\":\"CIRCA\",\"items\":["
            + "{\"location_code\":\"wh-missing\",\"location_name\":\"Kho thất lạc\",\"on_hand_qty\":40,\"available_qty\":40,\"details\":["
            + "{\"lot_date\":\"BD09A-070728\",\"on_hand_qty\":40,\"doc_code\":\"PO4\"}]}]}"
            + "],\"total\":1,\"limit\":50,\"page\":1}}";

    @Test public void lostStockIsNotCountedAsStock() throws Exception {
        CircaClient.Stock s = CircaClient.parseStock(LOST_STOCK, 2271);
        assertEquals(100, s.onHand, 0);
        assertEquals(25, s.missing, 0);
        assertEquals(100, s.available, 0);
        assertEquals(100, s.skus.get(0).onHand, 0);
        assertEquals(25, s.skus.get(0).missing, 0);
        // The location is still there to be shown, marked.
        assertTrue(s.skus.get(0).locations.get(0).missing);
        assertEquals(25, s.skus.get(0).locations.get(0).onHand, 0);
        assertFalse(s.skus.get(0).locations.get(1).missing);
        assertEquals("100 viên", CircaClient.stockLine(s, null, null));
        assertEquals("thất lạc 25 viên", CircaClient.missingNote(s));
        // Nobody can pick a lost lot.
        List<CircaClient.LotRow> rows = CircaClient.lotRows(s);
        assertEquals(1, rows.size());
        assertEquals("490726", rows.get(0).lot);
        assertEquals("General", rows.get(0).location);

        CircaClient.Stock only = CircaClient.parseStock(ONLY_LOST_STOCK, 879872);
        assertEquals(0, only.onHand, 0);
        assertEquals(40, only.missing, 0);
        assertEquals("0 miếng", CircaClient.stockLine(only, null, null));
        assertEquals("thất lạc 40 miếng", CircaClient.missingNote(only));
        assertTrue(CircaClient.lotRows(only).isEmpty());
        // The history is still asked for: the SKU row is there.
        assertEquals("[CIRCA]", CircaClient.sellers(only).toString());

        CircaClient.Stock plain = CircaClient.parseStock(STOCK, 4751);
        assertEquals(34, plain.onHand, 0);
        assertEquals(0, plain.missing, 0);
        assertNull(CircaClient.missingNote(plain));
        assertNull(CircaClient.missingNote(null));
    }

    private static String moveAt(String at, String type, String dir, int qty, String lot, String loc, String code, String ref) {
        return "{\"id\":\"x\",\"product_id\":2271,\"base_quantity\":" + qty + ",\"lot_date\":\"" + lot + "\","
                + "\"type\":\"" + type + "\",\"ref_number\":\"" + ref + "\",\"location\":{\"name\":\"" + loc + "\",\"code\":\"" + code + "\"},"
                + "\"created_at\":\"" + at + "\",\"sku_code\":\"CIRCA.STA-SCA-002\","
                + "\"quantity_change_direction\":\"" + dir + "\"}";
    }

    private static final String LOST = "Kho thất lạc";

    /** A count that wrote 25 off as lost (as Circa logs it: two lines per lot), with other moves around it. */
    private static final String LOST_HISTORY = "{\"success\":true,\"data\":{\"allocations\":["
            + moveAt("2026-12-18T02:00:00Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 2, "060425-290428", LOST, "WH-MISSING", "ADQ2") + ","
            + moveAt("2026-12-18T02:00:00Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 2, "060425-290428", "General", "General", "ADQ2") + ","
            + moveAt("2026-12-16T11:30:38.126097Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 20, "440626-270629", LOST, "WH-MISSING", "ADQ1") + ","
            + moveAt("2026-12-16T11:30:38.126097Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 5, "060425-290428", LOST, "WH-MISSING", "ADQ1") + ","
            + moveAt("2026-12-16T11:30:38.126097Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 20, "440626-270629", "General", "General", "ADQ1") + ","
            + moveAt("2026-12-16T11:30:38.126097Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 5, "060425-290428", "General", "General", "ADQ1") + ","
            + moveAt("2026-12-16T11:30:38.126097Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 3, "490726-150729", "General", "General", "ADQ1") + ","
            + moveAt("2026-12-12T03:00:00Z", "SALE_ORDERED", "DECREASE", 10, "490726-150729", "General", "General", "DHC1") + ","
            + moveAt("2026-12-10T11:07:20Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 1, "490726-150729", "General", "General", "ADQ0")
            + "]}}";

    @Test public void lostStockMovesAreOneWayOutOfTheStore() throws Exception {
        CircaClient.History h = CircaClient.parseHistory(LOST_HISTORY, 2271);
        assertEquals(9, h.moves.size());
        // Found again: the lost-stock half is marked, the shelf half is the one that counts.
        assertTrue(h.moves.get(0).missing);
        assertFalse(h.moves.get(0).lost);
        assertTrue(h.moves.get(1).lost);
        assertEquals("Tìm lại từ thất lạc", CircaClient.moveTitle(h.moves.get(1)));
        assertTrue(h.moves.get(2).missing);
        assertTrue(h.moves.get(4).lost);
        assertEquals("Chuyển sang thất lạc", CircaClient.moveTitle(h.moves.get(4)));
        assertEquals("Chuyển sang thất lạc", CircaClient.moveTitle(h.moves.get(5)));
        // Same document, another lot, nothing in the lost-stock location: a plain correction.
        assertFalse(h.moves.get(6).lost);
        assertEquals("Điều chỉnh giảm", CircaClient.moveTitle(h.moves.get(6)));
        assertFalse(h.moves.get(8).lost);
        assertEquals("Điều chỉnh tăng", CircaClient.moveTitle(h.moves.get(8)));
        assertEquals("Bán hàng", CircaClient.moveTitle(h.moves.get(7)));

        // 100 on the shelf now (the 23 still lost are not in the number).
        h.onHandNow = 100;
        long now = CircaClient.parseIso("2026-12-23T10:00:00Z");
        CircaClient.HistoryView v = CircaClient.historyView(h, now, 30);
        assertEquals(6, v.moves.size());
        for (CircaClient.Move m : v.moves) assertFalse(m.missing);
        assertEquals(3, v.in, 0);
        assertEquals(38, v.out, 0);
        assertEquals(0, v.internalNet, 0);
        assertEquals(100, v.closing, 0);
        assertEquals(135, v.opening, 0);
        assertEquals(v.closing, v.opening + v.in - v.out + v.internalNet, 1e-9);
    }

    @Test public void aLostStockMoveNeedsItsOtherHalfToRenameAShelfMove() throws Exception {
        // Same document and lot but the same direction, a move without a document, and a type
        // that is not a correction: none of them is the other half.
        CircaClient.History h = CircaClient.parseHistory("{\"success\":true,\"data\":{\"allocations\":["
                + moveAt("2026-12-16T00:00:00Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 5, "L-010130", LOST, "WH-MISSING", "ADQ1") + ","
                + moveAt("2026-12-16T00:00:00Z", "CHANGE_QUANTITY_INCREASE", "INCREASE", 5, "L-010130", "General", "General", "ADQ1") + ","
                + moveAt("2026-12-16T00:00:00Z", "SALE_ORDERED", "DECREASE", 5, "L-010130", "General", "General", "ADQ1") + ","
                + moveAt("2026-12-16T00:00:00Z", "CHANGE_QUANTITY_DECREASE", "DECREASE", 5, "M-010130", "General", "General", "ADQ1")
                + "]}}", 2271);
        assertTrue(h.moves.get(0).missing);
        for (int i = 1; i < 4; i++) assertFalse("move " + i, h.moves.get(i).lost);
        assertEquals("Điều chỉnh tăng", CircaClient.moveTitle(h.moves.get(1)));
        assertEquals("Bán hàng", CircaClient.moveTitle(h.moves.get(2)));
    }

    /**
     * A real answer of POST /v1/inventory/history saved to a file (not in the repo: it holds cost
     * prices and document codes). Run with -Dcirca.history=/path/response_body.json
     * -Dcirca.history.product=4751 -Dcirca.history.onhand=29; skipped otherwise.
     */
    @Test public void reconcilesARealHistoryWithTheStock() throws Exception {
        String path = System.getProperty("circa.history");
        Assume.assumeTrue(path != null && new File(path).isFile());
        long product = Long.parseLong(System.getProperty("circa.history.product", "4751"));
        double onHand = Double.parseDouble(System.getProperty("circa.history.onhand", "29"));
        String text = ApiClient.readAll(new FileInputStream(path));
        CircaClient.History h = CircaClient.parseHistory(text, product);
        assertFalse(h.moves.isEmpty());
        h.onHandNow = onHand;
        double net = 0, internal = 0;
        int counted = 0;
        for (CircaClient.Move m : h.moves) {
            // Lost stock is not the store's: pass the on-hand quantity without it.
            if (m.missing) continue;
            counted++;
            net += m.signed();
            if (CircaClient.isInternal(m.type)) internal += m.signed();
            assertTrue("no lot date in " + m.lot, m.expiry != null);
            assertTrue("unknown type " + m.type, !CircaClient.moveLabel(m.type).equals(m.type));
        }
        // The whole log adds up to what is on the shelves, and moves inside the store cancel out.
        assertEquals(onHand, net, 1e-6);
        assertEquals(0, internal, 1e-6);
        CircaClient.HistoryView all = CircaClient.historyView(h, System.currentTimeMillis(), 36500);
        assertEquals(0, all.opening, 1e-6);
        assertEquals(counted, all.moves.size());
        System.out.println("real history: " + h.moves.size() + " moves, in " + all.in + ", out " + all.out);
    }
}
