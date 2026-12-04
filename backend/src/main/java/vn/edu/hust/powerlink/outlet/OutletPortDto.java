package vn.edu.hust.powerlink.outlet;

import vn.edu.hust.powerlink.topology.OutletType;

public record OutletPortDto(
        long id,
        int portIndex,
        OutletType outletType,
        PortStatus status
) {
}
