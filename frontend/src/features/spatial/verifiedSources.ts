import type { LanguageCode } from '../../i18n/types';

export const VERIFIED_SOURCE_IDS = [
  'S1',
  'S2',
  'S3',
  'S4',
  'S5',
  'S6',
  'S7',
  'S8',
  'S9',
  'S10',
  'S11',
  'S12',
  'S13',
] as const;

export type VerifiedSourceId = (typeof VERIFIED_SOURCE_IDS)[number];

export interface VerifiedSourceEntry {
  readonly id: VerifiedSourceId;
  readonly yearStart: number;
  readonly yearEnd: number;
  readonly yearLabel: string;
  readonly labelVi: string;
  readonly labelEn: string;
  readonly labelJa: string;
}

/**
 * Single source of truth for HUST verified public reference groups (S1..S13).
 * Publication/verification years must match docs/research/ROUND27_BUILDINGS_SOURCES.md Section 1
 * and remain completely link-free (zero URLs or external anchors).
 */
export const VERIFIED_SOURCE_CATALOG: Readonly<Record<VerifiedSourceId, VerifiedSourceEntry>> = {
  S1: {
    id: 'S1',
    yearStart: 2019,
    yearEnd: 2019,
    yearLabel: '2019',
    labelVi: 'Bảng kiểm kê phòng học & giảng đường HUST (Ban Đảm bảo chất lượng)',
    labelEn: 'HUST Official Classroom & Lecture Hall Inventory (Quality Assurance)',
    labelJa: 'HUST 教室・講義室公式集計表（品質保証部）',
  },
  S2: {
    id: 'S2',
    yearStart: 2016,
    yearEnd: 2016,
    yearLabel: '2016',
    labelVi: 'Lịch thi giữa kỳ Viện Điện tử - Viễn thông HUST',
    labelEn: 'HUST School of Electronics & Telecommunications Midterm Exam Schedule',
    labelJa: 'HUST 電子通信学部 中間試験時間割',
  },
  S3: {
    id: 'S3',
    yearStart: 2026,
    yearEnd: 2026,
    yearLabel: '2026',
    labelVi: 'Danh bạ các Ban, Phòng & Trung tâm chức năng HUST',
    labelEn: 'HUST Directory of Functional Departments & Centers',
    labelJa: 'HUST 事務部門・センター公式一覧',
  },
  S4: {
    id: 'S4',
    yearStart: 2026,
    yearEnd: 2026,
    yearLabel: '2026',
    labelVi: 'Cổng thông tin Ban CTSV, Ban Đào tạo & Văn phòng Đại học HUST',
    labelEn: 'HUST Student Affairs, Academic Affairs & University Office Portals',
    labelJa: 'HUST 学生部・教務部・大学事務局公式情報',
  },
  S5: {
    id: 'S5',
    yearStart: 2026,
    yearEnd: 2026,
    yearLabel: '2026',
    labelVi: 'Danh mục các tổ chức đoàn thể HUST tại nhà C2',
    labelEn: 'HUST Student Unions & Organizations Directory (Building C2)',
    labelJa: 'HUST 学生団体・組合公式案内（C2棟）',
  },
  S6: {
    id: 'S6',
    yearStart: 2026,
    yearEnd: 2026,
    yearLabel: '2026',
    labelVi: 'Danh bạ văn phòng các Trường và Khoa đào tạo HUST',
    labelEn: 'HUST Schools & Faculties Office Directory',
    labelJa: 'HUST 各学部・スクール事務室公式一覧',
  },
  S7: {
    id: 'S7',
    yearStart: 2026,
    yearEnd: 2026,
    yearLabel: '2026',
    labelVi: 'Danh sách các Viện và Trung tâm nghiên cứu HUST',
    labelEn: 'HUST Research Institutes & Centers Directory',
    labelJa: 'HUST 研究所・研究センター公式一覧',
  },
  S8: {
    id: 'S8',
    yearStart: 2020,
    yearEnd: 2025,
    yearLabel: '2020\u20132025',
    labelVi: 'Cổng thông tin Trường CNTT & Truyền thông (SoICT) HUST',
    labelEn: 'HUST School of Information & Communication Technology (SoICT) Portal',
    labelJa: 'HUST 情報通信技術学部（SoICT）公式ポータル',
  },
  S9: {
    id: 'S9',
    yearStart: 2024,
    yearEnd: 2026,
    yearLabel: '2024\u20132026',
    labelVi: 'Cổng liên hệ các đơn vị SEEE, SME & Khoa Ngoại ngữ (SOFL) tại C7',
    labelEn: 'HUST SEEE, SME & SOFL Unit Contact Portals (Building C7)',
    labelJa: 'HUST SEEE・SME・外国語学部（SOFL）公式連絡先（C7棟）',
  },
  S10: {
    id: 'S10',
    yearStart: 2023,
    yearEnd: 2023,
    yearLabel: '2023',
    labelVi: 'Hồ sơ công trình dự án SAHEP tòa nhà C7',
    labelEn: 'HUST SAHEP Building C7 Project Completion Record',
    labelJa: 'HUST SAHEP C7スマート棟 竣工公式記録',
  },
  S11: {
    id: 'S11',
    yearStart: 2026,
    yearEnd: 2026,
    yearLabel: '2026',
    labelVi: 'Dữ liệu hình học khuôn viên HUST trên OpenStreetMap (ODbL)',
    labelEn: 'OpenStreetMap HUST Campus Geometry & Levels Dataset (ODbL)',
    labelJa: 'OpenStreetMap HUST キャンパス形状・階数データ（ODbL）',
  },
  S12: {
    id: 'S12',
    yearStart: 2026,
    yearEnd: 2026,
    yearLabel: '2026',
    labelVi: 'Phân bổ tầng & phòng tự học Thư viện Tạ Quang Bửu',
    labelEn: 'Ta Quang Buu Library Floor Allocation & Study Rooms Directory',
    labelJa: 'タクアンブー図書館 フロア構成・自習室案内',
  },
  S13: {
    id: 'S13',
    yearStart: 2026,
    yearEnd: 2026,
    yearLabel: '2026',
    labelVi: 'Thông tin công khai về di dời Cổng Parabol HUST',
    labelEn: 'Public News Record on HUST Parabol Gate Relocation',
    labelJa: 'HUST パラボラ正門移設に関する公開報道記録',
  },
};

