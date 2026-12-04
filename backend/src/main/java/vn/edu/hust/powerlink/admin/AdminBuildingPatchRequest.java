package vn.edu.hust.powerlink.admin;

import jakarta.validation.constraints.Size;

public record AdminBuildingPatchRequest(
        Boolean powerLinkEnabled,
        @Size(max = 160) String nameVi,
        @Size(max = 160) String nameEn,
        @Size(max = 160) String nameJa,
        @Size(max = 500) String architecturalCues
) {
}
