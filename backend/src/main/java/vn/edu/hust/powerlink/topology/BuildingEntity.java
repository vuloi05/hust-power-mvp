package vn.edu.hust.powerlink.topology;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "buildings")
public class BuildingEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "code", nullable = false, unique = true, length = 16)
    private String code;

    @Column(name = "name_vi", nullable = false, length = 160)
    private String nameVi;

    @Column(name = "name_en", nullable = false, length = 160)
    private String nameEn;

    @Column(name = "name_ja", nullable = false, length = 160)
    private String nameJa;

    @Column(name = "zone", nullable = false, length = 64)
    private String zone;

    @Column(name = "powerlink_enabled", nullable = false)
    private boolean powerlinkEnabled;

    @Column(name = "map_x", nullable = false)
    private double mapX;

    @Column(name = "map_z", nullable = false)
    private double mapZ;

    @Column(name = "footprint_w", nullable = false)
    private double footprintW;

    @Column(name = "footprint_d", nullable = false)
    private double footprintD;

    @Column(name = "floor_count", nullable = false)
    private int floorCount;

    @Column(name = "height", nullable = false)
    private double height;

    @Column(name = "silhouette_type", nullable = false, length = 64)
    private String silhouetteType;

    @Column(name = "architectural_cues", nullable = false, length = 500)
    private String architecturalCues;

    protected BuildingEntity() {
    }

    public BuildingEntity(
            Long id,
            String code,
            String nameVi,
            String nameEn,
            String nameJa,
            String zone,
            boolean powerlinkEnabled,
            double mapX,
            double mapZ,
            double footprintW,
            double footprintD,
            int floorCount,
            double height,
            String silhouetteType,
            String architecturalCues
    ) {
        this.id = id;
        this.code = code;
        this.nameVi = nameVi;
        this.nameEn = nameEn;
        this.nameJa = nameJa;
        this.zone = zone;
        this.powerlinkEnabled = powerlinkEnabled;
        this.mapX = mapX;
        this.mapZ = mapZ;
        this.footprintW = footprintW;
        this.footprintD = footprintD;
        this.floorCount = floorCount;
        this.height = height;
        this.silhouetteType = silhouetteType;
        this.architecturalCues = architecturalCues;
    }

    public Long getId() {
        return id;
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

    public String getZone() {
        return zone;
    }

    public boolean isPowerlinkEnabled() {
        return powerlinkEnabled;
    }

    public double getMapX() {
        return mapX;
    }

    public double getMapZ() {
        return mapZ;
    }

    public double getFootprintW() {
        return footprintW;
    }

    public double getFootprintD() {
        return footprintD;
    }

    public int getFloorCount() {
        return floorCount;
    }

    public double getHeight() {
        return height;
    }

    public String getSilhouetteType() {
        return silhouetteType;
    }

    public String getArchitecturalCues() {
        return architecturalCues;
    }
}
