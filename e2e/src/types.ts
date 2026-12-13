export type SupportedLocale = "vi" | "en" | "ja";

export type UserRole = "STUDENT" | "STAFF" | "ADMIN";

export type VisionSourceKind = "DEMO" | "AUTHORIZED_CAMERA";

export type VisionCameraHealthStatus = "ONLINE" | "DEGRADED" | "OFFLINE" | "DISABLED";

export type VisionDeskStatus = "OCCUPIED" | "FREE" | "UNKNOWN" | "UNMONITORED";

export type DeskStatusProvenance = "CHECK_IN" | "CAMERA" | "REPORT" | "DEFAULT";

export type AuthProvider = "LOCAL";

export type JwtTokenType = "access" | "refresh";

export interface JwtHeader {
  alg: string;
  typ?: string;
}

export interface JwtClaims {
  iss: string;
  sub: string;
  iat: number;
  exp: number;
  jti: string;
  role: string;
  ver: number;
  type: JwtTokenType;
  uid?: number;
  studentCode?: string | null;
  counterCode?: string | null;
  am?: string;
}

export type ShiftCode =
  | "CA_1"
  | "CA_2"
  | "CA_3"
  | "CA_4"
  | "SELF_STUDY"
  | "BETWEEN_SHIFTS";

export type SelectableShiftCode =
  | "CA_1"
  | "CA_2"
  | "CA_3"
  | "CA_4"
  | "SELF_STUDY";

export type RoomProfile =
  | "LECTURE_TIERED"
  | "CLASSROOM_COMPACT"
  | "LIBRARY_STUDY"
  | "LIBRARY_GROUP"
  | "OFFICE_LAB"
  | "AUDITORIUM";

export type DeskZone = "WALL_OUTLET" | "WINDOW_OUTLET" | "CENTER_NO_OUTLET";

export type DeskStatus = "AVAILABLE" | "IN_USE" | "NO_OUTLET" | "MAINTENANCE";

export type PortStatus = "AVAILABLE" | "IN_USE" | "MAINTENANCE";

export type ReportedDeskStatus = "AVAILABLE" | "IN_USE" | "MAINTENANCE";

export type ReportTriageStatus = "OPEN" | "RESOLVED" | "DISMISSED";

export type DeskStatusAction = "KEEP" | "SET_AVAILABLE" | "SET_MAINTENANCE";

export type OutletType = "TWO_PIN" | "THREE_PIN" | "USB_C";

export type DeskSessionStatus = "ACTIVE" | "LEFT" | "AUTO_RESET";

export type HoldStatus = "HELD" | "CONVERTED" | "CANCELLED" | "EXPIRED";

export type LoanStatus = "ACTIVE" | "RETURNED" | "OVERDUE";

export type ExtendMinutes = 30 | 60;

export interface HealthDatabaseStatus {
  status: "UP" | "DOWN";
  engine: string;
  version: string;
}

export interface HealthResponse {
  status: "UP" | "DOWN";
  service: string;
  database: HealthDatabaseStatus;
  timestamp: string;
}

export interface ActuatorHealthResponse {
  status: string;
  components?: Record<string, { status: string }>;
}

export interface AuthUserView {
  id: number | null;
  username: string;
  role: UserRole;
  displayName: string;
  studentCode: string | null;
  email: string | null;
  avatarUrl?: string | null;
  counterId: number | null;
  counterCode: string | null;
  authProvider: AuthProvider;
  mustSetPassword: boolean;
}

export interface UpdateProfileRequest {
  displayName: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  expiresAt: string;
  user: AuthUserView;
}

export type AuthResponse = LoginResponse;

export interface RegisterRequest {
  username?: string;
  studentCode?: string;
  displayName: string;
  email?: string;
  password: string;
}

export interface RegisterResponse {
  pendingVerification: boolean;
  studentCode: string;
  emailMasked: string;
  deliveryMode: MailDeliveryMode;
  sandboxPreviewToken: string | null;
  expiresInHours: number;
  message: string;
}

export interface VerifyEmailRequest {
  token: string;
}

export interface VerifyEmailResponse {
  verified: boolean;
  message: string;
}

export interface ResendVerificationRequest {
  identifier: string;
}

