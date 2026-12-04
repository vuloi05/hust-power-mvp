package vn.edu.hust.powerlink.outlet;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "desks")
public class DeskEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "room_id", nullable = false)
    private Long roomId;

    @Column(name = "desk_code", nullable = false, length = 32)
    private String deskCode;

    @Column(name = "grid_x", nullable = false)
    private double gridX;

    @Column(name = "grid_y", nullable = false)
    private double gridY;

    @Column(name = "elevation_level", nullable = false)
    private double elevationLevel;

    @Enumerated(EnumType.STRING)
    @Column(name = "zone", nullable = false, length = 32)
    private DeskZone zone;

    @Column(name = "has_outlet", nullable = false)
    private boolean hasOutlet;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private DeskStatus status;

    @Column(name = "total_ports", nullable = false)
    private int totalPorts;

    @Column(name = "free_ports", nullable = false)
    private int freePorts;

    @Column(name = "extension_cord_recommended", nullable = false)
    private boolean extensionCordRecommended;

    @Column(name = "last_verified_at")
    private Instant lastVerifiedAt;

    protected DeskEntity() {
    }

    public Long getId() {
        return id;
    }

    public Long getRoomId() {
        return roomId;
    }

    public String getDeskCode() {
        return deskCode;
    }

    public double getGridX() {
        return gridX;
    }

    public double getGridY() {
        return gridY;
    }

    public double getElevationLevel() {
        return elevationLevel;
    }

    public DeskZone getZone() {
        return zone;
    }

    public boolean isHasOutlet() {
        return hasOutlet;
    }

    public DeskStatus getStatus() {
        return status;
    }

    public int getTotalPorts() {
        return totalPorts;
    }

    public int getFreePorts() {
        return freePorts;
    }

    public boolean isExtensionCordRecommended() {
        return extensionCordRecommended;
    }

    public Instant getLastVerifiedAt() {
        return lastVerifiedAt;
    }
}
