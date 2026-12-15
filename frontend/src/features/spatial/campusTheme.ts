import { useEffect, useState } from 'react';
import * as THREE from 'three';

export interface SpatialThemePalette {
  readonly isDark: boolean;
  readonly bgCanvas: THREE.Color;
  readonly bgSurface: THREE.Color;
  readonly bgSubtle: THREE.Color;
  readonly bgGrid: THREE.Color;
  readonly textPrimary: THREE.Color;
  readonly textInverse: THREE.Color;
  readonly borderControl: THREE.Color;
  readonly borderStrong: THREE.Color;
  readonly brandPrimary: THREE.Color;
  readonly brandSubtle: THREE.Color;
  readonly focusRing: THREE.Color;
  readonly outletAvailable: THREE.Color;
  readonly outletInUse: THREE.Color;
  readonly noOutlet: THREE.Color;
  readonly maintenance: THREE.Color;
  readonly powerbankReady: THREE.Color;
}

export interface BuildingArchitecturalPalette {
  readonly wall: THREE.Color;
  readonly glass: THREE.Color;
  readonly trim: THREE.Color;
  readonly stone: THREE.Color;
  readonly parapet: THREE.Color;
  readonly windowEmissive: THREE.Color;
  readonly isGlassTower: boolean;
  readonly isPowerLink: boolean;
}

export interface CampusEnvironmentPalette {
  readonly isDark: boolean;
  readonly urbanGround: THREE.Color;
  readonly urbanBlockLight: THREE.Color;
  readonly urbanBlockMid: THREE.Color;
  readonly urbanRoofCap: THREE.Color;
  readonly urbanRoadRibbon: THREE.Color;
  readonly grassLight: THREE.Color;
  readonly grassMid: THREE.Color;
  readonly grassDark: THREE.Color;
  readonly plazaStone: THREE.Color;
  readonly walkwayStone: THREE.Color;
  readonly plazaBorder: THREE.Color;
  readonly parkingApron: THREE.Color;
  readonly parkingStripe: THREE.Color;
  readonly parkingShedRoof: THREE.Color;
  readonly parkingShedFrame: THREE.Color;
  readonly parkingRack: THREE.Color;
  readonly sportsCourt: THREE.Color;
  readonly sportsTrack: THREE.Color;
  readonly sportsLine: THREE.Color;
  readonly stadiumTurf: THREE.Color;
  readonly stadiumGoalpost: THREE.Color;
  readonly courtEnclosurePost: THREE.Color;
  readonly courtEnclosureRail: THREE.Color;
  readonly courtHoopBackboard: THREE.Color;
  readonly courtHoopRim: THREE.Color;
  readonly asphalt: THREE.Color;
  readonly sidewalk: THREE.Color;
  readonly kerb: THREE.Color;
  readonly kerbRamp: THREE.Color;
  readonly crosswalk: THREE.Color;
  readonly laneMarking: THREE.Color;
  readonly fencePlinth: THREE.Color;
  readonly fenceMetal: THREE.Color;
  readonly fenceCap: THREE.Color;
  readonly gateBoothWall: THREE.Color;
  readonly gateBoothRoof: THREE.Color;
  readonly gateBarrierRed: THREE.Color;
  readonly gateBarrierWhite: THREE.Color;
  readonly bollardBody: THREE.Color;
  readonly bollardReflector: THREE.Color;
  readonly wayfindingPole: THREE.Color;
  readonly wayfindingSign: THREE.Color;
  readonly waterBankLimestone: THREE.Color;
  readonly waterBankInner: THREE.Color;
  readonly waterShallow: THREE.Color;
  readonly waterDeep: THREE.Color;
  readonly treeBroadFoliage: THREE.Color;
  readonly treeAvenueFoliage: THREE.Color;
  readonly treePalmFoliage: THREE.Color;
  readonly treeBark: THREE.Color;
  readonly shrubFoliage: THREE.Color;
  readonly benchWood: THREE.Color;
  readonly benchFrame: THREE.Color;
  readonly lampPost: THREE.Color;
  readonly lampGlow: THREE.Color;
  readonly skyZenith: THREE.Color;
  readonly skyHorizon: THREE.Color;
  readonly fogColor: THREE.Color;
  readonly sunColor: THREE.Color;
  readonly hemiSky: THREE.Color;
  readonly hemiGround: THREE.Color;
}

type RgbTuple = readonly [number, number, number];

