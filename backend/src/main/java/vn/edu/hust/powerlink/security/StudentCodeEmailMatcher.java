package vn.edu.hust.powerlink.security;

import java.util.List;
import java.util.Locale;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.validation.HustStudentCodeValidator;

public final class StudentCodeEmailMatcher {

    public static final String CODE_EMAIL_STUDENT_CODE_MISMATCH = "EMAIL_STUDENT_CODE_MISMATCH";
    public static final String SLUG_EMAIL_STUDENT_CODE_MISMATCH = "email-student-code-mismatch";
    private static final int COHORT_PREFIX_LENGTH = 2;
    private static final String MSG_MISMATCH =
            "Email local part must contain the last 6 digits of studentCode.";
    private static final String VIOLATION_MISMATCH =
            "email local part must contain the last 6 digits of studentCode";

    private StudentCodeEmailMatcher() {
    }

    public static boolean isEmailLocalPartMatchingStudentCode(String email, String studentCode) {
        if (email == null || studentCode == null) {
            return false;
        }
        String normalizedCode = studentCode.trim();
        if (!HustStudentCodeValidator.isValidFormat(normalizedCode)) {
            return false;
        }
        String normalizedEmail = email.trim();
        int atIndex = normalizedEmail.indexOf('@');
        if (atIndex <= 0
                || atIndex >= normalizedEmail.length() - 1
                || normalizedEmail.indexOf('@', atIndex + 1) >= 0) {
            return false;
        }
        String localPart = normalizedEmail.substring(0, atIndex).trim().toLowerCase(Locale.ROOT);
        int plusIndex = localPart.indexOf('+');
        // Strip Exchange Online +tag subaddressing so attacker+235768@... cannot spoof another student.
        String baseLocalPart = plusIndex >= 0 ? localPart.substring(0, plusIndex) : localPart;
        String lastSix = normalizedCode.substring(COHORT_PREFIX_LENGTH);
        return baseLocalPart.contains(lastSix);
    }

    public static BadRequestException mismatchException(String fieldName) {
        return new BadRequestException(
                CODE_EMAIL_STUDENT_CODE_MISMATCH,
                SLUG_EMAIL_STUDENT_CODE_MISMATCH,
                MSG_MISMATCH,
                List.of(new FieldViolation(fieldName, VIOLATION_MISMATCH))
        );
    }
}
