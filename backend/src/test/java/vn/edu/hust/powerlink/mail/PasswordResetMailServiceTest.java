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
                "sandbox", "", 587, "", "", "no-reply@hustpower.id.vn", true, false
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
                "sandbox", "smtp.hust.edu.vn", 587, "", "", "no-reply@hustpower.id.vn", true, false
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
                "smtp", "smtp.hust.edu.vn", 587, "user", "pass", "no-reply@hustpower.id.vn", true, false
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
                "smtp", "smtp.hust.edu.vn", 587, "", "", "no-reply@hustpower.id.vn", true, false
        );
        MailSender sender = mock(MailSender.class);
        doThrow(new MailDeliveryException("Connection refused")).when(sender).send(any());

        PasswordResetMailService service = new PasswordResetMailService(props, sender, new MockEnvironment());

        assertThatThrownBy(() ->
                service.dispatchResetCode("anh@sis.hust.edu.vn", "Minh Anh", "ABCD2345", 15, "en"))
                .isInstanceOf(MailDeliveryException.class);
    }

    @Test
    void dispatchAlreadyRegisteredNoticeRespectsModesAndLocalizesToSubmittedEmailOnly() {
        PowerlinkMailProperties sandboxProps = new PowerlinkMailProperties(
                "sandbox", "", 587, "", "", "no-reply@hustpower.id.vn", true, false
        );
        MailSender sandboxSender = mock(MailSender.class);
        MockEnvironment devEnv = new MockEnvironment();
        devEnv.setActiveProfiles("dev");
        PasswordResetMailService sandboxService =
                new PasswordResetMailService(sandboxProps, sandboxSender, devEnv);

        PasswordResetMailService.DispatchResult sandboxRes = sandboxService.dispatchAlreadyRegisteredNotice(
                "anh.nm235768@sis.hust.edu.vn", "Minh Anh", "vi"
        );
        assertThat(sandboxRes.deliveryMode()).isEqualTo(PasswordResetMailService.MODE_SANDBOX);
        assertThat(sandboxRes.sandboxPreviewCode()).isNull();
        verify(sandboxSender, never()).send(any());

        PowerlinkMailProperties smtpProps = new PowerlinkMailProperties(
                "smtp", "smtp.hust.edu.vn", 587, "user", "pass", "no-reply@hustpower.id.vn", true, false
        );
        MailSender smtpSender = mock(MailSender.class);
        PasswordResetMailService smtpService =
                new PasswordResetMailService(smtpProps, smtpSender, devEnv);

        PasswordResetMailService.DispatchResult viRes = smtpService.dispatchAlreadyRegisteredNotice(
                "submitted.235768@sis.hust.edu.vn", "Minh\r\nAnh", "vi"
        );
        PasswordResetMailService.DispatchResult enRes = smtpService.dispatchAlreadyRegisteredNotice(
                "submitted.235768@sis.hust.edu.vn", "Minh Anh", "en"
        );
        PasswordResetMailService.DispatchResult jaRes = smtpService.dispatchAlreadyRegisteredNotice(
                "submitted.235768@sis.hust.edu.vn", "Minh Anh", "ja"
        );
        assertThat(viRes.sandboxPreviewCode()).isNull();
        assertThat(enRes.sandboxPreviewCode()).isNull();
        assertThat(jaRes.sandboxPreviewCode()).isNull();

        ArgumentCaptor<MailMessage> captor = ArgumentCaptor.forClass(MailMessage.class);
        verify(smtpSender, org.mockito.Mockito.times(3)).send(captor.capture());
        java.util.List<MailMessage> sent = captor.getAllValues();
        assertThat(sent).extracting(msg -> msg.toEmail())
                .containsExactly(
                        "submitted.235768@sis.hust.edu.vn",
                        "submitted.235768@sis.hust.edu.vn",
                        "submitted.235768@sis.hust.edu.vn"
                );
        assertThat(sent.get(0).textBody()).contains("đã có tài khoản").doesNotContain("\r\nAnh");
        assertThat(sent.get(1).textBody()).contains("already have a Hust Power account");
        assertThat(sent.get(2).textBody()).contains("既に存在");
    }
}
