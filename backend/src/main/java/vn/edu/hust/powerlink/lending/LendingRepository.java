package vn.edu.hust.powerlink.lending;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import vn.edu.hust.powerlink.common.util.JdbcTimeConverters;

@Repository
public class LendingRepository {

    private static final String PARAM_COUNTER_ID = "counterId";
    private static final String PARAM_COUNTER_IDS = "counterIds";
    private static final String PARAM_HOLD_ID = "holdId";
    private static final String PARAM_LOAN_ID = "loanId";
    private static final String PARAM_UNIT_ID = "unitId";
    private static final String PARAM_STUDENT_CODE = "studentCode";
    private static final String PARAM_PICKUP_CODE = "pickupCode";
    private static final String PARAM_STATUS = "status";
    private static final String PARAM_LOOKUP = "lookup";
    private static final String PARAM_CORD_DELTA = "cordDelta";
    private static final String PARAM_NOW = "now";

    private static final String COL_ID = "id";
    private static final String COL_CODE = "code";
    private static final String COL_BUILDING_CODE = "building_code";
    private static final String COL_FLOOR_NUMBER = "floor_number";
    private static final String COL_MAP_X = "map_x";
    private static final String COL_MAP_Z = "map_z";
    private static final String COL_AVAIL_BAT = "available_batteries";
    private static final String COL_TOTAL_BAT = "total_batteries";
    private static final String COL_AVAIL_CORD = "available_extension_cords";
    private static final String COL_TOTAL_CORD = "total_extension_cords";
    private static final String COL_COUNTER_ID = "counter_id";
    private static final String COL_COUNTER_CODE = "counter_code";
    private static final String COL_STUDENT_CODE = "student_code";
    private static final String COL_STATUS = "status";
    private static final String COL_HELD_AT = "held_at";
    private static final String COL_EXPIRES_AT = "expires_at";
    private static final String COL_CHECKED_OUT_AT = "checked_out_at";
    private static final String COL_DUE_AT = "due_at";
    private static final String COL_RETURNED_AT = "returned_at";

    private static final String FIND_ALL_COUNTERS_SQL = """
            SELECT lc.id,
                   lc.code,
                   b.code AS building_code,
                   lc.floor_number,
                   b.map_x,
                   b.map_z,
                   lc.location_note_vi,
                   lc.location_note_en,
                   lc.location_note_ja,
                   lc.available_batteries,
                   lc.total_batteries,
                   lc.available_extension_cords,
                   lc.total_extension_cords,
                   lc.wattage,
                   lc.ports_spec,
                   lc.cables_included,
                   lc.round_pin_adapter_available,
                   lc.gaming_180w_advisory
            FROM lending_counters lc
            JOIN buildings b ON b.id = lc.building_id
            ORDER BY lc.id ASC
            """;

    private static final String FIND_COUNTER_BY_ID_SQL = """
            SELECT lc.id,
                   lc.code,
                   b.code AS building_code,
                   lc.floor_number,
                   b.map_x,
                   b.map_z,
                   lc.location_note_vi,
                   lc.location_note_en,
                   lc.location_note_ja,
                   lc.available_batteries,
                   lc.total_batteries,
                   lc.available_extension_cords,
                   lc.total_extension_cords,
                   lc.wattage,
                   lc.ports_spec,
                   lc.cables_included,
                   lc.round_pin_adapter_available,
                   lc.gaming_180w_advisory
            FROM lending_counters lc
            JOIN buildings b ON b.id = lc.building_id
            WHERE lc.id = :counterId
            """;

    private static final String LOCK_COUNTER_FOR_UPDATE_SQL = """
            SELECT lc.id,
                   lc.code,
                   b.code AS building_code,
                   lc.floor_number,
                   b.map_x,
                   b.map_z,
                   lc.available_batteries,
                   lc.total_batteries,
                   lc.available_extension_cords,
                   lc.total_extension_cords
            FROM lending_counters lc
            JOIN buildings b ON b.id = lc.building_id
            WHERE lc.id = :counterId
            FOR UPDATE OF lc
            """;

    private static final String LOCK_COUNTERS_ORDERED_SQL = """
            SELECT lc.id,
                   lc.code,
                   b.code AS building_code,
                   lc.floor_number,
                   b.map_x,
                   b.map_z,
                   lc.available_batteries,
                   lc.total_batteries,
                   lc.available_extension_cords,
                   lc.total_extension_cords
            FROM lending_counters lc
            JOIN buildings b ON b.id = lc.building_id
            WHERE lc.id IN (:counterIds)
            ORDER BY lc.id ASC
            FOR UPDATE OF lc
            """;

    private static final String SELECT_HOLD_COLUMNS = """
            SELECT ph.id,
                   ph.counter_id,
                   lc.code AS counter_code,
                   ph.student_code,
                   au.display_name AS student_name,
                   ph.pickup_code,
                   ph.qr_payload,
                   ph.need_extension_cord,
                   ph.laptop_battery_percent,
                   ph.status,
                   ph.held_at,
                   ph.expires_at,
                   ph.requested_loan_minutes
            FROM power_holds ph
            JOIN lending_counters lc ON lc.id = ph.counter_id
            LEFT JOIN app_users au ON au.student_code = ph.student_code
            """;

    private static final String SELECT_LOAN_DTO_COLUMNS = """
            SELECT pl.id AS loan_id,
                   pl.student_code,
                   lc.code AS counter_code,
                   bu.serial_code AS battery_serial,
                   bu.charge_percent AS battery_charge_percent,
                   pl.has_extension_cord,
                   pl.status,
                   pl.checked_out_at,
                   pl.due_at,
                   pl.returned_at,
                   pl.extension_count,
                   pl.max_extensions,
                   pl.condition_note,
                   pl.requested_loan_minutes
            FROM power_loans pl
            JOIN lending_counters lc ON lc.id = pl.counter_id
            JOIN battery_units bu ON bu.id = pl.battery_unit_id
            """;

    private static final String SELECT_LOAN_LOOKUP_COLUMNS = """
            SELECT pl.id AS loan_id,
                   pl.student_code,
                   pl.counter_id,
                   lc.code AS counter_code,
                   bu.serial_code AS battery_serial,
                   pl.status,
                   pl.checked_out_at,
                   pl.due_at,
                   pl.has_extension_cord
            FROM power_loans pl
            JOIN lending_counters lc ON lc.id = pl.counter_id
            JOIN battery_units bu ON bu.id = pl.battery_unit_id
            """;

    private final NamedParameterJdbcTemplate jdbcTemplate;

