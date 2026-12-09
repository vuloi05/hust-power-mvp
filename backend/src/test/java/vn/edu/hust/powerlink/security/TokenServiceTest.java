package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Base64;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.config.PowerlinkSecurityProperties;

class TokenServiceTest {

    private static final Instant BASE_TIME = Instant.parse("2026-12-01T08:00:00Z");
    private static final ZoneId ICT_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final String TEST_SIGNING_INPUT = "unit-test-signing-key-material-32c";

    @Test
    void issuesAndVerifiesRfc7519JwtForStudentAndStaffDeterministically() {
        Clock fixedClock = Clock.fixed(BASE_TIME, ICT_ZONE);
        JsonMapper mapper = JsonMapper.builder().build();
        TokenService service = new TokenService(
                new PowerlinkSecurityProperties(TEST_SIGNING_INPUT, 240, 480, ""),
                fixedClock,
                mapper
        );

        TokenService.IssuedToken accountIssued = service.issueAccessToken(
                new TestAccountView(7L, "20225678", TokenService.ROLE_STUDENT, 1L)
        );
        String[] parts = accountIssued.token().split("\\.");
        assertThat(parts).hasSize(3);
        JsonNode header = mapper.readTree(Base64.getUrlDecoder().decode(parts[0]));
        JsonNode claims = mapper.readTree(Base64.getUrlDecoder().decode(parts[1]));
        assertThat(header.get("alg").asString()).isEqualTo("HS256");
        assertThat(header.get("typ").asString()).isEqualTo("JWT");
        assertThat(claims.get("iss").asString()).isEqualTo("hust-power");
        assertThat(claims.get("sub").asString()).isEqualTo("20225678");
        assertThat(claims.get("type").asString()).isEqualTo("access");
        assertThat(claims.get("ver").asLong()).isEqualTo(1L);
        assertThat(claims.get("am").asString()).isEqualTo(TokenService.AUTH_METHOD_ACCOUNT);

        Optional<TokenService.VerifiedToken> accountVerified = service.verify(accountIssued.token());
        assertThat(accountVerified).isPresent();
        assertThat(accountVerified.get().subject()).isEqualTo("20225678");
        assertThat(accountVerified.get().role()).isEqualTo(TokenService.ROLE_STUDENT);
        assertThat(accountVerified.get().counterCode()).isNull();
        assertThat(accountVerified.get().authMethod()).isEqualTo(TokenService.AUTH_METHOD_ACCOUNT);
        assertThat(accountVerified.get().expiresAt()).isEqualTo(BASE_TIME.plusSeconds(15 * 60L));

        String legacyForged = TestJwtHelper.forgeLegacyStudentSessionJwt(service, fixedClock, mapper, "20225678");
        Optional<TokenService.VerifiedToken> legacyVerified = service.verify(legacyForged);
        assertThat(legacyVerified).isPresent();
        assertThat(legacyVerified.get().authMethod()).isEqualTo(TokenService.AUTH_METHOD_STUDENT_SESSION);

        TokenService.IssuedToken staffIssued = service.issueStaffToken("counter_staff", "D9-T1");
        Optional<TokenService.VerifiedToken> staffVerified = service.verify(staffIssued.token());
        assertThat(staffVerified).isPresent();
        assertThat(staffVerified.get().subject()).isEqualTo("counter_staff");
        assertThat(staffVerified.get().role()).isEqualTo(TokenService.ROLE_STAFF);
        assertThat(staffVerified.get().counterCode()).isEqualTo("D9-T1");
        assertThat(staffVerified.get().authMethod()).isEqualTo(TokenService.AUTH_METHOD_ACCOUNT);
    }

