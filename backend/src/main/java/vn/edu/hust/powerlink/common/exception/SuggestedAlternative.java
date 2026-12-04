package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.io.Serializable;

public record SuggestedAlternative(
        long counterId,
        String counterCode,
        String buildingCode,
        int floorNumber,
        int availableBatteries,
        int availableExtensionCords
) implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;
}
