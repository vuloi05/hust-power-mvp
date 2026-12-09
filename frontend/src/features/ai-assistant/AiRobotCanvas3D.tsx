import { Canvas, useFrame } from '@react-three/fiber';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { useSpatialThemePalette, type SpatialThemePalette } from '../spatial/campusTheme';
import { configureThreeRuntime } from '../spatial/configureThreeRuntime';
import { attachWebGLContextListeners } from '../spatial/webglSupport';

configureThreeRuntime();

export interface AiRobotCanvas3DProps {
  readonly isHovered: boolean;
  readonly isStreaming: boolean;
  readonly isOpen: boolean;
  readonly reducedMotion: boolean;
  readonly onFallback: () => void;
}

const FIRST_FRAME_WATCHDOG_MS = 4000;

function createCurvedVisorShape(width: number, height: number, radius: number): THREE.Shape {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw, hh);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

function assignMeshGeometry(
  mesh: THREE.Mesh | null,
  nextGeo: THREE.BufferGeometry,
): (() => void) | undefined {
  if (!mesh || !('geometry' in mesh)) {
    nextGeo.dispose();
    return undefined;
  }
  const prevGeo = mesh.geometry;
  mesh.geometry = nextGeo;
  if (prevGeo && typeof prevGeo.dispose === 'function') {
    prevGeo.dispose();
  }
  return () => {
    nextGeo.dispose();
  };
}

function FirstFrameNotifier({ onFirstFrame }: { readonly onFirstFrame: () => void }) {
  const notifiedRef = useRef(false);

  useFrame(() => {
    if (!notifiedRef.current) {
      notifiedRef.current = true;
      onFirstFrame();
    }
  });

  return null;
}

