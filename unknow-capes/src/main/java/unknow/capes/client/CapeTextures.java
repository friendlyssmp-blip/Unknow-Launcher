package unknow.capes.client;

import com.mojang.authlib.GameProfile;
import com.mojang.blaze3d.platform.NativeImage;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.client.renderer.texture.TextureManager;
import net.minecraft.resources.Identifier;
import net.minecraft.world.entity.player.Player;
import net.minecraft.client.player.AbstractClientPlayer;
import unknow.capes.core.CapeManifest;

import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Holds the current snapshot plus the textures that are already registered.
 *
 * Decoding happens on the fetch thread; the GPU texture is created on the game
 * thread through {@link Minecraft#execute}. The render path only does the map
 * lookups below: no I/O, no decoding, no allocation per frame.
 */
public final class CapeTextures {

    public static final String NAMESPACE = "unknow-capes";

    private static final String NO_CAPE = "";
    private static final int MAX_CAPE_ID_LENGTH = 64;

    private static final Map<String, Identifier> REGISTERED = new ConcurrentHashMap<>();
    private static final Map<UUID, String> BY_NAME_MEMO = new ConcurrentHashMap<>();

    private static volatile CapeManifest manifest = CapeManifest.empty();

    private CapeTextures() {
    }

    public static void setManifest(CapeManifest snapshot) {
        manifest = snapshot == null ? CapeManifest.empty() : snapshot;
        BY_NAME_MEMO.clear();
    }

    /** Off the game thread: decodes, then hands the image to the game thread. */
    public static void offer(String capeId, byte[] png) {
        if (capeId == null || capeId.isBlank() || png == null || png.length == 0) return;
        if (REGISTERED.containsKey(capeId)) return;

        NativeImage image;
        try {
            image = NativeImage.read(png);
        } catch (IOException | RuntimeException e) {
            return;
        }

        Minecraft minecraft = Minecraft.getInstance();
        if (minecraft == null) {
            image.close();
            return;
        }
        minecraft.execute(() -> register(capeId, image));
    }

    private static void register(String capeId, NativeImage image) {
        Identifier id = null;
        try {
            String safe = capeId.length() > MAX_CAPE_ID_LENGTH
                    ? capeId.substring(0, MAX_CAPE_ID_LENGTH)
                    : capeId;
            safe = safe.replaceAll("[^a-z0-9_.-]", "_");
            id = Identifier.fromNamespaceAndPath(NAMESPACE, "capes/" + safe);

            Minecraft minecraft = Minecraft.getInstance();
            if (minecraft == null) {
                image.close();
                return;
            }
            TextureManager textures = minecraft.getTextureManager();
            if (textures.getTexture(id) == null) {
                textures.register(id, new DynamicTexture(() -> "unknow-capes/" + capeId, image));
            } else {
                image.close();
            }
            REGISTERED.put(capeId, id);
        } catch (Throwable t) {
            try {
                image.close();
            } catch (Throwable ignored) {
                // nothing else to do
            }
            if (id != null) REGISTERED.remove(capeId);
        }
    }

    /**
     * O(1) hot path: UUID first, then the name (memoised per UUID), then the
     * registered texture.
     */
    public static Identifier capeFor(Player player) {
        try {
            CapeManifest snapshot = manifest;
            if (snapshot.isEmpty() || player == null) return null;

            UUID uuid = player.getUUID();
            String capeId = snapshot.capeIdByUuid(uuid);

            if (capeId == null) {
                String memo = BY_NAME_MEMO.get(uuid);
                if (memo == null) {
                    GameProfile profile = player.getGameProfile();
                    String resolved = profile == null ? null : snapshot.capeIdByName(profile.name());
                    memo = resolved == null ? NO_CAPE : resolved;
                    BY_NAME_MEMO.put(uuid, memo);
                }
                capeId = memo.isEmpty() ? null : memo;
            }

            if (capeId == null) return null;
            return REGISTERED.get(capeId);
        } catch (Throwable t) {
            return null;
        }
    }

    public static boolean isOurTexture(Identifier id) {
        return id != null && NAMESPACE.equals(id.getNamespace());
    }

    /** Convenience for the mixin: keeps the player lookup and the texture in one place. */
    public static Identifier capeForAvatar(net.minecraft.world.entity.Avatar avatar) {
        return avatar instanceof AbstractClientPlayer player ? capeFor(player) : null;
    }
}
