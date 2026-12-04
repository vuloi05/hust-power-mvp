package vn.edu.hust.powerlink.topology;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.config.TimeConfig;

class ShiftServiceTest {

    private static final LocalDate TEST_DATE = LocalDate.of(2026, 12, 2);

    private static final List<ClassShiftEntity> SEEDED_SHIFTS = List.of(
            new ClassShiftEntity(
                    1L, "CA_1", "Ca 1 (Tiết 1–3)", "Shift 1", "1限",
                    LocalTime.of(6, 45), LocalTime.of(9, 15), 1
            ),
            new ClassShiftEntity(
                    2L, "CA_2", "Ca 2 (Tiết 4–6)", "Shift 2", "2限",
                    LocalTime.of(9, 20), LocalTime.of(11, 50), 2
            ),
            new ClassShiftEntity(
                    3L, "CA_3", "Ca 3 (Tiết 7–9)", "Shift 3", "3限",
                    LocalTime.of(12, 30), LocalTime.of(15, 0), 3
            ),
            new ClassShiftEntity(
                    4L, "CA_4", "Ca 4 (Tiết 10–12)", "Shift 4", "4限",
                    LocalTime.of(15, 5), LocalTime.of(17, 35), 4
            ),
            new ClassShiftEntity(
                    5L, "SELF_STUDY", "Giờ tự học", "Self-Study Window", "自習時間帯",
                    LocalTime.of(17, 45), LocalTime.of(21, 30), 5
            )
    );

    @ParameterizedTest
    @CsvSource({
            "00:00:00, 0, BETWEEN_SHIFTS, 21:30, 06:45, false, CA_1, 0",
            "06:44:59, 0, BETWEEN_SHIFTS, 21:30, 06:45, false, CA_1, 0",
            "06:45:00, 1, CA_1, 06:45, 09:15, true, CA_2, 1",
            "09:14:59, 1, CA_1, 06:45, 09:15, true, CA_2, 1",
            "09:15:00, 0, BETWEEN_SHIFTS, 09:15, 09:20, false, CA_2, 0",
            "09:19:59, 0, BETWEEN_SHIFTS, 09:15, 09:20, false, CA_2, 0",
            "09:20:00, 2, CA_2, 09:20, 11:50, true, SELF_STUDY, 1",
            "11:49:59, 2, CA_2, 09:20, 11:50, true, SELF_STUDY, 1",
            "11:50:00, 5, SELF_STUDY, 11:50, 12:30, true, CA_3, 1",
            "12:29:59, 5, SELF_STUDY, 11:50, 12:30, true, CA_3, 1",
            "12:30:00, 3, CA_3, 12:30, 15:00, true, CA_4, 1",
            "14:59:59, 3, CA_3, 12:30, 15:00, true, CA_4, 1",
            "15:00:00, 0, BETWEEN_SHIFTS, 15:00, 15:05, false, CA_4, 0",
            "15:04:59, 0, BETWEEN_SHIFTS, 15:00, 15:05, false, CA_4, 0",
            "15:05:00, 4, CA_4, 15:05, 17:35, true, SELF_STUDY, 1",
            "17:34:59, 4, CA_4, 15:05, 17:35, true, SELF_STUDY, 1",
            "17:35:00, 0, BETWEEN_SHIFTS, 17:35, 17:45, false, SELF_STUDY, 0",
            "17:44:59, 0, BETWEEN_SHIFTS, 17:35, 17:45, false, SELF_STUDY, 0",
            "17:45:00, 5, SELF_STUDY, 17:45, 21:30, true, CA_1, 1",
            "21:29:59, 5, SELF_STUDY, 17:45, 21:30, true, CA_1, 1",
            "21:30:00, 0, BETWEEN_SHIFTS, 21:30, 06:45, false, CA_1, 0",
            "23:59:59, 0, BETWEEN_SHIFTS, 21:30, 06:45, false, CA_1, 0"
    })
    void resolvesAllTenHustIntervalsAndExactSecondBoundaries(
            String timeIso,
            long expectedId,
            String expectedCode,
            String expectedStart,
            String expectedEnd,
            boolean expectedActive,
            String expectedNext,
            long expectedActiveCount
    ) {
        ShiftService service = createServiceAt(LocalTime.parse(timeIso));

        CurrentShiftResponse response = service.getCurrentShifts();
        ShiftInfoResponse current = response.currentShift();

        assertThat(current.id()).isEqualTo(expectedId);
        assertThat(current.code()).isEqualTo(expectedCode);
        assertThat(current.startTime()).isEqualTo(expectedStart);
        assertThat(current.endTime()).isEqualTo(expectedEnd);
        assertThat(current.active()).isEqualTo(expectedActive);
        assertThat(current.nextShiftCode()).isEqualTo(expectedNext);
        assertThat(response.allShifts()).hasSize(5);
        assertThat(response.allShifts()).allSatisfy(item -> assertThat(item.nextShiftCode()).isNull());
        long activeCountInList = response.allShifts().stream().filter(item -> item.active()).count();
        assertThat(activeCountInList).isEqualTo(expectedActiveCount);
    }

    @Test
    void resolveTargetShiftUsesNextShiftEndTimeDuringBetweenShiftsAndRejectsSyntheticCode() {
        ShiftService overnightService = createServiceAt(LocalTime.of(22, 10));
        ShiftResolution overnight = overnightService.resolveTargetShift(null);
        assertThat(overnight.shiftCode()).isEqualTo(ShiftCode.CA_1);
        assertThat(overnight.previewNextShift()).isTrue();
        assertThat(overnight.windowEndTime()).isEqualTo(LocalTime.of(9, 15));

        ShiftService middayService = createServiceAt(LocalTime.of(12, 5));
        ShiftResolution midday = middayService.resolveTargetShift(null);
        assertThat(midday.shiftCode()).isEqualTo(ShiftCode.SELF_STUDY);
        assertThat(midday.previewNextShift()).isFalse();
        assertThat(midday.windowEndTime()).isEqualTo(LocalTime.of(12, 30));

        ShiftResolution explicitMiddaySelfStudy = middayService.resolveTargetShift("SELF_STUDY");
        assertThat(explicitMiddaySelfStudy.shiftCode()).isEqualTo(ShiftCode.SELF_STUDY);
        assertThat(explicitMiddaySelfStudy.windowEndTime()).isEqualTo(LocalTime.of(12, 30));

        ShiftService eveningService = createServiceAt(LocalTime.of(18, 0));
        ShiftResolution explicitEveningSelfStudy = eveningService.resolveTargetShift("SELF_STUDY");
        assertThat(explicitEveningSelfStudy.shiftCode()).isEqualTo(ShiftCode.SELF_STUDY);
        assertThat(explicitEveningSelfStudy.windowEndTime()).isEqualTo(LocalTime.of(21, 30));

        assertThatThrownBy(() -> ShiftCode.fromCode("BETWEEN_SHIFTS"))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> ShiftCode.fromCode("INVALID"))
                .isInstanceOf(BadRequestException.class);
    }

    private ShiftService createServiceAt(LocalTime time) {
        ClassShiftRepository repository = mock(ClassShiftRepository.class);
        when(repository.findAllByOrderBySortOrderAsc()).thenReturn(SEEDED_SHIFTS);
        ShiftReferenceLoader loader = new ShiftReferenceLoader(repository);
        ZonedDateTime zoned = ZonedDateTime.of(TEST_DATE, time, TimeConfig.HUST_ZONE);
        Clock fixedClock = Clock.fixed(zoned.toInstant(), TimeConfig.HUST_ZONE);
        return new ShiftService(loader, fixedClock);
    }
}
