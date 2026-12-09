package vn.edu.hust.powerlink.security;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface EmailVerificationTokenRepository extends JpaRepository<EmailVerificationTokenEntity, Long> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT t FROM EmailVerificationTokenEntity t WHERE t.tokenHash = :tokenHash")
    Optional<EmailVerificationTokenEntity> findByTokenHashForUpdate(@Param("tokenHash") String tokenHash);

    @Modifying
    @Query("""
            UPDATE EmailVerificationTokenEntity t
            SET t.usedAt = :now
            WHERE t.userId = :userId
              AND t.usedAt IS NULL
            """)
    int invalidateAllActiveByUserId(@Param("userId") long userId, @Param("now") Instant now);

    @Query("""
            SELECT COUNT(t) > 0
            FROM EmailVerificationTokenEntity t
            WHERE t.userId IN :userIds
              AND t.usedAt IS NULL
              AND t.expiresAt > :now
            """)
    boolean existsActiveTokenForAnyUser(
            @Param("userIds") List<Long> userIds,
            @Param("now") Instant now
    );
}
