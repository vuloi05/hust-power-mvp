import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { normalizePathname, type RouteParams } from './matchRoute';

export interface RouterLocation {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
}

export interface NavigateOptions {
  readonly replace?: boolean;
}

export type NavigateFn = (to: string, options?: NavigateOptions) => void;

interface RouterContextValue {
  readonly location: RouterLocation;
  readonly navigate: NavigateFn;
}

function readWindowLocation(): RouterLocation {
  if (typeof window === 'undefined') {
    return { pathname: '/', search: '', hash: '' };
  }
  return {
    pathname: normalizePathname(window.location.pathname || '/'),
    search: window.location.search || '',
    hash: window.location.hash || '',
  };
}

function parseTargetLocation(to: string): RouterLocation {
  const hashIndex = to.indexOf('#');
  const beforeHash = hashIndex >= 0 ? to.slice(0, hashIndex) : to;
  const hash = hashIndex >= 0 ? to.slice(hashIndex) : '';
  const searchIndex = beforeHash.indexOf('?');
  const rawPathname = searchIndex >= 0 ? beforeHash.slice(0, searchIndex) : beforeHash;
  const search = searchIndex >= 0 ? beforeHash.slice(searchIndex) : '';
  return {
    pathname: normalizePathname(rawPathname || '/'),
    search,
    hash,
  };
}

const RouterContext = createContext<RouterContextValue>({
  location: { pathname: '/', search: '', hash: '' },
  navigate: () => {},
});

export const RouteParamsContext = createContext<RouteParams>({});

export interface RouterProviderProps {
  readonly children: ReactNode;
}

export function RouterProvider({ children }: RouterProviderProps) {
  const [location, setLocation] = useState<RouterLocation>(() => readWindowLocation());

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handlePopState = () => {
      setLocation(readWindowLocation());
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const navigate = useCallback<NavigateFn>((to, options) => {
    const nextLoc = parseTargetLocation(to);
    const nextUrl = `${nextLoc.pathname}${nextLoc.search}${nextLoc.hash}`;

    if (typeof window !== 'undefined') {
      const current = readWindowLocation();
      const currentUrl = `${current.pathname}${current.search}${current.hash}`;
      if (currentUrl !== nextUrl || options?.replace) {
        if (options?.replace) {
          window.history.replaceState(null, '', nextUrl);
        } else {
          window.history.pushState(null, '', nextUrl);
        }
      }
    }

    setLocation(nextLoc);
  }, []);

  const value = useMemo<RouterContextValue>(
    () => ({ location, navigate }),
    [location, navigate],
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useLocation(): RouterLocation {
  return useContext(RouterContext).location;
}

export function useNavigate(): NavigateFn {
  return useContext(RouterContext).navigate;
}

export function useSearchParams(): URLSearchParams {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

export function useParams<T extends Record<string, string | undefined> = RouteParams>(): T {
  return useContext(RouteParamsContext) as T;
}
