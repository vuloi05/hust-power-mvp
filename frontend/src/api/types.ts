import type { SuggestedCounter } from './problemDetail';

export type ShiftCode = 'CA_1' | 'CA_2' | 'CA_3' | 'CA_4' | 'SELF_STUDY';
export type ResolvedOrSyntheticShiftCode = ShiftCode | 'BETWEEN_SHIFTS';

export type BuildingZone =
  | 'TA_QUANG_BUU_AXIS'
  | 'WEST_LECTURE'
  | 'CENTRAL_NORTH'
  | 'EAST_LECTURE'
  | 'SOUTHEAST_LECTURE'
  | 'SOUTHEAST_CORNER'
  | 'NORTHEAST'
  | 'SOUTHWEST'
  | 'CENTRAL'
  | 'NORTH_GATE'
  | (string & {});

export type BuildingSilhouetteType =
  | 'LECTURE_SLAB_HIGHLIGHT'
  | 'LIBRARY_PODIUM_TOWER'
  | 'C1_WINGED_HALL'
  | 'AUDITORIUM_BLOCK'
  | 'E_SHAPED_TOWER'
  | 'LECTURE_SLAB'
  | 'CONNECTOR_BRIDGE'
  | 'MODERN_HIGHRISE'
  | 'PODIUM_TOWER'
  | (string & {});

export type RoomProfile =
  | 'LECTURE_TIERED'
  | 'CLASSROOM_COMPACT'
  | 'LIBRARY_STUDY'
  | 'LIBRARY_GROUP'
  | 'OFFICE_LAB'
  | 'AUDITORIUM';

export type NoiseLevel = 'QUIET' | 'MODERATE' | 'COLLABORATIVE';
export type DeskZone = 'WALL_OUTLET' | 'WINDOW_OUTLET' | 'CENTER_NO_OUTLET';
export type DeskStatus = 'AVAILABLE' | 'IN_USE' | 'NO_OUTLET' | 'MAINTENANCE';
export type VisionStatus = 'OCCUPIED' | 'FREE' | 'UNKNOWN' | 'UNMONITORED';
export type DeskProvenance = 'CHECK_IN' | 'CAMERA' | 'REPORT' | 'DEFAULT';
export type CameraSourceKind = 'DEMO' | 'AUTHORIZED_CAMERA';
export type CameraHealthStatus = 'ONLINE' | 'DEGRADED' | 'OFFLINE' | 'DISABLED';
export type OutletType = 'TWO_PIN' | 'THREE_PIN' | 'USB_C';
export type PortStatus = 'AVAILABLE' | 'IN_USE' | 'MAINTENANCE';
export type ReportableDeskStatus = 'AVAILABLE' | 'IN_USE' | 'MAINTENANCE';
export type DeskSessionStatus = 'ACTIVE' | 'LEFT' | 'AUTO_RESET';
export type HoldStatus = 'HELD' | 'CONVERTED' | 'CANCELLED' | 'EXPIRED';
export type LoanStatus = 'ACTIVE' | 'RETURNED' | 'OVERDUE';
export type BatteryUnitStatus = 'AVAILABLE' | 'LOANED' | 'CHARGING' | 'MAINTENANCE' | 'DAMAGED';
export type ReturnedUnitStatus = 'CHARGING' | 'AVAILABLE' | 'DAMAGED';

export interface HealthResponse {
  readonly status: 'UP' | 'DOWN';
  readonly service: string;
  readonly database: {
    readonly status: 'UP' | 'DOWN';
    readonly engine: string;
    readonly version: string | null;
  };
  readonly timestamp: string;
}

export interface StaffLoginResponse {
  readonly token: string;
  readonly role: 'ROLE_STAFF' | string;
  readonly counterCode: string | null;
  readonly expiresAt: string;
}

export interface ClassShiftItem {
  readonly id: number;
  readonly code: ResolvedOrSyntheticShiftCode;
  readonly nameVi: string;
  readonly nameEn: string;
  readonly nameJa: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly active: boolean;
  readonly nextShiftCode?: ShiftCode | null;
}

export interface CurrentShiftsResponse {
  readonly currentShift: ClassShiftItem;
  readonly allShifts: readonly ClassShiftItem[];
  readonly checkInOpen?: boolean;
  readonly activeCheckInShiftCode?: ShiftCode | null;
  readonly nextBoundaryAt?: string | null;
}

