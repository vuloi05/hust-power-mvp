package vn.edu.hust.powerlink.health;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class HealthController {

    private static final Logger log = LoggerFactory.getLogger(HealthController.class);
    private static final String SERVICE_NAME = "powerlink-backend";
    private static final String DB_ENGINE = "PostgreSQL";
    private static final String VERSION_QUERY = "SELECT version()";
    private static final String PROD_PROFILE = "prod";

    private final DataSource dataSource;
    private final Clock clock;
    private final Environment environment;

    public HealthController(DataSource dataSource, Clock clock) {
        this(dataSource, clock, null);
    }

    @Autowired
    public HealthController(DataSource dataSource, Clock clock, Environment environment) {
        this.dataSource = dataSource;
        this.clock = clock;
        this.environment = environment;
    }

    @GetMapping("/health")
    public ResponseEntity<HealthResponse> health() {
        String timestamp = Instant.now(clock).toString();
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(VERSION_QUERY);
             ResultSet resultSet = statement.executeQuery()) {
            String rawVersion = resultSet.next() ? resultSet.getString(1) : null;
            boolean isProd = environment != null && environment.matchesProfiles(PROD_PROFILE);
            String dbVersion = isProd ? null : rawVersion;
            HealthResponse body = new HealthResponse(
                    "UP",
                    SERVICE_NAME,
                    new DatabaseStatus("UP", DB_ENGINE, dbVersion),
                    timestamp
            );
            return ResponseEntity.ok(body);
        } catch (SQLException ex) {
            // Log server-side diagnostic only; never expose SQL messages or connection strings to callers.
            log.warn("Database health check failed with SQLState={}", ex.getSQLState());
            return serviceUnavailable(timestamp);
        } catch (RuntimeException ex) {
            // Catch pool/driver runtime errors (e.g., closed HikariDataSource) without logging credentials or URLs.
            log.warn("Database health check failed with exception={}", ex.getClass().getSimpleName());
            return serviceUnavailable(timestamp);
        }
    }

    private ResponseEntity<HealthResponse> serviceUnavailable(String timestamp) {
        HealthResponse body = new HealthResponse(
                "DOWN",
                SERVICE_NAME,
                new DatabaseStatus("DOWN", DB_ENGINE, null),
                timestamp
        );
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(body);
    }

    public record HealthResponse(
            String status,
            String service,
            DatabaseStatus database,
            String timestamp
    ) {
    }

    public record DatabaseStatus(
            String status,
            String engine,
            String version
    ) {
    }
}
