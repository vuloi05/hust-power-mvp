package vn.edu.hust.powerlink.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.env.MockEnvironment;
import vn.edu.hust.powerlink.config.PowerlinkMailProperties;

class PasswordResetMailServiceTest {

    @Test
    void sandboxModeReturnsPreviewCodeInNonProdWithoutCallingSmtp() {
        PowerlinkMailProperties props = new PowerlinkMailProperties(
                "sandbox", "", 587, "", "", "no-reply@powerlink.hust.edu.vn", true, false
        );
        MailSender sender = mock(MailSender.class);
        MockEnvironment devEnv = new MockEnvironment();
        devEnv.setActiveProfiles("dev");

        PasswordResetMailService service = new PasswordResetMailService(props, sender, devEnv);
        PasswordResetMailService.DispatchResult result =
                service.dispatchResetCode("anh@sis.hust.edu.vn", "Minh Anh", "ABCD2345", 15, "vi");

        assertThat(service.effectiveMailMode()).isEqualTo(PasswordResetMailService.MODE_SANDBOX);
        assertThat(result.deliveryMode()).isEqualTo(PasswordResetMailService.MODE_SANDBOX);
        assertThat(result.sandboxPreviewCode()).isEqualTo("ABCD2345");
        verify(sender, never()).send(any());
    }

    @Test
    void prodProfileStrictlyBlocksSandboxEvenWhenModeIsSandbox() {
        PowerlinkMailProperties props = new PowerlinkMailProperties(
                "sandbox", "smtp.hust.edu.vn", 587, "", "", "no-reply@powerlink.hust.edu.vn", true, false
        );
        MailSender sender = mock(MailSender.class);
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");

        PasswordResetMailService service = new PasswordResetMailService(props, sender, prodEnv);
        PasswordResetMailService.DispatchResult result =
                service.dispatchResetCode("anh@sis.hust.edu.vn", "Minh Anh", "ABCD2345", 15, "en");

        assertThat(service.isProdProfileActive()).isTrue();
        assertThat(service.effectiveMailMode()).isEqualTo(PasswordResetMailService.MODE_DISABLED);
        assertThat(result.deliveryMode()).isEqualTo(PasswordResetMailService.MODE_DISABLED);
        assertThat(result.sandboxPreviewCode()).isNull();
        verify(sender, never()).send(any());
    }

    @Test
    void prodProfileAllowsSmtpAndNeverReturnsPreviewCode() {
        PowerlinkMailProperties props = new PowerlinkMailProperties(
                "smtp", "smtp.hust.edu.vn", 587, "user", "pass", "no-reply@powerlink.hust.edu.vn", true, false
        );
        MailSender sender = mock(MailSender.class);
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");

        PasswordResetMailService service = new PasswordResetMailService(props, sender, prodEnv);
        PasswordResetMailService.DispatchResult result =
                service.dispatchResetCode("anh@sis.hust.edu.vn", "Minh\r\nAnh", "ABCD2345", 15, "ja");

        assertThat(service.effectiveMailMode()).isEqualTo(PasswordResetMailService.MODE_SMTP);
        assertThat(result.deliveryMode()).isEqualTo(PasswordResetMailService.MODE_SMTP);
        assertThat(result.sandboxPreviewCode()).isNull();

        ArgumentCaptor<MailMessage> messageCaptor = ArgumentCaptor.forClass(MailMessage.class);
        verify(sender).send(messageCaptor.capture());
        assertThat(messageCaptor.getValue().toEmail()).isEqualTo("anh@sis.hust.edu.vn");
        assertThat(messageCaptor.getValue().textBody()).contains("ABCD2345");
        assertThat(messageCaptor.getValue().textBody()).doesNotContain("\r\nAnh");
    }

    @Test
    void smtpFailurePropagatesMailDeliveryException() {
        PowerlinkMailProperties props = new PowerlinkMailProperties(
                "smtp", "smtp.hust.edu.vn", 587, "", "", "no-reply@powerlink.hust.edu.vn", true, false
        );
        MailSender sender = mock(MailSender.class);
        doThrow(new MailDeliveryException("Connection refused")).when(sender).send(any());

        PasswordResetMailService service = new PasswordResetMailService(props, sender, new MockEnvironment());

        assertThatThrownBy(() ->
                service.dispatchResetCode("anh@sis.hust.edu.vn", "Minh Anh", "ABCD2345", 15, "en"))
                .isInstanceOf(MailDeliveryException.class);
    }
}
