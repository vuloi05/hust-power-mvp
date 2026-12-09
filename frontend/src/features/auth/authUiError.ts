import { ApiError, type ProblemCode } from '../../api/problemDetail';
import type { TranslationDictionary } from '../../i18n';

export type AuthValidationKey =
  | 'auth.validationDisplayNameRequired'
  | 'auth.validationIdentifierRequired'
  | 'auth.validationStudentCodeHust'
  | 'auth.validationEmailInvalid'
  | 'auth.validationEmailDomainInvalid'
  | 'auth.validationPasswordLength'
  | 'auth.validationPasswordMismatch'
  | 'auth.validationForgotIdentifierRequired'
  | 'auth.validationResetCodeRequired'
  | 'auth.emailNotVerifiedBanner'
  | 'auth.verifyEmailInvalidToken'
  | 'problem.EMAIL_STUDENT_CODE_MISMATCH'
  | 'changePassword.validationCurrentRequired'
  | 'changePassword.validationNewLength'
  | 'changePassword.validationSameAsCurrent'
  | 'changePassword.validationMismatch'
  | 'profile.cropInvalidType'
  | 'profile.cropFileTooLarge'
  | 'profile.cropProcessingError'
  | 'profile.displayNameErrorLength';

export type AuthCropErrorKey = 'profile.cropProcessingError' | 'profile.cropFileTooLarge';

export type AuthUiError =
  | { readonly kind: 'key'; readonly key: AuthValidationKey }
  | {
      readonly kind: 'problem';
      readonly code: ProblemCode;
      readonly retryAfterSeconds?: number;
      readonly violationCount?: number;
    };

export function toAuthUiError(error: unknown): AuthUiError {
  if (error instanceof ApiError) {
    return {
      kind: 'problem',
      code: error.code,
      retryAfterSeconds: error.retryAfterSeconds,
      violationCount: error.violations.length > 0 ? error.violations.length : undefined,
    };
  }
  return {
    kind: 'problem',
    code: 'NETWORK_ERROR',
  };
}

function resolveValidationKey(t: TranslationDictionary, key: AuthValidationKey): string {
  switch (key) {
    case 'auth.validationDisplayNameRequired':
      return t.auth.validationDisplayNameRequired;
    case 'auth.validationIdentifierRequired':
      return t.auth.validationIdentifierRequired;
    case 'auth.validationStudentCodeHust':
      return t.auth.validationStudentCodeHust;
    case 'auth.validationEmailInvalid':
      return t.auth.validationEmailInvalid;
    case 'auth.validationEmailDomainInvalid':
      return t.auth.validationEmailDomainInvalid;
    case 'auth.validationPasswordLength':
      return t.auth.validationPasswordLength;
    case 'auth.validationPasswordMismatch':
      return t.auth.validationPasswordMismatch;
    case 'auth.validationForgotIdentifierRequired':
      return t.auth.validationForgotIdentifierRequired;
    case 'auth.validationResetCodeRequired':
      return t.auth.validationResetCodeRequired;
    case 'auth.emailNotVerifiedBanner':
      return t.auth.emailNotVerifiedBanner;
    case 'auth.verifyEmailInvalidToken':
      return t.auth.verifyEmailInvalidToken;
    case 'problem.EMAIL_STUDENT_CODE_MISMATCH':
      return t.problemCodes.EMAIL_STUDENT_CODE_MISMATCH;
    case 'changePassword.validationCurrentRequired':
      return t.changePassword.validationCurrentRequired;
    case 'changePassword.validationNewLength':
      return t.changePassword.validationNewLength;
    case 'changePassword.validationSameAsCurrent':
      return t.changePassword.validationSameAsCurrent;
    case 'changePassword.validationMismatch':
      return t.changePassword.validationMismatch;
    case 'profile.cropInvalidType':
      return t.profile.cropInvalidType;
    case 'profile.cropFileTooLarge':
      return t.profile.cropFileTooLarge;
    case 'profile.cropProcessingError':
      return t.profile.cropProcessingError;
    case 'profile.displayNameErrorLength':
      return t.profile.displayNameErrorLength;
  }
}

export function resolveAuthUiError(
  t: TranslationDictionary,
  error: AuthUiError | null,
  retryAfterOverride?: number,
): string | null {
  if (!error) {
    return null;
  }
  if (error.kind === 'key') {
    return resolveValidationKey(t, error.key);
  }

  const baseMessage = t.problemCodes[error.code] ?? t.problemCodes.UNEXPECTED_RESPONSE;
  const parts: string[] = [baseMessage];

  if (error.code === 'RATE_LIMIT_EXCEEDED') {
    const waitSec = retryAfterOverride ?? error.retryAfterSeconds;
    if (waitSec !== undefined && waitSec > 0) {
      parts.push(t.problemCodes.rateLimitRetryAfter(waitSec));
    }
  }

  if (
    error.code === 'VALIDATION_ERROR' &&
    error.violationCount !== undefined &&
    error.violationCount > 0
  ) {
    parts.push(t.problemCodes.validationFieldCount(error.violationCount));
  }

  return parts.join(' ');
}
