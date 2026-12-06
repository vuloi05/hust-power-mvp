package vn.edu.hust.powerlink.lending;

public record BatteryUnitView(
        long id,
        long counterId,
        String serialCode,
        int chargePercent,
        BatteryUnitStatus status
) {
}