export interface BuildingFloorSummaryDto {
  readonly floorNumber: number;
  readonly functionCode: string;
  readonly labelVi: string;
  readonly labelEn: string;
  readonly labelJa: string;
  readonly hasVerifiedRooms: boolean;
  readonly verificationNoteVi?: string | null;
  readonly verificationNoteEn?: string | null;
  readonly verificationNoteJa?: string | null;
}

export interface RawBuildingSummary {
  readonly code: string;
  readonly nameVi: string;
  readonly nameEn: string;
  readonly nameJa: string;
  readonly zone: BuildingZone;
  readonly powerLinkEnabled: boolean;
  readonly viewOnly?: boolean;
  readonly floors?: number;
  readonly floorCount?: number;
  readonly mapX: number;
  readonly mapZ: number;
  readonly footprintW: number;
  readonly footprintD: number;
  readonly height: number;
  readonly silhouetteType: BuildingSilhouetteType;
  readonly architecturalCues?: string | readonly string[] | null;
  readonly architecturalCueKeys?: readonly string[] | null;
  readonly totalDesks: number;
  readonly availablePortsCount: number;
  readonly nearbyCountersCount: number;
  readonly floorFunctions?: readonly BuildingFloorSummaryDto[] | null;
}

export interface BuildingSummary {
  readonly code: string;
  readonly nameVi: string;
  readonly nameEn: string;
  readonly nameJa: string;
  readonly zone: BuildingZone;
  readonly powerLinkEnabled: boolean;
  readonly viewOnly?: boolean;
  readonly floors: number;
  readonly mapX: number;
  readonly mapZ: number;
  readonly footprintW: number;
  readonly footprintD: number;
  readonly height: number;
  readonly silhouetteType: BuildingSilhouetteType;
  readonly architecturalCues: readonly string[];
  readonly architecturalCueKeys?: readonly string[];
  readonly totalDesks: number;
  readonly availablePortsCount: number;
  readonly nearbyCountersCount: number;
  readonly floorFunctions?: readonly BuildingFloorSummaryDto[];
}

export interface RoomSummary {
  readonly code: string;
  readonly nameVi: string;
  readonly nameEn: string;
  readonly nameJa: string;
  readonly buildingCode: string;
  readonly floorNumber: number;
  readonly roomProfile: RoomProfile;
  readonly capacitySeats: number | null;
  readonly layoutWidth: number;
  readonly layoutHeight: number;
  readonly noiseLevel: NoiseLevel;
  readonly hasNearWindow: boolean;
  readonly freePorts?: number;
  readonly totalPorts?: number;
  readonly availableDesksCount?: number;
  readonly totalDesks?: number;
  readonly availableDesks?: number;
  readonly outletTypes?: readonly OutletType[];
  readonly isEstimated?: boolean;
  readonly viewOnly?: boolean;
  readonly sourceRef?: string | null;
  readonly hasCamera?: boolean;
}

export interface ContextualRoomGuidance {
  readonly queriedCode: string;
  readonly buildingCode: string;
  readonly nearestActiveBuildingCode: string;
  readonly distanceMeters?: number;
  readonly walkMinutes?: number;
  readonly messageVi?: string;
  readonly messageEn?: string;
  readonly messageJa?: string;
  readonly requestedQuery?: string;
  readonly normalizedCode?: string;
  readonly landmarkBuildingCode?: string;
  readonly landmarkNameVi?: string;
  readonly landmarkNameEn?: string;
  readonly landmarkNameJa?: string;
  readonly guidanceVi?: string;
  readonly guidanceEn?: string;
  readonly guidanceJa?: string;
}

export interface RoomsEnvelopeResponse {
  readonly rooms: readonly RoomSummary[];
  readonly resolvedShiftCode?: ShiftCode;
  readonly previewNextShift?: boolean;
  readonly contextualGuidance?: ContextualRoomGuidance | null;
  readonly excludedViewOnlyCount?: number;
}

export interface RoomsQueryResult {
  readonly rooms: readonly RoomSummary[];
  readonly resolvedShiftCode?: ShiftCode;
  readonly previewNextShift: boolean;
  readonly contextualGuidance: ContextualRoomGuidance | null;
  readonly excludedViewOnlyCount: number;
}

export interface RoomsQueryParams {
  readonly buildingCode?: string;
  readonly shiftCode?: string;
  readonly onlyAvailable?: boolean;
  readonly minFreePorts?: 1 | 2 | 3;
  readonly outletType?: OutletType;
  readonly query?: string;
}

