package vn.edu.hust.powerlink.outlet;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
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
        return ResponseEntity.ok(roomMapService.getRoomMap(roomCode, shiftCode));
    }
}
