package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.security.AppUserRepository;
import vn.edu.hust.powerlink.security.BearerAuthFilter;
import vn.edu.hust.powerlink.security.TokenService;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;
import vn.edu.hust.powerlink.support.TestStudentAuthHelper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = {
    "powerlink.rate-limit.enabled=false",
    "powerlink.scheduler.enabled=false",
    "powerlink.vision.enabled=false"
})
class VisionDisabledProdIT {

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private AppUserRepository appUserRepository;

    @Autowired
    private TokenService tokenService;

    @Autowired
    private JsonMapper jsonMapper;

    @AfterEach
    void cleanup() {
        TestStudentAuthHelper.cleanupTestStudents(jdbcTemplate, "20296%");
    }

    @Test
    void returns404OnCameraEndpointsAndHasCameraFalseWhenVisionDisabled() {
        String token = TestStudentAuthHelper.ensureStudentAndIssueToken(
                appUserRepository, tokenService, "20296001"
        );

        restTestClient.get().uri("/api/v1/rooms/D4-201/camera")
                .header(HttpHeaders.COOKIE, BearerAuthFilter.SESSION_COOKIE_NAME + "=" + token)
                .exchange()
                .expectStatus().isNotFound();

        restTestClient.get().uri("/api/v1/rooms/D4-201/camera/stream")
                .header(HttpHeaders.COOKIE, BearerAuthFilter.SESSION_COOKIE_NAME + "=" + token)
                .exchange()
                .expectStatus().isNotFound();

        restTestClient.get().uri("/api/v1/rooms/D4-201/events")
                .header(HttpHeaders.COOKIE, BearerAuthFilter.SESSION_COOKIE_NAME + "=" + token)
                .header(HttpHeaders.ACCEPT, MediaType.TEXT_EVENT_STREAM_VALUE)
                .exchange()
                .expectStatus().isNotFound();

        restTestClient.get().uri("/api/v1/rooms/D4-201/map")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.room.hasCamera").isEqualTo(false);

        EntityExchangeResult<byte[]> roomsRes = restTestClient.get().uri("/api/v1/rooms?buildingCode=D4")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        JsonNode rooms = jsonMapper.readTree(roomsRes.getResponseBody()).get("rooms");
        for (JsonNode room : rooms) {
            assertThat(room.get("hasCamera").asBoolean()).isFalse();
        }
    }
}