interface BuildingPaletteSpec {
  readonly lightWall: RgbTuple;
  readonly lightGlass: RgbTuple;
  readonly lightTrim: RgbTuple;
  readonly darkWall: RgbTuple;
  readonly darkGlass: RgbTuple;
  readonly darkTrim: RgbTuple;
  readonly isGlassTower: boolean;
  readonly isPowerLink: boolean;
}

export function rgbColor(r: number, g: number, b: number): THREE.Color {
  return new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
}

const HEX_COLOR_RE =
  /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_INT_RE =
  /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(?:\d+(?:\.\d+)?|\.\d+)\s*)?\)$/;
const RGB_PCT_RE =
  /^rgba?\(\s*(\d+(?:\.\d+)?|\.\d+)%\s*,\s*(\d+(?:\.\d+)?|\.\d+)%\s*,\s*(\d+(?:\.\d+)?|\.\d+)%\s*(?:,\s*(?:\d+(?:\.\d+)?|\.\d+)\s*)?\)$/;
const HSL_RE =
  /^hsla?\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*(\d+(?:\.\d+)?|\.\d+)%\s*,\s*(\d+(?:\.\d+)?|\.\d+)%\s*(?:,\s*(?:\d+(?:\.\d+)?|\.\d+)\s*)?\)$/;

function tryApplyValidCssColor(color: THREE.Color, rawValue: string): boolean {
  if (HEX_COLOR_RE.test(rawValue)) {
    // Strip alpha nibbles/bytes from 4/8-digit hex because THREE.Color.setStyle warns on them.
    const hexBody = rawValue.slice(1);
    const opaqueHex =
      hexBody.length === 4
        ? `#${hexBody.slice(0, 3)}`
        : hexBody.length === 8
          ? `#${hexBody.slice(0, 6)}`
          : rawValue;
    color.setStyle(opaqueHex, THREE.SRGBColorSpace);
    return true;
  }

  const rgbInt = RGB_INT_RE.exec(rawValue);
  if (rgbInt && rgbInt[1] && rgbInt[2] && rgbInt[3]) {
    color.setRGB(
      Math.min(255, Number.parseInt(rgbInt[1], 10)) / 255,
      Math.min(255, Number.parseInt(rgbInt[2], 10)) / 255,
      Math.min(255, Number.parseInt(rgbInt[3], 10)) / 255,
      THREE.SRGBColorSpace,
    );
    return true;
  }

  const rgbPct = RGB_PCT_RE.exec(rawValue);
  if (rgbPct && rgbPct[1] && rgbPct[2] && rgbPct[3]) {
    color.setRGB(
      Math.min(100, Number.parseFloat(rgbPct[1])) / 100,
      Math.min(100, Number.parseFloat(rgbPct[2])) / 100,
      Math.min(100, Number.parseFloat(rgbPct[3])) / 100,
      THREE.SRGBColorSpace,
    );
    return true;
  }

  const hslMatch = HSL_RE.exec(rawValue);
  if (hslMatch && hslMatch[1] && hslMatch[2] && hslMatch[3]) {
    color.setHSL(
      Number.parseFloat(hslMatch[1]) / 360,
      Math.min(100, Number.parseFloat(hslMatch[2])) / 100,
      Math.min(100, Number.parseFloat(hslMatch[3])) / 100,
      THREE.SRGBColorSpace,
    );
    return true;
  }

  return false;
}

function parseTokenColor(
  styles: CSSStyleDeclaration | null,
  tokenName: string,
  fallbackRgb: RgbTuple,
): THREE.Color {
  const color = new THREE.Color();
  if (styles) {
    const rawValue = styles.getPropertyValue(tokenName).trim();
    if (rawValue && tryApplyValidCssColor(color, rawValue)) {
      return color;
    }
  }
  // Normalized RGB fallback prevents jsdom warnings without embedding raw hex literals in TS.
  color.setRGB(
    fallbackRgb[0] / 255,
    fallbackRgb[1] / 255,
    fallbackRgb[2] / 255,
    THREE.SRGBColorSpace,
  );
  return color;
}

