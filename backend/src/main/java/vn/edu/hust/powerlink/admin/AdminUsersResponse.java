package vn.edu.hust.powerlink.admin;

import java.util.List;

public record AdminUsersResponse(List<AdminUserView> users) {

    public AdminUsersResponse {
        users = users == null ? List.of() : List.copyOf(users);
    }
}