export interface RoomDetail {
  readonly code: string;
  readonly nameVi: string;
  readonly nameEn: string;
  readonly nameJa: string;
  readonly buildingCode: string;
  readonly floorNumber: number;
  readonly roomProfile: RoomProfile;
  readonly capacitySeats: number | null;
  readonly layoutWidth: number;
  readonly layoutHeight: number;
  readonly noiseLevel: NoiseLevel;
  readonly hasNearWindow: boolean;
  readonly isEstimated?: boolean;
  readonly viewOnly?: boolean;
  readonly sourceRef?: string | null;
  readonly hasCamera?: boolean;
}

export interface OutletPort {
  readonly id: number;
  readonly portIndex: number;
  readonly outletType: OutletType;
  readonly status: PortStatus;
}

export interface DeskNode {
  readonly id: number;
  readonly deskCode: string;
  readonly gridX: number;
  readonly gridY: number;
  readonly elevationLevel: number;
  readonly zone: DeskZone;
  readonly hasOutlet: boolean;
  readonly status: DeskStatus;
  readonly totalPorts: number;
  readonly freePorts: number;
  readonly outletTypes: readonly OutletType[];
  readonly extensionCordRecommended: boolean;
  readonly activeHolderMasked: string | null;
  readonly lastVerifiedAt: string | null;
  readonly ports: readonly OutletPort[];
  readonly provenance?: DeskProvenance;
  readonly visionStatus?: VisionStatus;
  readonly visionObservedAt?: string | null;
  readonly advisoryFlag?: string | null;
}

export interface FloorMapResponse {
  readonly buildingCode: string;
  readonly floorNumber: number;
  readonly viewOnly?: boolean;
  readonly floorMeta?: BuildingFloorSummaryDto | null;
  readonly contextualGuidance?: ContextualRoomGuidance | null;
  readonly resolvedShiftCode?: ShiftCode;
  readonly previewNextShift?: boolean;
  readonly rooms: readonly RoomMapDetail[];
}

export interface RoomMapDetail {
  readonly room: RoomDetail;
  readonly desks: readonly DeskNode[];
  readonly nearbyAvailableRooms: readonly RoomSummary[];
  readonly viewOnly?: boolean;
  readonly hasCamera?: boolean;
  readonly contextualGuidance?: ContextualRoomGuidance | null;
  readonly resolvedShiftCode?: ShiftCode;
  readonly previewNextShift?: boolean;
}

export interface DeskSessionResponse {
  readonly sessionId: number;
  readonly deskId: number;
  readonly deskCode: string;
  readonly roomCode: string;
  readonly status: DeskSessionStatus;
  readonly checkedInAt: string;
  readonly autoResetAt: string;
  readonly endedAt?: string | null;
}

export interface CounterSpec {
  readonly wattage: number;
  readonly ports: string;
  readonly cablesIncluded: string | boolean;
  readonly roundPinAdapterAvailable: boolean;
  readonly gaming180wAdvisory: string | boolean;
}

export interface CounterSummary {
  readonly id: number;
  readonly code: string;
  readonly buildingCode: string;
  readonly floorNumber: number;
  readonly locationNoteVi: string;
  readonly locationNoteEn: string;
  readonly locationNoteJa: string;
  readonly availableBatteries: number;
  readonly totalBatteries: number;
  readonly availableExtensionCords: number;
  readonly totalExtensionCords: number;
  readonly spec: CounterSpec;
  readonly nearestAvailableCounter: SuggestedCounter | null;
}

export interface HoldResponse {
  readonly holdId: number;
  readonly pickupCode: string;
  readonly qrPayload: string;
  readonly counterCode: string;
  readonly status: HoldStatus;
  readonly needExtensionCord: boolean;
  readonly requestedLoanMinutes?: number;
  readonly heldAt: string;
  readonly expiresAt: string;
}

export interface LoanResponse {
  readonly loanId: number;
  readonly studentCode: string;
  readonly counterCode: string;
  readonly batterySerial: string;
  readonly batteryChargePercent: number;
  readonly hasExtensionCord: boolean;
  readonly requestedLoanMinutes?: number;
  readonly status: LoanStatus;
  readonly checkedOutAt: string;
  readonly dueAt: string;
  readonly returnedAt?: string | null;
  readonly extensionCount: number;
  readonly maxExtensions: number;
  readonly conditionNote?: string | null;
}

