package net.dorokhov.pony2.core.library.service.exception;

public class LlmToolCallLimitException extends IllegalStateException {
    public LlmToolCallLimitException(String message) {
        super(message);
    }
}
