package unknow.capes.core;

import java.util.Optional;

/**
 * Rejects anything that is not a cape-shaped PNG before it ever reaches the
 * renderer: wrong signature, silly dimensions, oversized file.
 */
public final class PngValidator {

    private static final byte[] SIGNATURE = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};
    private static final int IHDR_LENGTH = 13;
    private static final int MIN_HEADER_BYTES = 8 + 8 + IHDR_LENGTH + 4;

    private PngValidator() {
    }

    public static Optional<PngInfo> validate(byte[] data, long maxBytes, int maxWidth, int maxHeight) {
        try {
            if (data == null || data.length < MIN_HEADER_BYTES) return Optional.empty();
            if (maxBytes > 0 && data.length > maxBytes) return Optional.empty();
            for (int i = 0; i < SIGNATURE.length; i++) {
                if (data[i] != SIGNATURE[i]) return Optional.empty();
            }

            // IHDR must be the first chunk.
            long chunkLength = readUnsignedInt(data, 8);
            if (chunkLength != IHDR_LENGTH) return Optional.empty();
            if (data[12] != 'I' || data[13] != 'H' || data[14] != 'D' || data[15] != 'R') {
                return Optional.empty();
            }

            long width = readUnsignedInt(data, 16);
            long height = readUnsignedInt(data, 20);
            if (width <= 0 || height <= 0) return Optional.empty();
            if (width > maxWidth || height > maxHeight) return Optional.empty();
            if (width % 64 != 0 || height % 32 != 0) return Optional.empty();
            if (width != height * 2) return Optional.empty();

            return Optional.of(new PngInfo((int) width, (int) height));
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }

    private static long readUnsignedInt(byte[] data, int offset) {
        return ((long) (data[offset] & 0xFF) << 24)
                | ((long) (data[offset + 1] & 0xFF) << 16)
                | ((long) (data[offset + 2] & 0xFF) << 8)
                | (long) (data[offset + 3] & 0xFF);
    }
}