    public LendingRepository(NamedParameterJdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public List<CounterRow> findAllCounters() {
        return jdbcTemplate.query(FIND_ALL_COUNTERS_SQL, (rs, _) -> mapCounterRow(rs));
    }

    public Optional<CounterRow> findCounterById(long counterId) {
        return jdbcTemplate.query(
                FIND_COUNTER_BY_ID_SQL,
                new MapSqlParameterSource(PARAM_COUNTER_ID, counterId),
                (rs, _) -> mapCounterRow(rs)
        ).stream().findFirst();
    }

    public Optional<CounterLockState> lockCounterForUpdate(long counterId) {
        return jdbcTemplate.query(
                LOCK_COUNTER_FOR_UPDATE_SQL,
                new MapSqlParameterSource(PARAM_COUNTER_ID, counterId),
                (rs, _) -> mapCounterLockState(rs)
        ).stream().findFirst();
    }

    public List<CounterLockState> lockCountersByIdsOrdered(List<Long> counterIds) {
        if (counterIds.isEmpty()) {
            return List.of();
        }
        return jdbcTemplate.query(
                LOCK_COUNTERS_ORDERED_SQL,
                new MapSqlParameterSource(PARAM_COUNTER_IDS, counterIds),
                (rs, _) -> mapCounterLockState(rs)
        );
    }

    public void acquireStudentLendingAdvisoryLock(String studentCode) {
        jdbcTemplate.query(
                "SELECT pg_advisory_xact_lock(hashtext(:studentCode))",
                new MapSqlParameterSource(PARAM_STUDENT_CODE, studentCode),
                (_, _) -> null
        );
    }

    public Optional<String> findStudentCodeByHoldId(long holdId) {
        return jdbcTemplate.query(
                "SELECT student_code FROM power_holds WHERE id = :holdId",
                new MapSqlParameterSource(PARAM_HOLD_ID, holdId),
                (rs, _) -> rs.getString(COL_STUDENT_CODE)
        ).stream().findFirst();
    }

    public Optional<String> findStudentCodeByQrOrPickup(String lookup) {
        return jdbcTemplate.query(
                """
                SELECT student_code
                FROM power_holds
                WHERE LOWER(qr_payload) = LOWER(:lookup) OR pickup_code = UPPER(:lookup)
                ORDER BY id DESC
                LIMIT 1
                """,
                new MapSqlParameterSource(PARAM_LOOKUP, lookup),
                (rs, _) -> rs.getString(COL_STUDENT_CODE)
        ).stream().findFirst();
    }

    public boolean hasActiveHold(String studentCode) {
        Boolean exists = jdbcTemplate.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM power_holds WHERE student_code = :studentCode AND status = 'HELD')",
                new MapSqlParameterSource(PARAM_STUDENT_CODE, studentCode),
                Boolean.class
        );
        return Boolean.TRUE.equals(exists);
    }

    public boolean hasActiveOrOverdueLoan(String studentCode) {
        Boolean exists = jdbcTemplate.queryForObject(
                """
                SELECT EXISTS (
                    SELECT 1 FROM power_loans
                    WHERE student_code = :studentCode
                      AND status IN ('ACTIVE', 'OVERDUE')
                )
                """,
                new MapSqlParameterSource(PARAM_STUDENT_CODE, studentCode),
                Boolean.class
        );
        return Boolean.TRUE.equals(exists);
    }

    public Optional<String> atomicClaimCounterForHold(long counterId, boolean needExtensionCord) {
        int cordDecrement = needExtensionCord ? 1 : 0;
        String sql = """
                UPDATE lending_counters
                SET available_batteries = available_batteries - 1,
                    available_extension_cords = available_extension_cords - :cordDelta
                WHERE id = :counterId
                  AND available_batteries > 0
                  AND (:cordDelta = 0 OR available_extension_cords > 0)
                RETURNING code
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_COUNTER_ID, counterId)
                .addValue(PARAM_CORD_DELTA, cordDecrement);
        return jdbcTemplate.query(sql, params, (rs, _) -> rs.getString(COL_CODE)).stream().findFirst();
    }

    public boolean atomicClaimExtensionCord(long counterId) {
        String sql = """
                UPDATE lending_counters
                SET available_extension_cords = available_extension_cords - 1
                WHERE id = :counterId
                  AND available_extension_cords > 0
                RETURNING id
                """;
        return !jdbcTemplate.queryForList(
                sql,
                new MapSqlParameterSource(PARAM_COUNTER_ID, counterId),
                Long.class
        ).isEmpty();
    }

    public long nextHoldId() {
        Long id = jdbcTemplate.queryForObject(
                "SELECT nextval(pg_get_serial_sequence('power_holds', 'id'))",
                new MapSqlParameterSource(),
                Long.class
        );
        if (id == null) {
            throw new IllegalStateException("Sequence nextval for power_holds returned null.");
        }
        return id;
    }

    public void insertHold(
            long holdId,
            long counterId,
            String studentCode,
            String pickupCode,
            String qrPayload,
            boolean needExtensionCord,
            Integer laptopBatteryPercent,
            Instant heldAt,
            Instant expiresAt
    ) {
        insertHold(
                holdId,
                counterId,
                studentCode,
                pickupCode,
                qrPayload,
                needExtensionCord,
                laptopBatteryPercent,
                heldAt,
                expiresAt,
                120
        );
    }

    public void insertHold(
            long holdId,
            long counterId,
            String studentCode,
            String pickupCode,
            String qrPayload,
            boolean needExtensionCord,
            Integer laptopBatteryPercent,
            Instant heldAt,
            Instant expiresAt,
            int requestedLoanMinutes
    ) {
        String sql = """
                INSERT INTO power_holds (
                    id, counter_id, student_code, pickup_code, qr_payload,
                    need_extension_cord, laptop_battery_percent, status, held_at, expires_at,
                    requested_loan_minutes
                )
                VALUES (
                    :holdId, :counterId, :studentCode, :pickupCode, :qrPayload,
                    :needExtensionCord, :laptopBatteryPercent, 'HELD', :heldAt, :expiresAt,
                    :requestedLoanMinutes
                )
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_HOLD_ID, holdId)
                .addValue(PARAM_COUNTER_ID, counterId)
                .addValue(PARAM_STUDENT_CODE, studentCode)
                .addValue(PARAM_PICKUP_CODE, pickupCode)
                .addValue("qrPayload", qrPayload)
                .addValue("needExtensionCord", needExtensionCord)
                .addValue("laptopBatteryPercent", laptopBatteryPercent, java.sql.Types.INTEGER)
                .addValue("heldAt", JdbcTimeConverters.toOffsetDateTime(heldAt))
                .addValue("expiresAt", JdbcTimeConverters.toOffsetDateTime(expiresAt))
                .addValue("requestedLoanMinutes", requestedLoanMinutes);
        jdbcTemplate.update(sql, params);
    }

    public Optional<HoldRow> lockHoldByIdForUpdate(long holdId) {
        String sql = SELECT_HOLD_COLUMNS + """
                WHERE ph.id = :holdId
                FOR UPDATE OF ph
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_HOLD_ID, holdId),
                (rs, _) -> mapHoldRow(rs)
        ).stream().findFirst();
    }

    public Optional<HoldRow> findHoldById(long holdId) {
        String sql = SELECT_HOLD_COLUMNS + """
                WHERE ph.id = :holdId
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_HOLD_ID, holdId),
                (rs, _) -> mapHoldRow(rs)
        ).stream().findFirst();
    }

    public Optional<HoldRow> lockActiveHoldByQrOrPickupOrStudent(String lookup) {
        String sql = SELECT_HOLD_COLUMNS + """
                WHERE ph.status = 'HELD'
                  AND (LOWER(ph.qr_payload) = LOWER(:lookup)
                       OR ph.pickup_code = UPPER(:lookup)
                       OR ph.student_code = :lookup)
                ORDER BY ph.id ASC
                LIMIT 1
                FOR UPDATE OF ph
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_LOOKUP, lookup),
                (rs, _) -> mapHoldRow(rs)
        ).stream().findFirst();
    }

    public Optional<HoldRow> findActiveHoldByQrOrPickupOrStudent(String lookup) {
        String sql = SELECT_HOLD_COLUMNS + """
                WHERE ph.status = 'HELD'
                  AND (LOWER(ph.qr_payload) = LOWER(:lookup)
                       OR ph.pickup_code = UPPER(:lookup)
                       OR ph.student_code = :lookup)
                ORDER BY ph.id ASC
                LIMIT 1
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_LOOKUP, lookup),
                (rs, _) -> mapHoldRow(rs)
        ).stream().findFirst();
    }

    public Optional<HoldRow> lockLatestHoldByQrOrPickup(String lookup) {
        String sql = SELECT_HOLD_COLUMNS + """
                WHERE LOWER(ph.qr_payload) = LOWER(:lookup) OR ph.pickup_code = UPPER(:lookup)
                ORDER BY ph.id DESC
                LIMIT 1
                FOR UPDATE OF ph
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_LOOKUP, lookup),
                (rs, _) -> mapHoldRow(rs)
        ).stream().findFirst();
    }

    public Optional<HoldRow> findLatestHoldByQrOrPickup(String lookup) {
        String sql = SELECT_HOLD_COLUMNS + """
                WHERE LOWER(ph.qr_payload) = LOWER(:lookup) OR ph.pickup_code = UPPER(:lookup)
                ORDER BY ph.id DESC
                LIMIT 1
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_LOOKUP, lookup),
                (rs, _) -> mapHoldRow(rs)
        ).stream().findFirst();
    }

    public int transitionHoldStatus(long holdId, HoldStatus expectedStatus, HoldStatus targetStatus) {
        String sql = """
                UPDATE power_holds
                SET status = :targetStatus
                WHERE id = :holdId
                  AND status = :expectedStatus
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_HOLD_ID, holdId)
                .addValue("expectedStatus", expectedStatus.name())
                .addValue("targetStatus", targetStatus.name());
        return jdbcTemplate.update(sql, params);
    }

    public void restoreCounterStock(long counterId, int batteryDelta, int cordDelta) {
        String sql = """
                UPDATE lending_counters
                SET available_batteries = LEAST(total_batteries, available_batteries + :batDelta),
                    available_extension_cords = LEAST(total_extension_cords, available_extension_cords + :cordDelta)
                WHERE id = :counterId
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_COUNTER_ID, counterId)
                .addValue("batDelta", batteryDelta)
                .addValue(PARAM_CORD_DELTA, cordDelta);
        jdbcTemplate.update(sql, params);
    }

    public void transferBatteryAcrossCountersOnReturn(long originUnitCounterId, long returnCounterId) {
        transferBatteryAcrossCountersOnReturn(originUnitCounterId, returnCounterId, true);
    }

    public void transferBatteryAcrossCountersOnReturn(
            long originUnitCounterId,
            long returnCounterId,
            boolean incrementAvailable
    ) {
        jdbcTemplate.update(
                """
                UPDATE lending_counters
                SET total_batteries = GREATEST(available_batteries, total_batteries - 1)
                WHERE id = :counterId
                """,
                new MapSqlParameterSource(PARAM_COUNTER_ID, originUnitCounterId)
        );
        String updateSql = incrementAvailable
                ? """
                  UPDATE lending_counters
                  SET total_batteries = total_batteries + 1,
                      available_batteries = available_batteries + 1
                  WHERE id = :counterId
                  """
                : """
                  UPDATE lending_counters
                  SET total_batteries = total_batteries + 1
                  WHERE id = :counterId
                  """;
        jdbcTemplate.update(updateSql, new MapSqlParameterSource(PARAM_COUNTER_ID, returnCounterId));
    }

    public void adjustAvailableBatteries(long counterId, int delta) {
        if (delta == 0) {
            return;
        }
        jdbcTemplate.update(
                """
                UPDATE lending_counters
                SET available_batteries = LEAST(total_batteries, GREATEST(0, available_batteries + :delta))
                WHERE id = :counterId
                """,
                new MapSqlParameterSource()
                        .addValue(PARAM_COUNTER_ID, counterId)
                        .addValue("delta", delta)
        );
    }

    public Optional<Long> findCounterIdByCode(String counterCode) {
        return jdbcTemplate.query(
                "SELECT id FROM lending_counters WHERE code = :code",
                new MapSqlParameterSource("code", counterCode),
                (rs, _) -> rs.getLong(COL_ID)
        ).stream().findFirst();
    }

    public boolean isWalkInUnregisteredCheckoutAllowed() {
        Boolean allowed = jdbcTemplate.query(
                "SELECT allow_walk_in_unregistered_checkout FROM lending_settings WHERE id = 1",
                (rs, _) -> rs.getBoolean("allow_walk_in_unregistered_checkout")
        ).stream().findFirst().orElse(Boolean.FALSE);
        return Boolean.TRUE.equals(allowed);
    }

    public LendingSettingsSnapshot findLendingPolicySettings() {
        String sql = """
                SELECT allow_walk_in_unregistered_checkout,
                       max_loan_duration_minutes,
                       loan_reminder_minutes,
                       extension_window_minutes
                FROM lending_settings
                WHERE id = 1
                """;
        return jdbcTemplate.query(
                sql,
                (rs, _) -> new LendingSettingsSnapshot(
                        rs.getBoolean("allow_walk_in_unregistered_checkout"),
                        rs.getInt("max_loan_duration_minutes"),
                        rs.getInt("loan_reminder_minutes"),
                        rs.getInt("extension_window_minutes")
                )
        ).stream().findFirst().orElseGet(() -> new LendingSettingsSnapshot(false, 120, 5, 5));
    }

    public Optional<String> findStudentDisplayName(String studentCode) {
        return jdbcTemplate.query(
                """
                SELECT display_name
                FROM app_users
                WHERE role = 'ROLE_STUDENT'
                  AND (student_code = :studentCode OR username = :studentCode)
                ORDER BY id ASC
                LIMIT 1
                """,
                new MapSqlParameterSource(PARAM_STUDENT_CODE, studentCode),
                (rs, _) -> rs.getString("display_name")
        ).stream().findFirst();
    }

    public boolean isRegisteredActiveStudent(String studentCode) {
        Boolean exists = jdbcTemplate.queryForObject(
                """
                SELECT EXISTS (
                    SELECT 1
                    FROM app_users
                    WHERE role = 'ROLE_STUDENT'
                      AND enabled = TRUE
                      AND (student_code = :studentCode OR username = :studentCode)
                )
                """,
                new MapSqlParameterSource(PARAM_STUDENT_CODE, studentCode),
                Boolean.class
        );
        return Boolean.TRUE.equals(exists);
    }

    public List<BatteryUnitView> findBatteryUnitsByCounter(long counterId) {
        String sql = """
                SELECT id, counter_id, serial_code, charge_percent, status
                FROM battery_units
                WHERE counter_id = :counterId
                ORDER BY id ASC
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_COUNTER_ID, counterId),
                (rs, _) -> new BatteryUnitView(
                        rs.getLong(COL_ID),
                        rs.getLong(COL_COUNTER_ID),
                        rs.getString("serial_code"),
                        rs.getInt("charge_percent"),
                        BatteryUnitStatus.valueOf(rs.getString(COL_STATUS))
                )
        );
    }

    public Optional<BatteryUnitRow> lockBatteryUnitByIdAndCounterForUpdate(long unitId, long counterId) {
        String sql = """
                SELECT id, counter_id, serial_code, charge_percent, status
                FROM battery_units
                WHERE id = :unitId
                  AND counter_id = :counterId
                FOR UPDATE
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource()
                        .addValue(PARAM_UNIT_ID, unitId)
                        .addValue(PARAM_COUNTER_ID, counterId),
                (rs, _) -> mapBatteryUnitRow(rs)
        ).stream().findFirst();
    }

    public void transferCordAcrossCountersOnReturn(long originLoanCounterId, long returnCounterId) {
        jdbcTemplate.update(
                """
                UPDATE lending_counters
                SET total_extension_cords = GREATEST(available_extension_cords, total_extension_cords - 1)
                WHERE id = :counterId
                """,
                new MapSqlParameterSource(PARAM_COUNTER_ID, originLoanCounterId)
        );
        jdbcTemplate.update(
                """
                UPDATE lending_counters
                SET total_extension_cords = total_extension_cords + 1,
                    available_extension_cords = available_extension_cords + 1
                WHERE id = :counterId
                """,
                new MapSqlParameterSource(PARAM_COUNTER_ID, returnCounterId)
        );
    }

    public Optional<Long> findBatteryUnitCounterId(long unitId) {
        return jdbcTemplate.query(
                "SELECT counter_id FROM battery_units WHERE id = :unitId",
                new MapSqlParameterSource(PARAM_UNIT_ID, unitId),
                (rs, _) -> rs.getLong(COL_COUNTER_ID)
        ).stream().findFirst();
    }

    public void transferUnitAcrossCountersOnSwap(long oldCounterId, long swapCounterId) {
        jdbcTemplate.update(
                """
                UPDATE lending_counters
                SET total_batteries = GREATEST(available_batteries, total_batteries - 1)
                WHERE id = :counterId
                """,
                new MapSqlParameterSource(PARAM_COUNTER_ID, oldCounterId)
        );
        jdbcTemplate.update(
                """
                UPDATE lending_counters
                SET total_batteries = total_batteries + 1
                WHERE id = :counterId
                """,
                new MapSqlParameterSource(PARAM_COUNTER_ID, swapCounterId)
        );
    }

    public Optional<BatteryUnitRow> lockFirstAvailableBatteryUnit(long counterId) {
        String sql = """
                SELECT id, counter_id, serial_code, charge_percent, status
                FROM battery_units
                WHERE counter_id = :counterId
                  AND status = 'AVAILABLE'
                ORDER BY id ASC
                LIMIT 1
                FOR UPDATE
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_COUNTER_ID, counterId),
                (rs, _) -> mapBatteryUnitRow(rs)
        ).stream().findFirst();
    }

    public Optional<BatteryUnitRow> findFirstAvailableBatteryUnit(long counterId) {
        String sql = """
                SELECT id, counter_id, serial_code, charge_percent, status
                FROM battery_units
                WHERE counter_id = :counterId
                  AND status = 'AVAILABLE'
                ORDER BY id ASC
                LIMIT 1
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_COUNTER_ID, counterId),
                (rs, _) -> mapBatteryUnitRow(rs)
        ).stream().findFirst();
    }

    public Optional<BatteryUnitRow> lockSwapReplacementBatteryUnit(long counterId, long excludedUnitId) {
        String sql = """
                SELECT id, counter_id, serial_code, charge_percent, status
                FROM battery_units
                WHERE counter_id = :counterId
                  AND status = 'AVAILABLE'
                  AND id <> :excludedUnitId
                ORDER BY id ASC
                LIMIT 1
                FOR UPDATE
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_COUNTER_ID, counterId)
                .addValue("excludedUnitId", excludedUnitId);
        return jdbcTemplate.query(sql, params, (rs, _) -> mapBatteryUnitRow(rs)).stream().findFirst();
    }

    public List<BatteryUnitRow> lockBatteryUnitsOrdered(List<Long> unitIds) {
        if (unitIds.isEmpty()) {
            return List.of();
        }
        String sql = """
                SELECT id, counter_id, serial_code, charge_percent, status
                FROM battery_units
                WHERE id IN (:unitIds)
                ORDER BY id ASC
                FOR UPDATE
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource("unitIds", unitIds),
                (rs, _) -> mapBatteryUnitRow(rs)
        );
    }

    public void updateBatteryUnitState(
            long unitId,
            long counterId,
            int chargePercent,
            BatteryUnitStatus status
    ) {
        String sql = """
                UPDATE battery_units
                SET counter_id = :counterId,
                    charge_percent = :chargePercent,
                    status = :status
                WHERE id = :unitId
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_UNIT_ID, unitId)
                .addValue(PARAM_COUNTER_ID, counterId)
                .addValue("chargePercent", chargePercent)
                .addValue(PARAM_STATUS, status.name());
        jdbcTemplate.update(sql, params);
    }

    public long insertLoan(
            long counterId,
            long batteryUnitId,
            Long holdId,
            String studentCode,
            boolean hasExtensionCord,
            Instant checkedOutAt,
            Instant dueAt,
            int maxExtensions
    ) {
        return insertLoan(
                counterId,
                batteryUnitId,
                holdId,
                studentCode,
                hasExtensionCord,
                checkedOutAt,
                dueAt,
                maxExtensions,
                120
        );
    }

    public long insertLoan(
            long counterId,
            long batteryUnitId,
            Long holdId,
            String studentCode,
            boolean hasExtensionCord,
            Instant checkedOutAt,
            Instant dueAt,
            int maxExtensions,
            int requestedLoanMinutes
    ) {
        String sql = """
                INSERT INTO power_loans (
                    counter_id, battery_unit_id, hold_id, student_code,
                    has_extension_cord, status, checked_out_at, due_at,
                    extension_count, max_extensions, requested_loan_minutes
                )
                VALUES (
                    :counterId, :unitId, :holdId, :studentCode,
                    :hasExtensionCord, 'ACTIVE', :checkedOutAt, :dueAt,
                    0, :maxExtensions, :requestedLoanMinutes
                )
                RETURNING id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_COUNTER_ID, counterId)
                .addValue(PARAM_UNIT_ID, batteryUnitId)
                .addValue(PARAM_HOLD_ID, holdId, java.sql.Types.BIGINT)
                .addValue(PARAM_STUDENT_CODE, studentCode)
                .addValue("hasExtensionCord", hasExtensionCord)
                .addValue("checkedOutAt", JdbcTimeConverters.toOffsetDateTime(checkedOutAt))
                .addValue("dueAt", JdbcTimeConverters.toOffsetDateTime(dueAt))
                .addValue("maxExtensions", maxExtensions)
                .addValue("requestedLoanMinutes", requestedLoanMinutes);
        Long id = jdbcTemplate.queryForObject(sql, params, Long.class);
        if (id == null) {
            throw new IllegalStateException("Inserted power_loans row returned null id.");
        }
        return id;
    }

    public Optional<LoanLockRow> lockLoanByIdForUpdate(long loanId) {
        String sql = """
                SELECT id, counter_id, battery_unit_id, hold_id, student_code,
                       has_extension_cord, status, checked_out_at, due_at,
                       returned_at, extension_count, max_extensions, condition_note,
                       requested_loan_minutes
                FROM power_loans
                WHERE id = :loanId
                FOR UPDATE
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_LOAN_ID, loanId),
                (rs, _) -> new LoanLockRow(
                        rs.getLong(COL_ID),
                        rs.getLong(COL_COUNTER_ID),
                        rs.getLong("battery_unit_id"),
                        rs.getObject("hold_id", Long.class),
                        rs.getString(COL_STUDENT_CODE),
                        rs.getBoolean("has_extension_cord"),
                        LoanStatus.valueOf(rs.getString(COL_STATUS)),
                        JdbcTimeConverters.toInstant(rs, COL_CHECKED_OUT_AT),
                        JdbcTimeConverters.toInstant(rs, COL_DUE_AT),
                        JdbcTimeConverters.toInstant(rs, COL_RETURNED_AT),
                        rs.getInt("extension_count"),
                        rs.getInt("max_extensions"),
                        rs.getString("condition_note"),
                        rs.getInt("requested_loan_minutes")
                )
        ).stream().findFirst();
    }

    public void updateLoanReturned(long loanId, Instant returnedAt, String conditionNote) {
        String sql = """
                UPDATE power_loans
                SET status = 'RETURNED',
                    returned_at = :returnedAt,
                    condition_note = :conditionNote
                WHERE id = :loanId
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_LOAN_ID, loanId)
                .addValue("returnedAt", JdbcTimeConverters.toOffsetDateTime(returnedAt))
                .addValue("conditionNote", conditionNote, java.sql.Types.VARCHAR);
        jdbcTemplate.update(sql, params);
    }

    public void updateLoanSwappedBattery(long loanId, long newBatteryUnitId) {
        String sql = """
                UPDATE power_loans
                SET battery_unit_id = :unitId
                WHERE id = :loanId
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_LOAN_ID, loanId)
                .addValue(PARAM_UNIT_ID, newBatteryUnitId);
        jdbcTemplate.update(sql, params);
    }

    public void updateLoanExtended(long loanId, Instant newDueAt) {
        String sql = """
                UPDATE power_loans
                SET due_at = :dueAt,
                    extension_count = extension_count + 1
                WHERE id = :loanId
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_LOAN_ID, loanId)
                .addValue("dueAt", JdbcTimeConverters.toOffsetDateTime(newDueAt));
        jdbcTemplate.update(sql, params);
    }

    public void restockCounter(long counterId, int addedBatteries, int addedExtensionCords) {
        String sql = """
                UPDATE lending_counters
                SET available_batteries = available_batteries + :addedBatteries,
                    total_batteries = total_batteries + :addedBatteries,
                    available_extension_cords = available_extension_cords + :addedExtensionCords,
                    total_extension_cords = total_extension_cords + :addedExtensionCords
                WHERE id = :counterId
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_COUNTER_ID, counterId)
                .addValue("addedBatteries", addedBatteries)
                .addValue("addedExtensionCords", addedExtensionCords);
        jdbcTemplate.update(sql, params);
    }

    public void insertRestockedBatteries(long counterId, String counterCode, int addedBatteries) {
        if (addedBatteries <= 0) {
            return;
        }
        String sql = """
                INSERT INTO battery_units (id, counter_id, serial_code, charge_percent, status)
                SELECT next_id,
                       :counterId,
                       'PL-' || :counterCode || '-R' || LPAD(next_id::TEXT, 6, '0'),
                       100,
                       'AVAILABLE'
                FROM (
                    SELECT nextval(pg_get_serial_sequence('battery_units', 'id')) AS next_id
                    FROM generate_series(1, :addedBatteries)
                ) seqs
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_COUNTER_ID, counterId)
                .addValue("counterCode", counterCode)
                .addValue("addedBatteries", addedBatteries);
        jdbcTemplate.update(sql, params);
    }

    public Optional<HoldResponse> findActiveHoldByStudent(String studentCode) {
        String sql = SELECT_HOLD_COLUMNS + """
                WHERE ph.student_code = :studentCode
                  AND ph.status = 'HELD'
                ORDER BY ph.id DESC
                LIMIT 1
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_STUDENT_CODE, studentCode),
                (rs, _) -> toHoldResponse(mapHoldRow(rs))
        ).stream().findFirst();
    }

    public Optional<LoanResponse> findActiveLoanByStudent(String studentCode) {
        String sql = SELECT_LOAN_DTO_COLUMNS + """
                WHERE pl.student_code = :studentCode
                  AND pl.status IN ('ACTIVE', 'OVERDUE')
                ORDER BY pl.id DESC
                LIMIT 1
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_STUDENT_CODE, studentCode),
                (rs, _) -> mapLoanResponse(rs)
        ).stream().findFirst();
    }

    public List<LoanResponse> findReturnedLoansByStudent(String studentCode) {
        String sql = SELECT_LOAN_DTO_COLUMNS + """
                WHERE pl.student_code = :studentCode
                  AND pl.status = 'RETURNED'
                ORDER BY pl.checked_out_at DESC, pl.id DESC
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_STUDENT_CODE, studentCode),
                (rs, _) -> mapLoanResponse(rs)
        );
    }

    public List<LoanResponse> findStaffLoans(Long counterId, List<LoanStatus> statuses, String studentCode) {
        boolean filterStatus = false;
        List<String> statusNames = List.of(LoanStatus.ACTIVE.name());
        if (statuses != null && !statuses.isEmpty()) {
            filterStatus = true;
            statusNames = statuses.stream()
                    .map(status -> status.name())
                    .distinct()
                    .toList();
        }
        String sql = SELECT_LOAN_DTO_COLUMNS + """
                WHERE (:counterId IS NULL OR pl.counter_id = :counterId)
                  AND (:filterStatus = FALSE OR pl.status IN (:statuses))
                  AND (:studentCode IS NULL OR pl.student_code = :studentCode)
                ORDER BY pl.checked_out_at DESC, pl.id DESC
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_COUNTER_ID, counterId, java.sql.Types.BIGINT)
                .addValue("filterStatus", filterStatus)
                .addValue("statuses", statusNames)
                .addValue(PARAM_STUDENT_CODE, studentCode, java.sql.Types.VARCHAR);
        return jdbcTemplate.query(sql, params, (rs, _) -> mapLoanResponse(rs));
    }

    public List<StaffLoanLookupView> lookupCrossCounterActiveLoansByStudentCode(String studentCode) {
        String sql = SELECT_LOAN_LOOKUP_COLUMNS + """
                WHERE pl.status IN ('ACTIVE', 'OVERDUE')
                  AND pl.student_code = :studentCode
                ORDER BY pl.checked_out_at DESC, pl.id DESC
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_STUDENT_CODE, studentCode),
                (rs, _) -> mapLoanLookupView(rs)
        );
    }

    public List<StaffLoanLookupView> lookupCrossCounterActiveLoansByHoldQr(
            String qrPayload,
            String pickupCode,
            String studentCode
    ) {
        String sql = SELECT_LOAN_LOOKUP_COLUMNS + """
                JOIN power_holds ph ON ph.id = pl.hold_id
                WHERE pl.status IN ('ACTIVE', 'OVERDUE')
                  AND (LOWER(ph.qr_payload) = LOWER(:qrPayload) OR ph.pickup_code = UPPER(:pickupCode))
                  AND ph.student_code = :studentCode
                ORDER BY pl.checked_out_at DESC, pl.id DESC
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("qrPayload", qrPayload)
                .addValue(PARAM_PICKUP_CODE, pickupCode)
                .addValue(PARAM_STUDENT_CODE, studentCode);
        return jdbcTemplate.query(sql, params, (rs, _) -> mapLoanLookupView(rs));
    }

    public List<StaffHoldView> findStaffHolds(Long counterId, String studentCode, HoldStatus status, Instant now) {
        HoldStatus effectiveStatus = status == null ? HoldStatus.HELD : status;
        boolean excludeExpired = effectiveStatus == HoldStatus.HELD;
        String sql = SELECT_HOLD_COLUMNS + """
                WHERE (:counterId IS NULL OR ph.counter_id = :counterId)
                  AND (:studentCode IS NULL OR ph.student_code = :studentCode)
                  AND ph.status = :status
                  AND (:excludeExpired = FALSE OR ph.expires_at > :now)
                ORDER BY ph.expires_at ASC, ph.id ASC
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_COUNTER_ID, counterId, java.sql.Types.BIGINT)
                .addValue(PARAM_STUDENT_CODE, studentCode, java.sql.Types.VARCHAR)
                .addValue(PARAM_STATUS, effectiveStatus.name())
                .addValue("excludeExpired", excludeExpired)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        return jdbcTemplate.query(
                sql,
                params,
                (rs, _) -> {
                    HoldRow row = mapHoldRow(rs);
                    return new StaffHoldView(
                            row.id(),
                            row.counterId(),
                            row.counterCode(),
                            row.studentCode(),
                            row.studentName(),
                            row.pickupCode(),
                            row.qrPayload(),
                            row.needExtensionCord(),
                            row.laptopBatteryPercent(),
                            row.status(),
                            row.heldAt(),
                            row.expiresAt(),
                            row.requestedLoanMinutes()
                    );
                }
        );
    }

    public Optional<ExpiredHoldCandidate> expireStaleHoldForStudent(String studentCode, Instant now) {
        String sql = """
                UPDATE power_holds ph
                SET status = 'EXPIRED'
                FROM lending_counters lc
                WHERE ph.counter_id = lc.id
                  AND ph.student_code = :studentCode
                  AND ph.status = 'HELD'
                  AND ph.expires_at <= :now
                RETURNING ph.id, ph.counter_id, ph.student_code, lc.code AS counter_code, ph.need_extension_cord
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_STUDENT_CODE, studentCode)
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now));
        return jdbcTemplate.query(
                sql,
                params,
                (rs, _) -> new ExpiredHoldCandidate(
                        rs.getLong(COL_ID),
                        rs.getLong(COL_COUNTER_ID),
                        rs.getString(COL_STUDENT_CODE),
                        rs.getString(COL_COUNTER_CODE),
                        rs.getBoolean("need_extension_cord")
                )
        ).stream().findFirst();
    }

    public Optional<LoanResponse> findLoanResponseById(long loanId) {
        String sql = SELECT_LOAN_DTO_COLUMNS + """
                WHERE pl.id = :loanId
                """;
        return jdbcTemplate.query(
                sql,
                new MapSqlParameterSource(PARAM_LOAN_ID, loanId),
                (rs, _) -> mapLoanResponse(rs)
        ).stream().findFirst();
    }

    public List<ExpiredHoldCandidate> claimExpiredHolds(Instant now, int batchSize) {
        String sql = """
                SELECT ph.id,
                       ph.counter_id,
                       ph.student_code,
                       lc.code AS counter_code,
                       ph.need_extension_cord
                FROM power_holds ph
                JOIN lending_counters lc ON lc.id = ph.counter_id
                WHERE ph.status = 'HELD'
                  AND ph.expires_at < :now
                ORDER BY ph.expires_at ASC, ph.id ASC
                LIMIT :batchSize
                FOR UPDATE OF ph SKIP LOCKED
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now))
                .addValue("batchSize", batchSize);
        return jdbcTemplate.query(
                sql,
                params,
                (rs, _) -> new ExpiredHoldCandidate(
                        rs.getLong(COL_ID),
                        rs.getLong(COL_COUNTER_ID),
                        rs.getString(COL_STUDENT_CODE),
                        rs.getString(COL_COUNTER_CODE),
                        rs.getBoolean("need_extension_cord")
                )
        );
    }

    public int markHoldsExpired(List<Long> holdIds) {
        if (holdIds.isEmpty()) {
            return 0;
        }
        return jdbcTemplate.update(
                """
                UPDATE power_holds
                SET status = 'EXPIRED'
                WHERE id IN (:holdIds)
                  AND status = 'HELD'
                """,
                new MapSqlParameterSource("holdIds", holdIds)
        );
    }

    public List<Long> claimOverdueLoans(Instant now, int batchSize) {
        String sql = """
                SELECT id
                FROM power_loans
                WHERE status = 'ACTIVE'
                  AND due_at < :now
                ORDER BY due_at ASC, id ASC
                LIMIT :batchSize
                FOR UPDATE SKIP LOCKED
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now))
                .addValue("batchSize", batchSize);
        return jdbcTemplate.queryForList(sql, params, Long.class);
    }

    public List<OverdueLoanCandidate> claimOverdueLoanCandidates(Instant now, int batchSize) {
        String sql = """
                SELECT pl.id,
                       pl.student_code,
                       lc.code AS counter_code,
                       bu.serial_code AS battery_serial
                FROM power_loans pl
                JOIN lending_counters lc ON lc.id = pl.counter_id
                JOIN battery_units bu ON bu.id = pl.battery_unit_id
                WHERE pl.status = 'ACTIVE'
                  AND pl.due_at < :now
                ORDER BY pl.due_at ASC, pl.id ASC
                LIMIT :batchSize
                FOR UPDATE OF pl SKIP LOCKED
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue(PARAM_NOW, JdbcTimeConverters.toOffsetDateTime(now))
                .addValue("batchSize", batchSize);
        return jdbcTemplate.query(
                sql,
                params,
                (rs, _) -> new OverdueLoanCandidate(
                        rs.getLong(COL_ID),
                        rs.getString(COL_STUDENT_CODE),
                        rs.getString(COL_COUNTER_CODE),
                        rs.getString("battery_serial")
                )
        );
    }

    public int markLoansOverdue(List<Long> loanIds) {
        if (loanIds.isEmpty()) {
            return 0;
        }
        return jdbcTemplate.update(
                """
                UPDATE power_loans
                SET status = 'OVERDUE'
                WHERE id IN (:loanIds)
                  AND status = 'ACTIVE'
                """,
                new MapSqlParameterSource("loanIds", loanIds)
        );
    }

    public static HoldResponse toHoldResponse(HoldRow row) {
        return new HoldResponse(
                row.id(),
                row.pickupCode(),
                row.qrPayload(),
                row.counterCode(),
                row.status(),
                row.needExtensionCord(),
                row.heldAt(),
                row.expiresAt(),
                row.requestedLoanMinutes()
        );
    }

    private CounterRow mapCounterRow(ResultSet rs) throws SQLException {
        return new CounterRow(
                rs.getLong(COL_ID),
                rs.getString(COL_CODE),
                rs.getString(COL_BUILDING_CODE),
                rs.getInt(COL_FLOOR_NUMBER),
                rs.getDouble(COL_MAP_X),
                rs.getDouble(COL_MAP_Z),
                rs.getString("location_note_vi"),
                rs.getString("location_note_en"),
                rs.getString("location_note_ja"),
                rs.getInt(COL_AVAIL_BAT),
                rs.getInt(COL_TOTAL_BAT),
                rs.getInt(COL_AVAIL_CORD),
                rs.getInt(COL_TOTAL_CORD),
                new CounterSpecDto(
                        rs.getInt("wattage"),
                        rs.getString("ports_spec"),
                        rs.getString("cables_included"),
                        rs.getBoolean("round_pin_adapter_available"),
                        rs.getString("gaming_180w_advisory")
                )
        );
    }

    private CounterLockState mapCounterLockState(ResultSet rs) throws SQLException {
        return new CounterLockState(
                rs.getLong(COL_ID),
                rs.getString(COL_CODE),
                rs.getString(COL_BUILDING_CODE),
                rs.getInt(COL_FLOOR_NUMBER),
                rs.getDouble(COL_MAP_X),
                rs.getDouble(COL_MAP_Z),
                rs.getInt(COL_AVAIL_BAT),
                rs.getInt(COL_TOTAL_BAT),
                rs.getInt(COL_AVAIL_CORD),
                rs.getInt(COL_TOTAL_CORD)
        );
    }

    private HoldRow mapHoldRow(ResultSet rs) throws SQLException {
        Integer batteryPct = rs.getObject("laptop_battery_percent", Integer.class);
        return new HoldRow(
                rs.getLong(COL_ID),
                rs.getLong(COL_COUNTER_ID),
                rs.getString(COL_COUNTER_CODE),
                rs.getString(COL_STUDENT_CODE),
                rs.getString("student_name"),
                rs.getString("pickup_code"),
                rs.getString("qr_payload"),
                rs.getBoolean("need_extension_cord"),
                batteryPct,
                HoldStatus.valueOf(rs.getString(COL_STATUS)),
                JdbcTimeConverters.toInstant(rs, COL_HELD_AT),
                JdbcTimeConverters.toInstant(rs, COL_EXPIRES_AT),
                rs.getInt("requested_loan_minutes")
        );
    }

    private BatteryUnitRow mapBatteryUnitRow(ResultSet rs) throws SQLException {
        return new BatteryUnitRow(
                rs.getLong(COL_ID),
                rs.getLong(COL_COUNTER_ID),
                rs.getString("serial_code"),
                rs.getInt("charge_percent"),
                BatteryUnitStatus.valueOf(rs.getString(COL_STATUS))
        );
    }

    private LoanResponse mapLoanResponse(ResultSet rs) throws SQLException {
        return new LoanResponse(
                rs.getLong("loan_id"),
                rs.getString(COL_STUDENT_CODE),
                rs.getString(COL_COUNTER_CODE),
                rs.getString("battery_serial"),
                rs.getInt("battery_charge_percent"),
                rs.getBoolean("has_extension_cord"),
                LoanStatus.valueOf(rs.getString(COL_STATUS)),
                JdbcTimeConverters.toInstant(rs, COL_CHECKED_OUT_AT),
                JdbcTimeConverters.toInstant(rs, COL_DUE_AT),
                JdbcTimeConverters.toInstant(rs, COL_RETURNED_AT),
                rs.getInt("extension_count"),
                rs.getInt("max_extensions"),
                rs.getString("condition_note"),
                rs.getInt("requested_loan_minutes")
        );
    }

    private StaffLoanLookupView mapLoanLookupView(ResultSet rs) throws SQLException {
        return new StaffLoanLookupView(
                rs.getLong("loan_id"),
                rs.getString(COL_STUDENT_CODE),
                rs.getLong(COL_COUNTER_ID),
                rs.getString(COL_COUNTER_CODE),
                rs.getString("battery_serial"),
                LoanStatus.valueOf(rs.getString(COL_STATUS)),
                JdbcTimeConverters.toInstant(rs, COL_CHECKED_OUT_AT),
                JdbcTimeConverters.toInstant(rs, COL_DUE_AT),
                rs.getBoolean("has_extension_cord")
        );
    }

    public record CounterRow(
            long id,
            String code,
            String buildingCode,
            int floorNumber,
            double mapX,
            double mapZ,
            String locationNoteVi,
            String locationNoteEn,
            String locationNoteJa,
            int availableBatteries,
            int totalBatteries,
            int availableExtensionCords,
            int totalExtensionCords,
            CounterSpecDto spec
    ) {
    }

    public record CounterLockState(
            long id,
            String code,
            String buildingCode,
            int floorNumber,
            double mapX,
            double mapZ,
            int availableBatteries,
            int totalBatteries,
            int availableExtensionCords,
            int totalExtensionCords
    ) {
    }

    public record HoldRow(
            long id,
            long counterId,
            String counterCode,
            String studentCode,
            String studentName,
            String pickupCode,
            String qrPayload,
            boolean needExtensionCord,
            Integer laptopBatteryPercent,
            HoldStatus status,
            Instant heldAt,
            Instant expiresAt,
            int requestedLoanMinutes
    ) {
        public HoldRow(
                long id,
                long counterId,
                String counterCode,
                String studentCode,
                String pickupCode,
                String qrPayload,
                boolean needExtensionCord,
                Integer laptopBatteryPercent,
                HoldStatus status,
                Instant heldAt,
                Instant expiresAt
        ) {
            this(
                    id,
                    counterId,
                    counterCode,
                    studentCode,
                    null,
                    pickupCode,
                    qrPayload,
                    needExtensionCord,
                    laptopBatteryPercent,
                    status,
                    heldAt,
                    expiresAt,
                    120
            );
        }

        public HoldRow(
                long id,
                long counterId,
                String counterCode,
                String studentCode,
                String pickupCode,
                String qrPayload,
                boolean needExtensionCord,
                Integer laptopBatteryPercent,
                HoldStatus status,
                Instant heldAt,
                Instant expiresAt,
                int requestedLoanMinutes
        ) {
            this(
                    id,
                    counterId,
                    counterCode,
                    studentCode,
                    null,
                    pickupCode,
                    qrPayload,
                    needExtensionCord,
                    laptopBatteryPercent,
                    status,
                    heldAt,
                    expiresAt,
                    requestedLoanMinutes
            );
        }
    }

    public record BatteryUnitRow(
            long id,
            long counterId,
            String serialCode,
            int chargePercent,
            BatteryUnitStatus status
    ) {
    }

    public record LoanLockRow(
            long id,
            long counterId,
            long batteryUnitId,
            Long holdId,
            String studentCode,
            boolean hasExtensionCord,
            LoanStatus status,
            Instant checkedOutAt,
            Instant dueAt,
            Instant returnedAt,
            int extensionCount,
            int maxExtensions,
            String conditionNote,
            int requestedLoanMinutes
    ) {
        public LoanLockRow(
                long id,
                long counterId,
                long batteryUnitId,
                Long holdId,
                String studentCode,
                boolean hasExtensionCord,
                LoanStatus status,
                Instant checkedOutAt,
                Instant dueAt,
                Instant returnedAt,
                int extensionCount,
                int maxExtensions,
                String conditionNote
        ) {
            this(
                    id,
                    counterId,
                    batteryUnitId,
                    holdId,
                    studentCode,
                    hasExtensionCord,
                    status,
                    checkedOutAt,
                    dueAt,
                    returnedAt,
                    extensionCount,
                    maxExtensions,
                    conditionNote,
                    120
            );
        }
    }

    public record LendingSettingsSnapshot(
            boolean allowWalkInUnregisteredCheckout,
            int maxLoanDurationMinutes,
            int loanReminderMinutes,
            int extensionWindowMinutes
    ) {
    }

    public record ExpiredHoldCandidate(
            long holdId,
            long counterId,
            String studentCode,
            String counterCode,
            boolean needExtensionCord
    ) {
        public ExpiredHoldCandidate(long holdId, long counterId, boolean needExtensionCord) {
            this(holdId, counterId, null, null, needExtensionCord);
        }
    }

    public record OverdueLoanCandidate(
            long loanId,
            String studentCode,
            String counterCode,
            String batterySerial
    ) {
    }
}
