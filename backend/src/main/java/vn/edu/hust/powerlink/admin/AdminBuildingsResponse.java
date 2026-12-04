package vn.edu.hust.powerlink.admin;

import java.util.List;

public record AdminBuildingsResponse(List<AdminBuildingView> buildings) {

    public AdminBuildingsResponse {
        buildings = buildings == null ? List.of() : List.copyOf(buildings);
    }
}
