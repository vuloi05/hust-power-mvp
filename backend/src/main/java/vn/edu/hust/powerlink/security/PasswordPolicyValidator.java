package vn.edu.hust.powerlink.security;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.validation.InputGuards;

public final class PasswordPolicyValidator {

    public static final int MIN_PASSWORD_LENGTH = 8;
    private static final String CODE_TOO_WEAK = "PASSWORD_TOO_WEAK";
    private static final String SLUG_TOO_WEAK = "password-too-weak";
    private static final String FIELD_NEW_PASSWORD = "newPassword";
    private static final int MIN_CONTEXT_TOKEN_LENGTH = 3;

    // Curated NIST SP 800-63B common/breached password blocklist (lowercase).
    private static final Set<String> COMMON_WEAK_PASSWORDS = Set.of(
            "12345678", "123456789", "1234567890", "01234567", "0123456789",
            "87654321", "987654321", "00000000", "11111111", "22222222",
            "66666666", "88888888", "99999999", "11223344", "12121212",
            "password", "password1", "password123", "password@123", "passw0rd",
            "qwerty123", "qwertyui", "qwertyuiop", "asdfghjk", "zxcvbnm1",
            "letmein1", "welcome1", "welcome123", "iloveyou", "sunshine",
            "princess", "football", "baseball", "dragon12", "monkey12",
            "admin123", "admin@123", "administrator", "changeme", "changeme1",
            "hust1234", "hust12345", "hust2025", "hust2026", "hustpower",
            "powerlink", "student1", "student123", "sinhvien", "matkhau1",
            "abc12345", "abcd1234", "abcdefgh", "a1b2c3d4", "test1234",
            "1q2w3e4r", "1qaz2wsx", "q1w2e3r4", "trustno1", "default1"
    );

    private PasswordPolicyValidator() {
    }

    public static void validateNewPassword(String newPassword, String username, String studentCode) {
        validateNewPassword(newPassword, username, studentCode, FIELD_NEW_PASSWORD);
    }

    public static void validateNewPassword(
            String newPassword,
            String username,
            String studentCode,
            String fieldName
    ) {
        String resolvedField = (fieldName == null || fieldName.isBlank()) ? FIELD_NEW_PASSWORD : fieldName;
        if (newPassword == null || newPassword.isBlank()) {
            throw weakException(resolvedField, resolvedField + " must not be blank");
        }
        if (newPassword.length() < MIN_PASSWORD_LENGTH) {
            throw weakException(resolvedField, resolvedField + " must be at least 8 characters");
        }
        if (newPassword.getBytes(StandardCharsets.UTF_8).length > InputGuards.MAX_BCRYPT_PASSWORD_BYTES) {
            throw weakException(resolvedField, resolvedField + " must not exceed 72 UTF-8 bytes");
        }

        String lower = newPassword.toLowerCase(Locale.ROOT);
        if (COMMON_WEAK_PASSWORDS.contains(lower) || isAllSameCharacter(lower) || isSequentialAscii(lower)) {
            throw weakException(resolvedField, resolvedField + " is too common or predictable");
        }

        if (containsContextIdentifier(lower, username) || containsContextIdentifier(lower, studentCode)) {
            throw weakException(
                    resolvedField,
                    resolvedField + " must not match or contain your username or student code"
            );
        }
    }

    private static boolean containsContextIdentifier(String lowerPassword, String identifier) {
        if (identifier == null) {
            return false;
        }
        String trimmed = identifier.trim().toLowerCase(Locale.ROOT);
        return trimmed.length() >= MIN_CONTEXT_TOKEN_LENGTH && lowerPassword.contains(trimmed);
    }

    private static boolean isAllSameCharacter(String value) {
        char first = value.charAt(0);
        for (int i = 1; i < value.length(); i++) {
            if (value.charAt(i) != first) {
                return false;
            }
        }
        return true;
    }

    private static boolean isSequentialAscii(String value) {
        int ascendingCount = 1;
        int descendingCount = 1;
        for (int i = 1; i < value.length(); i++) {
            int diff = value.charAt(i) - value.charAt(i - 1);
            if (diff == 1) {
                ascendingCount++;
                descendingCount = 1;
            } else if (diff == -1) {
                descendingCount++;
                ascendingCount = 1;
            } else {
                ascendingCount = 1;
                descendingCount = 1;
            }
            if (ascendingCount >= value.length() || descendingCount >= value.length()) {
                return true;
            }
        }
        return false;
    }

    private static BadRequestException weakException(String fieldName, String violationMessage) {
        return new BadRequestException(
                CODE_TOO_WEAK,
                SLUG_TOO_WEAK,
                "Password does not meet security policy.",
                List.of(new FieldViolation(fieldName, violationMessage))
        );
    }
}
