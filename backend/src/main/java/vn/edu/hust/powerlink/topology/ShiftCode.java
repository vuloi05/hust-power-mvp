package vn.edu.hust.powerlink.topology;

import java.util.List;
import java.util.Locale;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;

public enum ShiftCode {
    CA_1,
    CA_2,
    CA_3,
    CA_4,
    SELF_STUDY;

    public static ShiftCode fromCode(String rawCode) {
        if (rawCode == null || rawCode.isBlank()) {
            throw new BadRequestException(
                    "Invalid shiftCode.",
                    List.of(new FieldViolation("shiftCode", "must be one of CA_1, CA_2, CA_3, CA_4, SELF_STUDY"))
            );
        }
        String normalized = rawCode.trim().toUpperCase(Locale.ROOT);
        for (ShiftCode candidate : values()) {
            if (candidate.name().equals(normalized)) {
                return candidate;
            }
        }
        throw new BadRequestException(
                "Invalid shiftCode.",
                List.of(new FieldViolation("shiftCode", "must be one of CA_1, CA_2, CA_3, CA_4, SELF_STUDY"))
        );
    }
}
