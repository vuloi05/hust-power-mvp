package vn.edu.hust.powerlink.common.validation;

import java.nio.charset.StandardCharsets;
import java.util.List;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;

public final class InputGuards {

    public static final int MAX_BCRYPT_PASSWORD_BYTES = 72;

    private InputGuards() {
    }

    public static void rejectNullBytes(String fieldName, String value) {
        if (value != null && value.indexOf('\0') >= 0) {
            throw new BadRequestException(
                    "Input contains invalid control characters.",
                    List.of(new FieldViolation(fieldName, "must not contain null bytes"))
            );
        }
    }

    public static void rejectControlChars(String fieldName, String value) {
        if (value == null) {
            return;
        }
        for (int i = 0; i < value.length(); i++) {
            if (Character.isISOControl(value.charAt(i))) {
                throw new BadRequestException(
                        "Input contains invalid control characters.",
                        List.of(new FieldViolation(fieldName, "must not contain control characters"))
                );
            }
        }
    }

    public static void rejectOversizedPasswordBytes(String fieldName, String password) {
        if (password != null && password.getBytes(StandardCharsets.UTF_8).length > MAX_BCRYPT_PASSWORD_BYTES) {
            throw new BadRequestException(
                    "Password must not exceed 72 UTF-8 bytes.",
                    List.of(new FieldViolation(fieldName, "must not exceed 72 bytes"))
            );
        }
    }

    public static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
