package unknow.capes.core;

import java.net.URI;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Downloads the shared list once at start-up and refreshes it on a daemon
 * thread. There is no per-player request and no work on the game thread.
 */
public final class CapeService implements AutoCloseable {

    private final CapeConfig config;
    private final CapeListener listener;
    private final Set<String> delivered = ConcurrentHashMap.newKeySet();
    private final AtomicBoolean offlineWarned = new AtomicBoolean();
    private final AtomicBoolean initWarned = new AtomicBoolean();

    private volatile CapeManifest manifest = CapeManifest.empty();
    private volatile boolean running = true;

    private CapeDiskCache cache;
    private CapeFetcher fetcher;
    private Thread thread;

    public CapeService(CapeConfig config, CapeListener listener) {
        this.config = config;
        this.listener = listener;
    }

    public CapeManifest manifest() {
        return manifest;
    }

    public void start(java.nio.file.Path cacheDirectory) {
        thread = new Thread(() -> run(cacheDirectory), "unknow-capes-fetch");
        thread.setDaemon(true);
        thread.setPriority(Thread.MIN_PRIORITY);
        thread.start();
    }

    private void run(java.nio.file.Path cacheDirectory) {
        try {
            cache = new CapeDiskCache(cacheDirectory);
        } catch (Exception e) {
            cache = null;
            warnInit("could not create the cape cache", e);
        }
        fetcher = new CapeFetcher(new HttpsPolicy(config.allowedHosts()),
                config.connectTimeoutSeconds(), config.readTimeoutSeconds());

        loadFromDisk();

        int failures = 0;
        while (running) {
            boolean ok = refreshOnce();
            failures = ok ? 0 : Math.min(failures + 1, 6);

            long sleep = ok
                    ? config.refreshMillis()
                    : Math.min(config.refreshMillis(), 30_000L * (1L << Math.max(0, failures - 1)));

            try {
                Thread.sleep(Math.max(5_000L, sleep));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    /** Uses the cached document first so a cold start with no internet still shows capes. */
    private void loadFromDisk() {
        if (cache == null) return;
        try {
            Optional<byte[]> cached = cache.readManifest();
            if (cached.isEmpty()) return;
            CapeManifest parsed;
            try {
                parsed = ManifestParser.parse(cached.get(), config.maxManifestBytes());
            } catch (CapeFormatException e) {
                return;
            }
            manifest = parsed;
            listener.onManifest(parsed);
            deliverCached(parsed);
        } catch (RuntimeException e) {
            warnInit("could not read the cached cape list", e);
        }
    }

    private boolean refreshOnce() {
        URI uri;
        try {
            uri = URI.create(config.url());
        } catch (IllegalArgumentException e) {
            warnOffline("cape URL is not valid: " + config.url(), e);
            return false;
        }
        if (!new HttpsPolicy(config.allowedHosts()).isAllowed(uri)) {
            warnOffline("cape URL host is not in allowedHosts", null);
            return false;
        }

        try {
            String etag = cache == null ? null : cache.readEtag().orElse(null);
            Optional<CapeFetcher.Result> response = fetcher.get(uri, etag, config.maxManifestBytes());
            if (response.isEmpty()) {
                warnOffline("cape list request was blocked or too large", null);
                return false;
            }

            CapeFetcher.Result result = response.get();
            if (result.notModified()) {
                deliverMissingCapes();
                return true;
            }
            if (!result.ok()) {
                warnOffline("cape list answered HTTP " + result.status(), null);
                return false;
            }

            CapeManifest parsed;
            try {
                parsed = ManifestParser.parse(result.body(), config.maxManifestBytes());
            } catch (CapeFormatException e) {
                warnOffline("cape list is invalid", e);
                return false;
            }

            manifest = parsed;
            if (cache != null) {
                cache.writeManifest(result.body());
                cache.writeEtag(result.etag());
            }
            listener.onManifest(parsed);
            deliverMissingCapes();
            return true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        } catch (Exception e) {
            warnOffline("cape list request failed", e);
            return false;
        }
    }

    private void deliverCached(CapeManifest snapshot) {
        if (cache == null) return;
        for (Map.Entry<String, String> entry : snapshot.capes().entrySet()) {
            String capeId = entry.getKey();
            if (delivered.contains(capeId)) continue;
            Optional<byte[]> png = cache.readCape(capeId);
            png.ifPresent(bytes -> accept(capeId, bytes, false));
        }
    }

    private void deliverMissingCapes() {
        CapeManifest snapshot = manifest;
        for (Map.Entry<String, String> entry : snapshot.capes().entrySet()) {
            if (!running) return;
            String capeId = entry.getKey();
            if (delivered.contains(capeId)) continue;

            Optional<byte[]> cached = cache == null ? Optional.empty() : cache.readCape(capeId);
            if (cached.isPresent()) {
                accept(capeId, cached.get(), false);
                continue;
            }
            downloadCape(capeId, entry.getValue());
        }
    }

    private void downloadCape(String capeId, String url) {
        URI uri;
        try {
            uri = URI.create(url);
        } catch (IllegalArgumentException e) {
            return;
        }
        try {
            Optional<CapeFetcher.Result> response = fetcher.get(uri, null, config.maxCapeBytes());
            if (response.isEmpty()) return;
            CapeFetcher.Result result = response.get();
            if (!result.ok()) return;
            accept(capeId, result.body(), true);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception ignored) {
            // One bad cape is not worth a log line; the manifest may fix it later.
        }
    }

    private void accept(String capeId, byte[] png, boolean persist) {
        if (capeId == null || capeId.isBlank()) return;
        Optional<PngInfo> info = PngValidator.validate(png, config.maxCapeBytes(),
                config.maxCapeWidth(), config.maxCapeHeight());
        if (info.isEmpty()) return;
        if (!delivered.add(capeId)) return;
        if (persist && cache != null) cache.writeCape(capeId, png);
        listener.onCape(capeId, png);
    }

    private void warnOffline(String message, Throwable cause) {
        if (offlineWarned.compareAndSet(false, true)) {
            listener.onWarning(message, cause);
        }
    }

    private void warnInit(String message, Throwable cause) {
        if (initWarned.compareAndSet(false, true)) {
            listener.onWarning(message, cause);
        }
    }

    @Override
    public void close() {
        running = false;
        Thread current = thread;
        if (current != null) current.interrupt();
    }

}
