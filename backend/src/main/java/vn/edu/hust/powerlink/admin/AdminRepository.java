package vn.edu.hust.powerlink.admin;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import vn.edu.hust.powerlink.common.util.JdbcTimeConverters;
import vn.edu.hust.powerlink.outlet.DeskStatus;
import vn.edu.hust.powerlink.outlet.ReportTriageStatus;
import vn.edu.hust.powerlink.outlet.ReportableDeskStatus;
import vn.edu.hust.powerlink.topology.BuildingArchitecturalCueRegistry;

@Repository
public class AdminRepository {

    private static final String PARAM_ID = "id";
    private static final String PARAM_CODE = "code";
    private static final String PARAM_STATUS = "status";
    private static final String PARAM_NOW = "now";
    private static final String ROLE_PREFIX = "ROLE_";

    private static final String OVERVIEW_SQL = """
            WITH buildings_agg AS (
                SELECT COUNT(*) AS total_buildings,
                       COUNT(*) FILTER (WHERE powerlink_enabled = TRUE) AS enabled_buildings
                FROM buildings
            ),
            desks_agg AS (
                SELECT COUNT(*) AS total_desks,
                       COUNT(*) FILTER (WHERE has_outlet = TRUE) AS desks_with_outlets,
                       COALESCE(SUM(total_ports), 0) AS total_outlet_ports,
                       COALESCE(SUM(CASE
                           WHEN has_outlet = TRUE AND status IN ('AVAILABLE', 'IN_USE')
                           THEN free_ports ELSE 0 END), 0) AS free_outlet_ports,
                       COUNT(*) FILTER (WHERE status = 'MAINTENANCE') AS maintenance_desks_count
                FROM desks
            ),
            counters_agg AS (
                SELECT COALESCE(SUM(total_batteries), 0) AS total_batteries,
                       COALESCE(SUM(available_batteries), 0) AS available_batteries,
                       COALESCE(SUM(total_extension_cords), 0) AS total_extension_cords,
                       COALESCE(SUM(available_extension_cords), 0) AS available_extension_cords
                FROM lending_counters
            ),
            loans_agg AS (
                SELECT COUNT(*) AS active_loans,
                       COUNT(*) FILTER (WHERE status = 'OVERDUE') AS overdue_loans
                FROM power_loans
                WHERE status IN ('ACTIVE', 'OVERDUE')
            ),
            sessions_agg AS (
                SELECT COUNT(*) AS active_desk_sessions
                FROM desk_sessions
                WHERE status = 'ACTIVE'
            ),
            holds_agg AS (
                SELECT COUNT(*) AS active_holds
                FROM power_holds
                WHERE status = 'HELD'
            ),
            reports_agg AS (
                SELECT COUNT(*) AS open_reports_count
                FROM desk_reports
                WHERE status = 'OPEN'
            )
            SELECT ba.total_buildings,
                   ba.enabled_buildings,
                   da.total_desks,
                   da.desks_with_outlets,
                   da.total_outlet_ports,
                   da.free_outlet_ports,
                   da.maintenance_desks_count,
                   sa.active_desk_sessions,
                   ha.active_holds,
                   la.active_loans,
                   la.overdue_loans,
                   ra.open_reports_count,
                   ca.total_batteries,
                   ca.available_batteries,
                   ca.total_extension_cords,
                   ca.available_extension_cords
            FROM buildings_agg ba
            CROSS JOIN desks_agg da
            CROSS JOIN counters_agg ca
            CROSS JOIN loans_agg la
            CROSS JOIN sessions_agg sa
            CROSS JOIN holds_agg ha
            CROSS JOIN reports_agg ra
            """;

    private static final String BUILDINGS_SELECT_SQL = """
            SELECT b.id,
                   b.code,
                   b.name_vi,
                   b.name_en,
                   b.name_ja,
                   b.zone,
                   b.powerlink_enabled,
                   b.floor_count AS floors,
                   b.architectural_cues,
                   COALESCE(ds.total_desks, 0) AS total_desks,
                   COALESCE(ds.free_ports, 0) AS free_ports,
                   COALESCE(ds.total_ports, 0) AS total_ports,
                   COALESCE(cs.nearby_counters_count, 0) AS nearby_counters_count
            FROM buildings b
            LEFT JOIN (
                SELECT r.building_id,
                       COUNT(d.id) AS total_desks,
                       COALESCE(SUM(CASE
                           WHEN d.has_outlet = TRUE AND d.status IN ('AVAILABLE', 'IN_USE')
                           THEN d.free_ports ELSE 0 END), 0) AS free_ports,
                       COALESCE(SUM(d.total_ports), 0) AS total_ports
                FROM rooms r
                JOIN desks d ON d.room_id = r.id
                GROUP BY r.building_id
            ) ds ON ds.building_id = b.id
            LEFT JOIN (
                SELECT lc.building_id,
                       COUNT(*) AS nearby_counters_count
                FROM lending_counters lc
                GROUP BY lc.building_id
            ) cs ON cs.building_id = b.id
            """;

