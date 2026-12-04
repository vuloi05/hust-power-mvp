export * from './contracts';
export {
  HUST_CAMPUS_BOUNDS,
  HUST_DEFAULT_BUILDINGS,
  HUST_GATES,
  HUST_LANDMARKS,
  HUST_STREETS,
  buildRoomDeskGeometry,
  findNearestPowerLinkBuilding,
  isContextualBuildingCode,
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
  SpatialFallback2D3D,
  type SpatialFallback2D3DProps,
} from './SpatialFallback2D3D';
export { SpatialStage } from './SpatialStage';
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