export interface LendingPolicyResponse {
  readonly allowedDurationsMinutes: readonly number[];
  readonly defaultDurationMinutes: number;
  readonly maxLoanDurationMinutes: number;
  readonly extensionWindowMinutes: number;
  readonly loanReminderMinutes: number;
}

export interface LendingStatusResponse {
  readonly activeHold: HoldResponse | null;
  readonly activeLoan: LoanResponse | null;
  readonly history: readonly LoanResponse[];
}

export type UserRole = 'STUDENT' | 'STAFF' | 'ADMIN';
export type AuthProviderType = 'LOCAL';
export type MailDeliveryMode = 'sandbox' | 'smtp' | 'disabled';

export interface AuthUser {
  readonly id: number | null;
  readonly username: string;
  readonly role: UserRole;
  readonly displayName: string;
  readonly studentCode: string | null;
  readonly email?: string | null;
  readonly avatarUrl?: string | null;
  readonly counterId?: number | null;
  readonly counterCode: string | null;
  readonly authProvider?: AuthProviderType | string;
  readonly mustSetPassword?: boolean;
}

export interface AuthProvidersResponse {
  readonly registrationEnabled: boolean;
  readonly demoQuickLoginEnabled: boolean;
  readonly avatarUploadEnabled?: boolean;
  readonly allowedEmailDomains: readonly string[];
}

export interface LoginRequest {
  readonly username: string;
  readonly password: string;
}

export interface RegisterRequest {
  readonly username?: string;
  readonly studentCode?: string;
  readonly displayName: string;
  readonly email: string;
  readonly password: string;
}

export interface RegisterResponse {
  readonly pendingVerification: boolean;
  readonly studentCode: string;
  readonly emailMasked: string;
  readonly deliveryMode: MailDeliveryMode | string;
  readonly sandboxPreviewToken: string | null;
  readonly expiresInHours: number;
  readonly message: string;
}

export interface VerifyEmailRequest {
  readonly token: string;
}

export interface VerifyEmailResponse {
  readonly verified: boolean;
  readonly message: string;
}

export interface ResendVerificationRequest {
  readonly identifier: string;
}

export interface ResendVerificationResponse {
  readonly accepted: boolean;
  readonly expiresInHours: number;
  readonly deliveryMode: MailDeliveryMode | string;
  readonly sandboxPreviewToken: string | null;
  readonly message: string;
}

export interface SetupPasswordRequest {
  readonly newPassword: string;
}

export interface UpdateProfileRequest {
  readonly displayName: string;
}

export interface ChangePasswordRequest {
  readonly currentPassword: string;
  readonly newPassword: string;
}

export interface ForgotPasswordRequest {
  readonly identifier: string;
}

export interface ForgotPasswordResponse {
  readonly accepted: boolean;
  readonly expiresInMinutes: number;
  readonly deliveryMode: MailDeliveryMode;
  readonly sandboxPreviewCode: string | null;
  readonly message: string;
}

export interface ResetPasswordRequest {
  readonly identifier: string;
  readonly code: string;
  readonly newPassword: string;
}

export interface ResetPasswordResponse {
  readonly reset: boolean;
  readonly message: string;
}

export interface AuthResponse {
  readonly token: string;
  readonly expiresAt: string;
  readonly user: AuthUser;
}

export type LoginResponse = AuthResponse;

export interface MeResponse {
  readonly user: AuthUser;
}

export interface SessionProbeResponse {
  readonly authenticated: boolean;
  readonly canRefresh: boolean;
  readonly user: AuthUser | null;
}

export interface StaffHoldView {
  readonly holdId: number;
  readonly counterId: number;
  readonly counterCode: string;
  readonly studentCode: string;
  readonly studentName?: string | null;
  readonly pickupCode: string;
  readonly qrPayload: string;
  readonly needExtensionCord: boolean;
  readonly laptopBatteryPercent: number | null;
  readonly requestedLoanMinutes?: number;
  readonly status: HoldStatus;
  readonly heldAt: string;
  readonly expiresAt: string;
}

