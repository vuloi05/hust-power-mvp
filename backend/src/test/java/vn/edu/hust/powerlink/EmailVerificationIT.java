package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.ExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;
import vn.edu.hust.powerlink.support.TestStudentAuthHelper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@TestPropertySource(properties = {
    "powerlink.rate-limit.enabled=true",
    "powerlink.rate-limit.email-verification-capacity=2",
    "powerlink.rate-limit.email-verification-refill-tokens=2",
    "powerlink.rate-limit.email-verification-refill-seconds=60",
    "powerlink.rate-limit.auth-capacity=200",
    "powerlink.rate-limit.auth-refill-tokens=200",
    "powerlink.rate-limit.password-reset-capacity=200",
    "powerlink.rate-limit.password-reset-refill-tokens=200",
    "powerlink.rate-limit.write-capacity=200",
    "powerlink.rate-limit.write-refill-tokens=200",
    "powerlink.rate-limit.read-capacity=200",
    "powerlink.rate-limit.read-refill-tokens=200"
})
@Import(PostgresTestcontainersConfig.class)
class EmailVerificationIT {

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JsonMapper jsonMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @AfterEach
    void cleanUpTestStudents() {
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "20237%");
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "20137%");
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "20239%");
    }

    @Test
    void registerVerifyLoginAndRejectGetVerifyAndReusedToken() {
        String code = "20237101";
        String email = code + "@sis.hust.edu.vn";
        String password = "VerifyPass@2026";

        ExchangeResult registerRes = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", code,
                        "displayName", "Nguyen Van Verify",
                        "email", email,
                        "password", password
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.pendingVerification").isEqualTo(true)
                .jsonPath("$.studentCode").isEqualTo(code)
                .jsonPath("$.token").doesNotExist()
                .returnResult();

        assertThat(registerRes.getResponseHeaders().get(HttpHeaders.SET_COOKIE)).isNullOrEmpty();

        JsonNode registerJson = jsonMapper.readTree(
                new String(registerRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        );
        String verificationToken = registerJson.path("sandboxPreviewToken").asString();
        assertThat(verificationToken).isNotBlank();
        assertThat(registerJson.path("emailMasked").asString()).contains("@sis.hust.edu.vn");

        // Token must be stored only as SHA-256 hash.
        String expectedHash = TokenService.sha256Hex(verificationToken);
        Integer hashRows = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM email_verification_tokens WHERE token_hash = ? AND used_at IS NULL",
                Integer.class,
                expectedHash
        );
        assertThat(hashRows).isEqualTo(1);

        // Unverified student cannot log in (403 EMAIL_NOT_VERIFIED).
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", code, "password", password))
                .exchange()
                .expectStatus().isForbidden()
                .expectBody()
                .jsonPath("$.code").isEqualTo("EMAIL_NOT_VERIFIED");

        // GET /api/v1/auth/verify-email must NEVER verify the account (scanner-safe).
        restTestClient.get().uri("/api/v1/auth/verify-email?token=" + verificationToken)
                .exchange()
                .expectStatus().is4xxClientError();

        Boolean verifiedAfterGet = jdbcTemplate.queryForObject(
                "SELECT email_verified FROM app_users WHERE student_code = ?",
                Boolean.class,
                code
        );
        assertThat(verifiedAfterGet).isFalse();

        // POST /api/v1/auth/verify-email activates the account.
        restTestClient.post().uri("/api/v1/auth/verify-email")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", verificationToken))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.verified").isEqualTo(true);

        // Reusing the same token must fail with 400 EMAIL_VERIFICATION_INVALID.
        restTestClient.post().uri("/api/v1/auth/verify-email")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", verificationToken))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("EMAIL_VERIFICATION_INVALID");

        // Now login issues JWT + session/refresh cookies.
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", email, "password", password))
                .exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.SET_COOKIE)
                .expectBody()
                .jsonPath("$.token").isNotEmpty()
                .jsonPath("$.user.studentCode").isEqualTo(code);

        Boolean verifiedInDb = jdbcTemplate.queryForObject(
                "SELECT email_verified FROM app_users WHERE student_code = ?",
                Boolean.class,
                code
        );
        assertThat(verifiedInDb).isTrue();
    }

    @Test
    void expiredTokenReturns400EmailVerificationInvalid() {
        String code = "20237102";
        ExchangeResult registerRes = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", code,
                        "displayName", "Expired Token User",
                        "email", code + "@sis.hust.edu.vn",
                        "password", "ExpiredPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult();

        String rawToken = jsonMapper.readTree(
                new String(registerRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).path("sandboxPreviewToken").asString();

        Instant now = Instant.now();
        jdbcTemplate.update(
                "UPDATE email_verification_tokens SET created_at = ?, expires_at = ? WHERE token_hash = ?",
                Timestamp.from(now.minusSeconds(25L * 3600L)),
                Timestamp.from(now.minusSeconds(3600L)),
                TokenService.sha256Hex(rawToken)
        );

        restTestClient.post().uri("/api/v1/auth/verify-email")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", rawToken))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("EMAIL_VERIFICATION_INVALID");
    }

    @Test
    void resendVerificationIsNonEnumeratingInvalidatesOldTokenAndEnforces429() {
        String unverifiedCode = "20237103";
        ExchangeResult reg1 = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", unverifiedCode,
                        "displayName", "Resend Student",
                        "email", unverifiedCode + "@sis.hust.edu.vn",
                        "password", "ResendPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult();
        String firstToken = jsonMapper.readTree(
                new String(reg1.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).path("sandboxPreviewToken").asString();

        String verifiedCode = "20237104";
        TestStudentAuthHelper.registerVerifyAndLoginStudent(
                restTestClient,
                jsonMapper,
                verifiedCode,
                verifiedCode + "@sis.hust.edu.vn",
                "Already Verified",
                "VerifiedPass@2026"
        );

        // Unknown, verified, and unverified all return 200 with identical accepted + message.
        ExchangeResult unknownRes = restTestClient.post().uri("/api/v1/auth/resend-verification")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", "20237999@sis.hust.edu.vn"))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.accepted").isEqualTo(true)
                .jsonPath("$.sandboxPreviewToken").isEmpty()
                .returnResult();

        ExchangeResult verifiedRes = restTestClient.post().uri("/api/v1/auth/resend-verification")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", verifiedCode))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.accepted").isEqualTo(true)
                .jsonPath("$.sandboxPreviewToken").isEmpty()
                .returnResult();

        ExchangeResult resend1 = restTestClient.post().uri("/api/v1/auth/resend-verification")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", unverifiedCode))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.accepted").isEqualTo(true)
                .returnResult();

        String unknownMsg = jsonMapper.readTree(
                new String(unknownRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).path("message").asString();
        String verifiedMsg = jsonMapper.readTree(
                new String(verifiedRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).path("message").asString();
        JsonNode resendJson = jsonMapper.readTree(
                new String(resend1.getResponseBodyContent(), StandardCharsets.UTF_8)
        );
        assertThat(verifiedMsg).isEqualTo(unknownMsg);
        assertThat(resendJson.path("message").asString()).isEqualTo(unknownMsg);
        String secondToken = resendJson.path("sandboxPreviewToken").asString();
        assertThat(secondToken).isNotBlank().isNotEqualTo(firstToken);

        // Old token was invalidated; only the latest token succeeds.
        restTestClient.post().uri("/api/v1/auth/verify-email")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", firstToken))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("EMAIL_VERIFICATION_INVALID");

        // Second resend within capacity (2) succeeds; third hits 429 RATE_LIMIT_EXCEEDED.
        ExchangeResult resend2 = restTestClient.post().uri("/api/v1/auth/resend-verification")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", unverifiedCode))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        String thirdToken = jsonMapper.readTree(
                new String(resend2.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).path("sandboxPreviewToken").asString();

        restTestClient.post().uri("/api/v1/auth/resend-verification")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("identifier", unverifiedCode))
                .exchange()
                .expectStatus().isEqualTo(HttpStatus.TOO_MANY_REQUESTS)
                .expectHeader().value(HttpHeaders.RETRY_AFTER,
                        v -> assertThat(Long.parseLong(v)).isGreaterThanOrEqualTo(1L))
                .expectBody()
                .jsonPath("$.code").isEqualTo("RATE_LIMIT_EXCEEDED");

        // Latest token activates the account cleanly.
        restTestClient.post().uri("/api/v1/auth/verify-email")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", thirdToken))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.verified").isEqualTo(true);
    }

    @Test
    void registerIsNonEnumeratingAcrossExistingVerifiedActivePendingAndEmailCollision() {
        String enExpectedMsg =
                "If this is a new account, check your school email to verify it before signing in.";
        String viExpectedMsg =
                "Nếu đây là tài khoản mới, vui lòng kiểm tra email trường để xác minh trước khi đăng nhập.";
        String jaExpectedMsg =
                "新規アカウントの場合は、サインイン前に大学メールを確認して認証を完了してください。";

        // 1. New registration returns 201 with 7-key uniform shape and non-null sandboxPreviewToken.
        String verifiedCode = "20237171";
        String verifiedEmail = "an.nv237171@sis.hust.edu.vn";
        String originalPass = "NonEnumPass@2026";
        ExchangeResult newRegRes = restTestClient.post().uri("/api/v1/auth/register")
                .header(HttpHeaders.ACCEPT_LANGUAGE, "en")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", verifiedCode,
                        "displayName", "Nguyen Van An",
                        "email", verifiedEmail,
                        "password", originalPass
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.pendingVerification").isEqualTo(true)
                .jsonPath("$.studentCode").isEqualTo(verifiedCode)
                .jsonPath("$.emailMasked").isNotEmpty()
                .jsonPath("$.deliveryMode").isEqualTo("sandbox")
                .jsonPath("$.expiresInHours").isEqualTo(24)
                .jsonPath("$.message").isEqualTo(enExpectedMsg)
                .returnResult();

        JsonNode newRegJson = jsonMapper.readTree(
                new String(newRegRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        );
        assertThat(newRegJson.propertyNames()).containsExactlyInAnyOrder(
                "pendingVerification",
                "studentCode",
                "emailMasked",
                "deliveryMode",
                "sandboxPreviewToken",
                "expiresInHours",
                "message"
        );
        String verifyToken = newRegJson.path("sandboxPreviewToken").asString();
        assertThat(verifyToken).isNotBlank();

        restTestClient.post().uri("/api/v1/auth/verify-email")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", verifyToken))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.verified").isEqualTo(true);

        // 2. Re-registering existing verified studentCode returns 201 (NOT 409) with sandboxPreviewToken=null.
        ExchangeResult dupCodeRes = restTestClient.post().uri("/api/v1/auth/register")
                .header(HttpHeaders.ACCEPT_LANGUAGE, "en")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", verifiedCode,
                        "displayName", "Attacker Overwrite",
                        "email", verifiedEmail,
                        "password", "AttackerPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.pendingVerification").isEqualTo(true)
                .jsonPath("$.studentCode").isEqualTo(verifiedCode)
                .jsonPath("$.deliveryMode").isEqualTo("sandbox")
                .jsonPath("$.expiresInHours").isEqualTo(24)
                .jsonPath("$.message").isEqualTo(enExpectedMsg)
                .returnResult();

        JsonNode dupCodeJson = jsonMapper.readTree(
                new String(dupCodeRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        );
        assertThat(dupCodeJson.propertyNames()).containsExactlyInAnyOrder(
                "pendingVerification",
                "studentCode",
                "emailMasked",
                "deliveryMode",
                "sandboxPreviewToken",
                "expiresInHours",
                "message"
        );
        assertThat(dupCodeJson.get("sandboxPreviewToken").isNull()).isTrue();

        // Original verified account password/displayName must remain intact.
        restTestClient.post().uri("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", verifiedCode, "password", originalPass))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.user.displayName").isEqualTo("Nguyen Van An");

        // 3. Existing verified email with different matching studentCode returns 201 (vi) & does not create row.
        String sharedCode = "20237172";
        String sharedEmail = "shared_237172_137172@sis.hust.edu.vn";
        TestStudentAuthHelper.registerVerifyAndLoginStudent(
                restTestClient,
                jsonMapper,
                sharedCode,
                sharedEmail,
                "Shared Email Owner",
                "SharedOwner@2026"
        );

        ExchangeResult dupEmailRes = restTestClient.post().uri("/api/v1/auth/register")
                .header(HttpHeaders.ACCEPT_LANGUAGE, "vi")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "20137172",
                        "displayName", "Collision Code",
                        "email", sharedEmail,
                        "password", "CollisionPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.pendingVerification").isEqualTo(true)
                .jsonPath("$.studentCode").isEqualTo("20137172")
                .jsonPath("$.message").isEqualTo(viExpectedMsg)
                .returnResult();
        assertThat(jsonMapper.readTree(
                new String(dupEmailRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).get("sandboxPreviewToken").isNull()).isTrue();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE student_code = '20137172'",
                Integer.class
        )).isZero();

        // Existing verified studentCode with different matching email returns 201 (ja) & leaves DB email untouched.
        ExchangeResult dupCodeDiffEmailRes = restTestClient.post().uri("/api/v1/auth/register")
                .header(HttpHeaders.ACCEPT_LANGUAGE, "ja")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", sharedCode,
                        "displayName", "Different Email Attempt",
                        "email", "alt.237172@sis.hust.edu.vn",
                        "password", "OtherPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.message").isEqualTo(jaExpectedMsg)
                .returnResult();
        assertThat(jsonMapper.readTree(
                new String(dupCodeDiffEmailRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).get("sandboxPreviewToken").isNull()).isTrue();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT email FROM app_users WHERE student_code = ?",
                String.class,
                sharedCode
        )).isEqualTo(sharedEmail);

        // 4. Existing active-pending account returns 201 with sandboxPreviewToken=null and preserves original token.
        String pendingCode = "20237173";
        String pendingEmail = "binh.lt237173@sis.hust.edu.vn";
        ExchangeResult firstPendingRes = restTestClient.post().uri("/api/v1/auth/register")
                .header(HttpHeaders.ACCEPT_LANGUAGE, "en")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", pendingCode,
                        "displayName", "Pending Original",
                        "email", pendingEmail,
                        "password", "PendingPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .returnResult();
        String activePendingToken = jsonMapper.readTree(
                new String(firstPendingRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).path("sandboxPreviewToken").asString();
        assertThat(activePendingToken).isNotBlank();

        ExchangeResult secondPendingRes = restTestClient.post().uri("/api/v1/auth/register")
                .header(HttpHeaders.ACCEPT_LANGUAGE, "en")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", pendingCode,
                        "displayName", "Pending Duplicate",
                        "email", pendingEmail,
                        "password", "OtherPendingPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.pendingVerification").isEqualTo(true)
                .jsonPath("$.studentCode").isEqualTo(pendingCode)
                .jsonPath("$.message").isEqualTo(enExpectedMsg)
                .returnResult();
        assertThat(jsonMapper.readTree(
                new String(secondPendingRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).get("sandboxPreviewToken").isNull()).isTrue();

        // Original active verification token was NOT overwritten and still verifies the account.
        restTestClient.post().uri("/api/v1/auth/verify-email")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", activePendingToken))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.verified").isEqualTo(true);
    }

    @Test
    void registerRejectsEmailStudentCodeMismatchAndPlusTagSpoofWhileAllowingDisambiguation() {
        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "20239988",
                        "displayName", "Mismatch Student",
                        "email", "wrongname@sis.hust.edu.vn",
                        "password", "MismatchPass@2026"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.code").isEqualTo("EMAIL_STUDENT_CODE_MISMATCH");

        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "20239988",
                        "displayName", "Plus Tag Spoof",
                        "email", "attacker+239988@sis.hust.edu.vn",
                        "password", "MismatchPass@2026"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("EMAIL_STUDENT_CODE_MISMATCH");

        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "20239988",
                        "displayName", "Wrong Digits",
                        "email", "an.nv239989@sis.hust.edu.vn",
                        "password", "MismatchPass@2026"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("EMAIL_STUDENT_CODE_MISMATCH");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE student_code = '20239988'",
                Integer.class
        )).isZero();

        ExchangeResult disambigRes = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "20239988",
                        "displayName", "Disambiguation Student",
                        "email", "an.nv2399881@sis.hust.edu.vn",
                        "password", "ValidDisambig@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.pendingVerification").isEqualTo(true)
                .jsonPath("$.studentCode").isEqualTo("20239988")
                .returnResult();
        assertThat(jsonMapper.readTree(
                new String(disambigRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).path("sandboxPreviewToken").asString()).isNotBlank();

        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "20239987",
                        "displayName", "Numeric Prefix Student",
                        "email", "20239987@sis.hust.edu.vn",
                        "password", "ValidNumeric@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.pendingVerification").isEqualTo(true)
                .jsonPath("$.studentCode").isEqualTo("20239987");
    }

    @Test
    void rejectsNonHustDomainAndInvalidStudentCode() {
        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "20237105",
                        "displayName", "Wrong Domain",
                        "email", "20237105@gmail.com",
                        "password", "DomainPass@2026"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("INVALID_HUST_EMAIL_DOMAIN");

        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "19991234",
                        "displayName", "Invalid Mssv",
                        "email", "19991234@sis.hust.edu.vn",
                        "password", "MssvPass@2026"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", "20237106",
                        "displayName", "Weak Password Student",
                        "email", "weak.237106@sis.hust.edu.vn",
                        "password", "12345678"
                ))
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("PASSWORD_TOO_WEAK")
                .jsonPath("$.violations[0].field").isEqualTo("password");
    }

    @Test
    void staleUnverifiedTakeoverHandlesActiveConflictCrossCollisionAndRace()
            throws InterruptedException, ExecutionException, TimeoutException {
        String codeA = "20237151";
        String emailA = codeA + "@sis.hust.edu.vn";
        String codeB = "20137151";
        String emailB = "shared_237151_137151@sis.hust.edu.vn";

        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", codeA,
                        "displayName", "Stale A",
                        "email", emailA,
                        "password", "StalePassA@2026"
                ))
                .exchange()
                .expectStatus().isCreated();

        restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", codeB,
                        "displayName", "Stale B",
                        "email", emailB,
                        "password", "StalePassB@2026"
                ))
                .exchange()
                .expectStatus().isCreated();

        // While A/B still have active verification tokens, takeover with codeA + emailB returns uniform 201
        // with sandboxPreviewToken=null and leaves both active pending rows untouched.
        ExchangeResult activeConflictRes = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", codeA,
                        "displayName", "Blocked Takeover",
                        "email", emailB,
                        "password", "TakeoverPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.pendingVerification").isEqualTo(true)
                .jsonPath("$.studentCode").isEqualTo(codeA)
                .returnResult();
        assertThat(jsonMapper.readTree(
                new String(activeConflictRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).get("sandboxPreviewToken").isNull()).isTrue();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT display_name FROM app_users WHERE student_code = ?",
                String.class,
                codeA
        )).isEqualTo("Stale A");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE student_code IN (?, ?)",
                Integer.class,
                codeA,
                codeB
        )).isEqualTo(2);

        // Expire all verification tokens for A and B -> cross-collision stale takeover succeeds atomically.
        Instant now = Instant.now();
        jdbcTemplate.update(
                "UPDATE email_verification_tokens SET created_at = ?, expires_at = ? "
                        + "WHERE user_id IN (SELECT id FROM app_users WHERE student_code IN (?, ?))",
                Timestamp.from(now.minusSeconds(25L * 3600L)),
                Timestamp.from(now.minusSeconds(3600L)),
                codeA,
                codeB
        );

        ExchangeResult takeoverRes = restTestClient.post().uri("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "studentCode", codeA,
                        "displayName", "Clean Takeover",
                        "email", emailB,
                        "password", "TakeoverPass@2026"
                ))
                .exchange()
                .expectStatus().isCreated()
                .expectBody()
                .jsonPath("$.pendingVerification").isEqualTo(true)
                .jsonPath("$.studentCode").isEqualTo(codeA)
                .returnResult();
        assertThat(jsonMapper.readTree(
                new String(takeoverRes.getResponseBodyContent(), StandardCharsets.UTF_8)
        ).path("sandboxPreviewToken").asString()).isNotBlank();

        Integer remainingB = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE student_code = ?",
                Integer.class,
                codeB
        );
        assertThat(remainingB).isZero();

        // Concurrent registration race on same studentCode/email returns uniform 201 for all threads,
        // with at most 1 non-null sandboxPreviewToken winner and all losers receiving null token.
        String raceCode = "20237160";
        String raceEmail = raceCode + "@sis.hust.edu.vn";
        int threads = 8;
        List<RaceResult> raceResults = runConcurrentRegistrations(raceCode, raceEmail, threads);
        assertThat(raceResults).hasSize(threads)
                .allMatch(result -> result.status() == HttpStatus.CREATED.value());
        long winners = raceResults.stream()
                .filter(result -> result.sandboxPreviewToken() != null && !result.sandboxPreviewToken().isBlank())
                .count();
        long losers = raceResults.stream()
                .filter(result -> result.sandboxPreviewToken() == null)
                .count();
        assertThat(winners).isEqualTo(1L);
        assertThat(losers).isEqualTo(threads - 1L);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM app_users WHERE student_code = ?",
                Integer.class,
                raceCode
        )).isEqualTo(1);
    }

    private List<RaceResult> runConcurrentRegistrations(String code, String email, int threads)
            throws InterruptedException, ExecutionException, TimeoutException {
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<CompletableFuture<RaceResult>> futures = new ArrayList<>();
        Executor raceExecutor = RaceExecutors.virtualThreadPerTask("register-race");
        for (int i = 0; i < threads; i++) {
            final int index = i;
            futures.add(CompletableFuture.supplyAsync(() -> {
                ready.countDown();
                try {
                    if (!start.await(10, TimeUnit.SECONDS)) {
                        throw new IllegalStateException("Timed out waiting to start race");
                    }
                } catch (InterruptedException ex) {
                    throw new IllegalStateException("Interrupted waiting to start race", ex);
                }
                ExchangeResult res = restTestClient.post().uri("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(Map.of(
                                "studentCode", code,
                                "displayName", "Racer " + index,
                                "email", email,
                                "password", "RacePass@2026"
                        ))
                        .exchange()
                        .expectBody()
                        .returnResult();
                String token = null;
                byte[] body = res.getResponseBodyContent();
                if (body != null && body.length > 0) {
                    JsonNode tokenNode = jsonMapper.readTree(
                            new String(body, StandardCharsets.UTF_8)
                    ).get("sandboxPreviewToken");
                    if (tokenNode != null && !tokenNode.isNull()) {
                        token = tokenNode.asString();
                    }
                }
                return new RaceResult(res.getStatus().value(), token);
            }, raceExecutor));
        }
        assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
        start.countDown();
        List<RaceResult> results = new ArrayList<>(threads);
        for (CompletableFuture<RaceResult> future : futures) {
            results.add(future.get(20, TimeUnit.SECONDS));
        }
        return results;
    }

    private record RaceResult(int status, String sandboxPreviewToken) {
    }
}