function detectDarkTheme(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

export function readSpatialThemePalette(): SpatialThemePalette {
  const isDark = detectDarkTheme();
  const styles =
    typeof window !== 'undefined' && typeof document !== 'undefined'
      ? window.getComputedStyle(document.documentElement)
      : null;

  if (isDark) {
    return {
      isDark,
      bgCanvas: parseTokenColor(styles, '--pl-bg-canvas', [13, 19, 26]),
      bgSurface: parseTokenColor(styles, '--pl-bg-surface', [21, 30, 41]),
      bgSubtle: parseTokenColor(styles, '--pl-bg-subtle', [30, 41, 56]),
      bgGrid: parseTokenColor(styles, '--pl-bg-grid', [34, 47, 64]),
      textPrimary: parseTokenColor(styles, '--pl-text-primary', [241, 245, 249]),
      textInverse: parseTokenColor(styles, '--pl-text-inverse', [13, 19, 26]),
      borderControl: parseTokenColor(styles, '--pl-border-control', [126, 143, 166]),
      borderStrong: parseTokenColor(styles, '--pl-border-strong', [155, 169, 189]),
      brandPrimary: parseTokenColor(styles, '--pl-brand-primary', [242, 116, 132]),
      brandSubtle: parseTokenColor(styles, '--pl-brand-subtle', [58, 22, 30]),
      focusRing: parseTokenColor(styles, '--pl-focus-ring', [96, 165, 250]),
      outletAvailable: parseTokenColor(styles, '--pl-status-outlet-available-solid', [52, 211, 153]),
      outletInUse: parseTokenColor(styles, '--pl-status-outlet-in-use-solid', [251, 191, 36]),
      noOutlet: parseTokenColor(styles, '--pl-status-no-outlet-solid', [148, 163, 184]),
      maintenance: parseTokenColor(styles, '--pl-status-maintenance-solid', [255, 107, 74]),
      powerbankReady: parseTokenColor(styles, '--pl-status-powerbank-ready-solid', [56, 189, 248]),
    };
  }

  return {
    isDark,
    bgCanvas: parseTokenColor(styles, '--pl-bg-canvas', [246, 247, 249]),
    bgSurface: parseTokenColor(styles, '--pl-bg-surface', [255, 255, 255]),
    bgSubtle: parseTokenColor(styles, '--pl-bg-subtle', [234, 238, 243]),
    bgGrid: parseTokenColor(styles, '--pl-bg-grid', [223, 229, 236]),
    textPrimary: parseTokenColor(styles, '--pl-text-primary', [17, 24, 39]),
    textInverse: parseTokenColor(styles, '--pl-text-inverse', [255, 255, 255]),
    borderControl: parseTokenColor(styles, '--pl-border-control', [100, 114, 132]),
    borderStrong: parseTokenColor(styles, '--pl-border-strong', [71, 85, 105]),
    brandPrimary: parseTokenColor(styles, '--pl-brand-primary', [166, 25, 46]),
    brandSubtle: parseTokenColor(styles, '--pl-brand-subtle', [252, 238, 239]),
    focusRing: parseTokenColor(styles, '--pl-focus-ring', [0, 95, 204]),
    outletAvailable: parseTokenColor(styles, '--pl-status-outlet-available-solid', [4, 108, 78]),
    outletInUse: parseTokenColor(styles, '--pl-status-outlet-in-use-solid', [154, 71, 0]),
    noOutlet: parseTokenColor(styles, '--pl-status-no-outlet-solid', [82, 96, 113]),
    maintenance: parseTokenColor(styles, '--pl-status-maintenance-solid', [194, 54, 22]),
    powerbankReady: parseTokenColor(styles, '--pl-status-powerbank-ready-solid', [13, 93, 163]),
  };
}

export function useSpatialThemePalette(): SpatialThemePalette {
  const [palette, setPalette] = useState<SpatialThemePalette>(() => readSpatialThemePalette());

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return undefined;
    }

    const observer = new MutationObserver(() => {
      setPalette(readSpatialThemePalette());
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    return () => {
      observer.disconnect();
    };
  }, []);

  return palette;
}