export interface StaffCheckoutPreview {
  readonly studentCode: string;
  readonly studentName: string | null;
  readonly registeredStudent: boolean;
  readonly counterId: number;
  readonly counterCode: string;
  readonly holdId: number | null;
  readonly pickupCode: string | null;
  readonly suggestedBatteryUnitId: number;
  readonly suggestedBatterySerial: string;
  readonly suggestedBatteryChargePercent: number;
  readonly availableBatteries: number;
  readonly totalBatteries: number;
  readonly needExtensionCord: boolean;
  readonly requestedLoanMinutes: number;
  readonly expectedDueAt: string;
}

export type LendingEventType =
  | 'HOLD_CREATED'
  | 'HOLD_CANCELLED'
  | 'HOLD_EXPIRED'
  | 'LOAN_CHECKED_OUT'
  | 'LOAN_EXTENDED'
  | 'LOAN_RETURNED'
  | 'LOAN_SWAPPED'
  | 'LOAN_OVERDUE'
  | 'SUPERSEDED';

export interface LendingSseEvent {
  readonly id?: string;
  readonly eventType: LendingEventType;
  readonly studentCode: string;
  readonly holdId: number | null;
  readonly loanId: number | null;
  readonly counterCode: string | null;
  readonly batterySerial: string | null;
  readonly occurredAt: string;
}

export interface StaffLoanLookupView {
  readonly loanId: number;
  readonly studentCode: string;
  readonly counterId: number;
  readonly counterCode: string;
  readonly batterySerial: string;
  readonly requestedLoanMinutes?: number;
  readonly status: LoanStatus;
  readonly checkedOutAt: string;
  readonly dueAt: string;
  readonly hasExtensionCord: boolean;
}

export interface BatteryUnitDto {
  readonly id: number;
  readonly serialCode: string;
  readonly chargePercent: number;
  readonly status: BatteryUnitStatus;
}

export interface StaffLendingSettingsView {
  readonly allowWalkInUnregisteredCheckout: boolean;
  readonly maxRestockDelta: number;
  readonly maxLoanDurationMinutes?: number;
  readonly loanReminderMinutes?: number;
  readonly extensionWindowMinutes?: number;
}

export interface AdminLendingSettingsView {
  readonly allowWalkInUnregisteredCheckout: boolean;
  readonly maxRestockDelta: number;
  readonly maxLoanDurationMinutes?: number;
  readonly loanReminderMinutes?: number;
  readonly extensionWindowMinutes?: number;
  readonly updatedBy: string | null;
  readonly updatedAt: string | null;
}

export interface AdminOverviewResponse {
  readonly totalBuildings: number;
  readonly enabledBuildings: number;
  readonly currentShiftCode: string;
  readonly totalDesks: number;
  readonly desksWithOutlets: number;
  readonly totalOutletPorts: number;
  readonly freeOutletPorts: number;
  readonly maintenanceDesksCount: number;
  readonly activeDeskSessions: number;
  readonly activeHolds: number;
  readonly activeLoans: number;
  readonly overdueLoans: number;
  readonly openReportsCount: number;
  readonly totalBatteries: number;
  readonly availableBatteries: number;
  readonly totalExtensionCords: number;
  readonly availableExtensionCords: number;
  readonly counters: readonly CounterSummary[];
}

export interface AdminBuildingView {
  readonly id: number;
  readonly code: string;
  readonly nameVi: string;
  readonly nameEn: string;
  readonly nameJa: string;
  readonly zone: BuildingZone;
  readonly powerLinkEnabled: boolean;
  readonly floors: number;
  readonly totalDesks: number;
  readonly freePorts: number;
  readonly totalPorts: number;
  readonly nearbyCountersCount: number;
  readonly architecturalCues: string | null;
  readonly architecturalCueKeys: readonly string[];
}

export interface AdminBuildingsResponse {
  readonly buildings: readonly AdminBuildingView[];
}

export interface AdminBuildingPatchRequest {
  readonly powerLinkEnabled?: boolean;
  readonly nameVi?: string;
  readonly nameEn?: string;
  readonly nameJa?: string;
  readonly architecturalCues?: string;
}

export interface AdminUserView {
  readonly id: number;
  readonly username: string;
  readonly role: UserRole;
  readonly displayName: string;
  readonly studentCode: string | null;
  readonly avatarUrl?: string | null;
  readonly counterId: number | null;
  readonly counterCode: string | null;
  readonly enabled: boolean;
  readonly createdAt: string;
}

export interface AdminUsersResponse {
  readonly users: readonly AdminUserView[];
}