export interface ResendVerificationResponse {
  accepted: boolean;
  expiresInHours: number;
  deliveryMode: MailDeliveryMode;
  sandboxPreviewToken: string | null;
  message: string;
}

export interface AuthProvidersResponse {
  registrationEnabled: boolean;
  demoQuickLoginEnabled: boolean;
  avatarUploadEnabled?: boolean;
  allowedEmailDomains?: string[];
}

export interface SetupPasswordRequest {
  newPassword: string;
}

export type MailDeliveryMode = "sandbox" | "smtp" | "disabled";

export interface ForgotPasswordRequest {
  identifier: string;
}

export interface ForgotPasswordResponse {
  accepted: boolean;
  expiresInMinutes: number;
  deliveryMode: MailDeliveryMode;
  sandboxPreviewCode: string | null;
  message: string;
}

export interface ResetPasswordRequest {
  identifier: string;
  code: string;
  newPassword: string;
}

export interface ResetPasswordResponse {
  reset: boolean;
  message: string;
}

export interface RefreshRequest {
  refreshToken?: string;
}

export interface MeResponse {
  user: AuthUserView;
}

export interface SessionProbeResponse {
  authenticated: boolean;
  canRefresh: boolean;
  user: AuthUserView | null;
}

export interface StudentSessionRequest {
  studentCode: string;
}

export interface StaffLoginRequest {
  username: string;
  password: string;
}

export interface StaffLoginResponse {
  token: string;
  role: string;
  counterCode: string | null;
  expiresAt: string;
}

export interface ShiftInfo {
  id: number;
  code: ShiftCode;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  startTime: string;
  endTime: string;
  active: boolean;
  nextShiftCode?: ShiftCode;
}

export interface ShiftStatusResponse {
  currentShift: ShiftInfo;
  allShifts: ShiftInfo[];
  checkInOpen?: boolean;
  activeCheckInShiftCode?: SelectableShiftCode | null;
}

export interface BuildingFloorSummaryDto {
  floorNumber: number;
  functionCode: string;
  labelVi: string;
  labelEn: string;
  labelJa: string;
  hasVerifiedRooms: boolean;
  verificationNoteVi?: string | null;
  verificationNoteEn?: string | null;
  verificationNoteJa?: string | null;
}

export interface BuildingSummary {
  code: string;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  zone: string;
  powerLinkEnabled: boolean;
  viewOnly?: boolean;
  floors: number;
  mapX: number;
  mapZ: number;
  footprintW: number;
  footprintD: number;
  height: number;
  silhouetteType: string;
  architecturalCues: string;
  architecturalCueKeys: string[];
  totalDesks: number;
  availablePortsCount: number;
  nearbyCountersCount: number;
  floorFunctions?: BuildingFloorSummaryDto[];
}

export interface RoomSummary {
  code: string;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  buildingCode: string;
  floorNumber: number;
  roomProfile: RoomProfile;
  capacitySeats: number | null;
  layoutWidth: number;
  layoutHeight: number;
  noiseLevel: string;
  hasNearWindow: boolean;
  totalDesks?: number;
  availableDesks?: number;
  freePorts?: number;
  outletTypes?: OutletType[];
  isEstimated?: boolean;
  viewOnly?: boolean;
  sourceRef?: string | null;
  resolvedShiftCode?: ShiftCode;
  previewNextShift?: boolean;
  hasCamera?: boolean;
}

export interface ContextualLandmarkGuidance {
  queriedCode: string;
  buildingCode: string;
  nearestActiveBuildingCode: string;
  distanceMeters: number;
  walkMinutes: number;
  messageVi: string;
  messageEn: string;
  messageJa: string;
  requestedQuery: string;
  normalizedCode: string;
  landmarkBuildingCode: string;
  landmarkNameVi: string;
  landmarkNameEn: string;
  landmarkNameJa: string;
  guidanceVi: string;
  guidanceEn: string;
  guidanceJa: string;
}

export interface RoomSearchResponse {
  rooms: RoomSummary[];
  resolvedShiftCode?: ShiftCode;
  previewNextShift?: boolean;
  contextualGuidance?: ContextualLandmarkGuidance | null;
  excludedViewOnlyCount?: number;
}

export type RoomsApiPayload = RoomSummary[] | RoomSearchResponse;