    private static final String REPORTS_SELECT_SQL = """
            SELECT dr.id,
                   dr.desk_id,
                   d.desk_code,
                   r.code AS room_code,
                   b.code AS building_code,
                   dr.student_code,
                   dr.reported_status,
                   d.status AS current_desk_status,
                   d.has_outlet AS desk_has_outlet,
                   dr.note,
                   dr.status,
                   dr.created_at,
                   dr.resolved_at,
                   dr.resolved_by,
                   dr.resolution_note
            FROM desk_reports dr
            JOIN desks d ON d.id = dr.desk_id
            JOIN rooms r ON r.id = d.room_id
            JOIN buildings b ON b.id = r.building_id
            """;

    private final JdbcClient jdbcClient;
    private final NamedParameterJdbcTemplate jdbcTemplate;

    public AdminRepository(JdbcClient jdbcClient, NamedParameterJdbcTemplate jdbcTemplate) {
        this.jdbcClient = jdbcClient;
        this.jdbcTemplate = jdbcTemplate;
    }

    public OverviewMetrics findOverviewMetrics() {
        return jdbcClient.sql(OVERVIEW_SQL)
                .query((rs, _) -> new OverviewMetrics(
                        rs.getLong("total_buildings"),
                        rs.getLong("enabled_buildings"),
                        rs.getLong("total_desks"),
                        rs.getLong("desks_with_outlets"),
                        rs.getLong("total_outlet_ports"),
                        rs.getLong("free_outlet_ports"),
                        rs.getLong("maintenance_desks_count"),
                        rs.getLong("active_desk_sessions"),
                        rs.getLong("active_holds"),
                        rs.getLong("active_loans"),
                        rs.getLong("overdue_loans"),
                        rs.getLong("open_reports_count"),
                        rs.getInt("total_batteries"),
                        rs.getInt("available_batteries"),
                        rs.getInt("total_extension_cords"),
                        rs.getInt("available_extension_cords")
                ))
                .single();
    }

    public List<AdminBuildingView> findBuildings() {
        String sql = BUILDINGS_SELECT_SQL + " ORDER BY b.powerlink_enabled DESC, b.id ASC";
        return jdbcClient.sql(sql)
                .query((rs, _) -> mapBuildingView(rs))
                .list();
    }

    public Optional<AdminBuildingView> findBuildingByCode(String code) {
        String sql = BUILDINGS_SELECT_SQL + " WHERE UPPER(b.code) = :code";
        return jdbcClient.sql(sql)
                .param(PARAM_CODE, code)
                .query((rs, _) -> mapBuildingView(rs))
                .optional();
    }

    public int updateBuilding(String buildingCode, AdminBuildingPatchRequest request) {
        StringBuilder sql = new StringBuilder("UPDATE buildings SET ");
        Map<String, Object> params = new ConcurrentHashMap<>();
        params.put(PARAM_CODE, buildingCode);
        boolean first = true;

        if (request.powerLinkEnabled() != null) {
            sql.append("powerlink_enabled = :powerLinkEnabled");
            params.put("powerLinkEnabled", request.powerLinkEnabled());
            first = false;
        }
        if (request.nameVi() != null) {
            if (!first) {
                sql.append(", ");
            }
            sql.append("name_vi = :nameVi");
            params.put("nameVi", request.nameVi().trim());
            first = false;
        }
        if (request.nameEn() != null) {
            if (!first) {
                sql.append(", ");
            }
            sql.append("name_en = :nameEn");
            params.put("nameEn", request.nameEn().trim());
            first = false;
        }
        if (request.nameJa() != null) {
            if (!first) {
                sql.append(", ");
            }
            sql.append("name_ja = :nameJa");
            params.put("nameJa", request.nameJa().trim());
            first = false;
        }
        if (request.architecturalCues() != null) {
            if (!first) {
                sql.append(", ");
            }
            sql.append("architectural_cues = :architecturalCues");
            params.put("architecturalCues", request.architecturalCues().trim());
        }
        sql.append(" WHERE UPPER(code) = :code");
        return jdbcTemplate.update(sql.toString(), params);
    }

