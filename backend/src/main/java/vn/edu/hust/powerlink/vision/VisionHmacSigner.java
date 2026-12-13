package vn.edu.hust.powerlink.vision;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Locale;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

public final class VisionHmacSigner {

    public static final long MAX_TIMESTAMP_SKEW_MILLIS = 30_000L;
    private static final String HMAC_ALGORITHM = "HmacSHA256";
    private static final String SHA256_PREFIX = "sha256=";
    private static final long SECONDS_THRESHOLD = 100_000_000_000L;
    private static final long MILLIS_PER_SECOND = 1000L;
    private static final HexFormat HEX = HexFormat.of();

    private VisionHmacSigner() {
    }

    public static String signHex(String secret, String timestampHeader, byte[] bodyBytes) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalStateException("Vision internal HMAC secret must not be blank.");
        }
        byte[] prefix = (timestampHeader + ".").getBytes(StandardCharsets.UTF_8);
        byte[] safeBody = bodyBytes == null ? new byte[0] : bodyBytes;
        byte[] message = new byte[prefix.length + safeBody.length];
        System.arraycopy(prefix, 0, message, 0, prefix.length);
        System.arraycopy(safeBody, 0, message, prefix.length, safeBody.length);
        return HEX.formatHex(computeMac(secret, message));
    }

    public static boolean verify(
            String secret,
            String timestampHeader,
            String signatureHeader,
            byte[] bodyBytes,
            Instant now
    ) {
        if (secret == null || secret.isBlank()
                || timestampHeader == null || timestampHeader.isBlank()
                || signatureHeader == null || signatureHeader.isBlank()
                || now == null) {
            return false;
        }
        Long timestampMillis = parseTimestampMillis(timestampHeader.trim());
        if (timestampMillis == null) {
            return false;
        }
        long skewMillis = Math.abs(now.toEpochMilli() - timestampMillis);
        if (skewMillis > MAX_TIMESTAMP_SKEW_MILLIS) {
            return false;
        }
        String normalizedSig = signatureHeader.trim().toLowerCase(Locale.ROOT);
        if (normalizedSig.startsWith(SHA256_PREFIX)) {
            normalizedSig = normalizedSig.substring(SHA256_PREFIX.length());
        }
        byte[] actualMac;
        try {
            actualMac = HEX.parseHex(normalizedSig);
        } catch (IllegalArgumentException expected) {
            return false;
        }
        byte[] prefix = (timestampHeader.trim() + ".").getBytes(StandardCharsets.UTF_8);
        byte[] safeBody = bodyBytes == null ? new byte[0] : bodyBytes;
        byte[] message = new byte[prefix.length + safeBody.length];
        System.arraycopy(prefix, 0, message, 0, prefix.length);
        System.arraycopy(safeBody, 0, message, prefix.length, safeBody.length);
        byte[] expectedMac = computeMac(secret, message);
        return MessageDigest.isEqual(expectedMac, actualMac);
    }

    public static Long parseTimestampMillis(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            long parsed = Long.parseLong(raw.trim());
            if (parsed <= 0L) {
                return null;
            }
            return parsed < SECONDS_THRESHOLD ? parsed * MILLIS_PER_SECOND : parsed;
        } catch (NumberFormatException expected) {
            return null;
        }
    }

    private static byte[] computeMac(String secret, byte[] message) {
        try {
            Mac mac = Mac.getInstance(HMAC_ALGORITHM);
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), HMAC_ALGORITHM));
            return mac.doFinal(message);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Unable to compute HMAC-SHA256 signature", ex);
        }
    }
}
