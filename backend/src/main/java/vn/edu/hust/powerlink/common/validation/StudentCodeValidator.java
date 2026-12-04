package vn.edu.hust.powerlink.common.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import java.util.regex.Pattern;

public class StudentCodeValidator implements ConstraintValidator<StudentCode, String> {

    public static final String STUDENT_CODE_REGEX = "^(20[1-3][0-9]{5}|[A-Za-z0-9_-]{6,20})$";
    private static final Pattern STUDENT_CODE_PATTERN = Pattern.compile(STUDENT_CODE_REGEX);

    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
        return value == null || isValidFormat(value);
    }

    public static boolean isValidFormat(String value) {
        return value != null && !value.isBlank() && STUDENT_CODE_PATTERN.matcher(value).matches();
    }
}
