package vn.edu.hust.powerlink.common.util;

public final class CampusDistanceCalculator {

    public static final double METERS_PER_UNIT = 4.2;
    public static final double WALKING_SPEED_METERS_PER_MINUTE = 75.0;
    private static final double DECIMAL_ROUNDING_SCALE = 10.0;

    private CampusDistanceCalculator() {
    }

    public static double distanceMeters(double x1, double z1, double x2, double z2) {
        double rawMeters = Math.hypot(x2 - x1, z2 - z1) * METERS_PER_UNIT;
        return Math.round(rawMeters * DECIMAL_ROUNDING_SCALE) / DECIMAL_ROUNDING_SCALE;
    }

    public static int estimatedWalkMinutes(double distanceMeters) {
        if (distanceMeters <= 0.0) {
            return 0;
        }
        return Math.max(1, (int) Math.round(distanceMeters / WALKING_SPEED_METERS_PER_MINUTE));
    }
}
