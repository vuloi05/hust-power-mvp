package vn.edu.hust.powerlink.topology;

import com.fasterxml.jackson.annotation.JsonInclude;

public record ShiftInfoResponse(
        long id,
        String code,
        String nameVi,
        String nameEn,
        String nameJa,
        String startTime,
        String endTime,
        boolean active,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String nextShiftCode
) {
}
