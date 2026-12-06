package unknow.capes.core;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonSyntaxException;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Parses the versioned shared list. Anything unexpected is rejected or dropped
 * silently; nothing in a document may make the mod throw at render time.
 */
public final class ManifestParser {

    private static final Pattern CAPE_ID = Pattern.compile("[a-z0-9_.-]{1,64}");

    private ManifestParser() {
    }

    public static CapeManifest parse(byte[] document, long maxBytes) throws CapeFormatException {
        if (document == null) throw new CapeFormatException("empty document");
        if (maxBytes > 0 && document.length > maxBytes) {
            throw new CapeFormatException("document is " + document.length + " bytes, limit is " + maxBytes);
        }

        String text = new String(document, StandardCharsets.UTF_8);
        JsonObject root;
        try {
            JsonElement parsed = JsonParser.parseString(text);
            if (!parsed.isJsonObject()) throw new CapeFormatException("root is not an object");
            root = parsed.getAsJsonObject();
        } catch (JsonSyntaxException | IllegalStateException e) {
            throw new CapeFormatException("malformed JSON", e);
        }

        JsonElement versionElement = root.get("version");
        if (versionElement == null || !versionElement.isJsonPrimitive()
                || !versionElement.getAsJsonPrimitive().isNumber()) {
            throw new CapeFormatException("missing version");
        }
        int version = versionElement.getAsInt();
        if (version != CapeManifest.VERSION) {
            throw new CapeFormatException("unsupported version " + version);
        }

        Map<String, String> capes = new LinkedHashMap<>();
        JsonElement capesElement = root.get("capes");
        if (capesElement != null && capesElement.isJsonObject()) {
            for (Map.Entry<String, JsonElement> entry : capesElement.getAsJsonObject().entrySet()) {
                String id = entry.getKey() == null ? null : entry.getKey().trim().toLowerCase(Locale.ROOT);
                if (id == null || !CAPE_ID.matcher(id).matches()) continue;
                if (!entry.getValue().isJsonPrimitive()) continue;
                String url = entry.getValue().getAsString();
                if (isHttpsUrl(url)) capes.put(id, url.trim());
            }
        }

        Map<String, String> players = new LinkedHashMap<>();
        JsonElement playersElement = root.get("players");
        if (playersElement != null && playersElement.isJsonObject()) {
            for (Map.Entry<String, JsonElement> entry : playersElement.getAsJsonObject().entrySet()) {
                String key = CapeManifest.normalizeKey(entry.getKey());
                if (key == null) continue;
                if (!entry.getValue().isJsonPrimitive()) continue;
                String capeId = entry.getValue().getAsString().trim().toLowerCase(Locale.ROOT);
                // Dangling references are dropped, never resolved lazily.
                if (capes.containsKey(capeId)) players.put(key, capeId);
            }
        }

        return new CapeManifest(capes, players);
    }

    private static boolean isHttpsUrl(String value) {
        if (value == null) return false;
        String trimmed = value.trim();
        if (!trimmed.regionMatches(true, 0, "https://", 0, 8)) return false;
        try {
            URI uri = URI.create(trimmed);
            return "https".equalsIgnoreCase(uri.getScheme())
                    && uri.getHost() != null
                    && !uri.getHost().isBlank()
                    && uri.getUserInfo() == null;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}
