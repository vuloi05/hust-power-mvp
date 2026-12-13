package vn.edu.hust.powerlink.security;

import jakarta.servlet.http.HttpServletResponse;

public final class SecurityHeaders {

    public static final String HEADER_CONTENT_TYPE_OPTIONS = "X-Content-Type-Options";
    public static final String VALUE_NOSNIFF = "nosniff";
    public static final String HEADER_FRAME_OPTIONS = "X-Frame-Options";
    public static final String VALUE_DENY = "DENY";
    public static final String HEADER_REFERRER_POLICY = "Referrer-Policy";
    public static final String VALUE_REFERRER = "strict-origin-when-cross-origin";
    public static final String HEADER_PERMISSIONS_POLICY = "Permissions-Policy";
    public static final String VALUE_PERMISSIONS = "camera=(self), microphone=(), geolocation=()";
    public static final String HEADER_CSP = "Content-Security-Policy";
    public static final String VALUE_CSP =
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            + "font-src 'self'; img-src 'self' data: blob: https://res.cloudinary.com; "
            + "media-src 'self' blob:; connect-src 'self'; "
            + "worker-src 'self'; base-uri 'self'; form-action 'self'; "
            + "frame-ancestors 'none'; object-src 'none'";

    private SecurityHeaders() {
    }

    public static void applyAll(HttpServletResponse response) {
        response.setHeader(HEADER_CONTENT_TYPE_OPTIONS, VALUE_NOSNIFF);
        response.setHeader(HEADER_FRAME_OPTIONS, VALUE_DENY);
        response.setHeader(HEADER_REFERRER_POLICY, VALUE_REFERRER);
        response.setHeader(HEADER_PERMISSIONS_POLICY, VALUE_PERMISSIONS);
        response.setHeader(HEADER_CSP, VALUE_CSP);
    }

    public static void applyMissing(HttpServletResponse response) {
        setIfMissing(response, HEADER_CONTENT_TYPE_OPTIONS, VALUE_NOSNIFF);
        setIfMissing(response, HEADER_FRAME_OPTIONS, VALUE_DENY);
        setIfMissing(response, HEADER_REFERRER_POLICY, VALUE_REFERRER);
        setIfMissing(response, HEADER_PERMISSIONS_POLICY, VALUE_PERMISSIONS);
        setIfMissing(response, HEADER_CSP, VALUE_CSP);
    }

    private static void setIfMissing(HttpServletResponse response, String name, String value) {
        if (response.getHeader(name) == null) {
            response.setHeader(name, value);
        }
    }
}
