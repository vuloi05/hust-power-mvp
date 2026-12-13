package vn.edu.hust.powerlink.common.util;

import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class RoomCodeNormalizer {

    private static final Pattern D35_ONLY_PATTERN = Pattern.compile("^D3[,\\s-]+5$");
    private static final Pattern D35_ROOM_PATTERN =
            Pattern.compile("^D3[,\\s-]+5[\\s-]*(\\d{3})([A-Z])?$");
    private static final Pattern TQB_P_PREFIX_PATTERN =
            Pattern.compile("^TQB[\\s-]+P\\.?\\s*(\\d{3})([A-Z])?$");
    private static final Pattern STANDARD_ROOM_PATTERN =
            Pattern.compile("^(C1|C2|C7|D3|D4|D5|D6|D7|D8|D9|B1|TC|TQB)[\\s-]*([A-Z]?)[\\s-]*(\\d{3})([A-Z])?$");
    private static final Pattern GENERIC_ROOM_PATTERN =
            Pattern.compile("^([A-Z][A-Z0-9]{1,3})[\\s-]+([A-Z0-9]+(?:[\\s-][A-Z0-9]+)*)$");

    private RoomCodeNormalizer() {
    }

    public static String normalizeBuildingCode(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String collapsed = raw.trim().replaceAll("\\s+", " ").toUpperCase(Locale.ROOT);
        if (D35_ONLY_PATTERN.matcher(collapsed).matches()) {
            return "D3-5";
        }
        return collapsed.replace(',', '-').replace(' ', '-');
    }

    public static String normalizeRoomCode(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String collapsed = raw.trim().replaceAll("\\s+", " ").toUpperCase(Locale.ROOT);
        Matcher d35Matcher = D35_ROOM_PATTERN.matcher(collapsed);
        if (d35Matcher.matches()) {
            return formatRoom("D3-5", "", d35Matcher.group(1), d35Matcher.group(2));
        }

        Matcher tqbMatcher = TQB_P_PREFIX_PATTERN.matcher(collapsed);
        if (tqbMatcher.matches()) {
            return formatRoom("TQB", "", tqbMatcher.group(1), tqbMatcher.group(2));
        }

        Matcher standardMatcher = STANDARD_ROOM_PATTERN.matcher(collapsed);
        if (standardMatcher.matches()) {
            String building = standardMatcher.group(1);
            String wing = standardMatcher.group(2);
            if ("TQB".equals(building) && "P".equals(wing)) {
                wing = "";
            }
            return formatRoom(building, wing, standardMatcher.group(3), standardMatcher.group(4));
        }

        Matcher genericMatcher = GENERIC_ROOM_PATTERN.matcher(collapsed);
        if (genericMatcher.matches()) {
            return genericMatcher.group(1) + "-" + genericMatcher.group(2).replace(' ', '-');
        }
        return collapsed.replace(',', '-').replace(' ', '-');
    }

    public static List<String> toDisplayVariants(String canonicalRoomCode) {
        String normalized = normalizeRoomCode(canonicalRoomCode);
        if (normalized.isEmpty()) {
            return List.of();
        }
        if (normalized.startsWith("D3-5-")) {
            return List.of(normalized, "D3,5-" + normalized.substring("D3-5-".length()));
        }
        return List.of(normalized);
    }

    private static String formatRoom(String building, String wing, String digits, String suffix) {
        String lowerSuffix = suffix == null ? "" : suffix.toLowerCase(Locale.ROOT);
        return building + "-" + wing + digits + lowerSuffix;
    }
}
