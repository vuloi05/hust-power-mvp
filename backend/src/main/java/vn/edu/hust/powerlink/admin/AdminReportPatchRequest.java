package vn.edu.hust.powerlink.admin;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import vn.edu.hust.powerlink.outlet.ReportTriageStatus;

public record AdminReportPatchRequest(
        @NotNull ReportTriageStatus status,
        DeskStatusAction deskStatusAction,
        @Size(max = 500) String resolutionNote
) {
}
