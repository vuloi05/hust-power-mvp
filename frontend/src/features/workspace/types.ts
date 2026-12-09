import type { ProblemCode, SuggestedCounter } from '../../api/problemDetail';
import type { HealthResponse } from '../../api/types';

export type WorkspaceTab = 'outlet-map' | 'lending' | 'staff' | 'admin';

export type OnlineStatusKind = 'online' | 'reconnecting' | 'offline' | 'server-unavailable';

export type HealthState =
  | { readonly kind: 'checking'; readonly onlineStatus?: OnlineStatusKind }
  | {
      readonly kind: 'up';
      readonly onlineStatus?: OnlineStatusKind;
      readonly data: HealthResponse;
    }
  | {
      readonly kind: 'down';
      readonly onlineStatus?: OnlineStatusKind;
      readonly httpStatus?: number;
    };

export interface StaffSession {
  readonly token: string | null;
  readonly role: string;
  readonly counterCode: string | null;
  readonly expiresAt: string;
}

export interface ActionBanner {
  readonly kind: 'error' | 'success' | 'info';
  readonly message: string;
  readonly code?: ProblemCode;
  readonly detail?: string;
  readonly suggestedAlternatives?: readonly SuggestedCounter[];
}
