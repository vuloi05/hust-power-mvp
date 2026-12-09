package vn.edu.hust.powerlink.security;

import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import vn.edu.hust.powerlink.common.exception.ConflictException;
import vn.edu.hust.powerlink.common.exception.InvalidCredentialsException;
import vn.edu.hust.powerlink.common.exception.ServiceUnavailableException;
import vn.edu.hust.powerlink.common.exception.UnauthorizedStaffException;

@Service
public class AuthAvatarService {

    private static final Logger log = LoggerFactory.getLogger(AuthAvatarService.class);
    private static final String MSG_AUTH_REQUIRED = "Authentication required.";
    private static final String MSG_DISABLED_ACCOUNT = "Account is disabled.";
    private static final String MSG_LEGACY_STAFF_UNSUPPORTED =
            "Avatar management is unavailable for legacy counter-only accounts.";

    private final AppUserRepository appUserRepository;
    private final CloudinaryAvatarService cloudinaryAvatarService;
    private final AuthRateLimiter authRateLimiter;
    private final Clock clock;
    private final TransactionTemplate transactionTemplate;

    public AuthAvatarService(
            AppUserRepository appUserRepository,
            CloudinaryAvatarService cloudinaryAvatarService,
            AuthRateLimiter authRateLimiter,
            Clock clock,
            PlatformTransactionManager transactionManager
    ) {
        this.appUserRepository = appUserRepository;
        this.cloudinaryAvatarService = cloudinaryAvatarService;
        this.authRateLimiter = authRateLimiter;
        this.clock = clock;
        this.transactionTemplate = new TransactionTemplate(transactionManager);
    }

    public AuthUserView uploadAvatar(Authentication authentication, MultipartFile file) {
        AuthSubject authSubject = requireAuthenticatedSubject(authentication);
        authRateLimiter.checkAvatarUploadIdentifier(authSubject.subject());
        if (!cloudinaryAvatarService.isConfigured()) {
            throw new ServiceUnavailableException(
                    "MEDIA_UPLOAD_NOT_CONFIGURED",
                    "Avatar upload is not configured."
            );
        }

        // Validate image magic bytes and dimensions before touching DB or upstream storage.
        AvatarImageValidator.ValidatedAvatar validated = AvatarImageValidator.validate(file);

        Long userId = transactionTemplate.execute(_ -> resolveMutableAppUserId(authSubject));
        if (userId == null) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }

        // Perform outbound Cloudinary upload strictly outside any database transaction.
        CloudinaryAvatarService.UploadResult uploaded = cloudinaryAvatarService.uploadAvatar(userId, validated);

        AuthUserView updated = transactionTemplate.execute(_ -> {
            AppUserEntity user = appUserRepository.findByIdForUpdate(userId)
                    .orElseThrow(() -> new UnauthorizedStaffException(MSG_AUTH_REQUIRED));
            if (!user.isEnabled()) {
                throw new InvalidCredentialsException(MSG_DISABLED_ACCOUNT);
            }
            user.setAvatarUrl(uploaded.secureUrl());
            user.setAvatarPublicId(uploaded.publicId());
            user.setUpdatedAt(Instant.now(clock));
            appUserRepository.saveAndFlush(user);
            AppUserAccountView view = appUserRepository.findAccountById(user.getId())
                    .orElseThrow(() -> new UnauthorizedStaffException(MSG_AUTH_REQUIRED));
            return AuthService.toAuthUserView(view);
        });
        log.info("AUDIT event=UPLOAD_AVATAR userId={} username={}", userId, authSubject.subject());
        return updated;
    }

    public AuthUserView deleteAvatar(Authentication authentication) {
        AuthSubject authSubject = requireAuthenticatedSubject(authentication);
        authRateLimiter.checkAvatarUploadIdentifier(authSubject.subject());

        AvatarDeleteTarget target = transactionTemplate.execute(_ -> {
            Long userId = resolveMutableAppUserId(authSubject);
            AppUserEntity user = appUserRepository.findById(userId)
                    .orElseThrow(() -> new UnauthorizedStaffException(MSG_AUTH_REQUIRED));
            return new AvatarDeleteTarget(user.getId(), user.getAvatarPublicId());
        });
        if (target == null) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }

        // Destroy remote asset outside DB transaction before clearing local DB columns.
        if (target.avatarPublicId() != null
                && !target.avatarPublicId().isBlank()
                && cloudinaryAvatarService.isConfigured()) {
            cloudinaryAvatarService.destroyAsset(target.avatarPublicId());
        }

        AuthUserView updated = transactionTemplate.execute(_ -> {
            AppUserEntity user = appUserRepository.findByIdForUpdate(target.userId())
                    .orElseThrow(() -> new UnauthorizedStaffException(MSG_AUTH_REQUIRED));
            if (!user.isEnabled()) {
                throw new InvalidCredentialsException(MSG_DISABLED_ACCOUNT);
            }
            user.setAvatarUrl(null);
            user.setAvatarPublicId(null);
            user.setUpdatedAt(Instant.now(clock));
            appUserRepository.saveAndFlush(user);
            AppUserAccountView view = appUserRepository.findAccountById(user.getId())
                    .orElseThrow(() -> new UnauthorizedStaffException(MSG_AUTH_REQUIRED));
            return AuthService.toAuthUserView(view);
        });
        log.info("AUDIT event=DELETE_AVATAR userId={} username={}", target.userId(), authSubject.subject());
        return updated;
    }

    private Long resolveMutableAppUserId(AuthSubject authSubject) {
        Optional<AppUserAccountView> accountOpt = appUserRepository.findAccountByUsername(authSubject.subject());
        if (accountOpt.isEmpty()) {
            if (authSubject.principal() instanceof StaffPrincipal) {
                throw new ConflictException("INVALID_STATE_TRANSITION", MSG_LEGACY_STAFF_UNSUPPORTED);
            }
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }
        AppUserAccountView account = accountOpt.get();
        if (!account.isEnabled()) {
            throw new InvalidCredentialsException(MSG_DISABLED_ACCOUNT);
        }
        return account.getId();
    }

    private static AuthSubject requireAuthenticatedSubject(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }
        Object principal = authentication.getPrincipal();
        if (principal == null) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }
        String subject = switch (principal) {
            case AdminPrincipal admin -> admin.username();
            case StaffPrincipal staff -> staff.username();
            case StudentPrincipal student -> student.studentCode();
            default -> throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        };
        if (subject == null || subject.isBlank()) {
            throw new UnauthorizedStaffException(MSG_AUTH_REQUIRED);
        }
        return new AuthSubject(principal, subject);
    }

    private record AuthSubject(Object principal, String subject) {
    }

    private record AvatarDeleteTarget(long userId, String avatarPublicId) {
    }
}
