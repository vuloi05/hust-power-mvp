package vn.edu.hust.powerlink.topology;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/shifts")
public class ShiftController {

    private final ShiftService shiftService;

    public ShiftController(ShiftService shiftService) {
        this.shiftService = shiftService;
    }

    @GetMapping("/current")
    public ResponseEntity<CurrentShiftResponse> currentShift() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(shiftService.getCurrentShifts());
    }
}
