package vn.edu.hust.powerlink.security;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "staff_users")
public class StaffUserEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "username", nullable = false, unique = true, length = 64)
    private String username;

    @Column(name = "password_hash", nullable = false, length = 100)
    private String passwordHash;

    @Column(name = "role", nullable = false, length = 32)
    private String role;

    @Column(name = "counter_id")
    private Long counterId;

    @Column(name = "active", nullable = false)
    private boolean active;

    @Column(name = "bootstrap_disabled", nullable = false)
    private boolean bootstrapDisabled;

    protected StaffUserEntity() {
    }

    public StaffUserEntity(
            String username,
            String passwordHash,
            String role,
            Long counterId,
            boolean active
    ) {
        this.username = username;
        this.passwordHash = passwordHash;
        this.role = role;
        this.counterId = counterId;
        this.active = active;
    }

    public Long getId() {
        return id;
    }

    public String getUsername() {
        return username;
    }

    public String getPasswordHash() {
        return passwordHash;
    }

    public void setPasswordHash(String passwordHash) {
        this.passwordHash = passwordHash;
    }

    public String getRole() {
        return role;
    }

    public Long getCounterId() {
        return counterId;
    }

    public boolean isActive() {
        return active;
    }

    public void setActive(boolean active) {
        this.active = active;
    }

    public boolean isBootstrapDisabled() {
        return bootstrapDisabled;
    }

    public void setBootstrapDisabled(boolean bootstrapDisabled) {
        this.bootstrapDisabled = bootstrapDisabled;
    }
}
