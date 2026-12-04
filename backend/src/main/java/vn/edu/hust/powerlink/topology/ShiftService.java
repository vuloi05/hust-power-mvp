package vn.edu.hust.powerlink.topology;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.powerlink.common.validation.InputGuards;
import vn.edu.hust.powerlink.config.TimeConfig;

@Service
@Transactional(readOnly = true)
public class ShiftService {

    public static final String BETWEEN_SHIFTS_CODE = "BETWEEN_SHIFTS";

    private static final DateTimeFormatter TIME_FORMATTER = DateTimeFormatter.ofPattern("HH:mm");
    private static final LocalTime T_06_45 = LocalTime.of(6, 45);
    private static final LocalTime T_09_15 = LocalTime.of(9, 15);
    private static final LocalTime T_09_20 = LocalTime.of(9, 20);
    private static final LocalTime T_11_50 = LocalTime.of(11, 50);
    private static final LocalTime T_12_30 = LocalTime.of(12, 30);
    private static final LocalTime T_15_00 = LocalTime.of(15, 0);
    private static final LocalTime T_15_05 = LocalTime.of(15, 5);
    private static final LocalTime T_17_35 = LocalTime.of(17, 35);
    private static final LocalTime T_17_45 = LocalTime.of(17, 45);
    private static final LocalTime T_21_30 = LocalTime.of(21, 30);

    private static final String BETWEEN_VI = "Chuyển tiếp giữa ca";
    private static final String BETWEEN_EN = "Transition Between Shifts";
    private static final String BETWEEN_JA = "シフト切替中";

    private final ShiftReferenceLoader shiftReferenceLoader;
    private final Clock clock;

    public ShiftService(ShiftReferenceLoader shiftReferenceLoader, Clock clock) {
        this.shiftReferenceLoader = shiftReferenceLoader;
        this.clock = clock;
    }

    public CurrentShiftResponse getCurrentShifts() {
        List<ClassShiftEntity> shifts = shiftReferenceLoader.loadAllShifts();
        Map<String, ClassShiftEntity> byCode = shifts.stream()
                .collect(Collectors.toMap(shift -> shift.getCode(), Function.identity()));

        ZonedDateTime nowIct = Instant.now(clock).atZone(TimeConfig.HUST_ZONE);
        WindowMatch match = resolveWindow(nowIct.toLocalTime());

        ShiftInfoResponse currentShift = toCurrentShiftInfo(match, byCode);
        String activeCode = match.active() ? match.resolvedShift().name() : null;
        List<ShiftInfoResponse> allShifts = shifts.stream()
                .map(entity -> new ShiftInfoResponse(
                        entity.getId(),
                        entity.getCode(),
                        entity.getNameVi(),
                        entity.getNameEn(),
                        entity.getNameJa(),
                        TIME_FORMATTER.format(entity.getStartTime()),
                        TIME_FORMATTER.format(entity.getEndTime()),
                        entity.getCode().equals(activeCode),
                        null
                ))
                .toList();

        return new CurrentShiftResponse(currentShift, allShifts);
    }

    public ShiftResolution resolveTargetShift(String requestedShiftCode) {
        InputGuards.rejectNullBytes("shiftCode", requestedShiftCode);
        List<ClassShiftEntity> shifts = shiftReferenceLoader.loadAllShifts();
        Map<String, ClassShiftEntity> byCode = shifts.stream()
                .collect(Collectors.toMap(shift -> shift.getCode(), Function.identity()));
        ZonedDateTime nowIct = Instant.now(clock).atZone(TimeConfig.HUST_ZONE);

        WindowMatch match = resolveWindow(nowIct.toLocalTime());
        if (requestedShiftCode != null && !requestedShiftCode.isBlank()) {
            ShiftCode explicitShift = ShiftCode.fromCode(requestedShiftCode);
            ClassShiftEntity entity = requireEntity(byCode, explicitShift);
            // Midday SELF_STUDY [11:50, 12:30) ends at 12:30 rather than the evening row's 21:30 end_time.
            LocalTime explicitEnd = (explicitShift == ShiftCode.SELF_STUDY
                    && match.active()
                    && match.resolvedShift() == ShiftCode.SELF_STUDY)
                    ? match.windowEnd()
                    : entity.getEndTime();
            return new ShiftResolution(entity, explicitShift, false, explicitEnd, nowIct);
        }

        ShiftCode effectiveShift = match.active() ? match.resolvedShift() : match.nextShift();
        ClassShiftEntity entity = requireEntity(byCode, effectiveShift);
        LocalTime effectiveEnd = match.active() ? match.windowEnd() : entity.getEndTime();
        return new ShiftResolution(entity, effectiveShift, !match.active(), effectiveEnd, nowIct);
    }