const BUILDING_PALETTE_SPECS: Readonly<Record<string, BuildingPaletteSpec>> = {
  C1: {
    lightWall: [240, 228, 198],
    lightGlass: [95, 136, 173],
    lightTrim: [166, 82, 68],
    darkWall: [168, 186, 212],
    darkGlass: [100, 147, 196],
    darkTrim: [186, 100, 92],
    isGlassTower: false,
    isPowerLink: false,
  },
  C2: {
    lightWall: [235, 222, 190],
    lightGlass: [92, 130, 166],
    lightTrim: [166, 82, 68],
    darkWall: [158, 178, 204],
    darkGlass: [93, 139, 186],
    darkTrim: [174, 96, 86],
    isGlassTower: false,
    isPowerLink: false,
  },
  C7: {
    lightWall: [242, 246, 250],
    lightGlass: [112, 182, 232],
    lightTrim: [194, 206, 220],
    darkWall: [176, 196, 220],
    darkGlass: [108, 178, 228],
    darkTrim: [118, 144, 174],
    isGlassTower: true,
    isPowerLink: false,
  },
  D3: {
    lightWall: [242, 224, 178],
    lightGlass: [91, 134, 171],
    lightTrim: [166, 82, 68],
    darkWall: [166, 186, 212],
    darkGlass: [96, 146, 194],
    darkTrim: [174, 96, 86],
    isGlassTower: false,
    isPowerLink: false,
  },
  'D3-5': {
    lightWall: [239, 222, 184],
    lightGlass: [91, 134, 171],
    lightTrim: [166, 82, 68],
    darkWall: [162, 182, 208],
    darkGlass: [96, 146, 194],
    darkTrim: [174, 96, 86],
    isGlassTower: false,
    isPowerLink: false,
  },
  D5: {
    lightWall: [236, 218, 174],
    lightGlass: [91, 134, 171],
    lightTrim: [166, 82, 68],
    darkWall: [160, 180, 206],
    darkGlass: [96, 146, 194],
    darkTrim: [174, 96, 86],
    isGlassTower: false,
    isPowerLink: false,
  },
  D4: {
    lightWall: [244, 228, 192],
    lightGlass: [94, 146, 189],
    lightTrim: [166, 25, 46],
    darkWall: [192, 208, 230],
    darkGlass: [114, 166, 212],
    darkTrim: [242, 116, 132],
    isGlassTower: false,
    isPowerLink: true,
  },
  D6: {
    lightWall: [234, 224, 200],
    lightGlass: [92, 133, 168],
    lightTrim: [166, 82, 68],
    darkWall: [154, 174, 200],
    darkGlass: [94, 142, 186],
    darkTrim: [166, 94, 84],
    isGlassTower: false,
    isPowerLink: false,
  },
  D7: {
    lightWall: [230, 216, 188],
    lightGlass: [94, 137, 172],
    lightTrim: [166, 82, 68],
    darkWall: [156, 176, 202],
    darkGlass: [97, 145, 189],
    darkTrim: [166, 94, 84],
    isGlassTower: false,
    isPowerLink: false,
  },
  D8: {
    lightWall: [230, 233, 238],
    lightGlass: [106, 174, 224],
    lightTrim: [194, 206, 220],
    darkWall: [168, 188, 212],
    darkGlass: [114, 182, 232],
    darkTrim: [122, 146, 176],
    isGlassTower: true,
    isPowerLink: false,
  },
  D9: {
    lightWall: [247, 233, 198],
    lightGlass: [98, 151, 196],
    lightTrim: [166, 25, 46],
    darkWall: [202, 218, 238],
    darkGlass: [120, 174, 219],
    darkTrim: [242, 116, 132],
    isGlassTower: false,
    isPowerLink: true,
  },
  TQB: {
    lightWall: [236, 230, 216],
    lightGlass: [96, 168, 220],
    lightTrim: [166, 25, 46],
    darkWall: [188, 204, 226],
    darkGlass: [112, 184, 234],
    darkTrim: [242, 116, 132],
    isGlassTower: true,
    isPowerLink: true,
  },
  B1: {
    lightWall: [234, 237, 242],
    lightGlass: [102, 166, 218],
    lightTrim: [194, 206, 220],
    darkWall: [164, 184, 210],
    darkGlass: [110, 174, 224],
    darkTrim: [116, 140, 170],
    isGlassTower: true,
    isPowerLink: false,
  },
  TC: {
    lightWall: [242, 226, 188],
    lightGlass: [96, 149, 192],
    lightTrim: [166, 25, 46],
    darkWall: [196, 212, 234],
    darkGlass: [116, 170, 216],
    darkTrim: [242, 116, 132],
    isGlassTower: false,
    isPowerLink: true,
  },
};