    @Test
    void rejectsTamperedExpiredAlgNoneAndMalformedTokensWithoutSleep() {
        Clock issueClock = Clock.fixed(BASE_TIME, ICT_ZONE);
        JsonMapper mapper = JsonMapper.builder().build();
        PowerlinkSecurityProperties props =
                new PowerlinkSecurityProperties(TEST_SIGNING_INPUT, 5, 10, "");

        TokenService issuer = new TokenService(props, issueClock, mapper);
        TokenService.IssuedToken issued = issuer.issueAccessToken(
                new TestAccountView(7L, "20225678", TokenService.ROLE_STUDENT, 1L)
        );

        String tampered = issued.token().substring(0, issued.token().length() - 2) + "AA";
        assertThat(issuer.verify(tampered)).isEmpty();
        assertThat(issuer.verify(null)).isEmpty();
        assertThat(issuer.verify("not-a-token")).isEmpty();
        assertThat(issuer.verify("a.b.c")).isEmpty();
        assertThat(issuer.verify("!!!.???")).isEmpty();
        assertThat(issuer.verify("legacyPayload.legacySignature")).isEmpty();

        String algNoneHeader = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("{\"alg\":\"none\",\"typ\":\"JWT\"}".getBytes(StandardCharsets.UTF_8));
        String[] issuedParts = issued.token().split("\\.");
        assertThat(issuer.verify(algNoneHeader + "." + issuedParts[1] + ".")).isEmpty();
        assertThat(issuer.verify(algNoneHeader + "." + issuedParts[1] + "." + issuedParts[2])).isEmpty();

        Clock expiredClock = Clock.fixed(BASE_TIME.plusSeconds(16 * 60L), ICT_ZONE);
        TokenService verifierAfterExpiry = new TokenService(props, expiredClock, mapper);
        assertThat(verifierAfterExpiry.verify(issued.token())).isEmpty();
    }

    @Test
    void supportsEphemeralSecureRandomKeyFallbackWhenSecretBlank() {
        Clock fixedClock = Clock.fixed(BASE_TIME, ICT_ZONE);
        JsonMapper mapper = JsonMapper.builder().build();
        TokenService serviceA = new TokenService(
                new PowerlinkSecurityProperties("", 60, 60, ""),
                fixedClock,
                mapper
        );
        TokenService serviceB = new TokenService(
                new PowerlinkSecurityProperties("", 60, 60, ""),
                fixedClock,
                mapper
        );

        TokenService.IssuedToken token = serviceA.issueAccessToken(
                new TestAccountView(7L, "20225678", TokenService.ROLE_STUDENT, 1L)
        );
        assertThat(serviceA.verify(token.token())).isPresent();
        assertThat(serviceB.verify(token.token())).isEmpty();
    }

    @Test
    void rejectsProdStartupWhenAuthSecretMissingOrTooShort() {
        Clock fixedClock = Clock.fixed(BASE_TIME, ICT_ZONE);
        JsonMapper mapper = JsonMapper.builder().build();
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");

        assertThatThrownBy(() -> new TokenService(
                new PowerlinkSecurityProperties("", 60, 60, ""),
                fixedClock,
                mapper,
                prodEnv
        )).isInstanceOf(IllegalStateException.class);

        assertThatThrownBy(() -> new TokenService(
                new PowerlinkSecurityProperties("too-short-secret", 60, 60, ""),
                fixedClock,
                mapper,
                prodEnv
        )).isInstanceOf(IllegalStateException.class);

        TokenService validProdService = new TokenService(
                new PowerlinkSecurityProperties("0123456789abcdef0123456789abcdef", 60, 60, ""),
                fixedClock,
                mapper,
                prodEnv
        );
        assertThat(validProdService.verify(validProdService.issueAccessToken(
                new TestAccountView(8L, "20235768", TokenService.ROLE_STUDENT, 1L)
        ).token())).isPresent();
    }

    @Test
    void issuesAdminTokensAndRevokesTokensOnLogout() {
        Clock fixedClock = Clock.fixed(BASE_TIME, ICT_ZONE);
        TokenService service = new TokenService(
                new PowerlinkSecurityProperties(TEST_SIGNING_INPUT, 240, 480, ""),
                fixedClock,
                JsonMapper.builder().build()
        );

        TokenService.IssuedToken adminIssued = service.issueAdminToken("admin_hust", "Hust Power Admin");
        Optional<TokenService.VerifiedToken> adminVerified = service.verify(adminIssued.token());
        assertThat(adminVerified).isPresent();
        assertThat(adminVerified.get().subject()).isEqualTo("admin_hust");
        assertThat(adminVerified.get().role()).isEqualTo(TokenService.ROLE_ADMIN);
        assertThat(adminVerified.get().displayName()).isEqualTo("Hust Power Admin");
        assertThat(adminVerified.get().jti()).isNotBlank();

        service.revoke(adminIssued.token());
        assertThat(service.verify(adminIssued.token())).isEmpty();
    }