export interface AdminUserCreateRequest {
  readonly username: string;
  readonly password: string;
  readonly role: UserRole;
  readonly displayName: string;
  readonly studentCode?: string | null;
  readonly counterId?: number | null;
  readonly counterCode?: string | null;
  readonly enabled?: boolean;
}

export interface AdminUserPatchRequest {
  readonly password?: string;
  readonly role?: UserRole;
  readonly displayName?: string;
  readonly studentCode?: string | null;
  readonly counterId?: number | null;
  readonly counterCode?: string | null;
  readonly enabled?: boolean;
}

export type ReportTriageStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';
export type DeskStatusAction = 'KEEP' | 'SET_AVAILABLE' | 'SET_MAINTENANCE';

export interface AdminReportView {
  readonly id: number;
  readonly deskId: number;
  readonly deskCode: string;
  readonly roomCode: string;
  readonly buildingCode: string;
  readonly studentCode: string;
  readonly reportedStatus: ReportableDeskStatus;
  readonly currentDeskStatus: DeskStatus;
  readonly deskHasOutlet: boolean;
  readonly note: string | null;
  readonly status: ReportTriageStatus;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
  readonly resolvedBy: string | null;
  readonly resolutionNote: string | null;
}

export interface AdminReportsResponse {
  readonly reports: readonly AdminReportView[];
}

export interface AdminReportPatchRequest {
  readonly status: Exclude<ReportTriageStatus, 'OPEN'>;
  readonly deskStatusAction?: DeskStatusAction;
  readonly resolutionNote?: string;
}

export type AiRole = 'ANONYMOUS' | 'ROLE_STUDENT' | 'ROLE_STAFF' | 'ROLE_ADMIN';
export type AiLanguageCode = 'vi' | 'en' | 'ja';
export type AiPrimaryProvider = 'groq' | 'openrouter' | 'orcarouter';
export type AiReasoningEffort = 'low' | 'medium' | 'high';
export type AiPendingActionStatus =
  | 'PENDING'
  | 'EXECUTING'
  | 'EXECUTED'
  | 'CANCELLED'
  | 'FAILED'
  | 'EXPIRED';

export interface AiHealthProviderSummary {
  readonly configuredKeys: number;
  readonly healthyKeys: number;
  readonly cooldownKeys?: number;
  readonly deadKeys?: number;
}

export interface AiHealthResponse {
  readonly status: 'UP' | 'DOWN';
  readonly service: string;
  readonly db?: string;
  readonly backend?: string;
  readonly providers?: Readonly<Record<string, AiHealthProviderSummary>>;
  readonly timestamp?: string;
}

export interface AiChatContext {
  readonly currentRoute?: string;
  readonly buildingCode?: string;
  readonly roomCode?: string;
}

export interface AiChatRequest {
  readonly message: string;
  readonly conversationId?: string;
  readonly language?: AiLanguageCode;
  readonly stream?: boolean;
  readonly context?: AiChatContext;
}

export interface AiPendingAction {
  readonly actionId: string;
  readonly conversationId?: string;
  readonly tool: string;
  readonly summary: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly requiresConfirm?: boolean;
  readonly riskLevel?: string;
  readonly expiresAt?: string;
  readonly status?: AiPendingActionStatus | string;
}

export interface AiLink {
  readonly label: string;
  readonly to: string;
}

export interface AiHoldQrCard {
  readonly type: 'HOLD_QR';
  readonly holdId: number;
  readonly pickupCode: string;
  readonly counterCode: string;
  readonly counterName: string;
  readonly status: HoldStatus | string;
  readonly needExtensionCord?: boolean;
  readonly requestedLoanMinutes?: number;
  readonly heldAt?: string | null;
  readonly expiresAt?: string | null;
}

export interface AiLoanTimerCard {
  readonly type: 'LOAN_TIMER';
  readonly loanId: number;
  readonly counterCode: string;
  readonly counterName: string;
  readonly batterySerial?: string | null;
  readonly batteryChargePercent?: number | null;
  readonly hasExtensionCord?: boolean;
  readonly status: LoanStatus | string;
  readonly checkedOutAt?: string | null;
  readonly dueAt?: string | null;
  readonly extensionCount?: number;
  readonly maxExtensions?: number;
}

export type AiRichCard = AiHoldQrCard | AiLoanTimerCard;

export interface AiUsageMetadata {
  readonly provider: string;
  readonly model: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
  readonly latencyMs: number;
}