const DEFAULT_BUILDING_PALETTE_SPEC: BuildingPaletteSpec = {
  lightWall: [236, 226, 202],
  lightGlass: [96, 142, 180],
  lightTrim: [166, 82, 68],
  darkWall: [164, 184, 210],
  darkGlass: [102, 152, 202],
  darkTrim: [166, 94, 84],
  isGlassTower: false,
  isPowerLink: false,
};

export function getBuildingArchitecturalPalette(
  buildingCode: string,
  isDark: boolean,
): BuildingArchitecturalPalette {
  const normalizedCode = buildingCode.trim().toUpperCase();
  const spec = BUILDING_PALETTE_SPECS[normalizedCode] ?? DEFAULT_BUILDING_PALETTE_SPEC;
  const wallTuple = isDark ? spec.darkWall : spec.lightWall;
  const glassTuple = isDark ? spec.darkGlass : spec.lightGlass;
  const trimTuple = isDark ? spec.darkTrim : spec.lightTrim;

  return {
    wall: rgbColor(wallTuple[0], wallTuple[1], wallTuple[2]),
    glass: rgbColor(glassTuple[0], glassTuple[1], glassTuple[2]),
    trim: rgbColor(trimTuple[0], trimTuple[1], trimTuple[2]),
    stone: isDark ? rgbColor(102, 118, 144) : rgbColor(210, 204, 192),
    parapet: isDark ? rgbColor(76, 92, 116) : rgbColor(220, 215, 204),
    windowEmissive: rgbColor(255, 206, 126),
    isGlassTower: spec.isGlassTower,
    isPowerLink: spec.isPowerLink,
  };
}

