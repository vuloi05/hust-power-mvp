package vn.edu.hust.powerlink.common.util;

import java.sql.SQLException;
import java.util.Locale;
import org.springframework.dao.DataIntegrityViolationException;

public final class PgErrorUtils {

    private static final String POSTGRES_UNIQUE_VIOLATION = "23505";

    private PgErrorUtils() {
    }

    public static boolean isUniqueViolation(DataIntegrityViolationException ex) {
        Throwable cursor = ex;
        while (cursor != null) {
            if (cursor instanceof SQLException sqlEx && POSTGRES_UNIQUE_VIOLATION.equals(sqlEx.getSQLState())) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
    }

    public static boolean isUniqueViolationForConstraint(DataIntegrityViolationException ex, String constraintName) {
        String lowerConstraint = constraintName.toLowerCase(Locale.ROOT);
        Throwable cursor = ex;
        while (cursor != null) {
            if (cursor instanceof SQLException sqlEx && POSTGRES_UNIQUE_VIOLATION.equals(sqlEx.getSQLState())) {
                return true;
            }
            String message = cursor.getMessage();
            if (message != null && message.toLowerCase(Locale.ROOT).contains(lowerConstraint)) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
    }
}
