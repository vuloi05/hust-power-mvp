package vn.edu.hust.powerlink.outlet;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import vn.edu.hust.powerlink.common.validation.StudentCode;

public record DeskReportRequest(
        @StudentCode String studentCode,
        @NotNull ReportableDeskStatus reportedStatus,
        @Size(max = 500) String note
) {
}