    public List<AdminUserView> findAllUsers() {
        String sql = """
                SELECT au.id,
                       au.username,
                       au.role,
                       au.display_name,
                       au.student_code,
                       au.email,
                       au.assigned_counter_id,
                       lc.code AS counter_code,
                       au.auth_provider,
                       au.must_set_password,
                       au.enabled,
                       au.created_at,
                       au.avatar_url
                FROM app_users au
                LEFT JOIN lending_counters lc ON lc.id = au.assigned_counter_id
                ORDER BY au.id ASC
                """;
        return jdbcClient.sql(sql)
                .query((rs, _) -> mapUserView(rs))
                .list();
    }

    public Optional<AdminUserView> findUserViewById(long id) {
        String sql = """
                SELECT au.id,
                       au.username,
                       au.role,
                       au.display_name,
                       au.student_code,
                       au.email,
                       au.assigned_counter_id,
                       lc.code AS counter_code,
                       au.auth_provider,
                       au.must_set_password,
                       au.enabled,
                       au.created_at,
                       au.avatar_url
                FROM app_users au
                LEFT JOIN lending_counters lc ON lc.id = au.assigned_counter_id
                WHERE au.id = :id
                """;
        return jdbcClient.sql(sql)
                .param(PARAM_ID, id)
                .query((rs, _) -> mapUserView(rs))
                .optional();
    }

    public Optional<Long> findCounterIdByCode(String counterCode) {
        return jdbcClient.sql("SELECT id FROM lending_counters WHERE UPPER(code) = :code")
                .param(PARAM_CODE, counterCode)
                .query(Long.class)
                .optional();
    }

    public List<LockedUserRoleRow> lockTargetAndActiveAdminsForUpdate(long targetUserId) {
        // Lock both target user and all active admins in ascending ID order in a single statement to prevent deadlocks.
        String sql = """
                SELECT id, role, enabled
                FROM app_users
                WHERE id = :id
                   OR (role = 'ROLE_ADMIN' AND enabled = TRUE)
                ORDER BY id ASC
                FOR UPDATE
                """;
        return jdbcClient.sql(sql)
                .param(PARAM_ID, targetUserId)
                .query((rs, _) -> new LockedUserRoleRow(
                        rs.getLong(PARAM_ID),
                        rs.getString("role"),
                        rs.getBoolean("enabled")
                ))
                .list();
    }

    public boolean counterExists(long counterId) {
        Integer count = jdbcClient.sql("SELECT COUNT(*) FROM lending_counters WHERE id = :id")
                .param(PARAM_ID, counterId)
                .query(Integer.class)
                .single();
        return count > 0;
    }

    public List<AdminReportView> findReports(ReportTriageStatus statusFilter) {
        if (statusFilter != null) {
            String sql = REPORTS_SELECT_SQL
                    + " WHERE dr.status = :status ORDER BY dr.created_at DESC, dr.id DESC";
            return jdbcClient.sql(sql)
                    .param(PARAM_STATUS, statusFilter.name())
                    .query((rs, _) -> mapReportView(rs))
                    .list();
        }
        String sql = REPORTS_SELECT_SQL
                + " ORDER BY (dr.status = 'OPEN') DESC, dr.created_at DESC, dr.id DESC";
        return jdbcClient.sql(sql)
                .query((rs, _) -> mapReportView(rs))
                .list();
    }

    public Optional<AdminReportView> findReportViewById(long reportId) {
        String sql = REPORTS_SELECT_SQL + " WHERE dr.id = :id";
        return jdbcClient.sql(sql)
                .param(PARAM_ID, reportId)
                .query((rs, _) -> mapReportView(rs))
                .optional();
    }

    public Optional<Long> findReportTargetDeskId(long reportId) {
        return jdbcClient.sql("SELECT desk_id FROM desk_reports WHERE id = :id")
                .param(PARAM_ID, reportId)
                .query(Long.class)
                .optional();
    }

    public Optional<LockedReportRow> lockReportForUpdate(long reportId) {
        String sql = "SELECT id, desk_id, status, reported_status FROM desk_reports WHERE id = :id FOR UPDATE";
        return jdbcClient.sql(sql)
                .param(PARAM_ID, reportId)
                .query((rs, _) -> new LockedReportRow(
                        rs.getLong(PARAM_ID),
                        rs.getLong("desk_id"),
                        ReportTriageStatus.valueOf(rs.getString(PARAM_STATUS)),
                        ReportableDeskStatus.valueOf(rs.getString("reported_status"))
                ))
                .optional();
    }