export interface AiChatResponse {
  readonly conversationId: string;
  readonly role: AiRole;
  readonly reply: string;
  readonly toolsUsed: readonly string[];
  readonly pendingAction: AiPendingAction | null;
  readonly stateChanged: readonly string[];
  readonly links: readonly AiLink[];
  readonly cards?: readonly AiRichCard[];
  readonly usage: AiUsageMetadata;
}

export type AiSseEventType = 'meta' | 'status' | 'delta' | 'action' | 'done' | 'error';

export interface AiSseMetaEvent {
  readonly conversationId: string;
  readonly role: AiRole;
}

export interface AiSseStatusEvent {
  readonly step: number;
  readonly tool: string;
  readonly label: string;
}

export interface AiSseDeltaEvent {
  readonly text: string;
}

export interface AiSseEvent {
  readonly event: string;
  readonly data: unknown;
  readonly rawData: string;
}

export interface AiHistoryConversation {
  readonly conversationId: string;
  readonly title: string;
  readonly userRole: AiRole | string;
  readonly language: AiLanguageCode | string;
  readonly messageCount: number;
  readonly createdAt?: string | null;
  readonly updatedAt?: string | null;
}

export interface AiHistoryMessage {
  readonly id?: number;
  readonly role: string;
  readonly content: string;
  readonly createdAt?: string | null;
  readonly toolsUsed?: readonly string[];
  readonly pendingAction?: AiPendingAction | null;
  readonly stateChanged?: readonly string[];
  readonly links?: readonly AiLink[];
  readonly cards?: readonly AiRichCard[];
  readonly provider?: string | null;
  readonly model?: string | null;
  readonly promptTokens?: number;
  readonly completionTokens?: number;
  readonly latencyMs?: number;
}

export interface AiHistoryResponse {
  readonly conversationId: string;
  readonly conversations?: readonly AiHistoryConversation[];
  readonly conversation?: AiHistoryConversation | null;
  readonly messages: readonly AiHistoryMessage[];
}

export interface AiActionConfirmRequest {
  readonly actionId: string;
  readonly conversationId?: string;
}

export interface AiActionConfirmResponse {
  readonly executed: boolean;
  readonly tool: string;
  readonly result: Readonly<Record<string, unknown>>;
  readonly message: string;
  readonly stateChanged: readonly string[];
  readonly links?: readonly AiLink[];
  readonly cards?: readonly AiRichCard[];
}

export interface AiAdminConfig {
  readonly guestChatEnabled: boolean;
  readonly studentAutoToolsEnabled: boolean;
  readonly rtkCompressionEnabled: boolean;
  readonly rateLimitRpmAnonymous: number;
  readonly rateLimitRpmStudent: number;
  readonly rateLimitRpmStaff: number;
  readonly customSystemNotes: string | null;
  readonly primaryProvider: AiPrimaryProvider | string;
  readonly groqModel: string;
  readonly groqFallbackModel: string;
  readonly openrouterModel: string;
  readonly openrouterFallbackModel: string;
  readonly orcarouterModel: string;
  readonly orcarouterFallbackModel: string;
  readonly temperature: number;
  readonly maxTokens: number;
  readonly maxToolSteps: number;
  readonly reasoningEffort: AiReasoningEffort | string;
  readonly updatedBy?: string | null;
  readonly updatedAt?: string | null;
}

export type AiAdminConfigUpdateRequest = Partial<
  Omit<AiAdminConfig, 'updatedBy' | 'updatedAt'>
>;

export interface AiRouterKeyStatus {
  readonly provider: string;
  readonly keyId?: string;
  readonly keyMask: string;
  readonly active: boolean;
  readonly cooldownRemainingSec: number;
  readonly usageCount: number;
  readonly failCount?: number;
  readonly rateLimitCount: number;
  readonly isDead: boolean;
}

export interface AiRouterProviderStatus extends AiHealthProviderSummary {
  readonly vendor?: string;
  readonly model?: string;
  readonly activeKeys?: number;
  readonly totalKeys?: number;
  readonly totalRequests?: number;
  readonly successfulRequests?: number;
}

