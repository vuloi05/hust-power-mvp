package vn.edu.hust.powerlink.admin;

import java.util.List;

public record AdminReportsResponse(List<AdminReportView> reports) {

    public AdminReportsResponse {
        reports = reports == null ? List.of() : List.copyOf(reports);
    }
}
