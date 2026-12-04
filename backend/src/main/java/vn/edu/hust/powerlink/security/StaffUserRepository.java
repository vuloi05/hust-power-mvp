package vn.edu.hust.powerlink.security;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface StaffUserRepository extends JpaRepository<StaffUserEntity, Long> {

    Optional<StaffUserEntity> findByUsername(String username);

    @Query(value = """
            SELECT s.username AS username,
                   s.password_hash AS passwordHash,
                   s.role AS role,
                   s.counter_id AS counterId,
                   lc.code AS counterCode,
                   s.active AS active
            FROM staff_users s
            LEFT JOIN lending_counters lc ON lc.id = s.counter_id
            WHERE s.username = :username
            """, nativeQuery = true)
    Optional<StaffAccountView> findAccountByUsername(@Param("username") String username);
}
