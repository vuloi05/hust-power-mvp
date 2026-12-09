package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;
import vn.edu.hust.powerlink.mail.MailMessage;
import vn.edu.hust.powerlink.mail.MailSender;
import vn.edu.hust.powerlink.security.AppUserEntity;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.BearerAuthFilter;
import vn.edu.hust.powerlink.security.StaffBootstrapInitializer;
import vn.edu.hust.powerlink.security.StaffUserEntity;
import vn.edu.hust.powerlink.security.StaffUserRepository;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;
import vn.edu.hust.powerlink.support.TestStudentAuthHelper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import({PostgresTestcontainersConfig.class, ProfileChangePasswordAndAvatarIT.MailSpyConfig.class})
@TestPropertySource(properties = {
    "powerlink.rate-limit.enabled=false",
    "powerlink.mail.mode=smtp",
    "powerlink.mail.smtp-host=smtp.local.test",
    "powerlink.mail.smtp-port=587"
})
class ProfileChangePasswordAndAvatarIT {

    private static final String TEST_STUDENT_CODE = "20249101";
    private static final String TEST_STUDENT_EMAIL = "profile.249101@sis.hust.edu.vn";
    private static final String PENDING_SETUP_STUDENT_CODE = "20249102";
    private static final String PENDING_SETUP_EMAIL = "pending.profile249102@sis.hust.edu.vn";
    private static final String LEGACY_STAFF_USER = "legacy_staff_r19_it";
    private static final String COUNTER_STAFF_USER = "counter_staff";
    private static final AtomicInteger UPLOAD_CALLS = new AtomicInteger(0);
    private static final AtomicInteger DESTROY_CALLS = new AtomicInteger(0);
    private static final AtomicReference<String> LAST_UPLOAD_BODY = new AtomicReference<>("");
    private static final AtomicReference<String> LAST_DESTROY_BODY = new AtomicReference<>("");
    private static final HttpServer FAKE_CLOUDINARY = startFakeCloudinaryServer();

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private StaffUserRepository staffUserRepository;

    @Autowired
    private AppUserRepository appUserRepository;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private PowerlinkSecurityProperties securityProperties;

    @Autowired
    private List<MailMessage> sentMails;

    @DynamicPropertySource
    static void registerFakeCloudinaryProperties(DynamicPropertyRegistry registry) {
        String baseUrl = "http://" + InetAddress.getLoopbackAddress().getHostAddress()
                + ":" + FAKE_CLOUDINARY.getAddress().getPort();
        registry.add("powerlink.cloudinary.cloud-name", () -> "it-cloud");
        registry.add("powerlink.cloudinary.api-key", () -> "it-key");
        registry.add("powerlink.cloudinary.api-secret", () -> "it-secret");
        registry.add("powerlink.cloudinary.upload-base-url", () -> baseUrl);
    }

    @AfterAll
    static void stopFakeCloudinary() {
        FAKE_CLOUDINARY.stop(0);
    }

