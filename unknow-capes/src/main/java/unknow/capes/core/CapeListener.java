package unknow.capes.core;

/** Callbacks handed to the loader-specific layer; called from the fetch thread. */
public interface CapeListener {

    void onManifest(CapeManifest manifest);

    /** Valid, cape-shaped PNG bytes. Decoding happens outside the game thread. */
    void onCape(String capeId, byte[] png);

    /** At most one warning per kind of failure; never called per frame. */
    void onWarning(String message, Throwable cause);
}
