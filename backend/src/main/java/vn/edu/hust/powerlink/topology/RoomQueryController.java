package vn.edu.hust.powerlink.topology;

import jakarta.validation.constraints.Min;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/api/v1/rooms")
public class RoomQueryController {

    private final RoomQueryService roomQueryService;

    public RoomQueryController(RoomQueryService roomQueryService) {
        this.roomQueryService = roomQueryService;
    }

    @GetMapping
    public ResponseEntity<RoomsResponse> getRooms(
            @RequestParam(required = false) String buildingCode,
            @RequestParam(required = false) String shiftCode,
            @RequestParam(required = false) Boolean onlyAvailable,
            @RequestParam(required = false) @Min(1) Integer minFreePorts,
            @RequestParam(required = false) OutletType outletType,
            @RequestParam(required = false) String query
    ) {
        RoomFilterRequest filter = new RoomFilterRequest(
                buildingCode,
                shiftCode,
                onlyAvailable,
                minFreePorts,
                outletType,
                query
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noCache().cachePrivate())
                .body(roomQueryService.findRooms(filter));
    }
}