export function readCampusEnvironmentPalette(isDark: boolean): CampusEnvironmentPalette {
  if (isDark) {
    return {
      isDark,
      urbanGround: rgbColor(42, 55, 78),
      urbanBlockLight: rgbColor(64, 80, 108),
      urbanBlockMid: rgbColor(53, 68, 94),
      urbanRoofCap: rgbColor(46, 59, 82),
      urbanRoadRibbon: rgbColor(34, 45, 64),
      grassLight: rgbColor(46, 90, 72),
      grassMid: rgbColor(38, 76, 60),
      grassDark: rgbColor(31, 64, 51),
      plazaStone: rgbColor(56, 70, 92),
      walkwayStone: rgbColor(66, 82, 106),
      plazaBorder: rgbColor(78, 96, 122),
      parkingApron: rgbColor(46, 58, 78),
      parkingStripe: rgbColor(126, 146, 174),
      parkingShedRoof: rgbColor(62, 86, 118),
      parkingShedFrame: rgbColor(118, 136, 162),
      parkingRack: rgbColor(138, 156, 182),
      sportsCourt: rgbColor(42, 86, 116),
      sportsTrack: rgbColor(124, 66, 60),
      sportsLine: rgbColor(170, 190, 214),
      stadiumTurf: rgbColor(38, 102, 62),
      stadiumGoalpost: rgbColor(214, 224, 238),
      courtEnclosurePost: rgbColor(102, 122, 148),
      courtEnclosureRail: rgbColor(128, 148, 174),
      courtHoopBackboard: rgbColor(206, 222, 238),
      courtHoopRim: rgbColor(224, 96, 64),
      asphalt: rgbColor(29, 38, 54),
      sidewalk: rgbColor(54, 68, 90),
      kerb: rgbColor(74, 92, 118),
      kerbRamp: rgbColor(92, 112, 138),
      crosswalk: rgbColor(168, 186, 212),
      laneMarking: rgbColor(132, 152, 180),
      fencePlinth: rgbColor(86, 98, 118),
      fenceMetal: rgbColor(136, 154, 178),
      fenceCap: rgbColor(116, 132, 156),
      gateBoothWall: rgbColor(82, 98, 122),
      gateBoothRoof: rgbColor(196, 84, 96),
      gateBarrierRed: rgbColor(224, 92, 104),
      gateBarrierWhite: rgbColor(218, 226, 238),
      bollardBody: rgbColor(106, 122, 148),
      bollardReflector: rgbColor(238, 188, 72),
      wayfindingPole: rgbColor(116, 134, 160),
      wayfindingSign: rgbColor(196, 78, 92),
      waterBankLimestone: rgbColor(86, 104, 130),
      waterBankInner: rgbColor(68, 84, 108),
      waterShallow: rgbColor(54, 162, 218),
      waterDeep: rgbColor(28, 122, 180),
      treeBroadFoliage: rgbColor(48, 104, 80),
      treeAvenueFoliage: rgbColor(58, 118, 92),
      treePalmFoliage: rgbColor(42, 92, 74),
      treeBark: rgbColor(86, 68, 54),
      shrubFoliage: rgbColor(52, 110, 84),
      benchWood: rgbColor(128, 96, 68),
      benchFrame: rgbColor(112, 128, 152),
      lampPost: rgbColor(108, 126, 152),
      lampGlow: rgbColor(255, 222, 138),
      skyZenith: rgbColor(11, 17, 30),
      skyHorizon: rgbColor(26, 37, 56),
      fogColor: rgbColor(26, 37, 56),
      sunColor: rgbColor(214, 228, 252),
      hemiSky: rgbColor(126, 162, 214),
      hemiGround: rgbColor(52, 68, 94),
    };
  }

  return {
    isDark,
    urbanGround: rgbColor(217, 221, 212),
    urbanBlockLight: rgbColor(218, 221, 227),
    urbanBlockMid: rgbColor(208, 213, 221),
    urbanRoofCap: rgbColor(194, 200, 210),
    urbanRoadRibbon: rgbColor(188, 192, 198),
    grassLight: rgbColor(146, 190, 126),
    grassMid: rgbColor(126, 173, 108),
    grassDark: rgbColor(110, 156, 94),
    plazaStone: rgbColor(234, 228, 214),
    walkwayStone: rgbColor(225, 219, 206),
    plazaBorder: rgbColor(201, 194, 179),
    parkingApron: rgbColor(197, 194, 185),
    parkingStripe: rgbColor(241, 239, 233),
    parkingShedRoof: rgbColor(92, 128, 166),
    parkingShedFrame: rgbColor(88, 102, 120),
    parkingRack: rgbColor(110, 124, 142),
    sportsCourt: rgbColor(59, 110, 140),
    sportsTrack: rgbColor(184, 90, 75),
    sportsLine: rgbColor(244, 246, 248),
    stadiumTurf: rgbColor(64, 146, 82),
    stadiumGoalpost: rgbColor(244, 246, 248),
    courtEnclosurePost: rgbColor(78, 94, 112),
    courtEnclosureRail: rgbColor(102, 118, 138),
    courtHoopBackboard: rgbColor(242, 246, 250),
    courtHoopRim: rgbColor(204, 72, 42),
    asphalt: rgbColor(78, 87, 102),
    sidewalk: rgbColor(203, 199, 190),
    kerb: rgbColor(183, 178, 168),
    kerbRamp: rgbColor(216, 211, 200),
    crosswalk: rgbColor(243, 244, 246),
    laneMarking: rgbColor(226, 230, 236),
    fencePlinth: rgbColor(192, 186, 174),
    fenceMetal: rgbColor(72, 84, 100),
    fenceCap: rgbColor(168, 160, 146),
    gateBoothWall: rgbColor(236, 231, 220),
    gateBoothRoof: rgbColor(166, 25, 46),
    gateBarrierRed: rgbColor(184, 34, 54),
    gateBarrierWhite: rgbColor(244, 245, 247),
    bollardBody: rgbColor(76, 88, 104),
    bollardReflector: rgbColor(232, 168, 36),
    wayfindingPole: rgbColor(74, 86, 102),
    wayfindingSign: rgbColor(166, 25, 46),
    waterBankLimestone: rgbColor(215, 209, 195),
    waterBankInner: rgbColor(191, 184, 168),
    waterShallow: rgbColor(76, 186, 230),
    waterDeep: rgbColor(38, 148, 204),
    treeBroadFoliage: rgbColor(83, 138, 76),
    treeAvenueFoliage: rgbColor(100, 158, 87),
    treePalmFoliage: rgbColor(71, 130, 75),
    treeBark: rgbColor(110, 85, 64),
    shrubFoliage: rgbColor(91, 148, 79),
    benchWood: rgbColor(166, 120, 78),
    benchFrame: rgbColor(71, 85, 105),
    lampPost: rgbColor(82, 96, 113),
    lampGlow: rgbColor(255, 242, 194),
    skyZenith: rgbColor(156, 194, 234),
    skyHorizon: rgbColor(217, 231, 245),
    fogColor: rgbColor(217, 231, 245),
    sunColor: rgbColor(255, 246, 229),
    hemiSky: rgbColor(220, 235, 250),
    hemiGround: rgbColor(201, 191, 168),
  };
}
