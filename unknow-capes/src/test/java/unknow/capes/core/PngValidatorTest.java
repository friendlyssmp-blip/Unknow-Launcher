package unknow.capes.core;

import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PngValidatorTest {

    private static byte[] png(int width, int height) throws IOException {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }

    @Test
    void acceptsStandardCape() throws Exception {
        Optional<PngInfo> info = PngValidator.validate(png(64, 32), 1024 * 1024, 4096, 2048);
        assertTrue(info.isPresent());
        assertTrue(info.get().width() == 64 && info.get().height() == 32);
        assertFalse(info.get().isHd());
    }

    @Test
    void acceptsHdCape() throws Exception {
        Optional<PngInfo> info = PngValidator.validate(png(256, 128), 4L * 1024 * 1024, 4096, 2048);
        assertTrue(info.isPresent());
        assertTrue(info.get().isHd());
    }

    @Test
    void rejectsWrongAspectRatio() throws Exception {
        assertTrue(PngValidator.validate(png(64, 64), 1024 * 1024, 4096, 2048).isEmpty());
    }

    @Test
    void rejectsNonMultipleSizes() throws Exception {
        assertTrue(PngValidator.validate(png(96, 48), 1024 * 1024, 4096, 2048).isEmpty());
    }

    @Test
    void rejectsImagesOverTheDimensionLimit() throws Exception {
        assertTrue(PngValidator.validate(png(64, 32), 1024 * 1024, 64, 16).isEmpty());
    }

    @Test
    void rejectsBytesOverTheSizeLimit() throws Exception {
        byte[] valid = png(64, 32);
        assertTrue(PngValidator.validate(valid, valid.length - 1L, 4096, 2048).isEmpty());
        assertTrue(PngValidator.validate(valid, valid.length, 4096, 2048).isPresent());
    }

    @Test
    void rejectsNonPngBytes() {
        assertTrue(PngValidator.validate(new byte[]{1, 2, 3, 4, 5}, 1024, 4096, 2048).isEmpty());
        assertTrue(PngValidator.validate("GIF89a-not-a-cape".getBytes(), 1024, 4096, 2048).isEmpty());
        assertTrue(PngValidator.validate(null, 1024, 4096, 2048).isEmpty());
    }

    @Test
    void rejectsTruncatedPngHeader() {
        byte[] truncated = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n', 0, 0, 0};
        assertTrue(PngValidator.validate(truncated, 1024, 4096, 2048).isEmpty());
    }
}
