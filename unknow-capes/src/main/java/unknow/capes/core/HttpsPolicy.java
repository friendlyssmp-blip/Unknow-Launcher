package unknow.capes.core;

import java.net.URI;
import java.util.List;
import java.util.Locale;

/**
 * Only HTTPS, only allow-listed hosts. Redirects are checked with the same
 * rules, so a redirect cannot walk the client off the list.
 */
public final class HttpsPolicy {

    private final List<String> allowedHosts;

    public HttpsPolicy(List<String> allowedHosts) {
        this.allowedHosts = allowedHosts == null ? List.of() : List.copyOf(allowedHosts);
    }

    public boolean isAllowed(URI uri) {
        if (uri == null) return false;
        if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
        if (uri.getUserInfo() != null) return false;
        String host = uri.getHost();
        if (host == null || host.isBlank()) return false;
        if (uri.getPort() != -1 && uri.getPort() != 443) return false;

        String normalized = host.toLowerCase(Locale.ROOT);
        for (String allowed : allowedHosts) {
            if (allowed == null || allowed.isBlank()) continue;
            String candidate = allowed.trim().toLowerCase(Locale.ROOT);
            if (normalized.equals(candidate) || normalized.endsWith("." + candidate)) return true;
        }
        return false;
    }
}