export interface AiRouterStatusResponse {
  readonly primaryProvider: string;
  readonly status?: string;
  readonly totalRouted?: number;
  readonly totalFailovers?: number;
  readonly providers: Readonly<Record<string, AiRouterProviderStatus>>;
  readonly keys: readonly AiRouterKeyStatus[];
  readonly rtkCompression: {
    readonly enabled: boolean;
    readonly totalCompressions: number;
    readonly totalCharsSaved: number;
    readonly estimatedTokensSaved?: number;
  };
}

export type AiUsageRange = '24h' | '7d' | '30d';

export interface AiUsageAnalyticsResponse {
  readonly range: AiUsageRange | string;
  readonly summary: {
    readonly totalRequests: number;
    readonly successCount?: number;
    readonly failoverCount?: number;
    readonly rateLimitedCount?: number;
    readonly errorCount: number;
    readonly promptTokens: number;
    readonly completionTokens: number;
    readonly totalTokens: number;
    readonly totalRtkCharsSaved?: number;
    readonly avgLatencyMs: number;
  };
  readonly timeSeries: ReadonlyArray<{
    readonly bucket: string;
    readonly requests: number;
    readonly tokens: number;
    readonly promptTokens?: number;
    readonly completionTokens?: number;
    readonly errorCount?: number;
  }>;
  readonly byProviderModel: ReadonlyArray<{
    readonly provider: string;
    readonly model: string;
    readonly requests: number;
    readonly successCount?: number;
    readonly failoverCount?: number;
    readonly errorCount?: number;
    readonly totalTokens: number;
    readonly avgLatencyMs?: number;
  }>;
  readonly byRole: ReadonlyArray<{
    readonly role: string;
    readonly requests: number;
    readonly totalTokens: number;
    readonly rateLimitedCount?: number;
  }>;
  readonly recentLogs: ReadonlyArray<{
    readonly id: number;
    readonly username: string;
    readonly role: string;
    readonly provider: string;
    readonly model: string;
    readonly keySlot?: number | null;
    readonly totalTokens: number;
    readonly latencyMs: number;
    readonly status: string;
    readonly errorCode?: string | null;
    readonly createdAt: string | null;
  }>;
}

export interface RoomCameraOverlayItem {
  readonly deskId: number;
  readonly deskCode: string;
  readonly monitored: boolean;
  readonly visionStatus: VisionStatus;
  readonly effectiveStatus: DeskStatus;
  readonly provenance: DeskProvenance;
  readonly confidence: number | null;
  readonly observedAt: string | null;
  readonly polygon?: readonly (readonly [number, number])[] | null;
  readonly advisoryFlag?: string | null;
}

export interface RoomCameraMetadata {
  readonly roomCode: string;
  readonly cameraCode: string;
  readonly hasCamera: boolean;
  readonly sourceKind: CameraSourceKind;
  readonly isDemo: boolean;
  readonly enabled: boolean;
  readonly healthStatus: CameraHealthStatus;
  readonly blurEnforced: boolean;
  readonly noticeTextVi: string;
  readonly noticeTextEn: string;
  readonly noticeTextJa: string;
  readonly streamUrl: string;
  readonly loopEpochAt: string | null;
  readonly loopDurationMs: number | null;
  readonly serverNow: string;
  readonly overlays: readonly RoomCameraOverlayItem[];
}

export interface AdminCameraToggleRequest {
  readonly enabled: boolean;
  readonly reason?: string;
}

export interface AdminCameraToggleResponse {
  readonly roomCode: string;
  readonly cameraCode: string;
  readonly enabled: boolean;
  readonly healthStatus: CameraHealthStatus;
  readonly reason?: string | null;
  readonly updatedBy?: string | null;
  readonly updatedAt?: string | null;
}

export interface VisionDeskUpdateEvent {
  readonly roomCode: string;
  readonly cameraCode?: string;
  readonly observedAt?: string | null;
  readonly loopEpochAt?: string | null;
  readonly loopDurationMs?: number | null;
  readonly serverNow?: string | null;
  readonly overlays?: readonly RoomCameraOverlayItem[];
}

export interface CameraStatusUpdateEvent {
  readonly roomCode: string;
  readonly cameraCode?: string;
  readonly enabled: boolean;
  readonly healthStatus: CameraHealthStatus;
  readonly sourceKind?: CameraSourceKind;
  readonly isDemo?: boolean;
  readonly blurEnforced?: boolean;
  readonly loopEpochAt?: string | null;
  readonly loopDurationMs?: number | null;
  readonly serverNow?: string | null;
  readonly overlays?: readonly RoomCameraOverlayItem[];
}
