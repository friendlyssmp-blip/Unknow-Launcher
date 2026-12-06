package unknow.capes.core;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Optional;

/** On-disk cache so the mod keeps working with no internet at all. */
public final class CapeDiskCache {

    private final Path directory;

    public CapeDiskCache(Path directory) throws IOException {
        this.directory = directory;
        Files.createDirectories(directory);
        Files.createDirectories(capesDirectory());
    }

    public Path directory() {
        return directory;
    }

    public Optional<byte[]> readManifest() {
        return read(directory.resolve("manifest.json"));
    }

    public void writeManifest(byte[] document) {
        write(directory.resolve("manifest.json"), document);
    }

    public Optional<String> readEtag() {
        return read(directory.resolve("manifest.etag"))
                .map(bytes -> new String(bytes, StandardCharsets.UTF_8).trim())
                .filter(value -> !value.isEmpty());
    }

    public void writeEtag(String etag) {
        if (etag == null || etag.isBlank()) {
            write(directory.resolve("manifest.etag"), new byte[0]);
            return;
        }
        write(directory.resolve("manifest.etag"), etag.trim().getBytes(StandardCharsets.UTF_8));
    }

    public Optional<byte[]> readCape(String capeId) {
        if (capeId == null || capeId.isBlank()) return Optional.empty();
        return read(capeFile(capeId));
    }

    public void writeCape(String capeId, byte[] png) {
        if (capeId == null || capeId.isBlank()) return;
        write(capeFile(capeId), png);
    }

    private Path capesDirectory() {
        return directory.resolve("capes");
    }

    private Path capeFile(String capeId) {
        String safe = capeId.replaceAll("[^a-z0-9_.-]", "_");
        return capesDirectory().resolve(safe + ".png");
    }

    private Optional<byte[]> read(Path path) {
        try {
            if (!Files.isRegularFile(path)) return Optional.empty();
            return Optional.of(Files.readAllBytes(path));
        } catch (IOException | RuntimeException e) {
            return Optional.empty();
        }
    }

    private void write(Path path, byte[] data) {
        try {
            Path parent = path.getParent();
            if (parent != null) Files.createDirectories(parent);
            Path temporary = path.resolveSibling(path.getFileName() + ".tmp");
            Files.write(temporary, data);
            try {
                Files.move(temporary, path, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (IOException atomicFailed) {
                Files.move(temporary, path, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException | RuntimeException ignored) {
            // Cache misses only cost a download later.
        }
    }
}