    public void updateReportTriage(
            long reportId,
            ReportTriageStatus status,
            Instant resolvedAt,
            String resolvedBy,
            String resolutionNote
    ) {
        String sql = """
                UPDATE desk_reports
                SET status = :status,
                    consensus_active = FALSE,
                    resolved_at = :resolvedAt,
                    resolved_by = :resolvedBy,
                    resolution_note = :resolutionNote
                WHERE id = :id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_ID, reportId)
                .addValue(PARAM_STATUS, status.name())
                .addValue("resolvedAt", JdbcTimeConverters.toOffsetDateTime(resolvedAt))
                .addValue("resolvedBy", resolvedBy)
                .addValue("resolutionNote", resolutionNote);
        jdbcTemplate.update(sql, params);
    }

    public int dismissSiblingOpenReports(
            long deskId,
            long excludedReportId,
            Instant resolvedAt,
            String resolvedBy,
            String resolutionNote,
            boolean includeMaintenance
    ) {
        String sql = """
                UPDATE desk_reports
                SET status = 'DISMISSED',
                    consensus_active = FALSE,
                    resolved_at = :resolvedAt,
                    resolved_by = :resolvedBy,
                    resolution_note = :resolutionNote
                WHERE desk_id = :deskId
                  AND id <> :excludedReportId
                  AND status = 'OPEN'
                  AND created_at <= :resolvedAt
                  AND (:includeMaintenance = TRUE OR reported_status <> 'MAINTENANCE')
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("deskId", deskId)
                .addValue("excludedReportId", excludedReportId)
                .addValue("resolvedAt", JdbcTimeConverters.toOffsetDateTime(resolvedAt))
                .addValue("resolvedBy", resolvedBy)
                .addValue("resolutionNote", resolutionNote)
                .addValue("includeMaintenance", includeMaintenance);
        return jdbcTemplate.update(sql, params);
    }

    public void updateNoOutletDeskStatus(long deskId, DeskStatus targetStatus, Instant now) {
        String sql = """
                UPDATE desks
                SET status = :status,
                    free_ports = 0,
                    crowd_override_status = NULL,
                    crowd_override_expires_at = NULL,
                    last_verified_at = :now
                WHERE id = :id
                  AND has_outlet = FALSE
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_ID, deskId)
                .addValue(PARAM_STATUS, targetStatus.name())
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        jdbcTemplate.update(sql, params);
    }

    public LendingSettingsRow findLendingSettings() {
        String sql = """
                SELECT allow_walk_in_unregistered_checkout,
                       max_loan_duration_minutes,
                       loan_reminder_minutes,
                       extension_window_minutes,
                       updated_by,
                       updated_at
                FROM lending_settings
                WHERE id = 1
                """;
        return jdbcClient.sql(sql)
                .query((rs, _) -> new LendingSettingsRow(
                        rs.getBoolean("allow_walk_in_unregistered_checkout"),
                        rs.getInt("max_loan_duration_minutes"),
                        rs.getInt("loan_reminder_minutes"),
                        rs.getInt("extension_window_minutes"),
                        rs.getString("updated_by"),
                        JdbcTimeConverters.toInstant(rs.getObject("updated_at", OffsetDateTime.class))
                ))
                .optional()
                .orElseGet(() -> new LendingSettingsRow(false, 120, 5, 5, null, null));
    }

    public LendingSettingsRow updateLendingSettings(
            Boolean allowWalkInUnregisteredCheckout,
            Integer maxLoanDurationMinutes,
            Integer loanReminderMinutes,
            Integer extensionWindowMinutes,
            String updatedBy,
            Instant now
    ) {
        String sql = """
                UPDATE lending_settings
                SET allow_walk_in_unregistered_checkout =
                        COALESCE(:allowWalkIn, allow_walk_in_unregistered_checkout),
                    max_loan_duration_minutes =
                        COALESCE(:maxLoanDurationMinutes, max_loan_duration_minutes),
                    loan_reminder_minutes =
                        COALESCE(:loanReminderMinutes, loan_reminder_minutes),
                    extension_window_minutes =
                        COALESCE(:extensionWindowMinutes, extension_window_minutes),
                    updated_by = :updatedBy,
                    updated_at = :now
                WHERE id = 1
                RETURNING allow_walk_in_unregistered_checkout,
                          max_loan_duration_minutes,
                          loan_reminder_minutes,
                          extension_window_minutes,
                          updated_by,
                          updated_at
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("allowWalkIn", allowWalkInUnregisteredCheckout, java.sql.Types.BOOLEAN)
                .addValue("maxLoanDurationMinutes", maxLoanDurationMinutes, java.sql.Types.INTEGER)
                .addValue("loanReminderMinutes", loanReminderMinutes, java.sql.Types.INTEGER)
                .addValue("extensionWindowMinutes", extensionWindowMinutes, java.sql.Types.INTEGER)
                .addValue("updatedBy", updatedBy)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        return jdbcTemplate.query(
                sql,
                params,
                (rs, _) -> new LendingSettingsRow(
                        rs.getBoolean("allow_walk_in_unregistered_checkout"),
                        rs.getInt("max_loan_duration_minutes"),
                        rs.getInt("loan_reminder_minutes"),
                        rs.getInt("extension_window_minutes"),
                        rs.getString("updated_by"),
                        JdbcTimeConverters.toInstant(rs.getObject("updated_at", OffsetDateTime.class))
                )
        ).stream().findFirst().orElseThrow();
    }

