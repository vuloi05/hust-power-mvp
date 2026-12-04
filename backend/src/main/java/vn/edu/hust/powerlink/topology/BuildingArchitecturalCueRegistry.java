package vn.edu.hust.powerlink.topology;

import java.util.List;
import java.util.Locale;
import java.util.Map;

public final class BuildingArchitecturalCueRegistry {

    private static final Map<String, List<String>> CUE_KEYS_BY_CODE = Map.ofEntries(
            Map.entry("D9", List.of("building.d9.cue_lecture_slab", "building.d9.cue_large_halls")),
            Map.entry("TQB", List.of("building.tqb.cue_library_size", "building.tqb.cue_study_floors")),
            Map.entry("D4", List.of("building.d4.cue_cluster_parabol", "building.d4.cue_compact_rooms")),
            Map.entry("TC", List.of("building.tc.cue_le_thanh_nghi", "building.tc.cue_medium_halls")),
            Map.entry("C1", List.of("building.c1.cue_constructivism", "building.c1.cue_c1_plaza")),
            Map.entry("C2", List.of("building.c2.cue_auditorium_roof", "building.c2.cue_east_c1")),
            Map.entry("C7", List.of("building.c7.cue_floors_basement", "building.c7.cue_e_shape")),
            Map.entry("D3", List.of("building.d3.cue_east_slab", "building.d3.cue_tran_dai_nghia")),
            Map.entry("D3-5", List.of("building.d3_5.cue_connector", "building.d3_5.cue_room_prefix")),
            Map.entry("D5", List.of("building.d5.cue_parallel_d3", "building.d5.cue_tran_dai_nghia")),
            Map.entry("D6", List.of("building.d6.cue_parallel_d4", "building.d6.cue_cluster")),
            Map.entry("D7", List.of("building.d7.cue_paired_d9", "building.d7.cue_ho_tien")),
            Map.entry("D8", List.of("building.d8.cue_highrise", "building.d8.cue_tallest_d_zone")),
            Map.entry("B1", List.of("building.b1.cue_address", "building.b1.cue_soict"))
    );

    private BuildingArchitecturalCueRegistry() {
    }

    public static List<String> keysFor(String buildingCode) {
        if (buildingCode == null || buildingCode.isBlank()) {
            return List.of();
        }
        return CUE_KEYS_BY_CODE.getOrDefault(buildingCode.trim().toUpperCase(Locale.ROOT), List.of());
    }
}
