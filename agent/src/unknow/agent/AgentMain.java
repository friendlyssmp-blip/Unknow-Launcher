package unknow.agent;

import java.lang.instrument.Instrumentation;

/**
 * Premain entry point. The agent is injected only by the launcher, only through
 * the -javaagent flag, and only into games the launcher started.
 */
public final class AgentMain {

    public static void premain(String args, Instrumentation instrumentation) {
        start(args, instrumentation);
    }

    public static void agentmain(String args, Instrumentation instrumentation) {
        start(args, instrumentation);
    }

    private static void start(String args, Instrumentation instrumentation) {
        try {
            if (Boolean.getBoolean("unknow.agent.disabled")) return;
            int port = Integer.parseInt(setting("unknow.agent.port", "UNKNOW_AGENT_PORT", "0"));
            String token = setting("unknow.agent.token", "UNKNOW_AGENT_TOKEN", "");
            // No port or a weak token means the launcher did not ask for this.
            if (port <= 0 || port > 65535 || token.length() < 16) return;
            GameBridge bridge = new GameBridge(instrumentation);
            AgentServer server = new AgentServer(port, token, bridge, System.getProperty("unknow.agent.instance", ""));
            Thread thread = new Thread(server, "Unknow-Agent-Bridge");
            thread.setDaemon(true);
            thread.start();
        } catch (Throwable error) {
            // A broken agent must never stop Minecraft from starting.
            quiet("disabled: " + error);
        }
    }

    private static String setting(String property, String variable, String fallback) {
        String value = System.getProperty(property);
        if (value == null || value.isEmpty()) value = System.getenv(variable);
        return value == null || value.isEmpty() ? fallback : value;
    }

    static void quiet(String message) {
        try {
            System.err.println("[Unknow Agent] " + message);
        } catch (Throwable ignored) {
            // stderr may be unavailable during early startup
        }
    }
}
