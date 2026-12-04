package vn.edu.hust.powerlink.lending;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "battery_units")
public class BatteryUnitEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "counter_id", nullable = false)
    private Long counterId;

    @Column(name = "serial_code", nullable = false, unique = true, length = 64)
    private String serialCode;

    @Column(name = "charge_percent", nullable = false)
    private int chargePercent;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private BatteryUnitStatus status;

    protected BatteryUnitEntity() {
    }

    public Long getId() {
        return id;
    }

    public Long getCounterId() {
        return counterId;
    }

    public String getSerialCode() {
        return serialCode;
    }

    public int getChargePercent() {
        return chargePercent;
    }

    public BatteryUnitStatus getStatus() {
        return status;
    }
}
