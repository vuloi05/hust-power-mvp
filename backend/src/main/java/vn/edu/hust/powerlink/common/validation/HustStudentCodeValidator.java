package vn.edu.hust.powerlink.common.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import java.util.regex.Pattern;

public class HustStudentCodeValidator implements ConstraintValidator<HustStudentCode, String> {

    // Regular undergraduate HUST student codes follow YYYYXXXX for active cohorts (2010-2039).
    public static final String HUST_STUDENT_CODE_REGEX = "^20[1-3][0-9]{5}$";
    private static final Pattern HUST_STUDENT_CODE_PATTERN = Pattern.compile(HUST_STUDENT_CODE_REGEX);

    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
        return value == null || isValidFormat(value);
    }

    public static boolean isValidFormat(String value) {
        return value != null && !value.isBlank() && HUST_STUDENT_CODE_PATTERN.matcher(value).matches();
    }
}