    private ShiftInfoResponse toCurrentShiftInfo(WindowMatch match, Map<String, ClassShiftEntity> byCode) {
        if (match.active()) {
            ClassShiftEntity entity = requireEntity(byCode, match.resolvedShift());
            return new ShiftInfoResponse(
                    entity.getId(),
                    entity.getCode(),
                    entity.getNameVi(),
                    entity.getNameEn(),
                    entity.getNameJa(),
                    TIME_FORMATTER.format(match.windowStart()),
                    TIME_FORMATTER.format(match.windowEnd()),
                    true,
                    match.nextShift().name()
            );
        }
        return new ShiftInfoResponse(
                0L,
                BETWEEN_SHIFTS_CODE,
                BETWEEN_VI,
                BETWEEN_EN,
                BETWEEN_JA,
                TIME_FORMATTER.format(match.windowStart()),
                TIME_FORMATTER.format(match.windowEnd()),
                false,
                match.nextShift().name()
        );
    }

    private ClassShiftEntity requireEntity(Map<String, ClassShiftEntity> byCode, ShiftCode shiftCode) {
        ClassShiftEntity entity = byCode.get(shiftCode.name());
        if (entity == null) {
            throw new IllegalStateException("Missing seeded class_shifts row for code " + shiftCode.name());
        }
        return entity;
    }

    // Half-open [start, end) intervals across the full 24h HUST academic & self-study cycle.
    private WindowMatch resolveWindow(LocalTime time) {
        if (!time.isBefore(T_06_45) && time.isBefore(T_09_15)) {
            return new WindowMatch(true, ShiftCode.CA_1, ShiftCode.CA_2, T_06_45, T_09_15);
        }
        if (!time.isBefore(T_09_15) && time.isBefore(T_09_20)) {
            return new WindowMatch(false, null, ShiftCode.CA_2, T_09_15, T_09_20);
        }
        if (!time.isBefore(T_09_20) && time.isBefore(T_11_50)) {
            return new WindowMatch(true, ShiftCode.CA_2, ShiftCode.SELF_STUDY, T_09_20, T_11_50);
        }
        if (!time.isBefore(T_11_50) && time.isBefore(T_12_30)) {
            return new WindowMatch(true, ShiftCode.SELF_STUDY, ShiftCode.CA_3, T_11_50, T_12_30);
        }
        if (!time.isBefore(T_12_30) && time.isBefore(T_15_00)) {
            return new WindowMatch(true, ShiftCode.CA_3, ShiftCode.CA_4, T_12_30, T_15_00);
        }
        if (!time.isBefore(T_15_00) && time.isBefore(T_15_05)) {
            return new WindowMatch(false, null, ShiftCode.CA_4, T_15_00, T_15_05);
        }
        if (!time.isBefore(T_15_05) && time.isBefore(T_17_35)) {
            return new WindowMatch(true, ShiftCode.CA_4, ShiftCode.SELF_STUDY, T_15_05, T_17_35);
        }
        if (!time.isBefore(T_17_35) && time.isBefore(T_17_45)) {
            return new WindowMatch(false, null, ShiftCode.SELF_STUDY, T_17_35, T_17_45);
        }
        if (!time.isBefore(T_17_45) && time.isBefore(T_21_30)) {
            return new WindowMatch(true, ShiftCode.SELF_STUDY, ShiftCode.CA_1, T_17_45, T_21_30);
        }
        // Overnight [21:30, 06:45) transitions cleanly to next day's CA_1; endTime stays 09:15 when previewing CA_1.
        return new WindowMatch(false, null, ShiftCode.CA_1, T_21_30, T_06_45);
    }

    private record WindowMatch(
            boolean active,
            ShiftCode resolvedShift,
            ShiftCode nextShift,
            LocalTime windowStart,
            LocalTime windowEnd
    ) {
    }
}
