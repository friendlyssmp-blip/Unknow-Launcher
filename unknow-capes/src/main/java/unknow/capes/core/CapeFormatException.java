package unknow.capes.core;

/** Raised when a downloaded or cached document is not a valid Unknow Capes document. */
public class CapeFormatException extends Exception {
    public CapeFormatException(String message) {
        super(message);
    }

    public CapeFormatException(String message, Throwable cause) {
        super(message, cause);
    }
}
