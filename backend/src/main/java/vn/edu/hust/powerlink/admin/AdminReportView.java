package vn.edu.hust.powerlink.admin;

import java.time.Instant;
import vn.edu.hust.powerlink.outlet.DeskStatus;
import vn.edu.hust.powerlink.outlet.ReportTriageStatus;
import vn.edu.hust.powerlink.outlet.ReportableDeskStatus;

public record AdminReportView(
        long id,
        long deskId,
        String deskCode,
        String roomCode,
        String buildingCode,
        String studentCode,
        ReportableDeskStatus reportedStatus,
        DeskStatus currentDeskStatus,
        boolean deskHasOutlet,
        String note,
        ReportTriageStatus status,
        Instant createdAt,
        Instant resolvedAt,
        String resolvedBy,
        String resolutionNote
) {
}
