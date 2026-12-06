package unknow.capes.core;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ManifestParserTest {

    private static byte[] bytes(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }

    private static final String VALID = """
            {
              "version": 1,
              "capes": {
                "unknow": "https://raw.githubusercontent.com/user/data/main/unknow.png",
                "hd": "https://cdn.jsdelivr.net/gh/user/data/hd.png"
              },
              "players": {
                "5f1c3e0f0d8e4b8f9c1e2d3a4b5c6d7e": "unknow",
                "SomePlayer": "hd",
                "invalid-url-cape": "missing"
              }
            }
            """;

    @Test
    void parsesCapesAndPlayers() throws Exception {
        CapeManifest manifest = ManifestParser.parse(bytes(VALID), 256 * 1024);

        assertEquals(2, manifest.capes().size());
        assertEquals("unknow", manifest.capeIdFor("5f1c3e0f0d8e4b8f9c1e2d3a4b5c6d7e", null));
        assertEquals("hd", manifest.capeIdFor(null, "someplayer"));
        assertEquals("unknow", manifest.capeIdByUuid(UUID.fromString("5f1c3e0f-0d8e-4b8f-9c1e-2d3a4b5c6d7e")));
    }

    @Test
    void dropsReferencesToUnknownCapes() throws Exception {
        CapeManifest manifest = ManifestParser.parse(bytes(VALID), 256 * 1024);
        assertNull(manifest.capeIdFor("invalidurlcape", null));
        assertNull(manifest.urlFor("missing"));
    }

    @Test
    void rejectsWrongVersion() {
        String document = "{\"version\": 2, \"capes\": {}, \"players\": {}}";
        CapeFormatException error = assertThrows(CapeFormatException.class,
                () -> ManifestParser.parse(bytes(document), 4096));
        assertTrue(error.getMessage().contains("version"));
    }

    @Test
    void rejectsBrokenJson() {
        assertThrows(CapeFormatException.class,
                () -> ManifestParser.parse(bytes("{\"version\": 1, "), 4096));
    }

    @Test
    void rejectsNonObjectRoot() {
        assertThrows(CapeFormatException.class,
                () -> ManifestParser.parse(bytes("[]"), 4096));
    }

    @Test
    void rejectsDocumentsOverTheSizeLimit() {
        assertThrows(CapeFormatException.class,
                () -> ManifestParser.parse(bytes(VALID), 10));
    }

    @Test
    void ignoresNonHttpsCapeUrls() throws Exception {
        String document = """
                {"version":1,
                 "capes":{"http":"http://raw.githubusercontent.com/a.png",
                          "file":"file:///C:/cape.png",
                          "js":"javascript:alert(1)",
                          "good":"https://raw.githubusercontent.com/a.png"},
                 "players":{"name":"http","name2":"file","name3":"js","name4":"good"}}
                """;
        CapeManifest manifest = ManifestParser.parse(bytes(document), 4096);
        assertEquals(1, manifest.capes().size());
        assertTrue(manifest.capes().containsKey("good"));
        assertEquals("good", manifest.capeIdFor(null, "name4"));
    }

    @Test
    void normalisesKeys() {
        assertEquals("abc123", CapeManifest.normalizeKey("  AB-C1-23 "));
        assertEquals("player", CapeManifest.normalizeKey("Player"));
        assertNull(CapeManifest.normalizeKey("   "));
        assertNull(CapeManifest.parseUuid("not-a-uuid"));
    }
}
