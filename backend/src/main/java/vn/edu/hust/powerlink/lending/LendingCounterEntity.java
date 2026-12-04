package vn.edu.hust.powerlink.lending;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "lending_counters")
public class LendingCounterEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "code", nullable = false, unique = true, length = 32)
    private String code;

    @Column(name = "building_id", nullable = false)
    private Long buildingId;

    @Column(name = "floor_number", nullable = false)
    private int floorNumber;

    @Column(name = "location_note_vi", nullable = false, length = 255)
    private String locationNoteVi;

    @Column(name = "location_note_en", nullable = false, length = 255)
    private String locationNoteEn;

    @Column(name = "location_note_ja", nullable = false, length = 255)
    private String locationNoteJa;

    @Column(name = "available_batteries", nullable = false)
    private int availableBatteries;

    @Column(name = "total_batteries", nullable = false)
    private int totalBatteries;

    @Column(name = "available_extension_cords", nullable = false)
    private int availableExtensionCords;

    @Column(name = "total_extension_cords", nullable = false)
    private int totalExtensionCords;

    @Column(name = "wattage", nullable = false)
    private int wattage;

    @Column(name = "ports_spec", nullable = false, length = 120)
    private String portsSpec;

    @Column(name = "cables_included", nullable = false, length = 255)
    private String cablesIncluded;

    @Column(name = "round_pin_adapter_available", nullable = false)
    private boolean roundPinAdapterAvailable;

    @Column(name = "gaming_180w_advisory", nullable = false, length = 500)
    private String gaming180wAdvisory;

    protected LendingCounterEntity() {
    }

    public Long getId() {
        return id;
    }

    public String getCode() {
        return code;
    }

    public Long getBuildingId() {
        return buildingId;
    }

    public int getFloorNumber() {
        return floorNumber;
    }

    public String getLocationNoteVi() {
        return locationNoteVi;
    }

    public String getLocationNoteEn() {
        return locationNoteEn;
    }

    public String getLocationNoteJa() {
        return locationNoteJa;
    }

    public int getAvailableBatteries() {
        return availableBatteries;
    }

    public int getTotalBatteries() {
        return totalBatteries;
    }

    public int getAvailableExtensionCords() {
        return availableExtensionCords;
    }

    public int getTotalExtensionCords() {
        return totalExtensionCords;
    }

    public int getWattage() {
        return wattage;
    }

    public String getPortsSpec() {
        return portsSpec;
    }

    public String getCablesIncluded() {
        return cablesIncluded;
    }

    public boolean isRoundPinAdapterAvailable() {
        return roundPinAdapterAvailable;
    }

    public String getGaming180wAdvisory() {
        return gaming180wAdvisory;
    }
}
