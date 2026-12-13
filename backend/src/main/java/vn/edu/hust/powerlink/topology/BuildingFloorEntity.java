package vn.edu.hust.powerlink.topology;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "building_floors")
public class BuildingFloorEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "building_id", nullable = false)
    private Long buildingId;

    @Column(name = "floor_number", nullable = false)
    private int floorNumber;

    @Column(name = "function_code", nullable = false, length = 40)
    private String functionCode;

    @Column(name = "label_vi", nullable = false, length = 160)
    private String labelVi;

    @Column(name = "label_en", nullable = false, length = 160)
    private String labelEn;

    @Column(name = "label_ja", nullable = false, length = 160)
    private String labelJa;

    @Column(name = "has_verified_rooms", nullable = false)
    private boolean hasVerifiedRooms;

    @Column(name = "verification_note_vi", length = 240)
    private String verificationNoteVi;

    @Column(name = "verification_note_en", length = 240)
    private String verificationNoteEn;

    @Column(name = "verification_note_ja", length = 240)
    private String verificationNoteJa;

    protected BuildingFloorEntity() {
    }

    public Long getId() {
        return id;
    }

    public Long getBuildingId() {
        return buildingId;
    }

    public int getFloorNumber() {
        return floorNumber;
    }

    public String getFunctionCode() {
        return functionCode;
    }

    public String getLabelVi() {
        return labelVi;
    }

    public String getLabelEn() {
        return labelEn;
    }

    public String getLabelJa() {
        return labelJa;
    }

    public boolean isHasVerifiedRooms() {
        return hasVerifiedRooms;
    }

    public String getVerificationNoteVi() {
        return verificationNoteVi;
    }

    public String getVerificationNoteEn() {
        return verificationNoteEn;
    }

    public String getVerificationNoteJa() {
        return verificationNoteJa;
    }
}
