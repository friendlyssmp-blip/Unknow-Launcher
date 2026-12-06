package unknow.capes.core;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/**
 * Reads and writes the plain JSON config. A broken or partial file never
 * prevents the mod from starting: every missing key falls back to a default.
 */
public final class CapeConfigCodec {

    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

    private CapeConfigCodec() {
    }

    public static CapeConfig load(Path path) {
        CapeConfig defaults = CapeConfig.defaults();
        String override = System.getProperty(CapeConfig.URL_PROPERTY);
        try {
            if (path == null) return defaults.withUrlOverride(override);
            if (!Files.isRegularFile(path)) {
                save(path, defaults);
                return defaults.withUrlOverride(override);
            }
            String text = Files.readString(path, StandardCharsets.UTF_8);
            JsonElement parsed = JsonParser.parseString(text);
            if (!parsed.isJsonObject()) return defaults.withUrlOverride(override);
            return fromJson(parsed.getAsJsonObject(), defaults).withUrlOverride(override);
        } catch (IOException | RuntimeException e) {
            return defaults.withUrlOverride(override);
        }
    }

    public static CapeConfig fromJson(JsonObject json, CapeConfig defaults) {
        if (json == null) return defaults;

        List<String> hosts = defaults.allowedHosts();
        JsonElement hostsElement = json.get("allowedHosts");
        if (hostsElement != null && hostsElement.isJsonArray()) {
            List<String> parsed = new ArrayList<>();
            for (JsonElement element : hostsElement.getAsJsonArray()) {
                if (element != null && element.isJsonPrimitive()) parsed.add(element.getAsString());
            }
            if (!parsed.isEmpty()) hosts = parsed;
        }

        return new CapeConfig(
                bool(json, "enabled", defaults.enabled()),
                string(json, "url", defaults.url()),
                integer(json, "refreshMinutes", defaults.refreshMinutes()),
                hosts,
                bool(json, "overrideOfficialCape", defaults.overrideOfficialCape()),
                integer(json, "connectTimeoutSeconds", defaults.connectTimeoutSeconds()),
                integer(json, "readTimeoutSeconds", defaults.readTimeoutSeconds()),
                number(json, "maxManifestBytes", defaults.maxManifestBytes()),
                number(json, "maxCapeBytes", defaults.maxCapeBytes()),
                integer(json, "maxCapeWidth", defaults.maxCapeWidth()),
                integer(json, "maxCapeHeight", defaults.maxCapeHeight()));
    }

    public static JsonObject toJson(CapeConfig config) {
        JsonObject json = new JsonObject();
        json.addProperty("enabled", config.enabled());
        json.addProperty("url", config.url());
        json.addProperty("refreshMinutes", config.refreshMinutes());
        var hosts = new com.google.gson.JsonArray();
        config.allowedHosts().forEach(hosts::add);
        json.add("allowedHosts", hosts);
        json.addProperty("overrideOfficialCape", config.overrideOfficialCape());
        json.addProperty("connectTimeoutSeconds", config.connectTimeoutSeconds());
        json.addProperty("readTimeoutSeconds", config.readTimeoutSeconds());
        json.addProperty("maxManifestBytes", config.maxManifestBytes());
        json.addProperty("maxCapeBytes", config.maxCapeBytes());
        json.addProperty("maxCapeWidth", config.maxCapeWidth());
        json.addProperty("maxCapeHeight", config.maxCapeHeight());
        return json;
    }

    public static void save(Path path, CapeConfig config) {
        try {
            if (path == null) return;
            if (path.getParent() != null) Files.createDirectories(path.getParent());
            Files.writeString(path, GSON.toJson(toJson(config)), StandardCharsets.UTF_8);
        } catch (IOException | RuntimeException ignored) {
            // A config that cannot be written is not worth failing the game over.
        }
    }

    private static boolean bool(JsonObject json, String key, boolean fallback) {
        try {
            JsonElement element = json.get(key);
            return element != null && element.isJsonPrimitive() ? element.getAsBoolean() : fallback;
        } catch (RuntimeException e) {
            return fallback;
        }
    }

    private static String string(JsonObject json, String key, String fallback) {
        try {
            JsonElement element = json.get(key);
            return element != null && element.isJsonPrimitive() ? element.getAsString() : fallback;
        } catch (RuntimeException e) {
            return fallback;
        }
    }

    private static int integer(JsonObject json, String key, int fallback) {
        try {
            JsonElement element = json.get(key);
            return element != null && element.isJsonPrimitive() ? element.getAsInt() : fallback;
        } catch (RuntimeException e) {
            return fallback;
        }
    }

    private static long number(JsonObject json, String key, long fallback) {
        try {
            JsonElement element = json.get(key);
            return element != null && element.isJsonPrimitive() ? element.getAsLong() : fallback;
        } catch (RuntimeException e) {
            return fallback;
        }
    }
}