export interface RoomQueryParams {
  buildingCode?: string;
  shiftCode?: string;
  onlyAvailable?: boolean;
  minFreePorts?: number;
  outletType?: string;
  query?: string;
}

export interface OutletPort {
  id: number;
  portIndex: number;
  outletType: OutletType;
  status: PortStatus;
}

export interface DeskNode {
  id: number;
  deskCode: string;
  gridX: number;
  gridY: number;
  elevationLevel: number;
  zone: DeskZone;
  hasOutlet: boolean;
  status: DeskStatus;
  totalPorts: number;
  freePorts: number;
  outletTypes: OutletType[];
  extensionCordRecommended: boolean;
  activeHolderMasked: string | null;
  lastVerifiedAt: string | null;
  ports: OutletPort[];
  provenance?: DeskStatusProvenance;
  visionStatus?: VisionDeskStatus;
  visionObservedAt?: string | null;
  advisoryFlag?: string | null;
}

export interface RoomDetailInfo {
  code: string;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  buildingCode: string;
  floorNumber: number;
  roomProfile: RoomProfile;
  capacitySeats: number | null;
  layoutWidth: number;
  layoutHeight: number;
  noiseLevel: string;
  hasNearWindow: boolean;
  isEstimated?: boolean;
  viewOnly?: boolean;
  sourceRef?: string | null;
}

export interface RoomMapDetail {
  room: RoomDetailInfo;
  desks: DeskNode[];
  nearbyAvailableRooms: RoomSummary[];
  resolvedShiftCode?: ShiftCode;
  previewNextShift?: boolean;
  viewOnly?: boolean;
  contextualGuidance?: ContextualLandmarkGuidance | null;
  hasCamera?: boolean;
}

export interface RoomCameraOverlayDto {
  deskId: number;
  deskCode: string;
  monitored: boolean;
  visionStatus: VisionDeskStatus;
  effectiveStatus: DeskStatus;
  provenance: DeskStatusProvenance;
  confidence: number | null;
  observedAt: string | null;
  polygon: Array<[number, number]>;
}

export interface RoomCameraInfoResponse {
  roomCode: string;
  cameraCode: string;
  hasCamera: boolean;
  sourceKind: VisionSourceKind;
  isDemo: boolean;
  enabled: boolean;
  healthStatus: VisionCameraHealthStatus;
  blurEnforced: boolean;
  noticeTextVi: string;
  noticeTextEn: string;
  noticeTextJa: string;
  streamUrl: string;
  loopEpochAt: string;
  loopDurationMs: number;
  serverNow: string;
  overlays: RoomCameraOverlayDto[];
}

export interface AdminCameraToggleRequest {
  enabled: boolean;
  reason?: string;
}

export interface AdminCameraToggleResponse {
  roomCode: string;
  cameraCode: string;
  enabled: boolean;
  healthStatus: VisionCameraHealthStatus;
  updatedAt: string;
}

export interface FloorMapResponse {
  buildingCode: string;
  floorNumber: number;
  resolvedShiftCode: ShiftCode;
  previewNextShift: boolean;
  rooms: RoomMapDetail[];
  viewOnly?: boolean;
  floorMeta?: BuildingFloorSummaryDto | null;
  contextualGuidance?: ContextualLandmarkGuidance | null;
}

export interface DeskCheckInRequest {
  studentCode?: string;
  shiftCode?: string;
  portCount?: number;
}

export interface DeskLeaveRequest {
  studentCode?: string;
  sessionId?: number;
}

export interface DeskReportRequest {
  studentCode?: string;
  reportedStatus: ReportedDeskStatus;
  note?: string;
}

export interface DeskSessionResponse {
  sessionId: number;
  deskId: number;
  deskCode: string;
  roomCode: string;
  status: DeskSessionStatus;
  checkedInAt: string;
  autoResetAt: string;
  endedAt?: string | null;
}

export interface CounterSpec {
  wattage: number;
  ports: string;
  cablesIncluded: string | boolean;
  roundPinAdapterAvailable: boolean;
  gaming180wAdvisory: string;
}

export interface SuggestedAlternative {
  counterId: number;
  counterCode: string;
  buildingCode: string;
  floorNumber: number;
  availableBatteries: number;
  availableExtensionCords: number;
}

