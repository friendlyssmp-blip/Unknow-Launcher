package unknow.capes.core;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CapeConfigTest {

    @Test
    void defaultsAreSane() {
        CapeConfig config = CapeConfig.defaults();
        assertTrue(config.enabled());
        assertTrue(config.overrideOfficialCape());
        assertEquals(10, config.refreshMinutes());
        assertEquals(600_000L, config.refreshMillis());
        assertTrue(config.allowedHosts().contains("raw.githubusercontent.com"));
    }

    @Test
    void partialConfigKeepsDefaults() {
        JsonObject json = JsonParser.parseString("{\"enabled\": false}").getAsJsonObject();
        CapeConfig config = CapeConfigCodec.fromJson(json, CapeConfig.defaults());
        assertFalse(config.enabled());
        assertEquals(10, config.refreshMinutes());
    }

    @Test
    void readsEveryKey() {
        JsonObject json = JsonParser.parseString("""
                {"enabled": true, "url": "https://cdn.jsdelivr.net/x.json", "refreshMinutes": 30,
                 "allowedHosts": ["cdn.jsdelivr.net"], "overrideOfficialCape": false,
                 "connectTimeoutSeconds": 3, "readTimeoutSeconds": 7, "maxManifestBytes": 4096,
                 "maxCapeBytes": 8192, "maxCapeWidth": 512, "maxCapeHeight": 256}
                """).getAsJsonObject();
        CapeConfig config = CapeConfigCodec.fromJson(json, CapeConfig.defaults());
        assertEquals("https://cdn.jsdelivr.net/x.json", config.url());
        assertEquals(30, config.refreshMinutes());
        assertEquals(List.of("cdn.jsdelivr.net"), config.allowedHosts());
        assertFalse(config.overrideOfficialCape());
        assertEquals(3, config.connectTimeoutSeconds());
        assertEquals(7, config.readTimeoutSeconds());
        assertEquals(4096, config.maxManifestBytes());
        assertEquals(8192, config.maxCapeBytes());
    }

    @Test
    void clampsDangerousValues() {
        CapeConfig config = new CapeConfig(true, " ", 0, List.of(), true, 0, 0, 0, 0, 0, 0);
        assertEquals(CapeConfig.DEFAULT_URL, config.url());
        assertEquals(1, config.refreshMinutes());
        assertEquals(1, config.connectTimeoutSeconds());
        assertTrue(config.maxCapeBytes() >= 1024);
        assertTrue(config.maxCapeWidth() >= 64);
    }

    @Test
    void systemPropertyWins() {
        CapeConfig overridden = CapeConfig.defaults().withUrlOverride("https://raw.githubusercontent.com/me/list.json");
        assertEquals("https://raw.githubusercontent.com/me/list.json", overridden.url());
        assertEquals(CapeConfig.defaults(), CapeConfig.defaults().withUrlOverride("  "));
    }

    @Test
    void roundTripsThroughJson() {
        CapeConfig original = CapeConfig.defaults();
        CapeConfig parsed = CapeConfigCodec.fromJson(CapeConfigCodec.toJson(original), CapeConfig.defaults());
        assertEquals(original, parsed);
    }
}
