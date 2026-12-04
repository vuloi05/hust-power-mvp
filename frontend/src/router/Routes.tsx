import { useEffect, type ReactNode } from 'react';
import { matchRoutePattern } from './matchRoute';
import { RouteParamsContext, useLocation, useNavigate } from './RouterContext';

export interface RouteDefinition {
  readonly path: string;
  readonly element: ReactNode;
}

export interface RoutesProps {
  readonly routes: readonly RouteDefinition[];
}

export function Routes({ routes }: RoutesProps) {
  const { pathname } = useLocation();

  for (const route of routes) {
    const matchedParams = matchRoutePattern(route.path, pathname);
    if (matchedParams !== null) {
      return (
        <RouteParamsContext.Provider value={matchedParams}>
          {route.element}
        </RouteParamsContext.Provider>
      );
    }
  }

  return null;
}

export interface NavigateProps {
  readonly to: string;
  readonly replace?: boolean;
}

export function Navigate({ to, replace = false }: NavigateProps) {
  const navigate = useNavigate();

  useEffect(() => {
    navigate(to, { replace });
  }, [navigate, replace, to]);

  return null;
}
