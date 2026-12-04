export type RouteParams = Readonly<Record<string, string>>;

export interface RouteMatch {
  readonly pattern: string;
  readonly params: RouteParams;
}

export function normalizePathname(pathname: string): string {
  const trimmed = pathname.trim();
  if (!trimmed || trimmed === '/') {
    return '/';
  }
  const ensured = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return ensured.length > 1 && ensured.endsWith('/') ? ensured.slice(0, -1) : ensured;
}

export function matchRoutePattern(pattern: string, pathname: string): RouteParams | null {
  if (pattern === '*') {
    return {};
  }

  const normalizedPattern = normalizePathname(pattern);
  const normalizedPath = normalizePathname(pathname);

  if (normalizedPattern === '/' && normalizedPath === '/') {
    return {};
  }
  if (normalizedPattern === '/' || normalizedPath === '/') {
    return null;
  }

  const patternSegments = normalizedPattern.slice(1).split('/');
  const pathSegments = normalizedPath.slice(1).split('/');

  if (patternSegments.length !== pathSegments.length) {
    return null;
  }

  const params: Record<string, string> = {};
  for (let i = 0; i < patternSegments.length; i += 1) {
    const pSeg = patternSegments[i];
    const vSeg = pathSegments[i];
    if (pSeg === undefined || vSeg === undefined) {
      return null;
    }
    if (pSeg.startsWith(':')) {
      const paramName = pSeg.slice(1);
      if (!paramName || vSeg.length === 0) {
        return null;
      }
      try {
        params[paramName] = decodeURIComponent(vSeg);
      } catch {
        return null;
      }
    } else if (pSeg !== vSeg) {
      return null;
    }
  }

  return params;
}