export interface CounterSummary {
  id: number;
  code: string;
  buildingCode: string;
  floorNumber: number;
  locationNoteVi: string;
  locationNoteEn: string;
  locationNoteJa: string;
  availableBatteries: number;
  totalBatteries: number;
  availableExtensionCords: number;
  totalExtensionCords: number;
  spec: CounterSpec;
  nearestAvailableCounter: SuggestedAlternative | null;
}

export interface LendingPolicyResponse {
  allowedDurationsMinutes: number[];
  defaultDurationMinutes: number;
  maxLoanDurationMinutes: number;
  extensionWindowMinutes: number;
  loanReminderMinutes: number;
}

export interface HoldRequest {
  counterId: number;
  studentCode?: string;
  needExtensionCord: boolean;
  laptopBatteryPercent?: number;
  requestedLoanMinutes?: number;
}

export interface HoldResponse {
  holdId: number;
  pickupCode: string;
  qrPayload: string;
  counterCode: string;
  status: HoldStatus;
  needExtensionCord: boolean;
  requestedLoanMinutes?: number;
  heldAt: string;
  expiresAt: string;
}

export interface LoanResponse {
  loanId: number;
  studentCode: string;
  counterCode: string;
  batterySerial: string;
  batteryChargePercent: number;
  hasExtensionCord: boolean;
  requestedLoanMinutes?: number;
  status: LoanStatus;
  checkedOutAt: string;
  dueAt: string;
  returnedAt?: string | null;
  extensionCount: number;
  maxExtensions: number;
  conditionNote?: string | null;
}

export interface LendingStatusResponse {
  activeHold: HoldResponse | null;
  activeLoan: LoanResponse | null;
  history: LoanResponse[];
}

export interface LoanExtendRequest {
  studentCode?: string;
  extendMinutes: number;
}

export interface StaffCheckoutRequest {
  studentCodeOrQr: string;
  counterId: number;
  holdId?: number;
  needExtensionCord?: boolean;
  requestedLoanMinutes?: number;
}

export type BatteryUnitStatus = "AVAILABLE" | "LOANED" | "CHARGING" | "MAINTENANCE" | "DAMAGED";
export type ReturnedUnitStatus = "CHARGING" | "AVAILABLE" | "DAMAGED";

export interface StaffReturnRequest {
  counterId: number;
  conditionNote?: string;
  returnedUnitStatus?: ReturnedUnitStatus;
  returnedChargePercent?: number;
}

export interface StaffSwapRequest {
  counterId: number;
  returnedUnitStatus?: ReturnedUnitStatus;
  returnedChargePercent?: number;
}

export interface StaffHoldView {
  holdId: number;
  counterId: number;
  counterCode: string;
  studentCode: string;
  pickupCode: string;
  qrPayload: string;
  needExtensionCord: boolean;
  laptopBatteryPercent: number | null;
  requestedLoanMinutes?: number;
  status: HoldStatus;
  heldAt: string;
  expiresAt: string;
}

export interface StaffLoanLookupView {
  loanId: number;
  studentCode: string;
  counterId: number;
  counterCode: string;
  batterySerial: string;
  status: LoanStatus;
  checkedOutAt: string;
  dueAt: string;
  hasExtensionCord: boolean;
}

export interface BatteryUnitDto {
  id: number;
  serialCode: string;
  chargePercent: number;
  status: BatteryUnitStatus;
}

export interface StaffLendingSettingsView {
  allowWalkInUnregisteredCheckout: boolean;
  maxRestockDelta: number;
  maxLoanDurationMinutes?: number;
  loanReminderMinutes?: number;
  extensionWindowMinutes?: number;
}

