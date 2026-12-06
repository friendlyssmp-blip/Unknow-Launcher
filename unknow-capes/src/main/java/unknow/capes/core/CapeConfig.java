package unknow.capes.core;

import java.util.List;

/**
 * Everything the mod can be configured with. Immutable and free of Minecraft
 * imports so it can be unit tested without a game.
 */
public record CapeConfig(
        boolean enabled,
        String url,
        int refreshMinutes,
        List<String> allowedHosts,
        boolean overrideOfficialCape,
        int connectTimeoutSeconds,
        int readTimeoutSeconds,
        long maxManifestBytes,
        long maxCapeBytes,
        int maxCapeWidth,
        int maxCapeHeight) {

    /** The shared list; also overridable with -Dunknow.capes.url=... */
    public static final String DEFAULT_URL =
            "https://raw.githubusercontent.com/friendlyssmp-blip/Unknow-Launcher-cosmetics/main/mod/capes.json";

    public static final String URL_PROPERTY = "unknow.capes.url";

    public CapeConfig {
        url = url == null || url.isBlank() ? DEFAULT_URL : url.trim();
        refreshMinutes = clamp(refreshMinutes, 1, 24 * 60);
        allowedHosts = allowedHosts == null ? List.of() : List.copyOf(allowedHosts);
        connectTimeoutSeconds = clamp(connectTimeoutSeconds, 1, 60);
        readTimeoutSeconds = clamp(readTimeoutSeconds, 1, 120);
        maxManifestBytes = clamp(maxManifestBytes, 1_024L, 16L * 1024 * 1024);
        maxCapeBytes = clamp(maxCapeBytes, 1_024L, 64L * 1024 * 1024);
        maxCapeWidth = clamp(maxCapeWidth, 64, 8192);
        maxCapeHeight = clamp(maxCapeHeight, 32, 4096);
    }

    public static CapeConfig defaults() {
        return new CapeConfig(
                true,
                DEFAULT_URL,
                10,
                List.of("raw.githubusercontent.com", "cdn.jsdelivr.net"),
                true,
                5,
                10,
                256L * 1024,
                2L * 1024 * 1024,
                4096,
                2048);
    }

    /** Applies {@code -Dunknow.capes.url=...} on top of a config file. */
    public CapeConfig withUrlOverride(String override) {
        if (override == null || override.isBlank()) return this;
        return new CapeConfig(enabled, override, refreshMinutes, allowedHosts, overrideOfficialCape,
                connectTimeoutSeconds, readTimeoutSeconds, maxManifestBytes, maxCapeBytes,
                maxCapeWidth, maxCapeHeight);
    }

    public long refreshMillis() {
        return refreshMinutes * 60_000L;
    }

    private static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }

    private static long clamp(long value, long min, long max) {
        return Math.max(min, Math.min(max, value));
    }
}
