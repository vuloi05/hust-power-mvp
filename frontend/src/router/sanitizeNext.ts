const ALLOWED_INTERNAL_PREFIXES = ['/map', '/lending', '/staff', '/admin'] as const;
const BLOCKED_NEXT_PREFIXES = ['/login', '/forgot-password', '/403', '/404'] as const;

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function sanitizeNextPath(rawNext: string | null | undefined): string | null {
  if (!rawNext) {
    return null;
  }

  const trimmedRaw = rawNext.trim();
  if (trimmedRaw.length === 0) {
    return null;
  }

  // Block backslash, encoded backslash, null bytes, and ASCII control characters before decode.
  if (/\\|%5c|%00|\0/i.test(trimmedRaw) || hasControlCharacter(trimmedRaw)) {
    return null;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(trimmedRaw).trim();
  } catch {
    return null;
  }

  if (decoded.length === 0 || decoded.includes('\\') || hasControlCharacter(decoded)) {
    return null;
  }

  // Must start with a single leading '/' (rejects //evil.com, https://, http://, javascript:, data:).
  if (!/^\/(?!\/)/.test(decoded)) {
    return null;
  }

  const normalizedRaw = trimmedRaw.startsWith('/') ? trimmedRaw : decoded;
  if (!/^\/(?!\/)/.test(normalizedRaw)) {
    return null;
  }

  const pathOnly = normalizedRaw.split(/[?#]/, 1)[0] ?? '/';
  if (
    BLOCKED_NEXT_PREFIXES.some(
      (blocked) => pathOnly === blocked || pathOnly.startsWith(`${blocked}/`),
    )
  ) {
    return null;
  }

  if (
    pathOnly === '/' ||
    ALLOWED_INTERNAL_PREFIXES.some(
      (prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`),
    )
  ) {
    return normalizedRaw;
  }

  return null;
}
