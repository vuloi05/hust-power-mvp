package vn.edu.hust.powerlink.common.exception;

import java.io.Serial;
import java.util.List;
import org.springframework.http.HttpStatus;

public class ResourceNotFoundException extends ApiException {

    @Serial
    private static final long serialVersionUID = 1L;
    private static final String CODE = "RESOURCE_NOT_FOUND";
    private static final String TYPE_SLUG = "resource-not-found";

    public ResourceNotFoundException(String message) {
        super(HttpStatus.NOT_FOUND, CODE, TYPE_SLUG, message, List.of(), List.of());
    }
}
