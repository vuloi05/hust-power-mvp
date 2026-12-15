package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.Objects;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.EntityExchangeResult;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.support.PostgresTestcontainersConfig;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@ActiveProfiles("test")
@Import(PostgresTestcontainersConfig.class)
@TestPropertySource(properties = "powerlink.rate-limit.enabled=false")
class TopologyApiIT {

    @Autowired
    private RestTestClient restTestClient;

    @Autowired
    private JsonMapper jsonMapper;

    @Test
    void currentShiftReturnsActiveOrTransitionWithCheckInOpenAndNoStoreHeader() {
        Instant beforeRequest = Instant.now();
        EntityExchangeResult<byte[]> result = restTestClient.get().uri("/api/v1/shifts/current")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v).contains("no-store"))
                .expectBody()
                .jsonPath("$.currentShift.code").isNotEmpty()
                .jsonPath("$.currentShift.nextShiftCode").isNotEmpty()
                .jsonPath("$.checkInOpen").isBoolean()
                .jsonPath("$.nextBoundaryAt").isNotEmpty()
                .jsonPath("$.allShifts.length()").isEqualTo(5)
                .returnResult();

        JsonNode root = jsonMapper.readTree(result.getResponseBody());
        assertThat(root.has("activeCheckInShiftCode")).isTrue();
        String nextBoundaryRaw = root.get("nextBoundaryAt").asString();
        assertThat(nextBoundaryRaw).endsWith("Z");
        assertThat(Instant.parse(nextBoundaryRaw)).isAfter(beforeRequest);
        for (JsonNode item : root.get("allShifts")) {
            assertThat(item.has("nextShiftCode")).isFalse();
        }
    }

    @Test
    void buildingsReturnsAll14HustBuildingsWithSpatialMetadataAndEtag304() {
        EntityExchangeResult<byte[]> result = restTestClient.get().uri("/api/v1/topology/buildings")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.ETAG)
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v)
                        .contains("no-cache")
                        .contains("private")
                        .doesNotContain("max-age=15")
                        .doesNotContain("public")
                        .doesNotContain("no-store"))
                .expectBody()
                .jsonPath("$.length()").isEqualTo(14)
                .returnResult();

        JsonNode buildings = jsonMapper.readTree(result.getResponseBody());
        long enabledCount = StreamSupport.stream(buildings.spliterator(), false)
                .filter(b -> b.get("powerLinkEnabled").asBoolean())
                .count();
        JsonNode d9 = StreamSupport.stream(buildings.spliterator(), false)
                .filter(b -> "D9".equals(b.get("code").asString()))
                .findFirst()
                .orElseThrow();
        assertThat(enabledCount).isEqualTo(4L);
        assertThat(d9.get("zone").asString()).isEqualTo("SOUTHEAST_LECTURE");
        assertThat(d9.get("height").asDouble()).isEqualTo(5.0);
        assertThat(d9.get("floors").asInt()).isEqualTo(5);
        assertThat(d9.get("totalDesks").asLong()).isGreaterThan(0L);
        assertThat(d9.get("availablePortsCount").asLong()).isGreaterThan(0L);
        assertThat(d9.get("nearbyCountersCount").asLong()).isEqualTo(1L);
        assertThat(d9.get("viewOnly").asBoolean()).isFalse();
        assertThat(d9.get("floorFunctions").size()).isEqualTo(5);
        JsonNode d6 = StreamSupport.stream(buildings.spliterator(), false)
                .filter(b -> "D6".equals(b.get("code").asString()))
                .findFirst()
                .orElseThrow();
        assertThat(d6.get("floors").asInt()).isEqualTo(4);
        assertThat(d6.get("viewOnly").asBoolean()).isTrue();
        int totalFloorMetadataCount = 0;
        for (JsonNode building : buildings) {
            assertThat(building.get("architecturalCueKeys").isArray()).isTrue();
            assertThat(building.get("architecturalCueKeys").size()).isGreaterThanOrEqualTo(2);
            assertThat(building.get("architecturalCues").asString()).isNotBlank();
            assertThat(building.has("viewOnly")).isTrue();
            assertThat(building.get("floorFunctions").isArray()).isTrue();
            assertThat(building.get("floorFunctions").size()).isEqualTo(building.get("floors").asInt());
            totalFloorMetadataCount += building.get("floorFunctions").size();
        }
        assertThat(totalFloorMetadataCount).isEqualTo(86);

        String etag = result.getResponseHeaders().getETag();
        assertThat(etag).isNotBlank().startsWith("W/\"");
        restTestClient.get().uri("/api/v1/topology/buildings")
                .header(HttpHeaders.IF_NONE_MATCH, Objects.requireNonNull(etag))
                .exchange()
                .expectStatus().isNotModified();
    }

    @Test
    void roomsSupportsFiltersNormalizationContextualGuidanceAndValidationErrors() {
        EntityExchangeResult<byte[]> allRoomsRes = restTestClient.get().uri("/api/v1/rooms")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.ETAG)
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v)
                        .contains("no-cache")
                        .contains("private")
                        .doesNotContain("max-age=15")
                        .doesNotContain("public")
                        .doesNotContain("no-store"))
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(310)
                .jsonPath("$.excludedViewOnlyCount").isEqualTo(0)
                .jsonPath("$.resolvedShiftCode").isNotEmpty()
                .jsonPath("$.contextualGuidance").doesNotExist()
                .returnResult();

        String roomsEtag = allRoomsRes.getResponseHeaders().getETag();
        assertThat(roomsEtag).isNotBlank().startsWith("W/\"");
        restTestClient.get().uri("/api/v1/rooms")
                .header(HttpHeaders.IF_NONE_MATCH, Objects.requireNonNull(roomsEtag))
                .exchange()
                .expectStatus().isNotModified();

        restTestClient.get().uri("/api/v1/rooms?buildingCode=D9")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(37);

        EntityExchangeResult<byte[]> minThree = restTestClient.get().uri("/api/v1/rooms?minFreePorts=3")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        JsonNode minThreeRooms = jsonMapper.readTree(minThree.getResponseBody()).get("rooms");
        assertThat(minThreeRooms).hasSize(18);

        restTestClient.get().uri("/api/v1/rooms?minFreePorts=4")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(8)
                .jsonPath("$.rooms[0].code").isEqualTo("TQB-501");

        EntityExchangeResult<byte[]> usbC = restTestClient.get().uri("/api/v1/rooms?outletType=USB_C")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .returnResult();
        JsonNode usbCRooms = jsonMapper.readTree(usbC.getResponseBody()).get("rooms");
        assertThat(usbCRooms).hasSize(19);
        for (JsonNode room : usbCRooms) {
            assertThat(room.get("buildingCode").asString()).isEqualTo("TQB");
        }

        restTestClient.get().uri("/api/v1/rooms?query=TQB-P301")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(1)
                .jsonPath("$.rooms[0].code").isEqualTo("TQB-301");

        restTestClient.get()
                .uri(uriBuilder -> uriBuilder.path("/api/v1/rooms").queryParam("query", "d9 306").build())
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(1)
                .jsonPath("$.rooms[0].code").isEqualTo("D9-306");

        restTestClient.get().uri("/api/v1/rooms?onlyAvailable=true")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.excludedViewOnlyCount").isEqualTo(183);

        restTestClient.get().uri("/api/v1/rooms?buildingCode=C1&onlyAvailable=true")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(0)
                .jsonPath("$.excludedViewOnlyCount").isEqualTo(32)
                .jsonPath("$.contextualGuidance.nearestActiveBuildingCode").isEqualTo("D4");

        restTestClient.get().uri("/api/v1/rooms?buildingCode=C7")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(6)
                .jsonPath("$.rooms[0].buildingCode").isEqualTo("C7")
                .jsonPath("$.rooms[0].viewOnly").isEqualTo(true)
                .jsonPath("$.contextualGuidance.nearestActiveBuildingCode").isEqualTo("D9");

        restTestClient.get().uri("/api/v1/rooms?query=D3,5-201")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(1)
                .jsonPath("$.rooms[0].code").isEqualTo("D3-5-201")
                .jsonPath("$.rooms[0].buildingCode").isEqualTo("D3-5")
                .jsonPath("$.rooms[0].capacitySeats").isEqualTo(192)
                .jsonPath("$.rooms[0].viewOnly").isEqualTo(true)
                .jsonPath("$.rooms[0].sourceRef").isEqualTo("S1,S2")
                .jsonPath("$.contextualGuidance.requestedQuery").isEqualTo("D3,5-201")
                .jsonPath("$.contextualGuidance.normalizedCode").isEqualTo("D3-5-201")
                .jsonPath("$.contextualGuidance.buildingCode").isEqualTo("D3-5")
                .jsonPath("$.contextualGuidance.landmarkBuildingCode").isEqualTo("D3-5")
                .jsonPath("$.contextualGuidance.landmarkNameVi").isNotEmpty()
                .jsonPath("$.contextualGuidance.landmarkNameEn").isNotEmpty()
                .jsonPath("$.contextualGuidance.landmarkNameJa").isNotEmpty()
                .jsonPath("$.contextualGuidance.nearestActiveBuildingCode").isEqualTo("D9")
                .jsonPath("$.contextualGuidance.messageVi").isNotEmpty()
                .jsonPath("$.contextualGuidance.messageEn").isNotEmpty()
                .jsonPath("$.contextualGuidance.messageJa").isNotEmpty()
                .jsonPath("$.contextualGuidance.guidanceVi").isNotEmpty()
                .jsonPath("$.contextualGuidance.guidanceEn").isNotEmpty()
                .jsonPath("$.contextualGuidance.guidanceJa").isNotEmpty();

        restTestClient.get().uri("/api/v1/rooms?query=C7-E301")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(0)
                .jsonPath("$.contextualGuidance.landmarkBuildingCode").isEqualTo("C7")
                .jsonPath("$.contextualGuidance.nearestActiveBuildingCode").isEqualTo("D9");

        restTestClient.get().uri("/api/v1/rooms?query=C7-614M")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(1)
                .jsonPath("$.rooms[0].code").isEqualTo("C7-614M")
                .jsonPath("$.rooms[0].capacitySeats").doesNotExist()
                .jsonPath("$.rooms[0].viewOnly").isEqualTo(true);

        restTestClient.get().uri("/api/v1/rooms?query=B1-301a")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(1)
                .jsonPath("$.rooms[0].code").isEqualTo("B1-301a")
                .jsonPath("$.rooms[0].capacitySeats").isEqualTo(48)
                .jsonPath("$.contextualGuidance.landmarkBuildingCode").isEqualTo("B1")
                .jsonPath("$.contextualGuidance.nearestActiveBuildingCode").isEqualTo("TQB");

        restTestClient.get().uri("/api/v1/rooms?query=B1-HOI-TRUONG")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(1)
                .jsonPath("$.rooms[0].code").isEqualTo("B1-HOI-TRUONG")
                .jsonPath("$.rooms[0].roomProfile").isEqualTo("AUDITORIUM")
                .jsonPath("$.rooms[0].capacitySeats").isEqualTo(350);

        restTestClient.get().uri("/api/v1/rooms?minFreePorts=99")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(0);

        restTestClient.get().uri("/api/v1/rooms?minFreePorts=0")
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR")
                .jsonPath("$.violations[0].field").isEqualTo("minFreePorts");

        restTestClient.get().uri("/api/v1/rooms?outletType=INVALID")
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR")
                .jsonPath("$.violations[0].field").isEqualTo("outletType");

        restTestClient.get().uri("/api/v1/rooms?shiftCode=BETWEEN_SHIFTS")
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR")
                .jsonPath("$.violations[0].field").isEqualTo("shiftCode");
    }

    @Test
    void floorMapReturnsAllRoomsOnFloorWithDesksPortsAndEtag304() {
        EntityExchangeResult<byte[]> floorRes = restTestClient.get()
                .uri("/api/v1/rooms/floor-map?buildingCode=D9&floorNumber=3")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().exists(HttpHeaders.ETAG)
                .expectHeader().value(HttpHeaders.CACHE_CONTROL, v -> assertThat(v)
                        .contains("no-cache")
                        .contains("private")
                        .doesNotContain("max-age=15")
                        .doesNotContain("public")
                        .doesNotContain("no-store"))
                .expectBody()
                .jsonPath("$.buildingCode").isEqualTo("D9")
                .jsonPath("$.floorNumber").isEqualTo(3)
                .jsonPath("$.viewOnly").isEqualTo(false)
                .jsonPath("$.floorMeta.functionCode").isEqualTo("LECTURE")
                .jsonPath("$.floorMeta.hasVerifiedRooms").isEqualTo(true)
                .jsonPath("$.resolvedShiftCode").isNotEmpty()
                .jsonPath("$.rooms.length()").isEqualTo(7)
                .jsonPath("$.rooms[0].room.code").isEqualTo("D9-301")
                .jsonPath("$.rooms[0].room.isEstimated").isEqualTo(true)
                .jsonPath("$.rooms[1].room.code").isEqualTo("D9-302")
                .jsonPath("$.rooms[1].room.isEstimated").isEqualTo(false)
                .jsonPath("$.rooms[1].desks.length()").isEqualTo(15)
                .jsonPath("$.rooms[5].room.code").isEqualTo("D9-306")
                .jsonPath("$.rooms[5].room.isEstimated").isEqualTo(false)
                .jsonPath("$.rooms[5].desks.length()").isEqualTo(24)
                .jsonPath("$.rooms[6].room.code").isEqualTo("D9-307")
                .jsonPath("$.rooms[6].room.isEstimated").isEqualTo(true)
                .returnResult();

        String etag = floorRes.getResponseHeaders().getETag();
        assertThat(etag).isNotBlank().startsWith("W/\"");
        restTestClient.get()
                .uri("/api/v1/rooms/floor-map?buildingCode=D9&floorNumber=3")
                .header(HttpHeaders.IF_NONE_MATCH, Objects.requireNonNull(etag))
                .exchange()
                .expectStatus().isNotModified();

        restTestClient.get()
                .uri("/api/v1/rooms/floor-map?buildingCode=TC&floorNumber=5")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.buildingCode").isEqualTo("TC")
                .jsonPath("$.floorNumber").isEqualTo(5)
                .jsonPath("$.rooms.length()").isEqualTo(13)
                .jsonPath("$.rooms[0].room.code").isEqualTo("TC-501")
                .jsonPath("$.rooms[0].room.isEstimated").isEqualTo(true);

        restTestClient.get()
                .uri("/api/v1/rooms/floor-map?buildingCode=C1&floorNumber=1")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.buildingCode").isEqualTo("C1")
                .jsonPath("$.floorNumber").isEqualTo(1)
                .jsonPath("$.viewOnly").isEqualTo(true)
                .jsonPath("$.floorMeta.functionCode").isEqualTo("ADMIN_OFFICE")
                .jsonPath("$.floorMeta.hasVerifiedRooms").isEqualTo(true)
                .jsonPath("$.contextualGuidance.nearestActiveBuildingCode").isEqualTo("D4")
                .jsonPath("$.rooms.length()").isEqualTo(14)
                .jsonPath("$.rooms[0].viewOnly").isEqualTo(true)
                .jsonPath("$.rooms[0].desks.length()").isEqualTo(0);

        restTestClient.get()
                .uri("/api/v1/rooms/floor-map?buildingCode=C1&floorNumber=4")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.viewOnly").isEqualTo(true)
                .jsonPath("$.floorMeta.hasVerifiedRooms").isEqualTo(false)
                .jsonPath("$.floorMeta.verificationNoteEn").isNotEmpty()
                .jsonPath("$.rooms.length()").isEqualTo(0);

        restTestClient.get()
                .uri("/api/v1/rooms/floor-map?buildingCode=D6&floorNumber=4")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.rooms.length()").isEqualTo(3);

        restTestClient.get()
                .uri("/api/v1/rooms/floor-map?buildingCode=D6&floorNumber=5")
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");

        restTestClient.get()
                .uri("/api/v1/rooms/floor-map?buildingCode=D9&floorNumber=0")
                .exchange()
                .expectStatus().isBadRequest()
                .expectBody()
                .jsonPath("$.code").isEqualTo("VALIDATION_ERROR");

        restTestClient.get()
                .uri("/api/v1/rooms/floor-map?buildingCode=D9&floorNumber=99")
                .exchange()
                .expectStatus().isNotFound()
                .expectBody()
                .jsonPath("$.code").isEqualTo("RESOURCE_NOT_FOUND");
    }
}
