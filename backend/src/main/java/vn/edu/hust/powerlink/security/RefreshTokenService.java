package vn.edu.hust.powerlink.security;

import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.powerlink.common.exception.InvalidCredentialsException;

@Service
public class RefreshTokenService {

    private static final String MSG_INVALID_REFRESH = "Invalid or expired refresh token.";

    private final UserRefreshTokenRepository refreshTokenRepository;
    private final AppUserRepository appUserRepository;
    private final TokenService tokenService;
    private final Clock clock;
    private final TransactionTemplate requiresNewTransaction;

    public RefreshTokenService(
            UserRefreshTokenRepository refreshTokenRepository,
            AppUserRepository appUserRepository,
            TokenService tokenService,
            Clock clock,
            PlatformTransactionManager transactionManager
    ) {
        this.refreshTokenRepository = refreshTokenRepository;
        this.appUserRepository = appUserRepository;
        this.tokenService = tokenService;
        this.clock = clock;
        this.requiresNewTransaction = new TransactionTemplate(transactionManager);
        this.requiresNewTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @Transactional(readOnly = true)
    public boolean hasUsableRefreshToken(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            return false;
        }
        String trimmedRefresh = rawRefreshToken.trim();
        Optional<TokenService.VerifiedToken> verifiedOpt = tokenService.verifyRefreshToken(trimmedRefresh);
        if (verifiedOpt.isEmpty()) {
            return false;
        }
        TokenService.VerifiedToken verified = verifiedOpt.get();
        String tokenHash = TokenService.sha256Hex(trimmedRefresh);
        UserRefreshTokenEntity stored = refreshTokenRepository.findByTokenHash(tokenHash).orElse(null);
        if (stored == null || stored.getRevokedAt() != null || stored.getReplacedByJti() != null) {
            return false;
        }
        Instant now = Instant.now(clock);
        if (!stored.getExpiresAt().isAfter(now)) {
            return false;
        }
        AppUserAccountView account = appUserRepository.findAccountById(stored.getUserId()).orElse(null);
        return account != null
                && account.isEnabled()
                && verified.tokenVersion() == account.getTokenVersion();
    }

    @Transactional
    public TokenPair issueTokenPair(AppUserAccountView account) {
        String familyId = UUID.randomUUID().toString();
        return issueTokenPairWithFamily(account, familyId);
    }

    public RotatedTokenPair rotateRefreshToken(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            throw new InvalidCredentialsException(MSG_INVALID_REFRESH);
        }
        String trimmedRefresh = rawRefreshToken.trim();
        TokenService.VerifiedToken verified = tokenService.verifyRefreshToken(trimmedRefresh)
                .orElseThrow(() -> new InvalidCredentialsException(MSG_INVALID_REFRESH));

        String tokenHash = TokenService.sha256Hex(trimmedRefresh);
        // Execute lookup and rotation in an isolated transaction so any FOR UPDATE lock is released
        // before revoking the token family in a separate transaction.
        RotationStepResult stepResult = requiresNewTransaction.execute(status -> {
            UserRefreshTokenEntity stored = refreshTokenRepository.findByTokenHashForUpdate(tokenHash)
                    .orElse(null);
            if (stored == null) {
                return RotationStepResult.fail(null, MSG_INVALID_REFRESH);
            }
            if (stored.getRevokedAt() != null || stored.getReplacedByJti() != null) {
                return RotationStepResult.fail(
                        stored.getFamilyId(),
                        "Refresh token reuse detected; session family revoked."
                );
            }
            Instant now = Instant.now(clock);
            if (!stored.getExpiresAt().isAfter(now)) {
                return RotationStepResult.fail(stored.getFamilyId(), MSG_INVALID_REFRESH);
            }
            AppUserAccountView account = appUserRepository.findAccountById(stored.getUserId())
                    .orElse(null);
            if (account == null || !account.isEnabled() || verified.tokenVersion() != account.getTokenVersion()) {
                return RotationStepResult.fail(stored.getFamilyId(), MSG_INVALID_REFRESH);
            }
            TokenPair nextPair = issueTokenPairWithFamily(account, stored.getFamilyId());
            stored.setRevokedAt(now);
            stored.setReplacedByJti(nextPair.refreshToken().jti());
            refreshTokenRepository.save(stored);
            return RotationStepResult.success(
                    new RotatedTokenPair(account, nextPair.accessToken(), nextPair.refreshToken())
            );
        });

        if (stepResult == null) {
            throw new InvalidCredentialsException(MSG_INVALID_REFRESH);
        }
        if (stepResult.rotated() != null) {
            return stepResult.rotated();
        }
        if (stepResult.familyIdToRevoke() != null) {
            revokeFamilyInNewTransaction(stepResult.familyIdToRevoke());
        }
        throw new InvalidCredentialsException(stepResult.errorMessage());
    }

    @Transactional
    public void revokeByRawRefreshToken(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            return;
        }
        String tokenHash = TokenService.sha256Hex(rawRefreshToken.trim());
        Optional<UserRefreshTokenEntity> stored = refreshTokenRepository.findByTokenHashForUpdate(tokenHash);
        stored.ifPresent(entity -> refreshTokenRepository.revokeFamily(entity.getFamilyId(), Instant.now(clock)));
    }

    @Transactional
    public void revokeAllForUserId(long userId) {
        refreshTokenRepository.revokeAllActiveByUserId(userId, Instant.now(clock));
    }

    private TokenPair issueTokenPairWithFamily(AppUserAccountView account, String familyId) {
        Instant now = Instant.now(clock);
        TokenService.IssuedToken accessToken = tokenService.issueAccessToken(account);
        TokenService.IssuedToken refreshToken = tokenService.issueRefreshToken(account);
        String refreshHash = TokenService.sha256Hex(refreshToken.token());
        UserRefreshTokenEntity entity = new UserRefreshTokenEntity(
                account.getId(),
                refreshToken.jti(),
                familyId,
                refreshHash,
                now,
                refreshToken.expiresAt()
        );
        refreshTokenRepository.save(entity);
        return new TokenPair(accessToken, refreshToken);
    }

    private void revokeFamilyInNewTransaction(String familyId) {
        Instant now = Instant.now(clock);
        requiresNewTransaction.executeWithoutResult(
                status -> refreshTokenRepository.revokeFamily(familyId, now)
        );
    }

    public record TokenPair(TokenService.IssuedToken accessToken, TokenService.IssuedToken refreshToken) {
    }

    public record RotatedTokenPair(
            AppUserAccountView account,
            TokenService.IssuedToken accessToken,
            TokenService.IssuedToken refreshToken
    ) {
    }

    private record RotationStepResult(RotatedTokenPair rotated, String familyIdToRevoke, String errorMessage) {
        static RotationStepResult success(RotatedTokenPair rotated) {
            return new RotationStepResult(rotated, null, null);
        }

        static RotationStepResult fail(String familyIdToRevoke, String errorMessage) {
            return new RotationStepResult(null, familyIdToRevoke, errorMessage);
        }
    }
}
