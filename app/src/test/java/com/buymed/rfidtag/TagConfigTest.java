package com.buymed.rfidtag;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

import java.util.List;

/** Plain-JVM tests for the RFID tag configuration calls (shapes taken from the Circa admin page). */
public class TagConfigTest {
    private static String unit(String id, String name, String master, String code, double rate, boolean base, boolean rfid) {
        return "{\"id\":\"" + id + "\",\"unit\":\"" + name + "\",\"base_unit\":" + base + ",\"convert_rate\":" + rate
                + ",\"code\":\"" + code + "\",\"master_unit_code\":\"" + master + "\",\"status\":\"ACTIVE\","
                + "\"is_rfid_unit\":" + rfid + "}";
    }

    /** Global list: units in "rfid_unit_options", ids differ from the chain's units. */
    private static final String GLOBAL = "{\"success\":true,\"data\":{\"items\":[{\"product_id\":2009922,"
            + "\"type_tag\":\"temgap\",\"configured\":true,\"rfid_unit_code\":\"lot\",\"rfid_unit_name\":\"lốc\","
            + "\"rfid_config_scope\":\"GLOBAL\",\"retail_units\":[],\"rfid_unit_options\":["
            + unit("63adcb41", "lốc", "lot", "", 4, false, true) + ","
            + unit("bcbf7663", "hộp", "box", "", 1, true, false) + "]}]}}";

    /** Chain list: units in "retail_units". */
    private static final String CLIENT = "{\"success\":true,\"data\":{\"items\":[{\"product_id\":2009922,"
            + "\"type_tag\":\"temthuong\",\"configured\":true,\"rfid_unit_code\":\"box\",\"rfid_unit_name\":\"hộp\","
            + "\"rfid_config_scope\":\"CUSTOMER\",\"retail_units\":["
            + unit("d99933d6", "hộp", "box", "QwuBYMCJb", 1, true, true) + ","
            + unit("657207f9", "lốc", "lot", "EBhVqLvUf", 4, false, false) + ","
            + "{\"id\":\"old\",\"unit\":\"thùng\",\"convert_rate\":24,\"status\":\"INACTIVE\"}"
            + "],\"rfid_unit_options\":[]}]}}";

    @Test public void parsesTheGlobalConfiguration() throws Exception {
        List<CircaClient.TagConfig> all = CircaClient.parseTagConfigs(GLOBAL, true);
        assertEquals(1, all.size());
        CircaClient.TagConfig c = all.get(0);
        assertEquals(2009922, c.productId);
        assertEquals("temgap", c.typeTag);
        assertTrue(c.configured);
        assertTrue(c.hasTag());
        assertTrue(c.fromGlobal());
        assertEquals("lốc", c.unitLabel());
        // Smallest unit first.
        assertEquals(2, c.units.size());
        assertEquals("hộp", c.units.get(0).name);
        assertTrue(c.units.get(0).base);
        assertEquals("lốc", c.units.get(1).name);
        assertEquals("lot", c.units.get(1).code);
        assertSame(c.units.get(1), c.selectedUnit());
    }

    @Test public void parsesTheChainConfiguration() throws Exception {
        CircaClient.TagConfig c = CircaClient.parseTagConfigs(CLIENT, false).get(0);
        assertEquals("temthuong", c.typeTag);
        assertFalse(c.fromGlobal());
        // The inactive unit is not offered.
        assertEquals(2, c.units.size());
        assertEquals("d99933d6", c.selectedUnit().id);
        assertEquals("box", c.selectedUnit().code);
    }

    @Test public void readsAnUnconfiguredProductAndAnEmptyList() throws Exception {
        String none = "{\"success\":true,\"data\":{\"items\":[{\"product_id\":7,\"type_tag\":\"\",\"configured\":false,"
                + "\"rfid_unit_code\":\"\",\"rfid_unit_name\":\"\",\"retail_units\":["
                + unit("u1", "hộp", "box", "", 1, true, false) + "]}]}}";
        CircaClient.TagConfig c = CircaClient.parseTagConfigs(none, false).get(0);
        assertNull(c.typeTag);
        assertFalse(c.hasTag());
        assertFalse(c.configured);
        assertNull(c.selectedUnit());
        assertNull(c.unitLabel());
        assertEquals(1, c.units.size());
        assertEquals("Chưa cấu hình", CircaClient.tagLine(c.typeTag, c.unitLabel()));
        assertTrue(CircaClient.parseTagConfigs("{\"success\":true,\"data\":{\"items\":[]}}", true).isEmpty());
        assertTrue(CircaClient.parseTagConfigs("{\"success\":true,\"data\":{}}", true).isEmpty());
        // The chain list answering with the inherited global configuration.
        String inherited = "{\"success\":true,\"data\":{\"items\":[{\"product_id\":7,\"type_tag\":\"temgap\","
                + "\"rfid_unit_name\":\"lốc\",\"rfid_config_scope\":\"GLOBAL\",\"retail_units\":[]}]}}";
        CircaClient.TagConfig g = CircaClient.parseTagConfigs(inherited, false).get(0);
        assertTrue(g.hasTag());
        assertTrue(g.fromGlobal());
        assertEquals("lốc", g.unitLabel());
    }

