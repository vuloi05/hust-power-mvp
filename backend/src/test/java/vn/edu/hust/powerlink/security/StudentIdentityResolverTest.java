package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;

class StudentIdentityResolverTest {

    private final StudentIdentityResolver resolver = new StudentIdentityResolver();

    @Test
    void resolvesValidHeaderAndDemoQrCodes() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.addHeader("X-Student-Code", "20225678");
        assertThat(resolver.resolveCallerStudentCode(req, null)).isEqualTo("20225678");

        MockHttpServletRequest qrReq = new MockHttpServletRequest();
        qrReq.addHeader("X-Student-Code", "DEMO_QR_01");
        assertThat(resolver.resolveCallerStudentCode(qrReq, null)).isEqualTo("DEMO_QR_01");
    }

    @Test
    void rejectsMissingOrMalformedStudentHeaderWithBadRequest() {
        MockHttpServletRequest missing = new MockHttpServletRequest();
        assertThatThrownBy(() -> resolver.resolveCallerStudentCode(missing, null))
                .isInstanceOf(BadRequestException.class);

        MockHttpServletRequest malformed = new MockHttpServletRequest();
        malformed.addHeader("X-Student-Code", "bad!");
        assertThatThrownBy(() -> resolver.resolveCallerStudentCode(malformed, null))
                .isInstanceOf(BadRequestException.class);
    }

    @Test
    void enforcesIdorScopeAgainstHeaderAndBearerStudentToken() {
        Authentication studentAuth = new UsernamePasswordAuthenticationToken(
                new StudentPrincipal("20225678"),
                null,
                List.of(new SimpleGrantedAuthority(TokenService.ROLE_STUDENT))
        );

        MockHttpServletRequest matching = new MockHttpServletRequest();
        assertThat(resolver.assertStudentScope(matching, studentAuth, "20225678"))
                .isEqualTo("20225678");

        MockHttpServletRequest mismatchedHeader = new MockHttpServletRequest();
        mismatchedHeader.addHeader("X-Student-Code", "20229999");
        assertThatThrownBy(() -> resolver.resolveCallerStudentCode(mismatchedHeader, studentAuth))
                .isInstanceOf(ForbiddenScopeException.class);

        assertThatThrownBy(() -> resolver.assertStudentScope(matching, studentAuth, "20229999"))
                .isInstanceOf(ForbiddenScopeException.class);
    }

    @Test
    void rejectsStaffPrincipalOnStudentRoutesWithForbiddenScope() {
        Authentication staffAuth = new UsernamePasswordAuthenticationToken(
                new StaffPrincipal("counter_staff", TokenService.ROLE_STAFF, "D9-T1"),
                null,
                List.of(new SimpleGrantedAuthority(TokenService.ROLE_STAFF))
        );

        MockHttpServletRequest reqWithStudentHeader = new MockHttpServletRequest();
        reqWithStudentHeader.addHeader(StudentIdentityResolver.STUDENT_CODE_HEADER, "20225678");

        assertThatThrownBy(() -> resolver.resolveCallerStudentCode(reqWithStudentHeader, staffAuth))
                .isInstanceOf(ForbiddenScopeException.class);
        assertThatThrownBy(() -> resolver.assertStudentScope(reqWithStudentHeader, staffAuth, "20225678"))
                .isInstanceOf(ForbiddenScopeException.class);
    }

    @Test
    void derivesPrincipalStudentCodeWhenBodyOmitsStudentCodeAndAllowsAdminProxy() {
        Authentication studentAuth = new UsernamePasswordAuthenticationToken(
                new StudentPrincipal("20235768"),
                null,
                List.of(new SimpleGrantedAuthority(TokenService.ROLE_STUDENT))
        );
        MockHttpServletRequest cleanReq = new MockHttpServletRequest();
        assertThat(resolver.assertStudentScope(cleanReq, studentAuth, null)).isEqualTo("20235768");
        assertThatThrownBy(() -> resolver.assertStudentScope(cleanReq, studentAuth, ""))
                .isInstanceOf(BadRequestException.class);

        Authentication adminAuth = new UsernamePasswordAuthenticationToken(
                new AdminPrincipal("admin_hust", TokenService.ROLE_ADMIN, "Hust Power Admin"),
                null,
                List.of(new SimpleGrantedAuthority(TokenService.ROLE_ADMIN))
        );
        assertThat(resolver.assertStudentScope(cleanReq, adminAuth, "20235768")).isEqualTo("20235768");
        assertThat(resolver.assertStudentScope(cleanReq, adminAuth, null)).isEqualTo("admin_hust");
    }
}
