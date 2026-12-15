import type { LanguageCode, TranslationDictionary } from '../../i18n/types';

export interface SpatialExtraCopy {
  readonly zoneLabels: Readonly<Record<string, string>>;
  readonly level2: {
    readonly floorsHeading: string;
    readonly countersHeading: string;
    readonly roomsHeading: string;
    readonly noCountersOnFloor: string;
    readonly noRoomsOnFloor: string;
    readonly batteriesRatio: (avail: number, total: number) => string;
    readonly cordsRatio: (avail: number, total: number) => string;
    readonly floorBadgeActive: string;
    readonly enterFloorHint: string;
    readonly roomCountBadge: (count: number) => string;
  };
  readonly level3: {
    readonly podiumLabel: string;
    readonly chalkboardLabel: string;
    readonly windowWallLabel: string;
    readonly powerWallLabel: string;
    readonly centerZoneLabel: string;
    readonly bookshelfLabel: string;
    readonly groupPodLabel: string;
    readonly podiumBoardLabel: string;
    readonly librarianZoneLabel: string;
    readonly entranceDoorLabel: string;
    readonly corridorPowerWallLabel: string;
    readonly windowWallLandmarkLabel: string;
    readonly userActiveBadge: string;
    readonly filteredOutBadge: string;
    readonly filterMatchSummary: (matched: number, total: number) => string;
    readonly tieredHint: string;
    readonly deskAria: (
      deskCode: string,
      statusLabel: string,
      zoneLabel: string,
      freePorts: number,
      totalPorts: number,
      isFilteredOut?: boolean,
    ) => string;
  };
  readonly controls: {
    readonly viewModeGroupAria: string;
    readonly cameraGroupAria: string;
    readonly breadcrumbAria: string;
    readonly retry3d: string;
    readonly webglDisabledReason: string;
    readonly keyboardHint: string;
    readonly zoomModifierHint: string;
    readonly campusQuickSelectLabel: string;
    readonly buildingQuickSelectLabel: string;
    readonly roomQuickSelectLabel: string;
    readonly matchedRoomBanner: (canonicalCode: string) => string;
  };
  readonly loadingStage: string;
}

