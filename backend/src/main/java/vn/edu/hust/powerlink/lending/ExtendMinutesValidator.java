package vn.edu.hust.powerlink.lending;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

public class ExtendMinutesValidator implements ConstraintValidator<ValidExtendMinutes, Integer> {

    private static final int EXTEND_30_MINUTES = 30;
    private static final int EXTEND_60_MINUTES = 60;

    @Override
    public boolean isValid(Integer value, ConstraintValidatorContext context) {
        return value == null || value == EXTEND_30_MINUTES || value == EXTEND_60_MINUTES;
    }
}
