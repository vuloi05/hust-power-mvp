package vn.edu.hust.powerlink.outlet;

import vn.edu.hust.powerlink.common.validation.StudentCode;

public record DeskLeaveRequest(
        @StudentCode String studentCode,
        Long sessionId
) {
}