    @Test public void normalizesTagSpellings() {
        assertEquals("temthuong", CircaClient.normalizeTag(" TemThuong "));
        assertEquals("temthuong", CircaClient.normalizeTag("Tem thường"));
        assertEquals("temgap", CircaClient.normalizeTag("1"));
        assertEquals("temgap", CircaClient.normalizeTag("tem gập"));
        assertNull(CircaClient.normalizeTag(""));
        assertNull(CircaClient.normalizeTag(null));
        assertEquals("temkhac", CircaClient.normalizeTag("TemKhac"));
        assertEquals("Tem thường", CircaClient.tagLabel("temthuong"));
        assertEquals("Tem gập · lốc", CircaClient.tagLine("temgap", "lốc"));
        assertEquals("Tem gập", CircaClient.tagLine("temgap", null));
    }

    @Test public void buildsTheSaveCallsLikeTheAdminPage() throws Exception {
        CircaClient.TagConfig g = CircaClient.parseTagConfigs(GLOBAL, true).get(0);
        assertEquals("/v1/product/admin/rfid-tag-types/list", CircaClient.tagListPath(true));
        assertEquals("/v1/product/admin/client-rfid-tag-types/list", CircaClient.tagListPath(false));
        assertEquals("/v1/product/admin/2009922/rfid-tag-type", CircaClient.tagSavePath(2009922, true));
        assertEquals("/v1/product/admin/2009922/client-rfid-tag-type", CircaClient.tagSavePath(2009922, false));

        // Global: {"product_id":2009922,"type_tag":"temthuong","rfid_unit_code":"box","rfid_unit_name":"hộp"}
        JSONObject body = new JSONObject(CircaClient.tagBody(2009922, true, "temthuong", g.units.get(0)));
        assertEquals(4, body.length());
        assertEquals(2009922, body.getLong("product_id"));
        assertEquals("temthuong", body.getString("type_tag"));
        assertEquals("box", body.getString("rfid_unit_code"));
        assertEquals("hộp", body.getString("rfid_unit_name"));

        // Chain: {"product_id":2009922,"type_tag":"temthuong","rfid_unit_id":"d99933d6-…"}
        CircaClient.TagConfig c = CircaClient.parseTagConfigs(CLIENT, false).get(0);
        body = new JSONObject(CircaClient.tagBody(2009922, false, "temgap", c.units.get(1)));
        assertEquals(3, body.length());
        assertEquals("temgap", body.getString("type_tag"));
        assertEquals("657207f9", body.getString("rfid_unit_id"));
        assertFalse(body.has("rfid_unit_code"));
    }

    @Test public void describesUnitsAndChanges() throws Exception {
        CircaClient.TagConfig g = CircaClient.parseTagConfigs(GLOBAL, true).get(0);
        CircaClient.TagUnit hop = g.units.get(0), loc = g.units.get(1);
        assertEquals("đơn vị nhỏ nhất", CircaClient.unitNote(hop, g.units));
        assertEquals("1 lốc = 4 hộp", CircaClient.unitNote(loc, g.units));

        assertEquals("", CircaClient.changeSummary(g, "temgap", loc));
        assertEquals("Tem gập → Tem thường", CircaClient.changeSummary(g, "temthuong", loc));
        assertEquals("lốc → hộp", CircaClient.changeSummary(g, "temgap", hop));
        assertEquals("Tem gập → Tem thường · lốc → hộp", CircaClient.changeSummary(g, "temthuong", hop));

        CircaClient.TagConfig empty = new CircaClient.TagConfig();
        assertEquals("Chưa cấu hình → Tem gập · chưa chọn → hộp", CircaClient.changeSummary(empty, "temgap", hop));
        assertTrue(CircaClient.sameUnit(null, null));
        assertFalse(CircaClient.sameUnit(hop, null));
        assertFalse(CircaClient.sameUnit(hop, loc));
    }

