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
@Table(name = "power_holds")
public class PowerHoldEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "counter_id", nullable = false)
    private Long counterId;

    @Column(name = "student_code", nullable = false, length = 32)
    private String studentCode;

    @Column(name = "pickup_code", nullable = false, unique = true, length = 32)
    private String pickupCode;

    @Column(name = "qr_payload", nullable = false, length = 255)
    private String qrPayload;

    @Column(name = "need_extension_cord", nullable = false)
    private boolean needExtensionCord;

    @Column(name = "laptop_battery_percent")
    private Integer laptopBatteryPercent;

    @Column(name = "requested_loan_minutes", nullable = false)
    private int requestedLoanMinutes;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private HoldStatus status;

    @Column(name = "held_at", nullable = false)
    private Instant heldAt;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    protected PowerHoldEntity() {
    }

    public Long getId() {
        return id;
    }

    public Long getCounterId() {
        return counterId;
    }

    public String getStudentCode() {
        return studentCode;
    }

    public String getPickupCode() {
        return pickupCode;
    }

    public String getQrPayload() {
        return qrPayload;
    }

    public boolean isNeedExtensionCord() {
        return needExtensionCord;
    }

    public Integer getLaptopBatteryPercent() {
        return laptopBatteryPercent;
    }

    public int getRequestedLoanMinutes() {
        return requestedLoanMinutes;
    }

    public HoldStatus getStatus() {
        return status;
    }

    public Instant getHeldAt() {
        return heldAt;
    }

    public Instant getExpiresAt() {
        return expiresAt;
    }
}
