package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import vn.edu.hust.powerlink.common.exception.BadRequestException;

class StudentCodeEmailMatcherTest {

    @Test
    void acceptsStandardDisambiguationAndNumericHustEmailFormats() {
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "anh.nm235768@sis.hust.edu.vn", "20235768")).isTrue();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "an.nv2357681@sis.hust.edu.vn", "20235768")).isTrue();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "20235768@sis.hust.edu.vn", "20235768")).isTrue();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "  ANH.NM235768@SIS.HUST.EDU.VN ", " 20235768 ")).isTrue();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "lan.nth171234@sis.hust.edu.vn", "20171234")).isTrue();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "minh.nq301234@sis.hust.edu.vn", "20301234")).isTrue();
    }

    @Test
    void rejectsPlusTagSpoofingMismatchedDigitsAndMalformedInputs() {
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "attacker+235768@sis.hust.edu.vn", "20235768")).isFalse();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "foo+bar235768@sis.hust.edu.vn", "20235768")).isFalse();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "wrongname@sis.hust.edu.vn", "20235768")).isFalse();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "anh.nm235769@sis.hust.edu.vn", "20235768")).isFalse();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "19991234@sis.hust.edu.vn", "19991234")).isFalse();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "20401234@sis.hust.edu.vn", "20401234")).isFalse();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "235768@sis.hust.edu.vn", "235768")).isFalse();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                null, "20235768")).isFalse();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "anh.nm235768@sis.hust.edu.vn", null)).isFalse();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "noatsign", "20235768")).isFalse();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "a@b@sis.hust.edu.vn", "20235768")).isFalse();
        assertThat(StudentCodeEmailMatcher.isEmailLocalPartMatchingStudentCode(
                "@sis.hust.edu.vn", "20235768")).isFalse();
    }

    @Test
    void mismatchExceptionCarriesExpectedCodeSlugAndFieldViolation() {
        BadRequestException emailEx = StudentCodeEmailMatcher.mismatchException("email");
        assertThat(emailEx.getCode()).isEqualTo("EMAIL_STUDENT_CODE_MISMATCH");
        assertThat(emailEx.getTypeSlug()).isEqualTo("email-student-code-mismatch");
        assertThat(emailEx.getViolations()).hasSize(1);
        assertThat(emailEx.getViolations().getFirst().field()).isEqualTo("email");

        BadRequestException codeEx = StudentCodeEmailMatcher.mismatchException("studentCode");
        assertThat(codeEx.getCode()).isEqualTo("EMAIL_STUDENT_CODE_MISMATCH");
        assertThat(codeEx.getViolations().getFirst().field()).isEqualTo("studentCode");
    }
}
