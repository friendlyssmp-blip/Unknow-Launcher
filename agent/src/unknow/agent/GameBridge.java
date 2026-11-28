package unknow.agent;

import java.io.File;
import java.lang.instrument.Instrumentation;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Translates launcher commands into game calls. Everything here is reflective so
 * the agent builds once and runs on any Minecraft/loader combination. Every
 * command answers with a state the launcher can show honestly:
 *
 *   live    - the change is active in this process right now
 *   partial - part of the change is active, the rest needs a restart
 *   restart - nothing was applied; the next start is required
 */
public final class GameBridge {

    private static final String STATE_LIVE = "live";
    private static final String STATE_PARTIAL = "partial";
    private static final String STATE_RESTART = "restart";

    private final Instrumentation instrumentation;
    private volatile String cachedLoader;
    private volatile boolean probed;

    GameBridge(Instrumentation instrumentation) {
        this.instrumentation = instrumentation;
    }

    public Map<String, Object> handle(String cmd, Map<String, Object> args) throws Exception {
        if (cmd == null) throw new IllegalArgumentException("Missing command");
        if ("ping".equals(cmd)) return status();
        if ("status".equals(cmd)) return status();
        if ("load_mod".equals(cmd)) return loadMod(Json.string(args.get("path")), Json.string(args.get("modId")));
        if ("unload_mod".equals(cmd)) return unloadMod(Json.string(args.get("modId")));
        if ("reload_resources".equals(cmd)) return reloadResources();
        throw new IllegalArgumentException("Unknown command: " + cmd);
    }

    /* --------------------------------- status --------------------------------- */

    public Map<String, Object> status() {
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        String loader = loader();
        result.put("loader", loader);
        result.put("mcVersion", mcVersion());
        result.put("gameReady", Boolean.valueOf(client() != null));
        result.put("state", "running");

        List<Object> capabilities = new ArrayList<Object>();
        if (resourceReloadMethod() != null) capabilities.add("reload_resources");
        if (!"vanilla".equals(loader) && nativeAddMod() != null) capabilities.add("load_mod");
        result.put("capabilities", capabilities);
        result.put("javaVersion", System.getProperty("java.version"));
        if (instrumentation != null) {
            try {
                result.put("instrumentation", Boolean.valueOf(instrumentation.isRetransformClassesSupported()));
            } catch (Throwable ignored) {
                // some JVMs reject the query
            }
        }
        return result;
    }

    /* ------------------------------- mod loading ------------------------------- */

    private Map<String, Object> loadMod(String jarPath, String modId) {
        if (jarPath == null || jarPath.isEmpty()) return answer(STATE_RESTART, "No mod file was provided.", modId);
        if (!new File(jarPath).isFile()) return answer(STATE_RESTART, "The mod file is no longer on disk.", modId);

        String loader = loader();
        if ("vanilla".equals(loader)) {
            return answer(STATE_RESTART, "Vanilla Minecraft has no mod loader to attach to.", modId);
        }
        if ("forge".equals(loader) || "neoforge".equals(loader)) {
            return answer(STATE_RESTART,
                    "Forge and NeoForge build their mod table and registry events at startup.", modId);
        }

        // Fabric and Quilt: only claim success if the loader itself accepted the
        // jar. Loader internals differ between versions, so the hook is probed
        // instead of assumed; a missing hook is reported, never faked.
        Method hook = nativeAddMod();
        if (hook == null) {
            return answer(STATE_RESTART,
                    "This " + loader + " version cannot add mods to a running game.", modId);
        }
        try {
            Object loaderInstance = hook.getDeclaringClass().getMethod("getInstance").invoke(null);
            Class<?> parameter = hook.getParameterTypes()[0];
            Object argument;
            if (parameter == String.class) argument = jarPath;
            else if (parameter == File.class) argument = new File(jarPath);
            else argument = Path.class.cast(new File(jarPath).toPath());
            hook.invoke(loaderInstance, argument);
            return answer(STATE_PARTIAL,
                    "The loader accepted the jar, but its entrypoints run on the next start.", modId);
        } catch (Throwable error) {
            return answer(STATE_RESTART,
                    "The loader refused the live mod: " + shortMessage(error), modId);
        }
    }

    private Map<String, Object> unloadMod(String modId) {
        // Fabric/Quilt have no supported way to unload classes or revert mixins.
        return answer(STATE_RESTART, "Mods can only be removed by restarting the game.", modId);
    }

    /** The loader's own add-mod hook, when this version has one. */
    private Method nativeAddMod() {
        if (!probed) {
            cachedAddMod = findNativeAddMod();
            probed = true;
        }
        return cachedAddMod;
    }

    private Method cachedAddMod;

