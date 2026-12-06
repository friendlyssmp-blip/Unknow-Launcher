package unknow.capes.core;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Optional;

/**
 * Minimal HTTPS GET with a hard size cap, manual redirect handling (every hop
 * re-checked against the allow-list) and no cookies, no auth, no caches.
 */
public final class CapeFetcher {

    private static final int MAX_REDIRECTS = 3;

    private final HttpClient client;
    private final HttpsPolicy policy;
    private final Duration connectTimeout;
    private final Duration readTimeout;

    public CapeFetcher(HttpsPolicy policy, int connectTimeoutSeconds, int readTimeoutSeconds) {
        this.policy = policy;
        this.connectTimeout = Duration.ofSeconds(connectTimeoutSeconds);
        this.readTimeout = Duration.ofSeconds(readTimeoutSeconds);
        this.client = HttpClient.newBuilder()
                .connectTimeout(connectTimeout)
                .followRedirects(HttpClient.Redirect.NEVER)
                .version(HttpClient.Version.HTTP_1_1)
                .build();
    }

    public record Result(int status, byte[] body, String etag, URI finalUri) {
        public boolean notModified() {
            return status == 304;
        }

        public boolean ok() {
            return status >= 200 && status < 300;
        }
    }

    public Optional<Result> get(URI uri, String etag, long maxBytes) throws IOException, InterruptedException {
        URI current = uri;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            if (!policy.isAllowed(current)) return Optional.empty();

            HttpRequest.Builder builder = HttpRequest.newBuilder(current)
                    .timeout(readTimeout)
                    .header("User-Agent", "UnknowCapes/1.0 (+https://github.com/)")
                    .header("Accept", "application/json, image/png")
                    .GET();
            if (hop == 0 && etag != null && !etag.isBlank()) {
                builder.header("If-None-Match", etag);
            }

            HttpResponse<InputStream> response =
                    client.send(builder.build(), HttpResponse.BodyHandlers.ofInputStream());
            int status = response.statusCode();

            if (status == 304) {
                closeQuietly(response.body());
                return Optional.of(new Result(304, new byte[0], etag, current));
            }

            if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                closeQuietly(response.body());
                String location = response.headers().firstValue("Location").orElse(null);
                if (location == null || location.isBlank()) return Optional.empty();
                URI next;
                try {
                    next = current.resolve(location.trim());
                } catch (IllegalArgumentException e) {
                    return Optional.empty();
                }
                if (!policy.isAllowed(next)) return Optional.empty();
                current = next;
                continue;
            }

            byte[] body = readLimited(response.body(), maxBytes);
            if (body == null) return Optional.empty();
            String newEtag = response.headers().firstValue("ETag").orElse(null);
            return Optional.of(new Result(status, body, newEtag, current));
        }
        return Optional.empty();
    }

    /** Returns null when the body is bigger than allowed; never buffers more than the cap. */
    private static byte[] readLimited(InputStream stream, long maxBytes) throws IOException {
        if (stream == null) return new byte[0];
        try (InputStream in = stream) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            long total = 0;
            int read;
            while ((read = in.read(chunk)) != -1) {
                total += read;
                if (maxBytes > 0 && total > maxBytes) return null;
                buffer.write(chunk, 0, read);
            }
            return buffer.toByteArray();
        }
    }

    private static void closeQuietly(InputStream stream) {
        if (stream == null) return;
        try {
            stream.close();
        } catch (IOException ignored) {
            // nothing to do
        }
    }

    public Duration connectTimeout() {
        return connectTimeout;
    }
}
