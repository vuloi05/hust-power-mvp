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
    private static final String GREETING_VI = "Xin chào ";
    private static final String GREETING_JA_SUFFIX = " 様\n\n";
    private static final String GREETING_EN = "Hello ";
    private static final String PARAGRAPH_INTRO = ",\n\n";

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

    public DispatchResult dispatchPasswordChangedNotification(
            String toEmail,
            String displayName,
            String language
    ) {
        String mode = effectiveMailMode();
        if (MODE_SANDBOX.equals(mode) && !isProdProfileActive()) {
            return new DispatchResult(MODE_SANDBOX, null);
        }
        if (MODE_DISABLED.equals(mode)) {
            return new DispatchResult(MODE_DISABLED, null);
        }
        if (toEmail == null || toEmail.isBlank()) {
            return new DispatchResult(MODE_SMTP, null);
        }

        String safeName = sanitizeDisplayName(displayName);
        MailMessage message = buildPasswordChangedMessage(toEmail.trim(), safeName, language);
        try {
            mailSender.send(message);
            return new DispatchResult(MODE_SMTP, null);
        } catch (MailDeliveryException ex) {
            log.warn("Password changed SMTP delivery failed type={}", ex.getClass().getSimpleName());
            throw ex;
        }
    }

    public DispatchResult dispatchEmailVerificationLink(
            String toEmail,
            String displayName,
            String verificationUrl,
            String rawToken,
            long ttlHours,
            String language
    ) {
        String mode = effectiveMailMode();
        if (MODE_SANDBOX.equals(mode) && !isProdProfileActive()) {
            return new DispatchResult(MODE_SANDBOX, rawToken);
        }
        if (MODE_DISABLED.equals(mode)) {
            return new DispatchResult(MODE_DISABLED, null);
        }
        if (toEmail == null || toEmail.isBlank()) {
            return new DispatchResult(MODE_SMTP, null);
        }

        String safeName = sanitizeDisplayName(displayName);
        MailMessage message = buildVerificationMessage(
                toEmail.trim(),
                safeName,
                verificationUrl,
                ttlHours,
                language
        );
        try {
            mailSender.send(message);
            return new DispatchResult(MODE_SMTP, null);
        } catch (MailDeliveryException ex) {
            log.warn("Email verification SMTP delivery failed type={}", ex.getClass().getSimpleName());
            throw ex;
        }
    }

    public DispatchResult dispatchAlreadyRegisteredNotice(
            String toEmail,
            String displayName,
            String language
    ) {
        String mode = effectiveMailMode();
        if (MODE_SANDBOX.equals(mode) && !isProdProfileActive()) {
            log.debug("Sandbox already-registered notice suppressed SMTP delivery");
            return new DispatchResult(MODE_SANDBOX, null);
        }
        if (MODE_DISABLED.equals(mode)) {
            return new DispatchResult(MODE_DISABLED, null);
        }
        if (toEmail == null || toEmail.isBlank()) {
            return new DispatchResult(MODE_SMTP, null);
        }

        String safeName = sanitizeDisplayName(displayName);
        MailMessage message = buildAlreadyRegisteredMessage(toEmail.trim(), safeName, language);
        try {
            mailSender.send(message);
            return new DispatchResult(MODE_SMTP, null);
        } catch (MailDeliveryException ex) {
            log.warn("Already-registered notice SMTP delivery failed type={}", ex.getClass().getSimpleName());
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
                    GREETING_VI + safeName + PARAGRAPH_INTRO
                            + "Mã xác nhận đặt lại mật khẩu Hust Power của bạn là: " + rawCode + "\n"
                            + "Mã có hiệu lực trong " + ttlMinutes + " phút và chỉ sử dụng được một lần.\n\n"
                            + "Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này."
            );
            case LANG_JA -> new MailMessage(
                    toEmail,
                    "[Hust Power] パスワード再設定コードのお知らせ",
                    safeName + GREETING_JA_SUFFIX
                            + "Hust Power アカウントのパスワード再設定コード: " + rawCode + "\n"
                            + "有効期限は " + ttlMinutes + " 分で、1回のみ使用できます。\n\n"
                            + "心当たりがない場合は、このメールを破棄してください。"
            );
            default -> new MailMessage(
                    toEmail,
                    "[Hust Power] Password reset verification code",
                    GREETING_EN + safeName + PARAGRAPH_INTRO
                            + "Your Hust Power password reset verification code is: " + rawCode + "\n"
                            + "This single-use code expires in " + ttlMinutes + " minutes.\n\n"
                            + "If you did not request a password reset, please ignore this email."
            );
        };
    }

    private static MailMessage buildPasswordChangedMessage(
            String toEmail,
            String safeName,
            String language
    ) {
        String normalizedLang = language == null ? "" : language;
        return switch (normalizedLang) {
            case LANG_VI -> new MailMessage(
                    toEmail,
                    "[Hust Power] Mật khẩu tài khoản đã được thay đổi",
                    GREETING_VI + safeName + PARAGRAPH_INTRO
                            + "Mật khẩu tài khoản Hust Power của bạn vừa được thay đổi thành công.\n"
                            + "Nếu bạn không thực hiện thay đổi này, hãy đặt lại mật khẩu ngay lập tức."
            );
            case LANG_JA -> new MailMessage(
                    toEmail,
                    "[Hust Power] パスワード変更のお知らせ",
                    safeName + GREETING_JA_SUFFIX
                            + "Hust Power アカウントのパスワードが変更されました。\n"
                            + "心当たりがない場合は、直ちにパスワードを再設定してください。"
            );
            default -> new MailMessage(
                    toEmail,
                    "[Hust Power] Your account password was changed",
                    GREETING_EN + safeName + PARAGRAPH_INTRO
                            + "Your Hust Power account password was recently changed.\n"
                            + "If you did not perform this change, please reset your password immediately."
            );
        };
    }

    private static MailMessage buildVerificationMessage(
            String toEmail,
            String safeName,
            String verificationUrl,
            long ttlHours,
            String language
    ) {
        String normalizedLang = language == null ? "" : language;
        return switch (normalizedLang) {
            case LANG_VI -> new MailMessage(
                    toEmail,
                    "[Hust Power] Xác minh email sinh viên HUST",
                    GREETING_VI + safeName + PARAGRAPH_INTRO
                            + "Vui lòng mở liên kết sau để xác minh email tài khoản Hust Power của bạn:\n"
                            + verificationUrl + "\n\n"
                            + "Liên kết có hiệu lực trong " + ttlHours + " giờ và chỉ sử dụng được một lần.\n"
                            + "Nếu bạn không đăng ký tài khoản, hãy bỏ qua email này."
            );
            case LANG_JA -> new MailMessage(
                    toEmail,
                    "[Hust Power] HUST学生メールアドレスの認証",
                    safeName + GREETING_JA_SUFFIX
                            + "Hust Power アカウントのメールアドレスを認証するには、以下のリンクを開いてください:\n"
                            + verificationUrl + "\n\n"
                            + "リンクの有効期限は " + ttlHours + " 時間で、1回のみ使用できます。\n"
                            + "心当たりがない場合は、このメールを破棄してください。"
            );
            default -> new MailMessage(
                    toEmail,
                    "[Hust Power] Verify your HUST student email",
                    GREETING_EN + safeName + PARAGRAPH_INTRO
                            + "Please open the link below to verify your Hust Power student email:\n"
                            + verificationUrl + "\n\n"
                            + "This single-use link expires in " + ttlHours + " hours.\n"
                            + "If you did not create an account, please ignore this email."
            );
        };
    }

    private static MailMessage buildAlreadyRegisteredMessage(
            String toEmail,
            String safeName,
            String language
    ) {
        String normalizedLang = language == null ? "" : language;
        return switch (normalizedLang) {
            case LANG_VI -> new MailMessage(
                    toEmail,
                    "[Hust Power] Thông báo tài khoản đã tồn tại",
                    GREETING_VI + safeName + PARAGRAPH_INTRO
                            + "Địa chỉ email hoặc mã sinh viên này đã có tài khoản Hust Power.\n"
                            + "Vui lòng dùng chức năng Đăng nhập hoặc Quên mật khẩu để truy cập tài khoản.\n\n"
                            + "Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này."
            );
            case LANG_JA -> new MailMessage(
                    toEmail,
                    "[Hust Power] 登録済みアカウントのお知らせ",
                    safeName + GREETING_JA_SUFFIX
                            + "このメールアドレスまたは学籍番号の Hust Power アカウントは既に存在します。\n"
                            + "サインインまたはパスワード再設定をご利用ください。\n\n"
                            + "心当たりがない場合は、このメールを破棄してください。"
            );
            default -> new MailMessage(
                    toEmail,
                    "[Hust Power] Account already registered",
                    GREETING_EN + safeName + PARAGRAPH_INTRO
                            + "You already have a Hust Power account associated with this email "
                            + "or student code.\n"
                            + "Please use Sign in or Forgot password to access your account.\n\n"
                            + "If you did not make this request, please ignore this email."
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