    @Test public void theChainConfigurationWinsOverGlobal() throws Exception {
        CircaClient.TagConfig g = CircaClient.parseTagConfigs(GLOBAL, true).get(0);
        CircaClient.TagConfig c = CircaClient.parseTagConfigs(CLIENT, false).get(0);
        CircaClient.TagConfig none = new CircaClient.TagConfig();
        assertSame(c, CircaClient.effective(c, g));
        assertSame(g, CircaClient.effective(none, g));
        assertSame(g, CircaClient.effective(null, g));
        assertSame(c, CircaClient.effective(c, null));
        assertNull(CircaClient.effective(none, none));
        assertNull(CircaClient.effective(null, null));
    }

    @Test public void putsCircasConfigurationOnTheScanResult() throws Exception {
        CircaClient.TagConfig g = CircaClient.parseTagConfigs(GLOBAL, true).get(0);
        // The packaged table still says "hộp" for this product.
        Product local = new Product(2009922, "temgap", "hộp", "PediaSure");
        LookupResult r = new LookupResult();
        assertTrue(Resolver.applyTag(r, g, local, 1));
        assertEquals(LookupResult.TEM_GAP, r.status);
        assertEquals("lốc", r.rfidUnit);
        assertEquals("Circa · Global", r.tagSource);
        assertEquals("Tem gập · hộp", r.localTag);

        CircaClient.TagConfig c = CircaClient.parseTagConfigs(CLIENT, false).get(0);
        r = new LookupResult();
        assertTrue(Resolver.applyTag(r, c, new Product(2009922, "temthuong", "Hộp", "x"), 1));
        assertEquals(LookupResult.TEM_THUONG, r.status);
        assertEquals("Circa · Client 1", r.tagSource);
        assertNull(r.localTag);

        // Not in the local table at all: Circa alone is enough.
        r = new LookupResult();
        assertTrue(Resolver.applyTag(r, c, null, 7));
        assertEquals("hộp", r.rfidUnit);
        assertEquals("Circa · Client 7", r.tagSource);

        // Nothing configured on Circa: the result is left to the local table.
        r = new LookupResult();
        assertFalse(Resolver.applyTag(r, new CircaClient.TagConfig(), local, 1));
        assertFalse(Resolver.applyTag(r, null, local, 1));
        assertNull(r.tagType);
        assertNull(r.tagSource);
    }

    @Test public void parsesTheProductSearch() throws Exception {
        String text = "{\"success\":true,\"data\":{\"page\":1,\"total\":2,\"products\":["
                + "{\"product_id\":2009922,\"name\":\"Sữa PediaSure\",\"volumes\":\"Lốc 4 hộp x 180ml\"},"
                + "{\"product_id\":0,\"name\":\"bỏ\"},{\"product_id\":15,\"name\":\"B\",\"volumes\":\"\"}]}}";
        List<CircaClient.ProductHit> hits = CircaClient.parseProducts(text);
        assertEquals(2, hits.size());
        assertEquals(2009922, hits.get(0).productId);
        assertEquals("Lốc 4 hộp x 180ml", hits.get(0).volumes);
        assertNull(hits.get(1).volumes);
        assertTrue(CircaClient.parseProducts("{\"success\":true,\"data\":{}}").isEmpty());
    }

    @Test public void showsOnlyTheIdPartOfAKey() {
        assertEquals("ck_u_abcd1234…", Settings.keyHint("ck_u_abcd1234.SECRETSECRETSECRET"));
        assertEquals("abcd…", Settings.keyHint("abcdefghijkl"));
        assertEquals("", Settings.keyHint(""));
        assertEquals("", Settings.keyHint(null));
    }

    @Test public void tellsScannedCodesFromTypedNames() {
        assertTrue(TagConfigActivity.looksLikeCode("1763012345678ABCD12"));
        assertFalse(TagConfigActivity.looksLikeCode("pediasure"));
        assertFalse(TagConfigActivity.looksLikeCode("sữa 180ml"));
        assertFalse(TagConfigActivity.looksLikeCode("abc12"));
    }
}
