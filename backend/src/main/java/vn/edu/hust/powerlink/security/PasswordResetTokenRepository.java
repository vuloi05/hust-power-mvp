package vn.edu.hust.powerlink.security;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PasswordResetTokenRepository extends JpaRepository<PasswordResetTokenEntity, Long> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            SELECT t FROM PasswordResetTokenEntity t
            WHERE t.userId = :userId
              AND t.usedAt IS NULL
            ORDER BY t.createdAt DESC, t.id DESC
            """)
    List<PasswordResetTokenEntity> findActiveByUserIdForUpdate(@Param("userId") long userId);

    @Modifying
    @Query("""
            UPDATE PasswordResetTokenEntity t
            SET t.usedAt = :now
            WHERE t.userId = :userId
              AND t.usedAt IS NULL
            """)
    int invalidateAllActiveByUserId(@Param("userId") long userId, @Param("now") Instant now);
}