    @AfterEach
    void cleanup() {
        sentMails.clear();
        UPLOAD_CALLS.set(0);
        DESTROY_CALLS.set(0);
        LAST_UPLOAD_BODY.set("");
        LAST_DESTROY_BODY.set("");
        jdbcTemplate.update(
                "DELETE FROM password_reset_tokens WHERE user_id IN "
                        + "(SELECT id FROM app_users WHERE username IN (?, ?, ?) OR email IN (?, ?))",
                TEST_STUDENT_CODE, PENDING_SETUP_STUDENT_CODE, LEGACY_STAFF_USER,
                TEST_STUDENT_EMAIL, PENDING_SETUP_EMAIL
        );
        jdbcTemplate.update(
                "DELETE FROM user_refresh_tokens WHERE user_id IN "
                        + "(SELECT id FROM app_users WHERE username IN (?, ?, ?) OR email IN (?, ?))",
                TEST_STUDENT_CODE, PENDING_SETUP_STUDENT_CODE, LEGACY_STAFF_USER,
                TEST_STUDENT_EMAIL, PENDING_SETUP_EMAIL
        );
        jdbcTemplate.update(
                "DELETE FROM app_users WHERE username IN (?, ?) OR email IN (?, ?)",
                TEST_STUDENT_CODE, PENDING_SETUP_STUDENT_CODE, TEST_STUDENT_EMAIL, PENDING_SETUP_EMAIL
        );
        jdbcTemplate.update("DELETE FROM staff_users WHERE username = ?", LEGACY_STAFF_USER);
        // Restore counter_staff & admin_hust bootstrap passwords and token_version.
        jdbcTemplate.update(
                "UPDATE app_users SET password_hash = ?, token_version = 1, updated_at = NOW() "
                        + "WHERE username = ?",
                passwordEncoder.encode(securityProperties.staffBootstrapPassword()),
                COUNTER_STAFF_USER
        );
        jdbcTemplate.update(
                "UPDATE staff_users SET password_hash = ? WHERE username = ?",
                passwordEncoder.encode(securityProperties.staffBootstrapPassword()),
                COUNTER_STAFF_USER
        );
        jdbcTemplate.update(
                "UPDATE app_users SET password_hash = ?, token_version = 1, updated_at = NOW() "
                        + "WHERE username = 'admin_hust'",
                passwordEncoder.encode(securityProperties.adminBootstrapPassword())
        );
        jdbcTemplate.update(
                "DELETE FROM user_refresh_tokens WHERE user_id IN "
                        + "(SELECT id FROM app_users WHERE username IN (?, 'admin_hust'))",
                COUNTER_STAFF_USER
        );
    }

    @Test
    void profilePatchValidatesDisplayNameEnforcesReadOnlyEmailAndManagesAvatarViaFakeCloudinary()
            throws IOException {
        restTestClient.get().uri("/api/v1/auth/providers")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.avatarUploadEnabled").isEqualTo(true);

        String accessToken = registerStudentAndReturnToken(TEST_STUDENT_CODE, TEST_STUDENT_EMAIL, "InitialPass@2026");

        // Unauthenticated PATCH /me and avatar upload -> 401.
        restTestClient.patch().uri("/api/v1/auth/me")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("displayName", "Blocked User"))
                .exchange()
                .expectStatus().isUnauthorized();

        // Attempt to mutate read-only email / studentCode / role -> 400 VALIDATION_ERROR.
        restTestClient.patch().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accessToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "displayName", "Valid Name",
                        "email", "attacker@sis.hust.edu.vn",
                        "studentCode", "20235768",
                        "role", "ADMIN"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR")
                .jsonPath("$.violations.length()").isEqualTo(3);