function HustRobotMesh({
  palette,
  isHovered,
  isStreaming,
  isOpen,
  reducedMotion,
}: {
  readonly palette: SpatialThemePalette;
  readonly isHovered: boolean;
  readonly isStreaming: boolean;
  readonly isOpen: boolean;
  readonly reducedMotion: boolean;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const visorRef = useRef<THREE.Mesh>(null);
  const parabolRef = useRef<THREE.Mesh>(null);
  const leftEyeRef = useRef<THREE.Mesh>(null);
  const rightEyeRef = useRef<THREE.Mesh>(null);
  const leftEyeMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const rightEyeMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const antennaBeaconMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const chestCoreRef = useRef<THREE.Mesh>(null);
  const chestCoreMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const shadowDiscRef = useRef<THREE.Mesh>(null);

  // Create custom curved visor and HUST Parabol arch geometries inside useEffect so React 19
  // StrictMode simulated unmount/remount cycles never leave a disposed BufferGeometry bound.
  useEffect(() => {
    const visorShape = createCurvedVisorShape(0.62, 0.28, 0.12);
    const visorGeo = new THREE.ExtrudeGeometry(visorShape, {
      depth: 0.05,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 4,
      curveSegments: 12,
    });
    visorGeo.center();
    return assignMeshGeometry(visorRef.current, visorGeo);
  }, []);

  useEffect(() => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.12, -0.09, 0),
      new THREE.Vector3(0, 0.18, 0),
      new THREE.Vector3(0.12, -0.09, 0),
    );
    const parabolGeo = new THREE.TubeGeometry(curve, 24, 0.022, 10, false);
    return assignMeshGeometry(parabolRef.current, parabolGeo);
  }, []);

  // Ensure balanced static pose when reduced motion is enabled.
  useEffect(() => {
    if (!reducedMotion) {
      return;
    }
    rootRef.current?.position?.set?.(0, 0.04, 0);
    rootRef.current?.rotation?.set?.(0, 0, 0);
    headRef.current?.rotation?.set?.(0, 0, 0);
    rightArmRef.current?.rotation?.set?.(0, 0, -0.14);
    leftArmRef.current?.rotation?.set?.(0, 0, 0.14);
    shadowDiscRef.current?.scale?.set?.(1, 1, 1);
    leftEyeRef.current?.scale?.set?.(1, 1, 1);
    rightEyeRef.current?.scale?.set?.(1, 1, 1);
    chestCoreRef.current?.rotation?.set?.(0, 0, 0);
    if (leftEyeMatRef.current) {
      leftEyeMatRef.current.emissiveIntensity = 0.78;
    }
    if (rightEyeMatRef.current) {
      rightEyeMatRef.current.emissiveIntensity = 0.78;
    }
    if (antennaBeaconMatRef.current) {
      antennaBeaconMatRef.current.emissiveIntensity = 0.65;
    }
    if (chestCoreMatRef.current) {
      chestCoreMatRef.current.emissiveIntensity = 0.6;
    }
  }, [reducedMotion]);

  useFrame((state, rawDelta) => {
    if (reducedMotion) {
      return;
    }

    const delta = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime;
    const activeHover = isHovered || isOpen;

    if (rootRef.current?.position && rootRef.current.rotation) {
      const bobAmp = isStreaming ? 0.055 : 0.04;
      const bobSpeed = isStreaming ? 3.2 : 2.0;
      rootRef.current.position.y = 0.04 + Math.sin(t * bobSpeed) * bobAmp;
      const targetBodyTilt = activeHover ? -0.05 : 0;
      rootRef.current.rotation.x = THREE.MathUtils.lerp(
        rootRef.current.rotation.x,
        targetBodyTilt,
        1 - Math.exp(-8 * delta),
      );
    }

    if (headRef.current?.rotation) {
      const lookYaw = activeHover ? Math.sin(t * 1.8) * 0.16 : Math.sin(t * 1.0) * 0.11;
      const lookPitch = activeHover ? -0.06 : Math.sin(t * 0.85) * 0.03;
      const lookRoll = activeHover ? 0.05 : Math.sin(t * 0.7) * 0.025;
      headRef.current.rotation.y = THREE.MathUtils.lerp(
        headRef.current.rotation.y,
        lookYaw,
        1 - Math.exp(-6 * delta),
      );
      headRef.current.rotation.x = THREE.MathUtils.lerp(
        headRef.current.rotation.x,
        lookPitch,
        1 - Math.exp(-6 * delta),
      );
      headRef.current.rotation.z = THREE.MathUtils.lerp(
        headRef.current.rotation.z,
        lookRoll,
        1 - Math.exp(-6 * delta),
      );
    }

    if (rightArmRef.current?.rotation) {
      const targetRightZ = isOpen
        ? 0.45 + Math.sin(t * 3.6) * 0.09
        : activeHover
          ? 0.34 + Math.sin(t * 4.2) * 0.12
          : -0.14 + Math.sin(t * 2.0) * 0.035;
      rightArmRef.current.rotation.z = THREE.MathUtils.lerp(
        rightArmRef.current.rotation.z,
        targetRightZ,
        1 - Math.exp(-9 * delta),
      );
    }

    if (leftArmRef.current?.rotation) {
      const targetLeftZ = 0.14 - Math.sin(t * 2.0) * 0.035;
      leftArmRef.current.rotation.z = THREE.MathUtils.lerp(
        leftArmRef.current.rotation.z,
        targetLeftZ,
        1 - Math.exp(-9 * delta),
      );
    }

    // Subtle periodic eye blink and hover/streaming glow pulse.
    const blinkCycle = t % 4.5;
    const blinkScale = !isStreaming && blinkCycle > 4.36 ? 0.16 : 1;
    const targetEyeScaleY = (activeHover ? 1.12 : 1) * blinkScale;
    if (leftEyeRef.current?.scale && rightEyeRef.current?.scale) {
      leftEyeRef.current.scale.y = THREE.MathUtils.lerp(
        leftEyeRef.current.scale.y,
        targetEyeScaleY,
        1 - Math.exp(-22 * delta),
      );
      rightEyeRef.current.scale.y = THREE.MathUtils.lerp(
        rightEyeRef.current.scale.y,
        targetEyeScaleY,
        1 - Math.exp(-22 * delta),
      );
    }

    const eyeGlow = isStreaming
      ? 1.15 + Math.sin(t * 7.5) * 0.35
      : activeHover
        ? 1.05
        : 0.78;
    if (leftEyeMatRef.current) {
      leftEyeMatRef.current.emissiveIntensity = eyeGlow;
    }
    if (rightEyeMatRef.current) {
      rightEyeMatRef.current.emissiveIntensity = eyeGlow;
    }

    if (antennaBeaconMatRef.current) {
      antennaBeaconMatRef.current.emissiveIntensity = isStreaming
        ? 1.2 + Math.sin(t * 8.0) * 0.4
        : activeHover
          ? 0.95
          : 0.65;
    }

    if (chestCoreRef.current?.rotation && chestCoreMatRef.current) {
      chestCoreRef.current.rotation.y += delta * (isStreaming ? 3.2 : 1.1);
      chestCoreMatRef.current.emissiveIntensity = isStreaming
        ? 1.1 + Math.sin(t * 7.2) * 0.35
        : activeHover
          ? 0.85
          : 0.6;
    }

    if (shadowDiscRef.current?.scale) {
      const shadowScale = 1 - Math.sin(t * (isStreaming ? 3.2 : 2.0)) * 0.05;
      shadowDiscRef.current.scale.set(shadowScale, shadowScale, 1);
    }
  });

  const chassisColor = palette.bgSurface;
  const trimColor = palette.borderStrong;
  const visorColor = palette.isDark ? palette.bgCanvas : palette.textPrimary;
  const eyeColor = isStreaming ? palette.outletAvailable : palette.powerbankReady;
  const beaconColor = isStreaming ? palette.powerbankReady : palette.brandPrimary;

  return (
    <group ref={rootRef} position={[0, 0.04, 0]}>
      {/* Sculpted Ellipsoid Pod Head + Glossy Visor + Antenna */}
      <group ref={headRef} position={[0, 0.32, 0]}>
        <mesh scale={[1.18, 0.86, 0.94]} castShadow>
          <sphereGeometry args={[0.38, 28, 24]} />
          <meshStandardMaterial color={chassisColor} roughness={0.24} metalness={0.18} />
        </mesh>

        <mesh ref={visorRef} position={[0, -0.01, 0.31]}>
          <meshStandardMaterial color={visorColor} roughness={0.12} metalness={0.68} />
        </mesh>

        <mesh ref={leftEyeRef} position={[-0.125, 0.0, 0.365]}>
          <capsuleGeometry args={[0.042, 0.052, 8, 14]} />
          <meshStandardMaterial
            ref={leftEyeMatRef}
            color={eyeColor}
            emissive={eyeColor}
            emissiveIntensity={0.78}
            roughness={0.18}
          />
        </mesh>

        <mesh ref={rightEyeRef} position={[0.125, 0.0, 0.365]}>
          <capsuleGeometry args={[0.042, 0.052, 8, 14]} />
          <meshStandardMaterial
            ref={rightEyeMatRef}
            color={eyeColor}
            emissive={eyeColor}
            emissiveIntensity={0.78}
            roughness={0.18}
          />
        </mesh>

        {/* Left & Right Ear Sensor Pods */}
        <mesh position={[-0.44, 0.0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.09, 0.09, 0.08, 16]} />
          <meshStandardMaterial color={trimColor} roughness={0.38} metalness={0.35} />
        </mesh>
        <mesh position={[-0.475, 0.0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.062, 0.015, 10, 20]} />
          <meshStandardMaterial color={palette.brandPrimary} roughness={0.3} />
        </mesh>
        <mesh position={[0.44, 0.0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.09, 0.09, 0.08, 16]} />
          <meshStandardMaterial color={trimColor} roughness={0.38} metalness={0.35} />
        </mesh>
        <mesh position={[0.475, 0.0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.062, 0.015, 10, 20]} />
          <meshStandardMaterial color={palette.brandPrimary} roughness={0.3} />
        </mesh>

        {/* Slim Antenna + Glowing Beacon */}
        <mesh position={[0, 0.33, 0]}>
          <cylinderGeometry args={[0.068, 0.09, 0.05, 16]} />
          <meshStandardMaterial color={palette.brandPrimary} roughness={0.32} metalness={0.25} />
        </mesh>
        <mesh position={[0, 0.43, 0]}>
          <cylinderGeometry args={[0.016, 0.024, 0.16, 12]} />
          <meshStandardMaterial color={trimColor} roughness={0.32} metalness={0.45} />
        </mesh>
        <mesh position={[0, 0.53, 0]}>
          <sphereGeometry args={[0.058, 16, 16]} />
          <meshStandardMaterial
            ref={antennaBeaconMatRef}
            color={beaconColor}
            emissive={beaconColor}
            emissiveIntensity={0.65}
            roughness={0.18}
          />
        </mesh>
      </group>

      {/* Neck Ring */}
      <mesh position={[0, 0.01, 0]}>
        <cylinderGeometry args={[0.1, 0.125, 0.07, 16]} />
        <meshStandardMaterial color={trimColor} roughness={0.4} metalness={0.38} />
      </mesh>

      {/* Floating Capsule Torso + HUST Parabol Gate + 100W Core Emblem */}
      <group position={[0, -0.22, 0]}>
        <mesh scale={[1.08, 1, 0.86]} castShadow>
          <capsuleGeometry args={[0.21, 0.16, 12, 24]} />
          <meshStandardMaterial color={chassisColor} roughness={0.26} metalness={0.2} />
        </mesh>

        {/* Mini HUST Parabol Arch */}
        <mesh ref={parabolRef} position={[0, 0.01, 0.185]}>
          <meshStandardMaterial
            color={palette.brandPrimary}
            emissive={palette.brandPrimary}
            emissiveIntensity={0.25}
            roughness={0.28}
            metalness={0.22}
          />
        </mesh>

        {/* 100W Chest Energy Ring + Core Crystal */}
        <mesh position={[0, -0.02, 0.185]}>
          <torusGeometry args={[0.085, 0.016, 12, 28]} />
          <meshStandardMaterial color={palette.brandPrimary} roughness={0.28} metalness={0.3} />
        </mesh>
        <mesh ref={chestCoreRef} position={[0, -0.02, 0.19]}>
          <icosahedronGeometry args={[0.052, 0]} />
          <meshStandardMaterial
            ref={chestCoreMatRef}
            color={eyeColor}
            emissive={eyeColor}
            emissiveIntensity={0.6}
            roughness={0.18}
          />
        </mesh>

        {/* Left & Right Sculpted Companion Arms */}
        <group ref={leftArmRef} position={[-0.31, 0.03, 0]} rotation={[0, 0, 0.14]}>
          <mesh>
            <capsuleGeometry args={[0.055, 0.12, 8, 12]} />
            <meshStandardMaterial color={chassisColor} roughness={0.28} metalness={0.2} />
          </mesh>
        </group>

        <group ref={rightArmRef} position={[0.31, 0.03, 0]} rotation={[0, 0, -0.14]}>
          <mesh>
            <capsuleGeometry args={[0.055, 0.12, 8, 12]} />
            <meshStandardMaterial color={chassisColor} roughness={0.28} metalness={0.2} />
          </mesh>
        </group>
      </group>

      {/* Soft Hover Shadow Disc */}
      <mesh
        ref={shadowDiscRef}
        position={[0, -0.58, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[0.34, 32]} />
        <meshBasicMaterial
          color={palette.borderStrong}
          transparent
          opacity={0.24}
        />
      </mesh>
    </group>
  );
}

