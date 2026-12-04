package vn.edu.hust.powerlink.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.hust.powerlink.common.exception.ProblemResponseWriter;

@RestController
@RequestMapping("/api/v1/auth")
public class PasswordResetController {

    private final PasswordResetService passwordResetService;
    private final ProblemResponseWriter problemResponseWriter;

    public PasswordResetController(
            PasswordResetService passwordResetService,
            ProblemResponseWriter problemResponseWriter
    ) {
        this.passwordResetService = passwordResetService;
        this.problemResponseWriter = problemResponseWriter;
    }

    @PostMapping("/forgot-password")
    public ResponseEntity<ForgotPasswordResponse> forgotPassword(
            @Valid @RequestBody ForgotPasswordRequest request,
            HttpServletRequest servletRequest
    ) {
        String language = problemResponseWriter.resolveLanguage(servletRequest);
        PasswordResetService.ForgotPasswordResult result =
                passwordResetService.requestPasswordReset(request.identifier(), language);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new ForgotPasswordResponse(
                        result.accepted(),
                        result.expiresInMinutes(),
                        result.deliveryMode(),
                        result.sandboxPreviewCode(),
                        result.message()
                ));
    }

    @PostMapping("/reset-password")
    public ResponseEntity<ResetPasswordResponse> resetPassword(
            @Valid @RequestBody ResetPasswordRequest request,
            HttpServletRequest servletRequest
    ) {
        String language = problemResponseWriter.resolveLanguage(servletRequest);
        PasswordResetService.ResetPasswordResult result = passwordResetService.resetPassword(
                request.identifier(),
                request.code(),
                request.newPassword(),
                language
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new ResetPasswordResponse(result.reset(), result.message()));
    }

    public record ForgotPasswordRequest(@NotBlank @Size(max = 254) String identifier) {
    }

    public record ForgotPasswordResponse(
            boolean accepted,
            int expiresInMinutes,
            String deliveryMode,
            String sandboxPreviewCode,
            String message
    ) {
    }

    public record ResetPasswordRequest(
            @NotBlank @Size(max = 254) String identifier,
            @NotBlank @Size(min = 6, max = 128) String code,
            @NotBlank @Size(min = 8, max = 72) String newPassword
    ) {
    }

    public record ResetPasswordResponse(boolean reset, String message) {
    }
}