const SPATIAL_COPY: Record<LanguageCode, SpatialExtraCopy> = {
  vi: {
    zoneLabels: {
      TA_QUANG_BUU_AXIS: 'Trục thư viện Tạ Quang Bửu',
      WEST_LECTURE: 'Cụm giảng đường phía Tây (D4–D6–D8)',
      CENTRAL_NORTH: 'Cụm hành chính & Hội trường phía Bắc',
      EAST_LECTURE: 'Cụm giảng đường phía Đông (D3–D5)',
      SOUTHEAST_LECTURE: 'Cụm giảng đường Đông Nam',
      SOUTHEAST_CORNER: 'Cụm tự học Đông Nam',
      NORTHEAST: 'Cụm công nghệ Đông Bắc',
      SOUTHWEST: 'Cụm giảng đường Tây Nam',
    },
    level2: {
      floorsHeading: 'Mặt cắt các tầng tòa nhà',
      countersHeading: 'Quầy mượn pin 100W tại tòa',
      roomsHeading: 'Phòng học & Tự học theo tầng',
      noCountersOnFloor: 'Không có quầy pin trên tầng đang chọn.',
      noRoomsOnFloor: 'Chưa có phòng khảo sát ổ điện trên tầng này.',
      batteriesRatio: (avail, total) => `Pin 100W: ${avail}/${total}`,
      cordsRatio: (avail, total) => `Dây nối: ${avail}/${total}`,
      floorBadgeActive: 'Đang chọn',
      enterFloorHint: 'Chạm tầng để xem mặt bằng tầng',
      roomCountBadge: (count) => `${count} phòng`,
    },
    level3: {
      podiumLabel: 'Bục giảng',
      chalkboardLabel: 'Bảng viết',
      windowWallLabel: 'Vách cửa sổ (Có ổ điện)',
      powerWallLabel: 'Tường biên (Có ổ điện)',
      centerZoneLabel: 'Dãy giữa (Không có ổ điện)',
      bookshelfLabel: 'Kệ tài liệu tham khảo',
      groupPodLabel: 'Cụm bàn học nhóm',
      podiumBoardLabel: 'BỤC GIẢNG / BẢNG',
      librarianZoneLabel: 'KHU THỦ THƯ',
      entranceDoorLabel: 'CỬA RA VÀO',
      corridorPowerWallLabel: 'TƯỜNG HÀNH LANG (ĐƯỜNG ĐIỆN ÂM TƯỜNG)',
      windowWallLandmarkLabel: 'TƯỜNG CỬA SỔ',
      userActiveBadge: 'Vị trí của bạn',
      filteredOutBadge: 'Không khớp lọc',
      filterMatchSummary: (matched, total) =>
        `Khớp bộ lọc: ${matched}/${total} bàn (bàn không khớp được làm mờ để giữ vị trí trong phòng)`,
      tieredHint: 'Bậc thang giảng đường tăng cao dần về phía cuối phòng',
      deskAria: (deskCode, statusLabel, zoneLabel, freePorts, totalPorts, isFilteredOut) =>
        `Bàn ${deskCode}, trạng thái ${statusLabel}, khu vực ${zoneLabel}, ${freePorts} trên ${totalPorts} cổng trống${
          isFilteredOut ? ', Không khớp lọc' : ''
        }`,
    },
    controls: {
      viewModeGroupAria: 'Chuyển chế độ hiển thị bản đồ không gian',
      cameraGroupAria: 'Điều khiển góc nhìn và thu phóng',
      breadcrumbAria: 'Đường dẫn cấp độ bản đồ',
      retry3d: 'Thử lại chế độ 3D',
      webglDisabledReason: 'Trình duyệt không hỗ trợ WebGL nên nút 3D đang tắt',
      keyboardHint: 'Phím tắt: Tab di chuyển · Enter/Space chọn · Escape quay lại cấp trước',
      zoomModifierHint: 'Giữ Ctrl + cuộn chuột để thu phóng',
      campusQuickSelectLabel: 'Chọn nhanh 14 tòa nhà Bách khoa',
      buildingQuickSelectLabel: 'Chọn tầng và phòng học bằng bàn phím',
      roomQuickSelectLabel: 'Chọn bàn học và ổ cắm trong phòng bằng bàn phím',
      matchedRoomBanner: (canonicalCode) => `Mã phòng đã nhận diện: ${canonicalCode}`,
    },
    loadingStage: 'Đang tải khung cảnh 3D khuôn viên Bách khoa Hà Nội...',
  },
  en: {
    zoneLabels: {
      TA_QUANG_BUU_AXIS: 'Ta Quang Buu Library Axis',
      WEST_LECTURE: 'West Lecture Cluster (D4-D6-D8)',
      CENTRAL_NORTH: 'Central North Administration & Hall',
      EAST_LECTURE: 'East Lecture Cluster (D3-D5)',
      SOUTHEAST_LECTURE: 'Southeast Lecture Cluster',
      SOUTHEAST_CORNER: 'Southeast Self-Study Zone',
      NORTHEAST: 'Northeast Tech Complex',
      SOUTHWEST: 'Southwest Lecture Wing',
    },
    level2: {
      floorsHeading: 'Building Floor Cutaway',
      countersHeading: '100W Lending Counters',
      roomsHeading: 'Rooms on Selected Floor',
      noCountersOnFloor: 'No 100W lending counter on this floor.',
      noRoomsOnFloor: 'No surveyed outlet rooms on this floor.',
      batteriesRatio: (avail, total) => `100W Banks: ${avail}/${total}`,
      cordsRatio: (avail, total) => `Cords: ${avail}/${total}`,
      floorBadgeActive: 'Selected',
      enterFloorHint: 'Select a floor to open floor plan',
      roomCountBadge: (count) => `${count} rooms`,
    },
    level3: {
      podiumLabel: 'Lecture Podium',
      chalkboardLabel: 'Chalkboard',
      windowWallLabel: 'Window Perimeter (Powered)',
      powerWallLabel: 'Wall Perimeter (Powered)',
      centerZoneLabel: 'Center Rows (No Outlet)',
      bookshelfLabel: 'Library Stacks',
      groupPodLabel: 'Collaborative Pod',
      podiumBoardLabel: 'LECTURE PODIUM / BOARD',
      librarianZoneLabel: 'LIBRARIAN DESK',
      entranceDoorLabel: 'ENTRANCE DOOR',
      corridorPowerWallLabel: 'CORRIDOR WALL (CONCEALED POWER LINE)',
      windowWallLandmarkLabel: 'WINDOW WALL',
      userActiveBadge: 'Your Desk',
      filteredOutBadge: 'Filtered out',
      filterMatchSummary: (matched, total) =>
        `Filter match: ${matched}/${total} desks (non-matching desks dimmed in place)`,
      tieredHint: 'Tiered seating steps upward toward the rear rows',
      deskAria: (deskCode, statusLabel, zoneLabel, freePorts, totalPorts, isFilteredOut) =>
        `Desk ${deskCode}, status ${statusLabel}, ${zoneLabel}, ${freePorts} of ${totalPorts} ports free${
          isFilteredOut ? ', Filtered out' : ''
        }`,
    },
    controls: {
      viewModeGroupAria: 'Switch spatial map render mode',
      cameraGroupAria: 'Camera zoom and reset controls',
      breadcrumbAria: 'Spatial drill-down breadcrumb',
      retry3d: 'Retry 3D View',
      webglDisabledReason: '3D mode unavailable because WebGL is disabled on this browser',
      keyboardHint: 'Keyboard: Tab to navigate · Enter/Space to select · Escape to step back',
      zoomModifierHint: 'Hold Ctrl + scroll to zoom',
      campusQuickSelectLabel: 'Quick select across 14 HUST buildings',
      buildingQuickSelectLabel: 'Keyboard floor and room selector',
      roomQuickSelectLabel: 'Keyboard desk and outlet selector',
      matchedRoomBanner: (canonicalCode) => `Matched room code: ${canonicalCode}`,
    },
    loadingStage: 'Loading interactive 3D HUST campus scene...',
  },
  ja: {
    zoneLabels: {
      TA_QUANG_BUU_AXIS: 'タクアンブー図書館軸',
      WEST_LECTURE: '西側講義棟エリア (D4–D6–D8)',
      CENTRAL_NORTH: '北側本部・講堂エリア',
      EAST_LECTURE: '東側講義棟エリア (D3–D5)',
      SOUTHEAST_LECTURE: '南東講義棟エリア',
      SOUTHEAST_CORNER: '南東自習エリア',
      NORTHEAST: '北東スマート棟エリア',
      SOUTHWEST: '南西講義棟エリア',
    },
    level2: {
      floorsHeading: '建物フロア断面図',
      countersHeading: '館内 100W 貸出窓口',
      roomsHeading: '選択フロアの教室一覧',
      noCountersOnFloor: 'この階に 100W 貸出窓口はありません。',
      noRoomsOnFloor: 'この階には電源調査済みの教室がありません。',
      batteriesRatio: (avail, total) => `100W本体: ${avail}/${total}`,
      cordsRatio: (avail, total) => `延長コード: ${avail}/${total}`,
      floorBadgeActive: '選択中',
      enterFloorHint: '階を選択してフロア図を開く',
      roomCountBadge: (count) => `${count}教室`,
    },
    level3: {
      podiumLabel: '教壇',
      chalkboardLabel: '黒板・スクリーン',
      windowWallLabel: '窓際列（電源あり）',
      powerWallLabel: '壁際列（電源あり）',
      centerZoneLabel: '中央列（電源なし）',
      bookshelfLabel: '書架エリア',
      groupPodLabel: 'グループ学習卓',
      podiumBoardLabel: '教壇・黒板',
      librarianZoneLabel: '司書カウンター',
      entranceDoorLabel: '出入口',
      corridorPowerWallLabel: '廊下側壁（壁内配線）',
      windowWallLandmarkLabel: '窓側壁',
      userActiveBadge: '着席中',
      filteredOutBadge: '条件外',
      filterMatchSummary: (matched, total) =>
        `条件一致: ${matched}/${total}席（一致しない席は位置保持のため減光表示）`,
      tieredHint: '後列に向かって段階的に高くなる講義室構造',
      deskAria: (deskCode, statusLabel, zoneLabel, freePorts, totalPorts, isFilteredOut) =>
        `座席 ${deskCode}、状態 ${statusLabel}、エリア ${zoneLabel}、空きポート ${freePorts}/${totalPorts}${
          isFilteredOut ? '、条件外' : ''
        }`,
    },
    controls: {
      viewModeGroupAria: '空間マップ表示モード切替',
      cameraGroupAria: 'カメラ拡大・縮小・リセット操作',
      breadcrumbAria: '空間マップ階層ナビゲーション',
      retry3d: '3D表示を再試行',
      webglDisabledReason: 'WebGL が無効なため 3D モードは選択できません',
      keyboardHint: 'キーボード: Tab で移動 · Enter/Space で選択 · Escape で前の階層へ戻る',
      zoomModifierHint: 'Ctrl + スクロールで拡大縮小',
      campusQuickSelectLabel: 'HUST 14棟クイック選択',
      buildingQuickSelectLabel: 'フロア・教室キーボード選択',
      roomQuickSelectLabel: '座席・電源キーボード選択',
      matchedRoomBanner: (canonicalCode) => `認識された教室コード: ${canonicalCode}`,
    },
    loadingStage: 'ハノイ工科大学 3D キャンパスを読み込み中...',
  },
};

export function getSpatialCopy(language: LanguageCode): SpatialExtraCopy {
  return SPATIAL_COPY[language];
}

export function resolveBuildingZoneLabel(
  language: LanguageCode,
  t: TranslationDictionary,
  zone: string,
): string {
  const extra = SPATIAL_COPY[language].zoneLabels[zone];
  if (extra) {
    return extra;
  }
  const fromGlobal = t.campus.buildingZones[zone];
  if (fromGlobal) {
    return fromGlobal;
  }
  return zone;
}
