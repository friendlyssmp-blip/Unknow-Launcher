package unknow.capes.core;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * The parsed shared list: cape ids to PNG URLs, and player keys (UUID without
 * dashes or lower case name) to cape ids. Immutable and safe to hand to the
 * render thread as a whole snapshot.
 */
public final class CapeManifest {

    public static final int VERSION = 1;

    private static final CapeManifest EMPTY =
            new CapeManifest(Collections.emptyMap(), Collections.emptyMap());

    private final Map<String, String> capes;
    private final Map<String, String> players;
    private final Map<UUID, String> byUuid;

    public CapeManifest(Map<String, String> capes, Map<String, String> players) {
        this.capes = Collections.unmodifiableMap(new LinkedHashMap<>(capes));
        this.players = Collections.unmodifiableMap(new LinkedHashMap<>(players));
        this.byUuid = indexUuids(this.players);
    }

    private static Map<UUID, String> indexUuids(Map<String, String> players) {
        if (players.isEmpty()) return Collections.emptyMap();
        Map<UUID, String> index = new LinkedHashMap<>();
        for (Map.Entry<String, String> entry : players.entrySet()) {
            UUID uuid = parseUuid(entry.getKey());
            if (uuid != null) index.putIfAbsent(uuid, entry.getValue());
        }
        return Collections.unmodifiableMap(index);
    }

    /** Accepts the dash-less form used by the list. */
    public static UUID parseUuid(String key) {
        if (key == null || key.length() != 32) return null;
        try {
            String dashed = key.substring(0, 8) + '-' + key.substring(8, 12) + '-' + key.substring(12, 16)
                    + '-' + key.substring(16, 20) + '-' + key.substring(20, 32);
            return UUID.fromString(dashed);
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** Allocation-free lookup used by the render path. */
    public String capeIdByUuid(UUID uuid) {
        return uuid == null || byUuid.isEmpty() ? null : byUuid.get(uuid);
    }

    public String capeIdByName(String name) {
        if (name == null || players.isEmpty()) return null;
        return players.get(name.toLowerCase(Locale.ROOT));
    }

    public static CapeManifest empty() {
        return EMPTY;
    }

    public Map<String, String> capes() {
        return capes;
    }

    public Map<String, String> players() {
        return players;
    }

    public boolean isEmpty() {
        return players.isEmpty();
    }

    /** O(1) lookup: UUID without dashes first, then the lower case name. */
    public String capeIdFor(String uuidWithoutDashes, String playerName) {
        if (!players.isEmpty()) {
            if (uuidWithoutDashes != null) {
                String byId = players.get(uuidWithoutDashes.toLowerCase(Locale.ROOT));
                if (byId != null) return byId;
            }
            if (playerName != null) {
                String byName = players.get(playerName.toLowerCase(Locale.ROOT));
                if (byName != null) return byName;
            }
        }
        return null;
    }

    public String urlFor(String capeId) {
        return capeId == null ? null : capes.get(capeId);
    }

    /** Normalises a list key: lower case, trimmed, dashes removed from UUIDs. */
    public static String normalizeKey(String raw) {
        if (raw == null) return null;
        String key = raw.trim().toLowerCase(Locale.ROOT);
        if (key.isEmpty()) return null;
        return key.replace("-", "");
    }

    public static String uuidKey(UUID uuid) {
        return uuid == null ? null : uuid.toString().replace("-", "");
    }
}
