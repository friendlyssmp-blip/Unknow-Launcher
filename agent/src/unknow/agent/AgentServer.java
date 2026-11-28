package unknow.agent;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.InetAddress;
import java.net.Socket;
import java.nio.charset.Charset;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Connects out to the launcher on 127.0.0.1 only, proves itself with the
 * one-time launch token, then serves requests. The launcher never exposes the
 * port anywhere else and the token dies with the process.
 */
public final class AgentServer implements Runnable {

    private static final Charset UTF8 = Charset.forName("UTF-8");

    private final int port;
    private final String token;
    private final GameBridge bridge;
    private final String instanceId;

    AgentServer(int port, String token, GameBridge bridge, String instanceId) {
        this.port = port;
        this.token = token;
        this.bridge = bridge;
        this.instanceId = instanceId;
    }

    public void run() {
        Socket socket = null;
        try {
            socket = connect();
            if (socket == null) {
                AgentMain.quiet("launcher did not accept the bridge connection");
                return;
            }
            BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), UTF8));
            BufferedWriter out = new BufferedWriter(new OutputStreamWriter(socket.getOutputStream(), UTF8));

            Map<String, Object> hello = new LinkedHashMap<String, Object>();
            hello.put("event", "hello");
            hello.put("token", token);
            hello.put("instance", instanceId);
            hello.put("pid", Long.valueOf(pid()));
            Map<String, Object> status = bridge.status();
            hello.put("loader", status.get("loader"));
            hello.put("mcVersion", status.get("mcVersion"));
            hello.put("java", System.getProperty("java.version"));
            hello.put("agent", "1.0");
            send(out, hello);

            String line;
            while ((line = in.readLine()) != null) {
                if (line.trim().isEmpty()) continue;
                handle(line, out);
            }
        } catch (Throwable error) {
            AgentMain.quiet("bridge closed: " + error);
        } finally {
            if (socket != null) {
                try {
                    socket.close();
                } catch (Throwable ignored) {
                    // already closed
                }
            }
        }
    }

    private Socket connect() {
        // The game starts well before the launcher's listener is guaranteed to
        // be ready, so keep trying briefly instead of giving up on start.
        for (int attempt = 0; attempt < 120; attempt++) {
            try {
                Socket socket = new Socket(InetAddress.getByName("127.0.0.1"), port);
                socket.setTcpNoDelay(true);
                return socket;
            } catch (Throwable error) {
                try {
                    Thread.sleep(250L);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    return null;
                }
            }
        }
        return null;
    }

    private void handle(String line, BufferedWriter out) {
        Map<String, Object> reply = new LinkedHashMap<String, Object>();
        Object id = null;
        try {
            Map<String, Object> request = Json.object(Json.parse(line));
            id = request.get("id");
            String cmd = Json.string(request.get("cmd"));
            Map<String, Object> args = Json.object(request.get("args"));
            Map<String, Object> result = bridge.handle(cmd, args);
            reply.put("id", id);
            reply.put("ok", Boolean.TRUE);
            reply.put("result", result);
        } catch (Throwable error) {
            reply.put("id", id);
            reply.put("ok", Boolean.FALSE);
            reply.put("error", describe(error));
        }
        try {
            send(out, reply);
        } catch (Throwable ignored) {
            // the launcher went away; the game keeps running untouched
        }
    }

    private String describe(Throwable error) {
        String message = error.getMessage();
        if (message == null || message.isEmpty()) message = error.getClass().getSimpleName();
        return message;
    }

    private void send(BufferedWriter out, Map<String, Object> message) throws Exception {
        out.write(Json.write(message));
        out.write('\n');
        out.flush();
    }

    private long pid() {
        try {
            // "pid@host" is the Java 8-safe way to report the process id.
            String name = java.lang.management.ManagementFactory.getRuntimeMXBean().getName();
            int at = name.indexOf('@');
            return Long.parseLong(at > 0 ? name.substring(0, at) : name);
        } catch (Throwable ignored) {
            return 0L;
        }
    }
}
