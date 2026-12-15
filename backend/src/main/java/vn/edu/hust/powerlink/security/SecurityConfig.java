package vn.edu.hust.powerlink.security;

import jakarta.servlet.DispatcherType;
import java.time.Clock;
import java.util.Arrays;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.firewall.RequestRejectedHandler;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import vn.edu.hust.powerlink.common.exception.ProblemResponseWriter;
import vn.edu.hust.powerlink.config.PowerlinkRateLimitProperties;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;
import vn.edu.hust.powerlink.vision.VisionHmacAuthFilter;

@Configuration(proxyBeanMethods = false)
@EnableWebSecurity
public class SecurityConfig {

    private static final String ROLE_STUDENT = "STUDENT";
    private static final String ROLE_STAFF = "STAFF";
    private static final String ROLE_ADMIN = "ADMIN";
    private static final long CORS_MAX_AGE_SECONDS = 3600L;

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public UserDetailsService userDetailsService() {
        // Authentication uses AppUserRepository/StaffUserRepository and JWT tokens; disable default form user.
        return username -> {
            throw new UsernameNotFoundException("Interactive form login is disabled.");
        };
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource(PowerlinkSecurityProperties securityProperties) {
        List<String> origins = parseAllowedOrigins(securityProperties.corsAllowedOrigins());
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOrigins(origins);
        config.setAllowCredentials(true);
        config.setAllowedMethods(List.of("GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of(
                HttpHeaders.AUTHORIZATION,
                HttpHeaders.CONTENT_TYPE,
                HttpHeaders.ACCEPT,
                HttpHeaders.ACCEPT_LANGUAGE,
                StudentIdentityResolver.STUDENT_CODE_HEADER,
                HttpHeaders.IF_NONE_MATCH
        ));
        config.setExposedHeaders(List.of(
                HttpHeaders.ETAG,
                HttpHeaders.RETRY_AFTER,
                RateLimitFilter.HEADER_RATE_LIMIT_REMAINING
        ));
        config.setMaxAge(CORS_MAX_AGE_SECONDS);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", config);
        return source;
    }

    @Bean
    public RequestRejectedHandler requestRejectedHandler(ProblemResponseWriter problemResponseWriter) {
        return (request, response, requestRejectedException) -> {
            // Apply OWASP headers manually because FilterChainProxy invokes this before HeaderWriterFilter.
            SecurityHeaders.applyAll(response);
            problemResponseWriter.writeProblemResponse(
                    response,
                    request,
                    HttpStatus.BAD_REQUEST,
                    "VALIDATION_ERROR",
                    "validation-error"
            );
        };
    }

    @Bean
    public SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            TokenService tokenService,
            AppUserRepository appUserRepository,
            StaffUserRepository staffUserRepository,
            PowerlinkRateLimitProperties rateLimitProperties,
            PowerlinkVisionProperties visionProperties,
            ProblemResponseWriter problemResponseWriter,
            Clock clock
    ) {
        // Instantiate servlet filters here instead of @Component so Servlet container never registers them twice.
        TraceMethodFilter traceMethodFilter = new TraceMethodFilter(problemResponseWriter);
        NoStoreHeaderFilter noStoreHeaderFilter = new NoStoreHeaderFilter();
        RateLimitFilter rateLimitFilter = new RateLimitFilter(
                rateLimitProperties,
                problemResponseWriter,
                tokenService
        );
        VisionHmacAuthFilter visionHmacAuthFilter = new VisionHmacAuthFilter(
                visionProperties,
                problemResponseWriter,
                clock
        );
        BearerAuthFilter bearerAuthFilter = new BearerAuthFilter(
                tokenService,
                appUserRepository,
                staffUserRepository,
                problemResponseWriter
        );

        try {
            return http
                    .cors(Customizer.withDefaults())
                    .csrf(csrf -> csrf.disable())
                    .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                    .headers(headers -> headers
                            // Controllers set public Cache-Control or no-store so ShallowEtagHeaderFilter works.
                            .cacheControl(cache -> cache.disable())
                            .contentTypeOptions(Customizer.withDefaults())
                            .frameOptions(frameOptions -> frameOptions.deny())
                            .referrerPolicy(ref -> ref.policy(
                                    ReferrerPolicyHeaderWriter.ReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN))
                            .permissionsPolicyHeader(perm -> perm.policy(SecurityHeaders.VALUE_PERMISSIONS))
                            .contentSecurityPolicy(csp -> csp.policyDirectives(SecurityHeaders.VALUE_CSP))
                    )
                    .authorizeHttpRequests(auth -> auth
                            .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                            .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                            .requestMatchers(HttpMethod.GET, "/api/health", "/actuator/health").permitAll()
                            // Vision internal endpoints are guarded by VisionHmacAuthFilter before AuthorizationFilter.
                            .requestMatchers("/internal/v1/vision/**").permitAll()
                            .requestMatchers(
                                    HttpMethod.GET,
                                    "/api/v1/rooms/*/camera",
                                    "/api/v1/rooms/*/camera/stream",
                                    "/api/v1/rooms/*/events"
                            ).authenticated()
                            .requestMatchers(
                                    HttpMethod.GET,
                                    "/api/v1/topology/**",
                                    "/api/v1/rooms/**",
                                    "/api/v1/counters/**",
                                    "/api/v1/lending/policy",
                                    "/api/v1/shifts/current",
                                    "/api/v1/auth/providers",
                                    "/api/v1/auth/session"
                            ).permitAll()
                            .requestMatchers(
                                    HttpMethod.POST,
                                    "/api/v1/auth/login",
                                    "/api/v1/auth/register",
                                    "/api/v1/auth/verify-email",
                                    "/api/v1/auth/resend-verification",
                                    "/api/v1/auth/forgot-password",
                                    "/api/v1/auth/reset-password",
                                    "/api/v1/auth/refresh",
                                    "/api/v1/auth/logout",
                                    "/api/v1/auth/staff-login"
                            ).permitAll()
                            .requestMatchers(HttpMethod.GET, "/api/v1/auth/me").authenticated()
                            .requestMatchers(HttpMethod.PATCH, "/api/v1/auth/me").authenticated()
                            .requestMatchers(HttpMethod.POST, "/api/v1/auth/me/avatar").authenticated()
                            .requestMatchers(HttpMethod.DELETE, "/api/v1/auth/me/avatar").authenticated()
                            .requestMatchers(
                                    HttpMethod.POST,
                                    "/api/v1/auth/setup-password",
                                    "/api/v1/auth/change-password"
                            ).authenticated()
                            .requestMatchers(HttpMethod.POST, "/api/v1/admin/cameras/**").hasRole(ROLE_ADMIN)
                            .requestMatchers("/api/v1/admin/**").hasRole(ROLE_ADMIN)
                            .requestMatchers("/api/v1/staff/**").hasAnyRole(ROLE_STAFF, ROLE_ADMIN)
                            .requestMatchers(
                                    "/api/v1/me/**",
                                    "/api/v1/student/**",
                                    "/api/v1/desks/**",
                                    "/api/v1/holds/**",
                                    "/api/v1/loans/**",
                                    "/api/v1/students/**"
                            ).hasAnyRole(ROLE_STUDENT, ROLE_ADMIN)
                            // Keep trailing /api/** permitAll so unknown routes yield clean 404/405 ProblemDetail.
                            .requestMatchers("/api/**").permitAll()
                            .anyRequest().denyAll()
                    )
                    .exceptionHandling(ex -> ex
                            .authenticationEntryPoint((request, response, authException) -> {
                                SecurityHeaders.applyMissing(response);
                                problemResponseWriter.writeProblemResponse(
                                        response,
                                        request,
                                        HttpStatus.UNAUTHORIZED,
                                        "UNAUTHORIZED_STAFF",
                                        "unauthorized-staff"
                                );
                            })
                            .accessDeniedHandler((request, response, accessDeniedException) -> {
                                SecurityHeaders.applyMissing(response);
                                problemResponseWriter.writeProblemResponse(
                                        response,
                                        request,
                                        HttpStatus.FORBIDDEN,
                                        "FORBIDDEN_STUDENT_SCOPE",
                                        "forbidden-student-scope"
                                );
                            })
                    )
                    .addFilterBefore(noStoreHeaderFilter, UsernamePasswordAuthenticationFilter.class)
                    .addFilterBefore(traceMethodFilter, NoStoreHeaderFilter.class)
                    .addFilterAfter(rateLimitFilter, NoStoreHeaderFilter.class)
                    .addFilterAfter(visionHmacAuthFilter, RateLimitFilter.class)
                    .addFilterAfter(bearerAuthFilter, VisionHmacAuthFilter.class)
                    .build();
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to build Spring Security filter chain", ex);
        }
    }

    private static List<String> parseAllowedOrigins(String rawOrigins) {
        if (rawOrigins == null || rawOrigins.isBlank()) {
            return List.of();
        }
        return Arrays.stream(rawOrigins.split(","))
                .map(origin -> origin.trim())
                .filter(origin -> !origin.isEmpty() && !"*".equals(origin))
                .toList();
    }
}