    private AdminBuildingView mapBuildingView(ResultSet rs) throws SQLException {
        String code = rs.getString(PARAM_CODE);
        return new AdminBuildingView(
                rs.getLong(PARAM_ID),
                code,
                rs.getString("name_vi"),
                rs.getString("name_en"),
                rs.getString("name_ja"),
                rs.getString("zone"),
                rs.getBoolean("powerlink_enabled"),
                rs.getInt("floors"),
                rs.getLong("total_desks"),
                rs.getLong("free_ports"),
                rs.getLong("total_ports"),
                rs.getLong("nearby_counters_count"),
                rs.getString("architectural_cues"),
                BuildingArchitecturalCueRegistry.keysFor(code)
        );
    }

    private AdminUserView mapUserView(ResultSet rs) throws SQLException {
        String dbRole = rs.getString("role");
        String externalRole = dbRole != null && dbRole.startsWith(ROLE_PREFIX)
                ? dbRole.substring(ROLE_PREFIX.length())
                : dbRole;
        Long counterId = rs.getObject("assigned_counter_id", Long.class);
        return new AdminUserView(
                rs.getLong(PARAM_ID),
                rs.getString("username"),
                externalRole,
                rs.getString("display_name"),
                rs.getString("student_code"),
                rs.getString("email"),
                counterId,
                rs.getString("counter_code"),
                rs.getString("auth_provider"),
                rs.getBoolean("must_set_password"),
                rs.getBoolean("enabled"),
                JdbcTimeConverters.toInstant(rs.getObject("created_at", OffsetDateTime.class)),
                rs.getString("avatar_url")
        );
    }

    private AdminReportView mapReportView(ResultSet rs) throws SQLException {
        return new AdminReportView(
                rs.getLong(PARAM_ID),
                rs.getLong("desk_id"),
                rs.getString("desk_code"),
                rs.getString("room_code"),
                rs.getString("building_code"),
                rs.getString("student_code"),
                ReportableDeskStatus.valueOf(rs.getString("reported_status")),
                DeskStatus.valueOf(rs.getString("current_desk_status")),
                rs.getBoolean("desk_has_outlet"),
                rs.getString("note"),
                ReportTriageStatus.valueOf(rs.getString(PARAM_STATUS)),
                JdbcTimeConverters.toInstant(rs.getObject("created_at", OffsetDateTime.class)),
                JdbcTimeConverters.toInstant(rs.getObject("resolved_at", OffsetDateTime.class)),
                rs.getString("resolved_by"),
                rs.getString("resolution_note")
        );
    }

    public record OverviewMetrics(
            long totalBuildings,
            long enabledBuildings,
            long totalDesks,
            long desksWithOutlets,
            long totalOutletPorts,
            long freeOutletPorts,
            long maintenanceDesksCount,
            long activeDeskSessions,
            long activeHolds,
            long activeLoans,
            long overdueLoans,
            long openReportsCount,
            int totalBatteries,
            int availableBatteries,
            int totalExtensionCords,
            int availableExtensionCords
    ) {
    }

    public record LockedReportRow(
            long id,
            long deskId,
            ReportTriageStatus status,
            ReportableDeskStatus reportedStatus
    ) {
    }

    public record LockedUserRoleRow(long id, String role, boolean enabled) {
    }

    public record LendingSettingsRow(
            boolean allowWalkInUnregisteredCheckout,
            int maxLoanDurationMinutes,
            int loanReminderMinutes,
            int extensionWindowMinutes,
            String updatedBy,
            Instant updatedAt
    ) {
    }
}