    @Test
    void revokesAllPriorTokensForUserDeterministicallyAndSeparatesAccessFromRefresh() {
        Clock fixedClock = Clock.fixed(BASE_TIME, ICT_ZONE);
        TokenService service = new TokenService(
                new PowerlinkSecurityProperties(TEST_SIGNING_INPUT, 240, 480, ""),
                fixedClock,
                JsonMapper.builder().build()
        );

        TokenService.IssuedToken tokenBeforeReset = service.issueStaffToken("staff_reset", "D9-T1");
        TokenService.IssuedToken otherUserToken = service.issueStaffToken("staff_other", "TC-T1");
        assertThat(service.verify(tokenBeforeReset.token())).isPresent();
        assertThat(service.verify(otherUserToken.token())).isPresent();

        service.revokeAllForUser("staff_reset");
        assertThat(service.verify(tokenBeforeReset.token())).isEmpty();
        assertThat(service.verify(otherUserToken.token())).isPresent();

        TokenService.IssuedToken tokenAfterReset = service.issueStaffToken("staff_reset", "D9-T1");
        assertThat(service.verify(tokenAfterReset.token())).isPresent();

        AppUserAccountView mockView = new TestAccountView(7L, "20235768", TokenService.ROLE_STUDENT, 2L);
        TokenService.IssuedToken refresh = service.issueRefreshToken(mockView);
        assertThat(service.verify(refresh.token())).isEmpty();
        assertThat(service.verifyRefreshToken(refresh.token())).isPresent();
        assertThat(service.verifyRefreshToken(tokenAfterReset.token())).isEmpty();
    }

    @Test
    void rejectsPaddedBase64UrlSegmentsPerRfc7515AndSupportsExplicitTokenVersion() {
        Clock fixedClock = Clock.fixed(BASE_TIME, ICT_ZONE);
        JsonMapper mapper = JsonMapper.builder().build();
        TokenService service = new TokenService(
                new PowerlinkSecurityProperties(TEST_SIGNING_INPUT, 240, 480, ""),
                fixedClock,
                mapper
        );

        TokenService.IssuedToken studentV3 = service.issueAccessToken(
                new TestAccountView(9L, "20235768", TokenService.ROLE_STUDENT, 3L)
        );
        Optional<TokenService.VerifiedToken> verifiedStudent = service.verify(studentV3.token());
        assertThat(verifiedStudent).isPresent();
        assertThat(verifiedStudent.get().tokenVersion()).isEqualTo(3L);

        TokenService.IssuedToken staffV4 = service.issueStaffToken("staff_d9", "D9-T1", 4L);
        Optional<TokenService.VerifiedToken> verifiedStaff = service.verify(staffV4.token());
        assertThat(verifiedStaff).isPresent();
        assertThat(verifiedStaff.get().tokenVersion()).isEqualTo(4L);

        String[] parts = studentV3.token().split("\\.");
        byte[] rawSig = Base64.getUrlDecoder().decode(parts[2]);
        String paddedSig = Base64.getUrlEncoder().encodeToString(rawSig);
        assertThat(paddedSig).endsWith("=");
        assertThat(service.verify(parts[0] + "." + parts[1] + "." + paddedSig)).isEmpty();
        assertThat(service.verify(parts[0] + "=." + parts[1] + "." + parts[2])).isEmpty();
        assertThat(service.verify(parts[0] + "." + parts[1] + "=." + parts[2])).isEmpty();

        String hmacSig = service.signHmacPayload("state|nonce|12345");
        assertThat(service.verifyHmacPayload("state|nonce|12345", hmacSig)).isTrue();
        assertThat(service.verifyHmacPayload("state|nonce|12345", hmacSig + "=")).isFalse();
    }

    private record TestAccountView(
            Long id,
            String username,
            String role,
            long tokenVersion
    ) implements AppUserAccountView {
        @Override
        public Long getId() {
            return id;
        }

        @Override
        public String getUsername() {
            return username;
        }

        @Override
        public String getPasswordHash() {
            return null;
        }

        @Override
        public String getRole() {
            return role;
        }

        @Override
        public String getDisplayName() {
            return "Test User";
        }

        @Override
        public String getStudentCode() {
            return username;
        }

        @Override
        public String getEmail() {
            return "test@sis.hust.edu.vn";
        }

        @Override
        public boolean isEmailVerified() {
            return true;
        }

        @Override
        public String getAuthProvider() {
            return AppUserEntity.PROVIDER_LOCAL;
        }

        @Override
        public boolean isMustSetPassword() {
            return false;
        }

        @Override
        public long getTokenVersion() {
            return tokenVersion;
        }

        @Override
        public Long getAssignedCounterId() {
            return null;
        }

        @Override
        public String getCounterCode() {
            return null;
        }

        @Override
        public String getAvatarUrl() {
            return null;
        }

        @Override
        public boolean isEnabled() {
            return true;
        }
    }
}
