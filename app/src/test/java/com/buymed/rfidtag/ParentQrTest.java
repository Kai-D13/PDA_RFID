package com.buymed.rfidtag;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/**
 * Plain-JVM tests for the parent QR of a scanned label. The answers are the shape Nextwaves
 * returned on 01/12/2026 for GET /printing/labels/generations/{code}, shortened.
 */
public class ParentQrTest {
    private static String child(String uid, String epc) {
        return "{\"unitUid\":\"" + uid + "\",\"mapped\":" + (epc != null) + ",\"epc\":"
                + (epc == null ? "null" : "\"" + epc + "\"") + ",\"tagStatus\":" + (epc == null ? "null" : "\"active\"")
                + ",\"productId\":\"c736f7a0\",\"warehouseId\":\"3f7bd541\",\"printJobId\":\"\",\"printState\":null}";
    }

    /** A Circa item label reprinted from a parent QR: three labels, one not yet received. */
    private static final String RUN = "{\"code\":\"1794363702000C11\",\"source\":\"tags\",\"generationId\":\"\","
            + "\"parentQr\":\"1792663313190C187\",\"state\":\"tagged\",\"superseded\":false,\"attempt\":0,"
            + "\"expectedCount\":3,\"mintedCount\":3,\"errorCode\":null,\"message\":null,"
            + "\"summary\":{\"total\":3,\"mapped\":2,\"unmapped\":1},\"children\":["
            + child("1794363557039C11", "E280691500004029AFE145CF") + ","
            + child("1794363702000C11", "E280691500005029AFE121CF") + ","
            + child("1794363615015C11", null) + "]}";

    /** A pre-printed RFID label: its QR is the EPC, one label per parent. */
    private static final String EPC_RUN = "{\"code\":\"B51A217125B970000000266B\",\"source\":\"tags\","
            + "\"parentQr\":\"1796096258159B924\",\"state\":\"tagged\",\"summary\":{\"total\":1,\"mapped\":1,\"unmapped\":0},"
            + "\"children\":[" + child("B51A217125B970000000266B", "B51A217125B970000000266B") + "]}";

    @Test public void thuocsiLinksAreTheirOwnParent() {
        QrParser.Parsed p = QrParser.parse("https://thuocsi.vn/qr/1791448234209AA1");
        assertEquals(QrParser.QR_CODE, p.kind);
        assertEquals("1791448234209AA1", p.code);
        assertTrue(p.thuocsi);
        assertTrue(QrParser.parse("thuocsi.vn/qr/1787548411337B731").thuocsi);
        assertTrue(QrParser.parse("HTTPS://WWW.THUOCSI.VN/qr/1787548411337B731?x=1").thuocsi);

        // A Circa item label may be a reprint; a bare code says nothing about where it came from.
        assertFalse(QrParser.parse("https://qr.v2.circa.vn/item/1794363702000C11").thuocsi);
        assertFalse(QrParser.parse("1794363702000C11").thuocsi);
        assertFalse(QrParser.parse("B51A217125B970000000266B").thuocsi);
        // The name somewhere else in the link is not the host.
        assertFalse(QrParser.parse("https://qr.v2.circa.vn/thuocsi.vn/qr/1794363702000C11").thuocsi);
        assertFalse(QrParser.parse("https://notthuocsi.vn/qr/1794363702000C11").thuocsi);
    }

    @Test public void childLabelNamesItsParentUidAndEpc() throws Exception {
        NextwavesClient.LabelRun run = NextwavesClient.parseLabelRun(RUN, "1794363702000C11");
        assertTrue(run.found);
        assertEquals("1792663313190C187", run.parentQr);
        assertEquals("1794363702000C11", run.unitUid);
        assertEquals("E280691500005029AFE121CF", run.epc);
        assertEquals("active", run.tagStatus);
        assertEquals(3, run.total);
        assertEquals(2, run.mapped);
        assertEquals("3 tem · 2 đã gắn EPC", NextwavesClient.runLine(run));

        // Scanned as the full link, or found by the EPC it carries.
        run = NextwavesClient.parseLabelRun(RUN, "https://qr.v2.circa.vn/item/1794363702000c11?x=1");
        assertEquals("E280691500005029AFE121CF", run.epc);
        run = NextwavesClient.parseLabelRun(RUN, "e280691500004029afe145cf");
        assertEquals("1794363557039C11", run.unitUid);

        // Printed but not received yet: a UID with no EPC.
        run = NextwavesClient.parseLabelRun(RUN, "1794363615015C11");
        assertEquals("1794363615015C11", run.unitUid);
        assertNull(run.epc);
    }

    @Test public void parentOfSeveralLabelsNamesNoSingleOne() throws Exception {
        NextwavesClient.LabelRun run = NextwavesClient.parseLabelRun(RUN, "1792663313190C187");
        assertEquals("1792663313190C187", run.parentQr);
        assertNull(run.unitUid);
        assertNull(run.epc);
        assertEquals(3, run.total);
    }

    @Test public void epcLabelAndItsSingleParent() throws Exception {
        NextwavesClient.LabelRun run = NextwavesClient.parseLabelRun(EPC_RUN, "B51A217125B970000000266B");
        assertEquals("1796096258159B924", run.parentQr);
        assertEquals("B51A217125B970000000266B", run.unitUid);
        assertEquals(run.unitUid, run.epc);
        // One label: nothing to count.
        assertNull(NextwavesClient.runLine(run));

        // Scanning the parent of a single label names that label.
        run = NextwavesClient.parseLabelRun(EPC_RUN, "1796096258159B924");
        assertEquals("B51A217125B970000000266B", run.epc);
    }

    @Test public void requestPathCarriesTheCodeSafely() {
        assertEquals("/printing/labels/generations/1794363702000C11", NextwavesClient.labelRunPath("1794363702000C11"));
        assertEquals("/printing/labels/generations/a%2Fb%20c%3Fd", NextwavesClient.labelRunPath("a/b c?d"));
    }

    @Test public void summaryLineOnTheScanScreen() {
        LookupResult r = new LookupResult();
        r.code = "1794363702000C11";
        assertNull(r.parentSummary());
        r.parentLoading = true;
        assertEquals("đang tra…", r.parentSummary());
        r.parentLoading = false;
        r.parentError = "Nextwaves không phản hồi kịp";
        assertEquals("Nextwaves không phản hồi kịp", r.parentSummary());
        r.parentError = null;
        r.run = new NextwavesClient.LabelRun();
        assertEquals("chưa có trên Nextwaves", r.parentSummary());
        r.parentQr = "1792663313190C187";
        assertEquals("1792663313190C187", r.parentSummary());
    }
}
