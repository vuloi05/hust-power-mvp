package vn.edu.hust.powerlink.security;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.ForbiddenScopeException;
import vn.edu.hust.powerlink.common.validation.StudentCodeValidator;

@Component
public class StudentIdentityResolver {

    public static final String STUDENT_CODE_HEADER = "X-Student-Code";
    private static final String HEADER_INVALID_MSG = "must match HUST student code format";
    private static final String ADMIN_FALLBACK_CODE = "ADMIN_PROXY";

    public String resolveCallerStudentCode(
            HttpServletRequest request,
            Authentication authentication
    ) {
        rejectStaffImpersonation(authentication);
        String headerCode = request == null ? null : request.getHeader(STUDENT_CODE_HEADER);

        if (authentication != null
                && authentication.isAuthenticated()
                && authentication.getPrincipal() instanceof AdminPrincipal admin) {
            if (headerCode != null && !headerCode.isBlank()) {
                validateHeaderFormat(headerCode);
                return headerCode;
            }
            if (StudentCodeValidator.isValidFormat(admin.username())) {
                return admin.username();
            }
            return ADMIN_FALLBACK_CODE;
        }

        String tokenCode = extractTokenStudentCode(authentication);
        if (tokenCode != null) {
            if (headerCode != null && !headerCode.isBlank()) {
                validateHeaderFormat(headerCode);
                if (!headerCode.equals(tokenCode)) {
                    throw new ForbiddenScopeException(
                            "X-Student-Code header does not match authenticated student token."
                    );
                }
            }
            return tokenCode;
        }

        // Unauthenticated HTTP requests are blocked by SecurityConfig; header fallback remains for unit tests.
        if (headerCode == null || headerCode.isBlank()) {
            throw new BadRequestException(
                    "Missing X-Student-Code header.",
                    List.of(new FieldViolation(STUDENT_CODE_HEADER, "required header is missing"))
            );
        }
        validateHeaderFormat(headerCode);
        return headerCode;
    }

    public String assertStudentScope(
            HttpServletRequest request,
            Authentication authentication,
            String targetStudentCode
    ) {
        rejectStaffImpersonation(authentication);
        if (isAdminPrincipal(authentication)) {
            if (targetStudentCode == null) {
                return resolveCallerStudentCode(request, authentication);
            }
            validateTargetStudentCode(targetStudentCode);
            String headerCode = request == null ? null : request.getHeader(STUDENT_CODE_HEADER);
            if (headerCode != null && !headerCode.isBlank()) {
                validateHeaderFormat(headerCode);
                if (!headerCode.equals(targetStudentCode)) {
                    throw new ForbiddenScopeException(
                            "X-Student-Code header does not match target studentCode."
                    );
                }
            }
            return targetStudentCode;
        }

        if (targetStudentCode == null) {
            String tokenCode = extractTokenStudentCode(authentication);
            if (tokenCode != null) {
                return resolveCallerStudentCode(request, authentication);
            }
            throw new BadRequestException(
                    "Invalid studentCode.",
                    List.of(new FieldViolation("studentCode", HEADER_INVALID_MSG))
            );
        }

        validateTargetStudentCode(targetStudentCode);
        String callerCode = resolveCallerStudentCode(request, authentication);
        if (!callerCode.equals(targetStudentCode)) {
            throw new ForbiddenScopeException(
                    "Requested studentCode does not match caller student identity."
            );
        }
        return callerCode;
    }

    private void validateTargetStudentCode(String targetStudentCode) {
        if (!StudentCodeValidator.isValidFormat(targetStudentCode)) {
            throw new BadRequestException(
                    "Invalid studentCode.",
                    List.of(new FieldViolation("studentCode", HEADER_INVALID_MSG))
            );
        }
    }

    private void validateHeaderFormat(String headerCode) {
        if (!StudentCodeValidator.isValidFormat(headerCode)) {
            throw new BadRequestException(
                    "Malformed X-Student-Code header.",
                    List.of(new FieldViolation(STUDENT_CODE_HEADER, HEADER_INVALID_MSG))
            );
        }
    }

    private void rejectStaffImpersonation(Authentication authentication) {
        if (authentication != null && authentication.getPrincipal() instanceof StaffPrincipal) {
            throw new ForbiddenScopeException(
                    "Staff credentials cannot be used to act on student routes."
            );
        }
    }

    private boolean isAdminPrincipal(Authentication authentication) {
        return authentication != null
                && authentication.isAuthenticated()
                && authentication.getPrincipal() instanceof AdminPrincipal;
    }

    private String extractTokenStudentCode(Authentication authentication) {
        if (authentication != null
                && authentication.isAuthenticated()
                && authentication.getPrincipal() instanceof StudentPrincipal student) {
            return student.studentCode();
        }
        return null;
    }
}
