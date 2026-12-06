package vn.edu.hust.powerlink.support;

import java.time.Instant;
import org.springframework.jdbc.core.JdbcTemplate;
import vn.edu.hust.powerlink.security.AppUserAccountView;
import vn.edu.hust.powerlink.security.AppUserEntity;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.TokenService;

public final class TestStudentAuthHelper {

    private static final String DUMMY_BCRYPT =
            "$2a$10$7EqJtq98hPqEX7fNZaFWoOHiH6f5V0h7sE5qO9f9l8m8M8y3L9F0G";

    private TestStudentAuthHelper() {
    }

    public static String ensureStudentAndIssueToken(
            AppUserRepository appUserRepository,
            TokenService tokenService,
            String studentCode
    ) {
        AppUserAccountView account = appUserRepository.findAccountByUsername(studentCode)
                .orElseGet(() -> {
                    Instant now = Instant.now();
                    AppUserEntity entity = new AppUserEntity(
                            studentCode,
                            DUMMY_BCRYPT,
                            TokenService.ROLE_STUDENT,
                            "Test Student " + studentCode,
                            studentCode,
                            null,
                            true,
                            now,
                            now
                    );
                    entity.setEmail(studentCode + "@sis.hust.edu.vn");
                    appUserRepository.saveAndFlush(entity);
                    return appUserRepository.findAccountByUsername(studentCode).orElseThrow();
                });
        return tokenService.issueAccessToken(account).token();
    }

    public static void cleanupTestStudents(JdbcTemplate jdbcTemplate, String prefixLike) {
        jdbcTemplate.update("DELETE FROM app_users WHERE student_code LIKE ?", prefixLike);
    }
}