    private Method findNativeAddMod() {
        String[] owners = {
                "net.fabricmc.loader.impl.FabricLoaderImpl",
                "net.fabricmc.loader.impl.FabricLoaderImpl$DynamicMods",
                "org.quiltmc.loader.impl.QuiltLoaderImpl"
        };
        String[] names = {"addMod", "loadMod", "registerMod", "addDynamicMod"};
        for (String owner : owners) {
            Class<?> type = findClass(owner);
            if (type == null) continue;
            for (Method method : type.getMethods()) {
                if (method.getParameterTypes().length != 1) continue;
                Class<?> parameter = method.getParameterTypes()[0];
                boolean takesFile = parameter == String.class || parameter == File.class
                        || parameter == Path.class || parameter.getName().equals("java.nio.file.Path");
                if (!takesFile) continue;
                for (String name : names) {
                    if (method.getName().equals(name)) {
                        try {
                            method.setAccessible(true);
                        } catch (Throwable ignored) {
                            // public method on a public class
                        }
                        return method;
                    }
                }
            }
        }
        return null;
    }

    /* ----------------------------- resource reload ----------------------------- */

    private Map<String, Object> reloadResources() {
        Object client = client();
        if (client == null) return answer(STATE_RESTART, "Minecraft has not finished starting yet.", null);
        Method reload = resourceReloadMethod();
        if (reload == null) return answer(STATE_RESTART, "This game version has no resource reload entry point.", null);

        Map<String, Object> result = answer(STATE_LIVE, "Reloading resource packs in place.", null);
        Runnable task = new ReloadTask(client, reload);
        Method dispatch = clientThreadDispatch(client);
        try {
            if (dispatch != null) {
                // Queue onto the render thread; block there and the game freezes.
                dispatch.invoke(client, task);
                result.put("state", STATE_LIVE);
            } else {
                return answer(STATE_RESTART, "The launcher could not reach the render thread.", null);
            }
        } catch (Throwable error) {
            return answer(STATE_RESTART, "Resource reload failed: " + shortMessage(error), null);
        }
        return result;
    }

    private Method resourceReloadMethod() {
        Class<?> client = clientClass();
        if (client == null) return null;
        for (Method method : client.getMethods()) {
            if (!method.getName().equals("reloadResources")) continue;
            if (method.getParameterTypes().length == 0) return method;
        }
        return null;
    }

    private Method clientThreadDispatch(Object client) {
        for (Method method : client.getClass().getMethods()) {
            if (!method.getName().equals("execute")) continue;
            if (method.getParameterTypes().length != 1) continue;
            if (!Runnable.class.isAssignableFrom(method.getParameterTypes()[0])) continue;
            try {
                method.setAccessible(true);
            } catch (Throwable ignored) {
                // public method
            }
            return method;
        }
        return null;
    }

    private static final class ReloadTask implements Runnable {
        private final Object client;
        private final Method reload;

        private ReloadTask(Object client, Method reload) {
            this.client = client;
            this.reload = reload;
        }

        public void run() {
            try {
                reload.invoke(client);
            } catch (Throwable error) {
                AgentMain.quiet("resource reload failed: " + error);
            }
        }
    }

    /* ------------------------------- game facts ------------------------------- */

    private Class<?> clientClass() {
        return findClass("net.minecraft.client.MinecraftClient", "net.minecraft.client.Minecraft");
    }

    private Object client() {
        Class<?> type = clientClass();
        if (type == null) return null;
        try {
            Method getInstance = type.getMethod("getInstance");
            return getInstance.invoke(null);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private String mcVersion() {
        try {
            Class<?> shared = findClass("net.minecraft.SharedConstants");
            if (shared != null) {
                Object version = shared.getMethod("getGameVersion").invoke(null);
                Object name = version.getClass().getMethod("getName").invoke(version);
                if (name != null) return String.valueOf(name);
            }
        } catch (Throwable ignored) {
            // older versions expose the version differently
        }
        try {
            Class<?> client = clientClass();
            if (client != null) {
                Field field = client.getField("VERSION_STRING");
                Object value = field.get(null);
                if (value != null) return String.valueOf(value);
            }
        } catch (Throwable ignored) {
            // reported as null
        }
        return null;
    }

    String loader() {
        if (cachedLoader != null) return cachedLoader;
        String detected = "vanilla";
        if (findClass("org.quiltmc.loader.api.QuiltLoader") != null) detected = "quilt";
        else if (findClass("net.fabricmc.loader.api.FabricLoader") != null) detected = "fabric";
        else if (findClass("net.neoforged.fml.ModList") != null) detected = "neoforge";
        else if (findClass("net.minecraftforge.fml.ModList") != null) detected = "forge";
        cachedLoader = detected;
        return detected;
    }

    private Class<?> findClass(String... names) {
        for (String name : names) {
            try {
                return Class.forName(name, false, GameBridge.class.getClassLoader());
            } catch (Throwable ignored) {
                // try the next candidate
            }
        }
        return null;
    }

    private Map<String, Object> answer(String state, String reason, String modId) {
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("state", state);
        result.put("reason", reason);
        if (modId != null) result.put("modId", modId);
        return result;
    }

    private String shortMessage(Throwable error) {
        Throwable current = error;
        while (current.getCause() != null && current.getCause() != current) current = current.getCause();
        String message = current.getMessage();
        if (message == null || message.isEmpty()) message = current.getClass().getSimpleName();
        return message.length() > 160 ? message.substring(0, 160) : message;
    }
}