export default function AiRobotCanvas3D({
  isHovered,
  isStreaming,
  isOpen,
  reducedMotion,
  onFallback,
}: AiRobotCanvas3DProps) {
  const palette = useSpatialThemePalette();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasCleanupRef = useRef<(() => void) | null>(null);
  const invalidateRef = useRef<(() => void) | null>(null);
  const onFallbackRef = useRef(onFallback);
  const [isFirstFrameReady, setIsFirstFrameReady] = useState(false);

  useEffect(() => {
    onFallbackRef.current = onFallback;
  }, [onFallback]);

  const handleFirstFrame = useCallback(() => {
    setIsFirstFrameReady(true);
  }, []);

  useEffect(() => {
    const hostEl = hostRef.current;
    if (!hostEl) {
      return undefined;
    }
    const handleCreationError = (event: Event): void => {
      event.preventDefault();
      onFallbackRef.current();
    };
    hostEl.addEventListener('webglcontextcreationerror', handleCreationError, true);
    return () => {
      hostEl.removeEventListener('webglcontextcreationerror', handleCreationError, true);
    };
  }, []);

  useEffect(() => {
    if (isFirstFrameReady || typeof window === 'undefined') {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      onFallbackRef.current();
    }, FIRST_FRAME_WATCHDOG_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isFirstFrameReady]);

  useEffect(() => {
    invalidateRef.current?.();
  }, [isHovered, isOpen, isStreaming, palette.isDark, reducedMotion]);

  useEffect(() => {
    const shouldAnimate = !reducedMotion && (isHovered || isStreaming || isOpen);
    if (!shouldAnimate || typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }

    let timerId: number | null = null;

    const startLoop = () => {
      if (document.hidden || timerId !== null) {
        return;
      }
      invalidateRef.current?.();
      timerId = window.setInterval(() => {
        if (!document.hidden) {
          invalidateRef.current?.();
        }
      }, 34);
    };

    const stopLoop = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    startLoop();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      stopLoop();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isHovered, isOpen, isStreaming, reducedMotion]);

  useEffect(() => {
    return () => {
      canvasCleanupRef.current?.();
      canvasCleanupRef.current = null;
      invalidateRef.current = null;
    };
  }, []);

  return (
    <div ref={hostRef} className="pl-ai-robot-canvas-host" aria-hidden="true">
      <Canvas
        dpr={[1, 1.5]}
        frameloop="demand"
        camera={{ position: [0, 0.12, 2.75], fov: 32, near: 0.1, far: 20 }}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
        }}
        onCreated={({ gl, invalidate }) => {
          invalidateRef.current = invalidate;
          const canvas = gl.domElement;
          const rawContext = typeof gl.getContext === 'function' ? gl.getContext() : null;
          const contextLost =
            rawContext && typeof rawContext.isContextLost === 'function'
              ? rawContext.isContextLost()
              : false;
          if (contextLost) {
            onFallbackRef.current();
            return;
          }
          canvasCleanupRef.current?.();
          canvasCleanupRef.current = attachWebGLContextListeners(canvas, {
            onContextLost: () => onFallbackRef.current(),
            onContextCreationError: () => onFallbackRef.current(),
          });
          invalidate();
        }}
      >
        <FirstFrameNotifier onFirstFrame={handleFirstFrame} />
        <hemisphereLight
          intensity={palette.isDark ? 0.55 : 0.75}
          color={palette.bgSurface}
          groundColor={palette.bgSubtle}
        />
        <ambientLight intensity={palette.isDark ? 0.5 : 0.65} />
        <directionalLight
          position={[2.4, 3.6, 3.2]}
          intensity={palette.isDark ? 1.2 : 1.4}
        />
        <pointLight
          position={[-2.2, 1.4, 2.2]}
          intensity={0.95}
          color={palette.powerbankReady}
        />
        <pointLight
          position={[1.8, -1.0, 2.0]}
          intensity={0.8}
          color={palette.brandPrimary}
        />
        <HustRobotMesh
          palette={palette}
          isHovered={isHovered}
          isStreaming={isStreaming}
          isOpen={isOpen}
          reducedMotion={reducedMotion}
        />
      </Canvas>
    </div>
  );
}
