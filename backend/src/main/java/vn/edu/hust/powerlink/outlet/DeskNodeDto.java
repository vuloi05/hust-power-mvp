package vn.edu.hust.powerlink.outlet;

import java.time.Instant;
import java.util.List;
import vn.edu.hust.powerlink.topology.OutletType;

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
        List<OutletPortDto> ports
) {
    public DeskNodeDto {
        outletTypes = List.copyOf(outletTypes);
        ports = List.copyOf(ports);
    }
}
