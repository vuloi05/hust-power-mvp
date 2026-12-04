package vn.edu.hust.powerlink.common.util;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class CampusDistanceCalculatorTest {

    @Test
    void computesEuclideanCampusDistanceInMeters() {
        assertThat(CampusDistanceCalculator.distanceMeters(0.0, 0.0, 3.0, 4.0))
                .isEqualTo(21.0);
        assertThat(CampusDistanceCalculator.distanceMeters(-2.0, 14.0, -2.0, 14.0))
                .isEqualTo(0.0);

        double d9ToTc = CampusDistanceCalculator.distanceMeters(18.0, 10.0, 38.0, 44.0);
        assertThat(d9ToTc).isBetween(165.0, 166.5);
    }

    @Test
    void estimatesWalkingMinutesWithZeroFloorAtOrigin() {
        assertThat(CampusDistanceCalculator.estimatedWalkMinutes(0.0)).isZero();
        assertThat(CampusDistanceCalculator.estimatedWalkMinutes(21.0)).isEqualTo(1);
        assertThat(CampusDistanceCalculator.estimatedWalkMinutes(375.0)).isEqualTo(5);
    }
}
