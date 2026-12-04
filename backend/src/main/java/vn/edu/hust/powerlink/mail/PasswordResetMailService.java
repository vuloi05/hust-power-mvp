package vn.edu.hust.powerlink.mail;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;
import vn.edu.hust.powerlink.config.PowerlinkMailProperties;

@Service
public class PasswordResetMailService {

    public static final String MODE_SANDBOX = "sandbox";
    public static final String MODE_SMTP = "smtp";
    public static final String MODE_DISABLED = "disabled";

    private static final Logger log = LoggerFactory.getLogger(PasswordResetMailService.class);
    private static final String PROD_PROFILE = "prod";
    private static final String LANG_VI = "vi";
    private static final String LANG_JA = "ja";

    private final PowerlinkMailProperties properties;
    private final MailSender mailSender;
    private final Environment environment;

    public PasswordResetMailService(
            PowerlinkMailProperties properties,
            MailSender mailSender,
            Environment environment
    ) {
        this.properties = properties;
        this.mailSender = mailSender;
        this.environment = environment;
    }

    public boolean isProdProfileActive() {
        return environment != null && environment.matchesProfiles(PROD_PROFILE);
    }

    public String effectiveMailMode() {
        String configured = properties.effectiveMode();
        boolean hasSmtpHost = !properties.effectiveSmtpHost().isBlank();
        if (isProdProfileActive()) {
            if (MODE_SMTP.equals(configured) && hasSmtpHost) {
                return MODE_SMTP;
            }
            return MODE_DISABLED;
        }
        if (MODE_DISABLED.equals(configured)) {
            return MODE_DISABLED;
        }
        if (MODE_SMTP.equals(configured)) {
            return hasSmtpHost ? MODE_SMTP : MODE_DISABLED;
        }
        if (MODE_SANDBOX.equals(configured)) {
            return MODE_SANDBOX;
        }
        return MODE_DISABLED;
    }

    public DispatchResult dispatchResetCode(
            String toEmail,
            String displayName,
            String rawCode,
            int ttlMinutes,
            String language
    ) {
        String mode = effectiveMailMode();
        if (MODE_SANDBOX.equals(mode) && !isProdProfileActive()) {
            return new DispatchResult(MODE_SANDBOX, rawCode);
        }
        if (MODE_DISABLED.equals(mode)) {
            return new DispatchResult(MODE_DISABLED, null);
        }
        if (toEmail == null || toEmail.isBlank()) {
            return new DispatchResult(MODE_SMTP, null);
        }

        String safeName = sanitizeDisplayName(displayName);
        MailMessage message = buildLocalizedMessage(toEmail.trim(), safeName, rawCode, ttlMinutes, language);
        try {
            mailSender.send(message);
            return new DispatchResult(MODE_SMTP, null);
        } catch (MailDeliveryException ex) {
            log.warn("Password reset SMTP delivery failed type={}", ex.getClass().getSimpleName());
            throw ex;
        }
    }

    private static MailMessage buildLocalizedMessage(
            String toEmail,
            String safeName,
            String rawCode,
            int ttlMinutes,
            String language
    ) {
        String normalizedLang = language == null ? "" : language;
        return switch (normalizedLang) {
            case LANG_VI -> new MailMessage(
                    toEmail,
                    "[Hust Power] Mã đặt lại mật khẩu tài khoản",
                    "Xin chào " + safeName + ",\n\n"
                            + "Mã xác nhận đặt lại mật khẩu Hust Power của bạn là: " + rawCode + "\n"
                            + "Mã có hiệu lực trong " + ttlMinutes + " phút và chỉ sử dụng được một lần.\n\n"
                            + "Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này."
            );
            case LANG_JA -> new MailMessage(
                    toEmail,
                    "[Hust Power] パスワード再設定コードのお知らせ",
                    safeName + " 様\n\n"
                            + "Hust Power アカウントのパスワード再設定コード: " + rawCode + "\n"
                            + "有効期限は " + ttlMinutes + " 分で、1回のみ使用できます。\n\n"
                            + "心当たりがない場合は、このメールを破棄してください。"
            );
            default -> new MailMessage(
                    toEmail,
                    "[Hust Power] Password reset verification code",
                    "Hello " + safeName + ",\n\n"
                            + "Your Hust Power password reset verification code is: " + rawCode + "\n"
                            + "This single-use code expires in " + ttlMinutes + " minutes.\n\n"
                            + "If you did not request a password reset, please ignore this email."
            );
        };
    }

    private static String sanitizeDisplayName(String displayName) {
        if (displayName == null || displayName.isBlank()) {
            return "HUST Student";
        }
        String cleaned = displayName.replace('\r', ' ').replace('\n', ' ').replace('\0', ' ').trim();
        return cleaned.isEmpty() ? "HUST Student" : cleaned;
    }

    public record DispatchResult(String deliveryMode, String sandboxPreviewCode) {
    }
}
