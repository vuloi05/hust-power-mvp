package vn.edu.hust.powerlink.common.util;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class RoomCodeNormalizerTest {

    @Test
    void normalizesD35CommaAndSpaceVariants() {
        assertThat(RoomCodeNormalizer.normalizeRoomCode("D3,5-201")).isEqualTo("D3-5-201");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("d3,5 201")).isEqualTo("D3-5-201");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("D3-5-201")).isEqualTo("D3-5-201");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("d3 5 201")).isEqualTo("D3-5-201");
        assertThat(RoomCodeNormalizer.normalizeBuildingCode("D3,5")).isEqualTo("D3-5");
        assertThat(RoomCodeNormalizer.toDisplayVariants("D3-5-201"))
                .containsExactly("D3-5-201", "D3,5-201");
    }

    @Test
    void normalizesTqbLibraryPPrefixVariants() {
        assertThat(RoomCodeNormalizer.normalizeRoomCode("TQB-P301")).isEqualTo("TQB-301");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("TQB P.301")).isEqualTo("TQB-301");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("tqb-p.301")).isEqualTo("TQB-301");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("TQB 301")).isEqualTo("TQB-301");
    }

    @Test
    void normalizesC7WingAndB1SuffixAndStandardLectureHalls() {
        assertThat(RoomCodeNormalizer.normalizeRoomCode("C7 E301")).isEqualTo("C7-E301");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("C7E301")).isEqualTo("C7-E301");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("C7-E605")).isEqualTo("C7-E605");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("C7-614M")).isEqualTo("C7-614m");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("B1-301A")).isEqualTo("B1-301a");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("b1 301a")).isEqualTo("B1-301a");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("B1-HOI-TRUONG")).isEqualTo("B1-HOI-TRUONG");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("b1 hoi truong")).isEqualTo("B1-HOI-TRUONG");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("d3,5 502a")).isEqualTo("D3-5-502a");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("d9 306")).isEqualTo("D9-306");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("D9306")).isEqualTo("D9-306");
        assertThat(RoomCodeNormalizer.normalizeRoomCode("TC204")).isEqualTo("TC-204");
        assertThat(RoomCodeNormalizer.normalizeBuildingCode("d9")).isEqualTo("D9");
    }

    @Test
    void handlesBlankAndNullInputsSafely() {
        assertThat(RoomCodeNormalizer.normalizeRoomCode(null)).isEmpty();
        assertThat(RoomCodeNormalizer.normalizeRoomCode("   ")).isEmpty();
        assertThat(RoomCodeNormalizer.normalizeBuildingCode(null)).isEmpty();
        assertThat(RoomCodeNormalizer.toDisplayVariants("")).isEmpty();
    }
}
