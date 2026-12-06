package unknow.capes.core;

/** Dimensions of a validated cape PNG. */
public record PngInfo(int width, int height) {

    public boolean isHd() {
        return width > 64 || height > 32;
    }
}
