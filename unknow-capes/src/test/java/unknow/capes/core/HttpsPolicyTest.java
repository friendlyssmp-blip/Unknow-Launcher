package unknow.capes.core;

import org.junit.jupiter.api.Test;

import java.net.URI;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class HttpsPolicyTest {

    private final HttpsPolicy policy = new HttpsPolicy(List.of("raw.githubusercontent.com", "cdn.jsdelivr.net"));

    @Test
    void allowsListedHost() {
        assertTrue(policy.isAllowed(URI.create("https://raw.githubusercontent.com/user/repo/main/capes.json")));
        assertTrue(policy.isAllowed(URI.create("https://cdn.jsdelivr.net/gh/user/repo@main/cape.png")));
    }

    @Test
    void allowsSubdomainsOfListedHosts() {
        assertTrue(policy.isAllowed(URI.create("https://objects.raw.githubusercontent.com/x.png")));
    }

    @Test
    void rejectsPlainHttp() {
        assertFalse(policy.isAllowed(URI.create("http://raw.githubusercontent.com/capes.json")));
    }

    @Test
    void rejectsUnlistedHosts() {
        assertFalse(policy.isAllowed(URI.create("https://evil.example.com/capes.json")));
        assertFalse(policy.isAllowed(URI.create("https://raw.githubusercontent.com.evil.example/capes.json")));
        assertFalse(policy.isAllowed(URI.create("https://notraw.githubusercontent.com/capes.json")));
    }

    @Test
    void rejectsUserInfoAndOddPorts() {
        assertFalse(policy.isAllowed(URI.create("https://user:pass@raw.githubusercontent.com/capes.json")));
        assertFalse(policy.isAllowed(URI.create("https://raw.githubusercontent.com:8443/capes.json")));
        assertTrue(policy.isAllowed(URI.create("https://raw.githubusercontent.com:443/capes.json")));
    }

    @Test
    void rejectsOtherSchemesAndNulls() {
        assertFalse(policy.isAllowed(URI.create("file:///C:/cape.png")));
        assertFalse(policy.isAllowed(URI.create("ftp://raw.githubusercontent.com/cape.png")));
        assertFalse(policy.isAllowed(null));
    }
}
