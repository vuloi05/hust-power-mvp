package vn.edu.hust.powerlink.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.HttpHeaders;
import org.springframework.web.filter.OncePerRequestFilter;
import vn.edu.hust.powerlink.vision.VisionPaths;

public class NoStoreHeaderFilter extends OncePerRequestFilter {

    private static final String NO_STORE_VALUE = "no-store";
    private static final String STAFF_PREFIX = "/api/v1/staff";
    private static final String AUTH_PREFIX = "/api/v1/auth";
    private static final String ADMIN_PREFIX = "/api/v1/admin";
    private static final String STUDENT_PREFIX = "/api/v1/student";
    private static final String ME_PREFIX = "/api/v1/me";

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String uri = request.getRequestURI();
        if (uri != null && (uri.startsWith(STAFF_PREFIX)
                || uri.startsWith(AUTH_PREFIX)
                || uri.startsWith(ADMIN_PREFIX)
                || uri.startsWith(STUDENT_PREFIX)
                || uri.startsWith(ME_PREFIX)
                || VisionPaths.isRoomVisionPublicPath(uri)
                || VisionPaths.isInternalVisionPath(uri))) {
            response.setHeader(HttpHeaders.CACHE_CONTROL, NO_STORE_VALUE);
            response.setHeader("Pragma", "no-cache");
        }
        filterChain.doFilter(request, response);
    }
}
