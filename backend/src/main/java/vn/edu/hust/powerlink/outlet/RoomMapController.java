package vn.edu.hust.powerlink.outlet;

import jakarta.validation.constraints.Min;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/api/v1/rooms")
public class RoomMapController {

    private final RoomMapService roomMapService;

    public RoomMapController(RoomMapService roomMapService) {
        this.roomMapService = roomMapService;
    }

    @GetMapping("/{roomCode}/map")
    public ResponseEntity<RoomMapDetailResponse> getRoomMap(
            @PathVariable String roomCode,
            @RequestParam(required = false) String shiftCode
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noCache().cachePrivate())
                .body(roomMapService.getRoomMap(roomCode, shiftCode));
    }

    @GetMapping("/floor-map")
    public ResponseEntity<FloorMapResponse> getFloorMap(
            @RequestParam String buildingCode,
            @RequestParam @Min(1) int floorNumber,
            @RequestParam(required = false) String shiftCode
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noCache().cachePrivate())
                .body(roomMapService.getFloorMap(buildingCode, floorNumber, shiftCode));
    }
}
