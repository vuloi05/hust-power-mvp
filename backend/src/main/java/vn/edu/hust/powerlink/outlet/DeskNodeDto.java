package vn.edu.hust.powerlink.outlet;

import java.time.Instant;
import java.util.List;
import vn.edu.hust.powerlink.topology.OutletType;
import vn.edu.hust.powerlink.vision.DeskAvailabilityProvenance;
import vn.edu.hust.powerlink.vision.VisionDeskStatus;

public record DeskNodeDto(
        long id,
        String deskCode,
        double gridX,
        double gridY,
        double elevationLevel,
        DeskZone zone,
        boolean hasOutlet,
        DeskStatus status,
        int totalPorts,
        int freePorts,
        List<OutletType> outletTypes,
        boolean extensionCordRecommended,
        String activeHolderMasked,
        Instant lastVerifiedAt,
        List<OutletPortDto> ports,
        DeskAvailabilityProvenance provenance,
        VisionDeskStatus visionStatus,
        Instant visionObservedAt,
        String advisoryFlag
) {
    public DeskNodeDto {
        outletTypes = List.copyOf(outletTypes);
        ports = List.copyOf(ports);
    }

    public DeskNodeDto(
            long id,
            String deskCode,
            double gridX,
            double gridY,
            double elevationLevel,
            DeskZone zone,
            boolean hasOutlet,
            DeskStatus status,
            int totalPorts,
            int freePorts,
            List<OutletType> outletTypes,
            boolean extensionCordRecommended,
            String activeHolderMasked,
            Instant lastVerifiedAt,
            List<OutletPortDto> ports
    ) {
        this(
                id,
                deskCode,
                gridX,
                gridY,
                elevationLevel,
                zone,
                hasOutlet,
                status,
                totalPorts,
                freePorts,
                outletTypes,
                extensionCordRecommended,
                activeHolderMasked,
                lastVerifiedAt,
                ports,
                DeskAvailabilityProvenance.DEFAULT,
                VisionDeskStatus.UNMONITORED,
                null,
                null
        );
    }
}
