package vn.edu.hust.powerlink.outlet;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import vn.edu.hust.powerlink.topology.OutletType;

@Entity
@Table(name = "outlet_ports")
public class OutletPortEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "desk_id", nullable = false)
    private Long deskId;

    @Column(name = "port_index", nullable = false)
    private int portIndex;

    @Enumerated(EnumType.STRING)
    @Column(name = "outlet_type", nullable = false, length = 32)
    private OutletType outletType;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private PortStatus status;

    protected OutletPortEntity() {
    }

    public Long getId() {
        return id;
    }

    public Long getDeskId() {
        return deskId;
    }

    public int getPortIndex() {
        return portIndex;
    }

    public OutletType getOutletType() {
        return outletType;
    }

    public PortStatus getStatus() {
        return status;
    }
}