        // Control chars / too short displayName -> 400 VALIDATION_ERROR.
        restTestClient.patch().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accessToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("displayName", "A"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.patch().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accessToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("displayName", "Bad\u0007Name"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        // Valid displayName update trims, updates DB, and never alters email.
        restTestClient.patch().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accessToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("displayName", "  Nguyen Minh Tuan  "))
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.user.displayName").isEqualTo("Nguyen Minh Tuan")
                .jsonPath("$.user.email").isEqualTo(TEST_STUDENT_EMAIL);

        // Reject SVG disguised as PNG -> 400 VALIDATION_ERROR.
        MultiValueMap<String, Object> svgBody = multipartFileBody(
                "<svg xmlns=\"http://www.w3.org/2000/svg\"/>".getBytes(StandardCharsets.UTF_8), "bad.png");
        restTestClient.post().uri("/api/v1/auth/me/avatar")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accessToken)
                .contentType(MediaType.MULTIPART_FORM_DATA)
                .body(svgBody)
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        // Reject > 2MB -> 413 PAYLOAD_TOO_LARGE.
        byte[] oversized = new byte[2_097_153];
        MultiValueMap<String, Object> bigBody = multipartFileBody(oversized, "huge.png");
        restTestClient.post().uri("/api/v1/auth/me/avatar")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accessToken)
                .contentType(MediaType.MULTIPART_FORM_DATA)
                .body(bigBody)
                .exchange()
                .expectStatus().isEqualTo(413)
                .expectBody()
                .jsonPath("$.code").isEqualTo("PAYLOAD_TOO_LARGE");

        // Valid PNG upload -> fake Cloudinary, persists avatar_url & avatar_public_id, never exposes avatarPublicId.
        byte[] validPng = encodePng(64, 64);
        MultiValueMap<String, Object> pngBody = multipartFileBody(validPng, "avatar.png");
        EntityExchangeResult<byte[]> uploadRes = restTestClient.post().uri("/api/v1/auth/me/avatar")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accessToken)
                .contentType(MediaType.MULTIPART_FORM_DATA)
                .body(pngBody)
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.user.avatarUrl").value(v -> assertThat(String.valueOf(v))
                        .isEqualTo("https://res.cloudinary.com/it-cloud/image/upload/f_auto,q_auto/"
                                + "v1/powerlink/test/avatars/user_1.png"))
                .returnResult();

        JsonNode uploadJson = jsonMapper.readTree(uploadRes.getResponseBody());
        assertThat(uploadJson.get("user").has("avatarPublicId")).isFalse();
        assertThat(UPLOAD_CALLS.get()).isEqualTo(1);
        assertThat(LAST_UPLOAD_BODY.get())
                .contains("c_fill,g_auto,w_256,h_256")
                .doesNotContain("f_auto")
                .doesNotContain("it-secret");

        String storedPublicId = jdbcTemplate.queryForObject(
                "SELECT avatar_public_id FROM app_users WHERE username = ?",
                String.class,
                TEST_STUDENT_CODE
        );
        assertThat(storedPublicId).startsWith("powerlink/test/avatars/user_");

        // DELETE /api/v1/auth/me/avatar destroys remote asset and clears DB columns.
        restTestClient.delete().uri("/api/v1/auth/me/avatar")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + accessToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.avatarUrl").isEmpty();
        assertThat(DESTROY_CALLS.get()).isEqualTo(1);
        assertThat(LAST_DESTROY_BODY.get())
                .contains("powerlink%2Ftest%2Favatars%2Fuser_")
                .contains("signature=")
                .doesNotContain("it-secret");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT avatar_public_id FROM app_users WHERE username = ?",
                String.class,
                TEST_STUDENT_CODE
        )).isNull();
    }

    @Test
    void changePasswordCoversValidationRevocationConcurrencyMailPendingSetupStaffAdminAndLegacyStaff()
            throws InterruptedException {
        // 1. Register + verify via SMTP spy + login student, then create password_reset_token to verify invalidation.
        TestStudentAuthHelper.RegisteredStudentSession sessionOne = registerVerifyAndLoginViaMail(
                TEST_STUDENT_CODE,
                TEST_STUDENT_EMAIL,
                "Change Pass Student",
                "InitialPass@2026"
        );
        String sessionOneToken = sessionOne.accessToken();
        String sessionOneRefresh = sessionOne.refreshCookiePair()
                .substring((BearerAuthFilter.REFRESH_COOKIE_NAME + "=").length());

        // Login a second session so we can assert cross-session revocation.
        EntityExchangeResult<byte[]> loginTwoRes = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", TEST_STUDENT_CODE, "password", "InitialPass@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String sessionTwoToken = jsonMapper.readTree(loginTwoRes.getResponseBody()).get("token").asString();

        Long studentUserId = jdbcTemplate.queryForObject(
                "SELECT id FROM app_users WHERE username = ?", Long.class, TEST_STUDENT_CODE
        );
        jdbcTemplate.update(
                "INSERT INTO password_reset_tokens "
                        + "(user_id, token_hash, created_at, expires_at, attempts, max_attempts) "
                        + "VALUES (?, 'deadbeefhash', NOW(), NOW() + INTERVAL '15 minutes', 0, 5)",
                studentUserId
        );

        // Wrong current password -> 401 CURRENT_PASSWORD_INVALID.
        restTestClient.post().uri("/api/v1/auth/change-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + sessionOneToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("currentPassword", "WrongPass@2026", "newPassword", "RotatedPass#2026"))
                .exchange()
                .expectStatus().isUnauthorized()
                .expectBody()
                .jsonPath("$.code").isEqualTo("CURRENT_PASSWORD_INVALID");

        // Reuse -> 400 PASSWORD_REUSE.
        restTestClient.post().uri("/api/v1/auth/change-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + sessionOneToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("currentPassword", "InitialPass@2026", "newPassword", "InitialPass@2026"))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("PASSWORD_REUSE");

        // Weak / contains studentCode -> 400 PASSWORD_TOO_WEAK.
        restTestClient.post().uri("/api/v1/auth/change-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + sessionOneToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("currentPassword", "InitialPass@2026", "newPassword", "Pass" + TEST_STUDENT_CODE))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("PASSWORD_TOO_WEAK");

        // 2. Concurrency: 2 parallel change-password requests with the same old password -> 1 x 200, 1 x 401.
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        Executor raceExecutor = RaceExecutors.virtualThreadPerTask("change-password-race");
        CompletableFuture<Integer> req1 = CompletableFuture.supplyAsync(() ->
                executeChangePassword(sessionOneToken, "InitialPass@2026", "ConcurrentA#2026", ready, go),
                raceExecutor);
        CompletableFuture<Integer> req2 = CompletableFuture.supplyAsync(() ->
                executeChangePassword(sessionTwoToken, "InitialPass@2026", "ConcurrentB#2026", ready, go),
                raceExecutor);
        assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
        go.countDown();
        int status1 = req1.orTimeout(10, TimeUnit.SECONDS).join();
        int status2 = req2.orTimeout(10, TimeUnit.SECONDS).join();
        assertThat(List.of(status1, status2)).containsExactlyInAnyOrder(200, 401);

        // Old tokens (both access & refresh) and password_reset_tokens are revoked.
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + sessionOneToken)
                .exchange()
                .expectStatus().isUnauthorized();
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + sessionTwoToken)
                .exchange()
                .expectStatus().isUnauthorized();
        restTestClient.post().uri("/api/v1/auth/refresh")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("refreshToken", sessionOneRefresh))
                .exchange()
                .expectStatus().isUnauthorized();

        Integer remainingResetTokens = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL",
                Integer.class,
                studentUserId
        );
        assertThat(remainingResetTokens).isZero();

        // Mail notification was dispatched asynchronously on commit.
        long deadline = System.currentTimeMillis() + 3000L;
        while (sentMails.isEmpty() && System.currentTimeMillis() < deadline) {
            Thread.onSpinWait();
        }
        assertThat(sentMails).hasSize(1);
        assertThat(sentMails.getFirst().toEmail()).isEqualTo(TEST_STUDENT_EMAIL);

        // 3. LOCAL account pending initial password setup -> 409 PASSWORD_SETUP_REQUIRED, then setup-password.
        Instant setupNow = Instant.now();
        AppUserEntity pendingSetupUser = new AppUserEntity(
                PENDING_SETUP_STUDENT_CODE,
                StaffBootstrapInitializer.BOOTSTRAP_PENDING_HASH,
                TokenService.ROLE_STUDENT,
                "Pending Setup Student",
                PENDING_SETUP_STUDENT_CODE,
                null,
                true,
                setupNow,
                setupNow
        );
        pendingSetupUser.setEmail(PENDING_SETUP_EMAIL);
        pendingSetupUser.setEmailVerified(true);
        pendingSetupUser.setEmailVerifiedAt(setupNow);
        pendingSetupUser.setAuthProvider(AppUserEntity.PROVIDER_LOCAL);
        pendingSetupUser.setMustSetPassword(true);
        appUserRepository.saveAndFlush(pendingSetupUser);

        String pendingSetupToken = tokenService.issueAccessToken(
                appUserRepository.findAccountByUsername(PENDING_SETUP_STUDENT_CODE).orElseThrow()
        ).token();
        restTestClient.post().uri("/api/v1/auth/change-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + pendingSetupToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("currentPassword", "AnyPass@2026", "newPassword", "NewStrongPass@2026"))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("PASSWORD_SETUP_REQUIRED");

        restTestClient.post().uri("/api/v1/auth/setup-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + pendingSetupToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("newPassword", "InitialSetupPass@2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.authProvider").isEqualTo("LOCAL")
                .jsonPath("$.user.mustSetPassword").isEqualTo(false);

        // 4. Staff (app_users + staff_users sync) & Admin change-password succeed and rotate session.
        String staffToken = login(COUNTER_STAFF_USER, securityProperties.staffBootstrapPassword());
        EntityExchangeResult<byte[]> staffChanged = restTestClient.post().uri("/api/v1/auth/change-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + staffToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "currentPassword", securityProperties.staffBootstrapPassword(),
                        "newPassword", "StaffRotated#2026"
                ))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String newStaffToken = jsonMapper.readTree(staffChanged.getResponseBody()).get("token").asString();
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + newStaffToken)
                .exchange()
                .expectStatus().isOk();
        String syncedStaffHash = jdbcTemplate.queryForObject(
                "SELECT password_hash FROM staff_users WHERE username = ?",
                String.class,
                COUNTER_STAFF_USER
        );
        assertThat(passwordEncoder.matches("StaffRotated#2026", syncedStaffHash)).isTrue();

        String adminToken = login("admin_hust", securityProperties.adminBootstrapPassword());
        restTestClient.post().uri("/api/v1/auth/change-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "currentPassword", securityProperties.adminBootstrapPassword(),
                        "newPassword", "AdminRotated#2026"
                ))
                .exchange()
                .expectStatus().isOk();

        // 5. Legacy staff_users-only account works for change-password and returns 409 on PATCH /me.
        String legacyInitPw = "LegacyStaff#" + UUID.randomUUID();
        staffUserRepository.saveAndFlush(new StaffUserEntity(
                LEGACY_STAFF_USER, passwordEncoder.encode(legacyInitPw), "ROLE_STAFF", 1L, true
        ));
        EntityExchangeResult<byte[]> legacyLogin = restTestClient.post().uri("/api/v1/auth/staff-login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", LEGACY_STAFF_USER, "password", legacyInitPw))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String legacyToken = jsonMapper.readTree(legacyLogin.getResponseBody()).get("token").asString();
        restTestClient.patch().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + legacyToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("displayName", "Legacy Name"))
                .exchange()
                .expectStatus().isEqualTo(409)
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_STATE_TRANSITION");

        EntityExchangeResult<byte[]> legacyChanged = restTestClient.post().uri("/api/v1/auth/change-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + legacyToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("currentPassword", legacyInitPw, "newPassword", "LegacyRotated#2026"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String newLegacyToken = jsonMapper.readTree(legacyChanged.getResponseBody()).get("token").asString();
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + legacyToken)
                .exchange()
                .expectStatus().isUnauthorized();
        restTestClient.get().uri("/api/v1/auth/me")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + newLegacyToken)
                .exchange()
                .expectStatus().isOk();
    }

    private int executeChangePassword(
            String token,
            String currentPw,
            String newPw,
            CountDownLatch ready,
            CountDownLatch go
    ) {
        ready.countDown();
        try {
            if (!go.await(5, TimeUnit.SECONDS)) {
                throw new IllegalStateException("Timed out waiting for password change latch");
            }
        } catch (InterruptedException ex) {
            throw new IllegalStateException("Interrupted waiting for password change latch", ex);
        }
        return restTestClient.post().uri("/api/v1/auth/change-password")
                .header(HttpHeaders.AUTHORIZATION, BearerAuthFilter.BEARER_PREFIX + token)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("currentPassword", currentPw, "newPassword", newPw))
                .exchange()
                .returnResult(byte[].class)
                .getStatus()
                .value();
    }

    private String registerStudentAndReturnToken(String studentCode, String email, String password) {
        return registerVerifyAndLoginViaMail(
                studentCode,
                email,
                "Student " + studentCode,
                password
        ).accessToken();
    }

    private TestStudentAuthHelper.RegisteredStudentSession registerVerifyAndLoginViaMail(
            String studentCode,
            String email,
            String displayName,
            String password
    ) {
        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", studentCode,
                        "displayName", displayName,
                        "email", email,
                        "password", password
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.pendingVerification").isEqualTo(true)
                .jsonPath("$.deliveryMode").isEqualTo("smtp")
                .jsonPath("$.sandboxPreviewToken").isEmpty();

        String token = awaitVerificationTokenFromMail(email);
        sentMails.clear();

        restTestClient.post().uri("/api/v1/auth/verify-email")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", token))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.verified").isEqualTo(true);

        EntityExchangeResult<byte[]> loginRes = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", studentCode, "password", password))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.token").isNotEmpty()
                .returnResult();

        String accessToken = jsonMapper.readTree(loginRes.getResponseBody()).get("token").asString();
        List<String> setCookies = Objects.requireNonNull(
                loginRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE),
                "Missing Set-Cookie headers on login"
        );
        return new TestStudentAuthHelper.RegisteredStudentSession(
                accessToken,
                TestStudentAuthHelper.extractCookiePair(setCookies, BearerAuthFilter.SESSION_COOKIE_NAME),
                TestStudentAuthHelper.extractCookiePair(setCookies, BearerAuthFilter.REFRESH_COOKIE_NAME)
        );
    }

    private String awaitVerificationTokenFromMail(String email) {
        Pattern tokenPattern = Pattern.compile("token=([^\\s&]+)");
        long deadline = System.currentTimeMillis() + 5000L;
        while (System.currentTimeMillis() < deadline) {
            for (MailMessage mail : sentMails) {
                if (email.equalsIgnoreCase(mail.toEmail())) {
                    Matcher matcher = tokenPattern.matcher(mail.textBody());
                    if (matcher.find()) {
                        return matcher.group(1);
                    }
                }
            }
            Thread.onSpinWait();
        }
        throw new AssertionError("Timed out waiting for SMTP verification email for " + email);
    }

    private String login(String username, String password) {
        EntityExchangeResult<byte[]> res = restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", username, "password", password))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        return jsonMapper.readTree(res.getResponseBody()).get("token").asString();
    }

    private static MultiValueMap<String, Object> multipartFileBody(byte[] bytes, String filename) {
        LinkedMultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("file", new NamedByteArrayResource(bytes, filename));
        return body;
    }

    private static byte[] encodePng(int width, int height) throws IOException {
        BufferedImage img = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, "png", out);
        return out.toByteArray();
    }

    private static HttpServer startFakeCloudinaryServer() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            server.createContext("/it-cloud/image/upload", exchange -> {
                UPLOAD_CALLS.incrementAndGet();
                LAST_UPLOAD_BODY.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                byte[] resp = ("{\"secure_url\":\"https://res.cloudinary.com/it-cloud/image/upload/"
                        + "v1/powerlink/test/avatars/user_1.png\","
                        + "\"public_id\":\"powerlink/test/avatars/user_1\"}")
                        .getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, resp.length);
                exchange.getResponseBody().write(resp);
                exchange.close();
            });
            server.createContext("/it-cloud/image/destroy", exchange -> {
                DESTROY_CALLS.incrementAndGet();
                LAST_DESTROY_BODY.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                byte[] resp = "{\"result\":\"ok\"}".getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, resp.length);
                exchange.getResponseBody().write(resp);
                exchange.close();
            });
            server.start();
            return server;
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to start fake Cloudinary server", ex);
        }
    }

    private static final class NamedByteArrayResource extends ByteArrayResource {

        private final String filename;

        private NamedByteArrayResource(byte[] byteArray, String filename) {
            super(byteArray);
            this.filename = filename;
        }

        @Override
        public String getFilename() {
            return filename;
        }

        @Override
        public boolean equals(Object other) {
            if (this == other) {
                return true;
            }
            if (!(other instanceof NamedByteArrayResource that)) {
                return false;
            }
            return super.equals(other) && Objects.equals(filename, that.filename);
        }

        @Override
        public int hashCode() {
            return Objects.hash(super.hashCode(), filename);
        }
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class MailSpyConfig {

        @Bean
        List<MailMessage> sentMails() {
            return new CopyOnWriteArrayList<>();
        }

        @Bean
        @Primary
        MailSender spyMailSender(List<MailMessage> sentMails) {
            return sentMails::add;
        }
    }
}
