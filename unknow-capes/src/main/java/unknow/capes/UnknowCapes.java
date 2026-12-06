package unknow.capes;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import unknow.capes.client.CapeTextures;
import unknow.capes.core.CapeConfig;
import unknow.capes.core.CapeConfigCodec;
import unknow.capes.core.CapeListener;
import unknow.capes.core.CapeManifest;
import unknow.capes.core.CapeService;

import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Fabric entry point. Nothing here touches rendering: the fetch thread fills a
 * snapshot and the mixin reads it.
 */
public final class UnknowCapes implements ClientModInitializer {

    public static final String MOD_ID = "unknow-capes";
    private static final Logger LOG = LoggerFactory.getLogger(MOD_ID);
    private static final AtomicBoolean WARNED = new AtomicBoolean();

    private static volatile CapeConfig config = CapeConfig.defaults();
    private static volatile CapeService service;

    @Override
    public void onInitializeClient() {
        try {
            Path configDirectory = FabricLoader.getInstance().getConfigDir();
            CapeConfig loaded = CapeConfigCodec.load(configDirectory.resolve("unknow-capes.json"));
            config = loaded;
            if (!loaded.enabled()) {
                LOG.info("Unknow Capes is disabled in unknow-capes.json");
                return;
            }

            CapeService created = new CapeService(loaded, new Bridge());
            service = created;
            created.start(configDirectory.resolve("unknow-capes-cache"));
            LOG.info("Unknow Capes started ({} capes configured)", loaded.url());
        } catch (Throwable t) {
            warn("Unknow Capes could not start; capes stay vanilla", t);
        }
    }

    public static CapeConfig config() {
        return config;
    }

    public static void stop() {
        CapeService current = service;
        if (current != null) current.close();
    }

    static void warn(String message, Throwable cause) {
        if (WARNED.compareAndSet(false, true)) {
            LOG.warn(message, cause);
        }
    }

    private static final class Bridge implements CapeListener {

        @Override
        public void onManifest(CapeManifest manifest) {
            CapeTextures.setManifest(manifest);
        }

        @Override
        public void onCape(String capeId, byte[] png) {
            CapeTextures.offer(capeId, png);
        }

        @Override
        public void onWarning(String message, Throwable cause) {
            warn(message, cause);
        }
    }
}