export interface AdminLendingSettingsView {
  allowWalkInUnregisteredCheckout: boolean;
  maxRestockDelta: number;
  maxLoanDurationMinutes?: number;
  loanReminderMinutes?: number;
  extensionWindowMinutes?: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface AdminLendingSettingsPatchRequest {
  allowWalkInUnregisteredCheckout?: boolean;
  maxLoanDurationMinutes?: number;
  loanReminderMinutes?: number;
  extensionWindowMinutes?: number;
}

export interface StaffRestockRequest {
  addedBatteries?: number;
  addedExtensionCords?: number;
}

export interface StaffLoansQueryParams {
  counterId?: number;
  status?: LoanStatus;
  studentCode?: string;
}

export interface AdminOverviewResponse {
  totalBuildings: number;
  enabledBuildings: number;
  currentShiftCode: string;
  totalDesks: number;
  desksWithOutlets: number;
  totalOutletPorts: number;
  freeOutletPorts: number;
  maintenanceDesksCount: number;
  activeDeskSessions: number;
  activeHolds: number;
  activeLoans: number;
  overdueLoans: number;
  openReportsCount: number;
  totalBatteries: number;
  availableBatteries: number;
  totalExtensionCords: number;
  availableExtensionCords: number;
  counters: CounterSummary[];
}

export interface AdminBuildingView {
  id: number;
  code: string;
  nameVi: string;
  nameEn: string;
  nameJa: string;
  zone: string;
  powerLinkEnabled: boolean;
  floors: number;
  totalDesks: number;
  freePorts: number;
  totalPorts: number;
  nearbyCountersCount: number;
  architecturalCues: string;
  architecturalCueKeys: string[];
}

export interface AdminBuildingsResponse {
  buildings: AdminBuildingView[];
}

export interface AdminBuildingPatchRequest {
  powerLinkEnabled?: boolean;
  nameVi?: string;
  nameEn?: string;
  nameJa?: string;
  architecturalCues?: string;
}

export interface AdminUserView {
  id: number;
  username: string;
  role: UserRole;
  displayName: string;
  studentCode: string | null;
  avatarUrl?: string | null;
  counterId: number | null;
  counterCode: string | null;
  enabled: boolean;
  createdAt: string;
}

export interface AdminUsersResponse {
  users: AdminUserView[];
}

export interface AdminUserCreateRequest {
  username: string;
  password: string;
  role: string;
  displayName: string;
  studentCode?: string;
  counterId?: number;
  counterCode?: string;
  enabled?: boolean;
}

export interface AdminUserPatchRequest {
  password?: string;
  role?: string;
  displayName?: string;
  studentCode?: string;
  counterId?: number;
  counterCode?: string;
  enabled?: boolean;
}

export interface AdminReportView {
  id: number;
  deskId: number;
  deskCode: string;
  roomCode: string;
  buildingCode: string;
  studentCode: string;
  reportedStatus: ReportedDeskStatus;
  currentDeskStatus: DeskStatus;
  deskHasOutlet: boolean;
  note: string | null;
  status: ReportTriageStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
}

export interface AdminReportsResponse {
  reports: AdminReportView[];
}

export interface AdminReportPatchRequest {
  status: ReportTriageStatus;
  deskStatusAction?: DeskStatusAction;
  resolutionNote?: string;
}

export interface ValidationViolation {
  field: string;
  message: string;
}

export interface ProblemDetail {
  type?: string;
  title?: string;
  status: number;
  detail?: string;
  instance?: string;
  code?: string;
  timestamp?: string;
  suggestedAlternatives?: SuggestedAlternative[];
  violations?: ValidationViolation[];
}

export type AiRole = "ANONYMOUS" | "ROLE_STUDENT" | "ROLE_STAFF" | "ROLE_ADMIN";

export interface AiHealthProviderSummary {
  configuredKeys: number;
  healthyKeys: number;
  cooldownKeys?: number;
  deadKeys?: number;
  activeKeys?: number;
  totalKeys?: number;
  vendor?: string;
  model?: string;
}

export interface AiHealthResponse {
  status: "UP" | "DOWN";
  service: string;
  db?: string;
  backend?: string;
  providers?: Record<string, AiHealthProviderSummary>;
  timestamp?: string;
}

export interface AiChatContext {
  currentRoute?: string;
  buildingCode?: string;
  roomCode?: string;
}

export interface AiChatRequest {
  message: string;
  conversationId?: string;
  language?: SupportedLocale;
  stream?: boolean;
  context?: AiChatContext;
}

export interface AiPendingAction {
  actionId: string;
  conversationId?: string;
  tool: string;
  summary: string;
  params: Record<string, unknown>;
  riskLevel?: string;
  status?: string;
  requiresConfirm?: boolean;
  expiresAt?: string;
}

export interface AiLink {
  label: string;
  to: string;
}

export interface AiUsageMetadata {
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
}

export interface AiHoldQrCard {
  type: "HOLD_QR";
  holdId: number;
  pickupCode: string;
  counterCode: string;
  counterName: string;
  status: HoldStatus;
  needExtensionCord?: boolean;
  requestedLoanMinutes?: number;
  heldAt?: string | null;
  expiresAt?: string | null;
}

export interface AiLoanTimerCard {
  type: "LOAN_TIMER";
  loanId: number;
  counterCode: string;
  counterName: string;
  batterySerial?: string | null;
  batteryChargePercent?: number | null;
  hasExtensionCord?: boolean;
  status: LoanStatus;
  checkedOutAt?: string | null;
  dueAt?: string | null;
  extensionCount?: number;
  maxExtensions?: number;
}

export type AiRichCard = AiHoldQrCard | AiLoanTimerCard;

export interface AiChatResponse {
  conversationId: string;
  role: AiRole;
  reply: string;
  toolsUsed: string[];
  pendingAction: AiPendingAction | null;
  stateChanged: string[];
  links: AiLink[];
  cards?: AiRichCard[];
  usage: AiUsageMetadata;
}

export type AiSseEventType = "meta" | "status" | "delta" | "action" | "done" | "error";

export interface AiSseEvent {
  event: string;
  data: unknown;
  rawData: string;
}

export interface AiHistoryMessage {
  id?: number;
  role: string;
  content: string;
  createdAt?: string;
  toolsUsed?: string[];
  pendingAction?: AiPendingAction | null;
  stateChanged?: string[];
  links?: AiLink[];
  cards?: AiRichCard[];
  provider?: string | null;
  model?: string | null;
  promptTokens?: number;
  completionTokens?: number;
  latencyMs?: number;
}

export interface AiConversationSummary {
  conversationId: string;
  role?: string;
  title?: string;
  messageCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface AiHistoryResponse {
  conversationId: string;
  conversations?: AiConversationSummary[];
  conversation?: AiConversationSummary | null;
  messages: AiHistoryMessage[];
}

export interface AiActionConfirmResponse {
  executed: boolean;
  tool: string;
  result: Record<string, unknown>;
  message: string;
  stateChanged: string[];
  links?: AiLink[];
  cards?: AiRichCard[];
}

export interface AiAdminConfig {
  guestChatEnabled: boolean;
  studentAutoToolsEnabled: boolean;
  rtkCompressionEnabled: boolean;
  rateLimitRpmAnonymous: number;
  rateLimitRpmStudent: number;
  rateLimitRpmStaff: number;
  customSystemNotes: string | null;
  primaryProvider: string;
  groqModel: string;
  groqFallbackModel: string;
  openrouterModel: string;
  openrouterFallbackModel: string;
  orcarouterModel: string;
  orcarouterFallbackModel: string;
  temperature: number;
  maxTokens: number;
  maxToolSteps?: number;
  reasoningEffort: string;
  updatedBy?: string | null;
  updatedAt?: string;
}

export interface AiRouterKeyStatus {
  provider: string;
  keyMask: string;
  active: boolean;
  cooldownRemainingSec: number;
  usageCount: number;
  rateLimitCount: number;
  isDead: boolean;
}

export interface AiRouterStatusResponse {
  primaryProvider: string;
  providers: Record<string, AiHealthProviderSummary>;
  keys: AiRouterKeyStatus[];
  rtkCompression: {
    enabled: boolean;
    totalCompressions: number;
    totalCharsSaved: number;
  };
}

export type AiUsageRange = "24h" | "7d" | "30d";

export interface AiUsageAnalyticsResponse {
  range: string;
  summary: {
    totalRequests: number;
    totalTokens: number;
    promptTokens: number;
    completionTokens: number;
    avgLatencyMs: number;
    errorCount: number;
  };
  timeSeries: Array<{
    bucket: string;
    requests: number;
    tokens: number;
  }>;
  byProviderModel: Array<{
    provider: string;
    model: string;
    requests: number;
    totalTokens: number;
  }>;
  byRole: Array<{
    role: string;
    requests: number;
    totalTokens: number;
  }>;
  recentLogs: Array<{
    id: number;
    username: string;
    role: string;
    provider: string;
    model: string;
    totalTokens: number;
    latencyMs: number;
    status: string;
    createdAt: string;
  }>;
}

