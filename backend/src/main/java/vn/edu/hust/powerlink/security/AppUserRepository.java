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

public interface AppUserRepository extends JpaRepository<AppUserEntity, Long> {

    Optional<AppUserEntity> findByUsername(String username);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT u FROM AppUserEntity u WHERE u.id = :id")
    Optional<AppUserEntity> findByIdForUpdate(@Param("id") long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT u FROM AppUserEntity u WHERE u.username = :username")
    Optional<AppUserEntity> findByUsernameForUpdate(@Param("username") String username);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            SELECT u FROM AppUserEntity u
            WHERE u.username = :code
               OR u.studentCode = :code
               OR (u.email IS NOT NULL AND LOWER(u.email) = :lowerEmail)
            ORDER BY u.id ASC
            """)
    List<AppUserEntity> findConflictsForRegistrationForUpdate(
            @Param("code") String code,
            @Param("lowerEmail") String lowerEmail
    );

    Optional<AppUserEntity> findByEmailIgnoreCase(String email);

    boolean existsByUsernameOrStudentCode(String username, String studentCode);

    boolean existsByEmailIgnoreCase(String email);

    @Query(value = """
            SELECT au.id AS id,
                   au.username AS username,
                   au.password_hash AS passwordHash,
                   au.role AS role,
                   au.display_name AS displayName,
                   au.student_code AS studentCode,
                   au.email AS email,
                   au.email_verified AS emailVerified,
                   au.auth_provider AS authProvider,
                   au.must_set_password AS mustSetPassword,
                   au.token_version AS tokenVersion,
                   au.assigned_counter_id AS assignedCounterId,
                   lc.code AS counterCode,
                   au.avatar_url AS avatarUrl,
                   au.enabled AS enabled
            FROM app_users au
            LEFT JOIN lending_counters lc ON lc.id = au.assigned_counter_id
            WHERE au.username = :username
            """, nativeQuery = true)
    Optional<AppUserAccountView> findAccountByUsername(@Param("username") String username);

    @Query(value = """
            SELECT au.id AS id,
                   au.username AS username,
                   au.password_hash AS passwordHash,
                   au.role AS role,
                   au.display_name AS displayName,
                   au.student_code AS studentCode,
                   au.email AS email,
                   au.email_verified AS emailVerified,
                   au.auth_provider AS authProvider,
                   au.must_set_password AS mustSetPassword,
                   au.token_version AS tokenVersion,
                   au.assigned_counter_id AS assignedCounterId,
                   lc.code AS counterCode,
                   au.avatar_url AS avatarUrl,
                   au.enabled AS enabled
            FROM app_users au
            LEFT JOIN lending_counters lc ON lc.id = au.assigned_counter_id
            WHERE au.student_code = :studentCode
            """, nativeQuery = true)
    List<AppUserAccountView> findAccountsByStudentCode(@Param("studentCode") String studentCode);

    @Query(value = """
            SELECT au.id AS id,
                   au.username AS username,
                   au.password_hash AS passwordHash,
                   au.role AS role,
                   au.display_name AS displayName,
                   au.student_code AS studentCode,
                   au.email AS email,
                   au.email_verified AS emailVerified,
                   au.auth_provider AS authProvider,
                   au.must_set_password AS mustSetPassword,
                   au.token_version AS tokenVersion,
                   au.assigned_counter_id AS assignedCounterId,
                   lc.code AS counterCode,
                   au.avatar_url AS avatarUrl,
                   au.enabled AS enabled
            FROM app_users au
            LEFT JOIN lending_counters lc ON lc.id = au.assigned_counter_id
            WHERE au.email IS NOT NULL
              AND LOWER(au.email) = :lowerEmail
            """, nativeQuery = true)
    List<AppUserAccountView> findAccountsByEmailLower(@Param("lowerEmail") String lowerEmail);

    @Query(value = """
            SELECT au.id AS id,
                   au.username AS username,
                   au.password_hash AS passwordHash,
                   au.role AS role,
                   au.display_name AS displayName,
                   au.student_code AS studentCode,
                   au.email AS email,
                   au.email_verified AS emailVerified,
                   au.auth_provider AS authProvider,
                   au.must_set_password AS mustSetPassword,
                   au.token_version AS tokenVersion,
                   au.assigned_counter_id AS assignedCounterId,
                   lc.code AS counterCode,
                   au.avatar_url AS avatarUrl,
                   au.enabled AS enabled
            FROM app_users au
            LEFT JOIN lending_counters lc ON lc.id = au.assigned_counter_id
            WHERE au.id = :id
            """, nativeQuery = true)
    Optional<AppUserAccountView> findAccountById(@Param("id") long id);

    @Modifying
    @Query(value = """
            UPDATE app_users
            SET token_version = token_version + 1,
                updated_at = :now
            WHERE username = :username
            """, nativeQuery = true)
    int incrementTokenVersionByUsername(@Param("username") String username, @Param("now") Instant now);

    long countByRoleAndEnabledTrue(String role);
}
