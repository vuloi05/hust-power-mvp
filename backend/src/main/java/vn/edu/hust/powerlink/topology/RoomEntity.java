package vn.edu.hust.powerlink.topology;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "rooms")
public class RoomEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "building_id", nullable = false)
    private Long buildingId;

    @Column(name = "code", nullable = false, unique = true, length = 32)
    private String code;

    @Column(name = "name_vi", nullable = false, length = 160)
    private String nameVi;

    @Column(name = "name_en", nullable = false, length = 160)
    private String nameEn;

    @Column(name = "name_ja", nullable = false, length = 160)
    private String nameJa;

    @Column(name = "floor_number", nullable = false)
    private int floorNumber;

    @Enumerated(EnumType.STRING)
    @Column(name = "room_profile", nullable = false, length = 32)
    private RoomProfile roomProfile;

    @Column(name = "capacity_seats")
    private Integer capacitySeats;

    @Column(name = "layout_width", nullable = false)
    private double layoutWidth;

    @Column(name = "layout_height", nullable = false)
    private double layoutHeight;

    @Enumerated(EnumType.STRING)
    @Column(name = "noise_level", nullable = false, length = 32)
    private NoiseLevel noiseLevel;

    @Column(name = "has_near_window", nullable = false)
    private boolean hasNearWindow;

    @Column(name = "is_estimated", nullable = false)
    private boolean estimated;

    @Column(name = "view_only", nullable = false)
    private boolean viewOnly;

    @Column(name = "source_ref", length = 120)
    private String sourceRef;

    protected RoomEntity() {
    }

    public Long getId() {
        return id;
    }

    public Long getBuildingId() {
        return buildingId;
    }

    public String getCode() {
        return code;
    }

    public String getNameVi() {
        return nameVi;
    }

    public String getNameEn() {
        return nameEn;
    }

    public String getNameJa() {
        return nameJa;
    }

    public int getFloorNumber() {
        return floorNumber;
    }

    public RoomProfile getRoomProfile() {
        return roomProfile;
    }

    public Integer getCapacitySeats() {
        return capacitySeats;
    }

    public double getLayoutWidth() {
        return layoutWidth;
    }

    public double getLayoutHeight() {
        return layoutHeight;
    }

    public NoiseLevel getNoiseLevel() {
        return noiseLevel;
    }

    public boolean isHasNearWindow() {
        return hasNearWindow;
    }

    public boolean isEstimated() {
        return estimated;
    }

    public boolean isViewOnly() {
        return viewOnly;
    }

    public String getSourceRef() {
        return sourceRef;
    }
}
