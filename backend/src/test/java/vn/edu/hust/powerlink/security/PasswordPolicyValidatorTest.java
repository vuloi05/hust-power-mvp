package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import vn.edu.hust.powerlink.common.exception.BadRequestException;

class PasswordPolicyValidatorTest {

    @Test
    void acceptsStrongPasswordsWithinBcryptByteBudget() {
        assertThatCode(() -> PasswordPolicyValidator.validateNewPassword(
                "HustCampus#2026!", "20235768", "20235768"))
                .doesNotThrowAnyException();
        assertThatCode(() -> PasswordPolicyValidator.validateNewPassword(
                "StrongPass@2026", "admin_hust", null))
                .doesNotThrowAnyException();
    }

    @Test
    void rejectsWeakCommonSequentialAndIdentifierContainingPasswords() {
        for (String weak : new String[]{
                "short",
                "password",
                "Password123",
                "12345678",
                "87654321",
                "abcdefgh",
                "aaaaaaaa",
                "hust1234",
                "20235768",
                "MyPass20235768!",
                "SuperStaff_D9!",
                "a".repeat(73)
        }) {
            assertThat(weak.getBytes(StandardCharsets.UTF_8).length).isGreaterThan(0);
            assertThatThrownBy(() -> PasswordPolicyValidator.validateNewPassword(
                    weak, "staff_d9", "20235768"))
                    .isInstanceOf(BadRequestException.class)
                    .hasFieldOrPropertyWithValue("code", "PASSWORD_TOO_WEAK");
        }
    }
}
