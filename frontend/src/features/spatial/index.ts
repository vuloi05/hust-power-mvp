export * from './contracts';
export {
  boxesOverlap,
  resolveCampusLabelLayout,
  type CampusLabelLayoutResult,
  type PlacedCampusLabel,
  type ProjectedBuildingAnchor,
  type ScreenBox,
} from './campusLabelLayout';
export {
  HUST_CAMPUS_BOUNDS,
  HUST_DEFAULT_BUILDINGS,
  HUST_GATES,
  HUST_LANDMARKS,
  HUST_STREETS,
  HUST_TQB_PLAZA_CENTER,
  HUST_TQB_PLAZA_POLYGON,
  buildRoomDeskGeometry,
  findNearestPowerLinkBuilding,
  isContextualBuildingCode,
  normalizeDeskCode,
  normalizeRoomSearchQuery,
  type CampusBounds,
  type CampusGate,
  type CampusLandmark,
  type CampusLandmarkType,
  type CampusStreet,
  type GateLandmarkType,
  type NearestPowerLinkResult,
  type PositionedDeskGeometry,
  type RoomBlueprintGeometry,
  type StreetSide,
} from './hustCampusLayout';
export {
  DataSourceNote,
  type DataSourceNoteProps,
} from './DataSourceNote';
export {
  BUILDING_VERIFIED_SOURCES,
  VERIFIED_SOURCE_CATALOG,
  VERIFIED_SOURCE_IDS,
  collectFloorSourceCodes,
  formatSourceYearRange,
  getBuildingFallbackSources,
  getVerifiedSourceLabel,
  isVerifiedSourceId,
  parseSourceRefCodes,
  type VerifiedSourceEntry,
  type VerifiedSourceId,
} from './verifiedSources';
export {
  FloorBlueprint2D,
  type FloorBlueprint2DProps,
} from './FloorBlueprint2D';
export {
  SpatialFallback2D3D,
  type SpatialFallback2D3DProps,
} from './SpatialFallback2D3D';
export { SpatialStage } from './SpatialStage';
export {
  computeBoundingBoxCameraFit,
  type BoundingBox3D,
  type CameraFitResult,
} from './spatialCamera';
export {
  getSpatialCopy,
  resolveBuildingZoneLabel,
  type SpatialExtraCopy,
} from './spatialI18n';
export {
  attachWebGLContextListeners,
  probeWebGLSupport,
  type WebGLContextHandlers,
  type WebGLProbeResult,
} from './webglSupport';
