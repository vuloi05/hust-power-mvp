package vn.edu.hust.powerlink.config;

import java.util.Locale;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

@ConfigurationProperties(prefix = "powerlink.mail")
public record PowerlinkMailProperties(
        String mode,
        String smtpHost,
        int smtpPort,
        String smtpUsername,
        String smtpPassword,
        String smtpFrom,
        boolean smtpStarttls,
        boolean smtpTls,
        long connectTimeoutMs,
        long readTimeoutMs
) {

    private static final String DEFAULT_MODE = "sandbox";
    private static final String DEFAULT_FROM = "no-reply@powerlink.hust.edu.vn";
    private static final int DEFAULT_STARTTLS_PORT = 587;
    private static final int DEFAULT_TLS_PORT = 465;
    private static final int DEFAULT_CONNECT_TIMEOUT_MS = 5_000;
    private static final int DEFAULT_READ_TIMEOUT_MS = 10_000;
    private static final long MAX_CONNECT_TIMEOUT_MS = 30_000L;
    private static final long MAX_READ_TIMEOUT_MS = 60_000L;

    @ConstructorBinding
    public PowerlinkMailProperties {
    }

    public PowerlinkMailProperties(
            String mode,
            String smtpHost,
            int smtpPort,
            String smtpUsername,
            String smtpPassword,
            String smtpFrom,
            boolean smtpStarttls,
            boolean smtpTls
    ) {
        this(
                mode,
                smtpHost,
                smtpPort,
                smtpUsername,
                smtpPassword,
                smtpFrom,
                smtpStarttls,
                smtpTls,
                DEFAULT_CONNECT_TIMEOUT_MS,
                DEFAULT_READ_TIMEOUT_MS
        );
    }

    public String effectiveMode() {
        return (mode == null || mode.isBlank()) ? DEFAULT_MODE : mode.trim().toLowerCase(Locale.ROOT);
    }

    public String effectiveSmtpHost() {
        return smtpHost == null ? "" : smtpHost.trim();
    }

    public int effectiveSmtpPort() {
        if (smtpPort > 0) {
            return smtpPort;
        }
        return smtpTls ? DEFAULT_TLS_PORT : DEFAULT_STARTTLS_PORT;
    }

    public String effectiveSmtpFrom() {
        return (smtpFrom == null || smtpFrom.isBlank()) ? DEFAULT_FROM : smtpFrom.trim();
    }

    public int effectiveConnectTimeoutMs() {
        if (connectTimeoutMs <= 0L) {
            return DEFAULT_CONNECT_TIMEOUT_MS;
        }
        return (int) Math.min(connectTimeoutMs, MAX_CONNECT_TIMEOUT_MS);
    }

    public int effectiveReadTimeoutMs() {
        if (readTimeoutMs <= 0L) {
            return DEFAULT_READ_TIMEOUT_MS;
        }
        return (int) Math.min(readTimeoutMs, MAX_READ_TIMEOUT_MS);
    }
}