/**
 * Per-building verified source union for the 10 contextual buildings,
 * used as fallback on empty/unverified floors (0 rooms) such as D5 F3, C1 F4, and C7 F1/4/5/7/8.
 */
export const BUILDING_VERIFIED_SOURCES: Readonly<Record<string, readonly VerifiedSourceId[]>> = {
  C1: ['S1', 'S3', 'S4'],
  C2: ['S5'],
  C7: ['S6', 'S8', 'S9'],
  D3: ['S1', 'S6'],
  'D3-5': ['S1', 'S2'],
  D5: ['S1'],
  D6: ['S1', 'S2'],
  D7: ['S1', 'S8'],
  D8: ['S1', 'S6'],
  B1: ['S1', 'S6', 'S8'],
};

const SOURCE_ORDER_INDEX: Readonly<Record<VerifiedSourceId, number>> = {
  S1: 0,
  S2: 1,
  S3: 2,
  S4: 3,
  S5: 4,
  S6: 5,
  S7: 6,
  S8: 7,
  S9: 8,
  S10: 9,
  S11: 10,
  S12: 11,
  S13: 12,
};

export function isVerifiedSourceId(value: string): value is VerifiedSourceId {
  return Object.prototype.hasOwnProperty.call(VERIFIED_SOURCE_CATALOG, value);
}

function sortCanonicalSourceIds(ids: Iterable<VerifiedSourceId>): readonly VerifiedSourceId[] {
  return Array.from(new Set(ids)).sort(
    (a, b) => SOURCE_ORDER_INDEX[a] - SOURCE_ORDER_INDEX[b],
  );
}

export function parseSourceRefCodes(
  sourceRef: string | null | undefined,
): readonly VerifiedSourceId[] {
  if (!sourceRef) {
    return [];
  }
  const tokens = sourceRef
    .split(/[,;\s]+/)
    .map((token) => token.trim().toUpperCase())
    .filter((token): token is VerifiedSourceId => isVerifiedSourceId(token));

  return sortCanonicalSourceIds(tokens);
}

export function getBuildingFallbackSources(
  buildingCode: string | null | undefined,
): readonly VerifiedSourceId[] {
  if (!buildingCode) {
    return [];
  }
  const normalized = buildingCode.trim().toUpperCase();
  const mapped = BUILDING_VERIFIED_SOURCES[normalized];
  return mapped ? sortCanonicalSourceIds(mapped) : [];
}

export function collectFloorSourceCodes(
  sourceRefs: readonly (string | null | undefined)[],
  fallbackBuildingCode?: string | null,
): readonly VerifiedSourceId[] {
  const collected = new Set<VerifiedSourceId>();
  for (const ref of sourceRefs) {
    for (const code of parseSourceRefCodes(ref)) {
      collected.add(code);
    }
  }
  if (collected.size > 0) {
    return sortCanonicalSourceIds(collected);
  }
  return getBuildingFallbackSources(fallbackBuildingCode);
}

export function formatSourceYearRange(codes: readonly VerifiedSourceId[]): string | null {
  if (codes.length === 0) {
    return null;
  }
  let minYear = Number.POSITIVE_INFINITY;
  let maxYear = Number.NEGATIVE_INFINITY;

  for (const code of codes) {
    const entry = VERIFIED_SOURCE_CATALOG[code];
    if (entry.yearStart < minYear) {
      minYear = entry.yearStart;
    }
    if (entry.yearEnd > maxYear) {
      maxYear = entry.yearEnd;
    }
  }

  if (!Number.isFinite(minYear) || !Number.isFinite(maxYear)) {
    return null;
  }
  return minYear === maxYear ? String(minYear) : `${minYear}\u2013${maxYear}`;
}

export function getVerifiedSourceLabel(
  entry: VerifiedSourceEntry,
  language: LanguageCode,
): string {
  if (language === 'vi') {
    return entry.labelVi;
  }
  if (language === 'ja') {
    return entry.labelJa;
  }
  return entry.labelEn;
}
