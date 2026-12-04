package vn.edu.hust.powerlink.lending;

public record CounterSpecDto(
        int wattage,
        String ports,
        String cablesIncluded,
        boolean roundPinAdapterAvailable,
        String gaming180wAdvisory
) {
}
