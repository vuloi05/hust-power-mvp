package vn.edu.hust.powerlink.health;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class HealthControllerTest {

    private static final Clock FIXED_CLOCK =
            Clock.fixed(Instant.parse("2026-12-01T10:15:30Z"), ZoneOffset.UTC);

    @Test
    void healthReturnsOkWithPostgresVersionWhenDatabaseIsReachable() throws Exception {
        DataSource dataSource = mock(DataSource.class);
        Connection connection = mock(Connection.class);
        PreparedStatement statement = mock(PreparedStatement.class);
        ResultSet resultSet = mock(ResultSet.class);

        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.prepareStatement("SELECT version()")).thenReturn(statement);
        when(statement.executeQuery()).thenReturn(resultSet);
        when(resultSet.next()).thenReturn(true);
        when(resultSet.getString(1)).thenReturn("PostgreSQL 18.7 on x86_64-pc-linux-musl");

        MockMvc mockMvc = MockMvcBuilders
                .standaloneSetup(new HealthController(dataSource, FIXED_CLOCK))
                .build();

        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.service").value("powerlink-backend"))
                .andExpect(jsonPath("$.database.status").value("UP"))
                .andExpect(jsonPath("$.database.engine").value("PostgreSQL"))
                .andExpect(jsonPath("$.database.version").value("PostgreSQL 18.7 on x86_64-pc-linux-musl"))
                .andExpect(jsonPath("$.timestamp").value("2026-12-01T10:15:30Z"));
    }

    @Test
    void healthReturnsServiceUnavailableWithoutLeakingSqlDetailsWhenDatabaseFails() throws Exception {
        DataSource dataSource = mock(DataSource.class);
        when(dataSource.getConnection()).thenThrow(
                new SQLException("Connection refused to jdbc:postgresql://db:5432", "08001")
        );

        MockMvc mockMvc = MockMvcBuilders
                .standaloneSetup(new HealthController(dataSource, FIXED_CLOCK))
                .build();

        mockMvc.perform(get("/api/health"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.status").value("DOWN"))
                .andExpect(jsonPath("$.service").value("powerlink-backend"))
                .andExpect(jsonPath("$.database.status").value("DOWN"))
                .andExpect(jsonPath("$.database.engine").value("PostgreSQL"))
                .andExpect(jsonPath("$.database.version").value(nullValue()))
                .andExpect(jsonPath("$.timestamp").value("2026-12-01T10:15:30Z"))
                .andExpect(content().string(not(containsString("Connection refused"))))
                .andExpect(content().string(not(containsString("jdbc:postgresql"))));
    }

    @Test
    void healthReturnsServiceUnavailableWithoutLeakingDetailsWhenPoolThrowsRuntimeException() throws Exception {
        DataSource dataSource = mock(DataSource.class);
        when(dataSource.getConnection()).thenThrow(new IllegalStateException("HikariPool-1 - Pool has been closed."));

        MockMvc mockMvc = MockMvcBuilders
                .standaloneSetup(new HealthController(dataSource, FIXED_CLOCK))
                .build();

        mockMvc.perform(get("/api/health"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.status").value("DOWN"))
                .andExpect(jsonPath("$.service").value("powerlink-backend"))
                .andExpect(jsonPath("$.database.status").value("DOWN"))
                .andExpect(jsonPath("$.database.engine").value("PostgreSQL"))
                .andExpect(jsonPath("$.database.version").value(nullValue()))
                .andExpect(jsonPath("$.timestamp").value("2026-12-01T10:15:30Z"))
                .andExpect(content().string(not(containsString("HikariPool-1"))))
                .andExpect(content().string(not(containsString("Pool has been closed"))));
    }
}
