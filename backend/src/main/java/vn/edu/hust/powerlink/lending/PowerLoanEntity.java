package vn.edu.hust.powerlink.lending;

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
@Table(name = "power_loans")
public class PowerLoanEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "counter_id", nullable = false)
    private Long counterId;

    @Column(name = "battery_unit_id", nullable = false)
    private Long batteryUnitId;

    @Column(name = "hold_id")
    private Long holdId;

    @Column(name = "student_code", nullable = false, length = 32)
    private String studentCode;

    @Column(name = "has_extension_cord", nullable = false)
    private boolean hasExtensionCord;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private LoanStatus status;

    @Column(name = "checked_out_at", nullable = false)
    private Instant checkedOutAt;

    @Column(name = "due_at", nullable = false)
    private Instant dueAt;

    @Column(name = "returned_at")
    private Instant returnedAt;

    @Column(name = "extension_count", nullable = false)
    private int extensionCount;

    @Column(name = "max_extensions", nullable = false)
    private int maxExtensions;

    @Column(name = "condition_note", length = 500)
    private String conditionNote;

    @Column(name = "requested_loan_minutes", nullable = false)
    private int requestedLoanMinutes;

    protected PowerLoanEntity() {
    }

    public Long getId() {
        return id;
    }

    public Long getCounterId() {
        return counterId;
    }

    public Long getBatteryUnitId() {
        return batteryUnitId;
    }

    public Long getHoldId() {
        return holdId;
    }

    public String getStudentCode() {
        return studentCode;
    }

    public boolean isHasExtensionCord() {
        return hasExtensionCord;
    }

    public LoanStatus getStatus() {
        return status;
    }

    public Instant getCheckedOutAt() {
        return checkedOutAt;
    }

    public Instant getDueAt() {
        return dueAt;
    }

    public Instant getReturnedAt() {
        return returnedAt;
    }

    public int getExtensionCount() {
        return extensionCount;
    }

    public int getMaxExtensions() {
        return maxExtensions;
    }

    public String getConditionNote() {
        return conditionNote;
    }

    public int getRequestedLoanMinutes() {
        return requestedLoanMinutes;
    }
}
