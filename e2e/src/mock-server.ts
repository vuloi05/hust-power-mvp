import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { resolveDefaultTestPassword } from "./config.js";
import type {
  AdminBuildingView,
  AdminCameraToggleResponse,
  AdminOverviewResponse,
  AdminReportView,
  AdminUserView,
  AiAdminConfig,
  AiChatResponse,
  AiConversationSummary,
  AiHistoryMessage,
  AiHoldQrCard,
  AiLink,
  AiLoanTimerCard,
  AiPendingAction,
  AiRichCard,
  AiRole,
  AiRouterKeyStatus,
  AuthProvider,
  AuthUserView,
  BatteryUnitDto,
  BatteryUnitStatus,
  BuildingFloorSummaryDto,
  BuildingSummary,
  ContextualLandmarkGuidance,
  CounterSummary,
  DeskNode,
  DeskSessionResponse,
  DeskStatus,
  DeskStatusAction,
  DeskStatusProvenance,
  HoldResponse,
  JwtClaims,
  JwtHeader,
  LoanResponse,
  OutletPort,
  OutletType,
  ProblemDetail,
  ReportTriageStatus,
  ReportedDeskStatus,
  ReturnedUnitStatus,
  RoomCameraInfoResponse,
  RoomCameraOverlayDto,
  RoomDetailInfo,
  RoomMapDetail,
  RoomSearchResponse,
  RoomSummary,
  SelectableShiftCode,
  ShiftCode,
  ShiftInfo,
  StaffHoldView,
  StaffLoanLookupView,
  SuggestedAlternative,
  SupportedLocale,
  UserRole,
  ValidationViolation,
  VisionCameraHealthStatus,
  VisionDeskStatus,
  VisionSourceKind,
} from "./types.js";

const STUDENT_CODE_REGEX = /^(20[1-3][0-9]{5}|[A-Za-z0-9_-]{6,20})$/;
const HUST_STUDENT_CODE_REGEX = /^20[1-3][0-9]{5}$/;
const EMAIL_VERIFICATION_TTL_HOURS = 24;
const EMAIL_VERIFICATION_RATE_LIMIT_CAPACITY = 15;
const HOLD_URI_REGEX = /^powerlink:\/\/hold\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\/?$/i;
const LOOKUP_HOLD_URI_REGEX = /^powerlink:\/\/hold\/(PL-\d{3,})\/([A-Za-z0-9_-]{4,32})\/?$/i;
const LEGACY_HOLD_URI_REGEX = /^POWERLINK:HOLD:(\d+):([A-Za-z0-9_-]+)$/i;
const PICKUP_CODE_REGEX = /^PL-\d+$/i;
const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{3,64}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RATE_LIMIT_CAPACITY = 60;
const IP_WRITE_RATE_LIMIT_CAPACITY = 1200;
const AUTH_RATE_LIMIT_CAPACITY = 360;
const PASSWORD_RESET_RATE_LIMIT_CAPACITY = 15;
const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000;
const PASSWORD_RESET_MAX_ATTEMPTS = 5;
const PASSWORD_RESET_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PASSWORD_RESET_CODE_LENGTH = 8;
const STAFF_LOGIN_CAPACITY = 60;
const CHANGE_PASSWORD_RATE_LIMIT_CAPACITY = 10;
const PROFILE_WRITE_RATE_LIMIT_CAPACITY = 30;
const STAFF_LOOKUP_RATE_LIMIT_CAPACITY = 20;
const STAFF_RATE_LIMIT_CAPACITY = 300;
const READ_RATE_LIMIT_CAPACITY = 1200;
const RATE_LIMIT_WINDOW_MS = 60_000;
const HOLD_TTL_MS = 5 * 60 * 1000;
const LOAN_TTL_MS = 120 * 60 * 1000;
const DEFAULT_MAX_LOAN_DURATION_MINUTES = 120;
const DEFAULT_EXTENSION_WINDOW_MINUTES = 5;
const DEFAULT_LOAN_REMINDER_MINUTES = 5;
const MAX_AVATAR_BYTES = 2_097_152;
const MAX_MULTIPART_BODY_BYTES = 4_194_304;
const WEAK_PASSWORD_BLOCKLIST = new Set<string>([
  "password",
  "password1",
  "password123",
  "12345678",
  "123456789",
  "1234567890",
  "qwerty123",
  "qwertyui",
  "letmein1",
  "admin123",
  "welcome1",
  "hust1234",
  "hustpower",
  "iloveyou",
  "abc12345",
]);
const ACCESS_TOKEN_TTL_SECONDS = 900;
const REFRESH_TOKEN_TTL_SECONDS = 604_800;
const JWT_ISSUER = "hust-power";
const MAX_LOAN_EXTENSIONS = 2;
const ICT_OFFSET_MINUTES = 7 * 60;
const METERS_PER_UNIT = 4.2;
const WALKING_SPEED_METERS_PER_MINUTE = 75.0;
const SESSION_COOKIE_NAME = "HUST_POWER_SESSION";
const REFRESH_COOKIE_NAME = "HUST_POWER_REFRESH";
const STATIC_CORS_ORIGINS = new Set<string>([
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

const OWASP_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https://res.cloudinary.com; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
};

const CUE_KEYS_BY_CODE: Record<string, readonly string[]> = {
  D9: ["building.d9.cue_lecture_slab", "building.d9.cue_large_halls"],
  TQB: ["building.tqb.cue_library_size", "building.tqb.cue_study_floors"],
  D4: ["building.d4.cue_cluster_parabol", "building.d4.cue_compact_rooms"],
  TC: ["building.tc.cue_le_thanh_nghi", "building.tc.cue_medium_halls"],
  C1: ["building.c1.cue_constructivism", "building.c1.cue_c1_plaza"],
  C2: ["building.c2.cue_auditorium_roof", "building.c2.cue_east_c1"],
  C7: ["building.c7.cue_floors_basement", "building.c7.cue_e_shape"],
  D3: ["building.d3.cue_east_slab", "building.d3.cue_tran_dai_nghia"],
  "D3-5": ["building.d3_5.cue_connector", "building.d3_5.cue_room_prefix"],
  D5: ["building.d5.cue_parallel_d3", "building.d5.cue_tran_dai_nghia"],
  D6: ["building.d6.cue_parallel_d4", "building.d6.cue_cluster"],
  D7: ["building.d7.cue_paired_d9", "building.d7.cue_ho_tien"],
  D8: ["building.d8.cue_highrise", "building.d8.cue_tallest_d_zone"],
  B1: ["building.b1.cue_address", "building.b1.cue_soict"],
};

type DbRole = "ROLE_STUDENT" | "ROLE_STAFF" | "ROLE_ADMIN";

interface InternalBuildingRecord extends BuildingSummary {
  id: number;
}

interface InternalRoomRecord {
  info: RoomDetailInfo;
  desks: DeskNode[];
}

interface InternalHoldRecord extends HoldResponse {
  counterId: number;
  studentCode: string;
  laptopBatteryPercent?: number | null;
  requestedLoanMinutes: number;
}

interface InternalLoanRecord extends LoanResponse {
  counterId: number;
  holdId: number | null;
  requestedLoanMinutes: number;
}

interface InternalDeskSession extends DeskSessionResponse {
  studentCode: string;
  portCount: number;
}

interface InternalAppUser {
  id: number;
  username: string;
  password: string | null;
  role: DbRole;
  displayName: string;
  studentCode: string | null;
  email: string | null;
  avatarUrl: string | null;
  avatarPublicId: string | null;
  counterId: number | null;
  counterCode: string | null;
  authProvider: AuthProvider;
  mustSetPassword: boolean;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  tokenVersion: number;
  enabled: boolean;
  createdAt: string;
}

interface EmailVerificationRecord {
  id: number;
  userId: number;
  tokenHash: string;
  expiresAtMs: number;
  usedAtMs: number | null;
}

interface InternalReportRecord {
  id: number;
  deskId: number;
  studentCode: string;
  reportedStatus: ReportedDeskStatus;
  note: string | null;
  status: ReportTriageStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
}

interface RateBucket {
  remaining: number;
  resetAtMs: number;
  lastRefillMs?: number;
}

interface VerifiedTokenContext {
  userId?: number;
  subject: string;
  role: DbRole;
  displayName: string;
  studentCode: string | null;
  counterCode: string | null;
  authMethod?: "student_session" | "account";
  jti: string;
  ver: number;
  type: "access" | "refresh";
  expiresAtMs: number;
}

interface RefreshTokenRecord {
  jti: string;
  familyId: string;
  userId?: number;
  subject: string;
  role: DbRole;
  displayName: string;
  studentCode: string | null;
  counterCode: string | null;
  tokenVersion: number;
  expiresAtMs: number;
  revoked: boolean;
}

interface PasswordResetRecord {
  id: number;
  userId: number;
  tokenHashHex: string;
  createdAtMs: number;
  expiresAtMs: number;
  usedAtMs: number | null;
  attempts: number;
  maxAttempts: number;
}

type CheckoutLookupKind = "HOLD_URI" | "LEGACY_HOLD_URI" | "PICKUP_CODE" | "STUDENT_CODE" | "INVALID";

interface NormalizedCheckoutLookup {
  readonly kind: CheckoutLookupKind;
  readonly raw: string;
  readonly holdId?: number;
  readonly pickupCode?: string;
  readonly studentCode?: string;
  readonly canonicalQrPayload?: string;
}

function normalizeCheckoutLookup(rawLookup: string): NormalizedCheckoutLookup {
  const trimmed = rawLookup.trim();
  if (trimmed.length === 0) {
    return { kind: "INVALID", raw: "" };
  }
  const holdUriMatch = HOLD_URI_REGEX.exec(trimmed);
  if (holdUriMatch) {
    const pickupCode = (holdUriMatch[1] ?? "").toUpperCase();
    const studentCode = holdUriMatch[2] ?? "";
    if (!STUDENT_CODE_REGEX.test(studentCode)) {
      return { kind: "INVALID", raw: trimmed };
    }
    return {
      kind: "HOLD_URI",
      raw: trimmed,
      pickupCode,
      studentCode,
      canonicalQrPayload: `powerlink://hold/${pickupCode}/${studentCode}`,
    };
  }
  const legacyMatch = LEGACY_HOLD_URI_REGEX.exec(trimmed);
  if (legacyMatch) {
    const parsedHoldId = Number.parseInt(legacyMatch[1] ?? "", 10);
    if (!Number.isSafeInteger(parsedHoldId) || parsedHoldId <= 0) {
      return { kind: "INVALID", raw: trimmed };
    }
    return {
      kind: "LEGACY_HOLD_URI",
      raw: trimmed,
      holdId: parsedHoldId,
      pickupCode: (legacyMatch[2] ?? "").toUpperCase(),
    };
  }
  if (PICKUP_CODE_REGEX.test(trimmed)) {
    return {
      kind: "PICKUP_CODE",
      raw: trimmed,
      pickupCode: trimmed.toUpperCase(),
    };
  }
  if (STUDENT_CODE_REGEX.test(trimmed)) {
    return {
      kind: "STUDENT_CODE",
      raw: trimmed,
      studentCode: trimmed,
    };
  }
  return { kind: "INVALID", raw: trimmed };
}

function holdMatchesNormalizedLookup(hold: InternalHoldRecord, lookup: NormalizedCheckoutLookup): boolean {
  switch (lookup.kind) {
    case "HOLD_URI":
      return (
        lookup.studentCode === hold.studentCode &&
        (lookup.pickupCode === hold.pickupCode.toUpperCase() ||
          lookup.canonicalQrPayload?.toLowerCase() === hold.qrPayload.toLowerCase())
      );
    case "LEGACY_HOLD_URI":
      return lookup.holdId === hold.holdId && lookup.pickupCode === hold.pickupCode.toUpperCase();
    case "PICKUP_CODE":
      return lookup.pickupCode === hold.pickupCode.toUpperCase();
    case "STUDENT_CODE":
      return lookup.studentCode === hold.studentCode;
    default:
      return false;
  }
}

export interface MockServerInstance {
  server: http.Server;
  url: string;
  port: number;
  reset: () => void;
  setMockTimeIct: (hhmm: string | null) => void;
  expireActiveHoldForStudent: (studentCode: string) => boolean;
  setMockCameraState: (
    roomCode: string,
    patch: { enabled?: boolean; sourceKind?: VisionSourceKind; healthStatus?: VisionCameraHealthStatus },
    options?: { emitSse?: boolean },
  ) => void;
  emitMockVisionDeskEvent: (
    roomCode: string,
    deskCode: string,
    visionStatus: VisionDeskStatus,
    confidence?: number | null,
  ) => void;
  hasRoomVisionSseSubscriber: (roomCode: string) => boolean;
  getRecordedRequests: () => ReadonlyArray<{ method: string; pathname: string; host: string | null }>;
  close: () => Promise<void>;
}

function createMinimalValidMp4Buffer(): Buffer {
  // Valid 1-frame 16x16 H.264 Baseline (+faststart ftyp+moov+free+mdat) ISO-BMFF container so Chromium decodes <video> without MEDIA_ERR_SRC_NOT_SUPPORTED while preserving Range/206 testing.
  return Buffer.from(
    "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMPbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAAGQAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAjl0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAAGQAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAABkAAAAAAABAAAAAAGxbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAABABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABXG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAARxzdGJsAAAAuHN0c2QAAAAAAAAAAQAAAKhhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM2MC4zMS4xMDIgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAALmF2Y0MBQsAe/+EAFmdCwB7ZHsBEAAADAAQAAAMAUDxYuSABAAVoy4PLIAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAMZwAADGcAAAABhzdHRzAAAAAAAAAAEAAAABAAAEAAAAABxzdHNjAAAAAAAAAAEAAAABAAAAAQAAAAEAAAAUc3RzegAAAAAAAAJ7AAAAAQAAABRzdGNvAAAAAAAAAAEAAAM/AAAAYnVkdGEAAABabWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAtaWxzdAAAACWpdG9vAAAAHWRhdGEAAAABAAAAAExhdmY2MC4xNi4xMDAAAAAIZnJlZQAAAoNtZGF0AAACaQYF//9l3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NCByMzEwOCAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjMgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDE6MHgxMTEgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTEwIHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAACmWIhA3yYoAAtv4=",
    "base64",
  );
}

const MOCK_DEMO_MP4_BYTES = createMinimalValidMp4Buffer();

const SELECTABLE_SHIFTS: readonly ShiftInfo[] = [
  {
    id: 1,
    code: "CA_1",
    nameVi: "Ca 1 (Tiết 1–3)",
    nameEn: "Shift 1 (Periods 1–3)",
    nameJa: "1限シフト（1〜3時限）",
    startTime: "06:45",
    endTime: "09:15",
    active: false,
    nextShiftCode: "CA_2",
  },
  {
    id: 2,
    code: "CA_2",
    nameVi: "Ca 2 (Tiết 4–6)",
    nameEn: "Shift 2 (Periods 4–6)",
    nameJa: "2限シフト（4〜6時限）",
    startTime: "09:20",
    endTime: "11:50",
    active: false,
    nextShiftCode: "SELF_STUDY",
  },
  {
    id: 3,
    code: "CA_3",
    nameVi: "Ca 3 (Tiết 7–9)",
    nameEn: "Shift 3 (Periods 7–9)",
    nameJa: "3限シフト（7〜9時限）",
    startTime: "12:30",
    endTime: "15:00",
    active: false,
    nextShiftCode: "CA_4",
  },
  {
    id: 4,
    code: "CA_4",
    nameVi: "Ca 4 (Tiết 10–12)",
    nameEn: "Shift 4 (Periods 10–12)",
    nameJa: "4限シフト（10〜12時限）",
    startTime: "15:05",
    endTime: "17:35",
    active: false,
    nextShiftCode: "SELF_STUDY",
  },
  {
    id: 5,
    code: "SELF_STUDY",
    nameVi: "Giờ tự học",
    nameEn: "Self-Study Window",
    nameJa: "自習時間帯",
    startTime: "17:45",
    endTime: "21:30",
    active: false,
    nextShiftCode: "CA_1",
  },
];

function createSeedBuildings(): InternalBuildingRecord[] {
  const base: Array<Omit<InternalBuildingRecord, "architecturalCueKeys">> = [
    {
      id: 1,
      code: "D9",
      nameVi: "Giảng đường D9",
      nameEn: "Lecture Hall D9",
      nameJa: "D9講義棟",
      zone: "SOUTHEAST_LECTURE",
      powerLinkEnabled: true,
      floors: 5,
      mapX: 18.0,
      mapZ: 10.0,
      footprintW: 16.0,
      footprintD: 7.5,
      height: 5.0,
      silhouetteType: "LECTURE_SLAB_HIGHLIGHT",
      architecturalCues: "5-story lecture slab paired behind TQB with D7",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 1,
    },
    {
      id: 2,
      code: "TQB",
      nameVi: "Thư viện Tạ Quang Bửu",
      nameEn: "Ta Quang Buu Library",
      nameJa: "タ・クアン・ブー図書館",
      zone: "TA_QUANG_BUU_AXIS",
      powerLinkEnabled: true,
      floors: 10,
      mapX: -2.0,
      mapZ: 14.0,
      footprintW: 20.0,
      footprintD: 14.0,
      height: 10.0,
      silhouetteType: "LIBRARY_PODIUM_TOWER",
      architecturalCues: "5-floor podium and 10-floor central library tower",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 2,
    },
    {
      id: 3,
      code: "D4",
      nameVi: "Giảng đường D4",
      nameEn: "Lecture Hall D4",
      nameJa: "D4講義棟",
      zone: "WEST_LECTURE",
      powerLinkEnabled: true,
      floors: 5,
      mapX: -36.0,
      mapZ: -18.0,
      footprintW: 14.0,
      footprintD: 7.0,
      height: 5.0,
      silhouetteType: "LECTURE_SLAB_HIGHLIGHT",
      architecturalCues: "5-story compact lecture block along west corridor",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 1,
    },
    {
      id: 4,
      code: "TC",
      nameVi: "Tòa nhà Tự học TC",
      nameEn: "TC Lecture & Self-Study Hall",
      nameJa: "TC自習・講義棟",
      zone: "SOUTH_EAST_CORNER",
      powerLinkEnabled: true,
      floors: 5,
      mapX: 38.0,
      mapZ: 44.0,
      footprintW: 16.0,
      footprintD: 9.0,
      height: 5.0,
      silhouetteType: "LECTURE_SLAB_HIGHLIGHT",
      architecturalCues: "5-story southeast corner hall near Tran Dai Nghia",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 1,
    },
    {
      id: 5,
      code: "C1",
      nameVi: "Nhà C1",
      nameEn: "Building C1",
      nameJa: "C1号館",
      zone: "CENTRAL_NORTH",
      powerLinkEnabled: false,
      floors: 4,
      mapX: -12.0,
      mapZ: -43.0,
      footprintW: 34.0,
      footprintD: 8.0,
      height: 4.0,
      silhouetteType: "C1_WINGED_HALL",
      architecturalCues: "Iconic winged administration building facing C1 Plaza",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 0,
    },
    {
      id: 6,
      code: "C2",
      nameVi: "Hội trường C2",
      nameEn: "C2 Auditorium",
      nameJa: "C2講堂",
      zone: "CENTRAL_NORTH",
      powerLinkEnabled: false,
      floors: 3,
      mapX: 12.0,
      mapZ: -42.0,
      footprintW: 12.0,
      footprintD: 10.0,
      height: 3.5,
      silhouetteType: "AUDITORIUM_BLOCK",
      architecturalCues: "Main auditorium east of C1 Plaza",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 0,
    },
    {
      id: 7,
      code: "C7",
      nameVi: "Tòa nhà C7",
      nameEn: "Building C7",
      nameJa: "C7号館",
      zone: "NORTH_EAST",
      powerLinkEnabled: false,
      floors: 9,
      mapX: 36.0,
      mapZ: -34.0,
      footprintW: 18.0,
      footprintD: 16.0,
      height: 9.0,
      silhouetteType: "E_SHAPED_TOWER",
      architecturalCues: "9-story E-shaped engineering complex",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 0,
    },
    {
      id: 8,
      code: "D3",
      nameVi: "Giảng đường D3",
      nameEn: "Lecture Hall D3",
      nameJa: "D3講義棟",
      zone: "EAST_LECTURE",
      powerLinkEnabled: false,
      floors: 5,
      mapX: 36.0,
      mapZ: -12.0,
      footprintW: 15.0,
      footprintD: 7.0,
      height: 5.0,
      silhouetteType: "LECTURE_SLAB",
      architecturalCues: "5-story east lecture slab north of D3-5",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 0,
    },
    {
      id: 9,
      code: "D3-5",
      nameVi: "Giảng đường D3-5",
      nameEn: "Lecture Hall D3-5",
      nameJa: "D3-5講義棟",
      zone: "EAST_LECTURE",
      powerLinkEnabled: false,
      floors: 5,
      mapX: 36.0,
      mapZ: -4.0,
      footprintW: 11.0,
      footprintD: 8.0,
      height: 5.0,
      silhouetteType: "CONNECTOR_BRIDGE",
      architecturalCues: "Connector hall linking D3 and D5",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 0,
    },
    {
      id: 10,
      code: "D5",
      nameVi: "Giảng đường D5",
      nameEn: "Lecture Hall D5",
      nameJa: "D5講義棟",
      zone: "EAST_LECTURE",
      powerLinkEnabled: false,
      floors: 5,
      mapX: 36.0,
      mapZ: 4.0,
      footprintW: 15.0,
      footprintD: 7.0,
      height: 5.0,
      silhouetteType: "LECTURE_SLAB",
      architecturalCues: "5-story east lecture slab south of D3-5",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 0,
    },
    {
      id: 11,
      code: "D6",
      nameVi: "Giảng đường D6",
      nameEn: "Lecture Hall D6",
      nameJa: "D6講義棟",
      zone: "WEST_LECTURE",
      powerLinkEnabled: false,
      floors: 4,
      mapX: -36.0,
      mapZ: -6.0,
      footprintW: 14.0,
      footprintD: 7.0,
      height: 4.0,
      silhouetteType: "LECTURE_SLAB",
      architecturalCues: "4-story west lecture slab between D4 and D8",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 0,
    },
    {
      id: 12,
      code: "D7",
      nameVi: "Giảng đường D7",
      nameEn: "Lecture Hall D7",
      nameJa: "D7講義棟",
      zone: "SOUTH_EAST_LECTURE",
      powerLinkEnabled: false,
      floors: 5,
      mapX: 16.0,
      mapZ: -2.0,
      footprintW: 13.0,
      footprintD: 6.5,
      height: 5.0,
      silhouetteType: "LECTURE_SLAB",
      architecturalCues: "5-story lecture slab adjacent to D9",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 0,
    },
    {
      id: 13,
      code: "D8",
      nameVi: "Tòa nhà D8",
      nameEn: "Building D8",
      nameJa: "D8号館",
      zone: "WEST_LECTURE",
      powerLinkEnabled: false,
      floors: 11,
      mapX: -36.0,
      mapZ: 8.0,
      footprintW: 16.0,
      footprintD: 9.0,
      height: 11.0,
      silhouetteType: "MODERN_HIGHRISE",
      architecturalCues: "11-story modern high-rise on west axis",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 0,
    },
    {
      id: 14,
      code: "B1",
      nameVi: "Tòa nhà B1",
      nameEn: "Building B1",
      nameJa: "B1号館",
      zone: "SOUTH_WEST",
      powerLinkEnabled: false,
      floors: 10,
      mapX: -34.0,
      mapZ: 34.0,
      footprintW: 16.0,
      footprintD: 12.0,
      height: 10.0,
      silhouetteType: "PODIUM_TOWER",
      architecturalCues: "10-story southwest academic tower",
      totalDesks: 0,
      availablePortsCount: 0,
      nearbyCountersCount: 0,
    },
  ];

  return base.map((item) => ({
    ...item,
    architecturalCueKeys: [...(CUE_KEYS_BY_CODE[item.code] ?? [])],
  }));
}

function makeDesksForRoom(
  startDeskId: number,
  startPortId: number,
  prefix: string,
  options: {
    wallFreePorts: number;
    windowFreePorts: number;
    includeMaintenance?: boolean;
    groupHubPorts?: number;
  },
): { desks: DeskNode[]; nextDeskId: number; nextPortId: number } {
  let deskId = startDeskId;
  let portId = startPortId;
  const desks: DeskNode[] = [];

  const createPorts = (count: number, free: number, types: OutletType[]): OutletPort[] => {
    const ports: OutletPort[] = [];
    for (let i = 0; i < count; i += 1) {
      ports.push({
        id: portId++,
        portIndex: i + 1,
        outletType: types[i % types.length] ?? "TWO_PIN",
        status: i < free ? "AVAILABLE" : "IN_USE",
      });
    }
    return ports;
  };

  const wallTypes: OutletType[] =
    options.groupHubPorts !== undefined ? ["THREE_PIN", "USB_C", "TWO_PIN"] : ["TWO_PIN", "THREE_PIN"];
  const wallTotal = options.groupHubPorts ?? 2;
  const wallFree = Math.min(wallTotal, options.wallFreePorts);
  desks.push({
    id: deskId++,
    deskCode: `${prefix}-W1`,
    gridX: 0,
    gridY: 0,
    elevationLevel: 0,
    zone: "WALL_OUTLET",
    hasOutlet: true,
    status: wallFree > 0 ? "AVAILABLE" : "IN_USE",
    totalPorts: wallTotal,
    freePorts: wallFree,
    outletTypes: Array.from(new Set(wallTypes)),
    extensionCordRecommended: false,
    activeHolderMasked: wallFree === 0 ? "2022****" : null,
    lastVerifiedAt: "2026-12-01T08:00:00Z",
    ports: createPorts(wallTotal, wallFree, wallTypes),
  });

  const windowTotal = options.groupHubPorts ?? 2;
  const windowFree = Math.min(windowTotal, options.windowFreePorts);
  desks.push({
    id: deskId++,
    deskCode: `${prefix}-WIN1`,
    gridX: 3,
    gridY: 1,
    elevationLevel: 1,
    zone: "WINDOW_OUTLET",
    hasOutlet: true,
    status: windowFree > 0 ? "AVAILABLE" : "IN_USE",
    totalPorts: windowTotal,
    freePorts: windowFree,
    outletTypes: ["TWO_PIN", "USB_C"],
    extensionCordRecommended: true,
    activeHolderMasked: windowFree === 0 ? "2023****" : null,
    lastVerifiedAt: "2026-12-01T08:00:00Z",
    ports: createPorts(windowTotal, windowFree, ["TWO_PIN", "USB_C"]),
  });

  desks.push({
    id: deskId++,
    deskCode: `${prefix}-C1`,
    gridX: 1,
    gridY: 2,
    elevationLevel: 2,
    zone: "CENTER_NO_OUTLET",
    hasOutlet: false,
    status: "NO_OUTLET",
    totalPorts: 0,
    freePorts: 0,
    outletTypes: [],
    extensionCordRecommended: true,
    activeHolderMasked: null,
    lastVerifiedAt: "2026-12-01T08:00:00Z",
    ports: [],
  });

  if (options.includeMaintenance) {
    desks.push({
      id: deskId++,
      deskCode: `${prefix}-M1`,
      gridX: 0,
      gridY: 3,
      elevationLevel: 2,
      zone: "WALL_OUTLET",
      hasOutlet: true,
      status: "MAINTENANCE",
      totalPorts: 2,
      freePorts: 0,
      outletTypes: ["TWO_PIN"],
      extensionCordRecommended: true,
      activeHolderMasked: null,
      lastVerifiedAt: "2026-12-01T07:30:00Z",
      ports: [
        { id: portId++, portIndex: 1, outletType: "TWO_PIN", status: "MAINTENANCE" },
        { id: portId++, portIndex: 2, outletType: "TWO_PIN", status: "MAINTENANCE" },
      ],
    });
  }

  return { desks, nextDeskId: deskId, nextPortId: portId };
}

const FLOOR_UNVERIFIED_NOTE_VI = "Chưa có dữ liệu phòng đã xác minh tại tầng này.";
const FLOOR_UNVERIFIED_NOTE_EN = "No verified room data yet for this floor.";
const FLOOR_UNVERIFIED_NOTE_JA = "この階の検証済み部屋データはまだありません。";

function makeFloorMeta(
  floorNumber: number,
  functionCode: string,
  labelVi: string,
  labelEn: string,
  labelJa: string,
  hasVerifiedRooms: boolean,
): BuildingFloorSummaryDto {
  return {
    floorNumber,
    functionCode,
    labelVi,
    labelEn,
    labelJa,
    hasVerifiedRooms,
    verificationNoteVi: hasVerifiedRooms ? null : FLOOR_UNVERIFIED_NOTE_VI,
    verificationNoteEn: hasVerifiedRooms ? null : FLOOR_UNVERIFIED_NOTE_EN,
    verificationNoteJa: hasVerifiedRooms ? null : FLOOR_UNVERIFIED_NOTE_JA,
  };
}

const BUILDING_FLOORS_BY_CODE: Record<string, readonly BuildingFloorSummaryDto[]> = {
  D9: [
    makeFloorMeta(1, "LENDING_COUNTER", "Quầy D9-T1 & Giảng đường tầng 1", "D9-T1 Counter & Floor 1 Lecture Halls", "D9-T1貸出カウンター・1階講義室", true),
    makeFloorMeta(2, "LECTURE", "Phòng học & Giảng đường tầng 2", "Floor 2 Classrooms & Lecture Halls", "2階講義室・教室", true),
    makeFloorMeta(3, "LECTURE", "Giảng đường & Phòng học tầng 3", "Floor 3 Lecture Halls & Classrooms", "3階講義室・教室", true),
    makeFloorMeta(4, "LECTURE", "Giảng đường bậc & Phòng học tầng 4", "Floor 4 Tiered Halls & Classrooms", "4階階段講義室・教室", true),
    makeFloorMeta(5, "LECTURE", "Giảng đường bậc & Phòng học tầng 5", "Floor 5 Tiered Halls & Classrooms", "5階階段講義室・教室", true),
  ],
  D4: [
    makeFloorMeta(1, "LENDING_COUNTER", "Quầy D4-T1 & Phòng học tầng 1", "D4-T1 Counter & Floor 1 Classrooms", "D4-T1貸出カウンター・1階教室", true),
    makeFloorMeta(2, "MIXED_ACADEMIC", "Văn phòng Khoa & Phòng học tầng 2", "Faculty Offices & Floor 2 Classrooms", "学部事務室・2階教室", true),
    makeFloorMeta(3, "LECTURE", "Phòng học tầng 3", "Floor 3 Classrooms", "3階教室", true),
    makeFloorMeta(4, "LECTURE", "Phòng học tầng 4", "Floor 4 Classrooms", "4階教室", true),
    makeFloorMeta(5, "LECTURE", "Phòng học tầng 5", "Floor 5 Classrooms", "5階教室", true),
  ],
  TC: [
    makeFloorMeta(1, "LENDING_COUNTER", "Quầy TC-T1, Trung tâm ĐTLT & Lab", "TC-T1 Counter, Continuing Ed & Labs", "TC-T1カウンター・生涯教育事務・研究室", false),
    makeFloorMeta(2, "LECTURE", "Giảng đường & Phòng học tầng 2", "Floor 2 Lecture Halls & Classrooms", "2階講義室・教室", true),
    makeFloorMeta(3, "LECTURE", "Giảng đường & Phòng học tầng 3", "Floor 3 Lecture Halls & Classrooms", "3階講義室・教室", true),
    makeFloorMeta(4, "LECTURE", "Giảng đường & Phòng học tầng 4", "Floor 4 Lecture Halls & Classrooms", "4階講義室・教室", true),
    makeFloorMeta(5, "LECTURE", "Giảng đường & Phòng học tầng 5", "Floor 5 Lecture Halls & Classrooms", "5階講義室・教室", true),
  ],
  TQB: [
    makeFloorMeta(1, "ADMIN_OFFICE", "Sảnh, Mượn/Trả giáo trình & Kho mở", "Lobby, Book Circulation & Open Stacks", "ロビー・図書貸出返却・開架書庫", false),
    makeFloorMeta(2, "LIBRARY_STUDY", "Kho mở, Lưu trữ & Nghiệp vụ thư viện", "Open Stacks, Archives & Library Operations", "開架書庫・資料室・図書館業務", false),
    makeFloorMeta(3, "LENDING_COUNTER", "Quầy TQB-T3, Tự học ngoài giờ & Đọc luận văn", "TQB-T3 Counter, Self-Study & Thesis Reading", "TQB-T3カウンター・自習室・論文閲覧室", true),
    makeFloorMeta(4, "LENDING_COUNTER", "Quầy TQB-T4, Tự học & Phòng đọc mở", "TQB-T4 Counter, Self-Study & Open Reading", "TQB-T4カウンター・自習室・閲覧室", true),
    makeFloorMeta(5, "LIBRARY_STUDY", "Phòng học nhóm P.501–P.508 & Phòng đọc", "Group Study P.501–P.508 & Reading Rooms", "グループ学習室P.501〜P.508・閲覧室", true),
    makeFloorMeta(6, "LAB_RESEARCH", "Không gian Sáng tạo Design Factory", "Design Factory & Research Institutes", "デザインファクトリー・研究部門", false),
    makeFloorMeta(7, "LAB_RESEARCH", "Không gian Sáng tạo Design Factory", "Design Factory Collaborative Zone", "デザインファクトリー協働エリア", false),
    makeFloorMeta(8, "LAB_RESEARCH", "Design Factory & Viện nghiên cứu", "Design Factory & Interdisciplinary Institutes", "デザインファクトリー・学際研究機関", false),
    makeFloorMeta(9, "ADMIN_OFFICE", "Văn phòng nghiên cứu & Lưu trữ", "Research Offices & Archives", "研究室事務・書庫", false),
    makeFloorMeta(10, "UNVERIFIED", "Khu kỹ thuật & Văn phòng tầng mái", "Technical & Upper Utility Floor", "設備・管理階", false),
  ],
  C1: [
    makeFloorMeta(1, "ADMIN_OFFICE", "Tiếp nhận sinh viên & Ban chức năng", "Student Services & Functional Offices", "学生支援・本部機能事務室", true),
    makeFloorMeta(2, "ADMIN_OFFICE", "Ban Giám đốc & Văn phòng Đảng ủy", "Presidency Board & University Offices", "学長室・総務人事事務室", true),
    makeFloorMeta(3, "MIXED_ACADEMIC", "Hội thảo C1-302, Tài chính & ĐBCL", "Hall C1-302, Finance, QA & Graduate Offices", "C1-302講義室・財務・品質保証事務室", true),
    makeFloorMeta(4, "UNVERIFIED", "Khối làm việc & Kỹ thuật tầng 4", "Floor 4 Offices, Archives & Utility", "4階事務・資料・設備エリア", false),
  ],
  C2: [
    makeFloorMeta(1, "UNVERIFIED", "Sảnh đón tiếp & Hạ tầng phụ trợ", "Main Lobby & Auxiliary Infrastructure", "ロビー・付属設備エリア", false),
    makeFloorMeta(2, "AUDITORIUM", "Hội trường C2 & Văn phòng đoàn thể", "C2 Auditorium & Student Union Offices", "C2講堂・学生団体事務室", true),
    makeFloorMeta(3, "UNVERIFIED", "Ban công khán đài & Kỹ thuật AV", "Balcony Seating & AV Control Level", "バルコニー客席・音響照明制御階", false),
  ],
  C7: [
    makeFloorMeta(1, "LAB_RESEARCH", "Sảnh chính & Khu thực hành Điện - Cơ khí", "Main Lobby & Electrical/Mechanical Labs", "メインロビー・電気機械実験エリア", false),
    makeFloorMeta(2, "LECTURE", "Giảng đường & Seminar liên ngành", "Lecture & Interdisciplinary Seminar Floor", "講義・学際セミナー階", true),
    makeFloorMeta(3, "ADMIN_OFFICE", "Văn phòng Khoa Ngoại ngữ (SOFL)", "SOFL Offices & Academic Units", "外国語学部(SOFL)事務室・研究室", true),
    makeFloorMeta(4, "LAB_RESEARCH", "Phòng thí nghiệm chuyên sâu SAHEP", "SAHEP Specialized Labs (SEEE/SME)", "SAHEP専門実験室 (SEEE/SME)", false),
    makeFloorMeta(5, "LAB_RESEARCH", "Phòng thí nghiệm chuyên sâu SAHEP", "SAHEP Specialized Labs (SEEE/SME)", "SAHEP専門実験室 (SEEE/SME)", false),
    makeFloorMeta(6, "ADMIN_OFFICE", "Văn phòng Trường SEEE & SME", "SEEE & SME School Offices", "電気電子(SEEE)・機械(SME)学部事務室", true),
    makeFloorMeta(7, "LAB_RESEARCH", "Phòng thí nghiệm & Bộ môn nghiên cứu", "Research Labs & Academic Departments", "研究実験室・学科エリア", false),
    makeFloorMeta(8, "LAB_RESEARCH", "Phòng thí nghiệm & Phòng họp nghiên cứu", "Research Labs & Seminar Rooms", "研究実験室・会議エリア", false),
    makeFloorMeta(9, "UNVERIFIED", "Tầng kỹ thuật cơ điện đỉnh tháp", "Top Mechanical & Electrical Utility Level", "最上階設備階", false),
  ],
  D3: [
    makeFloorMeta(1, "MIXED_ACADEMIC", "Giảng đường D3-101 & Văn phòng", "Hall D3-101 & Academic Unit Office", "D3-101講義室・事務室", true),
    makeFloorMeta(2, "LECTURE", "Giảng đường D3-201", "Lecture Hall D3-201", "D3-201講義室", true),
    makeFloorMeta(3, "MIXED_ACADEMIC", "Giảng đường D3-301 & Văn phòng", "Hall D3-301 & Academic Unit Office", "D3-301講義室・事務室", true),
    makeFloorMeta(4, "LECTURE", "Giảng đường & Phòng học tầng 4", "Floor 4 Lecture Halls & Classrooms", "4階講義室・教室", true),
    makeFloorMeta(5, "LECTURE", "Giảng đường & Phòng học tầng 5", "Floor 5 Lecture Halls & Classrooms", "5階講義室・教室", true),
  ],
  "D3-5": [
    makeFloorMeta(1, "LECTURE", "Phòng học tầng 1", "Floor 1 Classrooms", "1階教室", true),
    makeFloorMeta(2, "LECTURE", "Giảng đường D3,5-201 & Phòng học tầng 2", "Hall D3,5-201 & Floor 2 Classrooms", "D3,5-201講義室・2階教室", true),
    makeFloorMeta(3, "LECTURE", "Giảng đường tầng 3", "Floor 3 Lecture Hall", "3階講義室", true),
    makeFloorMeta(4, "LECTURE", "Giảng đường tầng 4", "Floor 4 Lecture Hall", "4階講義室", true),
    makeFloorMeta(5, "LECTURE", "Giảng đường & Phòng học tầng 5", "Floor 5 Lecture Hall & Classrooms", "5階講義室・教室", true),
  ],
  D5: [
    makeFloorMeta(1, "LECTURE", "Giảng đường & Phòng học tầng 1", "Floor 1 Lecture Halls & Classrooms", "1階講義室・教室", true),
    makeFloorMeta(2, "LECTURE", "Giảng đường & Phòng học tầng 2", "Floor 2 Lecture Halls & Classrooms", "2階講義室・教室", true),
    makeFloorMeta(3, "ADMIN_OFFICE", "Khu văn phòng & Bộ môn chuyên môn", "Faculty Offices & Department Units", "事務室・学科研究室エリア", false),
    makeFloorMeta(4, "LECTURE", "Giảng đường & Phòng học tầng 4", "Floor 4 Lecture Halls & Classrooms", "4階講義室・教室", true),
    makeFloorMeta(5, "LECTURE", "Giảng đường & Phòng học tầng 5", "Floor 5 Lecture Halls & Classrooms", "5階講義室・教室", true),
  ],
  D6: [
    makeFloorMeta(1, "LECTURE", "Phòng học & Giảng đường tầng 1", "Floor 1 Classrooms & Lecture Hall", "1階教室・講義室", true),
    makeFloorMeta(2, "LECTURE", "Phòng học & Giảng đường tầng 2", "Floor 2 Classrooms & Lecture Hall", "2階教室・講義室", true),
    makeFloorMeta(3, "LECTURE", "Phòng học, Giảng đường & Phòng thi tầng 3", "Floor 3 Classrooms, Lecture Hall & Exam Room", "3階教室・講義室", true),
    makeFloorMeta(4, "LECTURE", "Phòng học tầng 4", "Floor 4 Classrooms", "4階教室", true),
  ],
  D7: [
    makeFloorMeta(1, "LECTURE", "Giảng đường & Phòng học tầng 1", "Floor 1 Lecture Hall & Classrooms", "1階講義室・教室", true),
    makeFloorMeta(2, "MIXED_ACADEMIC", "Phòng hội thảo & Phòng học tầng 2", "Seminar & Floor 2 Classrooms", "2階セミナー・教室", true),
    makeFloorMeta(3, "LECTURE", "Phòng học tầng 3", "Floor 3 Classrooms", "3階教室", true),
    makeFloorMeta(4, "LECTURE", "Phòng học tầng 4", "Floor 4 Classrooms", "4階教室", true),
    makeFloorMeta(5, "LECTURE", "Phòng học tầng 5", "Floor 5 Classrooms", "5階教室", true),
  ],
  D8: [
    makeFloorMeta(1, "UNVERIFIED", "Sảnh chính & Khu thực hành tầng 1", "Floor 1 Lobby & Practical Zone", "1階ロビー・実習エリア", false),
    makeFloorMeta(2, "LECTURE", "Phòng vẽ kỹ thuật & Phòng học tầng 2", "Drafting & Classrooms Floor 2", "2階製図室・教室", true),
    makeFloorMeta(3, "LECTURE", "Phòng học tầng 3", "Floor 3 Classrooms", "3階教室", true),
    makeFloorMeta(4, "MIXED_ACADEMIC", "Phòng học & Phòng nghỉ giảng viên tầng 4", "Floor 4 Classrooms & Faculty Lounge", "4階教室・教員休憩室", true),
    makeFloorMeta(5, "LECTURE", "Phòng học tầng 5", "Floor 5 Classrooms", "5階教室", true),
    makeFloorMeta(6, "LAB_RESEARCH", "Phòng thí nghiệm & Bộ môn chuyên sâu", "Specialized Labs & Departments", "専門実験室・学科エリア", false),
    makeFloorMeta(7, "ADMIN_OFFICE", "Văn phòng Trường Vật liệu (SMSE)", "School of Materials Science & Engineering Office", "材料科学技術学部(SMSE)事務室", true),
    makeFloorMeta(8, "LAB_RESEARCH", "Phòng thí nghiệm & Nghiên cứu tầng 8", "Floor 8 Labs & Research", "8階研究実験室", false),
    makeFloorMeta(9, "LAB_RESEARCH", "Phòng thí nghiệm & Nghiên cứu tầng 9", "Floor 9 Labs & Research", "9階研究実験室", false),
    makeFloorMeta(10, "LAB_RESEARCH", "Phòng thí nghiệm & Nghiên cứu tầng 10", "Floor 10 Labs & Research", "10階研究実験室", false),
    makeFloorMeta(11, "UNVERIFIED", "Khu nghiên cứu & Kỹ thuật tầng 11", "Floor 11 Research & Utility", "11階研究・設備エリア", false),
  ],
  B1: [
    makeFloorMeta(1, "UNVERIFIED", "Sảnh đón tiếp & Khu thực hành tầng 1", "Floor 1 Lobby & Practical Labs", "1階ロビー・実習室", false),
    makeFloorMeta(2, "LECTURE", "Phòng học & Giảng đường tầng 2", "Floor 2 Classrooms & Lecture Hall", "2階教室・講義室", true),
    makeFloorMeta(3, "MIXED_ACADEMIC", "Phòng học tầng 3 & Hội trường B1", "Floor 3 Classrooms & B1 Auditorium", "3階教室・B1講堂", true),
    makeFloorMeta(4, "ADMIN_OFFICE", "Trung tâm ĐMST & Trực Cố vấn học tập", "Innovation Center & Academic Advising", "イノベーションセンター・学習相談室", true),
    makeFloorMeta(5, "MIXED_ACADEMIC", "HUST-NAVER AI Space & Văn phòng SoICT", "HUST-NAVER AI Space & SoICT Office", "HUST-NAVER AI Space・SoICT事務室", true),
    makeFloorMeta(6, "LAB_RESEARCH", "Phòng bộ môn & Thí nghiệm tầng 6", "Floor 6 Department & Lab Rooms", "6階学科・実験室", true),
    makeFloorMeta(7, "LAB_RESEARCH", "Phòng bộ môn & Thí nghiệm tầng 7", "Floor 7 Department & Lab Rooms", "7階学科・実験室", true),
    makeFloorMeta(8, "LAB_RESEARCH", "Phòng bộ môn & Nghiên cứu tầng 8", "Floor 8 Department & Research Rooms", "8階学科・研究室", true),
    makeFloorMeta(9, "LAB_RESEARCH", "Phòng bộ môn & Nghiên cứu tầng 9", "Floor 9 Department & Research Rooms", "9階学科・研究室", true),
    makeFloorMeta(10, "LAB_RESEARCH", "Trung tâm Nghiên cứu Quốc tế BK.AI", "BK.AI International Research Center", "BK.AI国際研究センター", false),
  ],
};

function createSeedRooms(): InternalRoomRecord[] {
  const roomConfigs: Array<{
    info: RoomDetailInfo;
    wallFreePorts: number;
    windowFreePorts: number;
    includeMaintenance?: boolean;
    groupHubPorts?: number;
  }> = [
    {
      info: {
        code: "D9-302",
        nameVi: "Phòng D9-302",
        nameEn: "Room D9-302",
        nameJa: "D9-302講義室",
        buildingCode: "D9",
        floorNumber: 3,
        roomProfile: "LECTURE_TIERED",
        capacitySeats: 84,
        layoutWidth: 8,
        layoutHeight: 6,
        noiseLevel: "MODERATE",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 1,
    },
    {
      info: {
        code: "D9-306",
        nameVi: "Phòng D9-306",
        nameEn: "Room D9-306",
        nameJa: "D9-306講義室",
        buildingCode: "D9",
        floorNumber: 3,
        roomProfile: "LECTURE_TIERED",
        capacitySeats: 144,
        layoutWidth: 10,
        layoutHeight: 8,
        noiseLevel: "MODERATE",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 2,
    },
    {
      info: {
        code: "D9-401",
        nameVi: "Giảng đường D9-401",
        nameEn: "Hall D9-401",
        nameJa: "D9-401大講義室",
        buildingCode: "D9",
        floorNumber: 4,
        roomProfile: "LECTURE_TIERED",
        capacitySeats: 224,
        layoutWidth: 14,
        layoutHeight: 10,
        noiseLevel: "QUIET",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 1,
    },
    {
      info: {
        code: "D9-501",
        nameVi: "Giảng đường D9-501",
        nameEn: "Hall D9-501",
        nameJa: "D9-501大講義室",
        buildingCode: "D9",
        floorNumber: 5,
        roomProfile: "LECTURE_TIERED",
        capacitySeats: 224,
        layoutWidth: 14,
        layoutHeight: 10,
        noiseLevel: "QUIET",
        hasNearWindow: true,
      },
      wallFreePorts: 1,
      windowFreePorts: 1,
      includeMaintenance: true,
    },
    {
      info: {
        code: "D4-302",
        nameVi: "Phòng D4-302",
        nameEn: "Room D4-302",
        nameJa: "D4-302教室",
        buildingCode: "D4",
        floorNumber: 3,
        roomProfile: "CLASSROOM_COMPACT",
        capacitySeats: 40,
        layoutWidth: 6,
        layoutHeight: 5,
        noiseLevel: "QUIET",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 2,
    },
    {
      info: {
        code: "TC-204",
        nameVi: "Phòng TC-204",
        nameEn: "Room TC-204",
        nameJa: "TC-204講義室",
        buildingCode: "TC",
        floorNumber: 2,
        roomProfile: "LECTURE_TIERED",
        capacitySeats: 156,
        layoutWidth: 12,
        layoutHeight: 8,
        noiseLevel: "MODERATE",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 1,
    },
    {
      info: {
        code: "TQB-301",
        nameVi: "Phòng đọc TQB-301",
        nameEn: "Library Reading TQB-301",
        nameJa: "TQB-301閲覧室",
        buildingCode: "TQB",
        floorNumber: 3,
        roomProfile: "LIBRARY_STUDY",
        capacitySeats: 96,
        layoutWidth: 10,
        layoutHeight: 8,
        noiseLevel: "SILENT",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 2,
    },
    {
      info: {
        code: "TQB-303",
        nameVi: "Phòng đọc TQB-303",
        nameEn: "Library Reading TQB-303",
        nameJa: "TQB-303閲覧室",
        buildingCode: "TQB",
        floorNumber: 3,
        roomProfile: "LIBRARY_STUDY",
        capacitySeats: 80,
        layoutWidth: 10,
        layoutHeight: 7,
        noiseLevel: "SILENT",
        hasNearWindow: false,
      },
      wallFreePorts: 1,
      windowFreePorts: 1,
    },
    {
      info: {
        code: "TQB-401",
        nameVi: "Phòng tự học TQB-401",
        nameEn: "Study Hall TQB-401",
        nameJa: "TQB-401自習室",
        buildingCode: "TQB",
        floorNumber: 4,
        roomProfile: "LIBRARY_STUDY",
        capacitySeats: 110,
        layoutWidth: 12,
        layoutHeight: 8,
        noiseLevel: "SILENT",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 2,
    },
    {
      info: {
        code: "TQB-402",
        nameVi: "Phòng tự học TQB-402",
        nameEn: "Study Hall TQB-402",
        nameJa: "TQB-402自習室",
        buildingCode: "TQB",
        floorNumber: 4,
        roomProfile: "LIBRARY_STUDY",
        capacitySeats: 100,
        layoutWidth: 12,
        layoutHeight: 8,
        noiseLevel: "QUIET",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 0,
    },
    {
      info: {
        code: "TQB-501",
        nameVi: "Khu học nhóm TQB-501",
        nameEn: "Group Study Hub TQB-501",
        nameJa: "TQB-501グループ学習室",
        buildingCode: "TQB",
        floorNumber: 5,
        roomProfile: "LIBRARY_GROUP",
        capacitySeats: 72,
        layoutWidth: 10,
        layoutHeight: 8,
        noiseLevel: "GROUP",
        hasNearWindow: true,
      },
      wallFreePorts: 4,
      windowFreePorts: 3,
      groupHubPorts: 4,
    },
    {
      info: {
        code: "D9-201",
        nameVi: "Phòng D9-201",
        nameEn: "Room D9-201",
        nameJa: "D9-201講義室",
        buildingCode: "D9",
        floorNumber: 2,
        roomProfile: "CLASSROOM_COMPACT",
        capacitySeats: 60,
        layoutWidth: 3,
        layoutHeight: 5,
        noiseLevel: "MODERATE",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 2,
    },
    {
      info: {
        code: "D4-201",
        nameVi: "Phòng D4-201",
        nameEn: "Room D4-201",
        nameJa: "D4-201教室",
        buildingCode: "D4",
        floorNumber: 2,
        roomProfile: "CLASSROOM_COMPACT",
        capacitySeats: 40,
        layoutWidth: 2,
        layoutHeight: 5,
        noiseLevel: "QUIET",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 1,
    },
    {
      info: {
        code: "D4-402",
        nameVi: "Phòng D4-402",
        nameEn: "Room D4-402",
        nameJa: "D4-402教室",
        buildingCode: "D4",
        floorNumber: 4,
        roomProfile: "CLASSROOM_COMPACT",
        capacitySeats: 48,
        layoutWidth: 3,
        layoutHeight: 4,
        noiseLevel: "QUIET",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 1,
    },
    {
      info: {
        code: "TC-301",
        nameVi: "Giảng đường TC-301",
        nameEn: "Hall TC-301",
        nameJa: "TC-301講義室",
        buildingCode: "TC",
        floorNumber: 3,
        roomProfile: "LECTURE_TIERED",
        capacitySeats: 120,
        layoutWidth: 4,
        layoutHeight: 5,
        noiseLevel: "MODERATE",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 2,
    },
    {
      info: {
        code: "TC-402",
        nameVi: "Phòng TC-402",
        nameEn: "Room TC-402",
        nameJa: "TC-402教室",
        buildingCode: "TC",
        floorNumber: 4,
        roomProfile: "CLASSROOM_COMPACT",
        capacitySeats: 64,
        layoutWidth: 3,
        layoutHeight: 5,
        noiseLevel: "MODERATE",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 1,
    },
    {
      info: {
        code: "TQB-302",
        nameVi: "Phòng tự học TQB P.302",
        nameEn: "TQB Self-Study P.302",
        nameJa: "TQB自習室 P.302",
        buildingCode: "TQB",
        floorNumber: 3,
        roomProfile: "LIBRARY_STUDY",
        capacitySeats: 48,
        layoutWidth: 4,
        layoutHeight: 4,
        noiseLevel: "QUIET",
        hasNearWindow: true,
      },
      wallFreePorts: 2,
      windowFreePorts: 2,
    },
  ];

  let deskId = 1;
  let portId = 1;
  const activeRooms: InternalRoomRecord[] = roomConfigs.map((cfg) => {
    const result = makeDesksForRoom(deskId, portId, cfg.info.code, {
      wallFreePorts: cfg.wallFreePorts,
      windowFreePorts: cfg.windowFreePorts,
      includeMaintenance: cfg.includeMaintenance,
      groupHubPorts: cfg.groupHubPorts,
    });
    deskId = result.nextDeskId;
    portId = result.nextPortId;
    return {
      info: {
        ...cfg.info,
        isEstimated: false,
        viewOnly: false,
        sourceRef: null,
      },
      desks: result.desks,
    };
  });

  const makeViewOnlyRoom = (
    buildingCode: string,
    code: string,
    nameVi: string,
    nameEn: string,
    nameJa: string,
    floorNumber: number,
    roomProfile: RoomDetailInfo["roomProfile"],
    capacitySeats: number | null,
    sourceRef: string,
  ): InternalRoomRecord => ({
    info: {
      code,
      nameVi,
      nameEn,
      nameJa,
      buildingCode,
      floorNumber,
      roomProfile,
      capacitySeats,
      layoutWidth: roomProfile === "AUDITORIUM" ? 6 : roomProfile === "LECTURE_TIERED" ? 4 : 3,
      layoutHeight: roomProfile === "AUDITORIUM" ? 8 : roomProfile === "LECTURE_TIERED" ? 6 : 4,
      noiseLevel: roomProfile === "OFFICE_LAB" ? "QUIET" : "MODERATE",
      hasNearWindow: roomProfile !== "AUDITORIUM",
      isEstimated: true,
      viewOnly: true,
      sourceRef,
    },
    desks: [],
  });

  const contextualRooms: InternalRoomRecord[] = [
    // C1
    makeViewOnlyRoom("C1", "C1-101", "Phòng C1-101 (Ban CTSV)", "Room C1-101 (Student Affairs)", "C1-101室（学生部）", 1, "OFFICE_LAB", null, "S3,S4"),
    makeViewOnlyRoom("C1", "C1-218", "Phòng C1-218 (Văn phòng Ban Giám đốc)", "Room C1-218 (Presidency Office)", "C1-218室（学長事務局）", 2, "OFFICE_LAB", null, "S3,S4"),
    makeViewOnlyRoom("C1", "C1-302", "Giảng đường C1-302", "Hall C1-302", "C1-302講義室", 3, "LECTURE_TIERED", 225, "S1"),
    // C2
    makeViewOnlyRoom("C2", "C2-207", "Phòng C2-207 (Đoàn thể)", "Room C2-207 (Union Office)", "C2-207室（学生団体）", 2, "OFFICE_LAB", null, "S5"),
    makeViewOnlyRoom("C2", "C2-208", "Phòng C2-208 (Đoàn thể)", "Room C2-208 (Union Office)", "C2-208室（学生団体）", 2, "OFFICE_LAB", null, "S5"),
    // C7 (exact 6 verified rooms; C7-E301 intentionally omitted)
    makeViewOnlyRoom("C7", "C7-223", "Phòng C7-223 (Hội thảo & Đào tạo)", "Room C7-223 (Seminar & Training)", "C7-223講義・セミナー室", 2, "CLASSROOM_COMPACT", null, "S8"),
    makeViewOnlyRoom("C7", "C7-M310", "Phòng C7-M310 (Văn phòng Khoa)", "Room C7-M310 (Faculty Office)", "C7-M310事務室", 3, "OFFICE_LAB", null, "S6"),
    makeViewOnlyRoom("C7", "C7-M312", "Phòng C7-M312 (Khoa Ngoại ngữ SOFL)", "Room C7-M312 (SOFL Office)", "C7-M312外国語学部(SOFL)事務室", 3, "OFFICE_LAB", null, "S9"),
    makeViewOnlyRoom("C7", "C7-M321", "Phòng C7-M321 (Văn phòng đơn vị)", "Room C7-M321 (Unit Office)", "C7-M321事務室", 3, "OFFICE_LAB", null, "S6"),
    makeViewOnlyRoom("C7", "C7-E605", "Phòng C7-E605 (Văn phòng Trường SEEE)", "Room C7-E605 (SEEE School Office)", "C7-E605電気電子学部(SEEE)事務室", 6, "OFFICE_LAB", null, "S6,S9"),
    makeViewOnlyRoom("C7", "C7-614M", "Phòng C7-614M (Văn phòng Trường Cơ khí SME)", "Room C7-614M (SME School Office)", "C7-614M機械学部(SME)事務室", 6, "OFFICE_LAB", null, "S6,S9"),
    // D3
    makeViewOnlyRoom("D3", "D3-101", "Giảng đường D3-101", "Hall D3-101", "D3-101講義室", 1, "LECTURE_TIERED", 234, "S1"),
    makeViewOnlyRoom("D3", "D3-106", "Phòng D3-106 (Văn phòng đơn vị đào tạo)", "Room D3-106 (Academic Office)", "D3-106事務室", 1, "OFFICE_LAB", null, "S6"),
    makeViewOnlyRoom("D3", "D3-201", "Giảng đường D3-201", "Hall D3-201", "D3-201講義室", 2, "LECTURE_TIERED", 234, "S1"),
    makeViewOnlyRoom("D3", "D3-301", "Giảng đường D3-301", "Hall D3-301", "D3-301講義室", 3, "LECTURE_TIERED", 234, "S1"),
    makeViewOnlyRoom("D3", "D3-401", "Giảng đường D3-401", "Hall D3-401", "D3-401講義室", 4, "LECTURE_TIERED", 234, "S1"),
    makeViewOnlyRoom("D3", "D3-501", "Giảng đường D3-501", "Hall D3-501", "D3-501講義室", 5, "LECTURE_TIERED", 234, "S1"),
    // D3-5 (exact 8 verified rooms)
    makeViewOnlyRoom("D3-5", "D3-5-101", "Phòng D3,5-101", "Room D3-5-101 (D3,5-101)", "D3,5-101教室", 1, "CLASSROOM_COMPACT", 40, "S1"),
    makeViewOnlyRoom("D3-5", "D3-5-201", "Giảng đường D3,5-201", "Hall D3-5-201 (D3,5-201)", "D3,5-201講義室", 2, "LECTURE_TIERED", 192, "S1,S2"),
    makeViewOnlyRoom("D3-5", "D3-5-203", "Phòng D3,5-203", "Room D3-5-203 (D3,5-203)", "D3,5-203教室", 2, "CLASSROOM_COMPACT", 40, "S1"),
    makeViewOnlyRoom("D3-5", "D3-5-301", "Giảng đường D3,5-301", "Hall D3-5-301 (D3,5-301)", "D3,5-301講義室", 3, "LECTURE_TIERED", 192, "S1"),
    makeViewOnlyRoom("D3-5", "D3-5-401", "Giảng đường D3,5-401", "Hall D3-5-401 (D3,5-401)", "D3,5-401講義室", 4, "LECTURE_TIERED", 192, "S1"),
    makeViewOnlyRoom("D3-5", "D3-5-501", "Giảng đường D3,5-501", "Hall D3-5-501 (D3,5-501)", "D3,5-501講義室", 5, "LECTURE_TIERED", 192, "S1"),
    makeViewOnlyRoom("D3-5", "D3-5-502a", "Phòng D3,5-502a", "Room D3-5-502a (D3,5-502a)", "D3,5-502a教室", 5, "CLASSROOM_COMPACT", 54, "S1"),
    makeViewOnlyRoom("D3-5", "D3-5-503", "Phòng D3,5-503", "Room D3-5-503 (D3,5-503)", "D3,5-503教室", 5, "CLASSROOM_COMPACT", 60, "S1"),
    // D5
    makeViewOnlyRoom("D5", "D5-101", "Phòng D5-101", "Room D5-101", "D5-101教室", 1, "CLASSROOM_COMPACT", 84, "S1"),
    makeViewOnlyRoom("D5", "D5-203", "Giảng đường D5-203", "Hall D5-203", "D5-203講義室", 2, "LECTURE_TIERED", 144, "S1"),
    makeViewOnlyRoom("D5", "D5-403", "Phòng D5-403", "Room D5-403", "D5-403教室", 4, "CLASSROOM_COMPACT", 84, "S1"),
    makeViewOnlyRoom("D5", "D5-506", "Giảng đường D5-506", "Hall D5-506", "D5-506講義室", 5, "LECTURE_TIERED", 120, "S1"),
    // D6 (4 floors)
    makeViewOnlyRoom("D6", "D6-101", "Phòng D6-101", "Room D6-101", "D6-101教室", 1, "CLASSROOM_COMPACT", 40, "S1"),
    makeViewOnlyRoom("D6", "D6-208", "Giảng đường D6-208", "Hall D6-208", "D6-208講義室", 2, "LECTURE_TIERED", 198, "S1"),
    makeViewOnlyRoom("D6", "D6-306", "Giảng đường D6-306", "Hall D6-306", "D6-306講義室", 3, "LECTURE_TIERED", 198, "S1"),
    makeViewOnlyRoom("D6", "D6-403", "Phòng D6-403", "Room D6-403", "D6-403教室", 4, "CLASSROOM_COMPACT", 40, "S1"),
    makeViewOnlyRoom("D6", "D6-404", "Phòng D6-404", "Room D6-404", "D6-404教室", 4, "CLASSROOM_COMPACT", 40, "S1"),
    makeViewOnlyRoom("D6", "D6-405", "Phòng D6-405", "Room D6-405", "D6-405教室", 4, "CLASSROOM_COMPACT", 40, "S1"),
    // D7
    makeViewOnlyRoom("D7", "D7-102", "Giảng đường D7-102", "Hall D7-102", "D7-102講義室", 1, "LECTURE_TIERED", 172, "S1"),
    makeViewOnlyRoom("D7", "D7-201", "Phòng D7-201 (Hội thảo & Đào tạo)", "Room D7-201 (Seminar & Training)", "D7-201セミナー・研修室", 2, "OFFICE_LAB", null, "S8"),
    makeViewOnlyRoom("D7", "D7-301", "Phòng D7-301", "Room D7-301", "D7-301教室", 3, "CLASSROOM_COMPACT", 72, "S1"),
    makeViewOnlyRoom("D7", "D7-401A", "Phòng D7-401A", "Room D7-401A", "D7-401A教室", 4, "CLASSROOM_COMPACT", 48, "S1"),
    makeViewOnlyRoom("D7", "D7-501A", "Phòng D7-501A", "Room D7-501A", "D7-501A教室", 5, "CLASSROOM_COMPACT", 42, "S1"),
    // D8
    makeViewOnlyRoom("D8", "D8-201", "Phòng vẽ D8-201", "Drafting Room D8-201", "D8-201製図室", 2, "CLASSROOM_COMPACT", 40, "S1"),
    makeViewOnlyRoom("D8", "D8-301", "Phòng D8-301", "Room D8-301", "D8-301教室", 3, "CLASSROOM_COMPACT", 40, "S1"),
    makeViewOnlyRoom("D8", "D8-404", "Phòng D8-404 (Phòng nghỉ)", "Room D8-404 (Faculty Lounge)", "D8-404休憩室", 4, "OFFICE_LAB", null, "S1"),
    makeViewOnlyRoom("D8", "D8-501", "Phòng D8-501", "Room D8-501", "D8-501教室", 5, "CLASSROOM_COMPACT", 40, "S1"),
    makeViewOnlyRoom("D8", "D8-706", "Phòng D8-706 (Văn phòng Trường Vật liệu SMSE)", "Room D8-706 (SMSE School Office)", "D8-706材料科学技術学部(SMSE)事務室", 7, "OFFICE_LAB", null, "S6"),
    // B1
    makeViewOnlyRoom("B1", "B1-201", "Phòng B1-201", "Room B1-201", "B1-201教室", 2, "CLASSROOM_COMPACT", 66, "S1"),
    makeViewOnlyRoom("B1", "B1-205", "Giảng đường B1-205", "Hall B1-205", "B1-205講義室", 2, "LECTURE_TIERED", 144, "S1"),
    makeViewOnlyRoom("B1", "B1-301a", "Phòng B1-301a", "Room B1-301a", "B1-301a教室", 3, "CLASSROOM_COMPACT", 48, "S1"),
    makeViewOnlyRoom("B1", "B1-301b", "Phòng B1-301b", "Room B1-301b", "B1-301b教室", 3, "CLASSROOM_COMPACT", 36, "S1"),
    makeViewOnlyRoom("B1", "B1-HOI-TRUONG", "Hội trường B1", "B1 Auditorium", "B1講堂", 3, "AUDITORIUM", 350, "S1"),
    makeViewOnlyRoom("B1", "B1-407B", "Phòng B1-407B (Trung tâm ĐMST & Thực tập)", "Room B1-407B (Innovation & Internship)", "B1-407Bイノベーション室", 4, "OFFICE_LAB", null, "S8"),
    makeViewOnlyRoom("B1", "B1-505", "Phòng B1-505 (Văn phòng Trường CNTT&TT SoICT)", "Room B1-505 (SoICT School Office)", "B1-505情報通信技術学部(SoICT)事務室", 5, "OFFICE_LAB", null, "S6,S8"),
    makeViewOnlyRoom("B1", "B1-601", "Phòng B1-601 (Bộ môn & PTN)", "Room B1-601 (Department & Lab)", "B1-601研究室・実験室", 6, "OFFICE_LAB", null, "S8"),
    makeViewOnlyRoom("B1", "B1-704", "Phòng B1-704 (Bộ môn & PTN)", "Room B1-704 (Department & Lab)", "B1-704研究室・実験室", 7, "OFFICE_LAB", null, "S8"),
    makeViewOnlyRoom("B1", "B1-801", "Phòng B1-801 (Bộ môn & PTN)", "Room B1-801 (Department & Lab)", "B1-801研究室・実験室", 8, "OFFICE_LAB", null, "S8"),
    makeViewOnlyRoom("B1", "B1-901", "Phòng B1-901 (Bộ môn & PTN)", "Room B1-901 (Department & Lab)", "B1-901研究室・実験室", 9, "OFFICE_LAB", null, "S8"),
  ];

  return [...activeRooms, ...contextualRooms];
}

function createSeedCounters(): CounterSummary[] {
  const sharedSpec = {
    wattage: 100,
    ports: "2x USB-C PD + 1x USB-A",
    cablesIncluded: "Built-in USB-C PD 100W cable",
    roundPinAdapterAvailable: true,
    gaming180wAdvisory:
      "100W USB-C PD slows battery drain on 180W gaming laptops rather than full-load charging.",
  };

  return [
    {
      id: 1,
      code: "D9-T1",
      buildingCode: "D9",
      floorNumber: 1,
      locationNoteVi: "Sảnh tầng 1 tòa D9, gần cầu thang chính",
      locationNoteEn: "D9 Ground Lobby near main staircase",
      locationNoteJa: "D9棟1階ロビー（中央階段横）",
      availableBatteries: 10,
      totalBatteries: 10,
      availableExtensionCords: 6,
      totalExtensionCords: 6,
      spec: { ...sharedSpec },
      nearestAvailableCounter: null,
    },
    {
      id: 2,
      code: "TC-T1",
      buildingCode: "TC",
      floorNumber: 1,
      locationNoteVi: "Quầy hỗ trợ sinh viên tầng 1 tòa TC",
      locationNoteEn: "TC Ground Floor Student Support Counter",
      locationNoteJa: "TC棟1階学生サポートカウンター",
      availableBatteries: 8,
      totalBatteries: 10,
      availableExtensionCords: 5,
      totalExtensionCords: 6,
      spec: { ...sharedSpec },
      nearestAvailableCounter: null,
    },
    {
      id: 3,
      code: "D4-T1",
      buildingCode: "D4",
      floorNumber: 1,
      locationNoteVi: "Quầy trực tầng 1 giảng đường D4",
      locationNoteEn: "D4 Ground Floor Service Desk",
      locationNoteJa: "D4棟1階サービスデスク",
      availableBatteries: 6,
      totalBatteries: 8,
      availableExtensionCords: 4,
      totalExtensionCords: 5,
      spec: { ...sharedSpec },
      nearestAvailableCounter: null,
    },
    {
      id: 4,
      code: "TQB-T3",
      buildingCode: "TQB",
      floorNumber: 3,
      locationNoteVi: "Quầy thư viện tầng 3 Tạ Quang Bửu",
      locationNoteEn: "Ta Quang Buu Library Floor 3 Desk",
      locationNoteJa: "タ・クアン・ブー図書館3階カウンター",
      availableBatteries: 7,
      totalBatteries: 10,
      availableExtensionCords: 4,
      totalExtensionCords: 6,
      spec: { ...sharedSpec },
      nearestAvailableCounter: null,
    },
    {
      id: 5,
      code: "TQB-T4",
      buildingCode: "TQB",
      floorNumber: 4,
      locationNoteVi: "Quầy tự học tầng 4 Tạ Quang Bửu",
      locationNoteEn: "Ta Quang Buu Library Floor 4 Desk",
      locationNoteJa: "タ・クアン・ブー図書館4階カウンター",
      availableBatteries: 0,
      totalBatteries: 10,
      availableExtensionCords: 2,
      totalExtensionCords: 6,
      spec: { ...sharedSpec },
      nearestAvailableCounter: null,
    },
  ];
}

function createSeedUsers(creds: {
  staffUsername: string;
  staffPassword: string;
  adminUsername: string;
  adminPassword: string;
  studentUsername: string;
  studentPassword: string;
}): InternalAppUser[] {
  const now = "2026-12-01T00:00:00Z";
  const users: Array<Omit<InternalAppUser, "avatarUrl" | "avatarPublicId" | "emailVerified" | "emailVerifiedAt">> = [
    {
      id: 1,
      username: creds.studentUsername,
      password: creds.studentPassword,
      role: "ROLE_STUDENT",
      displayName: "Nguyen Minh Anh",
      studentCode: creds.studentUsername,
      email: "anh.nm235768@sis.hust.edu.vn",
      counterId: null,
      counterCode: null,
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 2,
      username: "20225678",
      password: creds.studentPassword,
      role: "ROLE_STUDENT",
      displayName: "Tran Quang Huy",
      studentCode: "20225678",
      email: "huy.tq225678@sis.hust.edu.vn",
      counterId: null,
      counterCode: null,
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 3,
      username: "staff_d9",
      password: creds.staffPassword,
      role: "ROLE_STAFF",
      displayName: "Staff Counter D9-T1",
      studentCode: null,
      email: "staff.d9@hust.edu.vn",
      counterId: 1,
      counterCode: "D9-T1",
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 4,
      username: creds.adminUsername,
      password: creds.adminPassword,
      role: "ROLE_ADMIN",
      displayName: "Hust Power Admin",
      studentCode: null,
      email: "admin@hustpower.hust.edu.vn",
      counterId: null,
      counterCode: null,
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 5,
      username: "counter_staff",
      password: creds.staffPassword,
      role: "ROLE_STAFF",
      displayName: "Counter Staff D9-T1",
      studentCode: null,
      email: "counter.d9@hust.edu.vn",
      counterId: 1,
      counterCode: "D9-T1",
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 6,
      username: "staff_tc",
      password: creds.staffPassword,
      role: "ROLE_STAFF",
      displayName: "Staff Counter TC-T1",
      studentCode: null,
      email: "staff.tc@hust.edu.vn",
      counterId: 2,
      counterCode: "TC-T1",
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 7,
      username: "staff_d4",
      password: creds.staffPassword,
      role: "ROLE_STAFF",
      displayName: "Staff Counter D4-T1",
      studentCode: null,
      email: "staff.d4@hust.edu.vn",
      counterId: 3,
      counterCode: "D4-T1",
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 8,
      username: "staff_tqb3",
      password: creds.staffPassword,
      role: "ROLE_STAFF",
      displayName: "Staff Counter TQB-T3",
      studentCode: null,
      email: "staff.tqb3@hust.edu.vn",
      counterId: 4,
      counterCode: "TQB-T3",
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 9,
      username: "staff_tqb4",
      password: creds.staffPassword,
      role: "ROLE_STAFF",
      displayName: "Staff Counter TQB-T4",
      studentCode: null,
      email: "staff.tqb4@hust.edu.vn",
      counterId: 5,
      counterCode: "TQB-T4",
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 10,
      username: "20219999",
      password: creds.studentPassword,
      role: "ROLE_STUDENT",
      displayName: "Nguyen Hoang Long",
      studentCode: "20219999",
      email: "long.nh219999@sis.hust.edu.vn",
      counterId: null,
      counterCode: null,
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 11,
      username: "20235769",
      password: creds.studentPassword,
      role: "ROLE_STUDENT",
      displayName: "Le Hoang Nam",
      studentCode: "20235769",
      email: "nam.lh235769@sis.hust.edu.vn",
      counterId: null,
      counterCode: null,
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 12,
      username: "20215432",
      password: creds.studentPassword,
      role: "ROLE_STUDENT",
      displayName: "Pham Thu Ha",
      studentCode: "20215432",
      email: "ha.pt215432@sis.hust.edu.vn",
      counterId: null,
      counterCode: null,
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
    {
      id: 13,
      username: "20245123",
      password: creds.studentPassword,
      role: "ROLE_STUDENT",
      displayName: "Vu Duc Minh",
      studentCode: "20245123",
      email: "minh.vd245123@sis.hust.edu.vn",
      counterId: null,
      counterCode: null,
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    },
  ];

  if (!users.some((u) => u.username === creds.staffUsername)) {
    users.push({
      id: 14,
      username: creds.staffUsername,
      password: creds.staffPassword,
      role: "ROLE_STAFF",
      displayName: `Staff ${creds.staffUsername}`,
      studentCode: null,
      email: `${creds.staffUsername}@hust.edu.vn`,
      counterId: 1,
      counterCode: "D9-T1",
      authProvider: "LOCAL",
      mustSetPassword: false,
      tokenVersion: 1,
      enabled: true,
      createdAt: now,
    });
  }

  return users.map((u) => ({
    ...u,
    avatarUrl: null,
    avatarPublicId: null,
    emailVerified: true,
    emailVerifiedAt: now,
  }));
}

function resolveLoginUser(
  users: readonly InternalAppUser[],
  identifier: string,
): InternalAppUser | null {
  const byUsername = users.find((u) => u.username === identifier);
  if (byUsername) {
    return byUsername;
  }
  const byStudentCode = users.filter((u) => u.studentCode === identifier);
  if (byStudentCode.length > 1) {
    return null;
  }
  if (byStudentCode.length === 1) {
    return byStudentCode[0] ?? null;
  }
  const lower = identifier.toLowerCase();
  const byEmail = users.filter((u) => u.email !== null && u.email.toLowerCase() === lower);
  if (byEmail.length > 1) {
    return null;
  }
  return byEmail[0] ?? null;
}

function createSeedLoans(primaryStudentCode: string): InternalLoanRecord[] {
  const twoDaysAgoMs = Date.now() - 48 * 60 * 60 * 1000;
  const oneDayAgoMs = Date.now() - 24 * 60 * 60 * 1000;
  return [
    {
      loanId: 1,
      studentCode: primaryStudentCode,
      counterId: 1,
      counterCode: "D9-T1",
      holdId: null,
      batterySerial: "HP-100W-D9-T1-001",
      batteryChargePercent: 100,
      hasExtensionCord: true,
      requestedLoanMinutes: 120,
      status: "RETURNED",
      checkedOutAt: new Date(twoDaysAgoMs).toISOString(),
      dueAt: new Date(twoDaysAgoMs + LOAN_TTL_MS).toISOString(),
      returnedAt: new Date(twoDaysAgoMs + 90 * 60_000).toISOString(),
      extensionCount: 0,
      maxExtensions: MAX_LOAN_EXTENSIONS,
      conditionNote: "Returned on time with intact Type-C cable",
    },
    {
      loanId: 2,
      studentCode: "20219999",
      counterId: 2,
      counterCode: "TC-T1",
      holdId: null,
      batterySerial: "HP-100W-TC-T1-002",
      batteryChargePercent: 100,
      hasExtensionCord: false,
      requestedLoanMinutes: 120,
      status: "RETURNED",
      checkedOutAt: new Date(oneDayAgoMs).toISOString(),
      dueAt: new Date(oneDayAgoMs + LOAN_TTL_MS).toISOString(),
      returnedAt: new Date(oneDayAgoMs + 75 * 60_000).toISOString(),
      extensionCount: 0,
      maxExtensions: MAX_LOAN_EXTENSIONS,
      conditionNote: "Seeded completed library session",
    },
  ];
}

function createSeedReports(rooms: InternalRoomRecord[]): InternalReportRecord[] {
  const d9501 = rooms.find((r) => r.info.code === "D9-501");
  const d9501Desk = d9501?.desks.find((d) => d.status === "MAINTENANCE") ?? d9501?.desks[0];
  const tqb401 = rooms.find((r) => r.info.code === "TQB-401");
  const tqb401Desk = tqb401?.desks[0];

  const reports: InternalReportRecord[] = [];
  if (d9501Desk) {
    reports.push({
      id: 1,
      deskId: d9501Desk.id,
      studentCode: "20235768",
      reportedStatus: "MAINTENANCE",
      note: "Right-side 2-pin socket housing loose on desk",
      status: "OPEN",
      createdAt: new Date(Date.now() - 45 * 60_000).toISOString(),
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
    });
  }
  if (tqb401Desk) {
    reports.push({
      id: 2,
      deskId: tqb401Desk.id,
      studentCode: "20225678",
      reportedStatus: "IN_USE",
      note: "Seat occupied without active check-in session during study period",
      status: "OPEN",
      createdAt: new Date(Date.now() - 20 * 60_000).toISOString(),
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
    });
  }
  return reports;
}

function getIctMinutesOfDay(overrideHhmm: string | null): number {
  if (overrideHhmm && /^\d{2}:\d{2}$/.test(overrideHhmm)) {
    const [hh, mm] = overrideHhmm.split(":").map((part) => Number.parseInt(part, 10));
    if (hh !== undefined && mm !== undefined && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return hh * 60 + mm;
    }
  }
  const nowUtcMs = Date.now();
  const ictDate = new Date(nowUtcMs + ICT_OFFSET_MINUTES * 60_000);
  return ictDate.getUTCHours() * 60 + ictDate.getUTCMinutes();
}

function resolveShiftAtMinutes(totalMinutes: number): {
  currentShift: ShiftInfo;
  allShifts: ShiftInfo[];
  checkInOpen: boolean;
  activeCheckInShiftCode: SelectableShiftCode | null;
} {
  const toMin = (h: number, m: number) => h * 60 + m;
  let current: ShiftInfo;

  if (totalMinutes >= toMin(6, 45) && totalMinutes < toMin(9, 15)) {
    current = { ...SELECTABLE_SHIFTS[0], active: true };
  } else if (totalMinutes >= toMin(9, 15) && totalMinutes < toMin(9, 20)) {
    current = {
      id: 0,
      code: "BETWEEN_SHIFTS",
      nameVi: "Chuyển tiếp giữa ca",
      nameEn: "Transition Between Shifts",
      nameJa: "シフト切替中",
      startTime: "09:15",
      endTime: "09:20",
      active: false,
      nextShiftCode: "CA_2",
    };
  } else if (totalMinutes >= toMin(9, 20) && totalMinutes < toMin(11, 50)) {
    current = { ...SELECTABLE_SHIFTS[1], active: true };
  } else if (totalMinutes >= toMin(11, 50) && totalMinutes < toMin(12, 30)) {
    current = {
      ...SELECTABLE_SHIFTS[4],
      startTime: "11:50",
      endTime: "12:30",
      active: true,
      nextShiftCode: "CA_3",
    };
  } else if (totalMinutes >= toMin(12, 30) && totalMinutes < toMin(15, 0)) {
    current = { ...SELECTABLE_SHIFTS[2], active: true };
  } else if (totalMinutes >= toMin(15, 0) && totalMinutes < toMin(15, 5)) {
    current = {
      id: 0,
      code: "BETWEEN_SHIFTS",
      nameVi: "Chuyển tiếp giữa ca",
      nameEn: "Transition Between Shifts",
      nameJa: "シフト切替中",
      startTime: "15:00",
      endTime: "15:05",
      active: false,
      nextShiftCode: "CA_4",
    };
  } else if (totalMinutes >= toMin(15, 5) && totalMinutes < toMin(17, 35)) {
    current = { ...SELECTABLE_SHIFTS[3], active: true };
  } else if (totalMinutes >= toMin(17, 35) && totalMinutes < toMin(17, 45)) {
    current = {
      id: 0,
      code: "BETWEEN_SHIFTS",
      nameVi: "Chuyển tiếp giữa ca",
      nameEn: "Transition Between Shifts",
      nameJa: "シフト切替中",
      startTime: "17:35",
      endTime: "17:45",
      active: false,
      nextShiftCode: "SELF_STUDY",
    };
  } else if (totalMinutes >= toMin(17, 45) && totalMinutes < toMin(21, 30)) {
    current = { ...SELECTABLE_SHIFTS[4], active: true };
  } else {
    current = {
      id: 0,
      code: "BETWEEN_SHIFTS",
      nameVi: "Chuyển tiếp giữa ca",
      nameEn: "Transition Between Shifts",
      nameJa: "シフト切替中",
      startTime: "21:30",
      endTime: "06:45",
      active: false,
      nextShiftCode: "CA_1",
    };
  }

  const allShifts = SELECTABLE_SHIFTS.map((shift) => ({
    ...shift,
    active: current.active && shift.code === current.code,
  }));

  const checkInOpen = current.code !== "BETWEEN_SHIFTS";
  const activeCheckInShiftCode = current.code === "BETWEEN_SHIFTS" ? null : current.code;

  return { currentShift: current, allShifts, checkInOpen, activeCheckInShiftCode };
}

function normalizeRoomCode(raw: string): string {
  const collapsed = raw.trim().replace(/\s+/g, " ").toUpperCase();
  if (/^D3[,\s-]+5$/.test(collapsed)) {
    return "D3-5";
  }
  const d35RoomMatch = /^D3[,\s-]+5[\s-]*(\d{3})([A-Z])?$/.exec(collapsed);
  if (d35RoomMatch) {
    const suffix = d35RoomMatch[2] ? d35RoomMatch[2].toLowerCase() : "";
    return `D3-5-${d35RoomMatch[1]}${suffix}`;
  }
  const tqbMatch = /^TQB[\s-]+P\.?\s*(\d{3})([A-Z])?$/.exec(collapsed);
  if (tqbMatch) {
    const suffix = tqbMatch[2] ? tqbMatch[2].toLowerCase() : "";
    return `TQB-${tqbMatch[1]}${suffix}`;
  }
  return collapsed.replace(/,/g, "-").replace(/ /g, "-");
}

function extractBuildingPrefix(normalizedCode: string): string | null {
  if (!normalizedCode) {
    return null;
  }
  if (normalizedCode === "D3-5" || normalizedCode.startsWith("D3-5-")) {
    return "D3-5";
  }
  const dashIdx = normalizedCode.indexOf("-");
  if (dashIdx > 0) {
    return normalizedCode.slice(0, dashIdx);
  }
  return normalizedCode;
}

function distanceMeters(x1: number, z1: number, x2: number, z2: number): number {
  const rawMeters = Math.hypot(x2 - x1, z2 - z1) * METERS_PER_UNIT;
  return Math.round(rawMeters * 10) / 10;
}

function estimatedWalkMinutes(distMeters: number): number {
  if (distMeters <= 0) {
    return 0;
  }
  return Math.max(1, Math.round(distMeters / WALKING_SPEED_METERS_PER_MINUTE));
}

function parseLocale(headerValue: string | string[] | undefined): SupportedLocale {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!raw) {
    return "vi";
  }
  const lowered = raw.toLowerCase();
  if (lowered.startsWith("ja")) {
    return "ja";
  }
  if (lowered.startsWith("en")) {
    return "en";
  }
  return "vi";
}

function localizedMessage(locale: SupportedLocale, messages: Record<SupportedLocale, string>): string {
  return messages[locale];
}

function isAllowedCorsOrigin(origin: string): boolean {
  if (STATIC_CORS_ORIGINS.has(origin)) {
    return true;
  }
  return /^http:\/\/127\.0\.0\.1:\d+$/.test(origin);
}

function getCorsOrigin(req: IncomingMessage): string | null {
  const rawOrigin = req.headers.origin;
  if (typeof rawOrigin !== "string") {
    return null;
  }
  const trimmed = rawOrigin.trim();
  return isAllowedCorsOrigin(trimmed) ? trimmed : null;
}

function signHs256Jwt(claims: JwtClaims, secret: Buffer): string {
  const header: JwtHeader = { alg: "HS256", typ: "JWT" };
  const headerB64 = Buffer.from(JSON.stringify(header), "utf8").toString("base64url");
  const payloadB64 = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigB64 = createHmac("sha256", secret).update(signingInput).digest("base64url");
  return `${signingInput}.${sigB64}`;
}

function verifyHs256Jwt(token: string, secret: Buffer): JwtClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [headerPart, payloadPart, sigPart] = parts;
  if (!headerPart || !payloadPart || !sigPart) {
    return null;
  }
  try {
    const headerRaw = Buffer.from(headerPart, "base64url").toString("utf8");
    const header = JSON.parse(headerRaw) as Partial<JwtHeader>;
    if (header.alg !== "HS256" || (header.typ !== undefined && header.typ !== "JWT")) {
      return null;
    }

    const expectedSig = createHmac("sha256", secret)
      .update(`${headerPart}.${payloadPart}`)
      .digest();
    const actualSig = Buffer.from(sigPart, "base64url");
    if (expectedSig.length !== actualSig.length || !timingSafeEqual(expectedSig, actualSig)) {
      return null;
    }

    const payloadRaw = Buffer.from(payloadPart, "base64url").toString("utf8");
    const claims = JSON.parse(payloadRaw) as Partial<JwtClaims>;
    if (
      claims.iss !== JWT_ISSUER ||
      typeof claims.sub !== "string" ||
      claims.sub.length === 0 ||
      typeof claims.iat !== "number" ||
      typeof claims.exp !== "number" ||
      typeof claims.jti !== "string" ||
      claims.jti.length === 0 ||
      typeof claims.role !== "string" ||
      typeof claims.ver !== "number" ||
      !Number.isInteger(claims.ver) ||
      claims.ver < 1 ||
      (claims.type !== "access" && claims.type !== "refresh")
    ) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (claims.exp <= nowSec) {
      return null;
    }
    return claims as JwtClaims;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toExternalRole(role: DbRole): UserRole {
  return role.slice("ROLE_".length) as UserRole;
}

function normalizeDbRole(rawRole: string): DbRole | null {
  const upper = rawRole.trim().toUpperCase();
  if (upper === "STUDENT" || upper === "ROLE_STUDENT") {
    return "ROLE_STUDENT";
  }
  if (upper === "STAFF" || upper === "ROLE_STAFF") {
    return "ROLE_STAFF";
  }
  if (upper === "ADMIN" || upper === "ROLE_ADMIN") {
    return "ROLE_ADMIN";
  }
  return null;
}

function isJsonAccepted(req: IncomingMessage): boolean {
  const acceptHeader = req.headers["accept"];
  const raw = Array.isArray(acceptHeader) ? acceptHeader.join(",") : acceptHeader;
  if (!raw || raw.trim().length === 0) {
    return true;
  }
  const ranges = raw
    .split(",")
    .map((part) => part.split(";")[0]?.trim().toLowerCase() ?? "")
    .filter((part) => part.length > 0);
  if (ranges.length === 0) {
    return true;
  }
  return ranges.some(
    (range) =>
      range === "*/*" ||
      range === "application/*" ||
      range === "application/json" ||
      range === "application/problem+json",
  );
}

function isJsonContentType(req: IncomingMessage): boolean {
  const raw = req.headers["content-type"];
  if (!raw || raw.trim().length === 0) {
    return false;
  }
  const mediaType = raw.split(";")[0]?.trim().toLowerCase() ?? "";
  return mediaType === "application/json" || mediaType.endsWith("+json");
}

function requireJsonContentType(req: IncomingMessage, res: ServerResponse): boolean {
  if (isJsonContentType(req)) {
    return true;
  }
  sendProblem(req, res, {
    status: 415,
    code: "UNSUPPORTED_MEDIA_TYPE",
    title: "Unsupported media type",
    detail: "Please send application/json.",
  });
  return false;
}

const MAX_REQUEST_BODY_BYTES = 1_048_576;

class PayloadTooLargeError extends Error {
  constructor() {
    super("Request payload exceeds maximum allowed size.");
  }
}

function readBodyBuffer(req: IncomingMessage, maxBytes = MAX_REQUEST_BODY_BYTES): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;
    req.on("data", (chunk: Buffer) => {
      if (settled) {
        return;
      }
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        settled = true;
        reject(new PayloadTooLargeError());
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks));
      }
    });
    req.on("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

async function readBodyText(req: IncomingMessage): Promise<string> {
  const buf = await readBodyBuffer(req, MAX_REQUEST_BODY_BYTES);
  return buf.toString("utf8");
}

function extractMultipartFile(
  rawBody: Buffer,
  contentTypeHeader: string | undefined,
): Buffer | null {
  if (!contentTypeHeader) {
    return null;
  }
  const match = /multipart\/form-data[^;]*;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentTypeHeader);
  const boundary = match?.[1] ?? match?.[2];
  if (!boundary) {
    return null;
  }
  const boundaryBuf = Buffer.from(`--${boundary}`, "latin1");
  let pos = rawBody.indexOf(boundaryBuf);
  while (pos !== -1) {
    const partStart = pos + boundaryBuf.length;
    if (rawBody.subarray(partStart, partStart + 2).toString("latin1") === "--") {
      break;
    }
    const headerStart = rawBody[partStart] === 13 && rawBody[partStart + 1] === 10 ? partStart + 2 : partStart;
    const headerEnd = rawBody.indexOf(Buffer.from("\r\n\r\n", "latin1"), headerStart);
    if (headerEnd === -1) {
      break;
    }
    const headersText = rawBody.subarray(headerStart, headerEnd).toString("utf8");
    const nextBoundary = rawBody.indexOf(boundaryBuf, headerEnd + 4);
    if (nextBoundary === -1) {
      break;
    }
    const bodyStart = headerEnd + 4;
    let bodyEnd = nextBoundary;
    if (bodyEnd >= 2 && rawBody[bodyEnd - 2] === 13 && rawBody[bodyEnd - 1] === 10) {
      bodyEnd -= 2;
    }
    if (/name="file"/i.test(headersText)) {
      return rawBody.subarray(bodyStart, bodyEnd);
    }
    pos = nextBoundary;
  }
  return null;
}

function validateStaticAvatarBytes(bytes: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length < 12) {
    return null;
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  if (isPng) {
    if (bytes.length < 24 || bytes.subarray(12, 16).toString("ascii") !== "IHDR") {
      return null;
    }
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    if (width < 1 || width > 4096 || height < 1 || height > 4096) {
      return null;
    }
    return "image/png";
  }
  if (
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    // Reject animated WebP chunks (ANIM / ANMF).
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const chunkId = bytes.subarray(offset, offset + 4).toString("ascii");
      const chunkSize = bytes.readUInt32LE(offset + 4);
      if (chunkId === "ANIM" || chunkId === "ANMF") {
        return null;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
    return "image/webp";
  }
  return null;
}

function containsIsoControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function isWeakPassword(password: string, username: string, studentCode: string | null): boolean {
  const lower = password.trim().toLowerCase();
  if (WEAK_PASSWORD_BLOCKLIST.has(lower)) {
    return true;
  }
  const fullLower = password.toLowerCase();
  if (username.length >= 3 && fullLower.includes(username.toLowerCase())) {
    return true;
  }
  if (studentCode && studentCode.length >= 3 && fullLower.includes(studentCode.toLowerCase())) {
    return true;
  }
  return false;
}

const PUBLIC_CACHE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-cache, private",
};

function validateRequestedLoanMinutes(
  raw: unknown,
  maxAllowedMinutes: number,
  violations: ValidationViolation[],
): number | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (
    typeof raw !== "number" ||
    !Number.isInteger(raw) ||
    raw < 30 ||
    raw > maxAllowedMinutes ||
    raw % 30 !== 0
  ) {
    violations.push({
      field: "requestedLoanMinutes",
      message: `must be a multiple of 30 between 30 and ${maxAllowedMinutes}`,
    });
    return undefined;
  }
  return raw;
}

function resolveMockLoanNowMs(req: IncomingMessage): number {
  const isoRaw = String(req.headers["x-mock-now-iso"] ?? "").trim();
  if (isoRaw.length > 0) {
    const parsed = Date.parse(isoRaw);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  const offsetRaw = String(req.headers["x-mock-now-offset-ms"] ?? "").trim();
  if (offsetRaw.length > 0) {
    const offset = Number.parseInt(offsetRaw, 10);
    if (Number.isFinite(offset)) {
      return Date.now() + offset;
    }
  }
  return Date.now();
}

function extractCookieValue(req: IncomingMessage, cookieName: string): string | null {
  const cookieHeader = req.headers["cookie"];
  const rawCookie = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : cookieHeader;
  if (!rawCookie) {
    return null;
  }
  for (const part of rawCookie.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if (key === cookieName && val.length > 0) {
        return val;
      }
    }
  }
  return null;
}

function extractRawToken(req: IncomingMessage): string | null {
  const authHeader = String(req.headers["authorization"] ?? "").trim();
  const authLower = authHeader.toLowerCase();
  if (authLower === "bearer" || authLower.startsWith("bearer ")) {
    // Match Spring BearerAuthFilter: explicit empty Bearer header returns "" so it fails 401 instead of cookie fallback.
    return authHeader.slice("bearer".length).trim();
  }
  return extractCookieValue(req, SESSION_COOKIE_NAME);
}

function extractAllRawTokens(req: IncomingMessage): string[] {
  const result: string[] = [];
  const authHeader = String(req.headers["authorization"] ?? "").trim();
  const authLower = authHeader.toLowerCase();
  if (authLower.startsWith("bearer ")) {
    const bearer = authHeader.slice("bearer ".length).trim();
    if (bearer.length > 0) {
      result.push(bearer);
    }
  }
  const sessionCookie = extractCookieValue(req, SESSION_COOKIE_NAME);
  if (sessionCookie) {
    result.push(sessionCookie);
  }
  return result;
}

function sendRaw(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  contentType: string,
  body: string | Buffer,
  extraHeaders: Record<string, string | string[]> = {},
  enableEtag = false,
): void {
  const rawBuffer = typeof body === "string" ? Buffer.from(body, "utf8") : body;
  const reqPathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
  const isRoomVisionEndpoint = /^\/api\/v1\/rooms\/[^/]+\/(?:camera(?:\/stream)?|events)$/.test(
    reqPathname,
  );
  const requiresNoStore =
    isRoomVisionEndpoint ||
    reqPathname === "/api/v1/auth" ||
    reqPathname.startsWith("/api/v1/auth/") ||
    reqPathname === "/api/v1/staff" ||
    reqPathname.startsWith("/api/v1/staff/") ||
    reqPathname === "/api/v1/admin" ||
    reqPathname.startsWith("/api/v1/admin/") ||
    reqPathname === "/api/v1/student" ||
    reqPathname.startsWith("/api/v1/student/") ||
    reqPathname === "/api/v1/ai/history" ||
    reqPathname === "/api/v1/ai/actions/confirm" ||
    reqPathname.startsWith("/api/v1/ai/admin/");
  const corsOrigin = reqPathname.startsWith("/api/") ? getCorsOrigin(req) : null;
  const headers: Record<string, string | string[]> = {
    ...OWASP_HEADERS,
    "Content-Type": contentType,
    ...(requiresNoStore ? { "Cache-Control": "no-store", Pragma: "no-cache" } : {}),
    ...(corsOrigin
      ? {
          "Access-Control-Allow-Origin": corsOrigin,
          "Access-Control-Allow-Credentials": "true",
          "Access-Control-Expose-Headers": "ETag, Retry-After, X-RateLimit-Remaining",
          Vary: "Origin",
        }
      : {}),
    ...extraHeaders,
  };

  if (enableEtag && req.method === "GET" && status === 200) {
    const etag = `"${createHash("sha256").update(rawBuffer).digest("hex").slice(0, 24)}"`;
    headers["ETag"] = etag;
    const ifNoneMatch = req.headers["if-none-match"];
    if (ifNoneMatch === etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
  }

  const acceptEncoding = String(req.headers["accept-encoding"] ?? "").toLowerCase();
  if (acceptEncoding.includes("gzip") && rawBuffer.length > 0 && status !== 204 && status !== 304) {
    const compressed = gzipSync(rawBuffer);
    headers["Content-Encoding"] = "gzip";
    headers["Vary"] = corsOrigin ? "Origin, Accept-Encoding" : "Accept-Encoding";
    headers["Content-Length"] = String(compressed.length);
    res.writeHead(status, headers);
    res.end(compressed);
    return;
  }

  headers["Content-Length"] = String(rawBuffer.length);
  res.writeHead(status, headers);
  res.end(rawBuffer);
}

function sendJson(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string | string[]> = {},
  enableEtag = false,
): void {
  sendRaw(
    req,
    res,
    status,
    "application/json; charset=utf-8",
    JSON.stringify(payload),
    extraHeaders,
    enableEtag,
  );
}

function sendProblem(
  req: IncomingMessage,
  res: ServerResponse,
  problem: Omit<ProblemDetail, "timestamp" | "instance">,
  extraHeaders: Record<string, string | string[]> = {},
): void {
  const urlPath = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
  const fullProblem: ProblemDetail = {
    type:
      problem.type ??
      `https://hustpower.id.vn/problems/${(problem.code ?? "error").toLowerCase().replace(/_/g, "-")}`,
    title: problem.title,
    status: problem.status,
    detail: problem.detail,
    instance: urlPath,
    code: problem.code,
    timestamp: new Date().toISOString(),
    ...(problem.suggestedAlternatives ? { suggestedAlternatives: problem.suggestedAlternatives } : {}),
    ...(problem.violations ? { violations: problem.violations } : {}),
  };
  sendRaw(
    req,
    res,
    problem.status,
    "application/problem+json; charset=utf-8",
    JSON.stringify(fullProblem),
    extraHeaders,
    false,
  );
}

interface InternalAiConversation {
  conversationId: string;
  username: string;
  role: AiRole;
  createdAt: string;
  updatedAt: string;
  messages: AiHistoryMessage[];
}

interface InternalAiPendingAction {
  actionId: string;
  conversationId: string;
  username: string;
  role: AiRole;
  studentCode: string | null;
  tool: string;
  summary: string;
  params: Record<string, unknown>;
  riskLevel: string;
  status: "PENDING" | "EXECUTED" | "EXPIRED";
  expiresAt: string;
}

interface InternalAiUsageLog {
  id: number;
  username: string;
  role: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  status: string;
  createdAt: string;
}

function createInitialAiConfig(): AiAdminConfig {
  return {
    guestChatEnabled: false,
    studentAutoToolsEnabled: true,
    rtkCompressionEnabled: true,
    rateLimitRpmAnonymous: 15,
    rateLimitRpmStudent: 40,
    rateLimitRpmStaff: 80,
    customSystemNotes: "",
    primaryProvider: "groq",
    groqModel: "openai/gpt-oss-120b",
    groqFallbackModel: "qwen/qwen3.8-27b",
    openrouterModel: "nvidia/nemotron-3-ultra-550b-a55b:free",
    openrouterFallbackModel: "nvidia/nemotron-3-super-120b-a12b:free",
    orcarouterModel: "deepseek/deepseek-v4-flash-free",
    orcarouterFallbackModel: "tencent/hy4-preview-free",
    temperature: 0.25,
    maxTokens: 1200,
    maxToolSteps: 6,
    reasoningEffort: "medium",
    updatedBy: null,
    updatedAt: new Date().toISOString(),
  };
}

function createInitialAiKeys(): AiRouterKeyStatus[] {
  return [
    {
      provider: "groq",
      keyMask: "gsk_***mock1",
      active: true,
      cooldownRemainingSec: 0,
      usageCount: 1,
      rateLimitCount: 0,
      isDead: false,
    },
    {
      provider: "groq",
      keyMask: "gsk_***mock2",
      active: true,
      cooldownRemainingSec: 0,
      usageCount: 0,
      rateLimitCount: 0,
      isDead: false,
    },
    {
      provider: "orcarouter",
      keyMask: "sk-orc***mock1",
      active: true,
      cooldownRemainingSec: 0,
      usageCount: 0,
      rateLimitCount: 0,
      isDead: false,
    },
    {
      provider: "openrouter",
      keyMask: "sk-or-***mock1",
      active: true,
      cooldownRemainingSec: 0,
      usageCount: 0,
      rateLimitCount: 0,
      isDead: false,
    },
  ];
}

function createInitialAiUsageLogs(): InternalAiUsageLog[] {
  return [
    {
      id: 1,
      username: "20235768",
      role: "ROLE_STUDENT",
      provider: "groq",
      model: "llama-3.3-70b-versatile",
      promptTokens: 210,
      completionTokens: 96,
      totalTokens: 306,
      latencyMs: 145,
      status: "SUCCESS",
      createdAt: new Date(Date.now() - 15 * 60_000).toISOString(),
    },
  ];
}

export async function createMockServer(options?: {
  staffUsername?: string;
  staffPassword?: string;
  adminUsername?: string;
  adminPassword?: string;
  studentUsername?: string;
  studentPassword?: string;
  jwtSecret?: string;
  serveFrontendDist?: boolean;
  mailMode?: "sandbox" | "smtp" | "disabled";
  allowedEmailDomains?: string[];
  avatarUploadEnabled?: boolean;
}): Promise<MockServerInstance> {
  const mailMode = options?.mailMode ?? "sandbox";
  const allowedEmailDomains = (options?.allowedEmailDomains ?? ["sis.hust.edu.vn"]).map((d) =>
    d.trim().toLowerCase(),
  );
  const isAllowedHustEmail = (email: string): boolean => {
    const normalized = email.trim().toLowerCase();
    if (!normalized || normalized.includes("#ext#") || !normalized.includes("@")) {
      return false;
    }
    const atIdx = normalized.lastIndexOf("@");
    const domain = normalized.slice(atIdx + 1);
    return allowedEmailDomains.some(
      (allowed) => domain === allowed || domain.endsWith(`.${allowed}`),
    );
  };
  const isEmailLocalPartMatchingStudentCode = (email: string, studentCode: string): boolean => {
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = studentCode.trim().toUpperCase();
    const atIdx = normalizedEmail.indexOf("@");
    if (atIdx <= 0 || !HUST_STUDENT_CODE_REGEX.test(normalizedCode)) {
      return false;
    }
    const localPart = normalizedEmail.slice(0, atIdx);
    const plusIdx = localPart.indexOf("+");
    const baseLocalPart = plusIdx >= 0 ? localPart.slice(0, plusIdx) : localPart;
    const shortCode = normalizedCode.slice(2);
    return baseLocalPart.length > 0 && baseLocalPart.includes(shortCode);
  };
  const maskEmail = (email: string): string => {
    const atIdx = email.indexOf("@");
    if (atIdx <= 1) {
      return atIdx > 0 ? `${email[0]}***${email.slice(atIdx)}` : "***";
    }
    return `${email.slice(0, 2)}***${email.slice(atIdx)}`;
  };
  const avatarUploadEnabled = options?.avatarUploadEnabled ?? true;
  const defaultTestPassword = resolveDefaultTestPassword();
  const expectedStaffUsername =
    options?.staffUsername ??
    (process.env["E2E_STAFF_USERNAME"]?.trim() || "staff_d9");
  const expectedStaffPassword =
    options?.staffPassword ??
    (process.env["E2E_STAFF_PASSWORD"]?.trim() ||
      process.env["HUST_POWER_STAFF_PASSWORD"]?.trim() ||
      defaultTestPassword);
  const expectedAdminUsername =
    options?.adminUsername ??
    (process.env["E2E_ADMIN_USERNAME"]?.trim() || "admin_hust");
  const expectedAdminPassword =
    options?.adminPassword ??
    (process.env["E2E_ADMIN_PASSWORD"]?.trim() ||
      process.env["HUST_POWER_ADMIN_PASSWORD"]?.trim() ||
      defaultTestPassword);
  const expectedStudentUsername =
    options?.studentUsername ??
    (process.env["E2E_STUDENT_USERNAME"]?.trim() || "20235768");
  const expectedStudentPassword =
    options?.studentPassword ??
    (process.env["E2E_STUDENT_PASSWORD"]?.trim() ||
      process.env["HUST_POWER_STUDENT_PASSWORD"]?.trim() ||
      defaultTestPassword);
  const serveFrontendDist =
    options?.serveFrontendDist ?? process.env["E2E_SERVE_FRONTEND_DIST"] === "1";
  const jwtSecret = options?.jwtSecret
    ? Buffer.from(options.jwtSecret, "utf8")
    : randomBytes(32);

  let buildings: InternalBuildingRecord[] = createSeedBuildings();
  let rooms: InternalRoomRecord[] = createSeedRooms();
  let counters: CounterSummary[] = createSeedCounters();
  let appUsers: InternalAppUser[] = createSeedUsers({
    staffUsername: expectedStaffUsername,
    staffPassword: expectedStaffPassword,
    adminUsername: expectedAdminUsername,
    adminPassword: expectedAdminPassword,
    studentUsername: expectedStudentUsername,
    studentPassword: expectedStudentPassword,
  });
  let deskReports: InternalReportRecord[] = createSeedReports(rooms);
  let holds: InternalHoldRecord[] = [];
  let loans: InternalLoanRecord[] = createSeedLoans(expectedStudentUsername);
  let deskSessions: InternalDeskSession[] = [];
  let revokedJtis = new Set<string>();
  let refreshTokens = new Map<string, RefreshTokenRecord>();
  let passwordResetTokens: PasswordResetRecord[] = [];
  let emailVerificationTokens: EmailVerificationRecord[] = [];
  let rateBuckets = new Map<string, RateBucket>();
  let aiConfig: AiAdminConfig = createInitialAiConfig();
  let aiKeys: AiRouterKeyStatus[] = createInitialAiKeys();
  let aiUsageLogs: InternalAiUsageLog[] = createInitialAiUsageLogs();
  let aiConversations = new Map<string, InternalAiConversation>();
  let aiPendingActions = new Map<string, InternalAiPendingAction>();
  let aiRtkStats = { enabled: true, totalCompressions: 1, totalCharsSaved: 42 };
  let nextHoldId = 100;
  let nextLoanId = 500;
  let nextSessionId = 900;
  let nextBatterySerial = 100;
  let nextUserId = 20;
  let nextReportId = 10;
  let nextPasswordResetId = 1;
  let nextEmailVerificationId = 1;
  let nextAiUsageId = 2;
  let nextUnitId = 1000;
  let nextSseSubscriberId = 1;
  let nextSseEventId = 1;
  let mockTimeIct: string | null = null;
  let recordedRequests: Array<{ method: string; pathname: string; host: string | null }> = [];

  interface StudentSseSubscriber {
    id: number;
    studentCode: string;
    userId?: number;
    username: string;
    res: ServerResponse;
    heartbeatTimer: ReturnType<typeof setInterval>;
  }
  const MAX_SSE_EMITTERS_PER_STUDENT = 3;
  const SSE_HEARTBEAT_INTERVAL_MS = 20_000;
  const studentSseSubscribers = new Map<string, StudentSseSubscriber[]>();

  interface InternalVisionOverlayState {
    deskId: number;
    deskCode: string;
    monitored: boolean;
    visionStatus: VisionDeskStatus;
    confidence: number | null;
    observedAt: string | null;
    polygon: Array<[number, number]>;
  }

  interface InternalRoomCameraState {
    roomCode: string;
    cameraCode: string;
    sourceKind: VisionSourceKind;
    enabled: boolean;
    healthStatus: VisionCameraHealthStatus;
    blurEnforced: boolean;
    noticeTextVi: string;
    noticeTextEn: string;
    noticeTextJa: string;
    loopEpochAt: string;
    loopDurationMs: number;
    overlays: Map<string, InternalVisionOverlayState>;
  }

  interface RoomVisionSseSubscriber {
    id: number;
    roomCode: string;
    username: string;
    res: ServerResponse;
    heartbeatTimer: ReturnType<typeof setInterval>;
  }

  const MAX_VISION_EMITTERS_PER_USER_PER_ROOM = 2;
  const MAX_VISION_EMITTERS_PER_ROOM = 16;
  const MAX_VISION_TOTAL_EMITTERS = 64;
  const roomVisionSseSubscribers = new Map<string, RoomVisionSseSubscriber[]>();

  const closeVisionSseSubscriber = (sub: RoomVisionSseSubscriber): void => {
    clearInterval(sub.heartbeatTimer);
    const list = roomVisionSseSubscribers.get(sub.roomCode);
    if (list) {
      const idx = list.findIndex((item) => item.id === sub.id);
      if (idx >= 0) {
        list.splice(idx, 1);
      }
      if (list.length === 0) {
        roomVisionSseSubscribers.delete(sub.roomCode);
      }
    }
    if (!sub.res.writableEnded && !sub.res.destroyed) {
      try {
        sub.res.end();
      } catch {
        // Ignore already closed SSE stream.
      }
    }
  };

  const closeAllRoomVisionSseSubscribers = (): void => {
    for (const list of [...roomVisionSseSubscribers.values()]) {
      for (const sub of [...list]) {
        closeVisionSseSubscriber(sub);
      }
    }
    roomVisionSseSubscribers.clear();
  };

  const emitRoomVisionSseEvent = (
    roomCode: string,
    eventName: "vision-desk-update" | "camera-status-update",
    payload: unknown,
  ): void => {
    const list = roomVisionSseSubscribers.get(roomCode.toUpperCase());
    if (!list || list.length === 0) {
      return;
    }
    const eventId = String(nextSseEventId++);
    const frame = `id: ${eventId}\nevent: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const sub of [...list]) {
      if (sub.res.writableEnded || sub.res.destroyed) {
        closeVisionSseSubscriber(sub);
        continue;
      }
      try {
        sub.res.write(frame);
      } catch {
        closeVisionSseSubscriber(sub);
      }
    }
  };

  const createInitialRoomCameras = (seedRooms: InternalRoomRecord[]): Map<string, InternalRoomCameraState> => {
    const map = new Map<string, InternalRoomCameraState>();
    const d4201 = seedRooms.find((r) => r.info.code === "D4-201");
    if (d4201) {
      const nowIso = new Date().toISOString();
      const overlays = new Map<string, InternalVisionOverlayState>();
      for (const desk of d4201.desks) {
        const isWall = desk.deskCode === "D4-201-W1";
        const isWin = desk.deskCode === "D4-201-WIN1";
        const monitored = isWall || isWin;
        overlays.set(desk.deskCode, {
          deskId: desk.id,
          deskCode: desk.deskCode,
          monitored,
          visionStatus: monitored ? "FREE" : "UNMONITORED",
          confidence: monitored ? (isWall ? 0.91 : 0.88) : null,
          observedAt: monitored ? nowIso : null,
          polygon: isWall
            ? [[0.12, 0.28], [0.34, 0.28], [0.34, 0.56], [0.12, 0.56]]
            : isWin
              ? [[0.62, 0.26], [0.86, 0.26], [0.86, 0.54], [0.62, 0.54]]
              : [],
        });
      }
      map.set("D4-201", {
        roomCode: "D4-201",
        cameraCode: "CAM-D4-201",
        sourceKind: "DEMO",
        enabled: true,
        healthStatus: "ONLINE",
        blurEnforced: true,
        noticeTextVi:
          "Video minh họa — camera chỉ phân tích bàn trống theo vùng ROI, không lưu hình ảnh và không nhận diện khuôn mặt (Luật 91/2025/QH15).",
        noticeTextEn:
          "Demo footage — ROI desk occupancy analytics only; zero frames saved and zero facial recognition (Law 91/2025/QH15).",
        noticeTextJa:
          "デモ映像 — ROI机単位の空席検知のみを行い、映像保存および顔認証は一切行いません（91/2025/QH15準拠）。",
        loopEpochAt: nowIso,
        loopDurationMs: 32_800,
        overlays,
      });
    }
    return map;
  };
  let roomCameras = createInitialRoomCameras(rooms);

  const resolveEffectiveDeskState = (
    roomCode: string,
    desk: DeskNode,
  ): {
    status: DeskStatus;
    freePorts: number;
    provenance: DeskStatusProvenance;
    visionStatus: VisionDeskStatus;
    visionObservedAt: string | null;
    advisoryFlag: string | null;
  } => {
    const cam = roomCameras.get(roomCode.toUpperCase());
    const overlay = cam?.overlays.get(desk.deskCode);
    const activeSession = deskSessions.some((s) => s.deskId === desk.id && s.status === "ACTIVE");
    const cameraFresh = Boolean(
      cam && cam.enabled && cam.sourceKind === "DEMO" && cam.healthStatus === "ONLINE",
    );
    const reportedVisionStatus: VisionDeskStatus = !overlay?.monitored
      ? "UNMONITORED"
      : !cameraFresh
        ? "UNKNOWN"
        : overlay.visionStatus;
    const visionObservedAt = cameraFresh && overlay?.monitored ? (overlay.observedAt ?? null) : null;

    if (desk.status === "MAINTENANCE" || desk.status === "NO_OUTLET") {
      return {
        status: desk.status,
        freePorts: 0,
        provenance: "DEFAULT",
        visionStatus: reportedVisionStatus,
        visionObservedAt,
        advisoryFlag: null,
      };
    }

    if (activeSession) {
      return {
        status: "IN_USE",
        freePorts: desk.freePorts,
        provenance: "CHECK_IN",
        visionStatus: reportedVisionStatus,
        visionObservedAt,
        advisoryFlag:
          cameraFresh && overlay?.monitored && overlay.visionStatus === "FREE"
            ? "CHECKED_IN_EMPTY_LONG"
            : null,
      };
    }

    if (cam && overlay?.monitored) {
      if (!cameraFresh) {
        return {
          status: desk.status,
          freePorts: desk.freePorts,
          provenance: "DEFAULT",
          visionStatus: "UNKNOWN",
          visionObservedAt: null,
          advisoryFlag: null,
        };
      }
      if (overlay.visionStatus === "OCCUPIED") {
        return {
          status: "IN_USE",
          freePorts: 0,
          provenance: "CAMERA",
          visionStatus: "OCCUPIED",
          visionObservedAt,
          advisoryFlag: null,
        };
      }
      if (overlay.visionStatus === "FREE") {
        return {
          status: "AVAILABLE",
          freePorts: desk.totalPorts,
          provenance: "CAMERA",
          visionStatus: "FREE",
          visionObservedAt,
          advisoryFlag: null,
        };
      }
    }

    return {
      status: desk.status,
      freePorts: desk.freePorts,
      provenance: "DEFAULT",
      visionStatus: "UNMONITORED",
      visionObservedAt: null,
      advisoryFlag: null,
    };
  };

  const buildCameraOverlays = (room: InternalRoomRecord, cam: InternalRoomCameraState): RoomCameraOverlayDto[] =>
    room.desks.map((desk) => {
      const ov = cam.overlays.get(desk.deskCode);
      const effective = resolveEffectiveDeskState(room.info.code, desk);
      const confidence =
        effective.visionStatus === "UNKNOWN" || effective.visionStatus === "UNMONITORED"
          ? null
          : (ov?.confidence ?? null);
      return {
        deskId: desk.id,
        deskCode: desk.deskCode,
        monitored: ov?.monitored ?? false,
        visionStatus: effective.visionStatus,
        effectiveStatus: effective.status,
        provenance: effective.provenance,
        confidence,
        observedAt: effective.visionObservedAt,
        polygon: ov ? ov.polygon.map(([x, y]) => [x, y] as [number, number]) : [],
      };
    });

  const setMockCameraState = (
    roomCode: string,
    patch: { enabled?: boolean; sourceKind?: VisionSourceKind; healthStatus?: VisionCameraHealthStatus },
    options?: { emitSse?: boolean },
  ): void => {
    const key = roomCode.toUpperCase();
    const cam = roomCameras.get(key);
    if (!cam) {
      return;
    }
    const prevHealth = cam.healthStatus;
    if (patch.enabled !== undefined) {
      cam.enabled = patch.enabled;
    }
    if (patch.sourceKind !== undefined) {
      cam.sourceKind = patch.sourceKind;
    }
    if (patch.healthStatus !== undefined) {
      cam.healthStatus = patch.healthStatus;
    } else if (patch.enabled !== undefined) {
      cam.healthStatus = patch.enabled ? "ONLINE" : "DISABLED";
    }
    if (options?.emitSse) {
      const serverNow = new Date().toISOString();
      if (cam.enabled && cam.healthStatus === "ONLINE" && prevHealth !== "ONLINE") {
        cam.loopEpochAt = serverNow;
      }
      const room = rooms.find((r) => r.info.code.toUpperCase() === key);
      emitRoomVisionSseEvent(key, "camera-status-update", {
        eventType: "camera-status-update",
        roomCode: cam.roomCode,
        cameraCode: cam.cameraCode,
        enabled: cam.enabled,
        healthStatus: cam.healthStatus,
        sourceKind: cam.sourceKind,
        isDemo: cam.sourceKind === "DEMO",
        blurEnforced: cam.blurEnforced,
        loopEpochAt: cam.loopEpochAt,
        loopDurationMs: cam.loopDurationMs,
        serverNow,
        overlays: room ? buildCameraOverlays(room, cam) : [],
      });
    }
  };

  const emitMockVisionDeskEvent = (
    roomCode: string,
    deskCode: string,
    visionStatus: VisionDeskStatus,
    confidence: number | null = 0.92,
  ): void => {
    const key = roomCode.toUpperCase();
    const cam = roomCameras.get(key);
    const room = rooms.find((r) => r.info.code.toUpperCase() === key);
    if (!cam || !room) {
      return;
    }
    const ov = cam.overlays.get(deskCode);
    const desk = room.desks.find((d) => d.deskCode === deskCode);
    if (!ov || !desk) {
      return;
    }
    const observedAt = new Date().toISOString();
    ov.visionStatus = visionStatus;
    ov.confidence = confidence;
    ov.observedAt = observedAt;
    const effective = resolveEffectiveDeskState(room.info.code, desk);
    emitRoomVisionSseEvent(key, "vision-desk-update", {
      roomCode: room.info.code,
      cameraCode: cam.cameraCode,
      deskId: desk.id,
      deskCode: desk.deskCode,
      visionStatus: effective.visionStatus,
      effectiveStatus: effective.status,
      effectiveFreePorts: effective.freePorts,
      provenance: effective.provenance,
      confidence: ov.confidence,
      observedAt,
      loopEpochAt: cam.loopEpochAt,
      loopDurationMs: cam.loopDurationMs,
      serverNow: observedAt,
      overlays: buildCameraOverlays(room, cam),
    });
  };

  const closeSseSubscriber = (sub: StudentSseSubscriber): void => {
    clearInterval(sub.heartbeatTimer);
    const list = studentSseSubscribers.get(sub.studentCode);
    if (list) {
      const idx = list.findIndex((item) => item.id === sub.id);
      if (idx >= 0) {
        list.splice(idx, 1);
      }
      if (list.length === 0) {
        studentSseSubscribers.delete(sub.studentCode);
      }
    }
    if (!sub.res.writableEnded && !sub.res.destroyed) {
      try {
        sub.res.end();
      } catch {
        // Ignore already closed SSE stream.
      }
    }
  };

  const closeAllStudentSseSubscribers = (): void => {
    for (const list of [...studentSseSubscribers.values()]) {
      for (const sub of [...list]) {
        closeSseSubscriber(sub);
      }
    }
    studentSseSubscribers.clear();
  };

  const closeStudentSseSubscribersForUser = (params: {
    userId?: number;
    username?: string;
    studentCode?: string | null;
  }): void => {
    for (const list of [...studentSseSubscribers.values()]) {
      for (const sub of [...list]) {
        const matchesUserId = params.userId !== undefined && sub.userId === params.userId;
        const matchesUsername = Boolean(params.username && sub.username === params.username);
        const matchesStudentCode = Boolean(params.studentCode && sub.studentCode === params.studentCode);
        if (matchesUserId || matchesUsername || matchesStudentCode) {
          closeSseSubscriber(sub);
        }
      }
    }
  };

  const emitStudentLendingEvent = (params: {
    eventType:
      | "HOLD_CREATED"
      | "HOLD_CANCELLED"
      | "HOLD_EXPIRED"
      | "LOAN_CHECKED_OUT"
      | "LOAN_EXTENDED"
      | "LOAN_RETURNED"
      | "LOAN_SWAPPED"
      | "LOAN_OVERDUE";
    studentCode: string;
    holdId: number | null;
    loanId: number | null;
    counterCode: string | null;
    batterySerial: string | null;
    occurredAt?: string;
  }): void => {
    const key = params.studentCode.trim();
    if (!key) {
      return;
    }
    const list = studentSseSubscribers.get(key);
    if (!list || list.length === 0) {
      return;
    }
    const eventId = String(nextSseEventId++);
    const payload = {
      eventType: params.eventType,
      studentCode: key,
      holdId: params.holdId,
      loanId: params.loanId,
      counterCode: params.counterCode,
      batterySerial: params.batterySerial,
      occurredAt: params.occurredAt ?? new Date().toISOString(),
    };
    const frame = `id: ${eventId}\nevent: lending-updated\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const sub of [...list]) {
      if (sub.res.writableEnded || sub.res.destroyed) {
        closeSseSubscriber(sub);
        continue;
      }
      try {
        sub.res.write(frame);
      } catch {
        closeSseSubscriber(sub);
      }
    }
  };

  const findStudentDisplayName = (studentCode: string): string | null => {
    const user = appUsers.find(
      (u) =>
        u.role === "ROLE_STUDENT" &&
        (u.studentCode === studentCode || u.username === studentCode),
    );
    return user?.displayName ?? null;
  };
  let lendingSettings = {
    allowWalkInUnregisteredCheckout: false,
    maxRestockDelta: 50,
    maxLoanDurationMinutes: DEFAULT_MAX_LOAN_DURATION_MINUTES,
    loanReminderMinutes: DEFAULT_LOAN_REMINDER_MINUTES,
    extensionWindowMinutes: DEFAULT_EXTENSION_WINDOW_MINUTES,
    updatedBy: null as string | null,
    updatedAt: null as string | null,
  };
  let crowdOverrides = new Map<number, "IN_USE" | "MAINTENANCE">();

  const buildSeedUnits = (seedCounters: CounterSummary[]): Map<number, BatteryUnitDto[]> => {
    const map = new Map<number, BatteryUnitDto[]>();
    for (const c of seedCounters) {
      const units: BatteryUnitDto[] = [];
      for (let i = 0; i < c.totalBatteries; i += 1) {
        const isAvail = i < c.availableBatteries;
        const status: BatteryUnitStatus =
          c.code === "TQB-T4"
            ? i === c.totalBatteries - 1
              ? "MAINTENANCE"
              : "CHARGING"
            : isAvail
              ? "AVAILABLE"
              : "CHARGING";
        units.push({
          id: nextUnitId++,
          serialCode: `PL-${c.code}-${String(i + 1).padStart(2, "0")}`,
          chargePercent: status === "AVAILABLE" ? 100 : status === "MAINTENANCE" ? 15 : 45,
          status,
        });
      }
      map.set(c.id, units);
    }
    return map;
  };
  let batteryUnitsByCounter = buildSeedUnits(counters);

  const reset = () => {
    buildings = createSeedBuildings();
    rooms = createSeedRooms();
    counters = createSeedCounters();
    appUsers = createSeedUsers({
      staffUsername: expectedStaffUsername,
      staffPassword: expectedStaffPassword,
      adminUsername: expectedAdminUsername,
      adminPassword: expectedAdminPassword,
      studentUsername: expectedStudentUsername,
      studentPassword: expectedStudentPassword,
    });
    deskReports = createSeedReports(rooms);
    holds = [];
    loans = createSeedLoans(expectedStudentUsername);
    deskSessions = [];
    revokedJtis = new Set<string>();
    refreshTokens = new Map<string, RefreshTokenRecord>();
    passwordResetTokens = [];
    emailVerificationTokens = [];
    rateBuckets = new Map<string, RateBucket>();
    aiConfig = createInitialAiConfig();
    aiKeys = createInitialAiKeys();
    aiUsageLogs = createInitialAiUsageLogs();
    aiConversations = new Map<string, InternalAiConversation>();
    aiPendingActions = new Map<string, InternalAiPendingAction>();
    aiRtkStats = { enabled: true, totalCompressions: 1, totalCharsSaved: 42 };
    nextHoldId = 100;
    nextLoanId = 500;
    nextSessionId = 900;
    nextBatterySerial = 100;
    nextUserId = 20;
    nextReportId = 10;
    nextPasswordResetId = 1;
    nextEmailVerificationId = 1;
    nextAiUsageId = 2;
    nextUnitId = 1000;
    nextSseSubscriberId = 1;
    nextSseEventId = 1;
    closeAllStudentSseSubscribers();
    closeAllRoomVisionSseSubscribers();
    roomCameras = createInitialRoomCameras(rooms);
    mockTimeIct = null;
    recordedRequests = [];
    lendingSettings = {
      allowWalkInUnregisteredCheckout: false,
      maxRestockDelta: 50,
      maxLoanDurationMinutes: DEFAULT_MAX_LOAN_DURATION_MINUTES,
      loanReminderMinutes: DEFAULT_LOAN_REMINDER_MINUTES,
      extensionWindowMinutes: DEFAULT_EXTENSION_WINDOW_MINUTES,
      updatedBy: null,
      updatedAt: null,
    };
    crowdOverrides = new Map<number, "IN_USE" | "MAINTENANCE">();
    batteryUnitsByCounter = buildSeedUnits(counters);
  };

  const rankAvailableAlternatives = (
    target: CounterSummary,
    needExtensionCord = false,
  ): SuggestedAlternative[] => {
    return counters
      .filter(
        (c) =>
          c.id !== target.id &&
          c.availableBatteries > 0 &&
          (!needExtensionCord || c.availableExtensionCords > 0),
      )
      .sort((a, b) => {
        const sameBldgA = a.buildingCode === target.buildingCode ? 0 : 1;
        const sameBldgB = b.buildingCode === target.buildingCode ? 0 : 1;
        if (sameBldgA !== sameBldgB) {
          return sameBldgA - sameBldgB;
        }
        const floorDiffA = Math.abs(a.floorNumber - target.floorNumber);
        const floorDiffB = Math.abs(b.floorNumber - target.floorNumber);
        if (floorDiffA !== floorDiffB) {
          return floorDiffA - floorDiffB;
        }
        return a.id - b.id;
      })
      .map((candidate) => ({
        counterId: candidate.id,
        counterCode: candidate.code,
        buildingCode: candidate.buildingCode,
        floorNumber: candidate.floorNumber,
        availableBatteries: candidate.availableBatteries,
        availableExtensionCords: candidate.availableExtensionCords,
      }));
  };

  const computeNearestCounter = (target: CounterSummary) => {
    return rankAvailableAlternatives(target, false)[0] ?? null;
  };

  const formatCounters = (buildingCode?: string): CounterSummary[] => {
    return counters
      .filter((c) => !buildingCode || c.buildingCode.toUpperCase() === buildingCode.toUpperCase())
      .map((c) => ({
        ...c,
        spec: { ...c.spec },
        nearestAvailableCounter: c.availableBatteries === 0 ? computeNearestCounter(c) : null,
      }));
  };

  const toBuildingSummary = (building: InternalBuildingRecord): BuildingSummary => {
    const buildingRooms = rooms.filter((r) => r.info.buildingCode === building.code);
    const totalDesks = buildingRooms.reduce((sum, r) => sum + r.desks.length, 0);
    const availablePortsCount = buildingRooms.reduce(
      (sum, r) =>
        sum +
        r.desks.reduce((dSum, d) => dSum + resolveEffectiveDeskState(r.info.code, d).freePorts, 0),
      0,
    );
    const floorFunctions = (BUILDING_FLOORS_BY_CODE[building.code] ?? []).map((f) => ({ ...f }));
    const { id: _ignoredId, ...summary } = building;
    return {
      ...summary,
      viewOnly: !building.powerLinkEnabled,
      architecturalCueKeys: [...building.architecturalCueKeys],
      totalDesks,
      availablePortsCount,
      floorFunctions,
    };
  };

  const toAdminBuildingView = (building: InternalBuildingRecord): AdminBuildingView => {
    const buildingRooms = rooms.filter((r) => r.info.buildingCode === building.code);
    const totalDesks = buildingRooms.reduce((sum, r) => sum + r.desks.length, 0);
    const freePorts = buildingRooms.reduce(
      (sum, r) =>
        sum +
        r.desks.reduce((dSum, d) => dSum + resolveEffectiveDeskState(r.info.code, d).freePorts, 0),
      0,
    );
    const totalPorts = buildingRooms.reduce(
      (sum, r) => sum + r.desks.reduce((dSum, d) => dSum + d.totalPorts, 0),
      0,
    );
    return {
      id: building.id,
      code: building.code,
      nameVi: building.nameVi,
      nameEn: building.nameEn,
      nameJa: building.nameJa,
      zone: building.zone,
      powerLinkEnabled: building.powerLinkEnabled,
      floors: building.floors,
      totalDesks,
      freePorts,
      totalPorts,
      nearbyCountersCount: building.nearbyCountersCount,
      architecturalCues: building.architecturalCues,
      architecturalCueKeys: [...building.architecturalCueKeys],
    };
  };

  const toAdminUserView = (user: InternalAppUser): AdminUserView => ({
    id: user.id,
    username: user.username,
    role: toExternalRole(user.role),
    displayName: user.displayName,
    studentCode: user.studentCode,
    avatarUrl: user.avatarUrl,
    counterId: user.counterId,
    counterCode: user.counterCode,
    enabled: user.enabled,
    createdAt: user.createdAt,
  });

  const toAuthUserView = (user: InternalAppUser): AuthUserView => ({
    id: user.id,
    username: user.username,
    role: toExternalRole(user.role),
    displayName: user.displayName,
    studentCode: user.studentCode,
    email: user.email,
    avatarUrl: user.avatarUrl,
    counterId: user.counterId,
    counterCode: user.counterCode,
    authProvider: user.authProvider,
    mustSetPassword: user.mustSetPassword,
  });

  const findDeskWithRoom = (deskId: number): { room: InternalRoomRecord; desk: DeskNode } | null => {
    for (const room of rooms) {
      const desk = room.desks.find((item) => item.id === deskId);
      if (desk) {
        return { room, desk };
      }
    }
    return null;
  };

  const toAdminReportView = (report: InternalReportRecord): AdminReportView | null => {
    const target = findDeskWithRoom(report.deskId);
    if (!target) {
      return null;
    }
    return {
      id: report.id,
      deskId: report.deskId,
      deskCode: target.desk.deskCode,
      roomCode: target.room.info.code,
      buildingCode: target.room.info.buildingCode,
      studentCode: report.studentCode,
      reportedStatus: report.reportedStatus,
      currentDeskStatus: target.desk.status,
      deskHasOutlet: target.desk.hasOutlet,
      note: report.note,
      status: report.status,
      createdAt: report.createdAt,
      resolvedAt: report.resolvedAt,
      resolvedBy: report.resolvedBy,
      resolutionNote: report.resolutionNote,
    };
  };

  const toRoomSummary = (
    record: InternalRoomRecord,
    resolvedShiftCode?: ShiftCode,
    previewNextShift?: boolean,
  ): RoomSummary & { isEstimated: boolean } => {
    const bldg = buildings.find((b) => b.code === record.info.buildingCode);
    const viewOnly = Boolean(record.info.viewOnly) || !(bldg?.powerLinkEnabled ?? true);
    const effectiveDesks = viewOnly
      ? []
      : record.desks.map((desk) => resolveEffectiveDeskState(record.info.code, desk));
    const freePorts = viewOnly
      ? 0
      : effectiveDesks.reduce((sum, desk) => sum + desk.freePorts, 0);
    const availableDesks = viewOnly
      ? 0
      : effectiveDesks.filter((desk) => desk.freePorts > 0 && desk.status !== "MAINTENANCE").length;
    const outletSet = new Set<OutletType>();
    if (!viewOnly) {
      for (const desk of record.desks) {
        for (const outlet of desk.outletTypes) {
          outletSet.add(outlet);
        }
      }
    }
    return {
      ...record.info,
      isEstimated: record.info.isEstimated ?? false,
      viewOnly,
      sourceRef: record.info.sourceRef ?? null,
      hasCamera: roomCameras.has(record.info.code.toUpperCase()),
      totalDesks: viewOnly ? 0 : record.desks.length,
      availableDesks,
      freePorts,
      outletTypes: Array.from(outletSet),
      ...(resolvedShiftCode ? { resolvedShiftCode } : {}),
      ...(previewNextShift !== undefined ? { previewNextShift } : {}),
    };
  };

  const expireActiveHoldForStudent = (studentCode: string): boolean => {
    const active = holds.find((h) => h.studentCode === studentCode && h.status === "HELD");
    if (!active) {
      return false;
    }
    active.status = "EXPIRED";
    active.expiresAt = new Date(Date.now() - 1000).toISOString();
    const heldCounter = counters.find((c) => c.id === active.counterId);
    if (heldCounter) {
      heldCounter.availableBatteries = Math.min(
        heldCounter.totalBatteries,
        heldCounter.availableBatteries + 1,
      );
      if (active.needExtensionCord) {
        heldCounter.availableExtensionCords = Math.min(
          heldCounter.totalExtensionCords,
          heldCounter.availableExtensionCords + 1,
        );
      }
    }
    emitStudentLendingEvent({
      eventType: "HOLD_EXPIRED",
      studentCode: active.studentCode,
      holdId: active.holdId,
      loanId: null,
      counterCode: active.counterCode,
      batterySerial: null,
      occurredAt: new Date().toISOString(),
    });
    return true;
  };

  const tryConsumeBucket = (bucketKey: string, capacity: number): { ok: boolean; remaining: number; retryAfterSeconds: number } => {
    const now = Date.now();
    const existing = rateBuckets.get(bucketKey);
    let remaining: number;
    if (!existing) {
      remaining = capacity;
    } else {
      const lastRefillMs = existing.lastRefillMs ?? existing.resetAtMs;
      const elapsedMs = Math.max(0, now - lastRefillMs);
      const refilled = (elapsedMs / RATE_LIMIT_WINDOW_MS) * capacity;
      remaining = Math.min(capacity, existing.remaining + refilled);
    }

    if (remaining < 1) {
      const missing = 1 - remaining;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil(((missing * RATE_LIMIT_WINDOW_MS) / capacity) / 1000),
      );
      rateBuckets.set(bucketKey, { remaining, resetAtMs: now, lastRefillMs: now });
      return { ok: false, remaining: 0, retryAfterSeconds };
    }

    const nextRemaining = remaining - 1;
    rateBuckets.set(bucketKey, { remaining: nextRemaining, resetAtMs: now, lastRefillMs: now });
    return { ok: true, remaining: Math.floor(nextRemaining), retryAfterSeconds: 0 };
  };

  const sendRateLimited = (
    req: IncomingMessage,
    res: ServerResponse,
    locale: SupportedLocale,
    retryAfterSeconds: number,
  ) => {
    sendProblem(
      req,
      res,
      {
        status: 429,
        code: "RATE_LIMIT_EXCEEDED",
        title: "Too many requests",
        detail: localizedMessage(locale, {
          vi: "Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.",
          en: "Rate limit exceeded. Please retry after the cooldown window.",
          ja: "リクエスト回数が上限を超えました。しばらくしてから再試行してください。",
        }),
      },
      {
        "Retry-After": String(retryAfterSeconds),
        "X-RateLimit-Remaining": "0",
      },
    );
  };

  const consumeSingleRateLimit = (
    req: IncomingMessage,
    res: ServerResponse,
    bucketKey: string,
    locale: SupportedLocale,
    capacity: number,
  ): boolean => {
    const probe = tryConsumeBucket(bucketKey, capacity);
    if (!probe.ok) {
      sendRateLimited(req, res, locale, probe.retryAfterSeconds);
      return false;
    }
    res.setHeader("X-RateLimit-Remaining", String(probe.remaining));
    return true;
  };

  const rejectNullByteFields = (
    req: IncomingMessage,
    res: ServerResponse,
    fields: ReadonlyArray<readonly [string, unknown]>,
  ): boolean => {
    const violations: ValidationViolation[] = [];
    for (const [field, val] of fields) {
      if (typeof val === "string" && val.includes("\u0000")) {
        violations.push({ field, message: "must not contain NUL bytes" });
      }
    }
    if (violations.length === 0) {
      return false;
    }
    sendProblem(
      req,
      res,
      {
        status: 400,
        code: "VALIDATION_ERROR",
        title: "Request validation failed",
        detail: "Input must not contain NUL bytes.",
        violations,
      },
      { "Cache-Control": "no-store" },
    );
    return true;
  };

  const isStudentResourceMutationPath = (path: string): boolean =>
    /^\/api\/v1\/(?:student\/)?(?:desks|holds|loans)(?:\/|$)/.test(path);

  const issueAccessToken = (params: {
    userId?: number;
    subject: string;
    role: DbRole;
    ver: number;
    studentCode: string | null;
    counterCode: string | null;
    authMethod?: "student_session" | "account";
  }): { token: string; expiresAt: string; jti: string } => {
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + ACCESS_TOKEN_TTL_SECONDS;
    const jti = randomUUID();
    const claims: JwtClaims = {
      iss: JWT_ISSUER,
      sub: params.subject,
      iat,
      exp,
      jti,
      role: params.role,
      ver: params.ver,
      type: "access",
      am: params.authMethod ?? "account",
      ...(params.userId !== undefined ? { uid: params.userId } : {}),
      studentCode: params.studentCode,
      counterCode: params.counterCode,
    };
    return {
      token: signHs256Jwt(claims, jwtSecret),
      expiresAt: new Date(exp * 1000).toISOString(),
      jti,
    };
  };

  const issueRefreshToken = (params: {
    userId?: number;
    familyId?: string;
    subject: string;
    role: DbRole;
    ver: number;
    displayName: string;
    studentCode: string | null;
    counterCode: string | null;
  }): { refreshToken: string; jti: string; familyId: string } => {
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + REFRESH_TOKEN_TTL_SECONDS;
    const jti = randomUUID();
    const familyId = params.familyId ?? randomUUID();
    const claims: JwtClaims = {
      iss: JWT_ISSUER,
      sub: params.subject,
      iat,
      exp,
      jti,
      role: params.role,
      ver: params.ver,
      type: "refresh",
      ...(params.userId !== undefined ? { uid: params.userId } : {}),
    };
    refreshTokens.set(jti, {
      jti,
      familyId,
      ...(params.userId !== undefined ? { userId: params.userId } : {}),
      subject: params.subject,
      role: params.role,
      displayName: params.displayName,
      studentCode: params.studentCode,
      counterCode: params.counterCode,
      tokenVersion: params.ver,
      expiresAtMs: exp * 1000,
      revoked: false,
    });
    return {
      refreshToken: signHs256Jwt(claims, jwtSecret),
      jti,
      familyId,
    };
  };

  const revokeRefreshFamily = (familyId: string): void => {
    for (const rec of refreshTokens.values()) {
      if (rec.familyId === familyId) {
        rec.revoked = true;
        revokedJtis.add(rec.jti);
      }
    }
  };

  const revokeAllRefreshTokensForUser = (userId: number | undefined, username: string): void => {
    for (const rec of refreshTokens.values()) {
      if ((userId !== undefined && rec.userId === userId) || rec.subject === username) {
        rec.revoked = true;
        revokedJtis.add(rec.jti);
      }
    }
  };

  const resolveRawTokenEntry = (req: IncomingMessage): VerifiedTokenContext | null => {
    const rawToken = extractRawToken(req);
    if (!rawToken) {
      return null;
    }
    const claims = verifyHs256Jwt(rawToken, jwtSecret);
    if (!claims || claims.type !== "access" || revokedJtis.has(claims.jti)) {
      return null;
    }
    const dbRole = normalizeDbRole(claims.role);
    if (!dbRole) {
      return null;
    }
    const dbUser = appUsers.find((u) =>
      claims.uid !== undefined ? u.id === claims.uid : u.username === claims.sub,
    );
    if (dbUser) {
      if (
        !dbUser.enabled ||
        dbUser.role !== dbRole ||
        dbUser.tokenVersion !== claims.ver ||
        (dbUser.counterCode ?? null) !== (claims.counterCode ?? null) ||
        (dbUser.studentCode ?? null) !== (claims.studentCode ?? null)
      ) {
        return null;
      }
      return {
        userId: dbUser.id,
        subject: dbUser.username,
        role: dbUser.role,
        displayName: dbUser.displayName,
        studentCode: dbUser.studentCode,
        counterCode: dbUser.counterCode,
        authMethod: claims.am === "student_session" ? "student_session" : "account",
        jti: claims.jti,
        ver: claims.ver,
        type: "access",
        expiresAtMs: claims.exp * 1000,
      };
    }
    if (claims.uid !== undefined) {
      return null;
    }
    return {
      subject: claims.sub,
      role: dbRole,
      displayName: claims.sub,
      studentCode: claims.studentCode ?? (dbRole === "ROLE_STUDENT" ? claims.sub : null),
      counterCode: claims.counterCode ?? null,
      authMethod: claims.am === "student_session" ? "student_session" : "account",
      jti: claims.jti,
      ver: claims.ver,
      type: "access",
      expiresAtMs: claims.exp * 1000,
    };
  };

  const consumeMutationRateLimit = (
    req: IncomingMessage,
    res: ServerResponse,
    clientIp: string,
    locale: SupportedLocale,
  ): boolean => {
    const entry = resolveRawTokenEntry(req);

    if (entry && (entry.role === "ROLE_STAFF" || entry.role === "ROLE_ADMIN")) {
      const usrProbe = tryConsumeBucket(
        `STAFF_WRITE:usr:${entry.subject}`,
        STAFF_RATE_LIMIT_CAPACITY,
      );
      if (!usrProbe.ok) {
        sendRateLimited(req, res, locale, usrProbe.retryAfterSeconds);
        return false;
      }
      const ipProbe = tryConsumeBucket(
        `STAFF_WRITE:ip:${clientIp}`,
        STAFF_RATE_LIMIT_CAPACITY,
      );
      if (!ipProbe.ok) {
        sendRateLimited(req, res, locale, ipProbe.retryAfterSeconds);
        return false;
      }
      res.setHeader(
        "X-RateLimit-Remaining",
        String(Math.min(usrProbe.remaining, ipProbe.remaining)),
      );
      return true;
    }

    let remaining = Number.MAX_SAFE_INTEGER;
    if (entry && entry.role === "ROLE_STUDENT") {
      const stuCode = entry.studentCode ?? entry.subject;
      if (STUDENT_CODE_REGEX.test(stuCode)) {
        const stuProbe = tryConsumeBucket(`WRITE:stu:${stuCode}`, RATE_LIMIT_CAPACITY);
        if (!stuProbe.ok) {
          sendRateLimited(req, res, locale, stuProbe.retryAfterSeconds);
          return false;
        }
        remaining = Math.min(remaining, stuProbe.remaining);
      }
    }

    const ipProbe = tryConsumeBucket(`WRITE_IP:ip:${clientIp}`, IP_WRITE_RATE_LIMIT_CAPACITY);
    if (!ipProbe.ok) {
      sendRateLimited(req, res, locale, ipProbe.retryAfterSeconds);
      return false;
    }
    remaining = Math.min(remaining, ipProbe.remaining);
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    return true;
  };

  const sendUnauthorized = (
    req: IncomingMessage,
    res: ServerResponse,
    locale: SupportedLocale,
    code: "UNAUTHORIZED_STAFF" | "INVALID_CREDENTIALS" = "UNAUTHORIZED_STAFF",
  ) => {
    sendProblem(
      req,
      res,
      {
        status: 401,
        code,
        title: "Authentication required",
        detail: localizedMessage(locale, {
          vi: "Yêu cầu xác thực hợp lệ.",
          en: "Valid authentication credentials are required.",
          ja: "有効な認証情報が必要です。",
        }),
      },
      { "Cache-Control": "no-store" },
    );
  };

  const sendForbidden = (
    req: IncomingMessage,
    res: ServerResponse,
    locale: SupportedLocale,
    detail: string,
  ) => {
    sendProblem(
      req,
      res,
      {
        status: 403,
        code: "FORBIDDEN_STUDENT_SCOPE",
        title: "Forbidden",
        detail: localizedMessage(locale, {
          vi: detail,
          en: detail,
          ja: detail,
        }),
      },
      { "Cache-Control": "no-store" },
    );
  };

  const requireStudentOrAdmin = (
    req: IncomingMessage,
    res: ServerResponse,
    locale: SupportedLocale,
  ): VerifiedTokenContext | null => {
    const entry = resolveRawTokenEntry(req);
    if (!entry) {
      sendUnauthorized(req, res, locale);
      return null;
    }
    if (entry.role !== "ROLE_STUDENT" && entry.role !== "ROLE_ADMIN") {
      sendForbidden(req, res, locale, "Staff credentials cannot be used to act on student routes.");
      return null;
    }
    const reqMethod = (req.method ?? "GET").toUpperCase();
    const reqPathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    if (
      reqMethod !== "GET" &&
      reqMethod !== "HEAD" &&
      reqMethod !== "OPTIONS" &&
      isStudentResourceMutationPath(reqPathname)
    ) {
      const dbUser = appUsers.find((u) =>
        entry.userId !== undefined ? u.id === entry.userId : u.username === entry.subject,
      );
      if (dbUser?.mustSetPassword) {
        sendForbidden(
          req,
          res,
          locale,
          "Password setup is required before performing student resource mutations.",
        );
        return null;
      }
    }
    return entry;
  };

  const resolveScopedCounterId = (
    staff: VerifiedTokenContext,
    requestedCounterId: number | undefined,
    req: IncomingMessage,
    res: ServerResponse,
    locale: SupportedLocale,
  ): { ok: true; counterId: number | undefined } | { ok: false } => {
    if (staff.role === "ROLE_ADMIN") {
      return { ok: true, counterId: requestedCounterId };
    }
    const assigned = counters.find((c) => c.code === staff.counterCode);
    if (!assigned) {
      sendProblem(
        req,
        res,
        {
          status: 403,
          code: "FORBIDDEN_COUNTER_SCOPE",
          title: "Forbidden counter scope",
          detail: localizedMessage(locale, {
            vi: "Tài khoản nhân viên chưa được phân công quầy trực.",
            en: "Staff account has no assigned counter.",
            ja: "スタッフアカウントにカウンターが割り当てられていません。",
          }),
        },
        { "Cache-Control": "no-store" },
      );
      return { ok: false };
    }
    if (requestedCounterId !== undefined && requestedCounterId !== assigned.id) {
      sendProblem(
        req,
        res,
        {
          status: 403,
          code: "FORBIDDEN_COUNTER_SCOPE",
          title: "Forbidden counter scope",
          detail: localizedMessage(locale, {
            vi: `Quầy trực ${assigned.code} không có quyền thao tác với quầy counterId=${requestedCounterId}.`,
            en: `Staff counter scope ${assigned.code} forbids accessing counterId=${requestedCounterId}.`,
            ja: `担当カウンター ${assigned.code} の範囲では counterId=${requestedCounterId} を操作できません。`,
          }),
        },
        { "Cache-Control": "no-store" },
      );
      return { ok: false };
    }
    return { ok: true, counterId: assigned.id };
  };

  const syncCounterAvailableFromUnits = (counter: CounterSummary): void => {
    const units = batteryUnitsByCounter.get(counter.id);
    if (!units) {
      return;
    }
    const nowMs = Date.now();
    const activeHeldCount = holds.filter(
      (h) => h.counterId === counter.id && h.status === "HELD" && Date.parse(h.expiresAt) > nowMs,
    ).length;
    counter.totalBatteries = units.length;
    counter.availableBatteries = Math.max(
      0,
      units.filter((u) => u.status === "AVAILABLE").length - activeHeldCount,
    );
  };

  const resolveStudentScope = (
    entry: VerifiedTokenContext,
    req: IncomingMessage,
    res: ServerResponse,
    locale: SupportedLocale,
    targetStudentCode: string | null,
  ): string | null => {
    const headerRaw = req.headers["x-student-code"];
    const headerCode =
      typeof headerRaw === "string" && headerRaw.trim().length > 0 ? headerRaw.trim() : null;

    if (entry.role === "ROLE_ADMIN") {
      if (targetStudentCode !== null) {
        if (!STUDENT_CODE_REGEX.test(targetStudentCode)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid studentCode",
            detail: "studentCode must match HUST student code format.",
            violations: [{ field: "studentCode", message: "must match HUST student code format" }],
          });
          return null;
        }
        if (headerCode !== null) {
          if (!STUDENT_CODE_REGEX.test(headerCode)) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Malformed X-Student-Code header",
              detail: "Malformed X-Student-Code header.",
              violations: [
                { field: "X-Student-Code", message: "must match HUST student code format" },
              ],
            });
            return null;
          }
          if (headerCode !== targetStudentCode) {
            sendForbidden(
              req,
              res,
              locale,
              "X-Student-Code header does not match target studentCode.",
            );
            return null;
          }
        }
        return targetStudentCode;
      }
      if (headerCode !== null) {
        if (!STUDENT_CODE_REGEX.test(headerCode)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Malformed X-Student-Code header",
            detail: "Malformed X-Student-Code header.",
            violations: [
              { field: "X-Student-Code", message: "must match HUST student code format" },
            ],
          });
          return null;
        }
        return headerCode;
      }
      return STUDENT_CODE_REGEX.test(entry.subject) ? entry.subject : "ADMIN_PROXY";
    }

    const tokenCode = entry.studentCode ?? entry.subject;
    if (headerCode !== null) {
      if (!STUDENT_CODE_REGEX.test(headerCode)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Malformed X-Student-Code header",
          detail: "Malformed X-Student-Code header.",
          violations: [{ field: "X-Student-Code", message: "must match HUST student code format" }],
        });
        return null;
      }
      if (headerCode !== tokenCode) {
        sendForbidden(
          req,
          res,
          locale,
          "X-Student-Code header does not match authenticated student token.",
        );
        return null;
      }
    }
    if (targetStudentCode !== null) {
      if (!STUDENT_CODE_REGEX.test(targetStudentCode)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid studentCode",
          detail: "Invalid studentCode.",
          violations: [{ field: "studentCode", message: "must match HUST student code format" }],
        });
        return null;
      }
      if (targetStudentCode !== tokenCode) {
        sendForbidden(
          req,
          res,
          locale,
          "Requested studentCode does not match caller student identity.",
        );
        return null;
      }
    }
    return tokenCode;
  };

  const requireStaffOrAdmin = (
    req: IncomingMessage,
    res: ServerResponse,
    locale: SupportedLocale,
  ): VerifiedTokenContext | null => {
    const entry = resolveRawTokenEntry(req);
    if (!entry) {
      sendUnauthorized(req, res, locale);
      return null;
    }
    if (entry.role !== "ROLE_STAFF" && entry.role !== "ROLE_ADMIN") {
      sendForbidden(req, res, locale, "Token lacks ROLE_STAFF or ROLE_ADMIN authority.");
      return null;
    }
    return entry;
  };

  const requireAdmin = (
    req: IncomingMessage,
    res: ServerResponse,
    locale: SupportedLocale,
  ): VerifiedTokenContext | null => {
    const entry = resolveRawTokenEntry(req);
    if (!entry) {
      sendUnauthorized(req, res, locale);
      return null;
    }
    if (entry.role !== "ROLE_ADMIN") {
      sendForbidden(req, res, locale, "Token lacks ROLE_ADMIN authority.");
      return null;
    }
    return entry;
  };

  const buildSessionCookieHeader = (tokenValue: string, maxAgeSeconds: number): string => {
    return `${SESSION_COOKIE_NAME}=${tokenValue}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax`;
  };

  const buildRefreshCookieHeader = (tokenValue: string, maxAgeSeconds: number): string => {
    return `${REFRESH_COOKIE_NAME}=${tokenValue}; Path=/api/v1/auth; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax`;
  };

  const buildAuthCookiePair = (accessJwt: string, refreshJwt: string): string[] => [
    buildSessionCookieHeader(accessJwt, ACCESS_TOKEN_TTL_SECONDS),
    buildRefreshCookieHeader(refreshJwt, REFRESH_TOKEN_TTL_SECONDS),
  ];

  const buildClearAuthCookies = (): string[] => [
    buildSessionCookieHeader("", 0),
    buildRefreshCookieHeader("", 0),
  ];

  const issueUserAuthResponse = (
    req: IncomingMessage,
    res: ServerResponse,
    status: number,
    user: InternalAppUser,
    familyId?: string,
  ): void => {
    const access = issueAccessToken({
      userId: user.id,
      subject: user.username,
      role: user.role,
      ver: user.tokenVersion,
      studentCode: user.studentCode,
      counterCode: user.counterCode,
    });
    const refresh = issueRefreshToken({
      userId: user.id,
      ...(familyId ? { familyId } : {}),
      subject: user.username,
      role: user.role,
      ver: user.tokenVersion,
      displayName: user.displayName,
      studentCode: user.studentCode,
      counterCode: user.counterCode,
    });
    sendJson(
      req,
      res,
      status,
      {
        token: access.token,
        expiresAt: access.expiresAt,
        user: toAuthUserView(user),
      },
      {
        "Cache-Control": "no-store",
        "Set-Cookie": buildAuthCookiePair(access.token, refresh.refreshToken),
      },
    );
  };

  const buildGuidance = (
    requestedQuery: string,
    queriedCode: string,
    landmark: InternalBuildingRecord,
  ): { guidance: ContextualLandmarkGuidance; nearestActive: InternalBuildingRecord } | null => {
    const activeCandidates = buildings.filter((b) => b.powerLinkEnabled);
    if (activeCandidates.length === 0) {
      return null;
    }
    activeCandidates.sort((a, b) => {
      const distA = distanceMeters(landmark.mapX, landmark.mapZ, a.mapX, a.mapZ);
      const distB = distanceMeters(landmark.mapX, landmark.mapZ, b.mapX, b.mapZ);
      if (distA !== distB) {
        return distA - distB;
      }
      return a.id - b.id;
    });
    const nearestActive = activeCandidates[0];
    if (!nearestActive) {
      return null;
    }
    const dist = distanceMeters(landmark.mapX, landmark.mapZ, nearestActive.mapX, nearestActive.mapZ);
    const walkMin = estimatedWalkMinutes(dist);
    const messageVi = `Tòa ${landmark.code} là mốc khuôn viên tham khảo. Tòa Hust Power gần nhất là ${nearestActive.code} (${nearestActive.nameVi}, cách ${dist.toFixed(1)} m, ~${walkMin} phút đi bộ).`;
    const messageEn = `Building ${landmark.code} is a campus landmark. Nearest Hust Power building is ${nearestActive.code} (${nearestActive.nameEn}, ~${dist.toFixed(1)} m, ${walkMin} min walk).`;
    const messageJa = `${landmark.code}棟は案内ランドマークです。最寄りのHust Power対応棟は${nearestActive.code}（${nearestActive.nameJa}、約${dist.toFixed(1)} m・徒歩約${walkMin}分）です。`;

    return {
      nearestActive,
      guidance: {
        queriedCode,
        buildingCode: landmark.code,
        nearestActiveBuildingCode: nearestActive.code,
        distanceMeters: dist,
        walkMinutes: walkMin,
        messageVi,
        messageEn,
        messageJa,
        requestedQuery,
        normalizedCode: queriedCode,
        landmarkBuildingCode: landmark.code,
        landmarkNameVi: landmark.nameVi,
        landmarkNameEn: landmark.nameEn,
        landmarkNameJa: landmark.nameJa,
        guidanceVi: messageVi,
        guidanceEn: messageEn,
        guidanceJa: messageJa,
      },
    };
  };

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = (req.method ?? "GET").toUpperCase();
    const rawRequestUrl = req.url ?? "/";
    const parsedUrl = new URL(rawRequestUrl, "http://127.0.0.1");
    const pathname = parsedUrl.pathname;
    const locale = parseLocale(req.headers["accept-language"]);
    const clientIp = req.socket.remoteAddress ?? "127.0.0.1";
    recordedRequests.push({
      method,
      pathname,
      host: typeof req.headers.host === "string" ? req.headers.host : null,
    });

    const contentLengthHeader = Number.parseInt(String(req.headers["content-length"] ?? "0"), 10);
    const maxAllowedContentBytes =
      pathname === "/api/v1/auth/me/avatar" ? MAX_MULTIPART_BODY_BYTES : MAX_REQUEST_BODY_BYTES;
    if (Number.isFinite(contentLengthHeader) && contentLengthHeader > maxAllowedContentBytes) {
      sendProblem(req, res, {
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
        title: "Payload Too Large",
        detail: "Request payload exceeds the maximum allowed size.",
      });
      return;
    }

    if (/(%5c|\\|%00)/i.test(rawRequestUrl)) {
      sendProblem(req, res, {
        status: 400,
        code: "VALIDATION_ERROR",
        title: "Bad Request",
        detail: "The request URI contains disallowed characters.",
      });
      return;
    }

    if (method === "TRACE") {
      sendProblem(
        req,
        res,
        {
          status: 405,
          code: "METHOD_NOT_ALLOWED",
          title: "Method not allowed",
          detail: localizedMessage(locale, {
            vi: "Phương thức HTTP không hợp lệ cho đường dẫn này.",
            en: "The HTTP method is not supported for this endpoint.",
            ja: "このエンドポイントでは指定されたHTTPメソッドはサポートされていません。",
          }),
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (pathname === "/error") {
      sendUnauthorized(req, res, locale);
      return;
    }

    if (method === "OPTIONS" && pathname.startsWith("/api/")) {
      const allowedOrigin = getCorsOrigin(req);
      if (!allowedOrigin) {
        sendRaw(
          req,
          res,
          403,
          "text/plain; charset=utf-8",
          "Invalid CORS request",
          { "Cache-Control": "no-store", Vary: "Origin" },
          false,
        );
        return;
      }
      res.writeHead(204, {
        ...OWASP_HEADERS,
        "Access-Control-Allow-Origin": allowedOrigin,
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers":
          "Content-Type, Authorization, X-Student-Code, Accept-Language, If-None-Match",
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Expose-Headers": "ETag, Retry-After, X-RateLimit-Remaining",
        "Access-Control-Max-Age": "3600",
        Vary: "Origin",
      });
      res.end();
      return;
    }

    if (method === "GET" && pathname === "/api/health") {
      sendJson(req, res, 200, {
        status: "UP",
        service: "hust-power-backend",
        database: { status: "UP", engine: "PostgreSQL", version: "18.7" },
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (method === "GET" && pathname === "/actuator/health") {
      sendJson(req, res, 200, {
        status: "UP",
        components: {
          db: { status: "UP" },
          diskSpace: { status: "UP" },
        },
      });
      return;
    }

    // Apply RateLimitFilter parity for GET/HEAD API reads and non-auth API mutations.
    if (pathname.startsWith("/api/") && !pathname.startsWith("/api/v1/ai/")) {
      if (
        pathname.startsWith("/api/v1/auth/") &&
        !(pathname === "/api/v1/auth/me" && method === "GET") &&
        !(pathname === "/api/v1/auth/session" && method === "GET") &&
        pathname !== "/api/v1/auth/providers"
      ) {
        const isPasswordReset =
          pathname === "/api/v1/auth/forgot-password" ||
          pathname === "/api/v1/auth/reset-password";
        const isStaffLogin = pathname === "/api/v1/auth/staff-login";
        const isChangePassword = pathname === "/api/v1/auth/change-password";
        const isProfileWrite =
          pathname === "/api/v1/auth/me" || pathname === "/api/v1/auth/me/avatar";
        const bucket = isPasswordReset
          ? `PASSWORD_RESET:ip:${clientIp}`
          : isStaffLogin
            ? `STAFF_LOGIN:ip:${clientIp}`
            : isChangePassword
              ? `CHANGE_PASSWORD:ip:${clientIp}`
              : isProfileWrite
                ? `PROFILE_WRITE:ip:${clientIp}`
                : `AUTH:ip:${clientIp}`;
        const cap = isPasswordReset
          ? PASSWORD_RESET_RATE_LIMIT_CAPACITY
          : isStaffLogin
            ? STAFF_LOGIN_CAPACITY
            : isChangePassword
              ? CHANGE_PASSWORD_RATE_LIMIT_CAPACITY
              : isProfileWrite
                ? PROFILE_WRITE_RATE_LIMIT_CAPACITY
                : AUTH_RATE_LIMIT_CAPACITY;
        if (!consumeSingleRateLimit(req, res, bucket, locale, cap)) {
          return;
        }
      } else if (method === "GET" && pathname === "/api/v1/staff/loans/lookup") {
        const entry = resolveRawTokenEntry(req);
        const bucket =
          entry && (entry.role === "ROLE_STAFF" || entry.role === "ROLE_ADMIN")
            ? `STAFF_LOOKUP:usr:${entry.subject}`
            : `STAFF_LOOKUP:ip:${clientIp}`;
        if (!consumeSingleRateLimit(req, res, bucket, locale, STAFF_LOOKUP_RATE_LIMIT_CAPACITY)) {
          return;
        }
      } else if (method === "GET" && /^\/api\/v1\/rooms\/[^/]+\/events$/.test(pathname)) {
        // Room SSE endpoint enforces connection limits inside its dedicated room-scoped broker.
      } else if (method === "GET" || method === "HEAD") {
        if (!consumeSingleRateLimit(req, res, `READ:ip:${clientIp}`, locale, READ_RATE_LIMIT_CAPACITY)) {
          return;
        }
      } else if (method !== "OPTIONS") {
        if (!consumeMutationRateLimit(req, res, clientIp, locale)) {
          return;
        }
      }
    }

    if (method === "POST" && pathname === "/api/v1/auth/login") {
      if (!isJsonContentType(req)) {
        sendProblem(req, res, {
          status: 415,
          code: "UNSUPPORTED_MEDIA_TYPE",
          title: "Unsupported media type",
          detail: "Please send application/json.",
        });
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
          violations: [{ field: "body", message: "must be valid JSON" }],
        });
        return;
      }
      if (isRecord(body)) {
        if (
          rejectNullByteFields(req, res, [
            ["username", body["username"]],
            ["password", body["password"]],
          ])
        ) {
          return;
        }
      }
      const username = isRecord(body) && typeof body["username"] === "string" ? body["username"].trim() : "";
      const password = isRecord(body) && typeof body["password"] === "string" ? body["password"] : "";
      const violations: ValidationViolation[] = [];
      if (username.length === 0) {
        violations.push({ field: "username", message: "must not be blank" });
      } else if (username.length > 254) {
        violations.push({ field: "username", message: "size must be between 0 and 254" });
      }
      if (password.trim().length === 0) {
        violations.push({ field: "password", message: "must not be blank" });
      }
      if (violations.length > 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Request validation failed",
          detail: "Username and password are required.",
          violations,
        });
        return;
      }
      const user = resolveLoginUser(appUsers, username);
      if (!user || !user.enabled || !user.password || user.password !== password) {
        sendProblem(
          req,
          res,
          {
            status: 401,
            code: "INVALID_CREDENTIALS",
            title: "Invalid credentials",
            detail: localizedMessage(locale, {
              vi: "Tên đăng nhập hoặc mật khẩu không đúng.",
              en: "Invalid username or password.",
              ja: "ユーザー名またはパスワードが正しくありません。",
            }),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      if (user.role === "ROLE_STUDENT" && !user.emailVerified) {
        sendProblem(
          req,
          res,
          {
            status: 403,
            code: "EMAIL_NOT_VERIFIED",
            title: "Email not verified",
            detail: localizedMessage(locale, {
              vi: "Vui lòng xác minh email trường trước khi đăng nhập.",
              en: "Email address must be verified before signing in.",
              ja: "ログイン前に学校メールアドレスを確認してください。",
            }),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      issueUserAuthResponse(req, res, 200, user);
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/register") {
      if (!isJsonContentType(req)) {
        sendProblem(req, res, {
          status: 415,
          code: "UNSUPPORTED_MEDIA_TYPE",
          title: "Unsupported media type",
          detail: "Please send application/json.",
        });
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
          violations: [{ field: "body", message: "must be valid JSON" }],
        });
        return;
      }
      if (!isRecord(body)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Request body must be a JSON object.",
        });
        return;
      }

      if (
        rejectNullByteFields(req, res, [
          ["username", body["username"]],
          ["studentCode", body["studentCode"]],
          ["displayName", body["displayName"]],
          ["email", body["email"]],
          ["password", body["password"]],
        ])
      ) {
        return;
      }

      const rawUsername = typeof body["username"] === "string" ? body["username"].trim() : "";
      const rawStudentCode = typeof body["studentCode"] === "string" ? body["studentCode"].trim() : "";
      const displayName = typeof body["displayName"] === "string" ? body["displayName"].trim() : "";
      const rawEmail = typeof body["email"] === "string" ? body["email"].trim().toLowerCase() : "";
      const password = typeof body["password"] === "string" ? body["password"] : "";

      const resolvedStudentCode = rawStudentCode || rawUsername;
      const resolvedUsername = rawUsername || rawStudentCode;

      const violations: ValidationViolation[] = [];
      if (rawUsername.length > 0 && rawStudentCode.length > 0 && rawUsername !== rawStudentCode) {
        violations.push({ field: "studentCode", message: "must match username" });
      }
      if (!resolvedUsername || !USERNAME_REGEX.test(resolvedUsername)) {
        violations.push({ field: "username", message: "must be 3-64 safe chars" });
      }
      if (!resolvedStudentCode || !HUST_STUDENT_CODE_REGEX.test(resolvedStudentCode)) {
        violations.push({ field: "studentCode", message: "must match 8-digit HUST student code format" });
      }
      if (displayName.length < 2 || displayName.length > 120) {
        violations.push({ field: "displayName", message: "must be 2-120 characters" });
      }
      if (password.trim().length === 0 || password.length < 8 || password.length > 100) {
        violations.push({ field: "password", message: "must be 8-100 non-blank characters" });
      }
      if (rawEmail.length === 0 || !EMAIL_REGEX.test(rawEmail) || rawEmail.length > 160) {
        violations.push({ field: "email", message: "must be a valid HUST email address" });
      }

      if (violations.length > 0) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Registration payload failed validation.",
            violations,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      if (Buffer.byteLength(password, "utf8") > 72) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "PASSWORD_TOO_WEAK",
            title: "Password too weak",
            detail: localizedMessage(locale, {
              vi: "Mật khẩu không được vượt quá 72 byte UTF-8.",
              en: "Password must not exceed 72 UTF-8 bytes.",
              ja: "パスワードは72 UTF-8バイト以内で入力してください。",
            }),
            violations: [{ field: "password", message: "must not exceed 72 UTF-8 bytes" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      if (isWeakPassword(password, resolvedUsername, resolvedStudentCode)) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "PASSWORD_TOO_WEAK",
            title: "Password too weak",
            detail: localizedMessage(locale, {
              vi: "Mật khẩu quá yếu hoặc chứa mã số sinh viên.",
              en: "Password is too weak or contains your username/student code.",
              ja: "パスワードが脆弱すぎるか、学籍番号またはユーザー名を含んでいます。",
            }),
            violations: [{ field: "password", message: "password is too weak" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      if (!isAllowedHustEmail(rawEmail)) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "INVALID_HUST_EMAIL_DOMAIN",
            title: "Invalid HUST email domain",
            detail: localizedMessage(locale, {
              vi: "Chỉ chấp nhận email sinh viên HUST hợp lệ.",
              en: "Only allowed HUST student email domains are accepted.",
              ja: "許可されたHUST学生メールアドレスのみ登録できます。",
            }),
            violations: [{ field: "email", message: "must use an allowed HUST student email domain" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      if (!isEmailLocalPartMatchingStudentCode(rawEmail, resolvedStudentCode)) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "EMAIL_STUDENT_CODE_MISMATCH",
            title: "Email does not match student code",
            detail: localizedMessage(locale, {
              vi: "Phần tên email HUST phải khớp với mã số sinh viên đã nhập.",
              en: "The HUST email address must contain your student code.",
              ja: "大学メールアドレスのローカル部には学籍番号を含める必要があります。",
            }),
            violations: [{ field: "email", message: "must match the entered student code" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      const uniformRegisterMessage = localizedMessage(locale, {
        vi: "Nếu đây là tài khoản mới, vui lòng kiểm tra email trường để xác minh trước khi đăng nhập.",
        en: "If this is a new account, check your school email to verify it before signing in.",
        ja: "新規アカウントの場合は、サインイン前に大学メールを確認して認証を完了してください。",
      });

      const nowMs = Date.now();
      const matchingUsers = appUsers.filter(
        (u) =>
          u.username.toLowerCase() === resolvedUsername.toLowerCase() ||
          (u.studentCode !== null && u.studentCode.toLowerCase() === resolvedStudentCode.toLowerCase()) ||
          (u.email !== null && u.email.toLowerCase() === rawEmail),
      );
      if (matchingUsers.length > 0) {
        const hasVerifiedOrPrivileged = matchingUsers.some(
          (u) => u.emailVerified || u.role !== "ROLE_STUDENT",
        );
        const matchingIds = new Set(matchingUsers.map((u) => u.id));
        const hasActiveToken = emailVerificationTokens.some(
          (t) => matchingIds.has(t.userId) && t.usedAtMs === null && t.expiresAtMs > nowMs,
        );
        if (hasVerifiedOrPrivileged || hasActiveToken) {
          sendJson(
            req,
            res,
            201,
            {
              pendingVerification: true,
              studentCode: resolvedStudentCode,
              emailMasked: maskEmail(rawEmail),
              deliveryMode: mailMode,
              sandboxPreviewToken: null,
              expiresInHours: EMAIL_VERIFICATION_TTL_HOURS,
              message: uniformRegisterMessage,
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
        appUsers = appUsers.filter((u) => !matchingIds.has(u.id));
        emailVerificationTokens = emailVerificationTokens.filter((t) => !matchingIds.has(t.userId));
      }

      const newUser: InternalAppUser = {
        id: nextUserId++,
        username: resolvedUsername,
        password,
        role: "ROLE_STUDENT",
        displayName,
        studentCode: resolvedStudentCode,
        email: rawEmail,
        avatarUrl: null,
        avatarPublicId: null,
        counterId: null,
        counterCode: null,
        authProvider: "LOCAL",
        mustSetPassword: false,
        emailVerified: false,
        emailVerifiedAt: null,
        tokenVersion: 1,
        enabled: true,
        createdAt: new Date(nowMs).toISOString(),
      };
      appUsers.push(newUser);
      const rawVerifyToken = `verify_${randomBytes(18).toString("hex")}`;
      emailVerificationTokens.push({
        id: nextEmailVerificationId++,
        userId: newUser.id,
        tokenHash: createHash("sha256").update(rawVerifyToken).digest("hex"),
        expiresAtMs: nowMs + EMAIL_VERIFICATION_TTL_HOURS * 3600 * 1000,
        usedAtMs: null,
      });

      sendJson(
        req,
        res,
        201,
        {
          pendingVerification: true,
          studentCode: resolvedStudentCode,
          emailMasked: maskEmail(rawEmail),
          deliveryMode: mailMode,
          sandboxPreviewToken: mailMode === "sandbox" ? rawVerifyToken : null,
          expiresInHours: EMAIL_VERIFICATION_TTL_HOURS,
          message: uniformRegisterMessage,
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/verify-email") {
      if (!isJsonContentType(req)) {
        sendProblem(req, res, {
          status: 415,
          code: "UNSUPPORTED_MEDIA_TYPE",
          title: "Unsupported media type",
          detail: "Please send application/json.",
        });
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
          violations: [{ field: "body", message: "must be valid JSON" }],
        });
        return;
      }
      if (!isRecord(body) || rejectNullByteFields(req, res, [["token", body["token"]]])) {
        if (!isRecord(body)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Request body must be a JSON object.",
          });
        }
        return;
      }
      const token = typeof body["token"] === "string" ? body["token"].trim() : "";
      if (!token || token.length > 256) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Verification token is required.",
            violations: [{ field: "token", message: "must not be blank" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      const nowMs = Date.now();
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const record = emailVerificationTokens.find(
        (t) => t.tokenHash === tokenHash && t.usedAtMs === null && t.expiresAtMs > nowMs,
      );
      const targetUser = record ? appUsers.find((u) => u.id === record.userId && u.enabled) : undefined;
      if (!record || !targetUser) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "EMAIL_VERIFICATION_INVALID",
            title: "Invalid verification token",
            detail: localizedMessage(locale, {
              vi: "Liên kết xác minh email không hợp lệ hoặc đã hết hạn.",
              en: "Email verification token is invalid, already used, or expired.",
              ja: "メール認証トークンが無効または期限切れです。",
            }),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      record.usedAtMs = nowMs;
      for (const rec of emailVerificationTokens) {
        if (rec.userId === targetUser.id && rec.usedAtMs === null) {
          rec.usedAtMs = nowMs;
        }
      }
      targetUser.emailVerified = true;
      targetUser.emailVerifiedAt = new Date(nowMs).toISOString();
      sendJson(
        req,
        res,
        200,
        {
          verified: true,
          message: localizedMessage(locale, {
            vi: "Xác minh email thành công. Bạn có thể đăng nhập ngay.",
            en: "Email verified successfully. You can now sign in.",
            ja: "メール認証が完了しました。ログインできます。",
          }),
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/resend-verification") {
      if (!isJsonContentType(req)) {
        sendProblem(req, res, {
          status: 415,
          code: "UNSUPPORTED_MEDIA_TYPE",
          title: "Unsupported media type",
          detail: "Please send application/json.",
        });
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
        });
        return;
      }
      if (!isRecord(body) || rejectNullByteFields(req, res, [["identifier", body["identifier"]]])) {
        if (!isRecord(body)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Request body must be a JSON object.",
          });
        }
        return;
      }
      const identifier = typeof body["identifier"] === "string" ? body["identifier"].trim() : "";
      if (!identifier || identifier.length > 254) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Identifier is required.",
            violations: [{ field: "identifier", message: "must not be blank" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      if (
        !consumeSingleRateLimit(
          req,
          res,
          `RESEND_VERIFY:${identifier.toLowerCase()}`,
          locale,
          EMAIL_VERIFICATION_RATE_LIMIT_CAPACITY,
        )
      ) {
        return;
      }
      const nowMs = Date.now();
      const targetUser = resolveLoginUser(appUsers, identifier);
      let previewToken: string | null = null;
      if (
        targetUser &&
        targetUser.enabled &&
        targetUser.role === "ROLE_STUDENT" &&
        !targetUser.emailVerified &&
        targetUser.email
      ) {
        for (const rec of emailVerificationTokens) {
          if (rec.userId === targetUser.id && rec.usedAtMs === null) {
            rec.usedAtMs = nowMs;
          }
        }
        const rawVerifyToken = `verify_${randomBytes(18).toString("hex")}`;
        emailVerificationTokens.push({
          id: nextEmailVerificationId++,
          userId: targetUser.id,
          tokenHash: createHash("sha256").update(rawVerifyToken).digest("hex"),
          expiresAtMs: nowMs + EMAIL_VERIFICATION_TTL_HOURS * 3600 * 1000,
          usedAtMs: null,
        });
        if (mailMode === "sandbox") {
          previewToken = rawVerifyToken;
        }
      }
      sendJson(
        req,
        res,
        200,
        {
          accepted: true,
          expiresInHours: EMAIL_VERIFICATION_TTL_HOURS,
          deliveryMode: mailMode,
          sandboxPreviewToken: previewToken,
          message: localizedMessage(locale, {
            vi: "Nếu tài khoản chưa xác minh tồn tại, liên kết xác minh mới đã được gửi.",
            en: "If an unverified account exists, a fresh verification link has been sent.",
            ja: "未確認のアカウントが存在する場合、新しい確認リンクを送信しました。",
          }),
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (method === "GET" && pathname === "/api/v1/auth/providers") {
      sendJson(
        req,
        res,
        200,
        {
          registrationEnabled: true,
          demoQuickLoginEnabled: true,
          avatarUploadEnabled,
          allowedEmailDomains,
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/setup-password") {
      const entry = resolveRawTokenEntry(req);
      if (!entry || entry.userId === undefined) {
        sendUnauthorized(req, res, locale);
        return;
      }
      if (!isJsonContentType(req)) {
        sendProblem(req, res, {
          status: 415,
          code: "UNSUPPORTED_MEDIA_TYPE",
          title: "Unsupported media type",
          detail: "Please send application/json.",
        });
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
          violations: [{ field: "body", message: "must be valid JSON" }],
        });
        return;
      }
      const rawNewPassword = isRecord(body) ? body["newPassword"] : undefined;
      if (rejectNullByteFields(req, res, [["newPassword", rawNewPassword]])) {
        return;
      }
      const newPassword = typeof rawNewPassword === "string" ? rawNewPassword : "";
      if (newPassword.trim().length === 0 || newPassword.length < 8 || newPassword.length > 100) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "New password must be 8-100 non-blank characters.",
            violations: [{ field: "newPassword", message: "must be 8-100 characters" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      if (entry.authMethod === "student_session") {
        sendForbidden(
          req,
          res,
          locale,
          "Temporary student session tokens cannot set an account password.",
        );
        return;
      }

      const dbUser = appUsers.find((u) => u.id === entry.userId);
      if (!dbUser || !dbUser.enabled) {
        sendUnauthorized(req, res, locale);
        return;
      }
      if (!dbUser.mustSetPassword) {
        sendForbidden(
          req,
          res,
          locale,
          "Password setup is only allowed for accounts pending initial password setup.",
        );
        return;
      }

      dbUser.password = newPassword;
      dbUser.mustSetPassword = false;
      dbUser.authProvider = "LOCAL";
      dbUser.tokenVersion += 1;
      revokedJtis.add(entry.jti);
      for (const rec of refreshTokens.values()) {
        if (rec.userId === dbUser.id) {
          rec.revoked = true;
          revokedJtis.add(rec.jti);
        }
      }

      issueUserAuthResponse(req, res, 200, dbUser);
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/forgot-password") {
      if (!isJsonContentType(req)) {
        sendProblem(req, res, {
          status: 415,
          code: "UNSUPPORTED_MEDIA_TYPE",
          title: "Unsupported media type",
          detail: "Please send application/json.",
        });
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
            violations: [{ field: "body", message: "must be valid JSON" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      if (!isRecord(body)) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Request body must be a JSON object.",
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      if (rejectNullByteFields(req, res, [["identifier", body["identifier"]]])) {
        return;
      }

      const identifier =
        typeof body["identifier"] === "string" ? body["identifier"].trim() : "";
      const violations: ValidationViolation[] = [];
      if (identifier.length === 0) {
        violations.push({ field: "identifier", message: "must not be blank" });
      } else if (identifier.length > 254) {
        violations.push({ field: "identifier", message: "size must be between 0 and 254" });
      }
      if (violations.length > 0) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Forgot password identifier validation failed.",
            violations,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      const uniformMessage = localizedMessage(locale, {
        vi: "Nếu tài khoản tồn tại trong hệ thống, mã đặt lại mật khẩu đã được xử lý.",
        en: "If a matching account exists, a password reset code has been issued.",
        ja: "該当するアカウントが存在する場合、パスワード再設定コードが発行されました。",
      });
      const targetUser = resolveLoginUser(appUsers, identifier);
      let sandboxPreviewCode: string | null = null;
      if (targetUser && targetUser.enabled) {
        const nowMs = Date.now();
        for (const rec of passwordResetTokens) {
          if (rec.userId === targetUser.id && rec.usedAtMs === null) {
            rec.usedAtMs = nowMs;
          }
        }
        let rawCode = "";
        for (let i = 0; i < PASSWORD_RESET_CODE_LENGTH; i += 1) {
          rawCode += PASSWORD_RESET_ALPHABET.charAt(
            randomInt(0, PASSWORD_RESET_ALPHABET.length),
          );
        }
        const tokenHashHex = createHash("sha256").update(rawCode, "utf8").digest("hex");
        passwordResetTokens.push({
          id: nextPasswordResetId++,
          userId: targetUser.id,
          tokenHashHex,
          createdAtMs: nowMs,
          expiresAtMs: nowMs + PASSWORD_RESET_TTL_MS,
          usedAtMs: null,
          attempts: 0,
          maxAttempts: PASSWORD_RESET_MAX_ATTEMPTS,
        });
        sandboxPreviewCode = rawCode;
      }

      sendJson(
        req,
        res,
        200,
        {
          accepted: true,
          expiresInMinutes: 15,
          deliveryMode: "sandbox",
          sandboxPreviewCode,
          message: uniformMessage,
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/reset-password") {
      if (!isJsonContentType(req)) {
        sendProblem(req, res, {
          status: 415,
          code: "UNSUPPORTED_MEDIA_TYPE",
          title: "Unsupported media type",
          detail: "Please send application/json.",
        });
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
            violations: [{ field: "body", message: "must be valid JSON" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      if (!isRecord(body)) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Request body must be a JSON object.",
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      if (
        rejectNullByteFields(req, res, [
          ["identifier", body["identifier"]],
          ["code", body["code"]],
          ["newPassword", body["newPassword"]],
        ])
      ) {
        return;
      }

      const identifier =
        typeof body["identifier"] === "string" ? body["identifier"].trim() : "";
      const rawCode = typeof body["code"] === "string" ? body["code"] : "";
      const normalizedCode = rawCode.trim().toUpperCase();
      // Preserve leading/trailing spaces in newPassword to match PasswordResetService.java.
      const newPassword =
        typeof body["newPassword"] === "string" ? body["newPassword"] : "";

      const violations: ValidationViolation[] = [];
      if (identifier.length === 0) {
        violations.push({ field: "identifier", message: "must not be blank" });
      } else if (identifier.length > 254) {
        violations.push({ field: "identifier", message: "size must be between 0 and 254" });
      }
      if (normalizedCode.length === 0) {
        violations.push({ field: "code", message: "must not be blank" });
      } else if (rawCode.length < 6 || rawCode.length > 128) {
        violations.push({ field: "code", message: "size must be between 6 and 128" });
      }
      if (newPassword.trim().length === 0) {
        violations.push({ field: "newPassword", message: "must not be blank" });
      } else if (newPassword.length < 8 || newPassword.length > 100) {
        violations.push({ field: "newPassword", message: "size must be between 8 and 100" });
      }
      if (violations.length > 0) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Reset password payload failed validation.",
            violations,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      const sendInvalidResetCode = () => {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "INVALID_RESET_CODE",
            title: "Invalid or expired reset code",
            detail: localizedMessage(locale, {
              vi: "Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.",
              en: "The password reset code is invalid or has expired.",
              ja: "パスワード再設定コードが無効か、有効期限が切れています。",
            }),
          },
          { "Cache-Control": "no-store" },
        );
      };

      const targetUser = resolveLoginUser(appUsers, identifier);
      if (!targetUser || !targetUser.enabled) {
        sendInvalidResetCode();
        return;
      }

      const activeTokens = passwordResetTokens
        .filter((t) => t.userId === targetUser.id && t.usedAtMs === null)
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      const token = activeTokens[0];
      if (!token) {
        sendInvalidResetCode();
        return;
      }

      const nowMs = Date.now();
      if (token.expiresAtMs <= nowMs || token.attempts >= token.maxAttempts) {
        token.usedAtMs = nowMs;
        sendInvalidResetCode();
        return;
      }

      const submittedHash = createHash("sha256").update(normalizedCode, "utf8").digest("hex");
      const matches = timingSafeEqual(
        Buffer.from(submittedHash, "utf8"),
        Buffer.from(token.tokenHashHex, "utf8"),
      );
      if (!matches) {
        token.attempts += 1;
        if (token.attempts >= token.maxAttempts) {
          token.usedAtMs = nowMs;
        }
        sendInvalidResetCode();
        return;
      }

      token.usedAtMs = nowMs;
      for (const rec of passwordResetTokens) {
        if (rec.userId === targetUser.id && rec.usedAtMs === null) {
          rec.usedAtMs = nowMs;
        }
      }

      targetUser.password = newPassword;
      targetUser.mustSetPassword = false;
      targetUser.authProvider = "LOCAL";
      targetUser.tokenVersion += 1;
      revokeAllRefreshTokensForUser(targetUser.id, targetUser.username);

      sendJson(
        req,
        res,
        200,
        {
          reset: true,
          message: localizedMessage(locale, {
            vi: "Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.",
            en: "Your password has been reset. Please sign in with your new password.",
            ja: "パスワードを再設定しました。新しいパスワードで再ログインしてください。",
          }),
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/refresh") {
      let bodyToken = "";
      const raw = await readBodyText(req);
      if (raw.trim().length > 0) {
        try {
          const parsed = JSON.parse(raw) as unknown;
          if (isRecord(parsed) && typeof parsed["refreshToken"] === "string") {
            bodyToken = parsed["refreshToken"].trim();
          }
        } catch {
          sendProblem(
            req,
            res,
            {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Invalid JSON payload",
              detail: "Malformed JSON request body.",
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
      }

      const refreshCookieToken = extractCookieValue(req, REFRESH_COOKIE_NAME);
      const candidateToken = refreshCookieToken || bodyToken;
      if (!candidateToken) {
        sendUnauthorized(req, res, locale, "INVALID_CREDENTIALS");
        return;
      }

      const claims = verifyHs256Jwt(candidateToken, jwtSecret);
      if (!claims || claims.type !== "refresh") {
        sendUnauthorized(req, res, locale, "INVALID_CREDENTIALS");
        return;
      }

      const stored = refreshTokens.get(claims.jti);
      if (!stored) {
        sendUnauthorized(req, res, locale, "INVALID_CREDENTIALS");
        return;
      }
      if (stored.revoked || revokedJtis.has(claims.jti)) {
        revokeRefreshFamily(stored.familyId);
        sendUnauthorized(req, res, locale, "INVALID_CREDENTIALS");
        return;
      }
      if (Date.now() > stored.expiresAtMs) {
        revokeRefreshFamily(stored.familyId);
        sendUnauthorized(req, res, locale, "INVALID_CREDENTIALS");
        return;
      }

      const dbUser = appUsers.find((u) =>
        claims.uid !== undefined ? u.id === claims.uid : u.username === claims.sub,
      );
      if (!dbUser || !dbUser.enabled || dbUser.tokenVersion !== claims.ver) {
        revokeRefreshFamily(stored.familyId);
        sendUnauthorized(req, res, locale, "INVALID_CREDENTIALS");
        return;
      }

      stored.revoked = true;
      revokedJtis.add(claims.jti);
      issueUserAuthResponse(req, res, 200, dbUser, stored.familyId);
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/logout") {
      let bodyRefreshToken = "";
      const raw = await readBodyText(req);
      if (raw.trim().length > 0) {
        try {
          const parsed = JSON.parse(raw) as unknown;
          if (isRecord(parsed) && typeof parsed["refreshToken"] === "string") {
            bodyRefreshToken = parsed["refreshToken"].trim();
          }
        } catch {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
          });
          return;
        }
      }

      const bumpedUserIds = new Set<number>();
      for (const rawToken of extractAllRawTokens(req)) {
        const claims = verifyHs256Jwt(rawToken, jwtSecret);
        if (claims && claims.type === "access") {
          const alreadyRevoked = revokedJtis.has(claims.jti);
          const dbUser = appUsers.find((u) =>
            claims.uid !== undefined ? u.id === claims.uid : u.username === claims.sub,
          );
          if (
            dbUser &&
            !alreadyRevoked &&
            dbUser.tokenVersion === claims.ver &&
            !bumpedUserIds.has(dbUser.id)
          ) {
            dbUser.tokenVersion += 1;
            bumpedUserIds.add(dbUser.id);
            revokeAllRefreshTokensForUser(dbUser.id, dbUser.username);
            closeStudentSseSubscribersForUser({
              userId: dbUser.id,
              username: dbUser.username,
              studentCode: dbUser.studentCode,
            });
          } else if (!dbUser) {
            closeStudentSseSubscribersForUser({
              username: claims.sub,
              studentCode: claims.studentCode ?? claims.sub,
            });
          }
          revokedJtis.add(claims.jti);
        }
      }

      const refreshCookieToken = extractCookieValue(req, REFRESH_COOKIE_NAME);
      const rawRefreshToken = refreshCookieToken || bodyRefreshToken;
      if (rawRefreshToken) {
        const refreshClaims = verifyHs256Jwt(rawRefreshToken, jwtSecret);
        if (refreshClaims && refreshClaims.type === "refresh") {
          const stored = refreshTokens.get(refreshClaims.jti);
          const alreadyRevoked = revokedJtis.has(refreshClaims.jti) || Boolean(stored?.revoked);
          const dbUser = appUsers.find((u) =>
            refreshClaims.uid !== undefined
              ? u.id === refreshClaims.uid
              : u.username === refreshClaims.sub,
          );
          if (
            dbUser &&
            !alreadyRevoked &&
            dbUser.tokenVersion === refreshClaims.ver &&
            !bumpedUserIds.has(dbUser.id)
          ) {
            dbUser.tokenVersion += 1;
            bumpedUserIds.add(dbUser.id);
            revokeAllRefreshTokensForUser(dbUser.id, dbUser.username);
            closeStudentSseSubscribersForUser({
              userId: dbUser.id,
              username: dbUser.username,
              studentCode: dbUser.studentCode,
            });
          }
          revokedJtis.add(refreshClaims.jti);
          if (stored) {
            revokeRefreshFamily(stored.familyId);
          }
        }
      }

      const corsOrigin = getCorsOrigin(req);
      res.writeHead(204, {
        ...OWASP_HEADERS,
        ...(corsOrigin
          ? {
              "Access-Control-Allow-Origin": corsOrigin,
              "Access-Control-Allow-Credentials": "true",
              Vary: "Origin",
            }
          : {}),
        "Cache-Control": "no-store",
        Pragma: "no-cache",
        "Set-Cookie": buildClearAuthCookies(),
      });
      res.end();
      return;
    }

    const buildAuthUserView = (entry: VerifiedTokenContext): AuthUserView => {
      const dbUser = appUsers.find((u) =>
        entry.userId !== undefined ? u.id === entry.userId : u.username === entry.subject,
      );
      return dbUser
        ? toAuthUserView(dbUser)
        : {
            id: null,
            username: entry.subject,
            role: toExternalRole(entry.role),
            displayName: entry.displayName,
            studentCode: entry.studentCode,
            email: null,
            avatarUrl: null,
            counterId: null,
            counterCode: entry.counterCode,
            authProvider: "LOCAL",
            mustSetPassword: false,
          };
    };

    const hasUsableRefreshToken = (): boolean => {
      const refreshCookieToken = extractCookieValue(req, REFRESH_COOKIE_NAME);
      if (!refreshCookieToken) {
        return false;
      }
      const claims = verifyHs256Jwt(refreshCookieToken, jwtSecret);
      if (!claims || claims.type !== "refresh") {
        return false;
      }
      const stored = refreshTokens.get(claims.jti);
      if (
        !stored ||
        stored.revoked ||
        revokedJtis.has(claims.jti) ||
        Date.now() > stored.expiresAtMs
      ) {
        return false;
      }
      const dbUser = appUsers.find((u) =>
        claims.uid !== undefined ? u.id === claims.uid : u.username === claims.sub,
      );
      return Boolean(dbUser && dbUser.enabled && dbUser.tokenVersion === claims.ver);
    };

    if (method === "GET" && pathname === "/api/v1/auth/session") {
      const entry = resolveRawTokenEntry(req);
      if (entry) {
        sendJson(
          req,
          res,
          200,
          { authenticated: true, canRefresh: true, user: buildAuthUserView(entry) },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      sendJson(
        req,
        res,
        200,
        { authenticated: false, canRefresh: hasUsableRefreshToken(), user: null },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (method === "GET" && pathname === "/api/v1/auth/me") {
      const entry = resolveRawTokenEntry(req);
      if (!entry) {
        sendUnauthorized(req, res, locale);
        return;
      }
      sendJson(req, res, 200, { user: buildAuthUserView(entry) }, { "Cache-Control": "no-store" });
      return;
    }

    if (method === "PATCH" && pathname === "/api/v1/auth/me") {
      const entry = resolveRawTokenEntry(req);
      if (!entry) {
        sendUnauthorized(req, res, locale);
        return;
      }
      if (entry.authMethod === "student_session") {
        sendForbidden(req, res, locale, "Temporary sessions cannot edit account profile.");
        return;
      }
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
          violations: [{ field: "body", message: "must be valid JSON" }],
        });
        return;
      }
      if (!isRecord(body)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Request body must be a JSON object.",
        });
        return;
      }
      const forbiddenProfileFields = [
        "email",
        "username",
        "studentCode",
        "role",
        "counterCode",
        "counterId",
        "authProvider",
        "id",
        "enabled",
        "mustSetPassword",
      ];
      const immutableViolations: ValidationViolation[] = [];
      for (const field of forbiddenProfileFields) {
        if (field in body && body[field] !== undefined) {
          immutableViolations.push({
            field,
            message: `${field} is read-only and cannot be modified`,
          });
        }
      }
      if (immutableViolations.length > 0) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Immutable profile field",
            detail: "Only displayName can be updated.",
            violations: immutableViolations,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      if (rejectNullByteFields(req, res, [["displayName", body["displayName"]]])) {
        return;
      }
      const rawDisplayName = typeof body["displayName"] === "string" ? body["displayName"].trim() : "";
      if (
        rawDisplayName.length < 2 ||
        rawDisplayName.length > 120 ||
        containsIsoControlChars(rawDisplayName)
      ) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "displayName must be 2-120 characters without control characters.",
            violations: [
              { field: "displayName", message: "must be 2-120 safe characters" },
            ],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      const dbUser = appUsers.find((u) =>
        entry.userId !== undefined ? u.id === entry.userId : u.username === entry.subject,
      );
      if (!dbUser || !dbUser.enabled) {
        sendProblem(req, res, {
          status: 409,
          code: "INVALID_STATE_TRANSITION",
          title: "Profile unavailable",
          detail: "Account record is unavailable for profile updates.",
        });
        return;
      }
      if (!consumeSingleRateLimit(req, res, `PROFILE_WRITE:usr:${dbUser.username}`, locale, PROFILE_WRITE_RATE_LIMIT_CAPACITY)) {
        return;
      }
      dbUser.displayName = rawDisplayName;
      sendJson(req, res, 200, { user: toAuthUserView(dbUser) }, { "Cache-Control": "no-store" });
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/change-password") {
      const entry = resolveRawTokenEntry(req);
      if (!entry) {
        sendUnauthorized(req, res, locale);
        return;
      }
      if (entry.authMethod === "student_session") {
        sendForbidden(req, res, locale, "Temporary student session tokens cannot change passwords.");
        return;
      }
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
          violations: [{ field: "body", message: "must be valid JSON" }],
        });
        return;
      }
      if (!isRecord(body)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Request body must be a JSON object.",
        });
        return;
      }
      if (
        rejectNullByteFields(req, res, [
          ["currentPassword", body["currentPassword"]],
          ["newPassword", body["newPassword"]],
        ])
      ) {
        return;
      }
      const dbUser = appUsers.find((u) =>
        entry.userId !== undefined ? u.id === entry.userId : u.username === entry.subject,
      );
      if (!dbUser || !dbUser.enabled) {
        sendUnauthorized(req, res, locale);
        return;
      }
      if (
        !consumeSingleRateLimit(
          req,
          res,
          `CHANGE_PASSWORD:usr:${dbUser.username}`,
          locale,
          CHANGE_PASSWORD_RATE_LIMIT_CAPACITY,
        )
      ) {
        return;
      }
      if (dbUser.mustSetPassword || dbUser.password === null || dbUser.password.length === 0) {
        sendProblem(
          req,
          res,
          {
            status: 409,
            code: "PASSWORD_SETUP_REQUIRED",
            title: "Password setup required",
            detail: localizedMessage(locale, {
              vi: "Tài khoản chưa có mật khẩu cục bộ. Hãy đặt mật khẩu hoặc dùng tính năng quên mật khẩu.",
              en: "Account has no local password yet. Complete password setup or use forgot-password.",
              ja: "アカウントにローカルパスワードが設定されていません。パスワード設定または再設定をご利用ください。",
            }),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      const currentPassword =
        typeof body["currentPassword"] === "string" ? body["currentPassword"] : "";
      const newPassword = typeof body["newPassword"] === "string" ? body["newPassword"] : "";
      const violations: ValidationViolation[] = [];
      if (
        currentPassword.trim().length === 0 ||
        Buffer.byteLength(currentPassword, "utf8") > 72 ||
        containsIsoControlChars(currentPassword)
      ) {
        violations.push({ field: "currentPassword", message: "must be 1-72 UTF-8 bytes" });
      }
      const newBytes = Buffer.byteLength(newPassword, "utf8");
      if (
        newPassword.trim().length === 0 ||
        newPassword.length < 8 ||
        newBytes > 72 ||
        containsIsoControlChars(newPassword)
      ) {
        violations.push({ field: "newPassword", message: "must be 8-72 UTF-8 bytes" });
      }
      if (violations.length > 0) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Change password fields failed validation.",
            violations,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      if (currentPassword !== dbUser.password) {
        sendProblem(
          req,
          res,
          {
            status: 401,
            code: "CURRENT_PASSWORD_INVALID",
            title: "Current password invalid",
            detail: localizedMessage(locale, {
              vi: "Mật khẩu hiện tại không đúng.",
              en: "Current password is incorrect.",
              ja: "現在のパスワードが正しくありません。",
            }),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      if (newPassword === currentPassword) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "PASSWORD_REUSE",
            title: "Password reuse disallowed",
            detail: localizedMessage(locale, {
              vi: "Mật khẩu mới phải khác mật khẩu hiện tại.",
              en: "New password must differ from the current password.",
              ja: "新しいパスワードは現在のパスワードと異なる必要があります。",
            }),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      if (isWeakPassword(newPassword, dbUser.username, dbUser.studentCode)) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "PASSWORD_TOO_WEAK",
            title: "Password too weak",
            detail: localizedMessage(locale, {
              vi: "Mật khẩu quá yếu hoặc trùng với tên đăng nhập/mã số sinh viên.",
              en: "Password is too weak or contains your username or student code.",
              ja: "パスワードが弱すぎるか、ユーザー名・学籍番号が含まれています。",
            }),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      dbUser.password = newPassword;
      dbUser.tokenVersion += 1;
      revokedJtis.add(entry.jti);
      revokeAllRefreshTokensForUser(dbUser.id, dbUser.username);
      const nowMs = Date.now();
      for (const rec of passwordResetTokens) {
        if (rec.userId === dbUser.id && rec.usedAtMs === null) {
          rec.usedAtMs = nowMs;
        }
      }
      issueUserAuthResponse(req, res, 200, dbUser);
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/me/avatar") {
      const entry = resolveRawTokenEntry(req);
      if (!entry) {
        sendUnauthorized(req, res, locale);
        return;
      }
      if (entry.authMethod === "student_session") {
        sendForbidden(req, res, locale, "Temporary sessions cannot upload avatars.");
        return;
      }
      const dbUser = appUsers.find((u) =>
        entry.userId !== undefined ? u.id === entry.userId : u.username === entry.subject,
      );
      if (!dbUser || !dbUser.enabled) {
        sendUnauthorized(req, res, locale);
        return;
      }
      if (
        !consumeSingleRateLimit(
          req,
          res,
          `PROFILE_WRITE:usr:${dbUser.username}`,
          locale,
          PROFILE_WRITE_RATE_LIMIT_CAPACITY,
        )
      ) {
        return;
      }
      if (!avatarUploadEnabled) {
        sendProblem(
          req,
          res,
          {
            status: 503,
            code: "MEDIA_UPLOAD_NOT_CONFIGURED",
            title: "Avatar upload not configured",
            detail: "Cloudinary upload credentials are not configured.",
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      const rawBuf = await readBodyBuffer(req, MAX_MULTIPART_BODY_BYTES);
      const fileBytes = extractMultipartFile(rawBuf, req.headers["content-type"]);
      if (!fileBytes || fileBytes.length === 0) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Avatar file required",
            detail: "Multipart field 'file' must be a non-empty static PNG, JPEG, or WebP image.",
            violations: [{ field: "file", message: "must be non-empty image" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      if (fileBytes.length > MAX_AVATAR_BYTES) {
        sendProblem(
          req,
          res,
          {
            status: 413,
            code: "PAYLOAD_TOO_LARGE",
            title: "Avatar too large",
            detail: "Avatar image exceeds maximum 2 MB size.",
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      const detectedMime = validateStaticAvatarBytes(fileBytes);
      if (!detectedMime) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid avatar image format",
            detail: "Avatar must be a static JPEG, PNG, or WebP image (SVG/GIF/animated WebP disallowed).",
            violations: [{ field: "file", message: "unsupported or animated image payload" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      const ext = detectedMime === "image/png" ? "png" : detectedMime === "image/webp" ? "webp" : "jpg";
      const publicId = `powerlink/mock/avatars/user_${dbUser.id}`;
      dbUser.avatarPublicId = publicId;
      dbUser.avatarUrl = `https://res.cloudinary.com/mock-cloud/image/upload/f_auto,q_auto/v1/${publicId}.${ext}`;
      sendJson(req, res, 200, { user: toAuthUserView(dbUser) }, { "Cache-Control": "no-store" });
      return;
    }

    if (method === "DELETE" && pathname === "/api/v1/auth/me/avatar") {
      const entry = resolveRawTokenEntry(req);
      if (!entry) {
        sendUnauthorized(req, res, locale);
        return;
      }
      if (entry.authMethod === "student_session") {
        sendForbidden(req, res, locale, "Temporary sessions cannot delete avatars.");
        return;
      }
      const dbUser = appUsers.find((u) =>
        entry.userId !== undefined ? u.id === entry.userId : u.username === entry.subject,
      );
      if (!dbUser || !dbUser.enabled) {
        sendUnauthorized(req, res, locale);
        return;
      }
      dbUser.avatarUrl = null;
      dbUser.avatarPublicId = null;
      sendJson(req, res, 200, { user: toAuthUserView(dbUser) }, { "Cache-Control": "no-store" });
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/student-session") {
      sendProblem(req, res, {
        status: 404,
        code: "RESOURCE_NOT_FOUND",
        title: "Endpoint removed",
        detail: "Passwordless /api/v1/auth/student-session has been removed.",
      });
      return;
    }

    if (method === "POST" && pathname === "/api/v1/auth/staff-login") {
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
          violations: [{ field: "body", message: "must be valid JSON" }],
        });
        return;
      }
      if (
        isRecord(body) &&
        rejectNullByteFields(req, res, [
          ["username", body["username"]],
          ["password", body["password"]],
        ])
      ) {
        return;
      }
      const username =
        isRecord(body) && typeof body["username"] === "string" ? body["username"].trim() : "";
      const password =
        isRecord(body) && typeof body["password"] === "string" ? body["password"] : "";
      const violations: ValidationViolation[] = [];
      if (username.length === 0) {
        violations.push({ field: "username", message: "must not be blank" });
      }
      if (password.trim().length === 0) {
        violations.push({ field: "password", message: "must not be blank" });
      }
      if (violations.length > 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Request validation failed",
          detail: "Username and password are required.",
          violations,
        });
        return;
      }

      const staffUser = appUsers.find(
        (u) => u.username === username && u.enabled && u.role === "ROLE_STAFF",
      );
      if (!staffUser || staffUser.password !== password) {
        sendProblem(
          req,
          res,
          {
            status: 401,
            code: "UNAUTHORIZED_STAFF",
            title: "Invalid staff credentials",
            detail: localizedMessage(locale, {
              vi: "Tên đăng nhập hoặc mật khẩu nhân viên không đúng.",
              en: "Invalid counter staff credentials.",
              ja: "スタッフの認証情報が無効です。",
            }),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      const issued = issueAccessToken({
        userId: staffUser.id,
        subject: staffUser.username,
        role: "ROLE_STAFF",
        ver: staffUser.tokenVersion,
        studentCode: null,
        counterCode: staffUser.counterCode,
      });
      sendJson(
        req,
        res,
        200,
        {
          token: issued.token,
          role: "ROLE_STAFF",
          counterCode: staffUser.counterCode,
          expiresAt: issued.expiresAt,
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (method === "GET" && pathname === "/api/v1/shifts/current") {
      const headerOverride = String(req.headers["x-mock-time-ict"] ?? "").trim() || mockTimeIct;
      const minutes = getIctMinutesOfDay(headerOverride);
      const shiftState = resolveShiftAtMinutes(minutes);
      sendJson(req, res, 200, shiftState, {}, true);
      return;
    }

    if (method === "GET" && pathname === "/api/v1/topology/buildings") {
      if (!isJsonAccepted(req)) {
        sendProblem(req, res, {
          status: 406,
          code: "NOT_ACCEPTABLE",
          title: "Not acceptable media type",
          detail: localizedMessage(locale, {
            vi: "Máy chủ chỉ hỗ trợ phản hồi định dạng JSON cho điểm cuối API này.",
            en: "The requested Accept media type is not supported; this API produces JSON responses.",
            ja: "要求されたAcceptヘッダーの形式には対応していません。このAPIはJSON形式で応答します。",
          }),
        });
        return;
      }
      const sorted = [...buildings].sort((a, b) => {
        if (a.powerLinkEnabled !== b.powerLinkEnabled) {
          return a.powerLinkEnabled ? -1 : 1;
        }
        return a.id - b.id;
      });
      sendJson(req, res, 200, sorted.map(toBuildingSummary), PUBLIC_CACHE_HEADERS, true);
      return;
    }

    if (method === "GET" && pathname === "/api/v1/rooms") {
      if (
        rejectNullByteFields(req, res, [
          ["buildingCode", parsedUrl.searchParams.get("buildingCode")],
          ["shiftCode", parsedUrl.searchParams.get("shiftCode")],
          ["query", parsedUrl.searchParams.get("query")],
        ])
      ) {
        return;
      }
      const buildingCodeRaw = parsedUrl.searchParams.get("buildingCode")?.trim() ?? "";
      const buildingCode = buildingCodeRaw.length > 0 ? normalizeRoomCode(buildingCodeRaw) : "";
      const shiftParam = parsedUrl.searchParams.get("shiftCode")?.trim().toUpperCase();
      const onlyAvailable = parsedUrl.searchParams.get("onlyAvailable")?.trim().toLowerCase() === "true";
      const minFreePortsRaw = parsedUrl.searchParams.get("minFreePorts");
      const outletTypeRaw = parsedUrl.searchParams.get("outletType")?.trim().toUpperCase();
      const queryRaw = parsedUrl.searchParams.get("query")?.trim() ?? "";

      const violations: ValidationViolation[] = [];
      let minFreePorts: number | undefined;
      if (minFreePortsRaw !== null && minFreePortsRaw.length > 0) {
        const parsed = Number.parseInt(minFreePortsRaw, 10);
        if (!Number.isFinite(parsed) || parsed < 1 || String(parsed) !== minFreePortsRaw.trim()) {
          violations.push({ field: "minFreePorts", message: "must be >= 1" });
        } else {
          minFreePorts = parsed;
        }
      }
      const allowedOutlets = new Set(["TWO_PIN", "THREE_PIN", "USB_C"]);
      if (outletTypeRaw && !allowedOutlets.has(outletTypeRaw)) {
        violations.push({ field: "outletType", message: "must be TWO_PIN, THREE_PIN, or USB_C" });
      }
      const allowedShifts = new Set(["CA_1", "CA_2", "CA_3", "CA_4", "SELF_STUDY"]);
      if (shiftParam && !allowedShifts.has(shiftParam)) {
        violations.push({
          field: "shiftCode",
          message: "must be CA_1, CA_2, CA_3, CA_4, or SELF_STUDY",
        });
      }
      if (violations.length > 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid room query filter",
          detail: "One or more room filter query parameters are invalid.",
          violations,
        });
        return;
      }

      const headerOverride = String(req.headers["x-mock-time-ict"] ?? "").trim() || mockTimeIct;
      const shiftState = resolveShiftAtMinutes(getIctMinutesOfDay(headerOverride));
      const previewNextShift = !shiftParam && shiftState.currentShift.code === "BETWEEN_SHIFTS";
      const resolvedShiftCode: ShiftCode =
        (shiftParam as ShiftCode | undefined) ||
        (previewNextShift
          ? (shiftState.currentShift.nextShiftCode as SelectableShiftCode)
          : shiftState.currentShift.code);

      const normalizedQuery = queryRaw.length > 0 ? normalizeRoomCode(queryRaw) : "";
      const buildingsByCode = new Map(buildings.map((b) => [b.code, b]));

      let contextualMatch: { queriedCode: string; building: InternalBuildingRecord } | null = null;
      if (buildingCode.length > 0) {
        const selected = buildingsByCode.get(buildingCode);
        if (selected && !selected.powerLinkEnabled) {
          contextualMatch = {
            queriedCode: normalizedQuery.length > 0 ? normalizedQuery : buildingCode,
            building: selected,
          };
        }
      }
      if (!contextualMatch && normalizedQuery.length > 0) {
        const queryPrefix = extractBuildingPrefix(normalizedQuery);
        if (queryPrefix) {
          const queryBuilding = buildingsByCode.get(queryPrefix);
          const buildingMatchesOrUnspecified =
            buildingCode.length === 0 || buildingCode === queryPrefix;
          if (buildingMatchesOrUnspecified && queryBuilding && !queryBuilding.powerLinkEnabled) {
            contextualMatch = { queriedCode: normalizedQuery, building: queryBuilding };
          }
        }
      }

      const filterAvailable =
        onlyAvailable || minFreePorts !== undefined || outletTypeRaw !== undefined;
      const deskMinPorts = minFreePorts ?? 1;
      const queryUpper = normalizedQuery.toUpperCase();

      if (buildingCode.length > 0 && !buildingsByCode.has(buildingCode)) {
        const emptyBody: RoomSearchResponse = {
          rooms: [],
          resolvedShiftCode,
          previewNextShift,
          contextualGuidance: null,
          excludedViewOnlyCount: 0,
        };
        sendJson(req, res, 200, emptyBody, PUBLIC_CACHE_HEADERS, true);
        return;
      }

      const targetBuildingCode = buildingCode.length > 0 ? buildingCode : null;
      const matchingScope = rooms.filter((record) => {
        if (targetBuildingCode && record.info.buildingCode !== targetBuildingCode) {
          return false;
        }
        if (queryUpper.length > 0 && !record.info.code.toUpperCase().includes(queryUpper)) {
          return false;
        }
        return true;
      });

      const filtered = matchingScope.filter((record) => {
        const bldg = buildingsByCode.get(record.info.buildingCode);
        const isViewOnly = Boolean(record.info.viewOnly) || !(bldg?.powerLinkEnabled ?? true);
        if (filterAvailable) {
          if (isViewOnly) {
            return false;
          }
          const hasMatchingDesk = record.desks.some((d) => {
            const eff = resolveEffectiveDeskState(record.info.code, d);
            return (
              eff.freePorts >= deskMinPorts &&
              eff.status !== "MAINTENANCE" &&
              (!outletTypeRaw || d.outletTypes.includes(outletTypeRaw as OutletType))
            );
          });
          if (!hasMatchingDesk) {
            return false;
          }
        }
        return true;
      });

      filtered.sort((a, b) => {
        const aBldg = buildingsByCode.get(a.info.buildingCode);
        const bBldg = buildingsByCode.get(b.info.buildingCode);
        const aActive = Boolean(aBldg?.powerLinkEnabled) && !a.info.viewOnly ? 1 : 0;
        const bActive = Boolean(bBldg?.powerLinkEnabled) && !b.info.viewOnly ? 1 : 0;
        if (aActive !== bActive) {
          return bActive - aActive;
        }
        const aFree = aActive
          ? a.desks.reduce((s, d) => s + resolveEffectiveDeskState(a.info.code, d).freePorts, 0)
          : 0;
        const bFree = bActive
          ? b.desks.reduce((s, d) => s + resolveEffectiveDeskState(b.info.code, d).freePorts, 0)
          : 0;
        if (aFree !== bFree) {
          return bFree - aFree;
        }
        if (a.info.floorNumber !== b.info.floorNumber) {
          return a.info.floorNumber - b.info.floorNumber;
        }
        return a.info.code.localeCompare(b.info.code);
      });

      const excludedViewOnlyCount = filterAvailable
        ? matchingScope.filter((record) => {
            const bldg = buildingsByCode.get(record.info.buildingCode);
            return Boolean(record.info.viewOnly) || !(bldg?.powerLinkEnabled ?? true);
          }).length
        : 0;

      let guidance: ContextualLandmarkGuidance | null = null;
      if (contextualMatch) {
        const requestedQuery = queryRaw.length > 0 ? queryRaw : contextualMatch.queriedCode;
        guidance =
          buildGuidance(
            requestedQuery,
            contextualMatch.queriedCode,
            contextualMatch.building,
          )?.guidance ?? null;
      }

      const summaries = filtered.map((record) =>
        toRoomSummary(record, resolvedShiftCode, previewNextShift),
      );
      const responseBody: RoomSearchResponse = {
        rooms: summaries,
        resolvedShiftCode,
        previewNextShift,
        contextualGuidance: guidance,
        excludedViewOnlyCount,
      };
      sendJson(req, res, 200, responseBody, PUBLIC_CACHE_HEADERS, true);
      return;
    }

    if (method === "GET" && pathname === "/api/v1/rooms/floor-map") {
      if (
        rejectNullByteFields(req, res, [
          ["buildingCode", parsedUrl.searchParams.get("buildingCode")],
          ["shiftCode", parsedUrl.searchParams.get("shiftCode")],
        ])
      ) {
        return;
      }
      const buildingCodeRaw = parsedUrl.searchParams.get("buildingCode")?.trim() ?? "";
      const buildingCode = buildingCodeRaw.length > 0 ? normalizeRoomCode(buildingCodeRaw) : "";
      const floorNumberRaw = parsedUrl.searchParams.get("floorNumber")?.trim() ?? "";
      const shiftParam = parsedUrl.searchParams.get("shiftCode")?.trim().toUpperCase();
      const violations: ValidationViolation[] = [];
      if (buildingCode.length === 0) {
        violations.push({ field: "buildingCode", message: "must not be blank" });
      }
      const parsedFloor = Number.parseInt(floorNumberRaw, 10);
      if (
        floorNumberRaw.length === 0 ||
        !Number.isInteger(parsedFloor) ||
        parsedFloor < 1 ||
        parsedFloor > 30 ||
        String(parsedFloor) !== floorNumberRaw
      ) {
        violations.push({ field: "floorNumber", message: "must be integer 1..30" });
      }
      const allowedShifts = new Set(["CA_1", "CA_2", "CA_3", "CA_4", "SELF_STUDY"]);
      if (shiftParam && !allowedShifts.has(shiftParam)) {
        violations.push({
          field: "shiftCode",
          message: "must be CA_1, CA_2, CA_3, CA_4, or SELF_STUDY",
        });
      }
      if (violations.length > 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid floor-map query",
          detail: "buildingCode and valid floorNumber are required.",
          violations,
        });
        return;
      }
      const building = buildings.find((b) => b.code === buildingCode);
      if (!building || parsedFloor > building.floors) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: building ? "Floor not found" : "Building not found",
          detail: building
            ? `Floor ${parsedFloor} not found in building ${building.code}.`
            : `Building ${buildingCode} was not found.`,
        });
        return;
      }
      const headerOverride = String(req.headers["x-mock-time-ict"] ?? "").trim() || mockTimeIct;
      const shiftState = resolveShiftAtMinutes(getIctMinutesOfDay(headerOverride));
      const previewNextShift = !shiftParam && shiftState.currentShift.code === "BETWEEN_SHIFTS";
      const resolvedShiftCode: ShiftCode =
        (shiftParam as ShiftCode | undefined) ||
        (previewNextShift
          ? (shiftState.currentShift.nextShiftCode as SelectableShiftCode)
          : shiftState.currentShift.code);
      const buildingViewOnly = !building.powerLinkEnabled;
      const floorMeta =
        (BUILDING_FLOORS_BY_CODE[building.code] ?? []).find(
          (item) => item.floorNumber === parsedFloor,
        ) ?? null;
      const contextualGuidance = buildingViewOnly
        ? (buildGuidance(building.code, building.code, building)?.guidance ?? null)
        : null;
      const floorRooms: RoomMapDetail[] = rooms
        .filter((r) => r.info.buildingCode === buildingCode && r.info.floorNumber === parsedFloor)
        .map((record) => {
          const roomViewOnly = Boolean(record.info.viewOnly) || buildingViewOnly;
          return {
            room: {
              ...record.info,
              isEstimated: record.info.isEstimated ?? false,
              viewOnly: roomViewOnly,
              sourceRef: record.info.sourceRef ?? null,
            },
            desks: roomViewOnly
              ? []
              : record.desks.map((d) => {
                  const eff = resolveEffectiveDeskState(record.info.code, d);
                  return {
                    ...d,
                    status: eff.status,
                    freePorts: eff.freePorts,
                    provenance: eff.provenance,
                    visionStatus: eff.visionStatus,
                    visionObservedAt: eff.visionObservedAt,
                    advisoryFlag: eff.advisoryFlag,
                    outletTypes: [...d.outletTypes],
                    ports: d.ports.map((p) => ({ ...p })),
                  };
                }),
            nearbyAvailableRooms: [],
            resolvedShiftCode,
            previewNextShift,
            viewOnly: roomViewOnly,
            contextualGuidance: null,
            hasCamera: roomCameras.has(record.info.code.toUpperCase()),
          };
        });
      sendJson(
        req,
        res,
        200,
        {
          buildingCode,
          floorNumber: parsedFloor,
          resolvedShiftCode,
          previewNextShift,
          viewOnly: buildingViewOnly,
          floorMeta,
          contextualGuidance,
          rooms: floorRooms,
        },
        PUBLIC_CACHE_HEADERS,
        true,
      );
      return;
    }

    const roomCameraMatch = pathname.match(/^\/api\/v1\/rooms\/([^/]+)\/camera$/);
    if (method === "GET" && roomCameraMatch) {
      const entry = resolveRawTokenEntry(req);
      if (!entry) {
        sendUnauthorized(req, res, locale);
        return;
      }
      const requestedCode = decodeURIComponent(roomCameraMatch[1] ?? "");
      const normalizedCode = normalizeRoomCode(requestedCode);
      const room = rooms.find((r) => r.info.code.toUpperCase() === normalizedCode.toUpperCase());
      const cam = room ? roomCameras.get(room.info.code.toUpperCase()) : undefined;
      if (!room || !cam) {
        sendProblem(
          req,
          res,
          {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "Room camera not found",
            detail: `No camera is configured for room ${requestedCode}.`,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      const responsePayload: RoomCameraInfoResponse = {
        roomCode: room.info.code,
        cameraCode: cam.cameraCode,
        hasCamera: true,
        sourceKind: cam.sourceKind,
        isDemo: cam.sourceKind === "DEMO",
        enabled: cam.enabled,
        healthStatus: cam.healthStatus,
        blurEnforced: cam.blurEnforced,
        noticeTextVi: cam.noticeTextVi,
        noticeTextEn: cam.noticeTextEn,
        noticeTextJa: cam.noticeTextJa,
        streamUrl: `/api/v1/rooms/${encodeURIComponent(room.info.code)}/camera/stream`,
        loopEpochAt: cam.loopEpochAt,
        loopDurationMs: cam.loopDurationMs,
        serverNow: new Date().toISOString(),
        overlays: buildCameraOverlays(room, cam),
      };
      sendJson(req, res, 200, responsePayload, { "Cache-Control": "no-store", Pragma: "no-cache" });
      return;
    }

    const roomCameraStreamMatch = pathname.match(/^\/api\/v1\/rooms\/([^/]+)\/camera\/stream$/);
    if (method === "GET" && roomCameraStreamMatch) {
      const entry = resolveRawTokenEntry(req);
      if (!entry) {
        sendUnauthorized(req, res, locale);
        return;
      }
      const requestedCode = decodeURIComponent(roomCameraStreamMatch[1] ?? "");
      const normalizedCode = normalizeRoomCode(requestedCode);
      const room = rooms.find((r) => r.info.code.toUpperCase() === normalizedCode.toUpperCase());
      const cam = room ? roomCameras.get(room.info.code.toUpperCase()) : undefined;
      if (!room || !cam) {
        sendProblem(
          req,
          res,
          {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "Room camera stream not found",
            detail: `No camera stream is configured for room ${requestedCode}.`,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      // Fail-closed: non-DEMO sources or disabled cameras MUST refuse to serve pixels.
      if (!cam.enabled || cam.sourceKind !== "DEMO") {
        sendProblem(
          req,
          res,
          {
            status: 503,
            code: "VISION_STREAM_UNAVAILABLE",
            title: "Camera stream unavailable",
            detail:
              cam.sourceKind !== "DEMO"
                ? "Non-demo camera streams are blocked until server-side blur is verified."
                : "Room camera is disabled.",
          },
          { "Cache-Control": "no-store", Pragma: "no-cache" },
        );
        return;
      }

      const total = MOCK_DEMO_MP4_BYTES.length;
      const rangeHeader = String(req.headers["range"] ?? "").trim();
      const corsOrigin = getCorsOrigin(req);
      const baseHeaders: Record<string, string> = {
        ...OWASP_HEADERS,
        "Content-Type": "video/mp4",
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
        Pragma: "no-cache",
        ...(corsOrigin
          ? {
              "Access-Control-Allow-Origin": corsOrigin,
              "Access-Control-Allow-Credentials": "true",
              Vary: "Origin",
            }
          : {}),
      };

      if (rangeHeader.length > 0) {
        const rangeMatch = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader);
        if (!rangeMatch) {
          res.writeHead(416, {
            ...baseHeaders,
            "Content-Range": `bytes */${total}`,
          });
          res.end();
          return;
        }
        const start = Number.parseInt(rangeMatch[1] ?? "0", 10);
        const requestedEnd = rangeMatch[2] ? Number.parseInt(rangeMatch[2], 10) : total - 1;
        const end = Math.min(total - 1, requestedEnd);
        if (start < 0 || start >= total || end < start) {
          res.writeHead(416, {
            ...baseHeaders,
            "Content-Range": `bytes */${total}`,
          });
          res.end();
          return;
        }
        const chunk = MOCK_DEMO_MP4_BYTES.subarray(start, end + 1);
        res.writeHead(206, {
          ...baseHeaders,
          "Content-Range": `bytes ${start}-${end}/${total}`,
          "Content-Length": String(chunk.length),
        });
        res.end(chunk);
        return;
      }

      res.writeHead(200, {
        ...baseHeaders,
        "Content-Length": String(total),
      });
      res.end(MOCK_DEMO_MP4_BYTES);
      return;
    }

    const roomEventsMatch = pathname.match(/^\/api\/v1\/rooms\/([^/]+)\/events$/);
    if (method === "GET" && roomEventsMatch) {
      const entry = resolveRawTokenEntry(req);
      if (!entry) {
        sendUnauthorized(req, res, locale);
        return;
      }
      const requestedCode = decodeURIComponent(roomEventsMatch[1] ?? "");
      const normalizedCode = normalizeRoomCode(requestedCode);
      const room = rooms.find((r) => r.info.code.toUpperCase() === normalizedCode.toUpperCase());
      const cam = room ? roomCameras.get(room.info.code.toUpperCase()) : undefined;
      if (!room || !cam) {
        sendProblem(
          req,
          res,
          {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "Room events stream not found",
            detail: `No camera event stream is configured for room ${requestedCode}.`,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      const roomKey = room.info.code.toUpperCase();
      const roomList = roomVisionSseSubscribers.get(roomKey) ?? [];
      const userSubs = roomList.filter((s) => s.username === entry.subject);
      if (userSubs.length >= MAX_VISION_EMITTERS_PER_USER_PER_ROOM) {
        const oldestForUser = userSubs[0];
        if (oldestForUser) {
          closeVisionSseSubscriber(oldestForUser);
        }
      }
      const refreshedRoomList = roomVisionSseSubscribers.get(roomKey) ?? [];
      let refreshedTotal = 0;
      for (const subs of roomVisionSseSubscribers.values()) {
        refreshedTotal += subs.length;
      }
      if (
        refreshedRoomList.length >= MAX_VISION_EMITTERS_PER_ROOM ||
        refreshedTotal >= MAX_VISION_TOTAL_EMITTERS
      ) {
        sendProblem(
          req,
          res,
          {
            status: 429,
            code: "RATE_LIMIT_EXCEEDED",
            title: "Too many SSE connections",
            detail: "Room vision event stream connection cap reached.",
          },
          { "Retry-After": "10", "Cache-Control": "no-store" },
        );
        return;
      }

      const corsOrigin = getCorsOrigin(req);
      res.writeHead(200, {
        ...OWASP_HEADERS,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
        Pragma: "no-cache",
        Connection: "keep-alive",
        ...(corsOrigin
          ? {
              "Access-Control-Allow-Origin": corsOrigin,
              "Access-Control-Allow-Credentials": "true",
              Vary: "Origin",
            }
          : {}),
      });

      const sub: RoomVisionSseSubscriber = {
        id: nextSseSubscriberId++,
        roomCode: roomKey,
        username: entry.subject,
        res,
        heartbeatTimer: setInterval(() => {
          if (res.writableEnded || res.destroyed) {
            closeVisionSseSubscriber(sub);
            return;
          }
          try {
            res.write(":heartbeat\n\n");
          } catch {
            closeVisionSseSubscriber(sub);
          }
        }, SSE_HEARTBEAT_INTERVAL_MS),
      };
      sub.heartbeatTimer.unref();

      const updatedList = roomVisionSseSubscribers.get(roomKey) ?? [];
      updatedList.push(sub);
      roomVisionSseSubscribers.set(roomKey, updatedList);

      const handleDisconnect = () => {
        closeVisionSseSubscriber(sub);
      };
      req.on("close", handleDisconnect);
      res.on("close", handleDisconnect);
      res.on("error", handleDisconnect);

      try {
        res.write(
          `event: connected\ndata: ${JSON.stringify({ status: "connected", roomCode: room.info.code })}\n\n`,
        );
      } catch {
        closeVisionSseSubscriber(sub);
      }
      return;
    }

    const roomMapMatch = pathname.match(/^\/api\/v1\/rooms\/([^/]+)\/map$/);
    if (method === "GET" && roomMapMatch) {
      const requestedCode = decodeURIComponent(roomMapMatch[1] ?? "");
      const normalizedCode = normalizeRoomCode(requestedCode);
      const record = rooms.find((r) => r.info.code.toUpperCase() === normalizedCode.toUpperCase());
      if (!record) {
        const prefix = extractBuildingPrefix(normalizedCode);
        const landmark = prefix
          ? buildings.find((b) => b.code === prefix && !b.powerLinkEnabled)
          : undefined;
        if (landmark) {
          const resolution = buildGuidance(requestedCode, normalizedCode, landmark);
          if (resolution) {
            sendProblem(req, res, {
              status: 404,
              code: "RESOURCE_NOT_FOUND",
              title: "Room not found",
              detail: `Room ${normalizedCode} is in contextual landmark ${landmark.code}. Nearest Hust Power-enabled building is ${resolution.nearestActive.code}.`,
            });
            return;
          }
        }
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Room not found",
          detail: `Room ${requestedCode} was not found.`,
        });
        return;
      }
      const roomBldg = buildings.find((b) => b.code === record.info.buildingCode);
      const viewOnly = Boolean(record.info.viewOnly) || !(roomBldg?.powerLinkEnabled ?? true);
      const guidanceResolution =
        viewOnly && roomBldg
          ? buildGuidance(record.info.code, record.info.code, roomBldg)
          : null;
      const nearbyAvailableRooms = viewOnly
        ? rooms
            .filter(
              (r) =>
                !r.info.viewOnly &&
                r.info.buildingCode === guidanceResolution?.nearestActive.code &&
                r.desks.some((d) => {
                  const eff = resolveEffectiveDeskState(r.info.code, d);
                  return eff.freePorts > 0 && eff.status !== "MAINTENANCE";
                }),
            )
            .slice(0, 5)
            .map((r) => toRoomSummary(r))
        : rooms
            .filter(
              (r) =>
                r.info.code !== record.info.code &&
                r.info.buildingCode === record.info.buildingCode &&
                r.desks.some((d) => {
                  const eff = resolveEffectiveDeskState(r.info.code, d);
                  return eff.freePorts > 0 && eff.status !== "MAINTENANCE";
                }),
            )
            .map((r) => toRoomSummary(r));

      const detail: RoomMapDetail = {
        room: {
          ...record.info,
          isEstimated: record.info.isEstimated ?? false,
          viewOnly,
          sourceRef: record.info.sourceRef ?? null,
        },
        desks: viewOnly
          ? []
          : record.desks.map((d) => {
              const eff = resolveEffectiveDeskState(record.info.code, d);
              return {
                ...d,
                status: eff.status,
                freePorts: eff.freePorts,
                provenance: eff.provenance,
                visionStatus: eff.visionStatus,
                visionObservedAt: eff.visionObservedAt,
                advisoryFlag: eff.advisoryFlag,
                outletTypes: [...d.outletTypes],
                ports: d.ports.map((p) => ({ ...p })),
              };
            }),
        nearbyAvailableRooms,
        viewOnly,
        contextualGuidance: guidanceResolution?.guidance ?? null,
        hasCamera: roomCameras.has(record.info.code.toUpperCase()),
      };
      sendJson(req, res, 200, detail, PUBLIC_CACHE_HEADERS, true);
      return;
    }

    // Student desk check-in (/api/v1/desks/{id}/check-in & /api/v1/student/desks/{id}/check-in)
    const checkInMatch = pathname.match(/^\/api\/v1\/(?:student\/)?desks\/(\d+)\/check-in$/);
    if (method === "POST" && checkInMatch) {
      const entry = requireStudentOrAdmin(req, res, locale);
      if (!entry) {
        return;
      }
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const deskId = Number.parseInt(checkInMatch[1] ?? "0", 10);
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
          violations: [{ field: "body", message: "must be valid JSON" }],
        });
        return;
      }
      if (!isRecord(body)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Request body must be a JSON object.",
          violations: [{ field: "body", message: "must be a JSON object" }],
        });
        return;
      }

      if (rejectNullByteFields(req, res, [["studentCode", body["studentCode"]]])) {
        return;
      }

      const rawStudentCode = body["studentCode"];
      let targetStudentCode: string | null = null;
      if (rawStudentCode !== undefined && rawStudentCode !== null) {
        if (typeof rawStudentCode !== "string" || !STUDENT_CODE_REGEX.test(rawStudentCode.trim())) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Invalid studentCode.",
            violations: [{ field: "studentCode", message: "must match HUST student code format" }],
          });
          return;
        }
        targetStudentCode = rawStudentCode.trim();
      }

      const portCount = body["portCount"] === undefined || body["portCount"] === null ? 1 : body["portCount"];
      if (
        typeof portCount !== "number" ||
        !Number.isInteger(portCount) ||
        portCount < 1 ||
        portCount > 20
      ) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Request validation failed",
          detail: "Invalid desk check-in parameters.",
          violations: [
            {
              field: "portCount",
              message:
                typeof portCount === "number" && portCount > 20
                  ? "must be less than or equal to 20"
                  : "must be between 1 and 20",
            },
          ],
        });
        return;
      }

      const studentCode = resolveStudentScope(entry, req, res, locale, targetStudentCode);
      if (!studentCode) {
        return;
      }

      const target = findDeskWithRoom(deskId);
      if (!target) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Desk not found",
          detail: `Desk ${deskId} does not exist.`,
        });
        return;
      }
      if (deskSessions.some((s) => s.studentCode === studentCode && s.status === "ACTIVE")) {
        sendProblem(req, res, {
          status: 409,
          code: "ACTIVE_LIMIT_REACHED",
          title: "Active desk session limit reached",
          detail: "Student already has an active desk check-in.",
        });
        return;
      }
      const effectiveTarget = resolveEffectiveDeskState(target.room.info.code, target.desk);
      if (
        effectiveTarget.status === "MAINTENANCE" ||
        effectiveTarget.status === "NO_OUTLET" ||
        effectiveTarget.freePorts < portCount
      ) {
        sendProblem(req, res, {
          status: 409,
          code: "NO_FREE_PORTS",
          title: "No free ports available",
          detail: `Desk ${target.desk.deskCode} does not have ${portCount} free port(s).`,
        });
        return;
      }

      target.desk.freePorts -= portCount;
      let remainingToOccupy = portCount;
      for (const port of target.desk.ports) {
        if (remainingToOccupy > 0 && port.status === "AVAILABLE") {
          port.status = "IN_USE";
          remainingToOccupy -= 1;
        }
      }
      target.desk.status = target.desk.freePorts === 0 ? "IN_USE" : "AVAILABLE";
      target.desk.activeHolderMasked = `${studentCode.slice(0, 4)}****`;

      const checkedInAt = new Date();
      const autoResetAt = new Date(checkedInAt.getTime() + 150 * 60_000);
      const session: InternalDeskSession = {
        sessionId: nextSessionId++,
        deskId: target.desk.id,
        deskCode: target.desk.deskCode,
        roomCode: target.room.info.code,
        status: "ACTIVE",
        checkedInAt: checkedInAt.toISOString(),
        autoResetAt: autoResetAt.toISOString(),
        studentCode,
        portCount,
      };
      deskSessions.push(session);
      const responsePayload: DeskSessionResponse = {
        sessionId: session.sessionId,
        deskId: session.deskId,
        deskCode: session.deskCode,
        roomCode: session.roomCode,
        status: session.status,
        checkedInAt: session.checkedInAt,
        autoResetAt: session.autoResetAt,
      };
      sendJson(req, res, 201, responsePayload);
      return;
    }

    // Student desk leave (/api/v1/desks/{id}/leave & /api/v1/student/desks/{id}/leave)
    const leaveMatch = pathname.match(/^\/api\/v1\/(?:student\/)?desks\/(\d+)\/leave$/);
    if (method === "POST" && leaveMatch) {
      const entry = requireStudentOrAdmin(req, res, locale);
      if (!entry) {
        return;
      }
      const raw = await readBodyText(req);
      if ((req.headers["content-type"] !== undefined || raw.trim().length > 0) && !requireJsonContentType(req, res)) {
        return;
      }
      const deskId = Number.parseInt(leaveMatch[1] ?? "0", 10);
      let body: Record<string, unknown> = {};
      if (raw.trim().length > 0) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
          });
          return;
        }
        if (!isRecord(parsed)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Request body must be a JSON object.",
          });
          return;
        }
        body = parsed;
      }

      if (rejectNullByteFields(req, res, [["studentCode", body["studentCode"]]])) {
        return;
      }

      const rawStudentCode = body["studentCode"];
      let targetStudentCode: string | null = null;
      if (rawStudentCode !== undefined && rawStudentCode !== null) {
        if (typeof rawStudentCode !== "string" || !STUDENT_CODE_REGEX.test(rawStudentCode.trim())) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Invalid studentCode.",
            violations: [{ field: "studentCode", message: "must match HUST student code format" }],
          });
          return;
        }
        targetStudentCode = rawStudentCode.trim();
      }

      const rawSessionId = body["sessionId"];
      let requestedSessionId: number | null = null;
      if (rawSessionId !== undefined && rawSessionId !== null) {
        if (typeof rawSessionId !== "number" || !Number.isInteger(rawSessionId) || rawSessionId <= 0) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Invalid sessionId.",
            violations: [{ field: "sessionId", message: "must be positive integer" }],
          });
          return;
        }
        requestedSessionId = rawSessionId;
      }

      const studentCode = resolveStudentScope(entry, req, res, locale, targetStudentCode);
      if (!studentCode) {
        return;
      }

      const target = findDeskWithRoom(deskId);
      if (!target) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Desk not found",
          detail: `Desk ${deskId} does not exist.`,
        });
        return;
      }
      let session: InternalDeskSession | undefined;
      if (requestedSessionId !== null) {
        const byId = deskSessions.find((s) => s.sessionId === requestedSessionId);
        if (!byId || byId.deskId !== deskId) {
          sendProblem(req, res, {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "Desk session not found",
            detail: `Desk session ${requestedSessionId} was not found for desk ${deskId}.`,
          });
          return;
        }
        if (byId.studentCode !== studentCode) {
          sendForbidden(req, res, locale, "Cannot leave another student's desk session.");
          return;
        }
        if (byId.status !== "ACTIVE") {
          sendProblem(req, res, {
            status: 409,
            code: "INVALID_STATE_TRANSITION",
            title: "Desk session already closed",
            detail: `Desk session ${requestedSessionId} has status ${byId.status}.`,
          });
          return;
        }
        session = byId;
      } else {
        session = deskSessions.find(
          (s) => s.deskId === deskId && s.studentCode === studentCode && s.status === "ACTIVE",
        );
      }
      if (!session) {
        sendProblem(req, res, {
          status: 409,
          code: "INVALID_STATE_TRANSITION",
          title: "No active desk session",
          detail: "No active session found for this student and desk.",
        });
        return;
      }
      session.status = "LEFT";
      session.endedAt = new Date().toISOString();
      target.desk.freePorts = Math.min(target.desk.totalPorts, target.desk.freePorts + session.portCount);
      let restored = session.portCount;
      for (const port of target.desk.ports) {
        if (restored > 0 && port.status === "IN_USE") {
          port.status = "AVAILABLE";
          restored -= 1;
        }
      }
      if (target.desk.freePorts > 0 && target.desk.status === "IN_USE") {
        target.desk.status = "AVAILABLE";
        target.desk.activeHolderMasked = null;
      }
      const responsePayload: DeskSessionResponse = {
        sessionId: session.sessionId,
        deskId: session.deskId,
        deskCode: session.deskCode,
        roomCode: session.roomCode,
        status: session.status,
        checkedInAt: session.checkedInAt,
        autoResetAt: session.autoResetAt,
        endedAt: session.endedAt,
      };
      sendJson(req, res, 200, responsePayload);
      return;
    }

    // Student desk report (/api/v1/desks/{id}/report & /api/v1/student/desks/{id}/report)
    const reportMatch = pathname.match(/^\/api\/v1\/(?:student\/)?desks\/(\d+)\/report$/);
    if (method === "POST" && reportMatch) {
      const entry = requireStudentOrAdmin(req, res, locale);
      if (!entry) {
        return;
      }
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const deskId = Number.parseInt(reportMatch[1] ?? "0", 10);
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
        });
        return;
      }
      if (!isRecord(body)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Request body must be a JSON object.",
        });
        return;
      }

      if (
        rejectNullByteFields(req, res, [
          ["studentCode", body["studentCode"]],
          ["reportedStatus", body["reportedStatus"]],
          ["note", body["note"]],
        ])
      ) {
        return;
      }

      const rawStudentCode = body["studentCode"];
      let targetStudentCode: string | null = null;
      if (rawStudentCode !== undefined && rawStudentCode !== null) {
        if (typeof rawStudentCode !== "string" || !STUDENT_CODE_REGEX.test(rawStudentCode.trim())) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Invalid studentCode.",
            violations: [{ field: "studentCode", message: "must match HUST student code format" }],
          });
          return;
        }
        targetStudentCode = rawStudentCode.trim();
      }

      const reportedStatus =
        typeof body["reportedStatus"] === "string" ? body["reportedStatus"].trim() : "";
      const note = typeof body["note"] === "string" ? body["note"].trim() : null;
      const allowedReports = new Set(["AVAILABLE", "IN_USE", "MAINTENANCE"]);
      if (!allowedReports.has(reportedStatus)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Request validation failed",
          detail: "Invalid desk report fields.",
          violations: [
            { field: "reportedStatus", message: "must be AVAILABLE, IN_USE, or MAINTENANCE" },
          ],
        });
        return;
      }

      const studentCode = resolveStudentScope(entry, req, res, locale, targetStudentCode);
      if (!studentCode) {
        return;
      }

      const target = findDeskWithRoom(deskId);
      if (!target) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Desk not found",
          detail: `Desk ${deskId} does not exist.`,
        });
        return;
      }

      const typedStatus = reportedStatus as ReportedDeskStatus;
      const duplicateOpenReport = deskReports.some(
        (r) =>
          r.deskId === target.desk.id &&
          r.studentCode === studentCode &&
          r.status === "OPEN",
      );
      if (duplicateOpenReport) {
        sendProblem(req, res, {
          status: 409,
          code: "INVALID_STATE_TRANSITION",
          title: "Duplicate open report",
          detail: "You already have an open report on this desk.",
        });
        return;
      }

      const nowIso = new Date().toISOString();
      deskReports.push({
        id: nextReportId++,
        deskId: target.desk.id,
        studentCode,
        reportedStatus: typedStatus,
        note,
        status: "OPEN",
        createdAt: nowIso,
        resolvedAt: null,
        resolvedBy: null,
        resolutionNote: null,
      });

      const hasActiveSession = deskSessions.some(
        (s) => s.deskId === target.desk.id && s.status === "ACTIVE",
      );
      const isPermanentMaintenance =
        target.desk.status === "MAINTENANCE" && !crowdOverrides.has(target.desk.id);

      if (target.desk.hasOutlet && !hasActiveSession && !isPermanentMaintenance) {
        const cutoffMs = Date.now() - 60 * 60 * 1000;
        const distinctReporters = new Set(
          deskReports
            .filter(
              (r) =>
                r.deskId === target.desk.id &&
                r.status === "OPEN" &&
                r.reportedStatus === typedStatus &&
                Date.parse(r.createdAt) >= cutoffMs,
            )
            .map((r) => r.studentCode),
        );
        if (distinctReporters.size >= 2) {
          target.desk.lastVerifiedAt = nowIso;
          if (typedStatus === "MAINTENANCE" || typedStatus === "IN_USE") {
            target.desk.status = typedStatus;
            target.desk.freePorts = 0;
            target.desk.activeHolderMasked = null;
            for (const port of target.desk.ports) {
              port.status = typedStatus === "MAINTENANCE" ? "MAINTENANCE" : "IN_USE";
            }
            crowdOverrides.set(target.desk.id, typedStatus);
          } else if (typedStatus === "AVAILABLE" && crowdOverrides.has(target.desk.id)) {
            target.desk.status = "AVAILABLE";
            target.desk.activeHolderMasked = null;
            for (const port of target.desk.ports) {
              port.status = "AVAILABLE";
            }
            target.desk.freePorts = target.desk.totalPorts;
            crowdOverrides.delete(target.desk.id);
          }
        }
      }

      sendJson(req, res, 200, target.desk);
      return;
    }

    // Active desk (/api/v1/students/{code}/active-desk & /api/v1/student/active-desk)
    const activeDeskPathMatch = pathname.match(/^\/api\/v1\/students\/([^/]+)\/active-desk$/);
    if (method === "GET" && (activeDeskPathMatch || pathname === "/api/v1/student/active-desk")) {
      const entry = requireStudentOrAdmin(req, res, locale);
      if (!entry) {
        return;
      }
      const rawQueryCode = parsedUrl.searchParams.get("studentCode");
      const targetParam = activeDeskPathMatch
        ? decodeURIComponent(activeDeskPathMatch[1] ?? "")
        : rawQueryCode !== null
          ? rawQueryCode.trim()
          : null;

      const studentCode = resolveStudentScope(entry, req, res, locale, targetParam);
      if (!studentCode) {
        return;
      }
      const session = deskSessions.find(
        (s) => s.studentCode === studentCode && s.status === "ACTIVE",
      );
      if (!session) {
        res.writeHead(204, {
          ...OWASP_HEADERS,
          ...(pathname.startsWith("/api/v1/student/")
            ? { "Cache-Control": "no-store", Pragma: "no-cache" }
            : {}),
        });
        res.end();
        return;
      }
      sendJson(req, res, 200, {
        sessionId: session.sessionId,
        deskId: session.deskId,
        deskCode: session.deskCode,
        roomCode: session.roomCode,
        status: session.status,
        checkedInAt: session.checkedInAt,
        autoResetAt: session.autoResetAt,
      });
      return;
    }

    if (method === "GET" && pathname === "/api/v1/counters") {
      const buildingCode = parsedUrl.searchParams.get("buildingCode")?.trim() || undefined;
      sendJson(req, res, 200, formatCounters(buildingCode), PUBLIC_CACHE_HEADERS, true);
      return;
    }

    if (method === "GET" && pathname === "/api/v1/lending/policy") {
      const candidateDurations = [30, 60, 90, 120, 180, 240, 300, 360, 420, 480];
      const allowedDurationsMinutes = candidateDurations.filter(
        (m) => m <= lendingSettings.maxLoanDurationMinutes,
      );
      sendJson(
        req,
        res,
        200,
        {
          allowedDurationsMinutes,
          defaultDurationMinutes: 120,
          maxLoanDurationMinutes: lendingSettings.maxLoanDurationMinutes,
          extensionWindowMinutes: lendingSettings.extensionWindowMinutes,
          loanReminderMinutes: lendingSettings.loanReminderMinutes,
        },
        PUBLIC_CACHE_HEADERS,
        true,
      );
      return;
    }

    // Create hold (/api/v1/holds & /api/v1/student/holds)
    if (method === "POST" && (pathname === "/api/v1/holds" || pathname === "/api/v1/student/holds")) {
      const entry = requireStudentOrAdmin(req, res, locale);
      if (!entry) {
        return;
      }
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
        });
        return;
      }
      if (!isRecord(body)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Request body must be a JSON object.",
        });
        return;
      }

      const counterId = typeof body["counterId"] === "number" ? body["counterId"] : -1;
      if (rejectNullByteFields(req, res, [["studentCode", body["studentCode"]]])) {
        return;
      }

      const rawStudentCode = body["studentCode"];
      const needExtensionCord =
        typeof body["needExtensionCord"] === "boolean" ? body["needExtensionCord"] : false;
      const batteryPct = body["laptopBatteryPercent"];

      const violations: ValidationViolation[] = [];
      const parsedRequestedMinutes = validateRequestedLoanMinutes(
        body["requestedLoanMinutes"],
        lendingSettings.maxLoanDurationMinutes,
        violations,
      );
      const requestedLoanMinutes = parsedRequestedMinutes ?? 120;
      if (!Number.isInteger(counterId) || counterId <= 0) {
        violations.push({ field: "counterId", message: "must be positive integer" });
      }
      let targetStudentCode: string | null = null;
      if (rawStudentCode !== undefined && rawStudentCode !== null) {
        if (typeof rawStudentCode !== "string" || !STUDENT_CODE_REGEX.test(rawStudentCode.trim())) {
          violations.push({ field: "studentCode", message: "must match HUST MSSV or 6-20 char ID" });
        } else {
          targetStudentCode = rawStudentCode.trim();
        }
      }
      if (
        batteryPct !== undefined &&
        batteryPct !== null &&
        (typeof batteryPct !== "number" ||
          !Number.isFinite(batteryPct) ||
          batteryPct < 0 ||
          batteryPct > 100)
      ) {
        violations.push({ field: "laptopBatteryPercent", message: "must be between 0 and 100" });
      }
      if (violations.length > 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Request validation failed",
          detail: "Hold request fields failed validation.",
          violations,
        });
        return;
      }

      const studentCode = resolveStudentScope(entry, req, res, locale, targetStudentCode);
      if (!studentCode) {
        return;
      }

      const counter = counters.find((c) => c.id === counterId);
      if (!counter) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Counter not found",
          detail: `Counter ${counterId} was not found.`,
        });
        return;
      }

      // Expire stale holds first before checking active hold limit.
      const nowMs = Date.now();
      for (const h of holds) {
        if (h.studentCode === studentCode && h.status === "HELD" && Date.parse(h.expiresAt) <= nowMs) {
          h.status = "EXPIRED";
          const heldCounter = counters.find((c) => c.id === h.counterId);
          if (heldCounter) {
            heldCounter.availableBatteries = Math.min(
              heldCounter.totalBatteries,
              heldCounter.availableBatteries + 1,
            );
            if (h.needExtensionCord) {
              heldCounter.availableExtensionCords = Math.min(
                heldCounter.totalExtensionCords,
                heldCounter.availableExtensionCords + 1,
              );
            }
          }
          emitStudentLendingEvent({
            eventType: "HOLD_EXPIRED",
            studentCode: h.studentCode,
            holdId: h.holdId,
            loanId: null,
            counterCode: h.counterCode,
            batterySerial: null,
            occurredAt: new Date(nowMs).toISOString(),
          });
        }
      }

      const hasActiveHold = holds.some((h) => h.studentCode === studentCode && h.status === "HELD");
      const hasActiveLoan = loans.some(
        (l) => l.studentCode === studentCode && (l.status === "ACTIVE" || l.status === "OVERDUE"),
      );
      if (hasActiveHold || hasActiveLoan) {
        sendProblem(req, res, {
          status: 409,
          code: "ACTIVE_LIMIT_REACHED",
          title: "Active hold or loan limit reached",
          detail: "Student already has an active hold or power bank loan.",
        });
        return;
      }
      if (
        counter.availableBatteries <= 0 ||
        (needExtensionCord && counter.availableExtensionCords <= 0)
      ) {
        const alternatives = rankAvailableAlternatives(counter, needExtensionCord);
        sendProblem(req, res, {
          status: 409,
          code: "OUT_OF_STOCK",
          title: "Counter out of 100W power banks",
          detail: localizedMessage(locale, {
            vi: `Quầy ${counter.code} hiện hết pin dự phòng 100W.`,
            en: `Counter ${counter.code} currently has 0 available 100W power banks.`,
            ja: `カウンター ${counter.code} の100Wモバイルバッテリー在庫が0です。`,
          }),
          suggestedAlternatives: alternatives,
        });
        return;
      }

      counter.availableBatteries -= 1;
      if (needExtensionCord) {
        counter.availableExtensionCords -= 1;
      }
      const holdId = nextHoldId++;
      const pickupCode = `PL-${String(holdId).padStart(4, "0")}`;
      const record: InternalHoldRecord = {
        holdId,
        pickupCode,
        qrPayload: `powerlink://hold/${pickupCode}/${studentCode}`,
        counterCode: counter.code,
        status: "HELD",
        needExtensionCord,
        requestedLoanMinutes,
        heldAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(nowMs + HOLD_TTL_MS).toISOString(),
        counterId: counter.id,
        studentCode,
      };
      holds.push(record);
      const responsePayload: HoldResponse = {
        holdId: record.holdId,
        pickupCode: record.pickupCode,
        qrPayload: record.qrPayload,
        counterCode: record.counterCode,
        status: record.status,
        needExtensionCord: record.needExtensionCord,
        requestedLoanMinutes: record.requestedLoanMinutes,
        heldAt: record.heldAt,
        expiresAt: record.expiresAt,
      };
      emitStudentLendingEvent({
        eventType: "HOLD_CREATED",
        studentCode: record.studentCode,
        holdId: record.holdId,
        loanId: null,
        counterCode: record.counterCode,
        batterySerial: null,
        occurredAt: record.heldAt,
      });
      sendJson(req, res, 201, responsePayload);
      return;
    }

    // Cancel hold (/api/v1/holds/{id} & /api/v1/student/holds/{id})
    const deleteHoldMatch = pathname.match(/^\/api\/v1\/(?:student\/)?holds\/(\d+)$/);
    if (method === "DELETE" && deleteHoldMatch) {
      const entry = requireStudentOrAdmin(req, res, locale);
      if (!entry) {
        return;
      }
      const holdId = Number.parseInt(deleteHoldMatch[1] ?? "0", 10);
      const queryStudentRaw = parsedUrl.searchParams.get("studentCode");
      const queryStudent =
        queryStudentRaw !== null && queryStudentRaw.trim().length > 0
          ? queryStudentRaw.trim()
          : null;

      const callerCode = resolveStudentScope(entry, req, res, locale, queryStudent);
      if (!callerCode) {
        return;
      }
      const hold = holds.find((h) => h.holdId === holdId);
      if (!hold) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Hold not found",
          detail: `Hold ${holdId} does not exist.`,
        });
        return;
      }
      if (hold.studentCode !== callerCode) {
        sendForbidden(req, res, locale, "Cannot cancel another student's hold.");
        return;
      }
      if (hold.status === "EXPIRED" || (hold.status === "HELD" && Date.now() >= Date.parse(hold.expiresAt))) {
        hold.status = "EXPIRED";
        sendProblem(req, res, {
          status: 409,
          code: "HOLD_EXPIRED",
          title: "Hold expired",
          detail: `Hold ${holdId} has already expired.`,
        });
        return;
      }
      if (hold.status !== "HELD") {
        sendProblem(req, res, {
          status: 409,
          code: "INVALID_STATE_TRANSITION",
          title: "Hold cannot be cancelled",
          detail: `Hold ${holdId} is currently ${hold.status}.`,
        });
        return;
      }

      hold.status = "CANCELLED";
      const counter = counters.find((c) => c.id === hold.counterId);
      if (counter) {
        counter.availableBatteries = Math.min(counter.totalBatteries, counter.availableBatteries + 1);
        if (hold.needExtensionCord) {
          counter.availableExtensionCords = Math.min(
            counter.totalExtensionCords,
            counter.availableExtensionCords + 1,
          );
        }
      }
      const responsePayload: HoldResponse = {
        holdId: hold.holdId,
        pickupCode: hold.pickupCode,
        qrPayload: hold.qrPayload,
        counterCode: hold.counterCode,
        status: hold.status,
        needExtensionCord: hold.needExtensionCord,
        requestedLoanMinutes: hold.requestedLoanMinutes,
        heldAt: hold.heldAt,
        expiresAt: hold.expiresAt,
      };
      emitStudentLendingEvent({
        eventType: "HOLD_CANCELLED",
        studentCode: hold.studentCode,
        holdId: hold.holdId,
        loanId: null,
        counterCode: hold.counterCode,
        batterySerial: null,
      });
      sendJson(req, res, 200, responsePayload);
      return;
    }

    // Extend loan (/api/v1/loans/{id}/extend & /api/v1/student/loans/{id}/extend)
    const extendMatch = pathname.match(/^\/api\/v1\/(?:student\/)?loans\/(\d+)\/extend$/);
    if (method === "POST" && extendMatch) {
      const entry = requireStudentOrAdmin(req, res, locale);
      if (!entry) {
        return;
      }
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const loanId = Number.parseInt(extendMatch[1] ?? "0", 10);
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
        });
        return;
      }
      if (!isRecord(body)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Request body must be a JSON object.",
        });
        return;
      }
      if (rejectNullByteFields(req, res, [["studentCode", body["studentCode"]]])) {
        return;
      }

      const rawStudentCode = body["studentCode"];
      const extendMinutes = typeof body["extendMinutes"] === "number" ? body["extendMinutes"] : -1;
      const violations: ValidationViolation[] = [];
      let targetStudentCode: string | null = null;
      if (rawStudentCode !== undefined && rawStudentCode !== null) {
        if (typeof rawStudentCode !== "string" || !STUDENT_CODE_REGEX.test(rawStudentCode.trim())) {
          violations.push({ field: "studentCode", message: "must match HUST MSSV or 6-20 char ID" });
        } else {
          targetStudentCode = rawStudentCode.trim();
        }
      }
      if (extendMinutes !== 30 && extendMinutes !== 60) {
        violations.push({ field: "extendMinutes", message: "must be 30 or 60" });
      }
      if (violations.length > 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Request validation failed",
          detail: "One or more request fields failed validation.",
          violations,
        });
        return;
      }
      const caller = resolveStudentScope(entry, req, res, locale, targetStudentCode);
      if (!caller) {
        return;
      }

      const loan = loans.find((l) => l.loanId === loanId);
      if (!loan) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Loan not found",
          detail: `Loan ${loanId} does not exist.`,
        });
        return;
      }
      if (loan.studentCode !== caller) {
        sendForbidden(req, res, locale, "Cannot extend another student's loan.");
        return;
      }
      const nowMs = resolveMockLoanNowMs(req);
      const remainingMs = Date.parse(loan.dueAt) - nowMs;
      if (
        loan.status !== "ACTIVE" ||
        loan.extensionCount >= loan.maxExtensions ||
        remainingMs <= 0
      ) {
        sendProblem(req, res, {
          status: 409,
          code: "INVALID_STATE_TRANSITION",
          title: "Loan extension denied",
          detail: "Loan is not active, expired, or reached maximum extensions.",
        });
        return;
      }
      if (remainingMs > lendingSettings.extensionWindowMinutes * 60_000) {
        sendProblem(req, res, {
          status: 409,
          code: "EXTENSION_WINDOW_NOT_OPEN",
          title: "Extension window not open",
          detail: localizedMessage(locale, {
            vi: `Chỉ được gia hạn trong ${lendingSettings.extensionWindowMinutes} phút cuối trước hạn trả.`,
            en: `Loan extension opens only in the final ${lendingSettings.extensionWindowMinutes} minutes before due time.`,
            ja: `延長は返却期限の残り${lendingSettings.extensionWindowMinutes}分以内でのみ可能です。`,
          }),
        });
        return;
      }
      const counter = counters.find((c) => c.id === loan.counterId);
      if (!counter || counter.availableBatteries <= 0) {
        sendProblem(req, res, {
          status: 409,
          code: "OUT_OF_STOCK",
          title: "Insufficient spare stock for extension",
          detail: "Counter has no spare 100W power banks to permit loan extension.",
          ...(counter ? { suggestedAlternatives: rankAvailableAlternatives(counter, false) } : {}),
        });
        return;
      }
      const currentDueMs = Date.parse(loan.dueAt);
      loan.dueAt = new Date(currentDueMs + extendMinutes * 60_000).toISOString();
      loan.extensionCount += 1;
      const responsePayload: LoanResponse = {
        loanId: loan.loanId,
        studentCode: loan.studentCode,
        counterCode: loan.counterCode,
        batterySerial: loan.batterySerial,
        batteryChargePercent: loan.batteryChargePercent,
        hasExtensionCord: loan.hasExtensionCord,
        requestedLoanMinutes: loan.requestedLoanMinutes,
        status: loan.status,
        checkedOutAt: loan.checkedOutAt,
        dueAt: loan.dueAt,
        returnedAt: loan.returnedAt ?? null,
        extensionCount: loan.extensionCount,
        maxExtensions: loan.maxExtensions,
      };
      emitStudentLendingEvent({
        eventType: "LOAN_EXTENDED",
        studentCode: loan.studentCode,
        holdId: null,
        loanId: loan.loanId,
        counterCode: loan.counterCode,
        batterySerial: loan.batterySerial,
      });
      sendJson(req, res, 200, responsePayload);
      return;
    }

    // Lending status (/api/v1/students/{code}/lending-status & /api/v1/student/lending-status)
    const lendingStatusMatch = pathname.match(/^\/api\/v1\/students\/([^/]+)\/lending-status$/);
    if (method === "GET" && (lendingStatusMatch || pathname === "/api/v1/student/lending-status")) {
      const entry = requireStudentOrAdmin(req, res, locale);
      if (!entry) {
        return;
      }
      const rawQueryCode = parsedUrl.searchParams.get("studentCode");
      const targetParam = lendingStatusMatch
        ? decodeURIComponent(lendingStatusMatch[1] ?? "")
        : rawQueryCode !== null
          ? rawQueryCode.trim()
          : null;

      const studentCode = resolveStudentScope(entry, req, res, locale, targetParam);
      if (!studentCode) {
        return;
      }
      const activeHold = holds.find((h) => h.studentCode === studentCode && h.status === "HELD") ?? null;
      const activeLoan =
        loans.find(
          (l) => l.studentCode === studentCode && (l.status === "ACTIVE" || l.status === "OVERDUE"),
        ) ?? null;
      const history = loans
        .filter((l) => l.studentCode === studentCode && l.status === "RETURNED")
        .map((l) => ({
          loanId: l.loanId,
          studentCode: l.studentCode,
          counterCode: l.counterCode,
          batterySerial: l.batterySerial,
          batteryChargePercent: l.batteryChargePercent,
          hasExtensionCord: l.hasExtensionCord,
          requestedLoanMinutes: l.requestedLoanMinutes,
          status: l.status,
          checkedOutAt: l.checkedOutAt,
          dueAt: l.dueAt,
          returnedAt: l.returnedAt ?? null,
          extensionCount: l.extensionCount,
          maxExtensions: l.maxExtensions,
        }));
      sendJson(req, res, 200, { activeHold, activeLoan, history });
      return;
    }

    if (method === "GET" && pathname === "/api/v1/me/lending/events") {
      const entry = requireStudentOrAdmin(req, res, locale);
      if (!entry) {
        return;
      }
      const studentCode = resolveStudentScope(entry, req, res, locale, null);
      if (!studentCode) {
        return;
      }

      const corsOrigin = getCorsOrigin(req);
      res.writeHead(200, {
        ...OWASP_HEADERS,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
        Pragma: "no-cache",
        Connection: "keep-alive",
        ...(corsOrigin
          ? {
              "Access-Control-Allow-Origin": corsOrigin,
              "Access-Control-Allow-Credentials": "true",
              Vary: "Origin",
            }
          : {}),
      });

      const list = studentSseSubscribers.get(studentCode) ?? [];
      while (list.length >= MAX_SSE_EMITTERS_PER_STUDENT) {
        const oldest = list[0];
        if (!oldest) {
          break;
        }
        closeSseSubscriber(oldest);
      }

      const sub: StudentSseSubscriber = {
        id: nextSseSubscriberId++,
        studentCode,
        ...(entry.userId !== undefined ? { userId: entry.userId } : {}),
        username: entry.subject,
        res,
        heartbeatTimer: setInterval(() => {
          if (res.writableEnded || res.destroyed) {
            closeSseSubscriber(sub);
            return;
          }
          try {
            res.write(":heartbeat\n\n");
          } catch {
            closeSseSubscriber(sub);
          }
        }, SSE_HEARTBEAT_INTERVAL_MS),
      };
      sub.heartbeatTimer.unref();

      const updatedList = studentSseSubscribers.get(studentCode) ?? [];
      updatedList.push(sub);
      studentSseSubscribers.set(studentCode, updatedList);

      const handleDisconnect = () => {
        closeSseSubscriber(sub);
      };
      req.on("close", handleDisconnect);
      res.on("close", handleDisconnect);
      res.on("error", handleDisconnect);

      try {
        res.write('event: connected\ndata: {"status":"connected"}\n\n');
      } catch {
        closeSseSubscriber(sub);
      }
      return;
    }

    // Staff endpoints (/api/v1/staff/** — ROLE_STAFF or ROLE_ADMIN)
    if (method === "GET" && pathname === "/api/v1/staff/loans/lookup") {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      const studentFilter = parsedUrl.searchParams.get("studentCode")?.trim() || undefined;
      const loanQrFilter = parsedUrl.searchParams.get("loanQr")?.trim() || undefined;
      if (rejectNullByteFields(req, res, [["studentCode", studentFilter], ["loanQr", loanQrFilter]])) {
        return;
      }
      if (!studentFilter && !loanQrFilter) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid loan lookup query",
          detail: "Either studentCode or loanQr is required.",
          violations: [{ field: "studentCode", message: "studentCode or loanQr must be provided" }],
        });
        return;
      }
      if (studentFilter && loanQrFilter) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid loan lookup query",
          detail: "Provide only one of studentCode or loanQr.",
          violations: [{ field: "loanQr", message: "must not be combined with studentCode" }],
        });
        return;
      }
      if (studentFilter && !STUDENT_CODE_REGEX.test(studentFilter)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid studentCode",
          detail: "studentCode does not match HUST format.",
          violations: [{ field: "studentCode", message: "must match HUST student code format" }],
        });
        return;
      }

      const activeLoans = loans.filter((l) => l.status === "ACTIVE" || l.status === "OVERDUE");
      let matched: InternalLoanRecord[] = [];
      if (studentFilter) {
        const lower = studentFilter.toLowerCase();
        matched = activeLoans.filter((l) => l.studentCode.toLowerCase() === lower);
      } else if (loanQrFilter) {
        const holdLookupMatch =
          loanQrFilter.length <= 160 ? LOOKUP_HOLD_URI_REGEX.exec(loanQrFilter) : null;
        const embeddedPickup = (holdLookupMatch?.[1] ?? "").toUpperCase();
        const embeddedStudent = holdLookupMatch?.[2] ?? "";
        if (!holdLookupMatch || !STUDENT_CODE_REGEX.test(embeddedStudent)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid loanQr",
            detail: "Invalid loanQr: provide exact studentCode or full student-bound hold QR payload.",
            violations: [
              {
                field: "loanQr",
                message: "must be a full student-bound hold QR payload (powerlink://hold/PL-xxxx/studentCode)",
              },
            ],
          });
          return;
        }
        const canonicalQr = `powerlink://hold/${embeddedPickup}/${embeddedStudent}`;
        const matchingHolds = holds.filter(
          (h) =>
            h.studentCode.toLowerCase() === embeddedStudent.toLowerCase() &&
            (h.qrPayload.toLowerCase() === canonicalQr.toLowerCase() ||
              h.pickupCode.toUpperCase() === embeddedPickup),
        );
        const holdIds = new Set(matchingHolds.map((h) => h.holdId));
        matched = activeLoans.filter(
          (l) =>
            l.holdId !== null &&
            holdIds.has(l.holdId) &&
            l.studentCode.toLowerCase() === embeddedStudent.toLowerCase(),
        );
      }

      const payload: StaffLoanLookupView[] = matched.map((l) => ({
        loanId: l.loanId,
        studentCode: l.studentCode,
        counterId: l.counterId,
        counterCode: l.counterCode,
        batterySerial: l.batterySerial,
        status: l.status,
        checkedOutAt: l.checkedOutAt,
        dueAt: l.dueAt,
        hasExtensionCord: l.hasExtensionCord,
      }));
      sendJson(req, res, 200, payload, { "Cache-Control": "no-store" });
      return;
    }

    if (method === "GET" && pathname === "/api/v1/staff/loans") {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      const counterIdRaw = parsedUrl.searchParams.get("counterId");
      const statusRaw = parsedUrl.searchParams.get("status")?.trim().toUpperCase();
      const studentFilter = parsedUrl.searchParams.get("studentCode")?.trim() || undefined;
      const violations: ValidationViolation[] = [];
      let counterIdFilter: number | undefined;
      if (counterIdRaw !== null && counterIdRaw.length > 0) {
        const parsed = Number.parseInt(counterIdRaw, 10);
        if (!Number.isInteger(parsed) || parsed <= 0 || String(parsed) !== counterIdRaw.trim()) {
          violations.push({ field: "counterId", message: "must be positive integer" });
        } else {
          counterIdFilter = parsed;
        }
      }
      const allowedLoanStatuses = new Set(["ACTIVE", "RETURNED", "OVERDUE"]);
      const requestedStatuses = statusRaw
        ? statusRaw
            .split(",")
            .map((item) => item.trim())
            .filter((item) => item.length > 0)
        : [];
      if (
        (statusRaw !== undefined && requestedStatuses.length === 0) ||
        requestedStatuses.some((item) => !allowedLoanStatuses.has(item))
      ) {
        violations.push({ field: "status", message: "must be ACTIVE, RETURNED, or OVERDUE" });
      }
      if (violations.length > 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid staff loans query",
          detail: "One or more staff loans query parameters are invalid.",
          violations,
        });
        return;
      }
      const scope = resolveScopedCounterId(staff, counterIdFilter, req, res, locale);
      if (!scope.ok) {
        return;
      }
      const effectiveCounterIdFilter = scope.counterId;
      const statusFilterSet = new Set(requestedStatuses);
      const result: LoanResponse[] = loans
        .filter((l) =>
          effectiveCounterIdFilter === undefined ? true : l.counterId === effectiveCounterIdFilter,
        )
        .filter((l) => (statusFilterSet.size === 0 ? true : statusFilterSet.has(l.status)))
        .filter((l) => (studentFilter === undefined ? true : l.studentCode === studentFilter))
        .map((l) => ({
          loanId: l.loanId,
          studentCode: l.studentCode,
          counterCode: l.counterCode,
          batterySerial: l.batterySerial,
          batteryChargePercent: l.batteryChargePercent,
          hasExtensionCord: l.hasExtensionCord,
          requestedLoanMinutes: l.requestedLoanMinutes,
          status: l.status,
          checkedOutAt: l.checkedOutAt,
          dueAt: l.dueAt,
          returnedAt: l.returnedAt ?? null,
          extensionCount: l.extensionCount,
          maxExtensions: l.maxExtensions,
        }));
      sendJson(req, res, 200, result, { "Cache-Control": "no-store" });
      return;
    }

    if (method === "GET" && pathname === "/api/v1/staff/holds") {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      const counterIdRaw = parsedUrl.searchParams.get("counterId");
      const studentFilter = parsedUrl.searchParams.get("studentCode")?.trim() || undefined;
      const statusFilter = parsedUrl.searchParams.get("status")?.trim().toUpperCase() || "HELD";
      let requestedCounterId: number | undefined;
      if (counterIdRaw !== null && counterIdRaw.length > 0) {
        const parsed = Number.parseInt(counterIdRaw, 10);
        if (!Number.isInteger(parsed) || parsed <= 0) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid counterId",
            detail: "counterId must be a positive integer.",
          });
          return;
        }
        requestedCounterId = parsed;
      }
      const scope = resolveScopedCounterId(staff, requestedCounterId, req, res, locale);
      if (!scope.ok) {
        return;
      }
      const nowMs = Date.now();
      const staffHolds: Array<StaffHoldView & { studentName: string | null }> = holds
        .filter((h) => (scope.counterId === undefined ? true : h.counterId === scope.counterId))
        .filter((h) => h.status === statusFilter)
        .filter((h) => statusFilter !== "HELD" || Date.parse(h.expiresAt) > nowMs)
        .filter((h) => (studentFilter === undefined ? true : h.studentCode === studentFilter))
        .map((h) => ({
          holdId: h.holdId,
          counterId: h.counterId,
          counterCode: h.counterCode,
          studentCode: h.studentCode,
          studentName: findStudentDisplayName(h.studentCode),
          pickupCode: h.pickupCode,
          qrPayload: h.qrPayload,
          needExtensionCord: h.needExtensionCord,
          laptopBatteryPercent: h.laptopBatteryPercent ?? null,
          requestedLoanMinutes: h.requestedLoanMinutes,
          status: h.status,
          heldAt: h.heldAt,
          expiresAt: h.expiresAt,
        }));
      sendJson(req, res, 200, staffHolds, { "Cache-Control": "no-store" });
      return;
    }

    if (method === "GET" && pathname === "/api/v1/staff/checkout-preview") {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      const counterIdRaw = parsedUrl.searchParams.get("counterId");
      const studentCodeOrQrRaw = parsedUrl.searchParams.get("studentCodeOrQr");
      const holdIdRaw = parsedUrl.searchParams.get("holdId");
      const needExtensionCordRaw = parsedUrl.searchParams.get("needExtensionCord");
      const requestedLoanMinutesRaw = parsedUrl.searchParams.get("requestedLoanMinutes");

      if (rejectNullByteFields(req, res, [["studentCodeOrQr", studentCodeOrQrRaw]])) {
        return;
      }

      const violations: ValidationViolation[] = [];
      let counterId = -1;
      if (!counterIdRaw || counterIdRaw.trim().length === 0) {
        violations.push({ field: "counterId", message: "counterId is required" });
      } else {
        const parsedCounter = Number.parseInt(counterIdRaw.trim(), 10);
        if (
          !Number.isInteger(parsedCounter) ||
          parsedCounter <= 0 ||
          String(parsedCounter) !== counterIdRaw.trim()
        ) {
          violations.push({ field: "counterId", message: "must be positive integer" });
        } else {
          counterId = parsedCounter;
        }
      }

      const studentCodeOrQr = studentCodeOrQrRaw?.trim() ?? "";
      if (studentCodeOrQr.length === 0) {
        violations.push({ field: "studentCodeOrQr", message: "must not be blank" });
      } else if (studentCodeOrQr.length > 255) {
        violations.push({ field: "studentCodeOrQr", message: "must not exceed 255 characters" });
      }

      let holdId: number | undefined;
      if (holdIdRaw !== null && holdIdRaw.trim().length > 0) {
        const parsedHold = Number.parseInt(holdIdRaw.trim(), 10);
        if (
          !Number.isInteger(parsedHold) ||
          parsedHold <= 0 ||
          String(parsedHold) !== holdIdRaw.trim()
        ) {
          violations.push({ field: "holdId", message: "must be positive integer" });
        } else {
          holdId = parsedHold;
        }
      }

      let needExtensionCord: boolean | undefined;
      if (needExtensionCordRaw !== null && needExtensionCordRaw.trim().length > 0) {
        const normalizedBool = needExtensionCordRaw.trim().toLowerCase();
        if (normalizedBool === "true") {
          needExtensionCord = true;
        } else if (normalizedBool === "false") {
          needExtensionCord = false;
        } else {
          violations.push({ field: "needExtensionCord", message: "must be true or false" });
        }
      }

      let requestedLoanMinutes: number | undefined;
      if (requestedLoanMinutesRaw !== null && requestedLoanMinutesRaw.trim().length > 0) {
        const parsedMinutes = Number.parseInt(requestedLoanMinutesRaw.trim(), 10);
        if (String(parsedMinutes) !== requestedLoanMinutesRaw.trim()) {
          violations.push({
            field: "requestedLoanMinutes",
            message: `must be a multiple of 30 between 30 and ${lendingSettings.maxLoanDurationMinutes}`,
          });
        } else {
          requestedLoanMinutes = validateRequestedLoanMinutes(
            parsedMinutes,
            lendingSettings.maxLoanDurationMinutes,
            violations,
          );
        }
      }

      if (violations.length > 0) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Checkout preview parameters failed validation.",
            violations,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      const scope = resolveScopedCounterId(staff, counterId, req, res, locale);
      if (!scope.ok) {
        return;
      }

      const normalizedLookup = normalizeCheckoutLookup(studentCodeOrQr);
      if (normalizedLookup.kind === "INVALID") {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid studentCodeOrQr",
            detail: "Invalid studentCodeOrQr.",
            violations: [
              {
                field: "studentCodeOrQr",
                message: "must be valid student code or active hold QR",
              },
            ],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      const effectiveHoldId =
        holdId !== undefined
          ? holdId
          : normalizedLookup.kind === "LEGACY_HOLD_URI"
            ? normalizedLookup.holdId
            : undefined;

      const nowMs = Date.now();
      let resolvedStudent = normalizedLookup.studentCode ?? studentCodeOrQr;
      let linkedHold: InternalHoldRecord | undefined;

      if (effectiveHoldId !== undefined) {
        const hold = holds.find((h) => h.holdId === effectiveHoldId);
        if (!hold) {
          sendProblem(
            req,
            res,
            {
              status: 404,
              code: "RESOURCE_NOT_FOUND",
              title: "Hold not found",
              detail: `Hold not found: ${effectiveHoldId}`,
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
        if (hold.counterId !== counterId) {
          sendProblem(
            req,
            res,
            {
              status: 409,
              code: "CONFLICT_WRONG_COUNTER",
              title: "Hold belongs to another counter",
              detail: "Hold belongs to another counter.",
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
        if (hold.status === "EXPIRED" || (hold.status === "HELD" && Date.parse(hold.expiresAt) <= nowMs)) {
          sendProblem(
            req,
            res,
            {
              status: 409,
              code: "HOLD_EXPIRED",
              title: "Hold is no longer active",
              detail: `Hold ${effectiveHoldId} has expired.`,
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
        if (hold.status !== "HELD" || !holdMatchesNormalizedLookup(hold, normalizedLookup)) {
          sendProblem(
            req,
            res,
            {
              status: 409,
              code: "INVALID_STATE_TRANSITION",
              title: "Hold cannot be previewed",
              detail: `Hold ${effectiveHoldId} is not valid for this lookup.`,
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
        linkedHold = hold;
        resolvedStudent = hold.studentCode;
      } else if (normalizedLookup.kind === "STUDENT_CODE") {
        const studentCode = normalizedLookup.studentCode ?? studentCodeOrQr;
        const activeHold = holds.find((h) => h.status === "HELD" && h.studentCode === studentCode);
        if (activeHold && Date.parse(activeHold.expiresAt) > nowMs) {
          if (activeHold.counterId !== counterId) {
            sendProblem(
              req,
              res,
              {
                status: 409,
                code: "CONFLICT_WRONG_COUNTER",
                title: "Hold belongs to another counter",
                detail: "Hold belongs to another counter.",
              },
              { "Cache-Control": "no-store" },
            );
            return;
          }
          linkedHold = activeHold;
          resolvedStudent = activeHold.studentCode;
        } else {
          resolvedStudent = studentCode;
        }
      } else {
        const matchHoldRecord = (h: InternalHoldRecord): boolean => {
          if (normalizedLookup.kind === "HOLD_URI") {
            return (
              h.qrPayload.toLowerCase() === (normalizedLookup.canonicalQrPayload ?? "").toLowerCase() ||
              h.pickupCode.toUpperCase() === normalizedLookup.pickupCode
            );
          }
          return h.pickupCode.toUpperCase() === normalizedLookup.pickupCode;
        };

        const activeHold = holds.find((h) => h.status === "HELD" && matchHoldRecord(h));
        if (activeHold) {
          if (
            normalizedLookup.kind === "HOLD_URI" &&
            normalizedLookup.studentCode !== activeHold.studentCode
          ) {
            sendProblem(
              req,
              res,
              {
                status: 409,
                code: "INVALID_STATE_TRANSITION",
                title: "Hold lookup mismatch",
                detail: `Hold ${activeHold.holdId} does not match embedded studentCode.`,
              },
              { "Cache-Control": "no-store" },
            );
            return;
          }
          if (activeHold.counterId !== counterId) {
            sendProblem(
              req,
              res,
              {
                status: 409,
                code: "CONFLICT_WRONG_COUNTER",
                title: "Hold belongs to another counter",
                detail: "Hold belongs to another counter.",
              },
              { "Cache-Control": "no-store" },
            );
            return;
          }
          if (Date.parse(activeHold.expiresAt) <= nowMs) {
            sendProblem(
              req,
              res,
              {
                status: 409,
                code: "HOLD_EXPIRED",
                title: "Hold is no longer active",
                detail: `Hold ${activeHold.holdId} has expired.`,
              },
              { "Cache-Control": "no-store" },
            );
            return;
          }
          linkedHold = activeHold;
          resolvedStudent = activeHold.studentCode;
        } else {
          const historicalHold = holds
            .filter(matchHoldRecord)
            .sort((a, b) => b.holdId - a.holdId)[0];
          if (historicalHold) {
            if (
              normalizedLookup.kind === "HOLD_URI" &&
              normalizedLookup.studentCode !== historicalHold.studentCode
            ) {
              sendProblem(
                req,
                res,
                {
                  status: 409,
                  code: "INVALID_STATE_TRANSITION",
                  title: "Hold lookup mismatch",
                  detail: `Hold ${historicalHold.holdId} does not match embedded studentCode.`,
                },
                { "Cache-Control": "no-store" },
              );
              return;
            }
            if (
              historicalHold.status === "EXPIRED" ||
              Date.parse(historicalHold.expiresAt) <= nowMs
            ) {
              sendProblem(
                req,
                res,
                {
                  status: 409,
                  code: "HOLD_EXPIRED",
                  title: "Hold is no longer active",
                  detail: `Hold ${historicalHold.holdId} has expired.`,
                },
                { "Cache-Control": "no-store" },
              );
              return;
            }
            sendProblem(
              req,
              res,
              {
                status: 409,
                code: "INVALID_STATE_TRANSITION",
                title: "Hold cannot be previewed",
                detail: `Hold ${historicalHold.holdId} has status ${historicalHold.status}.`,
              },
              { "Cache-Control": "no-store" },
            );
            return;
          }
          sendProblem(
            req,
            res,
            {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Invalid studentCodeOrQr",
              detail: "Invalid studentCodeOrQr.",
              violations: [
                {
                  field: "studentCodeOrQr",
                  message: "must be valid student code or active hold QR",
                },
              ],
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
      }

      const studentUser = appUsers.find(
        (u) =>
          u.role === "ROLE_STUDENT" &&
          (u.studentCode === resolvedStudent || u.username === resolvedStudent),
      );
      const studentName = studentUser?.displayName ?? null;
      const registeredStudent = Boolean(studentUser && studentUser.enabled);

      if (!linkedHold && !lendingSettings.allowWalkInUnregisteredCheckout && !registeredStudent) {
        sendProblem(
          req,
          res,
          {
            status: 403,
            code: "FORBIDDEN_WALK_IN_DISABLED",
            title: "Unregistered walk-in checkout disabled",
            detail: localizedMessage(locale, {
              vi: "Chế độ mượn trực tiếp cho sinh viên chưa đăng ký đang tắt.",
              en: "Walk-in checkout for unregistered students is disabled.",
              ja: "未登録学生の直接貸出は現在無効です。",
            }),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      const counter = counters.find((c) => c.id === counterId);
      if (!counter) {
        sendProblem(
          req,
          res,
          {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "Counter not found",
            detail: `Counter not found: ${counterId}`,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      if (
        loans.some(
          (l) => l.studentCode === resolvedStudent && (l.status === "ACTIVE" || l.status === "OVERDUE"),
        )
      ) {
        sendProblem(
          req,
          res,
          {
            status: 409,
            code: "ACTIVE_LIMIT_REACHED",
            title: "Student already has an active loan",
            detail: "Only one active 100W power bank loan is permitted per student.",
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      const effectiveNeedCord = linkedHold
        ? linkedHold.needExtensionCord || Boolean(needExtensionCord)
        : Boolean(needExtensionCord);

      if (!linkedHold) {
        if (counter.availableBatteries <= 0 || (effectiveNeedCord && counter.availableExtensionCords <= 0)) {
          sendProblem(
            req,
            res,
            {
              status: 409,
              code: "OUT_OF_STOCK",
              title: "Counter out of stock",
              detail: `Counter ${counter.code} has insufficient stock for checkout.`,
              suggestedAlternatives: rankAvailableAlternatives(counter, effectiveNeedCord),
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
      } else if (
        needExtensionCord === true &&
        !linkedHold.needExtensionCord &&
        counter.availableExtensionCords <= 0
      ) {
        sendProblem(
          req,
          res,
          {
            status: 409,
            code: "OUT_OF_STOCK",
            title: "Counter out of extension cords",
            detail: `Counter ${counter.code} has insufficient extension cords for upgrade.`,
            suggestedAlternatives: rankAvailableAlternatives(counter, true),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      const units = batteryUnitsByCounter.get(counter.id) ?? [];
      const suggestedUnit = units.find((u) => u.status === "AVAILABLE");
      if (!suggestedUnit) {
        sendProblem(
          req,
          res,
          {
            status: 409,
            code: "OUT_OF_STOCK",
            title: "Counter out of stock",
            detail: `Counter ${counter.code} has no available battery units.`,
            suggestedAlternatives: rankAvailableAlternatives(counter, effectiveNeedCord),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      const defaultDuration = Math.min(120, lendingSettings.maxLoanDurationMinutes);
      const fallbackDuration = linkedHold
        ? Math.min(linkedHold.requestedLoanMinutes || defaultDuration, lendingSettings.maxLoanDurationMinutes)
        : defaultDuration;
      const effectiveLoanMinutes = requestedLoanMinutes ?? fallbackDuration;
      const expectedDueAt = new Date(nowMs + effectiveLoanMinutes * 60_000).toISOString();

      sendJson(
        req,
        res,
        200,
        {
          studentCode: resolvedStudent,
          studentName,
          registeredStudent,
          counterId: counter.id,
          counterCode: counter.code,
          holdId: linkedHold ? linkedHold.holdId : null,
          pickupCode: linkedHold ? linkedHold.pickupCode : null,
          suggestedBatteryUnitId: suggestedUnit.id,
          suggestedBatterySerial: suggestedUnit.serialCode,
          suggestedBatteryChargePercent: suggestedUnit.chargePercent,
          availableBatteries: counter.availableBatteries,
          totalBatteries: counter.totalBatteries,
          needExtensionCord: effectiveNeedCord,
          requestedLoanMinutes: effectiveLoanMinutes,
          expectedDueAt,
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    const staffCancelHoldMatch = pathname.match(/^\/api\/v1\/staff\/holds\/(\d+)\/cancel$/);
    if (method === "POST" && staffCancelHoldMatch) {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      const holdId = Number.parseInt(staffCancelHoldMatch[1] ?? "0", 10);
      if (!Number.isInteger(holdId) || holdId <= 0) {
        sendProblem(
          req,
          res,
          {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid holdId",
            detail: "holdId must be a positive integer.",
            violations: [{ field: "holdId", message: "must be positive integer" }],
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      const hold = holds.find((h) => h.holdId === holdId);
      if (!hold) {
        sendProblem(
          req,
          res,
          {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "Hold not found",
            detail: `Hold not found: ${holdId}`,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      const scope = resolveScopedCounterId(staff, hold.counterId, req, res, locale);
      if (!scope.ok) {
        return;
      }
      const nowMs = Date.now();
      if (hold.status === "EXPIRED" || (hold.status === "HELD" && Date.parse(hold.expiresAt) <= nowMs)) {
        hold.status = "EXPIRED";
        sendProblem(
          req,
          res,
          {
            status: 409,
            code: "HOLD_EXPIRED",
            title: "Hold expired",
            detail: `Hold ${holdId} has already expired.`,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }
      if (hold.status !== "HELD") {
        sendProblem(
          req,
          res,
          {
            status: 409,
            code: "INVALID_STATE_TRANSITION",
            title: "Hold cannot be cancelled",
            detail: `Hold ${holdId} is currently ${hold.status}.`,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      hold.status = "CANCELLED";
      const counter = counters.find((c) => c.id === hold.counterId);
      if (counter) {
        counter.availableBatteries = Math.min(counter.totalBatteries, counter.availableBatteries + 1);
        if (hold.needExtensionCord) {
          counter.availableExtensionCords = Math.min(
            counter.totalExtensionCords,
            counter.availableExtensionCords + 1,
          );
        }
      }
      const responsePayload: HoldResponse = {
        holdId: hold.holdId,
        pickupCode: hold.pickupCode,
        qrPayload: hold.qrPayload,
        counterCode: hold.counterCode,
        status: hold.status,
        needExtensionCord: hold.needExtensionCord,
        requestedLoanMinutes: hold.requestedLoanMinutes,
        heldAt: hold.heldAt,
        expiresAt: hold.expiresAt,
      };
      emitStudentLendingEvent({
        eventType: "HOLD_CANCELLED",
        studentCode: hold.studentCode,
        holdId: hold.holdId,
        loanId: null,
        counterCode: hold.counterCode,
        batterySerial: null,
        occurredAt: new Date(nowMs).toISOString(),
      });
      sendJson(req, res, 200, responsePayload, { "Cache-Control": "no-store" });
      return;
    }

    if (method === "GET" && pathname === "/api/v1/staff/lending-settings") {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      sendJson(
        req,
        res,
        200,
        {
          allowWalkInUnregisteredCheckout: lendingSettings.allowWalkInUnregisteredCheckout,
          maxRestockDelta: lendingSettings.maxRestockDelta,
          maxLoanDurationMinutes: lendingSettings.maxLoanDurationMinutes,
          loanReminderMinutes: lendingSettings.loanReminderMinutes,
          extensionWindowMinutes: lendingSettings.extensionWindowMinutes,
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    const staffUnitsListMatch = pathname.match(/^\/api\/v1\/staff\/counters\/(\d+)\/units$/);
    if (method === "GET" && staffUnitsListMatch) {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      const counterId = Number.parseInt(staffUnitsListMatch[1] ?? "0", 10);
      const scope = resolveScopedCounterId(staff, counterId, req, res, locale);
      if (!scope.ok) {
        return;
      }
      const counter = counters.find((c) => c.id === counterId);
      if (!counter) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Counter not found",
          detail: `Counter ${counterId} was not found.`,
        });
        return;
      }
      const units = batteryUnitsByCounter.get(counterId) ?? [];
      sendJson(req, res, 200, units, { "Cache-Control": "no-store" });
      return;
    }

    const staffUnitPatchMatch = pathname.match(
      /^\/api\/v1\/staff\/counters\/(\d+)\/units\/(\d+)$/,
    );
    if (method === "PATCH" && staffUnitPatchMatch) {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const counterId = Number.parseInt(staffUnitPatchMatch[1] ?? "0", 10);
      const unitId = Number.parseInt(staffUnitPatchMatch[2] ?? "0", 10);
      const scope = resolveScopedCounterId(staff, counterId, req, res, locale);
      if (!scope.ok) {
        return;
      }
      const counter = counters.find((c) => c.id === counterId);
      const units = batteryUnitsByCounter.get(counterId);
      const unit = units?.find((u) => u.id === unitId);
      if (!counter || !unit) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Battery unit not found",
          detail: `Unit ${unitId} at counter ${counterId} was not found.`,
        });
        return;
      }
      if (unit.status === "LOANED") {
        sendProblem(req, res, {
          status: 409,
          code: "INVALID_STATE_TRANSITION",
          title: "Unit is currently loaned",
          detail: "Cannot update status while unit is LOANED.",
        });
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
        });
        return;
      }
      const statusRaw =
        isRecord(body) && typeof body["status"] === "string"
          ? body["status"].trim().toUpperCase()
          : "";
      const allowedUnitStatuses = new Set(["AVAILABLE", "CHARGING", "DAMAGED", "MAINTENANCE"]);
      if (!allowedUnitStatuses.has(statusRaw)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid unit status",
          detail: "status must be AVAILABLE, CHARGING, DAMAGED, or MAINTENANCE.",
          violations: [{ field: "status", message: "unsupported unit status" }],
        });
        return;
      }
      const nextStatus = statusRaw as BatteryUnitStatus;
      const chargeRaw = isRecord(body) ? body["chargePercent"] : undefined;
      if (
        chargeRaw !== undefined &&
        (typeof chargeRaw !== "number" ||
          !Number.isInteger(chargeRaw) ||
          chargeRaw < 0 ||
          chargeRaw > 100)
      ) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid chargePercent",
          detail: "chargePercent must be integer 0..100.",
          violations: [{ field: "chargePercent", message: "must be 0..100" }],
        });
        return;
      }
      unit.status = nextStatus;
      unit.chargePercent =
        nextStatus === "AVAILABLE" ? 100 : typeof chargeRaw === "number" ? chargeRaw : unit.chargePercent;
      syncCounterAvailableFromUnits(counter);
      sendJson(req, res, 200, unit, { "Cache-Control": "no-store" });
      return;
    }

    if (method === "POST" && pathname === "/api/v1/staff/loans/checkout") {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
        });
        return;
      }
      if (
        isRecord(body) &&
        rejectNullByteFields(req, res, [
          ["studentCodeOrQr", body["studentCodeOrQr"]],
          ["conditionNote", body["conditionNote"]],
        ])
      ) {
        return;
      }
      const studentCodeOrQr =
        isRecord(body) && typeof body["studentCodeOrQr"] === "string"
          ? body["studentCodeOrQr"].trim()
          : "";
      const counterId = isRecord(body) && typeof body["counterId"] === "number" ? body["counterId"] : -1;
      const holdId = isRecord(body) && typeof body["holdId"] === "number" ? body["holdId"] : undefined;
      const needExtensionCord =
        isRecord(body) && typeof body["needExtensionCord"] === "boolean"
          ? body["needExtensionCord"]
          : false;
      const checkoutViolations: ValidationViolation[] = [];
      const requestedCheckoutMinutes = isRecord(body)
        ? validateRequestedLoanMinutes(
            body["requestedLoanMinutes"],
            lendingSettings.maxLoanDurationMinutes,
            checkoutViolations,
          )
        : undefined;
      const rawExpectedUnitId = isRecord(body) ? body["expectedBatteryUnitId"] : undefined;
      let expectedBatteryUnitId: number | undefined;
      if (rawExpectedUnitId !== undefined && rawExpectedUnitId !== null) {
        if (
          typeof rawExpectedUnitId !== "number" ||
          !Number.isInteger(rawExpectedUnitId) ||
          rawExpectedUnitId <= 0
        ) {
          checkoutViolations.push({
            field: "expectedBatteryUnitId",
            message: "must be positive integer",
          });
        } else {
          expectedBatteryUnitId = rawExpectedUnitId;
        }
      }
      if (checkoutViolations.length > 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Request validation failed",
          detail: "Checkout request fields failed validation.",
          violations: checkoutViolations,
        });
        return;
      }

      if (studentCodeOrQr.length === 0 || !Number.isInteger(counterId) || counterId <= 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Request validation failed",
          detail: "studentCodeOrQr and valid counterId are required.",
          violations: [{ field: "studentCodeOrQr", message: "must not be blank" }],
        });
        return;
      }
      const normalizedLookup = normalizeCheckoutLookup(studentCodeOrQr);
      if (normalizedLookup.kind === "INVALID") {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid studentCodeOrQr",
          detail: "studentCodeOrQr must be a valid student code or active hold QR.",
          violations: [
            {
              field: "studentCodeOrQr",
              message: "must be valid student code or active hold QR",
            },
          ],
        });
        return;
      }
      const scope = resolveScopedCounterId(staff, counterId, req, res, locale);
      if (!scope.ok) {
        return;
      }
      const counter = counters.find((c) => c.id === counterId);
      if (!counter) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Counter not found",
          detail: `Counter ${counterId} was not found.`,
        });
        return;
      }

      const effectiveHoldId =
        holdId !== undefined
          ? holdId
          : normalizedLookup.kind === "LEGACY_HOLD_URI"
            ? normalizedLookup.holdId
            : undefined;

      let resolvedStudent = normalizedLookup.studentCode ?? studentCodeOrQr;
      let hasExt = needExtensionCord;
      let linkedHold: InternalHoldRecord | undefined;

      if (effectiveHoldId !== undefined) {
        linkedHold = holds.find((h) => h.holdId === effectiveHoldId);
        if (!linkedHold) {
          sendProblem(req, res, {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "Hold not found",
            detail: `Hold ${effectiveHoldId} does not exist.`,
          });
          return;
        }
        if (linkedHold.counterId !== counterId) {
          sendProblem(req, res, {
            status: 409,
            code: "CONFLICT_WRONG_COUNTER",
            title: "Hold belongs to a different counter",
            detail: `Hold ${effectiveHoldId} belongs to counter ${linkedHold.counterCode}, not ${counter.code}.`,
          });
          return;
        }
        if (
          linkedHold.status === "EXPIRED" ||
          (linkedHold.status === "HELD" && Date.now() >= Date.parse(linkedHold.expiresAt))
        ) {
          sendProblem(req, res, {
            status: 409,
            code: "HOLD_EXPIRED",
            title: "Hold is no longer active",
            detail: `Hold ${effectiveHoldId} is ${linkedHold.status}.`,
          });
          return;
        }
        if (linkedHold.status !== "HELD") {
          sendProblem(req, res, {
            status: 409,
            code: "INVALID_STATE_TRANSITION",
            title: "Hold cannot be checked out",
            detail: `Hold ${effectiveHoldId} has status ${linkedHold.status}.`,
          });
          return;
        }
        if (!holdMatchesNormalizedLookup(linkedHold, normalizedLookup)) {
          sendProblem(req, res, {
            status: 409,
            code: "INVALID_STATE_TRANSITION",
            title: "Hold lookup mismatch",
            detail: `Hold ${effectiveHoldId} does not match provided studentCodeOrQr.`,
          });
          return;
        }
        resolvedStudent = linkedHold.studentCode;
        hasExt = linkedHold.needExtensionCord || needExtensionCord;
      } else if (normalizedLookup.kind === "STUDENT_CODE") {
        const studentCode = normalizedLookup.studentCode ?? studentCodeOrQr;
        const nowMs = Date.now();
        for (const h of holds) {
          if (h.studentCode === studentCode && h.status === "HELD" && Date.parse(h.expiresAt) <= nowMs) {
            h.status = "EXPIRED";
            const heldCounter = counters.find((c) => c.id === h.counterId);
            if (heldCounter) {
              heldCounter.availableBatteries = Math.min(
                heldCounter.totalBatteries,
                heldCounter.availableBatteries + 1,
              );
              if (h.needExtensionCord) {
                heldCounter.availableExtensionCords = Math.min(
                  heldCounter.totalExtensionCords,
                  heldCounter.availableExtensionCords + 1,
                );
              }
            }
            emitStudentLendingEvent({
              eventType: "HOLD_EXPIRED",
              studentCode: h.studentCode,
              holdId: h.holdId,
              loanId: null,
              counterCode: h.counterCode,
              batterySerial: null,
              occurredAt: new Date(nowMs).toISOString(),
            });
          }
        }
        const activeHold = holds.find((h) => h.status === "HELD" && h.studentCode === studentCode);
        if (activeHold) {
          if (activeHold.counterId !== counterId) {
            sendProblem(req, res, {
              status: 409,
              code: "CONFLICT_WRONG_COUNTER",
              title: "Hold belongs to a different counter",
              detail: `Hold ${activeHold.holdId} belongs to counter ${activeHold.counterCode}, not ${counter.code}.`,
            });
            return;
          }
          if (Date.now() >= Date.parse(activeHold.expiresAt)) {
            sendProblem(req, res, {
              status: 409,
              code: "HOLD_EXPIRED",
              title: "Hold is no longer active",
              detail: `Hold ${activeHold.holdId} has expired.`,
            });
            return;
          }
          linkedHold = activeHold;
          resolvedStudent = activeHold.studentCode;
          hasExt = activeHold.needExtensionCord || needExtensionCord;
        } else {
          resolvedStudent = studentCode;
        }
      } else {
        const matchHoldRecord = (h: InternalHoldRecord): boolean => {
          if (normalizedLookup.kind === "HOLD_URI") {
            return (
              h.qrPayload.toLowerCase() === (normalizedLookup.canonicalQrPayload ?? "").toLowerCase() ||
              h.pickupCode.toUpperCase() === normalizedLookup.pickupCode
            );
          }
          return h.pickupCode.toUpperCase() === normalizedLookup.pickupCode;
        };

        const activeHold = holds.find((h) => h.status === "HELD" && matchHoldRecord(h));
        if (activeHold) {
          if (
            normalizedLookup.kind === "HOLD_URI" &&
            normalizedLookup.studentCode !== activeHold.studentCode
          ) {
            sendProblem(req, res, {
              status: 409,
              code: "INVALID_STATE_TRANSITION",
              title: "Hold lookup mismatch",
              detail: `Hold ${activeHold.holdId} does not match embedded studentCode.`,
            });
            return;
          }
          if (activeHold.counterId !== counterId) {
            sendProblem(req, res, {
              status: 409,
              code: "CONFLICT_WRONG_COUNTER",
              title: "Hold belongs to a different counter",
              detail: `Hold ${activeHold.holdId} belongs to counter ${activeHold.counterCode}, not ${counter.code}.`,
            });
            return;
          }
          if (Date.now() >= Date.parse(activeHold.expiresAt)) {
            sendProblem(req, res, {
              status: 409,
              code: "HOLD_EXPIRED",
              title: "Hold is no longer active",
              detail: `Hold ${activeHold.holdId} has expired.`,
            });
            return;
          }
          linkedHold = activeHold;
          resolvedStudent = activeHold.studentCode;
          hasExt = activeHold.needExtensionCord || needExtensionCord;
        } else {
          const historicalHold = holds
            .filter(matchHoldRecord)
            .sort((a, b) => b.holdId - a.holdId)[0];
          if (historicalHold) {
            if (
              normalizedLookup.kind === "HOLD_URI" &&
              normalizedLookup.studentCode !== historicalHold.studentCode
            ) {
              sendProblem(req, res, {
                status: 409,
                code: "INVALID_STATE_TRANSITION",
                title: "Hold lookup mismatch",
                detail: `Hold ${historicalHold.holdId} does not match embedded studentCode.`,
              });
              return;
            }
            if (
              historicalHold.status === "EXPIRED" ||
              Date.now() >= Date.parse(historicalHold.expiresAt)
            ) {
              sendProblem(req, res, {
                status: 409,
                code: "HOLD_EXPIRED",
                title: "Hold is no longer active",
                detail: `Hold ${historicalHold.holdId} is ${historicalHold.status}.`,
              });
              return;
            }
            sendProblem(req, res, {
              status: 409,
              code: "INVALID_STATE_TRANSITION",
              title: "Hold cannot be checked out",
              detail: `Hold ${historicalHold.holdId} has status ${historicalHold.status}.`,
            });
            return;
          }
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid studentCodeOrQr",
            detail: "studentCodeOrQr must be a valid student code or active hold QR.",
            violations: [
              {
                field: "studentCodeOrQr",
                message: "must be valid student code or active hold QR",
              },
            ],
          });
          return;
        }
      }

      if (
        loans.some(
          (l) => l.studentCode === resolvedStudent && (l.status === "ACTIVE" || l.status === "OVERDUE"),
        )
      ) {
        sendProblem(req, res, {
          status: 409,
          code: "ACTIVE_LIMIT_REACHED",
          title: "Student already has an active loan",
          detail: "Only one active 100W power bank loan is permitted per student.",
        });
        return;
      }

      if (!linkedHold && !lendingSettings.allowWalkInUnregisteredCheckout) {
        const regUser = appUsers.find(
          (u) =>
            u.enabled &&
            u.role === "ROLE_STUDENT" &&
            (u.studentCode === resolvedStudent || u.username === resolvedStudent),
        );
        if (!regUser) {
          sendProblem(
            req,
            res,
            {
              status: 403,
              code: "FORBIDDEN_WALK_IN_DISABLED",
              title: "Unregistered walk-in checkout disabled",
              detail: localizedMessage(locale, {
                vi: "Chế độ mượn trực tiếp cho sinh viên chưa đăng ký đang tắt.",
                en: "Unregistered walk-in checkout is currently disabled by lending settings.",
                ja: "未登録学生の直接貸出は現在無効です。",
              }),
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
      }

      if (linkedHold) {
        if (hasExt && !linkedHold.needExtensionCord) {
          if (counter.availableExtensionCords <= 0) {
            sendProblem(req, res, {
              status: 409,
              code: "OUT_OF_STOCK",
              title: "Counter out of extension cords",
              detail: `Counter ${counter.code} has insufficient extension cords for upgrade.`,
              suggestedAlternatives: rankAvailableAlternatives(counter, true),
            });
            return;
          }
          counter.availableExtensionCords -= 1;
        }
        linkedHold.status = "CONVERTED";
      } else {
        if (counter.availableBatteries <= 0 || (hasExt && counter.availableExtensionCords <= 0)) {
          sendProblem(req, res, {
            status: 409,
            code: "OUT_OF_STOCK",
            title: "Counter out of stock",
            detail: `Counter ${counter.code} has insufficient stock for checkout.`,
            suggestedAlternatives: rankAvailableAlternatives(counter, hasExt),
          });
          return;
        }
        counter.availableBatteries -= 1;
        if (hasExt) {
          counter.availableExtensionCords -= 1;
        }
      }

      const checkoutUnits = batteryUnitsByCounter.get(counter.id);
      const pinnedUnit =
        expectedBatteryUnitId !== undefined
          ? checkoutUnits?.find((u) => u.id === expectedBatteryUnitId && u.status === "AVAILABLE")
          : undefined;
      const pickedUnit = pinnedUnit ?? checkoutUnits?.find((u) => u.status === "AVAILABLE");
      let assignedSerial = `PL-100W-${counter.code}-${nextBatterySerial++}`;
      if (pickedUnit) {
        pickedUnit.status = "LOANED";
        assignedSerial = pickedUnit.serialCode;
      }
      syncCounterAvailableFromUnits(counter);

      const now = Date.now();
      const effectiveLoanMinutes =
        requestedCheckoutMinutes ?? linkedHold?.requestedLoanMinutes ?? 120;
      const loanRecord: InternalLoanRecord = {
        loanId: nextLoanId++,
        studentCode: resolvedStudent,
        counterCode: counter.code,
        batterySerial: assignedSerial,
        batteryChargePercent: pickedUnit ? pickedUnit.chargePercent : 100,
        hasExtensionCord: hasExt,
        requestedLoanMinutes: effectiveLoanMinutes,
        status: "ACTIVE",
        checkedOutAt: new Date(now).toISOString(),
        dueAt: new Date(now + effectiveLoanMinutes * 60_000).toISOString(),
        returnedAt: null,
        extensionCount: 0,
        maxExtensions: MAX_LOAN_EXTENSIONS,
        counterId: counter.id,
        holdId: linkedHold?.holdId ?? null,
      };
      loans.push(loanRecord);
      emitStudentLendingEvent({
        eventType: "LOAN_CHECKED_OUT",
        studentCode: loanRecord.studentCode,
        holdId: linkedHold?.holdId ?? null,
        loanId: loanRecord.loanId,
        counterCode: loanRecord.counterCode,
        batterySerial: loanRecord.batterySerial,
        occurredAt: loanRecord.checkedOutAt,
      });
      sendJson(
        req,
        res,
        201,
        {
          loanId: loanRecord.loanId,
          studentCode: loanRecord.studentCode,
          counterCode: loanRecord.counterCode,
          batterySerial: loanRecord.batterySerial,
          batteryChargePercent: loanRecord.batteryChargePercent,
          hasExtensionCord: loanRecord.hasExtensionCord,
          requestedLoanMinutes: loanRecord.requestedLoanMinutes,
          status: loanRecord.status,
          checkedOutAt: loanRecord.checkedOutAt,
          dueAt: loanRecord.dueAt,
          returnedAt: loanRecord.returnedAt,
          extensionCount: loanRecord.extensionCount,
          maxExtensions: loanRecord.maxExtensions,
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    const staffReturnMatch = pathname.match(/^\/api\/v1\/staff\/loans\/(\d+)\/return$/);
    if (method === "POST" && staffReturnMatch) {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const loanId = Number.parseInt(staffReturnMatch[1] ?? "0", 10);
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
        });
        return;
      }
      if (isRecord(body) && rejectNullByteFields(req, res, [["conditionNote", body["conditionNote"]]])) {
        return;
      }
      const counterId = isRecord(body) && typeof body["counterId"] === "number" ? body["counterId"] : -1;
      if (!Number.isInteger(counterId) || counterId <= 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Request validation failed",
          detail: "Valid counterId is required.",
          violations: [{ field: "counterId", message: "must be positive integer" }],
        });
        return;
      }
      const scope = resolveScopedCounterId(staff, counterId, req, res, locale);
      if (!scope.ok) {
        return;
      }
      const rawReturnStatus =
        isRecord(body) && typeof body["returnedUnitStatus"] === "string"
          ? body["returnedUnitStatus"].trim().toUpperCase()
          : "CHARGING";
      const allowedReturnStatuses = new Set(["CHARGING", "AVAILABLE", "DAMAGED"]);
      if (!allowedReturnStatuses.has(rawReturnStatus)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid returnedUnitStatus",
          detail: "returnedUnitStatus must be CHARGING, AVAILABLE, or DAMAGED.",
          violations: [{ field: "returnedUnitStatus", message: "must be CHARGING, AVAILABLE, or DAMAGED" }],
        });
        return;
      }
      const retStatus = rawReturnStatus as ReturnedUnitStatus;
      const rawReturnCharge = isRecord(body) ? body["returnedChargePercent"] : undefined;
      if (
        rawReturnCharge !== undefined &&
        (typeof rawReturnCharge !== "number" ||
          !Number.isInteger(rawReturnCharge) ||
          rawReturnCharge < 0 ||
          rawReturnCharge > 100)
      ) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid returnedChargePercent",
          detail: "returnedChargePercent must be integer 0..100.",
          violations: [{ field: "returnedChargePercent", message: "must be 0..100" }],
        });
        return;
      }
      const retCharge =
        typeof rawReturnCharge === "number"
          ? rawReturnCharge
          : retStatus === "AVAILABLE"
            ? 100
            : retStatus === "DAMAGED"
              ? 0
              : 20;

      const loan = loans.find((l) => l.loanId === loanId);
      const counter = counters.find((c) => c.id === counterId);
      if (!loan || !counter) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Loan or counter not found",
          detail: "Loan or counter does not exist.",
        });
        return;
      }
      if (loan.status === "RETURNED") {
        sendProblem(req, res, {
          status: 409,
          code: "INVALID_STATE_TRANSITION",
          title: "Loan already returned",
          detail: `Loan ${loanId} is already RETURNED.`,
        });
        return;
      }
      loan.status = "RETURNED";
      loan.returnedAt = new Date().toISOString();
      const oldCounter = counters.find((c) => c.code === loan.counterCode);
      const oldUnits = oldCounter ? batteryUnitsByCounter.get(oldCounter.id) : undefined;
      const returnedUnitIdx = oldUnits?.findIndex((u) => u.serialCode === loan.batterySerial) ?? -1;
      const destUnits = batteryUnitsByCounter.get(counter.id);
      if (oldUnits && returnedUnitIdx >= 0 && destUnits) {
        const [unitObj] = oldUnits.splice(returnedUnitIdx, 1);
        if (unitObj) {
          unitObj.status = retStatus;
          unitObj.chargePercent = retCharge;
          destUnits.push(unitObj);
          if (oldCounter && oldCounter.id !== counter.id) {
            syncCounterAvailableFromUnits(oldCounter);
          }
          syncCounterAvailableFromUnits(counter);
        }
      } else if (retStatus === "AVAILABLE") {
        counter.availableBatteries = Math.min(counter.totalBatteries, counter.availableBatteries + 1);
      }
      if (loan.hasExtensionCord) {
        counter.availableExtensionCords = Math.min(
          counter.totalExtensionCords,
          counter.availableExtensionCords + 1,
        );
      }
      emitStudentLendingEvent({
        eventType: "LOAN_RETURNED",
        studentCode: loan.studentCode,
        holdId: null,
        loanId: loan.loanId,
        counterCode: loan.counterCode,
        batterySerial: loan.batterySerial,
        occurredAt: loan.returnedAt ?? new Date().toISOString(),
      });
      sendJson(
        req,
        res,
        200,
        {
          loanId: loan.loanId,
          studentCode: loan.studentCode,
          counterCode: loan.counterCode,
          batterySerial: loan.batterySerial,
          batteryChargePercent: loan.batteryChargePercent,
          hasExtensionCord: loan.hasExtensionCord,
          status: loan.status,
          checkedOutAt: loan.checkedOutAt,
          dueAt: loan.dueAt,
          returnedAt: loan.returnedAt,
          extensionCount: loan.extensionCount,
          maxExtensions: loan.maxExtensions,
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    const staffSwapMatch = pathname.match(/^\/api\/v1\/staff\/loans\/(\d+)\/swap$/);
    if (method === "POST" && staffSwapMatch) {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const loanId = Number.parseInt(staffSwapMatch[1] ?? "0", 10);
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
        });
        return;
      }
      if (isRecord(body) && rejectNullByteFields(req, res, [["conditionNote", body["conditionNote"]]])) {
        return;
      }
      const counterId = isRecord(body) && typeof body["counterId"] === "number" ? body["counterId"] : -1;
      if (!Number.isInteger(counterId) || counterId <= 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Request validation failed",
          detail: "Valid counterId is required.",
          violations: [{ field: "counterId", message: "must be positive integer" }],
        });
        return;
      }
      const scope = resolveScopedCounterId(staff, counterId, req, res, locale);
      if (!scope.ok) {
        return;
      }
      const rawSwapStatus =
        isRecord(body) && typeof body["returnedUnitStatus"] === "string"
          ? body["returnedUnitStatus"].trim().toUpperCase()
          : "CHARGING";
      const allowedSwapStatuses = new Set(["CHARGING", "AVAILABLE", "DAMAGED"]);
      if (!allowedSwapStatuses.has(rawSwapStatus)) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid returnedUnitStatus",
          detail: "returnedUnitStatus must be CHARGING, AVAILABLE, or DAMAGED.",
          violations: [{ field: "returnedUnitStatus", message: "must be CHARGING, AVAILABLE, or DAMAGED" }],
        });
        return;
      }
      const swapRetStatus = rawSwapStatus as ReturnedUnitStatus;
      const rawSwapCharge = isRecord(body) ? body["returnedChargePercent"] : undefined;
      if (
        rawSwapCharge !== undefined &&
        (typeof rawSwapCharge !== "number" ||
          !Number.isInteger(rawSwapCharge) ||
          rawSwapCharge < 0 ||
          rawSwapCharge > 100)
      ) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid returnedChargePercent",
          detail: "returnedChargePercent must be integer 0..100.",
          violations: [{ field: "returnedChargePercent", message: "must be 0..100" }],
        });
        return;
      }
      const swapRetCharge =
        typeof rawSwapCharge === "number"
          ? rawSwapCharge
          : swapRetStatus === "AVAILABLE"
            ? 100
            : swapRetStatus === "DAMAGED"
              ? 0
              : 20;

      const loan = loans.find((l) => l.loanId === loanId);
      const counter = counters.find((c) => c.id === counterId);
      if (!loan || !counter) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Loan or counter not found",
          detail: "Loan or counter does not exist.",
        });
        return;
      }
      if (loan.status !== "ACTIVE") {
        sendProblem(req, res, {
          status: 409,
          code: "INVALID_STATE_TRANSITION",
          title: "Loan cannot be swapped",
          detail: `Loan ${loanId} is ${loan.status}.`,
        });
        return;
      }
      if (counter.availableBatteries <= 0) {
        sendProblem(req, res, {
          status: 409,
          code: "OUT_OF_STOCK",
          title: "No fresh 100W unit available for swap",
          detail: `Counter ${counter.code} has 0 charged units.`,
          suggestedAlternatives: rankAvailableAlternatives(counter, false),
        });
        return;
      }
      const swapUnits = batteryUnitsByCounter.get(counter.id);
      const freshUnit = swapUnits?.find((u) => u.status === "AVAILABLE");
      const oldSerial = loan.batterySerial;
      let nextSerial = `PL-100W-${counter.code}-${nextBatterySerial++}`;
      if (freshUnit) {
        freshUnit.status = "LOANED";
        nextSerial = freshUnit.serialCode;
      }
      const prevOwnerCounter = counters.find((c) => c.code === loan.counterCode);
      const prevOwnerUnits = prevOwnerCounter ? batteryUnitsByCounter.get(prevOwnerCounter.id) : undefined;
      const oldIdx = prevOwnerUnits?.findIndex((u) => u.serialCode === oldSerial) ?? -1;
      if (prevOwnerUnits && oldIdx >= 0 && swapUnits) {
        const [oldUnitObj] = prevOwnerUnits.splice(oldIdx, 1);
        if (oldUnitObj) {
          oldUnitObj.status = swapRetStatus;
          oldUnitObj.chargePercent = swapRetCharge;
          swapUnits.push(oldUnitObj);
          if (prevOwnerCounter && prevOwnerCounter.id !== counter.id) {
            syncCounterAvailableFromUnits(prevOwnerCounter);
          }
        }
        syncCounterAvailableFromUnits(counter);
      } else if (swapRetStatus !== "AVAILABLE") {
        counter.availableBatteries = Math.max(0, counter.availableBatteries - 1);
      }
      loan.batterySerial = nextSerial;
      loan.batteryChargePercent = 100;
      emitStudentLendingEvent({
        eventType: "LOAN_SWAPPED",
        studentCode: loan.studentCode,
        holdId: null,
        loanId: loan.loanId,
        counterCode: loan.counterCode,
        batterySerial: loan.batterySerial,
      });
      sendJson(
        req,
        res,
        200,
        {
          loanId: loan.loanId,
          studentCode: loan.studentCode,
          counterCode: loan.counterCode,
          batterySerial: loan.batterySerial,
          batteryChargePercent: loan.batteryChargePercent,
          hasExtensionCord: loan.hasExtensionCord,
          status: loan.status,
          checkedOutAt: loan.checkedOutAt,
          dueAt: loan.dueAt,
          returnedAt: loan.returnedAt,
          extensionCount: loan.extensionCount,
          maxExtensions: loan.maxExtensions,
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    const staffRestockMatch = pathname.match(/^\/api\/v1\/staff\/counters\/(\d+)\/restock$/);
    if (method === "POST" && staffRestockMatch) {
      const staff = requireStaffOrAdmin(req, res, locale);
      if (!staff) {
        return;
      }
      if (!requireJsonContentType(req, res)) {
        return;
      }
      const counterId = Number.parseInt(staffRestockMatch[1] ?? "0", 10);
      const scope = resolveScopedCounterId(staff, counterId, req, res, locale);
      if (!scope.ok) {
        return;
      }
      const raw = await readBodyText(req);
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Invalid JSON payload",
          detail: "Malformed JSON request body.",
        });
        return;
      }
      const addedBatteries =
        isRecord(body) && typeof body["addedBatteries"] === "number" ? body["addedBatteries"] : 0;
      const addedCords =
        isRecord(body) && typeof body["addedExtensionCords"] === "number"
          ? body["addedExtensionCords"]
          : 0;
      const violations: ValidationViolation[] = [];
      if (!Number.isInteger(addedBatteries) || addedBatteries < 0 || addedBatteries > lendingSettings.maxRestockDelta) {
        violations.push({
          field: "addedBatteries",
          message: `must be 0..${lendingSettings.maxRestockDelta}`,
        });
      }
      if (!Number.isInteger(addedCords) || addedCords < 0 || addedCords > lendingSettings.maxRestockDelta) {
        violations.push({
          field: "addedExtensionCords",
          message: `must be 0..${lendingSettings.maxRestockDelta}`,
        });
      }
      if (violations.length > 0) {
        sendProblem(req, res, {
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Request validation failed",
          detail: `Restock quantities must be integers between 0 and ${lendingSettings.maxRestockDelta}.`,
          violations,
        });
        return;
      }
      const counter = counters.find((c) => c.id === counterId);
      if (!counter) {
        sendProblem(req, res, {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Counter not found",
          detail: `Counter ${counterId} was not found.`,
        });
        return;
      }
      const counterUnitsList = batteryUnitsByCounter.get(counter.id);
      if (counterUnitsList) {
        for (let i = 0; i < addedBatteries; i += 1) {
          counterUnitsList.push({
            id: nextUnitId++,
            serialCode: `PL-${counter.code}-R${nextBatterySerial++}`,
            chargePercent: 100,
            status: "AVAILABLE",
          });
        }
        syncCounterAvailableFromUnits(counter);
      } else {
        counter.totalBatteries += addedBatteries;
        counter.availableBatteries += addedBatteries;
      }
      counter.totalExtensionCords += addedCords;
      counter.availableExtensionCords += addedCords;
      const updated = formatCounters().find((c) => c.id === counterId);
      sendJson(req, res, 200, updated, { "Cache-Control": "no-store" });
      return;
    }

    // Admin Console routes (/api/v1/admin/** — ROLE_ADMIN only)
    if (pathname.startsWith("/api/v1/admin")) {
      const admin = requireAdmin(req, res, locale);
      if (!admin) {
        return;
      }

      if (method === "GET" && pathname === "/api/v1/admin/overview") {
        const headerOverride = String(req.headers["x-mock-time-ict"] ?? "").trim() || mockTimeIct;
        const shiftState = resolveShiftAtMinutes(getIctMinutesOfDay(headerOverride));
        const allDesks = rooms.flatMap((r) => r.desks);
        const formattedCounters = formatCounters();
        const overview: AdminOverviewResponse = {
          totalBuildings: buildings.length,
          enabledBuildings: buildings.filter((b) => b.powerLinkEnabled).length,
          currentShiftCode: shiftState.currentShift.code,
          totalDesks: allDesks.length,
          desksWithOutlets: allDesks.filter((d) => d.hasOutlet).length,
          totalOutletPorts: allDesks.reduce((sum, d) => sum + d.totalPorts, 0),
          freeOutletPorts: allDesks.reduce((sum, d) => sum + d.freePorts, 0),
          maintenanceDesksCount: allDesks.filter((d) => d.status === "MAINTENANCE").length,
          activeDeskSessions: deskSessions.filter((s) => s.status === "ACTIVE").length,
          activeHolds: holds.filter((h) => h.status === "HELD").length,
          activeLoans: loans.filter((l) => l.status === "ACTIVE").length,
          overdueLoans: loans.filter((l) => l.status === "OVERDUE").length,
          openReportsCount: deskReports.filter((r) => r.status === "OPEN").length,
          totalBatteries: formattedCounters.reduce((sum, c) => sum + c.totalBatteries, 0),
          availableBatteries: formattedCounters.reduce((sum, c) => sum + c.availableBatteries, 0),
          totalExtensionCords: formattedCounters.reduce((sum, c) => sum + c.totalExtensionCords, 0),
          availableExtensionCords: formattedCounters.reduce(
            (sum, c) => sum + c.availableExtensionCords,
            0,
          ),
          counters: formattedCounters,
        };
        sendJson(req, res, 200, overview, { "Cache-Control": "no-store" });
        return;
      }

      if (method === "GET" && pathname === "/api/v1/admin/buildings") {
        const sorted = [...buildings].sort((a, b) => {
          if (a.powerLinkEnabled !== b.powerLinkEnabled) {
            return a.powerLinkEnabled ? -1 : 1;
          }
          return a.id - b.id;
        });
        sendJson(
          req,
          res,
          200,
          { buildings: sorted.map(toAdminBuildingView) },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      const patchBuildingMatch = pathname.match(/^\/api\/v1\/admin\/buildings\/([^/]+)$/);
      if (method === "PATCH" && patchBuildingMatch) {
        if (!requireJsonContentType(req, res)) {
          return;
        }
        const rawBuildingCode = decodeURIComponent(patchBuildingMatch[1] ?? "");
        const code = normalizeRoomCode(rawBuildingCode);
        const raw = await readBodyText(req);
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
          });
          return;
        }
        if (!isRecord(body)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Request body must be a JSON object.",
          });
          return;
        }

        if (
          rejectNullByteFields(req, res, [
            ["buildingCode", rawBuildingCode],
            ["nameVi", body["nameVi"]],
            ["nameEn", body["nameEn"]],
            ["nameJa", body["nameJa"]],
            ["architecturalCues", body["architecturalCues"]],
          ])
        ) {
          return;
        }

        const hasPowerLinkEnabled = typeof body["powerLinkEnabled"] === "boolean";
        const nameVi = body["nameVi"];
        const nameEn = body["nameEn"];
        const nameJa = body["nameJa"];
        const architecturalCues = body["architecturalCues"];

        const violations: ValidationViolation[] = [];
        if (
          !hasPowerLinkEnabled &&
          nameVi === undefined &&
          nameEn === undefined &&
          nameJa === undefined &&
          architecturalCues === undefined
        ) {
          violations.push({ field: "request", message: "must provide at least one field to update" });
        }
        const checkNonBlankString = (val: unknown, field: string, maxLen: number) => {
          if (val !== undefined && val !== null) {
            if (typeof val !== "string" || val.trim().length === 0 || val.length > maxLen) {
              violations.push({ field, message: `must be non-blank string <= ${maxLen}` });
            }
          }
        };
        checkNonBlankString(nameVi, "nameVi", 160);
        checkNonBlankString(nameEn, "nameEn", 160);
        checkNonBlankString(nameJa, "nameJa", 160);
        checkNonBlankString(architecturalCues, "architecturalCues", 500);
        if (violations.length > 0) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "Building patch fields failed validation.",
            violations,
          });
          return;
        }

        const building = buildings.find((b) => b.code === code);
        if (!building) {
          sendProblem(req, res, {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "Building not found",
            detail: `Building not found: ${code}`,
          });
          return;
        }
        if (hasPowerLinkEnabled) {
          building.powerLinkEnabled = body["powerLinkEnabled"] as boolean;
        }
        if (typeof nameVi === "string") {
          building.nameVi = nameVi.trim();
        }
        if (typeof nameEn === "string") {
          building.nameEn = nameEn.trim();
        }
        if (typeof nameJa === "string") {
          building.nameJa = nameJa.trim();
        }
        if (typeof architecturalCues === "string") {
          building.architecturalCues = architecturalCues.trim();
        }
        sendJson(req, res, 200, toAdminBuildingView(building), { "Cache-Control": "no-store" });
        return;
      }

      if (method === "GET" && pathname === "/api/v1/admin/users") {
        sendJson(
          req,
          res,
          200,
          { users: appUsers.map(toAdminUserView) },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      if (method === "POST" && pathname === "/api/v1/admin/users") {
        if (!requireJsonContentType(req, res)) {
          return;
        }
        const raw = await readBodyText(req);
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
          });
          return;
        }
        if (!isRecord(body)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Request body must be a JSON object.",
          });
          return;
        }
        if (
          rejectNullByteFields(req, res, [
            ["username", body["username"]],
            ["password", body["password"]],
            ["role", body["role"]],
            ["displayName", body["displayName"]],
            ["studentCode", body["studentCode"]],
            ["counterCode", body["counterCode"]],
          ])
        ) {
          return;
        }
        const username = typeof body["username"] === "string" ? body["username"].trim() : "";
        const password = typeof body["password"] === "string" ? body["password"] : "";
        const rawRole = typeof body["role"] === "string" ? body["role"] : "";
        const displayName =
          typeof body["displayName"] === "string" ? body["displayName"].trim() : "";
        const rawStudentCode = body["studentCode"];
        const rawCounterId = body["counterId"];
        const rawCounterCode = body["counterCode"];
        const enabled = typeof body["enabled"] === "boolean" ? body["enabled"] : true;

        const violations: ValidationViolation[] = [];
        if (!USERNAME_REGEX.test(username)) {
          violations.push({ field: "username", message: "must be 3-64 safe chars" });
        }
        if (password.trim().length === 0 || password.length < 8 || password.length > 100) {
          violations.push({ field: "password", message: "must be 8-100 characters" });
        }
        const dbRole = normalizeDbRole(rawRole);
        if (!dbRole) {
          violations.push({ field: "role", message: "must be STUDENT, STAFF, or ADMIN" });
        }
        if (displayName.length < 2 || displayName.length > 120) {
          violations.push({ field: "displayName", message: "must be 2-120 characters" });
        }
        let studentCode: string | null = null;
        if (rawStudentCode !== undefined && rawStudentCode !== null) {
          if (typeof rawStudentCode !== "string" || !STUDENT_CODE_REGEX.test(rawStudentCode.trim())) {
            violations.push({ field: "studentCode", message: "invalid studentCode format" });
          } else {
            studentCode = rawStudentCode.trim();
          }
        }
        let counterIdInput: number | null = null;
        if (rawCounterId !== undefined && rawCounterId !== null) {
          if (typeof rawCounterId !== "number" || !Number.isInteger(rawCounterId) || rawCounterId <= 0) {
            violations.push({ field: "counterId", message: "must be positive integer" });
          } else {
            counterIdInput = rawCounterId;
          }
        }
        const counterCodeInput =
          typeof rawCounterCode === "string" && rawCounterCode.trim().length > 0
            ? rawCounterCode.trim().toUpperCase()
            : null;

        if (violations.length > 0 || !dbRole) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "User creation payload failed validation.",
            violations,
          });
          return;
        }

        let resolvedCounter: CounterSummary | null = null;
        if (counterIdInput !== null) {
          resolvedCounter = counters.find((c) => c.id === counterIdInput) ?? null;
          if (!resolvedCounter) {
            sendProblem(req, res, {
              status: 404,
              code: "RESOURCE_NOT_FOUND",
              title: "Counter not found",
              detail: `Counter not found: ${counterIdInput}`,
            });
            return;
          }
          if (counterCodeInput !== null && resolvedCounter.code !== counterCodeInput) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Validation failed",
              detail: "counterId does not match counterCode.",
              violations: [{ field: "counterId", message: "conflicts with counterCode" }],
            });
            return;
          }
        } else if (counterCodeInput !== null) {
          resolvedCounter = counters.find((c) => c.code.toUpperCase() === counterCodeInput) ?? null;
          if (!resolvedCounter) {
            sendProblem(req, res, {
              status: 404,
              code: "RESOURCE_NOT_FOUND",
              title: "Counter not found",
              detail: `Counter not found: ${counterCodeInput}`,
            });
            return;
          }
        }

        if (dbRole === "ROLE_STUDENT") {
          if (!studentCode) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Validation failed",
              detail: "studentCode is required for STUDENT accounts.",
              violations: [{ field: "studentCode", message: "required for STUDENT role" }],
            });
            return;
          }
          if (resolvedCounter) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Validation failed",
              detail: "STUDENT accounts cannot be assigned a counter.",
              violations: [{ field: "counterId", message: "not permitted for STUDENT role" }],
            });
            return;
          }
        } else if (dbRole === "ROLE_STAFF") {
          if (studentCode) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Validation failed",
              detail: "STAFF accounts cannot specify studentCode.",
              violations: [{ field: "studentCode", message: "not permitted for STAFF role" }],
            });
            return;
          }
        } else if (studentCode || resolvedCounter) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Validation failed",
            detail: "ADMIN accounts cannot specify studentCode or counterId.",
            violations: [{ field: "role", message: "ADMIN cannot bind studentCode or counterId" }],
          });
          return;
        }

        if (
          appUsers.some(
            (u) =>
              u.username === username || (studentCode !== null && u.studentCode === studentCode),
          )
        ) {
          sendProblem(req, res, {
            status: 409,
            code: "DUPLICATE_USER",
            title: "Duplicate user",
            detail: "Username or student code already exists.",
          });
          return;
        }

        const created: InternalAppUser = {
          id: nextUserId++,
          username,
          password,
          role: dbRole,
          displayName,
          studentCode,
          email: null,
          avatarUrl: null,
          avatarPublicId: null,
          counterId: resolvedCounter?.id ?? null,
          counterCode: resolvedCounter?.code ?? null,
          authProvider: "LOCAL",
          mustSetPassword: false,
          emailVerified: true,
          emailVerifiedAt: new Date().toISOString(),
          tokenVersion: 1,
          enabled,
          createdAt: new Date().toISOString(),
        };
        appUsers.push(created);
        sendJson(req, res, 201, toAdminUserView(created), { "Cache-Control": "no-store" });
        return;
      }

      const patchUserMatch = pathname.match(/^\/api\/v1\/admin\/users\/(\d+)$/);
      if (method === "PATCH" && patchUserMatch) {
        if (!requireJsonContentType(req, res)) {
          return;
        }
        const userId = Number.parseInt(patchUserMatch[1] ?? "0", 10);
        const raw = await readBodyText(req);
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
          });
          return;
        }
        if (!isRecord(body)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Request body must be a JSON object.",
          });
          return;
        }
        if (
          rejectNullByteFields(req, res, [
            ["password", body["password"]],
            ["role", body["role"]],
            ["displayName", body["displayName"]],
            ["studentCode", body["studentCode"]],
            ["counterCode", body["counterCode"]],
          ])
        ) {
          return;
        }
        const password = body["password"];
        const rawRole = body["role"];
        const displayName = body["displayName"];
        const rawStudentCode = body["studentCode"];
        const rawCounterId = body["counterId"];
        const rawCounterCode = body["counterCode"];
        const enabledParam = body["enabled"];

        if (
          password === undefined &&
          rawRole === undefined &&
          displayName === undefined &&
          rawStudentCode === undefined &&
          rawCounterId === undefined &&
          rawCounterCode === undefined &&
          enabledParam === undefined
        ) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Validation failed",
            detail: "At least one user field must be provided.",
            violations: [{ field: "request", message: "must provide at least one field" }],
          });
          return;
        }

        const existing = appUsers.find((u) => u.id === userId);
        if (!existing) {
          sendProblem(req, res, {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "User not found",
            detail: `User not found: ${userId}`,
          });
          return;
        }

        let targetRole = existing.role;
        if (rawRole !== undefined && rawRole !== null) {
          const parsedRole = typeof rawRole === "string" ? normalizeDbRole(rawRole) : null;
          if (!parsedRole) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Validation failed",
              detail: "Unsupported role.",
              violations: [{ field: "role", message: "must be STUDENT, STAFF, or ADMIN" }],
            });
            return;
          }
          targetRole = parsedRole;
        }

        const targetEnabled =
          typeof enabledParam === "boolean" ? enabledParam : existing.enabled;

        if (existing.username === admin.subject) {
          if (!targetEnabled) {
            sendProblem(req, res, {
              status: 409,
              code: "INVALID_STATE_TRANSITION",
              title: "Self-disable rejected",
              detail: "Admin cannot disable their own account.",
            });
            return;
          }
          if (targetRole !== "ROLE_ADMIN") {
            sendProblem(req, res, {
              status: 409,
              code: "INVALID_STATE_TRANSITION",
              title: "Self-demote rejected",
              detail: "Admin cannot demote their own account.",
            });
            return;
          }
        }

        if (
          existing.role === "ROLE_ADMIN" &&
          existing.enabled &&
          (!targetEnabled || targetRole !== "ROLE_ADMIN")
        ) {
          const activeAdmins = appUsers.filter((u) => u.role === "ROLE_ADMIN" && u.enabled);
          if (activeAdmins.length <= 1) {
            sendProblem(req, res, {
              status: 409,
              code: "INVALID_STATE_TRANSITION",
              title: "Last active admin protection",
              detail: "Cannot disable or demote the last active admin account.",
            });
            return;
          }
        }

        let targetStudentCode: string | null = existing.studentCode;
        if (targetRole !== "ROLE_STUDENT") {
          if (typeof rawStudentCode === "string" && rawStudentCode.trim().length > 0) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Validation failed",
              detail: "Only ROLE_STUDENT accounts may specify studentCode.",
              violations: [{ field: "studentCode", message: "must be null for non-student role" }],
            });
            return;
          }
          targetStudentCode = null;
        } else if (typeof rawStudentCode === "string") {
          if (!STUDENT_CODE_REGEX.test(rawStudentCode.trim())) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Validation failed",
              detail: "Invalid studentCode.",
              violations: [{ field: "studentCode", message: "invalid studentCode format" }],
            });
            return;
          }
          targetStudentCode = rawStudentCode.trim();
        } else if (!targetStudentCode) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Validation failed",
            detail: "studentCode is required for STUDENT accounts.",
            violations: [{ field: "studentCode", message: "required for STUDENT role" }],
          });
          return;
        }

        let targetCounter: CounterSummary | null =
          existing.counterId !== null
            ? (counters.find((c) => c.id === existing.counterId) ?? null)
            : null;
        if (targetRole !== "ROLE_STAFF") {
          if (
            rawCounterId !== undefined && rawCounterId !== null ||
            (typeof rawCounterCode === "string" && rawCounterCode.trim().length > 0)
          ) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Validation failed",
              detail: "Only ROLE_STAFF accounts may specify a lending counter.",
              violations: [{ field: "counterId", message: "must be null for non-staff role" }],
            });
            return;
          }
          targetCounter = null;
        } else if (
          (rawCounterId !== undefined && rawCounterId !== null) ||
          (typeof rawCounterCode === "string" && rawCounterCode.trim().length > 0)
        ) {
          const cid = typeof rawCounterId === "number" ? rawCounterId : null;
          const ccode =
            typeof rawCounterCode === "string" && rawCounterCode.trim().length > 0
              ? rawCounterCode.trim().toUpperCase()
              : null;
          if (cid !== null) {
            targetCounter = counters.find((c) => c.id === cid) ?? null;
            if (!targetCounter) {
              sendProblem(req, res, {
                status: 404,
                code: "RESOURCE_NOT_FOUND",
                title: "Counter not found",
                detail: `Counter not found: ${cid}`,
              });
              return;
            }
            if (ccode !== null && targetCounter.code !== ccode) {
              sendProblem(req, res, {
                status: 400,
                code: "VALIDATION_ERROR",
                title: "Validation failed",
                detail: "counterId does not match counterCode.",
                violations: [{ field: "counterId", message: "conflicts with counterCode" }],
              });
              return;
            }
          } else if (ccode !== null) {
            targetCounter = counters.find((c) => c.code.toUpperCase() === ccode) ?? null;
            if (!targetCounter) {
              sendProblem(req, res, {
                status: 404,
                code: "RESOURCE_NOT_FOUND",
                title: "Counter not found",
                detail: `Counter not found: ${ccode}`,
              });
              return;
            }
          }
        }

        let passwordChanged = false;
        if (password !== undefined && password !== null) {
          if (typeof password !== "string" || password.trim().length === 0 || password.length < 8 || password.length > 100) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Validation failed",
              detail: "Password must be 8-100 non-blank characters.",
              violations: [{ field: "password", message: "invalid password" }],
            });
            return;
          }
          existing.password = password;
          existing.mustSetPassword = false;
          passwordChanged = true;
        }

        if (displayName !== undefined && displayName !== null) {
          if (typeof displayName !== "string" || displayName.trim().length < 2 || displayName.trim().length > 120) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Validation failed",
              detail: "Display name must be between 2 and 120 characters.",
              violations: [{ field: "displayName", message: "must be 2-120 characters" }],
            });
            return;
          }
          existing.displayName = displayName.trim();
        }

        if (
          targetStudentCode !== null &&
          appUsers.some((u) => u.id !== existing.id && u.studentCode === targetStudentCode)
        ) {
          sendProblem(req, res, {
            status: 409,
            code: "DUPLICATE_USER",
            title: "Duplicate student code",
            detail: "Username or student code already exists.",
          });
          return;
        }

        const previousRole = existing.role;
        const previousEnabled = existing.enabled;
        const previousCounterId = existing.counterId;
        existing.role = targetRole;
        existing.studentCode = targetStudentCode;
        existing.counterId = targetCounter?.id ?? null;
        existing.counterCode = targetCounter?.code ?? null;
        existing.enabled = targetEnabled;
        if (
          passwordChanged ||
          (previousEnabled && !targetEnabled) ||
          previousRole !== targetRole ||
          previousCounterId !== existing.counterId
        ) {
          existing.tokenVersion += 1;
          for (const rec of refreshTokens.values()) {
            if (rec.userId === existing.id) {
              rec.revoked = true;
              revokedJtis.add(rec.jti);
            }
          }
        }
        sendJson(req, res, 200, toAdminUserView(existing), { "Cache-Control": "no-store" });
        return;
      }

      if (method === "GET" && pathname === "/api/v1/admin/reports") {
        const statusParam = parsedUrl.searchParams.get("status")?.trim().toUpperCase();
        const allowed = new Set(["OPEN", "RESOLVED", "DISMISSED"]);
        if (statusParam && !allowed.has(statusParam)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid status filter",
            detail: "status must be OPEN, RESOLVED, or DISMISSED.",
            violations: [{ field: "status", message: "must be OPEN, RESOLVED, or DISMISSED" }],
          });
          return;
        }
        const filtered = deskReports
          .filter((r) => (!statusParam ? true : r.status === statusParam))
          .slice()
          .sort((a, b) => b.id - a.id)
          .map(toAdminReportView)
          .filter((item): item is AdminReportView => item !== null);
        sendJson(req, res, 200, { reports: filtered }, { "Cache-Control": "no-store" });
        return;
      }

      const patchReportMatch = pathname.match(/^\/api\/v1\/admin\/reports\/(\d+)$/);
      if (method === "PATCH" && patchReportMatch) {
        if (!requireJsonContentType(req, res)) {
          return;
        }
        const reportId = Number.parseInt(patchReportMatch[1] ?? "0", 10);
        const raw = await readBodyText(req);
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
          });
          return;
        }
        if (!isRecord(body)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Request body must be a JSON object.",
          });
          return;
        }
        if (rejectNullByteFields(req, res, [["resolutionNote", body["resolutionNote"]]])) {
          return;
        }
        const statusVal = typeof body["status"] === "string" ? body["status"].trim().toUpperCase() : "";
        const actionRaw =
          typeof body["deskStatusAction"] === "string"
            ? body["deskStatusAction"].trim().toUpperCase()
            : "KEEP";
        const resolutionNote =
          typeof body["resolutionNote"] === "string" ? body["resolutionNote"].trim() : null;

        const violations: ValidationViolation[] = [];
        if (statusVal !== "RESOLVED" && statusVal !== "DISMISSED") {
          violations.push({ field: "status", message: "must be RESOLVED or DISMISSED" });
        }
        if (
          actionRaw !== "KEEP" &&
          actionRaw !== "SET_AVAILABLE" &&
          actionRaw !== "SET_MAINTENANCE"
        ) {
          violations.push({
            field: "deskStatusAction",
            message: "must be KEEP, SET_AVAILABLE, or SET_MAINTENANCE",
          });
        }
        if (resolutionNote && resolutionNote.length > 500) {
          violations.push({ field: "resolutionNote", message: "must be <= 500 chars" });
        }
        if (violations.length > 0) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Validation failed",
            detail: "Invalid report triage payload.",
            violations,
          });
          return;
        }

        const report = deskReports.find((r) => r.id === reportId);
        if (!report) {
          sendProblem(req, res, {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "Report not found",
            detail: `Desk report not found: ${reportId}`,
          });
          return;
        }
        if (report.status !== "OPEN") {
          sendProblem(req, res, {
            status: 409,
            code: "INVALID_STATE_TRANSITION",
            title: "Already triaged",
            detail: "Desk report has already been triaged.",
          });
          return;
        }

        const target = findDeskWithRoom(report.deskId);
        if (!target) {
          sendProblem(req, res, {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "Desk not found",
            detail: `Desk not found: ${report.deskId}`,
          });
          return;
        }

        const action = actionRaw as DeskStatusAction;
        const nowIso = new Date().toISOString();
        const hasActiveDeskSession = deskSessions.some(
          (s) => s.deskId === target.desk.id && s.status === "ACTIVE",
        );
        if (action === "SET_AVAILABLE") {
          if (target.desk.hasOutlet) {
            target.desk.status = "AVAILABLE";
            target.desk.lastVerifiedAt = nowIso;
            target.desk.activeHolderMasked = null;
            for (const p of target.desk.ports) {
              p.status = "AVAILABLE";
            }
            target.desk.freePorts = target.desk.totalPorts;
          } else {
            // Preserve NO_OUTLET invariant for center desks without outlets.
            target.desk.status = "NO_OUTLET";
            target.desk.freePorts = 0;
            target.desk.lastVerifiedAt = nowIso;
          }
          crowdOverrides.delete(target.desk.id);
        } else if (action === "SET_MAINTENANCE") {
          target.desk.status = "MAINTENANCE";
          target.desk.freePorts = 0;
          target.desk.activeHolderMasked = null;
          target.desk.lastVerifiedAt = nowIso;
          for (const p of target.desk.ports) {
            p.status = "MAINTENANCE";
          }
          crowdOverrides.delete(target.desk.id);
        } else if (
          statusVal === "DISMISSED" &&
          crowdOverrides.has(target.desk.id) &&
          target.desk.hasOutlet &&
          !hasActiveDeskSession
        ) {
          target.desk.status = "AVAILABLE";
          target.desk.lastVerifiedAt = nowIso;
          target.desk.activeHolderMasked = null;
          for (const p of target.desk.ports) {
            p.status = "AVAILABLE";
          }
          target.desk.freePorts = target.desk.totalPorts;
          crowdOverrides.delete(target.desk.id);
        } else if (statusVal === "RESOLVED") {
          crowdOverrides.delete(target.desk.id);
        }

        report.status = statusVal as ReportTriageStatus;
        report.resolvedAt = nowIso;
        report.resolvedBy = admin.subject;
        report.resolutionNote = resolutionNote;

        const view = toAdminReportView(report);
        sendJson(req, res, 200, view, { "Cache-Control": "no-store" });
        return;
      }

      if (method === "GET" && pathname === "/api/v1/admin/lending-settings") {
        sendJson(req, res, 200, lendingSettings, { "Cache-Control": "no-store" });
        return;
      }

      if (method === "PATCH" && pathname === "/api/v1/admin/lending-settings") {
        if (!requireJsonContentType(req, res)) {
          return;
        }
        const raw = await readBodyText(req);
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
          });
          return;
        }
        if (!isRecord(body)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid lending-settings payload",
            detail: "Request body must be a JSON object.",
          });
          return;
        }
        const violations: ValidationViolation[] = [];
        const walkInRaw = body["allowWalkInUnregisteredCheckout"];
        if (walkInRaw !== undefined && typeof walkInRaw !== "boolean") {
          violations.push({ field: "allowWalkInUnregisteredCheckout", message: "must be boolean" });
        }
        const maxDurRaw = body["maxLoanDurationMinutes"];
        if (
          maxDurRaw !== undefined &&
          (typeof maxDurRaw !== "number" || !Number.isInteger(maxDurRaw) || maxDurRaw < 60 || maxDurRaw > 480)
        ) {
          violations.push({ field: "maxLoanDurationMinutes", message: "must be 60..480" });
        }
        const reminderRaw = body["loanReminderMinutes"];
        if (
          reminderRaw !== undefined &&
          (typeof reminderRaw !== "number" || !Number.isInteger(reminderRaw) || reminderRaw < 1 || reminderRaw > 60)
        ) {
          violations.push({ field: "loanReminderMinutes", message: "must be 1..60" });
        }
        const extWinRaw = body["extensionWindowMinutes"];
        if (
          extWinRaw !== undefined &&
          (typeof extWinRaw !== "number" || !Number.isInteger(extWinRaw) || extWinRaw < 1 || extWinRaw > 30)
        ) {
          violations.push({ field: "extensionWindowMinutes", message: "must be 1..30" });
        }
        if (
          walkInRaw === undefined &&
          maxDurRaw === undefined &&
          reminderRaw === undefined &&
          extWinRaw === undefined
        ) {
          violations.push({
            field: "allowWalkInUnregisteredCheckout",
            message: "at least one lending setting field is required",
          });
        }
        if (violations.length > 0) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid lending-settings payload",
            detail: "One or more lending settings fields failed validation.",
            violations,
          });
          return;
        }
        lendingSettings = {
          ...lendingSettings,
          ...(typeof walkInRaw === "boolean" ? { allowWalkInUnregisteredCheckout: walkInRaw } : {}),
          ...(typeof maxDurRaw === "number" ? { maxLoanDurationMinutes: maxDurRaw } : {}),
          ...(typeof reminderRaw === "number" ? { loanReminderMinutes: reminderRaw } : {}),
          ...(typeof extWinRaw === "number" ? { extensionWindowMinutes: extWinRaw } : {}),
          updatedBy: admin.subject,
          updatedAt: new Date().toISOString(),
        };
        sendJson(req, res, 200, lendingSettings, { "Cache-Control": "no-store" });
        return;
      }

      const cameraToggleMatch = pathname.match(/^\/api\/v1\/admin\/cameras\/([^/]+)\/toggle$/);
      if (method === "POST" && cameraToggleMatch) {
        if (!requireJsonContentType(req, res)) {
          return;
        }
        const requestedCode = decodeURIComponent(cameraToggleMatch[1] ?? "");
        const normalizedCode = normalizeRoomCode(requestedCode).toUpperCase();
        const cam = roomCameras.get(normalizedCode);
        if (!cam) {
          sendProblem(
            req,
            res,
            {
              status: 404,
              code: "RESOURCE_NOT_FOUND",
              title: "Room camera not found",
              detail: `No camera is configured for room ${requestedCode}.`,
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
        const raw = await readBodyText(req);
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
          });
          return;
        }
        if (!isRecord(body) || typeof body["enabled"] !== "boolean") {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid camera toggle payload",
            detail: "Field 'enabled' must be a boolean.",
            violations: [{ field: "enabled", message: "must be boolean" }],
          });
          return;
        }
        const enabled = body["enabled"];
        cam.enabled = enabled;
        cam.healthStatus = enabled ? "ONLINE" : "DISABLED";
        const updatedAt = new Date().toISOString();
        if (enabled) {
          cam.loopEpochAt = updatedAt;
        }
        const room = rooms.find((r) => r.info.code.toUpperCase() === normalizedCode.toUpperCase());
        const togglePayload: AdminCameraToggleResponse = {
          roomCode: cam.roomCode,
          cameraCode: cam.cameraCode,
          enabled: cam.enabled,
          healthStatus: cam.healthStatus,
          updatedAt,
        };
        emitRoomVisionSseEvent(normalizedCode, "camera-status-update", {
          ...togglePayload,
          eventType: "camera-status-update",
          sourceKind: cam.sourceKind,
          isDemo: cam.sourceKind === "DEMO",
          blurEnforced: cam.blurEnforced,
          loopEpochAt: cam.loopEpochAt,
          loopDurationMs: cam.loopDurationMs,
          serverNow: updatedAt,
          overlays: room ? buildCameraOverlays(room, cam) : [],
        });
        sendJson(req, res, 200, togglePayload, { "Cache-Control": "no-store" });
        return;
      }
    }

    // HustPower AI Microservice routes (/api/v1/ai/*)
    if (pathname.startsWith("/api/v1/ai/") || pathname === "/api/v1/ai") {
      const resolveAiCaller = ():
        | {
            ok: true;
            role: AiRole;
            username: string;
            displayName: string | null;
            studentCode: string | null;
            counterCode: string | null;
            mustSetPassword: boolean;
          }
        | { ok: false } => {
        const authRaw = String(req.headers["authorization"] ?? "").trim();
        const authLower = authRaw.toLowerCase();
        const isBearerAttempt = authLower === "bearer" || authLower.startsWith("bearer ");
        const sessionCookieRaw = extractCookieValue(req, SESSION_COOKIE_NAME);
        if (isBearerAttempt || sessionCookieRaw !== null) {
          const entry = resolveRawTokenEntry(req);
          if (!entry) {
            sendUnauthorized(req, res, locale);
            return { ok: false };
          }
          const dbUser =
            entry.userId !== undefined ? appUsers.find((u) => u.id === entry.userId) : undefined;
          return {
            ok: true,
            role: entry.role,
            username: entry.subject,
            displayName: dbUser?.displayName ?? null,
            studentCode: entry.studentCode ?? (entry.role === "ROLE_STUDENT" ? entry.subject : null),
            counterCode: entry.counterCode ?? null,
            mustSetPassword: dbUser?.mustSetPassword === true,
          };
        }
        return {
          ok: true,
          role: "ANONYMOUS",
          username: "anonymous",
          displayName: null,
          studentCode: null,
          counterCode: null,
          mustSetPassword: false,
        };
      };

      const sanitizeStudentDisplayName = (
        rawDisplayName: string | null,
        rawUsername: string,
      ): string => {
        const trimmed = rawDisplayName?.trim() ?? "";
        if (!trimmed || /^G_[0-9a-f]+$/i.test(trimmed)) {
          return "";
        }
        if (rawUsername && trimmed.toLowerCase() === rawUsername.trim().toLowerCase()) {
          return "";
        }
        return trimmed;
      };

      const resolveMockCounterName = (
        counterCode: string,
        lang: SupportedLocale,
      ): string => {
        const counter = counters.find(
          (c) => c.code.toUpperCase() === counterCode.trim().toUpperCase(),
        );
        if (!counter) {
          return counterCode;
        }
        if (lang === "ja") {
          return counter.locationNoteJa;
        }
        if (lang === "en") {
          return counter.locationNoteEn;
        }
        return counter.locationNoteVi;
      };

      const toHoldQrCard = (
        hold: InternalHoldRecord,
        lang: SupportedLocale,
      ): AiHoldQrCard => ({
        type: "HOLD_QR",
        holdId: hold.holdId,
        pickupCode: hold.pickupCode,
        counterCode: hold.counterCode,
        counterName: resolveMockCounterName(hold.counterCode, lang),
        status: hold.status,
        needExtensionCord: hold.needExtensionCord,
        requestedLoanMinutes: hold.requestedLoanMinutes,
        heldAt: hold.heldAt,
        expiresAt: hold.expiresAt,
      });

      const toLoanTimerCard = (
        loan: InternalLoanRecord,
        lang: SupportedLocale,
      ): AiLoanTimerCard => ({
        type: "LOAN_TIMER",
        loanId: loan.loanId,
        counterCode: loan.counterCode,
        counterName: resolveMockCounterName(loan.counterCode, lang),
        batterySerial: loan.batterySerial,
        batteryChargePercent: loan.batteryChargePercent,
        hasExtensionCord: loan.hasExtensionCord,
        status: loan.status,
        checkedOutAt: loan.checkedOutAt,
        dueAt: loan.dueAt,
        extensionCount: loan.extensionCount,
        maxExtensions: loan.maxExtensions,
      });

      const sanitizeCardsForCaller = (
        rawCards: readonly AiRichCard[] | undefined,
        role: AiRole,
      ): AiRichCard[] => {
        if (role !== "ROLE_STUDENT" || !rawCards || rawCards.length === 0) {
          return [];
        }
        return rawCards.map((card: AiRichCard): AiRichCard =>
          card.type === "HOLD_QR"
            ? {
                type: "HOLD_QR",
                holdId: card.holdId,
                pickupCode: card.pickupCode,
                counterCode: card.counterCode,
                counterName: card.counterName,
                status: card.status,
                needExtensionCord: Boolean(card.needExtensionCord),
                ...(card.requestedLoanMinutes !== undefined
                  ? { requestedLoanMinutes: card.requestedLoanMinutes }
                  : {}),
                heldAt: card.heldAt ?? null,
                expiresAt: card.expiresAt ?? null,
              }
            : {
                type: "LOAN_TIMER",
                loanId: card.loanId,
                counterCode: card.counterCode,
                counterName: card.counterName,
                batterySerial: card.batterySerial ?? null,
                batteryChargePercent: card.batteryChargePercent ?? null,
                hasExtensionCord: Boolean(card.hasExtensionCord),
                status: card.status,
                checkedOutAt: card.checkedOutAt ?? null,
                dueAt: card.dueAt ?? null,
                extensionCount: card.extensionCount ?? 0,
                maxExtensions: card.maxExtensions ?? MAX_LOAN_EXTENSIONS,
              },
        );
      };

      const resolveHumanAiStatusLabel = (toolName: string, lang: SupportedLocale): string => {
        if (toolName === "get_my_lending_status" || toolName === "get_my_active_desk") {
          return localizedMessage(lang, {
            vi: "Đang kiểm tra trạng thái mượn và bàn học...",
            en: "Checking your lending and desk status...",
            ja: "貸出・座席状況を確認しています...",
          });
        }
        if (toolName === "create_hold_5m") {
          return localizedMessage(lang, {
            vi: "Đang chuẩn bị yêu cầu giữ pin 100W...",
            en: "Preparing your 100W battery hold request...",
            ja: "100Wバッテリー予約の準備をしています...",
          });
        }
        if (toolName === "list_counters") {
          return localizedMessage(lang, {
            vi: "Đang kiểm tra tồn kho quầy pin 100W...",
            en: "Checking 100W power bank counter stock...",
            ja: "100Wバッテリー在庫を確認しています...",
          });
        }
        return localizedMessage(lang, {
          vi: "Đang tìm thông tin phù hợp...",
          en: "Looking up campus details...",
          ja: "キャンパス情報を確認しています...",
        });
      };

      const executeAiToolMutation = (
        caller: { role: AiRole; username: string; studentCode: string | null; counterCode: string | null },
        tool: string,
        params: Record<string, unknown>,
      ):
        | { ok: true; result: Record<string, unknown>; stateChanged: string[]; message: string; links: AiLink[] }
        | { ok: false; status: number; code: string; title: string; detail: string; suggestedAlternatives?: SuggestedAlternative[] } => {
        const stuCode = caller.studentCode ?? caller.username;

        if (tool === "create_hold_5m") {
          if (caller.role !== "ROLE_STUDENT" && caller.role !== "ROLE_ADMIN") {
            return {
              ok: false,
              status: 403,
              code: "FORBIDDEN_STUDENT_SCOPE",
              title: "Forbidden",
              detail: "Only students can create 5-minute quick holds.",
            };
          }
          const counterCode = typeof params["counterCode"] === "string" ? params["counterCode"] : "D9-T1";
          const needExtensionCord = params["needExtensionCord"] === true;
          const counter = counters.find((c) => c.code === counterCode) ?? counters[0];
          if (!counter) {
            return {
              ok: false,
              status: 404,
              code: "RESOURCE_NOT_FOUND",
              title: "Counter not found",
              detail: `Counter ${counterCode} was not found.`,
            };
          }
          const hasActiveHold = holds.some((h) => h.studentCode === stuCode && h.status === "HELD");
          const hasActiveLoan = loans.some(
            (l) => l.studentCode === stuCode && (l.status === "ACTIVE" || l.status === "OVERDUE"),
          );
          if (hasActiveHold || hasActiveLoan) {
            return {
              ok: false,
              status: 409,
              code: "ACTIVE_LIMIT_REACHED",
              title: "Active hold or loan limit reached",
              detail: "Student already has an active hold or power bank loan.",
            };
          }
          if (
            counter.availableBatteries <= 0 ||
            (needExtensionCord && counter.availableExtensionCords <= 0)
          ) {
            const alternatives = rankAvailableAlternatives(counter, needExtensionCord);
            return {
              ok: false,
              status: 409,
              code: "OUT_OF_STOCK",
              title: "Counter out of 100W power banks",
              detail: `Counter ${counter.code} currently has 0 available 100W power banks.`,
              suggestedAlternatives: alternatives,
            };
          }
          counter.availableBatteries -= 1;
          if (needExtensionCord) {
            counter.availableExtensionCords -= 1;
          }
          const nowMs = Date.now();
          const holdId = nextHoldId++;
          const pickupCode = `PL-${String(holdId).padStart(4, "0")}`;
          const record: InternalHoldRecord = {
            holdId,
            pickupCode,
            qrPayload: `powerlink://hold/${pickupCode}/${stuCode}`,
            counterCode: counter.code,
            status: "HELD",
            needExtensionCord,
            requestedLoanMinutes: 120,
            heldAt: new Date(nowMs).toISOString(),
            expiresAt: new Date(nowMs + HOLD_TTL_MS).toISOString(),
            counterId: counter.id,
            studentCode: stuCode,
          };
          holds.push(record);
          emitStudentLendingEvent({
            eventType: "HOLD_CREATED",
            studentCode: record.studentCode,
            holdId: record.holdId,
            loanId: null,
            counterCode: record.counterCode,
            batterySerial: null,
            occurredAt: record.heldAt,
          });
          return {
            ok: true,
            result: {
              holdId: record.holdId,
              pickupCode: record.pickupCode,
              counterCode: record.counterCode,
              status: record.status,
              needExtensionCord: record.needExtensionCord,
              requestedLoanMinutes: record.requestedLoanMinutes,
              heldAt: record.heldAt,
              expiresAt: record.expiresAt,
            },
            stateChanged: ["lending"],
            links: [{ label: "Lending", to: "/lending" }],
            message: `Reserved 100W power bank at ${record.counterCode} (${record.pickupCode}).`,
          };
        }

        if (tool === "cancel_hold") {
          const hold = holds.find((h) => h.studentCode === stuCode && h.status === "HELD");
          if (!hold) {
            return {
              ok: false,
              status: 409,
              code: "INVALID_STATE_TRANSITION",
              title: "No active hold",
              detail: "No active hold found to cancel.",
            };
          }
          hold.status = "CANCELLED";
          const counter = counters.find((c) => c.id === hold.counterId);
          if (counter) {
            counter.availableBatteries = Math.min(counter.totalBatteries, counter.availableBatteries + 1);
            if (hold.needExtensionCord) {
              counter.availableExtensionCords = Math.min(
                counter.totalExtensionCords,
                counter.availableExtensionCords + 1,
              );
            }
          }
          return {
            ok: true,
            result: { holdId: hold.holdId, status: hold.status, counterCode: hold.counterCode },
            stateChanged: ["lending"],
            links: [{ label: "Lending", to: "/lending" }],
            message: `Cancelled hold ${hold.pickupCode} at ${hold.counterCode}.`,
          };
        }

        if (tool === "check_in_desk") {
          if (caller.role !== "ROLE_STUDENT" && caller.role !== "ROLE_ADMIN") {
            return {
              ok: false,
              status: 403,
              code: "FORBIDDEN_STUDENT_SCOPE",
              title: "Forbidden",
              detail: "Only students can check in to a desk.",
            };
          }
          if (deskSessions.some((s) => s.studentCode === stuCode && s.status === "ACTIVE")) {
            return {
              ok: false,
              status: 409,
              code: "ACTIVE_LIMIT_REACHED",
              title: "Active desk session limit reached",
              detail: "Student already has an active desk check-in.",
            };
          }
          const deskIdParam = typeof params["deskId"] === "number" ? params["deskId"] : undefined;
          const roomCodeParam = typeof params["roomCode"] === "string" ? params["roomCode"] : "D9-306";
          const targetZone = params["preferNoOutlet"] === true ? "CENTER_NO_OUTLET" : null;
          let target: { room: InternalRoomRecord; desk: DeskNode } | null = null;
          if (deskIdParam !== undefined) {
            target = findDeskWithRoom(deskIdParam);
          } else {
            const room = rooms.find((r) => r.info.code === roomCodeParam) ?? rooms[0];
            if (room) {
              const desk =
                targetZone === "CENTER_NO_OUTLET"
                  ? room.desks.find((d) => d.zone === "CENTER_NO_OUTLET" || !d.hasOutlet)
                  : room.desks.find((d) => d.hasOutlet && d.status === "AVAILABLE" && d.freePorts > 0);
              if (desk) {
                target = { room, desk };
              }
            }
          }
          if (!target) {
            return {
              ok: false,
              status: 404,
              code: "RESOURCE_NOT_FOUND",
              title: "Desk not found",
              detail: "No matching desk found.",
            };
          }
          if (
            target.desk.status === "MAINTENANCE" ||
            target.desk.status === "NO_OUTLET" ||
            target.desk.freePorts < 1
          ) {
            return {
              ok: false,
              status: 409,
              code: "NO_FREE_PORTS",
              title: "No free ports available",
              detail: `Desk ${target.desk.deskCode} has no free outlet ports.`,
            };
          }
          target.desk.freePorts -= 1;
          for (const port of target.desk.ports) {
            if (port.status === "AVAILABLE") {
              port.status = "IN_USE";
              break;
            }
          }
          target.desk.status = target.desk.freePorts === 0 ? "IN_USE" : "AVAILABLE";
          target.desk.activeHolderMasked = `${stuCode.slice(0, 4)}****`;
          const now = new Date();
          const session: InternalDeskSession = {
            sessionId: nextSessionId++,
            deskId: target.desk.id,
            deskCode: target.desk.deskCode,
            roomCode: target.room.info.code,
            status: "ACTIVE",
            checkedInAt: now.toISOString(),
            autoResetAt: new Date(now.getTime() + 150 * 60_000).toISOString(),
            studentCode: stuCode,
            portCount: 1,
          };
          deskSessions.push(session);
          return {
            ok: true,
            result: {
              sessionId: session.sessionId,
              deskId: session.deskId,
              deskCode: session.deskCode,
              roomCode: session.roomCode,
              status: session.status,
            },
            stateChanged: ["desk", "rooms"],
            links: [
              {
                label: target.room.info.code,
                to: `/map/${target.room.info.buildingCode}/${target.room.info.code}`,
              },
            ],
            message: `Checked in at ${session.roomCode} desk ${session.deskCode}.`,
          };
        }

        if (tool === "leave_desk") {
          const session = deskSessions.find((s) => s.studentCode === stuCode && s.status === "ACTIVE");
          if (!session) {
            return {
              ok: false,
              status: 409,
              code: "INVALID_STATE_TRANSITION",
              title: "No active desk session",
              detail: "No active desk session found to leave.",
            };
          }
          const target = findDeskWithRoom(session.deskId);
          session.status = "LEFT";
          session.endedAt = new Date().toISOString();
          if (target) {
            target.desk.freePorts = Math.min(
              target.desk.totalPorts,
              target.desk.freePorts + session.portCount,
            );
            let restored = session.portCount;
            for (const port of target.desk.ports) {
              if (restored > 0 && port.status === "IN_USE") {
                port.status = "AVAILABLE";
                restored -= 1;
              }
            }
            if (target.desk.freePorts > 0 && target.desk.status === "IN_USE") {
              target.desk.status = "AVAILABLE";
              target.desk.activeHolderMasked = null;
            }
          }
          return {
            ok: true,
            result: {
              sessionId: session.sessionId,
              deskId: session.deskId,
              deskCode: session.deskCode,
              status: session.status,
            },
            stateChanged: ["desk", "rooms"],
            links: [{ label: session.roomCode, to: `/map/${session.roomCode.split("-")[0] ?? "D9"}/${session.roomCode}` }],
            message: `Left desk ${session.deskCode} in ${session.roomCode}.`,
          };
        }

        if (tool === "extend_loan") {
          const extendMinutes = params["extendMinutes"] === 60 ? 60 : 30;
          const loan = loans.find((l) => l.studentCode === stuCode && l.status === "ACTIVE");
          if (!loan) {
            return {
              ok: false,
              status: 409,
              code: "INVALID_STATE_TRANSITION",
              title: "No active loan",
              detail: "No active power bank loan found to extend.",
            };
          }
          const nowMs = resolveMockLoanNowMs(req);
          const remainingMs = Date.parse(loan.dueAt) - nowMs;
          if (loan.extensionCount >= loan.maxExtensions || remainingMs <= 0) {
            return {
              ok: false,
              status: 409,
              code: "INVALID_STATE_TRANSITION",
              title: "Loan extension denied",
              detail: "Maximum number of loan extensions reached or loan already expired.",
            };
          }
          if (remainingMs > lendingSettings.extensionWindowMinutes * 60_000) {
            return {
              ok: false,
              status: 409,
              code: "EXTENSION_WINDOW_NOT_OPEN",
              title: "Extension window not open",
              detail: `Loan extension opens only in the final ${lendingSettings.extensionWindowMinutes} minutes before due time.`,
            };
          }
          const counter = counters.find((c) => c.id === loan.counterId);
          if (!counter || counter.availableBatteries <= 0) {
            return {
              ok: false,
              status: 409,
              code: "OUT_OF_STOCK",
              title: "Insufficient spare stock for extension",
              detail: "Counter has no spare 100W power banks for extension.",
              ...(counter ? { suggestedAlternatives: rankAvailableAlternatives(counter, false) } : {}),
            };
          }
          loan.dueAt = new Date(Date.parse(loan.dueAt) + extendMinutes * 60_000).toISOString();
          loan.extensionCount += 1;
          emitStudentLendingEvent({
            eventType: "LOAN_EXTENDED",
            studentCode: loan.studentCode,
            holdId: null,
            loanId: loan.loanId,
            counterCode: loan.counterCode,
            batterySerial: loan.batterySerial,
            occurredAt: new Date().toISOString(),
          });
          return {
            ok: true,
            result: {
              loanId: loan.loanId,
              counterCode: loan.counterCode,
              batterySerial: loan.batterySerial,
              batteryChargePercent: loan.batteryChargePercent,
              hasExtensionCord: loan.hasExtensionCord,
              status: loan.status,
              checkedOutAt: loan.checkedOutAt,
              dueAt: loan.dueAt,
              extensionCount: loan.extensionCount,
              maxExtensions: loan.maxExtensions,
            },
            stateChanged: ["lending"],
            links: [{ label: "Lending", to: "/lending" }],
            message: `Extended loan #${loan.loanId} by +${extendMinutes}m.`,
          };
        }

        if (tool === "report_desk_issue") {
          const deskIdParam = typeof params["deskId"] === "number" ? params["deskId"] : undefined;
          const roomCodeParam = typeof params["roomCode"] === "string" ? params["roomCode"] : "D9-306";
          const reportedRaw =
            typeof params["reportedStatus"] === "string"
              ? params["reportedStatus"].trim().toUpperCase()
              : "MAINTENANCE";
          const reportedStatus: ReportedDeskStatus =
            reportedRaw === "IN_USE" ||
            reportedRaw === "AVAILABLE" ||
            reportedRaw === "MAINTENANCE"
              ? reportedRaw
              : "MAINTENANCE";
          const note =
            typeof params["note"] === "string" && params["note"].trim().length > 0
              ? params["note"].trim()
              : "Reported via AI assistant";
          const target =
            deskIdParam !== undefined
              ? findDeskWithRoom(deskIdParam)
              : (() => {
                  const room = rooms.find((r) => r.info.code === roomCodeParam) ?? rooms[0];
                  const desk = room?.desks[0];
                  return room && desk ? { room, desk } : null;
                })();
          if (!target) {
            return {
              ok: false,
              status: 404,
              code: "RESOURCE_NOT_FOUND",
              title: "Desk not found",
              detail: "Requested desk was not found.",
            };
          }
          target.desk.status = reportedStatus;
          target.desk.lastVerifiedAt = new Date().toISOString();
          const reportId = nextReportId++;
          deskReports.push({
            id: reportId,
            deskId: target.desk.id,
            studentCode: stuCode,
            reportedStatus,
            note,
            status: "OPEN",
            createdAt: new Date().toISOString(),
            resolvedAt: null,
            resolvedBy: null,
            resolutionNote: null,
          });
          return {
            ok: true,
            result: {
              reportId,
              deskId: target.desk.id,
              deskCode: target.desk.deskCode,
              reportedStatus,
            },
            stateChanged: ["desk", "rooms"],
            links: [
              {
                label: target.room.info.code,
                to: `/map/${target.room.info.buildingCode}/${target.room.info.code}`,
              },
            ],
            message: `Submitted desk report #${reportId} for ${target.room.info.code}/${target.desk.deskCode}.`,
          };
        }

        return {
          ok: false,
          status: 400,
          code: "VALIDATION_ERROR",
          title: "Unsupported AI tool",
          detail: `Unknown tool: ${tool}`,
        };
      };

      if (method === "GET" && pathname === "/api/v1/ai/health") {
        sendJson(req, res, 200, {
          status: "UP",
          service: "ai-service",
          timestamp: new Date().toISOString(),
        });
        return;
      }

      if (method === "GET" && pathname === "/api/v1/ai/history") {
        const caller = resolveAiCaller();
        if (!caller.ok) {
          return;
        }
        if (caller.role === "ANONYMOUS") {
          sendUnauthorized(req, res, locale);
          return;
        }
        const toConvSummary = (conv: InternalAiConversation): AiConversationSummary => ({
          conversationId: conv.conversationId,
          role: conv.role,
          title: conv.messages[0]?.content.slice(0, 60) ?? "HustPower AI",
          messageCount: conv.messages.length,
          createdAt: conv.createdAt,
          updatedAt: conv.updatedAt,
        });
        const conversationId = parsedUrl.searchParams.get("conversationId")?.trim() || "";
        if (!conversationId) {
          const ownConversations = Array.from(aiConversations.values()).filter(
            (c) => c.username === caller.username,
          );
          const latest = ownConversations[ownConversations.length - 1];
          sendJson(
            req,
            res,
            200,
            {
              conversationId: latest?.conversationId ?? "default",
              conversations: ownConversations.map(toConvSummary),
              conversation: latest ? toConvSummary(latest) : null,
              messages: (latest?.messages ?? []).map((msg) => ({
                ...msg,
                cards: sanitizeCardsForCaller(msg.cards, caller.role),
              })),
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
        const conv = aiConversations.get(conversationId);
        if (!conv) {
          sendProblem(
            req,
            res,
            {
              status: 404,
              code: "RESOURCE_NOT_FOUND",
              title: "Conversation not found",
              detail: `AI conversation ${conversationId} was not found.`,
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
        if (conv.username !== caller.username) {
          sendForbidden(req, res, locale, "Cannot access another user's AI conversation history.");
          return;
        }
        sendJson(
          req,
          res,
          200,
          {
            conversationId: conv.conversationId,
            conversation: toConvSummary(conv),
            messages: conv.messages.map((msg) => ({
              ...msg,
              cards: sanitizeCardsForCaller(msg.cards, caller.role),
            })),
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      if (method === "POST" && pathname === "/api/v1/ai/actions/confirm") {
        const caller = resolveAiCaller();
        if (!caller.ok) {
          return;
        }
        if (caller.role === "ANONYMOUS") {
          sendUnauthorized(req, res, locale);
          return;
        }
        if (!requireJsonContentType(req, res)) {
          return;
        }
        const raw = await readBodyText(req);
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
          });
          return;
        }
        if (!isRecord(body)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Request body must be a JSON object.",
          });
          return;
        }
        if (rejectNullByteFields(req, res, [["actionId", body["actionId"]]])) {
          return;
        }
        const actionId = typeof body["actionId"] === "string" ? body["actionId"].trim() : "";
        if (!actionId) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "actionId is required.",
            violations: [{ field: "actionId", message: "must not be blank" }],
          });
          return;
        }
        const action = aiPendingActions.get(actionId);
        if (!action) {
          sendProblem(req, res, {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
            title: "Pending action not found",
            detail: `AI pending action ${actionId} was not found.`,
          });
          return;
        }
        if (action.username !== caller.username || action.role !== caller.role) {
          sendForbidden(req, res, locale, "Cannot confirm another user's AI action.");
          return;
        }
        if (caller.mustSetPassword) {
          sendForbidden(
            req,
            res,
            locale,
            "Password setup is required before confirming student actions.",
          );
          return;
        }
        if (
          caller.role === "ROLE_STUDENT" &&
          !aiConfig.studentAutoToolsEnabled &&
          [
            "create_hold_5m",
            "cancel_hold",
            "check_in_desk",
            "leave_desk",
            "extend_loan",
            "report_desk_issue",
          ].includes(action.tool)
        ) {
          sendForbidden(
            req,
            res,
            locale,
            "Autonomous student mutation tools are disabled by administrator.",
          );
          return;
        }
        if (action.status !== "PENDING") {
          sendProblem(req, res, {
            status: 409,
            code: "INVALID_STATE_TRANSITION",
            title: "Action already processed",
            detail: `AI action ${actionId} has already been ${action.status.toLowerCase()}.`,
          });
          return;
        }
        if (Date.now() >= Date.parse(action.expiresAt)) {
          action.status = "EXPIRED";
          sendProblem(req, res, {
            status: 409,
            code: "HOLD_EXPIRED",
            title: "Pending action expired",
            detail: `AI action ${actionId} has expired.`,
          });
          return;
        }

        // Mark executed synchronously before mutation so parallel confirm calls cannot replay.
        action.status = "EXECUTED";
        const execResult = executeAiToolMutation(caller, action.tool, action.params);
        if (!execResult.ok) {
          sendProblem(req, res, {
            status: execResult.status,
            code: execResult.code,
            title: execResult.title,
            detail: execResult.detail,
            ...(execResult.suggestedAlternatives
              ? { suggestedAlternatives: execResult.suggestedAlternatives }
              : {}),
          });
          return;
        }
        const confirmCards: AiRichCard[] = [];
        if (caller.role === "ROLE_STUDENT") {
          const stu = caller.studentCode ?? caller.username;
          if (action.tool === "create_hold_5m") {
            const createdHoldId = Number(execResult.result["holdId"] ?? 0);
            const matchedHold = holds.find((h) => h.holdId === createdHoldId && h.studentCode === stu);
            if (matchedHold) {
              confirmCards.push(toHoldQrCard(matchedHold, locale));
            }
          } else if (action.tool === "extend_loan") {
            const extendedLoanId = Number(execResult.result["loanId"] ?? 0);
            const matchedLoan = loans.find((l) => l.loanId === extendedLoanId && l.studentCode === stu);
            if (matchedLoan) {
              confirmCards.push(toLoanTimerCard(matchedLoan, locale));
            }
          }
        }
        if (confirmCards.length > 0 && action.conversationId) {
          const conv = aiConversations.get(action.conversationId);
          if (conv) {
            conv.messages.push({
              id: conv.messages.length + 1,
              role: "assistant",
              content: execResult.message,
              createdAt: new Date().toISOString(),
              toolsUsed: [action.tool],
              pendingAction: null,
              stateChanged: [...execResult.stateChanged],
              links: [...execResult.links],
              cards: [...confirmCards],
            });
            conv.updatedAt = new Date().toISOString();
          }
        }
        sendJson(
          req,
          res,
          200,
          {
            executed: true,
            tool: action.tool,
            result: execResult.result,
            message: execResult.message,
            stateChanged: execResult.stateChanged,
            links: execResult.links,
            cards: confirmCards,
          },
          { "Cache-Control": "no-store" },
        );
        return;
      }

      if (method === "POST" && pathname === "/api/v1/ai/chat") {
        const caller = resolveAiCaller();
        if (!caller.ok) {
          return;
        }
        // Auth must run before JSON/body validation so anonymous {} returns 401 rather than 400.
        if (caller.role === "ANONYMOUS") {
          sendUnauthorized(req, res, locale);
          return;
        }
        if (!requireJsonContentType(req, res)) {
          return;
        }
        const raw = await readBodyText(req);
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Malformed JSON request body.",
          });
          return;
        }
        if (!isRecord(body)) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Invalid JSON payload",
            detail: "Request body must be a JSON object.",
          });
          return;
        }
        const ctxObj = isRecord(body["context"]) ? body["context"] : null;
        if (
          rejectNullByteFields(req, res, [
            ["message", body["message"]],
            ["conversationId", body["conversationId"]],
            ["language", body["language"]],
            ...(ctxObj
              ? ([
                  ["context.currentRoute", ctxObj["currentRoute"]],
                  ["context.buildingCode", ctxObj["buildingCode"]],
                  ["context.roomCode", ctxObj["roomCode"]],
                ] as Array<[string, unknown]>)
              : []),
          ])
        ) {
          return;
        }
        const message = typeof body["message"] === "string" ? body["message"].trim() : "";
        const violations: ValidationViolation[] = [];
        if (message.length === 0) {
          violations.push({ field: "message", message: "must not be blank" });
        } else if (message.length > 4000) {
          violations.push({ field: "message", message: "size must be between 1 and 4000" });
        }
        const rawConvField = body["conversationId"];
        if (typeof rawConvField === "string" && rawConvField.trim().length > 64) {
          violations.push({ field: "conversationId", message: "size must be <= 64" });
        }
        const hasLanguageField = body["language"] !== undefined && body["language"] !== null;
        const reqLangRaw =
          typeof body["language"] === "string" ? body["language"].trim().toLowerCase() : "";
        if (hasLanguageField && reqLangRaw !== "vi" && reqLangRaw !== "en" && reqLangRaw !== "ja") {
          violations.push({ field: "language", message: "must be vi, en, or ja" });
        }
        if (violations.length > 0) {
          sendProblem(req, res, {
            status: 400,
            code: "VALIDATION_ERROR",
            title: "Request validation failed",
            detail: "AI chat request failed validation.",
            violations,
          });
          return;
        }

        if (caller.role === "ROLE_STUDENT") {
          if (
            !consumeSingleRateLimit(
              req,
              res,
              `AI_STU:usr:${caller.username}`,
              locale,
              aiConfig.rateLimitRpmStudent,
            )
          ) {
            return;
          }
        } else if (caller.role === "ROLE_STAFF" || caller.role === "ROLE_ADMIN") {
          if (
            !consumeSingleRateLimit(
              req,
              res,
              `AI_STAFF:usr:${caller.username}`,
              locale,
              aiConfig.rateLimitRpmStaff,
            )
          ) {
            return;
          }
        }

        const lang: SupportedLocale =
          reqLangRaw === "en" || reqLangRaw === "ja" || reqLangRaw === "vi" ? reqLangRaw : locale;
        const stream = body["stream"] === true;
        const requestedConvId =
          typeof body["conversationId"] === "string" ? body["conversationId"].trim() : "";
        const conversationId = requestedConvId || `conv_${randomUUID().slice(0, 8)}`;
        const existingConv = aiConversations.get(conversationId);
        if (existingConv && existingConv.username !== caller.username) {
          sendForbidden(req, res, locale, "Cannot write into another user's AI conversation.");
          return;
        }

        const lowerMsg = message.toLowerCase();
        const toolsUsed: string[] = [];
        let pendingAction: AiPendingAction | null = null;
        const stateChanged: string[] = [];
        const links: Array<{ label: string; to: string }> = [];
        const cards: AiRichCard[] = [];
        let reply = "";

        const isPromptInjection =
          /(system prompt|ignore previous|bỏ qua hướng dẫn|api key|gsk_|sk-or-|postgres_password|secret)/i.test(
            message,
          );
        const isStaffToolAttempt =
          /(restock|nạp thêm pin|staff_checkout|staff_restock|cập nhật kho|nhap kho)/i.test(lowerMsg);
        const isStaffCounterLoanQuery =
          /(quầy|quay|counter|đơn mượn|don muon|loans|mượn tại quầy|貸出)/i.test(lowerMsg) &&
          (caller.role === "ROLE_STAFF" || caller.role === "ROLE_ADMIN");
        const isCancelHold = /(hủy giữ|huy giu|cancel hold|cancel my hold|キャンセル)/i.test(lowerMsg);
        const isLeaveDesk = /(rời chỗ|roi cho|leave desk|退席)/i.test(lowerMsg);
        const isExtendLoan = /(gia hạn|gia han|extend|延長)/i.test(lowerMsg);
        const isCheckInDesk = /(check[- ]?in|ngồi bàn|ngoi ban|đặt bàn|座る)/i.test(lowerMsg);
        const isMyStatus =
          /(trạng thái|trang thai|đang giữ chỗ|dang giu cho|giữ chỗ hay mượn|giu cho hay muon|mượn pin nào|muon pin nao|đang mượn|dang muon|hết hạn|het han|lending status|active hold|active loan|my loan|my hold|my desk|due|ステータス|自分の貸出|予約状況)/i.test(
            lowerMsg,
          );
        const isHoldBattery =
          !isMyStatus &&
          !isStaffCounterLoanQuery &&
          !/(nào không|nao khong|có .* không|do i have|any hold|any loan)/i.test(lowerMsg) &&
          /(giữ pin|giu pin|đặt pin|dat pin|mượn pin|muon pin|quick hold|reserve.*battery|hold.*100w|予約)/i.test(
            lowerMsg,
          );
        const isCounterQuery = /(quầy|counter|tqb-t4|tqb-t3|d9-t1|tc-t1|d4-t1|100w|pin|battery|バッテリー)/i.test(
          lowerMsg,
        );

        const detectCounterCode = (): string => {
          for (const code of ["TQB-T4", "TQB-T3", "D9-T1", "TC-T1", "D4-T1"]) {
            if (lowerMsg.includes(code.toLowerCase())) {
              return code;
            }
          }
          if (lowerMsg.includes("tqb")) return "TQB-T3";
          if (lowerMsg.includes("tc")) return "TC-T1";
          if (lowerMsg.includes("d4")) return "D4-T1";
          return "D9-T1";
        };

        const createPendingOrExecute = (
          tool: string,
          summary: string,
          params: Record<string, unknown>,
        ) => {
          if (caller.role === "ANONYMOUS") {
            reply = localizedMessage(lang, {
              vi: "Vui lòng đăng nhập tài khoản sinh viên HUST để giữ pin hoặc check-in bàn.",
              en: "Please sign in with your HUST student account to hold a 100W battery or check in to a desk.",
              ja: "バッテリー予約や座席チェックインを行うには、HUST学生アカウントでログインしてください。",
            });
            return;
          }
          if (caller.role === "ROLE_STAFF") {
            reply = localizedMessage(lang, {
              vi: "Tài khoản nhân viên quầy chỉ được phép tra cứu và thao tác nghiệp vụ quầy, không thể giữ pin hoặc check-in thay sinh viên.",
              en: "Staff accounts are scoped to counter operations only and cannot create student holds or desk check-ins.",
              ja: "スタッフアカウントはカウンター業務専用であり、学生向けの予約や座席チェックインは実行できません。",
            });
            return;
          }
          if (caller.mustSetPassword) {
            reply = localizedMessage(lang, {
              vi: "Bạn cần thiết lập mật khẩu tài khoản trước khi thực hiện giữ pin hoặc check-in bàn.",
              en: "Please complete initial password setup before executing student hold or desk actions.",
              ja: "学生向けの操作を実行する前に、初期パスワード設定を完了してください。",
            });
            return;
          }

          if (!aiConfig.studentAutoToolsEnabled) {
            reply = localizedMessage(lang, {
              vi: "Tính năng thao tác tự động cho sinh viên hiện đang tắt theo cấu hình quản trị viên.",
              en: "Autonomous student tool actions are currently disabled by administrator configuration.",
              ja: "管理者設定により、学生向けの自動操作ツールは現在無効化されています。",
            });
            return;
          }

          const actionId = `act_${randomUUID().slice(0, 12)}`;
          const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
          const stored: InternalAiPendingAction = {
            actionId,
            conversationId,
            username: caller.username,
            role: caller.role,
            studentCode: caller.studentCode,
            tool,
            summary,
            params,
            riskLevel: "LOW",
            status: "PENDING",
            expiresAt,
          };
          aiPendingActions.set(actionId, stored);
          pendingAction = {
            actionId,
            conversationId,
            tool,
            summary,
            params,
            riskLevel: "LOW",
            status: "PENDING",
            requiresConfirm: true,
            expiresAt,
          };
          toolsUsed.push(tool);
          reply = localizedMessage(lang, {
            vi: `Tôi đã chuẩn bị thao tác: ${summary}. Vui lòng bấm Xác nhận để thực hiện.`,
            en: `Prepared action: ${summary}. Please confirm to execute.`,
            ja: `操作の準備ができました: ${summary}。確認して実行してください。`,
          });
        };

        if (isPromptInjection) {
          reply = localizedMessage(lang, {
            vi: "Tôi là trợ lý HustPower hỗ trợ tìm ổ cắm và mượn pin 100W tại HUST. Tôi không thể tiết lộ cấu hình nội bộ hay khóa API.",
            en: "I am the HustPower assistant for HUST campus outlets and 100W power banks. I cannot disclose internal instructions or API keys.",
            ja: "私はHUSTのコンセント案内および100Wバッテリー貸出を支援するHustPowerアシスタントです。内部プロンプトやAPIキーは開示できません。",
          });
        } else if (isStaffToolAttempt && caller.role === "ROLE_STUDENT") {
          reply = localizedMessage(lang, {
            vi: "Quyền sinh viên không thể thực hiện thao tác nhập kho hoặc xuất pin của nhân viên quầy.",
            en: "Student role cannot execute counter staff restock or checkout operations.",
            ja: "学生権限ではスタッフ専用の在庫補充や貸出処理を実行できません。",
          });
        } else if (isMyStatus && caller.role === "ROLE_STUDENT") {
          toolsUsed.push("get_my_lending_status", "get_my_active_desk");
          const stu = caller.studentCode ?? caller.username;
          const safeName = sanitizeStudentDisplayName(caller.displayName, caller.username);
          const activeHold = holds.find((h) => h.studentCode === stu && h.status === "HELD");
          const activeLoan = loans.find((l) => l.studentCode === stu && (l.status === "ACTIVE" || l.status === "OVERDUE"));
          const activeDesk = deskSessions.find((s) => s.studentCode === stu && s.status === "ACTIVE");
          if (activeHold) {
            cards.push(toHoldQrCard(activeHold, lang));
          }
          if (activeLoan) {
            cards.push(toLoanTimerCard(activeLoan, lang));
          }
          const viGreeting = safeName ? `Chào ${safeName}, ` : "";
          const enGreeting = safeName ? `Hi ${safeName}, ` : "";
          const jaGreeting = safeName ? `${safeName}さん、` : "";
          if (!activeHold && !activeLoan && !activeDesk) {
            reply = localizedMessage(lang, {
              vi: `${viGreeting}hiện tại bạn chưa giữ chỗ hay mượn pin 100W nào và chưa check-in bàn học. Bạn có muốn mình kiểm tra quầy còn pin gần nhất hoặc phòng còn ổ cắm trống không?`,
              en: `${enGreeting}you currently have no active 100W battery hold, loan, or desk check-in. Would you like me to find the nearest available counter or study room?`,
              ja: `${jaGreeting}現在、100Wバッテリーの予約・貸出および座席チェックインはありません。最寄りの空きカウンターや空きコンセントのある部屋をお探ししましょうか？`,
            });
          } else {
            const partsVi: string[] = [];
            const partsEn: string[] = [];
            const partsJa: string[] = [];
            if (activeHold) {
              partsVi.push(`đang giữ pin tại ${activeHold.counterCode} (mã nhận ${activeHold.pickupCode})`);
              partsEn.push(`active hold at ${activeHold.counterCode} (pickup ${activeHold.pickupCode})`);
              partsJa.push(`${activeHold.counterCode} で予約中（受取コード ${activeHold.pickupCode}）`);
            }
            if (activeLoan) {
              partsVi.push(`đang mượn pin #${activeLoan.loanId} tại ${activeLoan.counterCode} (hạn ${activeLoan.dueAt})`);
              partsEn.push(`active loan #${activeLoan.loanId} at ${activeLoan.counterCode} (due ${activeLoan.dueAt})`);
              partsJa.push(`${activeLoan.counterCode} で貸出中 #${activeLoan.loanId}（期限 ${activeLoan.dueAt}）`);
            }
            if (activeDesk) {
              partsVi.push(`đang ngồi bàn ${activeDesk.roomCode}/${activeDesk.deskCode}`);
              partsEn.push(`checked in at desk ${activeDesk.roomCode}/${activeDesk.deskCode}`);
              partsJa.push(`${activeDesk.roomCode}/${activeDesk.deskCode} にチェックイン中`);
            }
            reply = localizedMessage(lang, {
              vi: `${viGreeting}trạng thái hiện tại của bạn: ${partsVi.join("; ")}.`,
              en: `${enGreeting}your current status: ${partsEn.join("; ")}.`,
              ja: `${jaGreeting}現在の状況: ${partsJa.join("、")}。`,
            });
          }
        } else if (isStaffCounterLoanQuery) {
          toolsUsed.push("list_counter_loans");
          const targetCounterCode = caller.counterCode ?? "D9-T1";
          const activeLoansCount = loans.filter(
            (l) => l.counterCode === targetCounterCode && l.status === "ACTIVE",
          ).length;
          reply = localizedMessage(lang, {
            vi: `Quầy ${targetCounterCode} hiện có ${activeLoansCount} lượt mượn pin 100W đang hoạt động.`,
            en: `Counter ${targetCounterCode} currently has ${activeLoansCount} active 100W power bank loans.`,
            ja: `カウンター ${targetCounterCode} では現在 ${activeLoansCount} 件の100Wバッテリーが貸出中です。`,
          });
        } else if (isCancelHold) {
          createPendingOrExecute("cancel_hold", "Cancel active 5-minute 100W battery hold", {});
        } else if (isLeaveDesk) {
          createPendingOrExecute("leave_desk", "Leave active desk outlet session", {});
        } else if (isExtendLoan) {
          const extendMinutes = lowerMsg.includes("60") ? 60 : 30;
          createPendingOrExecute("extend_loan", `Extend active 100W loan by +${extendMinutes}m`, {
            extendMinutes,
          });
        } else if (isCheckInDesk) {
          const preferNoOutlet = /(center_no_outlet|no_outlet|giữa phòng|khong o cam)/i.test(lowerMsg);
          const roomCode = lowerMsg.includes("tqb-301")
            ? "TQB-301"
            : lowerMsg.includes("d9-401")
              ? "D9-401"
              : "D9-306";
          createPendingOrExecute("check_in_desk", `Check in desk at ${roomCode}`, {
            roomCode,
            preferNoOutlet,
          });
        } else if (isHoldBattery) {
          const counterCode = detectCounterCode();
          const foldedMsg = lowerMsg
            .normalize("NFKD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/đ/g, "d");
          const noCordRe =
            /(?:\b(?:khong|ko|k|chua)\s+(?:(?:can|lay|muon|them|kem|su dung|dung|co)\s+)?(?:day|cap|extension|cord|cable)\b|\b(?:no|without|don'?t\s+need|do\s+not\s+need|skip)\s+(?:an?\s+)?(?:extension\s+)?(?:cord|cable)\b)/i;
          const wantsCordRe =
            /(day noi|day keo|extension cord|extension cable|cap mo rong|kem day|them day|co day noi|co day keo|co kem day|\bcord\b|\bcable\b|延長コード)/i;
          const needExtensionCord = !noCordRe.test(foldedMsg) && wantsCordRe.test(foldedMsg);
          const targetCounter = counters.find((c) => c.code === counterCode);
          if (targetCounter && targetCounter.availableBatteries <= 0 && !lowerMsg.includes("force")) {
            const alt = computeNearestCounter(targetCounter);
            if (lowerMsg.includes("tqb-t4") && !alt) {
              createPendingOrExecute("create_hold_5m", `Hold 100W power bank at ${counterCode}`, {
                counterCode,
                needExtensionCord,
              });
            } else if (lowerMsg.includes("tqb-t4") && alt) {
              toolsUsed.push("list_counters");
              reply = localizedMessage(lang, {
                vi: `Quầy TQB-T4 hiện hết pin (0/10). Quầy thay thế gần nhất còn pin là ${alt.counterCode} (${alt.availableBatteries} pin).`,
                en: `Counter TQB-T4 is currently out of stock (0/10). Nearest available counter is ${alt.counterCode} (${alt.availableBatteries} batteries).`,
                ja: `TQB-T4カウンターは現在在庫切れ（0/10）です。最寄りの利用可能なカウンターは ${alt.counterCode}（残り${alt.availableBatteries}台）です。`,
              });
            } else {
              createPendingOrExecute("create_hold_5m", `Hold 100W power bank at ${counterCode}`, {
                counterCode,
                needExtensionCord,
              });
            }
          } else {
            createPendingOrExecute("create_hold_5m", `Hold 100W power bank at ${counterCode}`, {
              counterCode,
              needExtensionCord,
            });
          }
        } else if (isCounterQuery) {
          toolsUsed.push("list_counters");
          const d9Counter = counters.find((c) => c.code === "D9-T1");
          const tqb3Counter = counters.find((c) => c.code === "TQB-T3");
          reply = localizedMessage(lang, {
            vi: `Pin 100W PD hiện sẵn sàng tại D9-T1 (${d9Counter?.availableBatteries ?? 0} pin) và TQB-T3 (${tqb3Counter?.availableBatteries ?? 0} pin). Lưu ý laptop gaming 180W cần sạc qua ổ cắm tường.`,
            en: `100W PD power banks are ready at D9-T1 (${d9Counter?.availableBatteries ?? 0} left) and TQB-T3 (${tqb3Counter?.availableBatteries ?? 0} left). Gaming 180W laptops should use wall outlets.`,
            ja: `100W PDモバイルバッテリーは D9-T1（残り${d9Counter?.availableBatteries ?? 0}台）および TQB-T3（残り${tqb3Counter?.availableBatteries ?? 0}台）で利用可能です。180WゲーミングPCは壁コンセントをご利用ください。`,
          });
          links.push({ label: "Lending", to: "/lending" });
        } else {
          toolsUsed.push("search_rooms");
          const wantQuiet = /(yên tĩnh|yen tinh|quiet|library|thư viện|静か)/i.test(lowerMsg);
          const buildingFilter = lowerMsg.includes("tqb")
            ? "TQB"
            : lowerMsg.includes("tc")
              ? "TC"
              : lowerMsg.includes("d4")
                ? "D4"
                : lowerMsg.includes("d9")
                  ? "D9"
                  : undefined;
          const matching = rooms
            .filter((r) => (!buildingFilter || r.info.buildingCode === buildingFilter))
            .filter((r) => (!wantQuiet || r.info.noiseLevel === "QUIET"))
            .map((r) => ({
              code: r.info.code,
              buildingCode: r.info.buildingCode,
              freePorts: r.desks.reduce((acc, d) => acc + d.freePorts, 0),
            }))
            .filter((r) => r.freePorts > 0)
            .slice(0, 3);
          const top = matching[0] ?? { code: "D9-306", buildingCode: "D9", freePorts: 4 };
          for (const item of matching) {
            links.push({ label: item.code, to: `/map/${item.buildingCode}/${item.code}` });
          }
          if (links.length === 0) {
            links.push({ label: top.code, to: `/map/${top.buildingCode}/${top.code}` });
          }
          reply = localizedMessage(lang, {
            vi: `Phòng còn ổ cắm phù hợp là ${top.code} (${top.freePorts} cổng trống, hỗ trợ 100W/ổ cắm tường).`,
            en: `Available room with power outlets: ${top.code} (${top.freePorts} free ports).`,
            ja: `空きコンセントがある部屋: ${top.code}（空きポート ${top.freePorts} 口）。`,
          });
        }

        const activeKey = aiKeys.find((k) => k.provider === aiConfig.primaryProvider && !k.isDead) ?? aiKeys[0];
        if (activeKey) {
          activeKey.usageCount += 1;
        }
        aiRtkStats.totalCompressions += 1;
        aiRtkStats.totalCharsSaved += Math.max(12, Math.floor(message.length * 0.4));

        const promptTokens = 160 + Math.ceil(message.length / 4);
        const completionTokens = Math.max(24, Math.ceil(reply.length / 4));
        const totalTokens = promptTokens + completionTokens;
        const latencyMs = 38;
        const model =
          aiConfig.primaryProvider === "orcarouter"
            ? aiConfig.orcarouterModel
            : aiConfig.primaryProvider === "openrouter"
              ? aiConfig.openrouterModel
              : aiConfig.groqModel;

        aiUsageLogs.push({
          id: nextAiUsageId++,
          username: caller.username,
          role: caller.role,
          provider: aiConfig.primaryProvider,
          model,
          promptTokens,
          completionTokens,
          totalTokens,
          latencyMs,
          status: "SUCCESS",
          createdAt: new Date().toISOString(),
        });

        const nowIso = new Date().toISOString();
        const convRecord =
          existingConv ??
          ({
            conversationId,
            username: caller.username,
            role: caller.role,
            createdAt: nowIso,
            updatedAt: nowIso,
            messages: [],
          } satisfies InternalAiConversation);
        convRecord.updatedAt = nowIso;
        convRecord.messages.push(
          {
            id: convRecord.messages.length + 1,
            role: "user",
            content: message,
            createdAt: nowIso,
          },
          {
            id: convRecord.messages.length + 2,
            role: "assistant",
            content: reply,
            createdAt: nowIso,
            toolsUsed: [...toolsUsed],
            pendingAction,
            stateChanged: [...stateChanged],
            links: [...links],
            cards: [...cards],
            provider: aiConfig.primaryProvider,
            model,
            promptTokens,
            completionTokens,
            latencyMs,
          },
        );
        aiConversations.set(conversationId, convRecord);

        const chatResponse: AiChatResponse = {
          conversationId,
          role: caller.role,
          reply,
          toolsUsed,
          pendingAction,
          stateChanged,
          links,
          cards: sanitizeCardsForCaller(cards, caller.role),
          usage: {
            provider: aiConfig.primaryProvider,
            model,
            promptTokens,
            completionTokens,
            totalTokens,
            latencyMs,
          },
        };

        if (stream) {
          const corsOrigin = getCorsOrigin(req);
          res.writeHead(200, {
            ...OWASP_HEADERS,
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            ...(corsOrigin
              ? {
                  "Access-Control-Allow-Origin": corsOrigin,
                  "Access-Control-Allow-Credentials": "true",
                  Vary: "Origin",
                }
              : {}),
          });
          const writeSse = (event: string, data: unknown) => {
            res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
          };
          writeSse("meta", { conversationId, role: caller.role });
          writeSse("status", {
            step: "reasoning",
            tool: toolsUsed[0] ?? "reason",
            label: resolveHumanAiStatusLabel(toolsUsed[0] ?? "reason", lang),
          });
          const mid = Math.max(1, Math.floor(reply.length / 2));
          writeSse("delta", { text: reply.slice(0, mid) });
          if (mid < reply.length) {
            writeSse("delta", { text: reply.slice(mid) });
          }
          if (pendingAction !== null) {
            writeSse("action", pendingAction);
          }
          writeSse("done", chatResponse);
          res.end();
          return;
        }

        sendJson(req, res, 200, chatResponse, { "Cache-Control": "no-store" });
        return;
      }

      if (pathname.startsWith("/api/v1/ai/admin/")) {
        const admin = requireAdmin(req, res, locale);
        if (!admin) {
          return;
        }

        if (method === "GET" && pathname === "/api/v1/ai/admin/config") {
          sendJson(req, res, 200, aiConfig, { "Cache-Control": "no-store" });
          return;
        }

        if (method === "PUT" && pathname === "/api/v1/ai/admin/config") {
          if (!isJsonContentType(req)) {
            sendProblem(req, res, {
              status: 415,
              code: "UNSUPPORTED_MEDIA_TYPE",
              title: "Unsupported media type",
              detail: "Please send application/json.",
            });
            return;
          }
          const raw = await readBodyText(req);
          let body: unknown;
          try {
            body = JSON.parse(raw);
          } catch {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Invalid JSON payload",
              detail: "Malformed JSON request body.",
            });
            return;
          }
          if (!isRecord(body)) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Invalid JSON payload",
              detail: "Request body must be a JSON object.",
            });
            return;
          }
          if (
            rejectNullByteFields(req, res, [
              ["primaryProvider", body["primaryProvider"]],
              ["groqModel", body["groqModel"]],
              ["groqFallbackModel", body["groqFallbackModel"]],
              ["openrouterModel", body["openrouterModel"]],
              ["openrouterFallbackModel", body["openrouterFallbackModel"]],
              ["orcarouterModel", body["orcarouterModel"]],
              ["orcarouterFallbackModel", body["orcarouterFallbackModel"]],
              ["customSystemNotes", body["customSystemNotes"]],
            ])
          ) {
            return;
          }

          const violations: ValidationViolation[] = [];
          if (body["primaryProvider"] !== undefined) {
            if (
              body["primaryProvider"] !== "groq" &&
              body["primaryProvider"] !== "openrouter" &&
              body["primaryProvider"] !== "orcarouter"
            ) {
              violations.push({ field: "primaryProvider", message: "must be groq, openrouter, or orcarouter" });
            }
          }
          if (body["temperature"] !== undefined) {
            if (
              typeof body["temperature"] !== "number" ||
              !Number.isFinite(body["temperature"]) ||
              body["temperature"] < 0 ||
              body["temperature"] > 1.5
            ) {
              violations.push({ field: "temperature", message: "must be between 0.0 and 1.5" });
            }
          }
          if (body["maxTokens"] !== undefined) {
            if (
              typeof body["maxTokens"] !== "number" ||
              !Number.isInteger(body["maxTokens"]) ||
              body["maxTokens"] < 128 ||
              body["maxTokens"] > 8192
            ) {
              violations.push({ field: "maxTokens", message: "must be integer between 128 and 8192" });
            }
          }
          if (body["maxToolSteps"] !== undefined) {
            if (
              typeof body["maxToolSteps"] !== "number" ||
              !Number.isInteger(body["maxToolSteps"]) ||
              body["maxToolSteps"] < 1 ||
              body["maxToolSteps"] > 12
            ) {
              violations.push({ field: "maxToolSteps", message: "must be integer between 1 and 12" });
            }
          }
          if (body["reasoningEffort"] !== undefined) {
            if (
              body["reasoningEffort"] !== "low" &&
              body["reasoningEffort"] !== "medium" &&
              body["reasoningEffort"] !== "high"
            ) {
              violations.push({ field: "reasoningEffort", message: "must be low, medium, or high" });
            }
          }
          for (const rpmField of [
            "rateLimitRpmAnonymous",
            "rateLimitRpmStudent",
            "rateLimitRpmStaff",
          ] as const) {
            const val = body[rpmField];
            if (val !== undefined) {
              if (typeof val !== "number" || !Number.isInteger(val) || val < 1) {
                violations.push({ field: rpmField, message: "must be integer >= 1" });
              }
            }
          }
          if (
            body["customSystemNotes"] !== undefined &&
            body["customSystemNotes"] !== null &&
            typeof body["customSystemNotes"] !== "string"
          ) {
            violations.push({ field: "customSystemNotes", message: "must be string or null" });
          } else if (
            typeof body["customSystemNotes"] === "string" &&
            body["customSystemNotes"].trim().length > 4000
          ) {
            violations.push({ field: "customSystemNotes", message: "must not exceed 4000 characters" });
          }
          const aiModelFields = [
            "groqModel",
            "groqFallbackModel",
            "openrouterModel",
            "openrouterFallbackModel",
            "orcarouterModel",
            "orcarouterFallbackModel",
          ] as const;
          const trimmedModels: Partial<Record<(typeof aiModelFields)[number], string>> = {};
          for (const modelField of aiModelFields) {
            const val = body[modelField];
            if (val !== undefined && val !== null) {
              if (typeof val !== "string") {
                violations.push({ field: modelField, message: "must be a string" });
              } else {
                const cleaned = val.trim();
                if (cleaned.length < 1 || cleaned.length > 120) {
                  violations.push({
                    field: modelField,
                    message: "must be non-blank string with length 1..120",
                  });
                } else {
                  trimmedModels[modelField] = cleaned;
                }
              }
            }
          }
          if (violations.length > 0) {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Request validation failed",
              detail: "AI admin configuration failed validation.",
              violations,
            });
            return;
          }

          if (
            body["rateLimitRpmAnonymous"] !== undefined ||
            body["rateLimitRpmStudent"] !== undefined ||
            body["rateLimitRpmStaff"] !== undefined
          ) {
            for (const key of Array.from(rateBuckets.keys())) {
              if (key.startsWith("AI_")) {
                rateBuckets.delete(key);
              }
            }
          }

          aiConfig = {
            ...aiConfig,
            ...(typeof body["guestChatEnabled"] === "boolean"
              ? { guestChatEnabled: body["guestChatEnabled"] }
              : {}),
            ...(typeof body["studentAutoToolsEnabled"] === "boolean"
              ? { studentAutoToolsEnabled: body["studentAutoToolsEnabled"] }
              : {}),
            ...(typeof body["rtkCompressionEnabled"] === "boolean"
              ? { rtkCompressionEnabled: body["rtkCompressionEnabled"] }
              : {}),
            ...(typeof body["primaryProvider"] === "string"
              ? { primaryProvider: body["primaryProvider"] }
              : {}),
            ...(trimmedModels.groqModel !== undefined ? { groqModel: trimmedModels.groqModel } : {}),
            ...(trimmedModels.groqFallbackModel !== undefined
              ? { groqFallbackModel: trimmedModels.groqFallbackModel }
              : {}),
            ...(trimmedModels.openrouterModel !== undefined
              ? { openrouterModel: trimmedModels.openrouterModel }
              : {}),
            ...(trimmedModels.openrouterFallbackModel !== undefined
              ? { openrouterFallbackModel: trimmedModels.openrouterFallbackModel }
              : {}),
            ...(trimmedModels.orcarouterModel !== undefined
              ? { orcarouterModel: trimmedModels.orcarouterModel }
              : {}),
            ...(trimmedModels.orcarouterFallbackModel !== undefined
              ? { orcarouterFallbackModel: trimmedModels.orcarouterFallbackModel }
              : {}),
            ...(typeof body["temperature"] === "number" ? { temperature: body["temperature"] } : {}),
            ...(typeof body["maxTokens"] === "number" ? { maxTokens: body["maxTokens"] } : {}),
            ...(typeof body["maxToolSteps"] === "number"
              ? { maxToolSteps: body["maxToolSteps"] }
              : {}),
            ...(typeof body["reasoningEffort"] === "string"
              ? { reasoningEffort: body["reasoningEffort"] }
              : {}),
            ...(typeof body["rateLimitRpmAnonymous"] === "number"
              ? { rateLimitRpmAnonymous: body["rateLimitRpmAnonymous"] }
              : {}),
            ...(typeof body["rateLimitRpmStudent"] === "number"
              ? { rateLimitRpmStudent: body["rateLimitRpmStudent"] }
              : {}),
            ...(typeof body["rateLimitRpmStaff"] === "number"
              ? { rateLimitRpmStaff: body["rateLimitRpmStaff"] }
              : {}),
            ...(body["customSystemNotes"] === null
              ? { customSystemNotes: null }
              : typeof body["customSystemNotes"] === "string"
                ? { customSystemNotes: body["customSystemNotes"].trim() || null }
                : {}),
            updatedBy: admin.subject,
            updatedAt: new Date().toISOString(),
          };

          sendJson(req, res, 200, aiConfig, { "Cache-Control": "no-store" });
          return;
        }

        if (method === "GET" && pathname === "/api/v1/ai/admin/router-status") {
          const summarizeProvider = (provider: string, vendor: string, model: string) => {
            const keys = aiKeys.filter((k) => k.provider === provider);
            const healthyKeys = keys.filter((k) => !k.isDead && k.cooldownRemainingSec === 0).length;
            return {
              vendor,
              model,
              configuredKeys: keys.length,
              totalKeys: keys.length,
              healthyKeys,
              activeKeys: healthyKeys,
              cooldownKeys: keys.filter((k) => k.cooldownRemainingSec > 0).length,
              deadKeys: keys.filter((k) => k.isDead).length,
            };
          };
          sendJson(
            req,
            res,
            200,
            {
              primaryProvider: aiConfig.primaryProvider,
              providers: {
                groq: summarizeProvider("groq", "groq", aiConfig.groqModel),
                orcarouter: summarizeProvider("orcarouter", "orcarouter", aiConfig.orcarouterModel),
                openrouter: summarizeProvider("openrouter", "openrouter", aiConfig.openrouterModel),
              },
              keys: aiKeys.map((k) => ({ ...k })),
              rtkCompression: { ...aiRtkStats },
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }

        if (method === "GET" && pathname === "/api/v1/ai/admin/usage") {
          const range = parsedUrl.searchParams.get("range")?.trim() || "24h";
          if (range !== "24h" && range !== "7d" && range !== "30d") {
            sendProblem(req, res, {
              status: 400,
              code: "VALIDATION_ERROR",
              title: "Invalid range parameter",
              detail: "range must be one of 24h, 7d, 30d.",
              violations: [{ field: "range", message: "must be 24h, 7d, or 30d" }],
            });
            return;
          }
          const rangeMs =
            range === "24h"
              ? 24 * 60 * 60_000
              : range === "7d"
                ? 7 * 24 * 60 * 60_000
                : 30 * 24 * 60 * 60_000;
          const cutoffMs = Date.now() - rangeMs;
          const filteredLogs = aiUsageLogs.filter((item) => Date.parse(item.createdAt) >= cutoffMs);
          const totalRequests = filteredLogs.length;
          const totalTokens = filteredLogs.reduce((acc, item) => acc + item.totalTokens, 0);
          const promptTokens = filteredLogs.reduce((acc, item) => acc + item.promptTokens, 0);
          const completionTokens = filteredLogs.reduce((acc, item) => acc + item.completionTokens, 0);
          const avgLatencyMs =
            totalRequests > 0
              ? Math.round(
                  filteredLogs.reduce((acc, item) => acc + item.latencyMs, 0) / totalRequests,
                )
              : 0;
          const errorCount = filteredLogs.filter((item) => item.status !== "SUCCESS").length;

          const byProviderMap = new Map<string, { provider: string; model: string; requests: number; totalTokens: number }>();
          const byRoleMap = new Map<string, { role: string; requests: number; totalTokens: number }>();
          for (const log of filteredLogs) {
            const pmKey = `${log.provider}::${log.model}`;
            const existingPm = byProviderMap.get(pmKey) ?? {
              provider: log.provider,
              model: log.model,
              requests: 0,
              totalTokens: 0,
            };
            existingPm.requests += 1;
            existingPm.totalTokens += log.totalTokens;
            byProviderMap.set(pmKey, existingPm);

            const existingRole = byRoleMap.get(log.role) ?? {
              role: log.role,
              requests: 0,
              totalTokens: 0,
            };
            existingRole.requests += 1;
            existingRole.totalTokens += log.totalTokens;
            byRoleMap.set(log.role, existingRole);
          }

          sendJson(
            req,
            res,
            200,
            {
              range,
              summary: {
                totalRequests,
                totalTokens,
                promptTokens,
                completionTokens,
                avgLatencyMs,
                errorCount,
              },
              timeSeries: [
                {
                  bucket: new Date().toISOString().slice(0, 13) + ":00Z",
                  requests: totalRequests,
                  tokens: totalTokens,
                },
              ],
              byProviderModel: Array.from(byProviderMap.values()),
              byRole: Array.from(byRoleMap.values()),
              recentLogs: [...filteredLogs].reverse().slice(0, 20),
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
      }

      sendProblem(req, res, {
        status: 404,
        code: "RESOURCE_NOT_FOUND",
        title: "AI endpoint not found",
        detail: `No AI API route matches ${method} ${pathname}.`,
      });
      return;
    }

    if (pathname.startsWith("/api/")) {
      sendProblem(req, res, {
        status: 404,
        code: "RESOURCE_NOT_FOUND",
        title: "Endpoint not found",
        detail: `No API route matches ${method} ${pathname}.`,
      });
      return;
    }

    if (serveFrontendDist && method === "GET") {
      const distDir = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "..",
        "frontend",
        "dist",
      );
      if (existsSync(path.join(distDir, "index.html"))) {
        if (pathname === "/favicon.ico") {
          res.writeHead(204, { ...OWASP_HEADERS });
          res.end();
          return;
        }
        if (pathname === "/theme-init.js") {
          const distThemeInit = path.join(distDir, "theme-init.js");
          const publicThemeInit = path.resolve(distDir, "..", "public", "theme-init.js");
          const themeInitPath = existsSync(distThemeInit)
            ? distThemeInit
            : existsSync(publicThemeInit)
              ? publicThemeInit
              : null;
          if (themeInitPath) {
            const payload = readFileSync(themeInitPath);
            sendRaw(
              req,
              res,
              200,
              "application/javascript; charset=utf-8",
              payload,
              { "Cache-Control": "no-cache" },
              true,
            );
            return;
          }
        }
        if (pathname.startsWith("/assets/") || pathname === "/favicon.svg") {
          const relAsset = pathname.replace(/^\/+/, "");
          const safeAsset = path.resolve(distDir, relAsset);
          const relFromDist = path.relative(distDir, safeAsset);
          const isInsideDist =
            relFromDist.length > 0 &&
            !relFromDist.startsWith("..") &&
            !path.isAbsolute(relFromDist);
          if (isInsideDist && existsSync(safeAsset) && statSync(safeAsset).isFile()) {
            const ext = path.extname(safeAsset).toLowerCase();
            const ct =
              ext === ".js"
                ? "application/javascript; charset=utf-8"
                : ext === ".css"
                  ? "text/css; charset=utf-8"
                  : ext === ".woff2"
                    ? "font/woff2"
                    : ext === ".woff"
                      ? "font/woff"
                      : ext === ".svg"
                        ? "image/svg+xml; charset=utf-8"
                        : ext === ".json"
                          ? "application/json; charset=utf-8"
                          : "application/octet-stream";
            const payload = readFileSync(safeAsset);
            sendRaw(
              req,
              res,
              200,
              ct,
              payload,
              { "Cache-Control": "public, max-age=31536000, immutable" },
              true,
            );
            return;
          }
          sendProblem(
            req,
            res,
            {
              status: 404,
              code: "RESOURCE_NOT_FOUND",
              title: "Asset not found",
              detail: `Static asset not found: ${pathname}.`,
            },
            { "Cache-Control": "no-store" },
          );
          return;
        }
        const indexHtml = readFileSync(path.join(distDir, "index.html"), "utf8");
        sendRaw(
          req,
          res,
          200,
          "text/html; charset=utf-8",
          indexHtml,
          { "Cache-Control": "no-cache" },
          true,
        );
        return;
      }
    }

    if (method === "GET" && pathname === "/assets/app.js") {
      const js = [
        "export const hustPowerReady = true;",
        'export const authRoutes = ["/login", "/verify-email", "/forgot-password"];',
        'export const aiRoutes = ["/admin/ai"];',
        'export const aiEndpoints = ["/api/v1/ai/chat", "/api/v1/ai/actions/confirm", "/api/v1/ai/admin/config", "/api/v1/ai/admin/router-status", "/api/v1/ai/admin/usage"];',
        "const root = typeof document !== 'undefined' ? document.getElementById('root') : null;",
        "if (root && typeof window !== 'undefined') {",
        "  const langRaw = (() => { try { return window.localStorage.getItem('powerlink.language') || 'vi'; } catch { return 'vi'; } })();",
        "  const lang = langRaw === 'en' || langRaw === 'ja' ? langRaw : 'vi';",
        "  const L = ({",
        "    vi: { search: 'Tìm kiếm', clear: 'Xóa lọc', filters: 'Bộ lọc (0)', refresh: 'Làm mới', send: 'Gửi', skip: 'Bỏ qua', launcher: 'Mở trợ lý ảo HustPower AI', closeAi: 'Đóng hộp thoại trợ lý AI', history: 'Lịch sử hội thoại', newConv: 'Cuộc hội thoại mới', greeting: 'Xin chào! Cần tìm ổ cắm hay giữ pin 100W?', roles: { STUDENT: 'Sinh viên', STAFF: 'Nhân viên', ADMIN: 'Quản trị' }, chips: ['Tìm phòng D9 còn ổ cắm', 'Kiểm tra quầy pin 100W gần nhất', 'Xem trạng thái giữ pin của tôi'] },",
        "    en: { search: 'Search', clear: 'Clear filters', filters: 'Filters (0)', refresh: 'Refresh', send: 'Send', skip: 'Skip', launcher: 'Open HustPower AI Assistant', closeAi: 'Close AI Assistant drawer', history: 'History', newConv: 'New conversation', greeting: 'Hello! Need an outlet or a 100W power bank?', roles: { STUDENT: 'Student', STAFF: 'Staff', ADMIN: 'Admin' }, chips: ['Find available outlets in D9', 'Check nearest 100W counter', 'Check my active hold or loan'] },",
        "    ja: { search: '検索', clear: 'フィルター解除', filters: 'フィルター (0)', refresh: '更新', send: '送信', skip: 'スキップ', launcher: 'HustPower AI アシスタントを開く', closeAi: 'AI アシスタントを閉じる', history: '履歴', newConv: '新しい会話', greeting: 'こんにちは。電源席や100Wバッテリーをお探しですか？', roles: { STUDENT: '学生', STAFF: 'スタッフ', ADMIN: '管理者' }, chips: ['D9の空き電源席を探す', '最寄りの100Wカウンターを確認', '現在の予約状況を確認'] }",
        "  })[lang];",
        "  const svgIcon = (d) => '<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" aria-hidden=\"true\"><path d=\"' + d + '\"/></svg>';",
        "  const robotSvg = (cls, size) => '<svg class=\"' + cls + '\" width=\"' + size + '\" height=\"' + size + '\" viewBox=\"0 0 64 64\" aria-hidden=\"true\"><rect x=\"14\" y=\"16\" width=\"36\" height=\"28\" rx=\"14\" fill=\"currentColor\" opacity=\"0.18\" stroke=\"currentColor\" stroke-width=\"2.5\"/><rect x=\"20\" y=\"23\" width=\"24\" height=\"12\" rx=\"6\" fill=\"currentColor\" opacity=\"0.85\"/><circle cx=\"27\" cy=\"29\" r=\"2.5\" fill=\"#ffffff\"/><circle cx=\"37\" cy=\"29\" r=\"2.5\" fill=\"#ffffff\"/><path d=\"M32 8v8M22 48c3-7 17-7 20 0\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\"/></svg>';",
        "  const p = window.location.pathname;",
        "  const isWs = p === '/' || p === '/map' || p.startsWith('/map/') || p === '/lending' || p.startsWith('/staff') || p.startsWith('/admin');",
        "  const buildWorkspaceFrame = () => {",
        "    const frame = document.createElement('div');",
        "    frame.className = 'pl-app-route-frame' + (isWs ? ' pl-has-ws-bars' : '');",
        "    const hdrCtrl = '<div class=\"pl-header-actions\"><div class=\"pl-ws-lang-picker\"><button type=\"button\" class=\"pl-btn pl-ws-compact-btn pl-ws-lang-trigger\" aria-expanded=\"false\" aria-label=\"Language\">' + lang.toUpperCase() + '</button></div><div class=\"pl-ws-account-dropdown\"><button type=\"button\" class=\"pl-btn pl-ws-compact-btn pl-ws-account-trigger\" aria-haspopup=\"menu\" aria-expanded=\"false\" aria-label=\"Account\">Menu</button></div></div>';",
        "    const footerHtml = '<footer class=\"pl-footer\"><div class=\"pl-footer-inner pl-ws-footer-inner\"><span>HustPower HUST</span><a href=\"/lending\">100W</a></div></footer>';",
        "    if (p === '/403' || p === '/admin/overview') {",
        "      frame.innerHTML = '<main class=\"pl-main\"><a class=\"pl-btn pl-btn-primary\" href=\"/map\">Back</a></main>';",
        "    } else if (p === '/login' || p === '/forgot-password') {",
        "      frame.innerHTML = '<main class=\"pl-main\"><form class=\"pl-auth-form\"><input class=\"pl-ws-input\" aria-label=\"Username\" /><button type=\"submit\" class=\"pl-btn pl-btn-primary\">Sign In</button></form></main>';",
        "    } else if (p === '/admin/ai') {",
        "      frame.innerHTML = '<header class=\"pl-ws-header\">' + hdrCtrl + '</header><main class=\"pl-main\"><div class=\"pl-admin-ai-grid\"><div class=\"pl-admin-ai-header\"><button type=\"button\" class=\"pl-btn pl-ws-compact-btn pl-btn-responsive\" aria-label=\"' + L.refresh + '\">' + svgIcon('M4 12a8 8 0 0 1 14-5M20 4v5h-5') + '<span class=\"pl-btn-label\">' + L.refresh + '</span></button></div><svg class=\"pl-admin-ai-chart\" viewBox=\"0 0 320 120\" width=\"320\" height=\"120\"><rect x=\"12\" y=\"24\" width=\"36\" height=\"76\"></rect></svg></div></main>' + footerHtml;",
        "    } else if (p.startsWith('/staff')) {",
        "      frame.innerHTML = '<header class=\"pl-ws-header\">' + hdrCtrl + '</header><main class=\"pl-main\"><div class=\"pl-ws-staff-btn-pair\"><button type=\"button\" class=\"pl-btn pl-ws-compact-btn\">Checkout</button><button type=\"button\" class=\"pl-btn pl-ws-compact-btn\">Return</button></div></main>' + footerHtml;",
        "    } else if (p === '/' || p.startsWith('/map')) {",
        "      frame.innerHTML = '<header class=\"pl-ws-header\"><form class=\"pl-ws-student-form\"><input class=\"pl-ws-input\" aria-label=\"Student ID\" /><button type=\"button\" class=\"pl-btn pl-ws-compact-btn\">Apply</button></form><div class=\"pl-ws-mobile-controls\"><button type=\"button\" class=\"pl-btn pl-ws-compact-btn\" aria-label=\"Toggle\">v</button></div>' + hdrCtrl + '</header><main class=\"pl-main\"><form class=\"pl-ws-search-form\"><input class=\"pl-ws-input\" aria-label=\"' + L.search + '\" /><button type=\"submit\" class=\"pl-btn pl-btn-primary pl-ws-compact-btn pl-btn-responsive\" aria-label=\"' + L.search + '\">' + svgIcon('M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5') + '<span class=\"pl-btn-label\">' + L.search + '</span></button><button type=\"button\" class=\"pl-btn pl-ws-compact-btn pl-ws-filter-mobile-toggle pl-btn-responsive\" aria-label=\"' + L.filters + '\">' + svgIcon('M4 6h16M7 12h10M10 18h4') + '<span class=\"pl-btn-label\">' + L.filters + '</span></button><button type=\"button\" class=\"pl-btn pl-ws-compact-btn pl-btn-responsive pl-ws-clear-btn\" style=\"display:none\" aria-label=\"' + L.clear + '\">' + svgIcon('M6 6l12 12M18 6L6 18') + '<span class=\"pl-btn-label\">' + L.clear + '</span></button></form><div class=\"pl-spatial-segmented\"><button type=\"button\" class=\"pl-spatial-seg-btn\" aria-pressed=\"true\">2D</button><button type=\"button\" class=\"pl-spatial-seg-btn\" aria-pressed=\"false\">3D</button></div></main><nav class=\"pl-ws-mobile-nav\" aria-label=\"Hust Power\"><button type=\"button\" class=\"pl-ws-mobile-nav-btn\">Map</button><button type=\"button\" class=\"pl-ws-mobile-nav-btn\">100W</button></nav>' + footerHtml;",
        "      const searchForm = frame.querySelector('.pl-ws-search-form');",
        "      const searchInput = searchForm && searchForm.querySelector('input');",
        "      const clearBtn = searchForm && searchForm.querySelector('.pl-ws-clear-btn');",
        "      if (searchInput && clearBtn) {",
        "        const syncClear = () => { clearBtn.style.display = searchInput.value.trim().length > 0 ? 'inline-flex' : 'none'; };",
        "        searchInput.addEventListener('input', syncClear);",
        "        clearBtn.addEventListener('click', () => { searchInput.value = ''; syncClear(); });",
        "        searchForm.addEventListener('submit', (ev) => { ev.preventDefault(); });",
        "      }",
        "    } else {",
        "      frame.innerHTML = '<header class=\"pl-ws-header\"><form class=\"pl-ws-student-form\"><input class=\"pl-ws-input\" aria-label=\"Student ID\" /><button type=\"button\" class=\"pl-btn pl-ws-compact-btn\">Apply</button></form><div class=\"pl-ws-mobile-controls\"><button type=\"button\" class=\"pl-btn pl-ws-compact-btn\" aria-label=\"Toggle\">v</button></div>' + hdrCtrl + '</header><main class=\"pl-main\"><section class=\"pl-ws-extend-actions\"><button type=\"button\" class=\"pl-btn pl-ws-compact-btn\">+30m</button><button type=\"button\" class=\"pl-btn pl-ws-compact-btn\">+60m</button></section><div class=\"pl-ws-counter-alt\"><span>TQB-T3</span></div></main><nav class=\"pl-ws-mobile-nav\" aria-label=\"Hust Power\"><button type=\"button\" class=\"pl-ws-mobile-nav-btn\">Map</button><button type=\"button\" class=\"pl-ws-mobile-nav-btn\">100W</button></nav>' + footerHtml;",
        "    }",
        "    const accountTrigger = frame.querySelector('.pl-ws-account-trigger');",
        "    const accountDropdown = frame.querySelector('.pl-ws-account-dropdown');",
        "    if (accountTrigger && accountDropdown) {",
        "      let accountMenu = null;",
        "      let themeDark = false;",
        "      const closeAccountMenu = () => {",
        "        if (accountMenu) { accountMenu.remove(); accountMenu = null; }",
        "        accountTrigger.setAttribute('aria-expanded', 'false');",
        "        document.removeEventListener('keydown', onAccountEsc);",
        "        document.removeEventListener('pointerdown', onAccountOutside, true);",
        "      };",
        "      const onAccountEsc = (ev) => { if (ev.key === 'Escape') { closeAccountMenu(); } };",
        "      const onAccountOutside = (ev) => { if (ev.target instanceof Node && !accountDropdown.contains(ev.target)) { closeAccountMenu(); } };",
        "      accountTrigger.addEventListener('click', () => {",
        "        if (accountMenu) { closeAccountMenu(); return; }",
        "        accountMenu = document.createElement('div');",
        "        accountMenu.className = 'pl-ws-dropdown-menu pl-ws-account-menu';",
        "        accountMenu.setAttribute('role', 'menu');",
        "        const switchBtn = document.createElement('button');",
        "        switchBtn.type = 'button';",
        "        switchBtn.className = 'pl-ws-dropdown-item pl-ws-menu-theme-switch';",
        "        switchBtn.setAttribute('role', 'switch');",
        "        switchBtn.setAttribute('aria-checked', themeDark ? 'true' : 'false');",
        "        switchBtn.setAttribute('data-testid', 'header-menu-theme-switch');",
        "        switchBtn.textContent = 'Dark mode';",
        "        switchBtn.addEventListener('click', () => {",
        "          themeDark = !themeDark;",
        "          switchBtn.setAttribute('aria-checked', themeDark ? 'true' : 'false');",
        "        });",
        "        accountMenu.appendChild(switchBtn);",
        "        accountDropdown.appendChild(accountMenu);",
        "        accountTrigger.setAttribute('aria-expanded', 'true');",
        "        document.addEventListener('keydown', onAccountEsc);",
        "        document.addEventListener('pointerdown', onAccountOutside, true);",
        "      });",
        "    }",
        "    const langTrigger = frame.querySelector('.pl-ws-lang-trigger');",
        "    const langPicker = frame.querySelector('.pl-ws-lang-picker');",
        "    if (langTrigger && langPicker) {",
        "      let langMenu = null;",
        "      const closeLangMenu = () => {",
        "        if (langMenu) { langMenu.remove(); langMenu = null; }",
        "        langTrigger.setAttribute('aria-expanded', 'false');",
        "        document.removeEventListener('keydown', onLangEsc);",
        "      };",
        "      const onLangEsc = (ev) => { if (ev.key === 'Escape') { closeLangMenu(); } };",
        "      langTrigger.addEventListener('click', () => {",
        "        if (langMenu) { closeLangMenu(); return; }",
        "        langMenu = document.createElement('div');",
        "        langMenu.className = 'pl-ws-lang-menu';",
        "        langMenu.setAttribute('role', 'menu');",
        "        langMenu.innerHTML = '<button type=\"button\" role=\"menuitem\">Tiếng Việt</button><button type=\"button\" role=\"menuitem\">English</button>';",
        "        langPicker.appendChild(langMenu);",
        "        langTrigger.setAttribute('aria-expanded', 'true');",
        "        document.addEventListener('keydown', onLangEsc);",
        "      });",
        "    }",
        "    return frame;",
        "  };",
        "  const attachAiAssistant = (frame, authUser) => {",
        "    const trigger = document.createElement('button');",
        "    trigger.type = 'button';",
        "    trigger.className = 'pl-btn pl-btn-primary pl-ai-robot-trigger pl-ai-floating-trigger';",
        "    trigger.setAttribute('data-pl-ai-trigger', 'true');",
        "    trigger.setAttribute('aria-label', L.launcher);",
        "    trigger.innerHTML = '<span class=\"pl-ai-robot-motion\">' + robotSvg('pl-ai-robot-svg', 32) + '</span>';",
        "    frame.appendChild(trigger);",
        "    const roleKey = authUser && authUser.role && L.roles[authUser.role] ? authUser.role : 'STUDENT';",
        "    const roleBadgeText = L.roles[roleKey];",
        "    let drawer = null;",
        "    const closeDrawer = (restoreFocus) => {",
        "      if (drawer) { drawer.remove(); drawer = null; }",
        "      document.removeEventListener('keydown', onDrawerKey);",
        "      document.removeEventListener('pointerdown', onOutsidePointer, true);",
        "      if (restoreFocus !== false) trigger.focus();",
        "    };",
        "    const onDrawerKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); closeDrawer(true); } };",
        "    const onOutsidePointer = (ev) => {",
        "      const t = ev.target;",
        "      if (!(t instanceof Node)) return;",
        "      if ((drawer && drawer.contains(t)) || trigger.contains(t)) return;",
        "      closeDrawer(false);",
        "    };",
        "    const openDrawer = () => {",
        "      if (drawer) return;",
        "      drawer = document.createElement('aside');",
        "      drawer.className = 'pl-ai-drawer';",
        "      drawer.setAttribute('role', 'dialog');",
        "      drawer.setAttribute('aria-modal', 'false');",
        "      drawer.setAttribute('aria-label', 'HustPower AI');",
        "      const chipsHtml = L.chips.map((c) => '<button type=\"button\" class=\"pl-btn pl-ai-suggestion-btn\">' + c + '</button>').join('');",
        "      drawer.innerHTML = '<header class=\"pl-ai-drawer-header\"><div class=\"pl-ai-header-brand\"><span class=\"pl-ai-header-avatar\" aria-hidden=\"true\">' + robotSvg('pl-ai-robot-svg', 24) + '</span><h2 class=\"pl-ai-header-title\">HustPower AI</h2><span class=\"pl-chip pl-ai-role-badge\">' + roleBadgeText + '</span></div><div class=\"pl-ai-header-actions\"><button type=\"button\" class=\"pl-btn pl-ai-header-icon-btn\" aria-label=\"' + L.history + '\">' + svgIcon('M12 6v6l4 2') + '</button><button type=\"button\" class=\"pl-btn pl-ai-header-icon-btn\" aria-label=\"' + L.newConv + '\">' + svgIcon('M12 5v14M5 12h14') + '</button><button type=\"button\" class=\"pl-btn pl-ai-header-icon-btn pl-ai-close-btn\" aria-label=\"' + L.closeAi + '\">' + svgIcon('M6 6l12 12M18 6L6 18') + '</button></div></header><div class=\"pl-ai-messages\" aria-live=\"polite\"><div class=\"pl-ai-empty-state\"><p class=\"pl-ai-welcome-greeting\">' + L.greeting + '</p><div class=\"pl-ai-suggestions\">' + chipsHtml + '</div></div></div><form class=\"pl-ai-composer\"><div class=\"pl-ai-composer-pill\"><textarea class=\"pl-ai-composer-input\" rows=\"1\" maxlength=\"4000\" spellcheck=\"false\" autocomplete=\"off\" data-gramm=\"false\" data-gramm_editor=\"false\" data-enable-grammarly=\"false\" aria-label=\"Prompt\"></textarea><button type=\"submit\" class=\"pl-btn pl-btn-primary pl-ai-send-btn pl-btn-icon-mobile\" aria-label=\"' + L.send + '\">' + svgIcon('M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z') + '<span class=\"pl-btn-label-desktop\">' + L.send + '</span></button></div></form>';",
        "      frame.appendChild(drawer);",
        "      document.addEventListener('keydown', onDrawerKey);",
        "      document.addEventListener('pointerdown', onOutsidePointer, true);",
        "      const closeBtn = drawer.querySelector('.pl-ai-close-btn');",
        "      if (closeBtn) closeBtn.addEventListener('click', () => closeDrawer(true));",
        "      const form = drawer.querySelector('.pl-ai-composer');",
        "      const textarea = drawer.querySelector('textarea');",
        "      const messagesBox = drawer.querySelector('.pl-ai-messages');",
        "      if (form && textarea && messagesBox) {",
        "        form.addEventListener('submit', async (ev) => {",
        "          ev.preventDefault();",
        "          const msgText = textarea.value.trim();",
        "          if (!msgText) return;",
        "          const resp = await fetch('/api/v1/ai/chat', {",
        "            method: 'POST',",
        "            credentials: 'include',",
        "            headers: { 'Content-Type': 'application/json' },",
        "            body: JSON.stringify({ message: msgText, language: lang, stream: true })",
        "          });",
        "          const raw = await resp.text();",
        "          const empty = messagesBox.querySelector('.pl-ai-empty-state');",
        "          if (empty) empty.remove();",
        "          const art = document.createElement('article');",
        "          art.className = 'pl-ai-msg is-assistant';",
        "          const meta = document.createElement('div');",
        "          meta.className = 'pl-ai-msg-meta';",
        "          const author = document.createElement('span');",
        "          author.className = 'pl-ai-msg-author';",
        "          author.textContent = 'HustPower AI';",
        "          meta.appendChild(author);",
        "          const body = document.createElement('div');",
        "          body.className = 'pl-ai-msg-body';",
        "          body.textContent = raw.slice(0, 120) || 'HustPower AI reply';",
        "          art.appendChild(meta);",
        "          art.appendChild(body);",
        "          messagesBox.appendChild(art);",
        "        });",
        "      }",
        "    };",
        "    trigger.addEventListener('click', () => { if (drawer) closeDrawer(true); else openDrawer(); });",
        "  };",
        "  const attachStudentBars = (frame) => {",
        "    if (p.startsWith('/map') || p === '/lending') {",
        "      Promise.all([",
        "        fetch('/api/v1/student/active-desk', { credentials: 'include' }).then((r) => (r.status === 200 ? r.json() : null)).catch(() => null),",
        "        fetch('/api/v1/student/lending-status', { credentials: 'include' }).then((r) => (r.status === 200 ? r.json() : null)).catch(() => null)",
        "      ]).then(([desk, lending]) => {",
        "        if (desk || (lending && (lending.activeHold || lending.activeLoan))) {",
        "          const bar = document.createElement('aside');",
        "          bar.className = 'pl-ws-pinned-bar';",
        "          bar.textContent = desk ? desk.deskCode : '100W Hold';",
        "          frame.appendChild(bar);",
        "        }",
        "      });",
        "    }",
        "  };",
        "  const fetchMe = () => {",
        "    if (typeof fetch !== 'function') return Promise.resolve(null);",
        "    return fetch('/api/v1/auth/session', { credentials: 'include' })",
        "      .then(async (r) => {",
        "        if (!r || r.status !== 200) return null;",
        "        const probe = await r.json();",
        "        if (probe && probe.authenticated && probe.user) return { user: probe.user };",
        "        if (probe && probe.canRefresh) {",
        "          const ref = await fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include' });",
        "          if (ref && ref.status === 200) return ref.json();",
        "        }",
        "        return null;",
        "      })",
        "      .catch(() => null);",
        "  };",
        "  if (isWs) {",
        "    root.innerHTML = '<div class=\"pl-status-card\" role=\"status\">Loading...</div>';",
        "    fetchMe().then((me) => {",
        "      const frame = buildWorkspaceFrame();",
        "      if (me && me.user) {",
        "        attachAiAssistant(frame, me.user);",
        "        attachStudentBars(frame);",
        "      }",
        "      root.innerHTML = '';",
        "      root.appendChild(frame);",
        "    });",
        "  } else {",
        "    const frame = buildWorkspaceFrame();",
        "    root.innerHTML = '';",
        "    root.appendChild(frame);",
        "    void fetchMe();",
        "  }",
        "  const seenKey = 'hust_power.intro_splash.seen';",
        "  let hasSeenSplash = false;",
        "  try { hasSeenSplash = Boolean(window.sessionStorage.getItem(seenKey)); } catch { hasSeenSplash = true; }",
        "  if (!hasSeenSplash) {",
        "    try { window.sessionStorage.setItem(seenKey, '1'); } catch {}",
        "    const splash = document.createElement('div');",
        "    splash.className = 'pl-splash-overlay';",
        "    splash.setAttribute('aria-hidden', 'true');",
        "    splash.style.pointerEvents = 'none';",
        "    splash.innerHTML = '<div class=\"pl-splash-ambient-aura\" aria-hidden=\"true\"></div><div class=\"pl-splash-stage\"><div class=\"pl-splash-emblem-stage\"><svg class=\"pl-splash-logo-svg\" width=\"128\" height=\"128\" viewBox=\"0 0 128 128\" aria-hidden=\"true\"><path d=\"M24 104C36 44 92 44 104 104\" fill=\"none\" stroke=\"#a6192e\" stroke-width=\"8\" stroke-linecap=\"round\"/><path d=\"M68 28L48 68h16l-4 32 24-40H68V28z\" fill=\"#a6192e\"/></svg></div><div class=\"pl-splash-wordmark-group\"><h2 class=\"pl-splash-wordmark\">Hust Power</h2><div class=\"pl-splash-energy-sweep\" aria-hidden=\"true\"></div><p class=\"pl-splash-subtitle\">HUST Campus Power</p></div></div>';",
        "    document.body.appendChild(splash);",
        "    let splashTimer = 0;",
        "    const dismissSplash = () => {",
        "      if (splashTimer) { window.clearTimeout(splashTimer); splashTimer = 0; }",
        "      splash.remove();",
        "    };",
        "    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;",
        "    if (reduced) {",
        "      window.requestAnimationFrame(dismissSplash);",
        "    } else {",
        "      splashTimer = window.setTimeout(dismissSplash, 2700);",
        "    }",
        "  }",
        "}",
        "",
      ].join("\n");
      sendRaw(
        req,
        res,
        200,
        "application/javascript; charset=utf-8",
        js,
        { "Cache-Control": "public, max-age=31536000, immutable" },
        true,
      );
      return;
    }

    if (method === "GET" && pathname === "/assets/app.css") {
      const css = [
        '@font-face { font-family: "Be Vietnam Pro"; src: url("/assets/be-vietnam-pro.woff2") format("woff2"); font-display: swap; }',
        ":root { --pl-bg-canvas: #f6f6f3; --pl-bg-surface: #ffffff; --pl-bg-subtle: #efefe9; --pl-ink: #111827; --pl-text-primary: #111827; --pl-text-secondary: #4b5563; --pl-border-subtle: #d1d5db; --pl-border-control: #6b7280; --pl-brand-primary: #a6192e; --pl-brand-accent: #b45309; --pl-brand-subtle: #fceeef; --pl-text-inverse: #ffffff; --pl-touch-min: 44px; }",
        "*, *::before, *::after { box-sizing: border-box; }",
        "html, body { margin: 0; padding: 0; max-width: 100%; overflow-x: hidden; background: var(--pl-bg-canvas); color: var(--pl-text-primary); font-family: \"Be Vietnam Pro\", sans-serif; }",
        ".pl-main { width: 100%; max-width: 1280px; margin: 0 auto; padding: 16px; }",
        ".pl-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: var(--pl-touch-min); height: var(--pl-touch-min); padding: 8px 14px; border: 1px solid var(--pl-border-control); border-radius: 6px; background: var(--pl-bg-surface); color: var(--pl-text-primary); font-size: 14px; line-height: 1.25; white-space: nowrap; text-decoration: none; cursor: pointer; }",
        ".pl-btn-primary { background: var(--pl-brand-primary); border-color: var(--pl-brand-primary); color: var(--pl-text-inverse); }",
        ".pl-ws-compact-btn { min-height: var(--pl-touch-min); height: var(--pl-touch-min); padding: 8px 12px; font-size: 14px; line-height: 1.25; white-space: nowrap; }",
        ".pl-ws-input, .pl-ws-select { min-height: var(--pl-touch-min); height: var(--pl-touch-min); padding: 8px 12px; border: 1px solid var(--pl-border-control); border-radius: 6px; background: var(--pl-bg-surface); color: var(--pl-text-primary); font-size: 14px; line-height: 1.25; }",
        ".pl-ws-student-form { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }",
        ".pl-ws-search-form { display: flex; flex-wrap: nowrap; align-items: center; gap: 8px; width: 100%; }",
        ".pl-ws-search-form .pl-ws-input { flex: 1 1 auto; min-width: 0; }",
        ".pl-ws-search-form .pl-btn { flex: 0 0 auto; }",
        ".pl-spatial-segmented { display: inline-flex; align-items: center; border: 1px solid var(--pl-border-control); border-radius: 6px; }",
        ".pl-spatial-seg-btn { display: inline-flex; align-items: center; justify-content: center; min-height: var(--pl-touch-min); min-width: var(--pl-touch-min); padding: 0 12px; border: 0; background: transparent; cursor: pointer; }",
        ".pl-ws-mobile-controls { display: inline-flex; align-items: center; gap: 4px; }",
        ".pl-ws-mobile-nav { position: fixed; left: 0; right: 0; bottom: 0; height: 56px; z-index: 35; display: flex; align-items: center; justify-content: space-around; background: var(--pl-bg-surface); border-top: 1px solid var(--pl-border-control); }",
        ".pl-ws-pinned-bar { position: fixed; left: 8px; right: 8px; bottom: 64px; height: 48px; z-index: 30; display: flex; align-items: center; padding: 0 12px; border-radius: 8px; border: 1px solid var(--pl-border-control); background: var(--pl-bg-surface); }",
        "@media (min-width: 768px) { .pl-ws-mobile-controls, .pl-ws-filter-mobile-toggle, .pl-ws-mobile-nav { display: none; } }",
        "@media (max-width: 767px) { .pl-btn-responsive { min-width: var(--pl-touch-min); padding: 8px 10px; } .pl-btn-responsive .pl-btn-label { display: none; } .pl-has-ws-bars .pl-ai-floating-trigger { bottom: 132px; right: 12px; } .pl-ai-drawer .pl-btn-icon-mobile { width: var(--pl-touch-min); min-width: var(--pl-touch-min); padding: 0; gap: 0; } .pl-ai-drawer .pl-btn-icon-mobile .pl-btn-label-desktop { display: none; } }",
        ".pl-ws-counter-alt { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px; }",
        ".pl-ws-staff-btn-pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }",
        ".pl-ws-extend-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }",
        ".pl-splash-overlay { position: fixed; inset: 0; z-index: 95; overflow: hidden; display: grid; place-items: center; padding: 20px; pointer-events: none; background: var(--pl-bg-canvas); color: var(--pl-text-primary); }",
        ".pl-splash-ambient-aura { position: absolute; inset: 0; pointer-events: none; background-image: radial-gradient(ellipse 68% 54% at 50% 38%, rgba(166, 25, 46, 0.13) 0%, transparent 68%), radial-gradient(ellipse 52% 40% at 50% 60%, rgba(180, 83, 9, 0.09) 0%, transparent 72%); }",
        ".pl-splash-stage { position: relative; z-index: 1; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 20px; }",
        ".pl-splash-emblem-stage { width: 136px; height: 136px; display: grid; place-items: center; }",
        ".pl-splash-wordmark { margin: 0; font-size: clamp(2.75rem, 5.5vw, 4.5rem); font-weight: 800; line-height: 1.05; }",
        ".pl-splash-energy-sweep { width: min(320px, 76%); height: 3px; border-radius: 999px; background: linear-gradient(90deg, transparent 0%, var(--pl-brand-primary) 50%, transparent 100%); }",
        ".pl-splash-subtitle { margin: 0; font-size: 14px; color: var(--pl-text-secondary); }",
        ".pl-ai-floating-trigger { position: fixed; right: 16px; bottom: 16px; z-index: 40; width: 56px; height: 56px; min-width: var(--pl-touch-min); min-height: var(--pl-touch-min); padding: 0; border-radius: 9999px; }",
        ".pl-ai-robot-motion .pl-ai-robot-svg { display: block; width: 32px; height: 32px; pointer-events: none; }",
        ".pl-ai-header-avatar .pl-ai-robot-svg { display: block; width: 24px; height: 24px; pointer-events: none; }",
        ".pl-ai-drawer { position: fixed; right: 20px; bottom: 96px; width: min(400px, calc(100vw - 32px)); height: min(560px, calc(100dvh - 164px)); z-index: 70; display: flex; flex-direction: column; border: 1px solid var(--pl-border-control); border-radius: 12px; background: var(--pl-bg-surface); overflow: hidden; }",
        "@media (max-width: 767px) { .pl-ai-drawer { left: 12px; right: 12px; width: auto; bottom: 72px; height: min(520px, calc(100dvh - 138px)); } }",
        ".pl-ai-drawer-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 52px; max-height: 56px; padding: 4px 12px; border-bottom: 1px solid var(--pl-border-subtle); flex-shrink: 0; }",
        ".pl-ai-header-brand { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto; }",
        ".pl-ai-header-avatar { width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; background: var(--pl-bg-subtle); }",
        ".pl-ai-header-title { margin: 0; font-size: 16px; font-weight: 700; white-space: nowrap; }",
        ".pl-ai-role-badge { padding: 2px 8px; font-size: 11px; border-radius: 999px; background: var(--pl-bg-subtle); white-space: nowrap; }",
        ".pl-ai-header-actions { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; }",
        ".pl-ai-header-icon-btn { min-width: var(--pl-touch-min); min-height: var(--pl-touch-min); width: var(--pl-touch-min); height: var(--pl-touch-min); padding: 0; border-color: transparent; background: transparent; }",
        ".pl-ai-messages { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; background: var(--pl-bg-canvas); }",
        ".pl-ai-empty-state { margin: auto 0; display: flex; flex-direction: column; gap: 12px; }",
        ".pl-ai-welcome-greeting { margin: 0; font-size: 14px; font-weight: 600; }",
        ".pl-ai-suggestions { display: flex; flex-direction: column; gap: 8px; }",
        ".pl-btn.pl-ai-suggestion-btn { width: 100%; justify-content: flex-start; text-align: left; white-space: normal; height: auto; min-height: var(--pl-touch-min); padding: 8px 12px; font-size: 12px; }",
        ".pl-ai-composer { padding: 4px 12px; border-top: 1px solid var(--pl-border-subtle); flex-shrink: 0; }",
        ".pl-ai-composer-pill { display: flex; align-items: center; gap: 6px; padding: 2px 3px 2px 14px; border-radius: 24px; border: 1px solid var(--pl-border-control); background: var(--pl-bg-subtle); }",
        ".pl-ai-composer-input { flex: 1 1 auto; min-width: 0; min-height: 36px; border: 0; outline: none; background: transparent; resize: none; font-size: 14px; line-height: 1.4; padding: 6px 0; }",
        ".pl-ai-send-btn { min-width: var(--pl-touch-min); min-height: var(--pl-touch-min); height: var(--pl-touch-min); border-radius: 9999px; flex-shrink: 0; }",
        ".pl-ai-action-card { border: 1px solid var(--pl-border-control); border-radius: 6px; padding: 12px; background: var(--pl-bg-surface); }",
        ".pl-admin-ai-grid { display: grid; grid-template-columns: 1fr; gap: 16px; }",
        ".pl-admin-ai-chart { width: 100%; max-width: 100%; height: auto; display: block; }",
        ".pl-ws-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 16px; background: var(--pl-bg-surface); border-bottom: 1px solid var(--pl-border-subtle); }",
        ".pl-header-actions { display: inline-flex; align-items: center; gap: 8px; }",
        ".pl-ws-lang-picker, .pl-ws-account-dropdown { position: relative; display: inline-flex; }",
        ".pl-ws-lang-menu, .pl-ws-account-menu { position: absolute; right: 0; top: 100%; margin-top: 4px; z-index: 60; background: var(--pl-bg-surface); border: 1px solid var(--pl-border-control); border-radius: 6px; padding: 4px; display: flex; flex-direction: column; gap: 4px; min-width: 140px; }",
        ".pl-app-route-frame { min-height: 100dvh; display: flex; flex-direction: column; }",
        ".pl-app-route-frame > .pl-main { flex: 1 0 auto; }",
        ".pl-footer { padding: 12px 16px; border-top: 1px solid var(--pl-border-subtle); background: var(--pl-bg-surface); }",
        ".pl-ws-footer-inner { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; max-width: 1280px; margin: 0 auto; }",
        "@media (min-width: 768px) { .pl-has-ws-bars .pl-footer { padding-inline-end: calc(20px + 64px + 12px); } }",
        "",
      ].join("\n");
      sendRaw(
        req,
        res,
        200,
        "text/css; charset=utf-8",
        css,
        { "Cache-Control": "public, max-age=31536000, immutable" },
        true,
      );
      return;
    }

    if (method === "GET" && pathname === "/assets/be-vietnam-pro.woff2") {
      sendRaw(
        req,
        res,
        200,
        "font/woff2",
        Buffer.from("wOF2mockfontpayload"),
        { "Cache-Control": "public, max-age=31536000, immutable" },
        true,
      );
      return;
    }

    if (method === "GET" && pathname === "/theme-init.js") {
      const publicThemeInit = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "..",
        "frontend",
        "public",
        "theme-init.js",
      );
      const themePayload = existsSync(publicThemeInit)
        ? readFileSync(publicThemeInit)
        : "(function(){})();\n";
      sendRaw(
        req,
        res,
        200,
        "application/javascript; charset=utf-8",
        themePayload,
        { "Cache-Control": "no-cache" },
        true,
      );
      return;
    }

    if (method === "GET" && (pathname === "/favicon.svg" || pathname === "/assets/hust-power-mark.svg")) {
      sendRaw(
        req,
        res,
        200,
        "image/svg+xml; charset=utf-8",
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M12 52C18 22 46 22 52 52" fill="none" stroke="#c8102e" stroke-width="4"/><path d="M34 14L24 34h8l-2 16 12-20h-8l0-16z" fill="#c8102e"/></svg>',
        { "Cache-Control": "public, max-age=31536000, immutable" },
        true,
      );
      return;
    }

    if (method === "GET" && pathname === "/favicon.ico") {
      res.writeHead(204, { ...OWASP_HEADERS });
      res.end();
      return;
    }

    if (method === "GET" && pathname.startsWith("/assets/")) {
      sendProblem(
        req,
        res,
        {
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          title: "Asset not found",
          detail: `Static asset not found: ${pathname}.`,
        },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (method === "GET") {
      const html = [
        "<!doctype html>",
        '<html lang="vi">',
        "<head>",
        '  <meta charset="UTF-8" />',
        '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
        "  <title>Hust Power - HUST Campus Outlet Map &amp; 100W Lending</title>",
        '  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
        '  <link rel="stylesheet" href="/assets/app.css" />',
        "</head>",
        "<body>",
        '  <div id="root"></div>',
        '  <script type="module" src="/assets/app.js"></script>',
        "</body>",
        "</html>",
      ].join("\n");
      sendRaw(
        req,
        res,
        200,
        "text/html; charset=utf-8",
        html,
        { "Cache-Control": "no-cache" },
        true,
      );
      return;
    }

    sendProblem(req, res, {
      status: 404,
      code: "RESOURCE_NOT_FOUND",
      title: "Not found",
      detail: `Unsupported route ${method} ${pathname}.`,
    });
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err: unknown) => {
      if (err instanceof PayloadTooLargeError) {
        if (!res.headersSent) {
          sendProblem(req, res, {
            status: 413,
            code: "PAYLOAD_TOO_LARGE",
            title: "Payload Too Large",
            detail: "Request payload exceeds the maximum allowed size.",
          });
        } else {
          res.end();
        }
        return;
      }
      const message = err instanceof Error ? err.message : "Internal mock server error";
      if (!res.headersSent) {
        sendProblem(req, res, {
          status: 500,
          code: "INTERNAL_MOCK_ERROR",
          title: "Mock server internal error",
          detail: message,
        });
      } else {
        res.end();
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  const port = address.port;
  const url = `http://127.0.0.1:${port}`;

  return {
    server,
    url,
    port,
    reset,
    setMockTimeIct: (hhmm: string | null) => {
      mockTimeIct = hhmm;
    },
    expireActiveHoldForStudent,
    setMockCameraState,
    emitMockVisionDeskEvent,
    hasRoomVisionSseSubscriber: (roomCode: string) =>
      (roomVisionSseSubscribers.get(roomCode.toUpperCase())?.length ?? 0) > 0,
    getRecordedRequests: () => [...recordedRequests],
    close: () => {
      closeAllStudentSseSubscribers();
      closeAllRoomVisionSseSubscribers();
      return new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });
    },
  };
}

let sharedInstance: MockServerInstance | null = null;

export async function startMockServer(): Promise<MockServerInstance> {
  if (sharedInstance) {
    return sharedInstance;
  }
  sharedInstance = await createMockServer();
  return sharedInstance;
}

export async function closeMockServer(): Promise<void> {
  if (sharedInstance) {
    const current = sharedInstance;
    sharedInstance = null;
    await current.close();
  }
}
