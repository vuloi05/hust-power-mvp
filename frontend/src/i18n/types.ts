import type { ProblemCode } from '../api/problemDetail';
import type {
  AiRole,
  BatteryUnitStatus,
  BuildingZone,
  DeskStatus,
  DeskStatusAction,
  DeskZone,
  LoanStatus,
  NoiseLevel,
  OutletType,
  ReportTriageStatus,
  ResolvedOrSyntheticShiftCode,
  RoomProfile,
  UserRole,
} from '../api/types';
import type { IconName, LegendStatus } from '../components/Icon';
import type { SpatialLevel, SpatialViewMode } from '../features/spatial/contracts';

export const SUPPORTED_LANGUAGES = ['vi', 'en', 'ja'] as const;
export type LanguageCode = (typeof SUPPORTED_LANGUAGES)[number];
export type ThemeMode = 'light' | 'dark';

export interface TypographySampleItem {
  readonly id: string;
  readonly meta: string;
  readonly text: string;
  readonly className: string;
}

export interface LegendItemCopy {
  readonly status: LegendStatus;
  readonly swatchClass: string;
  readonly label: string;
  readonly description: string;
}

export interface OnboardingStepCopy {
  readonly stepNumber: 1 | 2 | 3;
  readonly title: string;
  readonly summary: string;
  readonly actionHint: string;
}

export type CampusBuildingCode =
  | 'D9'
  | 'TC'
  | 'D4'
  | 'TQB'
  | 'C1'
  | 'C2'
  | 'C7'
  | 'D3'
  | 'D3-5'
  | 'D5'
  | 'D6'
  | 'D7'
  | 'D8'
  | 'B1';

export interface TranslationDictionary {
  // --- Round 1 preserved keys (required by App.tsx & App.test.tsx) ---
  readonly appName: string;
  readonly campusTag: string;
  readonly themeToggleAria: (theme: ThemeMode) => string;
  readonly checkConnection: string;
  readonly checkingConnection: string;
  readonly retryConnection: string;
  readonly healthSectionTitle: string;
  readonly healthEndpointTag: string;
  readonly healthLoading: string;
  readonly healthStatusUp: string;
  readonly healthStatusDown: string;
  readonly healthServiceLabel: string;
  readonly healthDbEngineLabel: string;
  readonly healthDbVersionLabel: string;
  readonly healthTimestampLabel: string;
  readonly healthErrorTitle: string;
  readonly healthErrorBody: string;
  readonly healthErrorCodePrefix: string;
  readonly typographySectionTitle: string;
  readonly typographyNote: string;
  readonly typographySamples: readonly TypographySampleItem[];
  readonly iconSectionTitle: string;
  readonly iconSectionNote: string;
  readonly iconLabels: Record<IconName, string>;
  readonly legendSectionTitle: string;
  readonly legendSectionNote: string;
  readonly legendItems: readonly LegendItemCopy[];
  readonly footerScope: string;
  readonly footerTokens: string;

