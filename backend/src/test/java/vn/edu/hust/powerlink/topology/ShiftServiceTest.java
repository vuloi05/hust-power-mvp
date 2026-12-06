package vn.edu.hust.powerlink.topology;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.env.MockEnvironment;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.ConflictException;
import vn.edu.hust.powerlink.config.PowerlinkShiftProperties;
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

    @Test
    void resolveCheckInShiftEnforcesGraceRuleAndSeparatesMiddaySelfStudyFromEvening() {
        // 14:17 ICT is inside CA_3 -> CA_3 succeeds, CA_1 fails 409 INVALID_STATE_TRANSITION.
        ShiftService afternoonService = createServiceAt(LocalTime.of(14, 17));
        assertThat(afternoonService.resolveCheckInShift(null).shiftCode()).isEqualTo(ShiftCode.CA_3);
        assertThat(afternoonService.resolveCheckInShift("CA_3").windowEndTime())
                .isEqualTo(LocalTime.of(15, 0));
        assertThatThrownBy(() -> afternoonService.resolveCheckInShift("CA_1"))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "INVALID_STATE_TRANSITION");

        // 11:40 ICT (10m before midday SELF_STUDY 11:50-12:30): explicit SELF_STUDY resolves to 12:30 (NOT 21:30).
        ShiftService preMiddayService = createServiceAt(LocalTime.of(11, 40));
        assertThat(preMiddayService.resolveCheckInShift(null).shiftCode()).isEqualTo(ShiftCode.CA_2);
        ShiftResolution middayGrace = preMiddayService.resolveCheckInShift("SELF_STUDY");
        assertThat(middayGrace.shiftCode()).isEqualTo(ShiftCode.SELF_STUDY);
        assertThat(middayGrace.windowEndTime()).isEqualTo(LocalTime.of(12, 30));

        // 17:38 ICT (inter-shift before evening SELF_STUDY 17:45-21:30): SELF_STUDY resolves to 21:30, CA_4 rejected.
        ShiftService eveningGapService = createServiceAt(LocalTime.of(17, 38));
        assertThat(eveningGapService.resolveCheckInShift(null).windowEndTime()).isEqualTo(LocalTime.of(21, 30));
        assertThatThrownBy(() -> eveningGapService.resolveCheckInShift("CA_4"))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "INVALID_STATE_TRANSITION");

        // 06:35 ICT (10m before CA_1 06:45): auto-resolves to CA_1; 22:00 ICT closes all shifts.
        ShiftService earlyGraceService = createServiceAt(LocalTime.of(6, 35));
        assertThat(earlyGraceService.resolveCheckInShift(null).shiftCode()).isEqualTo(ShiftCode.CA_1);
        CurrentShiftResponse earlyGraceResponse = earlyGraceService.getCurrentShifts();
        assertThat(earlyGraceResponse.currentShift().code()).isEqualTo(ShiftService.BETWEEN_SHIFTS_CODE);
        assertThat(earlyGraceResponse.checkInOpen()).isTrue();
        assertThat(earlyGraceResponse.activeCheckInShiftCode()).isEqualTo("CA_1");

        ShiftService nightService = createServiceAt(LocalTime.of(22, 0));
        assertThatThrownBy(() -> nightService.resolveCheckInShift(null))
                .isInstanceOf(ConflictException.class)
                .hasFieldOrPropertyWithValue("code", "INVALID_STATE_TRANSITION");
        CurrentShiftResponse nightResponse = nightService.getCurrentShifts();
        assertThat(nightResponse.checkInOpen()).isFalse();
        assertThat(nightResponse.activeCheckInShiftCode()).isNull();
    }

    @ParameterizedTest
    @CsvSource({
            "23:59:59, false, ",
            "06:29:59, false, ",
            "06:30:00, true, CA_1",
            "09:15:00, true, CA_2",
            "21:30:00, false, "
    })
    void checkInOpenAndActiveCheckInShiftCodeRespectExactGraceBoundaries(
            String timeIso,
            boolean expectedCheckInOpen,
            String expectedActiveShiftCode
    ) {
        CurrentShiftResponse response = createServiceAt(LocalTime.parse(timeIso)).getCurrentShifts();
        assertThat(response.checkInOpen()).isEqualTo(expectedCheckInOpen);
        assertThat(response.activeCheckInShiftCode()).isEqualTo(expectedActiveShiftCode);
    }

    @Test
    void timeConfigRejectsFixedInstantInProdProfileAndAllowsInNonProd() {
        TimeConfig config = new TimeConfig();
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");
        assertThatThrownBy(() -> config.clock("2026-12-02T03:00:00Z", prodEnv))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("prod");

        MockEnvironment devEnv = new MockEnvironment();
        devEnv.setActiveProfiles("dev");
        Clock fixed = config.clock("2026-12-02T03:00:00Z", devEnv);
        assertThat(fixed.instant()).isEqualTo(Instant.parse("2026-12-02T03:00:00Z"));
    }

    @ParameterizedTest
    @CsvSource({
            "2026-12-02, 06:29:59, 2026-12-02, 06:30:00",
            "2026-12-02, 06:30:00, 2026-12-02, 06:45:00",
            "2026-12-02, 06:44:59, 2026-12-02, 06:45:00",
            "2026-12-02, 06:45:00, 2026-12-02, 09:15:00",
            "2026-12-02, 09:00:00, 2026-12-02, 09:15:00",
            "2026-12-02, 09:15:00, 2026-12-02, 09:20:00",
            "2026-12-02, 09:20:00, 2026-12-02, 11:50:00",
            "2026-12-02, 11:50:00, 2026-12-02, 12:30:00",
            "2026-12-02, 12:30:00, 2026-12-02, 15:00:00",
            "2026-12-02, 15:00:00, 2026-12-02, 15:05:00",
            "2026-12-02, 15:05:00, 2026-12-02, 17:35:00",
            "2026-12-02, 17:35:00, 2026-12-02, 17:45:00",
            "2026-12-02, 17:45:00, 2026-12-02, 21:30:00",
            "2026-12-02, 21:29:59, 2026-12-02, 21:30:00",
            "2026-12-02, 21:30:00, 2026-12-03, 06:30:00",
            "2026-12-02, 22:00:00, 2026-12-03, 06:30:00",
            "2026-12-02, 23:59:59, 2026-12-03, 06:30:00",
            "2026-12-03, 00:00:00, 2026-12-03, 06:30:00",
            "2026-12-03, 02:00:00, 2026-12-03, 06:30:00"
    })
    void computesNextBoundaryAtInHustZoneIncludingAcrossMidnight(
            String currentDateIso,
            String currentTimeIso,
            String expectedDateIso,
            String expectedTimeIso
    ) {
        ShiftService service = createServiceAt(
                LocalDate.parse(currentDateIso),
                LocalTime.parse(currentTimeIso),
                PowerlinkShiftProperties.DEFAULT_EARLY_CHECK_IN_GRACE_MINUTES
        );

        CurrentShiftResponse response = service.getCurrentShifts();
        Instant expectedBoundary = ZonedDateTime.of(
                LocalDate.parse(expectedDateIso),
                LocalTime.parse(expectedTimeIso),
                TimeConfig.HUST_ZONE
        ).toInstant();

        assertThat(response.nextBoundaryAt()).isEqualTo(expectedBoundary);
    }

    @ParameterizedTest
    @CsvSource({
            "0, 2026-12-02, 22:00:00, 2026-12-03, 06:45:00",
            "0, 2026-12-03, 02:00:00, 2026-12-03, 06:45:00",
            "0, 2026-12-02, 06:40:00, 2026-12-02, 06:45:00",
            "0, 2026-12-02, 09:16:00, 2026-12-02, 09:20:00",
            "0, 2026-12-02, 15:01:00, 2026-12-02, 15:05:00",
            "0, 2026-12-02, 17:40:00, 2026-12-02, 17:45:00",
            "2, 2026-12-02, 22:00:00, 2026-12-03, 06:43:00",
            "2, 2026-12-03, 02:00:00, 2026-12-03, 06:43:00",
            "2, 2026-12-02, 06:40:00, 2026-12-02, 06:43:00",
            "2, 2026-12-02, 06:43:00, 2026-12-02, 06:45:00",
            "2, 2026-12-02, 09:16:00, 2026-12-02, 09:18:00",
            "2, 2026-12-02, 09:18:00, 2026-12-02, 09:20:00",
            "2, 2026-12-02, 15:01:00, 2026-12-02, 15:03:00",
            "2, 2026-12-02, 17:40:00, 2026-12-02, 17:43:00",
            "2, 2026-12-02, 17:43:00, 2026-12-02, 17:45:00"
    })
    void computesNextBoundaryAtRespectingSmallEarlyCheckInGraceMinutes(
            int graceMinutes,
            String currentDateIso,
            String currentTimeIso,
            String expectedDateIso,
            String expectedTimeIso
    ) {
        ShiftService service = createServiceAt(
                LocalDate.parse(currentDateIso),
                LocalTime.parse(currentTimeIso),
                graceMinutes
        );

        CurrentShiftResponse response = service.getCurrentShifts();
        Instant expectedBoundary = ZonedDateTime.of(
                LocalDate.parse(expectedDateIso),
                LocalTime.parse(expectedTimeIso),
                TimeConfig.HUST_ZONE
        ).toInstant();

        assertThat(response.nextBoundaryAt()).isEqualTo(expectedBoundary);
    }

    @Test
    void currentShiftResponseLegacyConstructorsDefaultNextBoundaryAtToNullAndOmitWhenSerialized() {
        ShiftInfoResponse shift = new ShiftInfoResponse(
                1L, "CA_1", "Ca 1", "Shift 1", "1限", "06:45", "09:15", true, "CA_2"
        );
        CurrentShiftResponse twoArg = new CurrentShiftResponse(shift, List.of(shift));
        CurrentShiftResponse fourArg = new CurrentShiftResponse(shift, List.of(shift), true, "CA_1");

        assertThat(twoArg.nextBoundaryAt()).isNull();
        assertThat(fourArg.nextBoundaryAt()).isNull();

        JsonMapper mapper = JsonMapper.builder().build();
        JsonNode serialized = mapper.readTree(mapper.writeValueAsString(fourArg));
        assertThat(serialized.has("nextBoundaryAt")).isFalse();
    }

    private ShiftService createServiceAt(LocalTime time) {
        return createServiceAt(TEST_DATE, time, PowerlinkShiftProperties.DEFAULT_EARLY_CHECK_IN_GRACE_MINUTES);
    }

    private ShiftService createServiceAt(LocalDate date, LocalTime time, int graceMinutes) {
        ClassShiftRepository repository = mock(ClassShiftRepository.class);
        when(repository.findAllByOrderBySortOrderAsc()).thenReturn(SEEDED_SHIFTS);
        ShiftReferenceLoader loader = new ShiftReferenceLoader(repository);
        ZonedDateTime zoned = ZonedDateTime.of(date, time, TimeConfig.HUST_ZONE);
        Clock fixedClock = Clock.fixed(zoned.toInstant(), TimeConfig.HUST_ZONE);
        return new ShiftService(loader, fixedClock, new PowerlinkShiftProperties(graceMinutes));
    }
}
