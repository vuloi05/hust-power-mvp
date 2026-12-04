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
@Table(name = "desk_sessions")
public class DeskSessionEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "desk_id", nullable = false)
    private Long deskId;

    @Column(name = "student_code", nullable = false, length = 32)
    private String studentCode;

    @Column(name = "shift_id", nullable = false)
    private Long shiftId;

    @Column(name = "port_count", nullable = false)
    private int portCount;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private DeskSessionStatus status;

    @Column(name = "checked_in_at", nullable = false)
    private Instant checkedInAt;

    @Column(name = "auto_reset_at", nullable = false)
    private Instant autoResetAt;

    @Column(name = "ended_at")
    private Instant endedAt;

    protected DeskSessionEntity() {
    }

    public Long getId() {
        return id;
    }

    public Long getDeskId() {
        return deskId;
    }

    public String getStudentCode() {
        return studentCode;
    }

    public Long getShiftId() {
        return shiftId;
    }

    public int getPortCount() {
        return portCount;
    }

    public DeskSessionStatus getStatus() {
        return status;
    }

    public Instant getCheckedInAt() {
        return checkedInAt;
    }

    public Instant getAutoResetAt() {
        return autoResetAt;
    }

    public Instant getEndedAt() {
        return endedAt;
    }
}