  // --- M3 Trilingual UI Copy ---
  readonly localeMeta: {
    readonly code: LanguageCode;
    readonly shortLabel: string;
    readonly nativeName: string;
    readonly switcherLabel: string;
  };
  readonly common: {
    readonly loading: string;
    readonly retry: string;
    readonly refresh: string;
    readonly close: string;
    readonly cancel: string;
    readonly confirm: string;
    readonly back: string;
    readonly next: string;
    readonly skip: string;
    readonly reset: string;
    readonly clear: string;
    readonly search: string;
    readonly activeBadge: string;
    readonly inactiveBadge: string;
    readonly minutesUnit: string;
    readonly secondsUnit: string;
    readonly metersUnit: string;
    readonly portsUnit: string;
    readonly seatsUnit: string;
    readonly floorsUnit: string;
    readonly walkMinutes: (minutes: number) => string;
    readonly lastUpdated: (timeText: string) => string;
  };
  readonly nav: {
    readonly skipToMain: string;
    readonly workspaceSubtitle: string;
    readonly tabOutletMap: string;
    readonly tabLending: string;
    readonly tabStaffTerminal: string;
    readonly tabAdmin: string;
    readonly signOut: string;
    readonly openMenu: string;
    readonly guestUtilities: string;
    readonly themeSwitchLabel: string;
    readonly accountMenuLabel: string;
    readonly accountMenuProfileHeading: string;
    readonly onlineStatusLabel: string;
    readonly onlineStatusOnline: string;
    readonly onlineStatusReconnecting: string;
    readonly onlineStatusOffline: string;
    readonly onlineStatusServerUnavailable: string;
    readonly onlineStatusChecking: string;
    readonly onlineStatusBannerOffline: string;
    readonly onlineStatusBannerReconnecting: string;
    readonly onlineStatusBannerUnavailable: string;
    readonly openGuide: string;
    readonly openLegend: string;
    readonly menuProfile: string;
    readonly menuChangePassword: string;
    readonly menuSetupPassword: string;
    readonly menuSignIn: string;
    readonly guestAccountLabel: string;
    readonly guestAccountHint: string;
    readonly tabOutletActiveStatus: string;
    readonly tabLendingActiveStatus: string;
    readonly tabLendingUrgentStatus: string;
    readonly roleLabels: Record<UserRole, string>;
    readonly compactExpandBar: string;
    readonly compactCollapseBar: string;
  };
  readonly campus: {
    readonly campusTitle: string;
    readonly campusStatsSummary: string;
    readonly activeBuildingBadge: string;
    readonly contextualBuildingBadge: string;
    readonly streets: {
      readonly daiCoViet: string;
      readonly giaiPhong: string;
      readonly tranDaiNghia: string;
      readonly taQuangBuu: string;
      readonly leThanhNghi: string;
    };
    readonly gates: {
      readonly parabolGate: string;
      readonly parabolNote: string;
      readonly mainGate1: string;
      readonly tdnGate: string;
    };
    readonly landmarks: {
      readonly c1Plaza: string;
      readonly hoTien: string;
      readonly hustStadium: string;
    };
    readonly buildingZones: Record<string, string> & Partial<Record<BuildingZone, string>>;
    readonly buildingTaglines: Record<CampusBuildingCode, string>;
    readonly buildingCueLabels: Record<string, string>;
  };
  readonly roomProfiles: Record<RoomProfile, { readonly label: string; readonly hint: string }>;
  readonly shifts: {
    readonly sectionLabel: string;
    readonly selectShiftAria: string;
    readonly currentPeriodBadge: string;
    readonly betweenShiftsLabel: string;
    readonly previewBanner: (nextShiftName: string) => string;
    readonly timeWindow: (start: string, end: string) => string;
    readonly autoResetNotice: (time: string) => string;
    readonly names: Record<ResolvedOrSyntheticShiftCode, string>;
  };
  readonly spatial: {
    readonly levels: Record<SpatialLevel, string>;
    readonly viewModes: Record<SpatialViewMode, string>;
    readonly controls: {
      readonly resetView: string;
      readonly zoomIn: string;
      readonly zoomOut: string;
      readonly backToCampus: string;
      readonly backToBuilding: string;
      readonly floorSelectLabel: string;
      readonly floorOption: (floor: number) => string;
      readonly floorChipLabel: (floor: number) => string;
      readonly expandStage: string;
      readonly collapseStage: string;
      readonly expandStage2d: string;
      readonly collapseStage2d: string;
    };
    readonly fallback: {
      readonly webglUnavailableNotice: string;
      readonly webglContextLostNotice: string;
      readonly webglErrorNotice: string;
      readonly reducedMotionNotice: string;
    };
    readonly contextualCard: {
      readonly expansionNotice: string;
      readonly jumpNearestButton: (buildingCode: string, distanceMeters?: number) => string;
      readonly normalizedMatchBanner: (rawQuery: string, canonicalCode: string) => string;
    };
    readonly buildingSummaryPorts: (ports: number, desks: number) => string;
    readonly blueprint: {
      readonly campusSchematicTitle: string;
      readonly compassNorth: string;
      readonly activeBadge: string;
      readonly referenceBadge: string;
      readonly freePortsBadge: (count: number) => string;
      readonly buildingCutawayTitle: string;
      readonly roofCrownLabel: string;
      readonly groundPlinthLabel: string;
      readonly stairCoreLabel: string;
      readonly counterFloorTag: string;
      readonly lectureFloorTag: string;
      readonly plugStripAria: string;
      readonly plugFreeTooltip: string;
      readonly plugOccupiedTooltip: string;
      readonly plugMineTooltip: string;
      readonly plugFaultTooltip: string;
      readonly noOutletTag: string;
      readonly maintenanceTag: string;
      readonly portsRatioFree: (free: number, total: number) => string;
      readonly portsRatioFull: (total: number) => string;
      readonly legendActiveDesk: string;
      readonly counterJumpAria: (
        counterCode: string,
        availableBatteries: number,
        totalBatteries: number,
      ) => string;
      readonly floorPlanHeading: (buildingCode: string, floorNumber: number) => string;
      readonly floorRoomsSummary: (roomCount: number, freePorts: number, totalPorts: number) => string;
      readonly floorPlanEmpty: string;
      readonly floorPlanLoading: string;
      readonly floorPlanError: string;
      readonly floorPlanRoomsListAria: string;
      readonly floorPlanOpenRoomHint: string;
      readonly floorRoomAria: (
        code: string,
        profile: string,
        free: number,
        total: number,
        noise: string,
      ) => string;
    };
  };
  readonly onboarding: {
    readonly title: string;
    readonly subtitle: string;
    readonly stepCounter: (current: number, total: number) => string;
    readonly steps: readonly [OnboardingStepCopy, OnboardingStepCopy, OnboardingStepCopy];
    readonly finishButton: string;
    readonly reopenButton: string;
  };
  readonly outletMap: {
    readonly filtersTitle: string;
    readonly filtersToggle: (count: number) => string;
    readonly buildingFilterLabel: string;
    readonly allBuildingsOption: string;
    readonly onlyAvailableLabel: string;
    readonly minFreePortsLabel: string;
    readonly minFreePortsAny: string;
    readonly minFreePortsAtLeast: (count: 1 | 2 | 3) => string;
    readonly outletTypeLabel: string;
    readonly allOutletTypesOption: string;
    readonly outletTypes: Record<OutletType, string>;
    readonly roomSearchLabel: string;
    readonly roomSearchPlaceholder: string;
    readonly roomsHeading: (count: number) => string;
    readonly roomCapacityMeta: (seats: number, freePorts: number, totalPorts: number) => string;
    readonly nearWindowBadge: string;
    readonly noiseLevels: Record<NoiseLevel, string>;
    readonly deskZones: Record<DeskZone, string>;
    readonly deskStatuses: Record<DeskStatus, string>;
    readonly deskInspectorTitle: string;
    readonly activeHolderLabel: string;
    readonly deskPortsFree: (free: number, total: number) => string;
    readonly extensionRecommendedBadge: string;
    readonly checkInPortCountLabel: string;
    readonly checkInButton: string;
    readonly checkingInButton: string;
    readonly checkInClosedOutsideWindows: string;
    readonly leaveDeskButton: string;
    readonly leavingDeskButton: string;
    readonly pinnedBarTitle: (deskCode: string, roomCode: string) => string;
    readonly pinnedBarAutoReset: (timeText: string) => string;
    readonly pinnedBarMobileDesk: (deskCode: string, roomCode: string) => string;
    readonly pinnedBarMobileCountdown: (timeText: string) => string;
    readonly closeInspectorBackdrop: string;
    readonly crowdReportToggle: string;
    readonly crowdReportTitle: string;
    readonly crowdReportStatusLabel: string;
    readonly crowdReportNoteLabel: string;
    readonly crowdReportNotePlaceholder: string;
    readonly crowdReportSubmit: string;
    readonly crowdReportSuccess: string;
    readonly nearbyRoomsTitle: string;
    readonly emptyRoomsTitle: string;
    readonly emptyRoomsBody: string;
    readonly emptyDesksFilterBody: string;
    readonly roomFullTitle: (roomCode: string) => string;
    readonly roomFullCrossSellBody: (buildingCode: string) => string;
    readonly roomFullBorrowPowerBankCta: string;
    readonly portsBreakdownTitle: string;
    readonly portSlotLabel: (index: number) => string;
    readonly portStatusYouPluggedIn: string;
    readonly hardwareSpecSummary: (summaryText: string) => string;
    readonly noPortsHardwareNote: string;
    readonly switchDeskNotice: (oldDeskCode: string, oldRoomCode: string) => string;
    readonly switchDeskButton: string;
    readonly switchingDeskButton: string;
    readonly switchDeskSuccess: (oldDesk: string, newDesk: string, newRoom: string) => string;
    readonly switchDeskCheckInFailedAfterLeave: (oldDesk: string) => string;
    readonly selectRoomPrompt: string;
    readonly selectDeskPrompt: string;
    readonly roomSearchSuggestionsAria: string;
    readonly roomSearchCodeOnlyHint: string;
    readonly guestCheckInPrompt: string;
    readonly guestReportPrompt: string;
    readonly estimatedBadge: string;
    readonly estimatedNote: string;
  };
  readonly lending: {
    readonly title: string;
    readonly subtitle: string;
    readonly countersEmpty: string;
    readonly stockBatteries: (avail: number, total: number) => string;
    readonly stockCords: (avail: number, total: number) => string;
    readonly counterOutOfStockBadge: string;
    readonly counterAvailableBadge: string;
    readonly hardwareSpecTitle: string;
    readonly wattageLabel: (watts: number) => string;
    readonly portsLabel: string;
    readonly builtInCableLabel: string;
    readonly roundPinSupported: string;
    readonly roundPinUnavailable: string;
    readonly gaming180wTitle: string;
    readonly gaming180wBody: string;
    readonly emergencyLowBatteryLabel: string;
    readonly laptopBatteryPercentLabel: string;
    readonly laptopBatteryPercentPlaceholder: string;
    readonly needExtensionCordLabel: string;
    readonly quickHoldButton: string;
    readonly holdingButton: string;
    readonly holdCardTitle: string;
    readonly pickupCodeLabel: string;
    readonly qrCaption: string;
    readonly qrAlt: (pickupCode: string) => string;
    readonly holdCountdownLabel: (mmss: string) => string;
    readonly cancelHoldButton: string;
    readonly holdExpiredNotice: string;
    readonly nearestAlternativePrompt: (counterCode: string, availBatteries: number) => string;
    readonly switchCounterButton: (counterCode: string) => string;
    readonly activeLoanTitle: string;
    readonly loanStatuses: Record<LoanStatus, string>;
    readonly batterySerialLabel: string;
    readonly batteryChargeLabel: (percent: number) => string;
    readonly extensionCordIncluded: string;
    readonly loanCountdownLabel: (hhmmss: string) => string;
    readonly expiringSoonBanner: (
      minutesLeft: number,
      canExtendNow?: boolean,
      extensionWindowMinutes?: number,
    ) => string;
    readonly expiringSoonBadge: string;
    readonly pinnedLoanTitle: (counterCode: string, batterySerial: string) => string;
    readonly pinnedHoldTitle: (counterCode: string, pickupCode: string) => string;
    readonly pinnedJumpToLending: string;
    readonly overdueBanner: string;
    readonly extend30Button: string;
    readonly extend60Button: string;
    readonly extensionsQuota: (used: number, max: number) => string;
    readonly loanHistoryTitle: string;
    readonly loanHistoryEmpty: string;
    readonly counterClickToHoldHint: string;
    readonly counterLockedOutOfStockHint: string;
    readonly counterNearestStaticInfo: (counterCode: string, availBatteries: number) => string;
    readonly modalTitle: (counterCode: string) => string;
    readonly modalGuestTitle: string;
    readonly modalGuestBody: (counterCode: string) => string;
    readonly modalGuestCta: string;
    readonly modalActiveLimitTitle: string;
    readonly modalActiveHoldSummary: (counterCode: string, pickupCode: string) => string;
    readonly modalActiveLoanSummary: (counterCode: string, batterySerial: string) => string;
    readonly durationLabel: string;
    readonly durationOption: (minutes: number) => string;
    readonly durationCapHint: (maxMinutes: number) => string;
    readonly requestedDurationBadge: (minutes: number) => string;
    readonly extendWindowLockedHint: (windowMinutes: number) => string;
    readonly viewQrButton: string;
    readonly saveQrButton: string;
    readonly savingQrButton: string;
    readonly qrModalTitle: string;
    readonly qrCounterLabel: string;
    readonly qrBrightnessHint: string;
    readonly qrExpiryCanvasNotice: (formattedTime: string) => string;
    readonly qrExpiryCanvasReminder: string;
    readonly qrExportSuccess: (filename: string) => string;
    readonly qrExportError: string;
    readonly qrCloseDialogAria: string;
    readonly sseToastCheckedOut: (batterySerial: string, counterCode: string) => string;
    readonly sseToastHoldExpired: (counterCode: string) => string;
    readonly sseToastHoldCancelled: (counterCode: string) => string;
    readonly sseToastLoanReturned: (counterCode: string) => string;
    readonly sseToastLoanSwapped: (batterySerial: string, counterCode: string) => string;
    readonly sseToastLoanExtended: (counterCode: string) => string;
    readonly sseSupersededMessage: string;
    readonly sseReconnectButton: string;
    readonly sseSupersededRegionAria: string;
  };
  readonly staff: {
    readonly title: string;
    readonly subtitle: string;
    readonly loginTitle: string;
    readonly usernameLabel: string;
    readonly passwordLabel: string;
    readonly loginButton: string;
    readonly logoutButton: string;
    readonly sessionBadge: (counterCode: string) => string;
    readonly quickTerminalTitle: string;
    readonly counterSelectLabel: string;
    readonly studentOrQrLabel: string;
    readonly studentOrQrPlaceholder: string;
    readonly holdIdLabel: string;
    readonly checkoutButton: string;
    readonly lookupTitle: string;
    readonly loanIdLabel: string;
    readonly conditionNoteLabel: string;
    readonly returnButton: string;
    readonly swapButton: string;
    readonly restockTitle: string;
    readonly addBatteriesLabel: string;
    readonly addCordsLabel: string;
    readonly restockButton: string;
    readonly activeLoansListTitle: string;
    readonly loadingCounterLoans: string;
    readonly emptyCounterLoans: string;
    readonly lookupFallbackNotice: string;
    readonly actionSuccessCheckout: (loanId: number, batterySerial: string) => string;
    readonly actionSuccessReturn: (loanId: number) => string;
    readonly actionSuccessSwap: (loanId: number, newSerial: string) => string;
    readonly actionSuccessRestock: (counterCode: string) => string;
    readonly scanQrCheckoutButton: string;
    readonly uploadQrImageButton: string;
    readonly scanQrReturnButton: string;
    readonly assignedCounterLocked: (code: string) => string;
    readonly pendingHoldsHeading: string;
    readonly pendingHoldsEmpty: string;
    readonly pendingHoldMeta: (studentCode: string, expiresAt: string) => string;
    readonly checkoutHoldAction: string;
    readonly returnUnitStatusLabel: string;
    readonly swapUnitStatusLabel: string;
    readonly returnedChargeLabel: string;
    readonly unitStatusCharging: string;
    readonly unitStatusDamaged: string;
    readonly unitStatusAvailable: string;
    readonly unitsInventoryHeading: string;
    readonly unitsInventoryEmpty: string;
    readonly unitMarkAvailable: string;
    readonly unitMarkCharging: string;
    readonly unitMarkDamaged: string;
    readonly unitStatuses: Record<BatteryUnitStatus, string>;
    readonly unitUpdatedSuccess: (serial: string, status: string) => string;
    readonly restockCapHint: (maxDelta: number) => string;
    readonly walkInPolicyEnabled: string;
    readonly walkInPolicyDisabled: string;
    readonly qrModalCheckoutTitle: string;
    readonly qrModalReturnTitle: string;
    readonly qrModalSubtitle: string;
    readonly qrCameraScanning: string;
    readonly qrCameraUnavailable: string;
    readonly qrCameraDenied: string;
    readonly qrCameraSwitchButton: string;
    readonly qrDecodeFailed: string;
    readonly qrScanPreviewHold: (pickupCode: string, studentCode: string) => string;
    readonly qrScanPreviewLegacyHold: (pickupCode: string) => string;
    readonly qrScanPreviewStudent: (studentCode: string) => string;
    readonly qrScanPreviewRaw: (raw: string) => string;
    readonly returnLookupLabel: string;
    readonly returnLookupPlaceholder: string;
    readonly returnLookupRequiresStudentBoundQr: string;
    readonly returnLookupButton: string;
    readonly returnLookupSearching: string;
    readonly matchedLoanBannerTitle: string;
    readonly noActiveLoanForStudent: (target: string) => string;
    readonly restockZeroDeltaNotice: string;
    readonly requestedDurationLabel: string;
    readonly requestedDurationDefaultOption: (minutes: number) => string;
    readonly requestedDurationMeta: (minutes: number) => string;
    readonly cancelHoldAction: string;
    readonly actionSuccessCancelHold: (pickupCode: string) => string;
    readonly checkoutConfirmTitle: string;
    readonly checkoutConfirmSubtitle: string;
    readonly checkoutConfirmStudentLabel: string;
    readonly checkoutConfirmStudentCodeLabel: string;
    readonly checkoutConfirmHoldLabel: string;
    readonly checkoutConfirmWalkInBadge: string;
    readonly checkoutConfirmUnregisteredFallback: string;
    readonly checkoutConfirmCounterLabel: string;
    readonly checkoutConfirmBatteryLabel: string;
    readonly checkoutConfirmBatteryStockMeta: (avail: number, total: number, chargePercent: number) => string;
    readonly checkoutConfirmDurationLabel: string;
    readonly checkoutConfirmExpectedDueLabel: string;
    readonly checkoutConfirmCordLabel: string;
    readonly checkoutConfirmCordIncluded: string;
    readonly checkoutConfirmCordNotIncluded: string;
    readonly checkoutConfirmSubmit: string;
    readonly checkoutConfirmSubmitting: string;
    readonly checkoutConfirmCancel: string;
  };
  readonly student: {
    readonly identityBarLabel: string;
    readonly inputLabel: string;
    readonly inputPlaceholder: string;
    readonly validationHint: string;
    readonly invalidCodeError: string;
    readonly connectButton: string;
    readonly disconnectButton: string;
    readonly activeStudentBadge: (studentCode: string) => string;
    readonly sessionTokenActive: string;
    readonly demoPresetsLabel: string;
    readonly requiredNotice: string;
  };
  readonly auth: {
    readonly pageTitle: string;
    readonly pageSubtitle: string;
    readonly tabSignIn: string;
    readonly tabRegister: string;
    readonly registerTitle: string;
    readonly registerSubtitle: string;
    readonly usernameLabel: string;
    readonly usernamePlaceholder: string;
    readonly displayNameLabel: string;
    readonly displayNamePlaceholder: string;
    readonly studentCodeLabel: string;
    readonly studentCodePlaceholder: string;
    readonly studentCodeHint: string;
    readonly emailLabel: string;
    readonly emailRequiredLabel: string;
    readonly emailPlaceholder: string;
    readonly passwordLabel: string;
    readonly confirmPasswordLabel: string;
    readonly showPassword: string;
    readonly hidePassword: string;
    readonly signInButton: string;
    readonly signingInButton: string;
    readonly registerButton: string;
    readonly registeringButton: string;
    readonly setupPasswordTitle: string;
    readonly setupPasswordSubtitle: string;
    readonly setupPasswordAccountLabel: string;
    readonly setupPasswordNewLabel: string;
    readonly setupPasswordConfirmLabel: string;
    readonly setupPasswordSubmit: string;
    readonly setupPasswordSaving: string;
    readonly validationDisplayNameRequired: string;
    readonly validationIdentifierRequired: string;
    readonly validationStudentCodeInvalid: string;
    readonly validationStudentCodeHust: string;
    readonly validationEmailInvalid: string;
    readonly validationEmailDomainInvalid: string;
    readonly validationPasswordLength: string;
    readonly validationPasswordMismatch: string;
    readonly loadingSession: string;
    readonly verifyEmailPendingTitle: string;
    readonly verifyEmailUniformPendingMessage: string;
    readonly verifyEmailPendingBody: (emailMasked: string, expiresInHours: number) => string;
    readonly verifyEmailResendButton: string;
    readonly verifyEmailResendingButton: string;
    readonly verifyEmailResentNotice: string;
    readonly verifyEmailSandboxTitle: string;
    readonly verifyEmailSandboxLink: string;
    readonly verifyEmailPageTitle: string;
    readonly verifyEmailPageSubtitle: string;
    readonly verifyEmailConfirmButton: string;
    readonly verifyEmailVerifying: string;
    readonly verifyEmailSuccessTitle: string;
    readonly verifyEmailSuccessBody: string;
    readonly verifyEmailInvalidToken: string;
    readonly verifyEmailUseDifferentAccount: string;
    readonly emailNotVerifiedBanner: string;
    readonly forgotPasswordLink: string;
    readonly forgotTitle: string;
    readonly forgotSubtitle: string;
    readonly forgotIdentifierLabel: string;
    readonly forgotIdentifierPlaceholder: string;
    readonly forgotSubmitButton: string;
    readonly forgotSendingButton: string;
    readonly forgotUniformSentMessage: (minutes: number) => string;
    readonly forgotResendButton: string;
    readonly forgotResendingButton: string;
    readonly forgotResentNotice: string;
    readonly forgotChangeAccountButton: string;
    readonly forgotSandboxTitle: string;
    readonly forgotSandboxHint: (minutes: number) => string;
    readonly forgotSandboxFillButton: string;
    readonly forgotSandboxCopyButton: string;
    readonly forgotSandboxCopiedButton: string;
    readonly resetTargetAccountLabel: string;
    readonly resetCodeLabel: string;
    readonly resetCodePlaceholder: string;
    readonly resetNewPasswordLabel: string;
    readonly resetConfirmPasswordLabel: string;
    readonly resetSubmitButton: string;
    readonly resetSubmittingButton: string;
    readonly resetSuccessTitle: string;
    readonly resetSuccessMessage: string;
    readonly backToSignIn: string;
    readonly validationForgotIdentifierRequired: string;
    readonly validationResetCodeRequired: string;
  };
  readonly errors: {
    readonly forbiddenTitle: string;
    readonly forbiddenBody: string;
    readonly notFoundTitle: string;
    readonly notFoundBody: string;
    readonly returnHomeButton: string;
    readonly returnLoginButton: string;
  };
  readonly admin: {
    readonly title: string;
    readonly subtitle: string;
    readonly tabs: {
      readonly overview: string;
      readonly buildings: string;
      readonly users: string;
      readonly reports: string;
      readonly ai: string;
    };
    readonly overview: {
      readonly activeBuildingsKpi: string;
      readonly freePortsKpi: string;
      readonly activeSessionsKpi: string;
      readonly batteriesKpi: string;
      readonly cordsKpi: string;
      readonly holdsLoansKpi: string;
      readonly openReportsKpi: string;
      readonly maintenanceDesksKpi: string;
      readonly currentShiftLabel: string;
      readonly countersHeading: string;
      readonly counterCodeCol: string;
      readonly counterLocationCol: string;
      readonly batteriesCol: string;
      readonly cordsCol: string;
      readonly reviewReportsCta: string;
      readonly desksWithOutletsMeta: (withOutlets: number, total: number) => string;
      readonly lendingPolicyHeading: string;
      readonly walkInToggleLabel: string;
      readonly walkInSaveSuccess: string;
      readonly maxRestockCapNote: (maxDelta: number) => string;
    };
    readonly buildings: {
      readonly heading: string;
      readonly codeCol: string;
      readonly nameCol: string;
      readonly zoneCol: string;
      readonly portsCol: string;
      readonly statusCol: string;
      readonly actionsCol: string;
      readonly enableToggle: string;
      readonly disableToggle: string;
      readonly editButton: string;
      readonly saveButton: string;
      readonly nameViLabel: string;
      readonly nameEnLabel: string;
      readonly nameJaLabel: string;
      readonly cuesLabel: string;
      readonly validationNamesRequired: string;
      readonly emptyMessage: string;
      readonly updateSuccess: (code: string) => string;
    };
    readonly users: {
      readonly heading: string;
      readonly openCreateButton: string;
      readonly createTitle: string;
      readonly usernameLabel: string;
      readonly passwordLabel: string;
      readonly newPasswordLabel: string;
      readonly roleLabel: string;
      readonly displayNameLabel: string;
      readonly studentCodeLabel: string;
      readonly counterLabel: string;
      readonly enabledLabel: string;
      readonly createButton: string;
      readonly editButton: string;
      readonly saveButton: string;
      readonly enableAction: string;
      readonly disableAction: string;
      readonly disabledBadge: string;
      readonly enabledBadge: string;
      readonly selfProtectHint: string;
      readonly createdAtCol: string;
      readonly emptyMessage: string;
      readonly createSuccess: (username: string) => string;
      readonly updateSuccess: (username: string) => string;
      readonly validationUsername: string;
      readonly validationPassword: string;
      readonly validationDisplayName: string;
      readonly validationStudentCode: string;
    };
    readonly reports: {
      readonly heading: string;
      readonly filterAll: string;
      readonly filterStatuses: Record<ReportTriageStatus, string>;
      readonly deskActions: Record<DeskStatusAction, string>;
      readonly deskLocationLabel: (roomCode: string, deskCode: string, buildingCode: string) => string;
      readonly reporterLabel: (studentCode: string) => string;
      readonly reportedAsLabel: string;
      readonly currentDeskLabel: string;
      readonly noOutletInvariantNote: string;
      readonly triageStatusLabel: string;
      readonly deskActionLabel: string;
      readonly resolutionNoteLabel: string;
      readonly resolutionNotePlaceholder: string;
      readonly resolveButton: string;
      readonly emptyMessage: string;
      readonly resolvedMeta: (by: string, at: string) => string;
      readonly triageSuccess: (id: number) => string;
    };
    readonly ai: {
      readonly heading: string;
      readonly subtitle: string;
      readonly configSectionTitle: string;
      readonly routerSectionTitle: string;
      readonly usageSectionTitle: string;
      readonly updatedByLabel: string;
      readonly updatedAtLabel: string;
      readonly neverUpdatedLabel: string;
      readonly primaryProviderLabel: string;
      readonly reasoningEffortLabel: string;
      readonly groqModelLabel: string;
      readonly groqFallbackModelLabel: string;
      readonly openrouterModelLabel: string;
      readonly openrouterFallbackModelLabel: string;
      readonly orcarouterModelLabel: string;
      readonly orcarouterFallbackModelLabel: string;
      readonly temperatureLabel: string;
      readonly maxTokensLabel: string;
      readonly maxToolStepsLabel: string;
      readonly rateLimitAnonLabel: string;
      readonly rateLimitStudentLabel: string;
      readonly rateLimitStaffLabel: string;
      readonly guestChatEnabledLabel: string;
      readonly studentAutoToolsEnabledLabel: string;
      readonly rtkCompressionEnabledLabel: string;
      readonly customSystemNotesLabel: string;
      readonly customSystemNotesPlaceholder: string;
      readonly saveConfigButton: string;
      readonly savingConfigButton: string;
      readonly saveSuccess: string;
      readonly validationModelRequired: string;
      readonly validationNumberRange: (field: string, min: number, max: number) => string;
      readonly routerOnlineBadge: string;
      readonly routerDegradedBadge: string;
      readonly totalRoutedLabel: string;
      readonly totalFailoversLabel: string;
      readonly rtkStatusLabel: string;
      readonly rtkCompressionsLabel: string;
      readonly rtkCharsSavedLabel: string;
      readonly rtkTokensSavedLabel: string;
      readonly rtkEnabledBadge: string;
      readonly rtkDisabledBadge: string;
      readonly providerVendorCol: string;
      readonly providerModelCol: string;
      readonly providerKeysCol: string;
      readonly providerRequestsCol: string;
      readonly keyProviderCol: string;
      readonly keyMaskCol: string;
      readonly keyStatusCol: string;
      readonly keyUsageCol: string;
      readonly keyRateLimitCol: string;
      readonly keyCooldownCol: string;
      readonly keyStatusActive: string;
      readonly keyStatusCooldown: string;
      readonly keyStatusDead: string;
      readonly rangeLabels: {
        readonly '24h': string;
        readonly '7d': string;
        readonly '30d': string;
      };
      readonly kpiTotalRequests: string;
      readonly kpiTotalTokens: string;
      readonly kpiPromptCompletion: (prompt: number, completion: number) => string;
      readonly kpiAvgLatency: string;
      readonly kpiErrors: string;
      readonly chartTitle: string;
      readonly chartAriaLabel: (range: string) => string;
      readonly chartEmptyNotice: string;
      readonly chartTokensLegend: string;
      readonly chartRequestsLegend: string;
      readonly byProviderTitle: string;
      readonly byRoleTitle: string;
      readonly recentLogsTitle: string;
      readonly noBreakdownData: string;
      readonly noLogsData: string;
      readonly colProvider: string;
      readonly colModel: string;
      readonly colRequests: string;
      readonly colTokens: string;
      readonly colRole: string;
      readonly colTime: string;
      readonly colUser: string;
      readonly colLatency: string;
      readonly colStatus: string;
      readonly logStatuses: {
        readonly SUCCESS: string;
        readonly FAILOVER: string;
        readonly RATE_LIMITED: string;
        readonly ERROR: string;
      };
    };
  };
  readonly ai: {
    readonly launcherLabel: string;
    readonly launcherShort: string;
    readonly headerTitle: string;
    readonly drawerTitle: string;
    readonly drawerSubtitle: string;
    readonly closeDrawerAria: string;
    readonly roleLabel: string;
    readonly roleBadges: {
      readonly ANONYMOUS: string;
      readonly ROLE_STUDENT: string;
      readonly ROLE_STAFF: string;
      readonly ROLE_ADMIN: string;
    };
    readonly shortRoleBadges: Record<AiRole, string>;
    readonly roleCapabilities: {
      readonly ANONYMOUS: string;
      readonly ROLE_STUDENT: string;
      readonly ROLE_STAFF: string;
      readonly ROLE_ADMIN: string;
    };
    readonly newConversationButton: string;
    readonly historySelectLabel: string;
    readonly historyNewOption: string;
    readonly historyEmpty: string;
    readonly loadingHistory: string;
    readonly emptyTitle: string;
    readonly emptyBody: string;
    readonly welcomeGreeting: (displayName: string, role: AiRole) => string;
    readonly suggestionsTitle: string;
    readonly suggestions: {
      readonly ANONYMOUS: readonly [string, string, string];
      readonly ROLE_STUDENT: readonly [string, string, string];
      readonly ROLE_STAFF: readonly [string, string, string];
      readonly ROLE_ADMIN: readonly [string, string, string];
    };
    readonly inputLabel: string;
    readonly inputPlaceholder: string;
    readonly sendButton: string;
    readonly sendingButton: string;
    readonly stopButton: string;
    readonly streamingLabel: string;
    readonly toolStatusPrefix: string;
    readonly toolsUsedLabel: string;
    readonly actionCardTitle: string;
    readonly actionConfirmButton: string;
    readonly actionConfirmingButton: string;
    readonly actionCancelButton: string;
    readonly actionStatusLabels: {
      readonly PENDING: string;
      readonly EXECUTING: string;
      readonly EXECUTED: string;
      readonly CANCELLED: string;
      readonly FAILED: string;
      readonly EXPIRED: string;
    };
    readonly actionExpiresAt: (timeText: string) => string;
    readonly signInCta: string;
    readonly guestPromptHint: string;
    readonly authSecretMismatchDiagnostic: string;
    readonly roleUserLabel: string;
    readonly roleAssistantLabel: string;
    readonly roleToolLabel: string;
  };
  readonly splash: {
    readonly regionAria: string;
    readonly subtitle: string;
  };
  readonly profile: {
    readonly title: string;
    readonly subtitle: string;
    readonly avatarSectionTitle: string;
    readonly avatarAlt: (displayName: string) => string;
    readonly avatarFallbackAlt: string;
    readonly uploadAvatarButton: string;
    readonly uploadingAvatarButton: string;
    readonly removeAvatarButton: string;
    readonly removingAvatarButton: string;
    readonly avatarUnavailableNotice: string;
    readonly avatarHint: string;
    readonly cropTitle: string;
    readonly cropZoomLabel: string;
    readonly cropConfirmButton: string;
    readonly cropCancelButton: string;
    readonly cropInvalidType: string;
    readonly cropFileTooLarge: string;
    readonly cropProcessingError: string;
    readonly displayNameLabel: string;
    readonly displayNamePlaceholder: string;
    readonly displayNameErrorLength: string;
    readonly emailLabel: string;
    readonly usernameLabel: string;
    readonly studentCodeLabel: string;
    readonly roleLabel: string;
    readonly counterLabel: string;
    readonly authProviderLabel: string;
    readonly readOnlyFieldHint: string;
    readonly saveButton: string;
    readonly savingButton: string;
    readonly saveSuccess: string;
    readonly avatarUploadSuccess: string;
    readonly avatarDeleteSuccess: string;
    readonly notAssignedValue: string;
  };
  readonly changePassword: {
    readonly title: string;
    readonly subtitle: string;
    readonly currentPasswordLabel: string;
    readonly newPasswordLabel: string;
    readonly confirmPasswordLabel: string;
    readonly showPassword: string;
    readonly hidePassword: string;
    readonly strengthLabel: string;
    readonly strengthWeak: string;
    readonly strengthFair: string;
    readonly strengthStrong: string;
    readonly policyHintsTitle: string;
    readonly policyHintMinLength: string;
    readonly policyHintNotSame: string;
    readonly policyHintAvoidCommon: string;
    readonly validationCurrentRequired: string;
    readonly validationNewLength: string;
    readonly validationSameAsCurrent: string;
    readonly validationMismatch: string;
    readonly submitButton: string;
    readonly submittingButton: string;
    readonly successMessage: string;
    readonly passwordSetupNotice: string;
    readonly passwordSetupCta: string;
  };
  readonly problemCodes: Record<ProblemCode, string> & {
    readonly rateLimitRetryAfter: (seconds: number) => string;
    readonly validationFieldCount: (count: number) => string;
  };
}
