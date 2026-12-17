import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  BasemapProviderId,
  CameraTarget,
  InteractionToolMode,
  OsintBundle,
  OsintLayerId,
  RadarCrossfadeState,
  RadarResponse,
  SelectedEntity,
  WeatherGridResponse,
  WeatherLayerId,
} from '../types/platform.ts';
import {
  buildTopographicBumpCanvas,
  paintSatelliteOverlayToCanvas,
  stitchProviderToEquirectangularCanvas,
  stitchRegionalDetailToGlobeCanvas,
} from '../utils/globeTextureBuilder.ts';
import {
  generateGeodesicCircle,
  generateGreatCircleArc,
  paintWeatherEquirectangularCanvas,
  sampleWeatherField,
} from '../utils/weatherMath.ts';
import { createBaseEarthCanvas } from '../utils/worldGeo.ts';

interface Globe3DViewportProps {
  basemap: BasemapProviderId;
  weatherGrid: WeatherGridResponse | null;
  radar: RadarResponse | null;
  radarTransition?: RadarCrossfadeState | null;
  activeLayer: WeatherLayerId;
  weatherOpacity: number;
  showWindParticles: boolean;
  particleDensity?: number;
  showIsobars: boolean;
  showTerminator: boolean;
  showLabels: boolean;
  showBorders: boolean;
  timestamp: string;
  osint: OsintBundle | null;
  osintEnabled: Record<OsintLayerId, boolean>;
  cameraTarget: CameraTarget;
  selectedEntity: SelectedEntity | null;
  probeCoords: { lat: number; lon: number } | null;
  interactionTool: InteractionToolMode;
  rulerWaypoints: Array<{ lat: number; lon: number }>;
  radiusScan: { lat: number; lon: number; radiusKm: number } | null;
  onSelectLocation: (lat: number, lon: number) => void;
  onSelectEntity: (entity: SelectedEntity) => void;
  onCameraMove: (target: CameraTarget) => void;
  onWebglUnavailable?: () => void;
}

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function latLonToVec3(lat: number, lon: number, radius: number, out: THREE.Vector3): THREE.Vector3 {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  out.set(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
  return out;
}

function vec3ToLatLon(v: THREE.Vector3): { lat: number; lon: number } {
  const r = v.length();
  if (r === 0) return { lat: 0, lon: 0 };
  const lat = 90 - Math.acos(Math.max(-1, Math.min(1, v.y / r))) * (180 / Math.PI);
  const theta = Math.atan2(v.z, -v.x);
  let lon = theta * (180 / Math.PI) - 180;
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return { lat, lon };
}

function isSoftwareGlContext(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export default function Globe3DViewport({
  basemap,
  weatherGrid,
  radar,
  radarTransition = null,
  activeLayer,
  weatherOpacity,
  showWindParticles,
  particleDensity = 1,
  showIsobars,
  showTerminator,
  showLabels,
  showBorders,
  timestamp,
  osint,
  osintEnabled,
  cameraTarget,
  selectedEntity,
  probeCoords,
  interactionTool,
  rulerWaypoints,
  radiusScan,
  onSelectLocation,
  onSelectEntity,
  onCameraMove,
  onWebglUnavailable,
}: Globe3DViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const propsRef = useRef({
    basemap,
    weatherGrid,
    radar,
    radarTransition,
    activeLayer,
    weatherOpacity,
    showWindParticles,
    particleDensity,
    showIsobars,
    showTerminator,
    showLabels,
    showBorders,
    timestamp,
    osint,
    osintEnabled,
    selectedEntity,
    probeCoords,
    interactionTool,
    rulerWaypoints,
    radiusScan,
    onSelectLocation,
    onSelectEntity,
    onCameraMove,
    onWebglUnavailable,
  });
  propsRef.current = {
    basemap,
    weatherGrid,
    radar,
    radarTransition,
    activeLayer,
    weatherOpacity,
    showWindParticles,
    particleDensity,
    showIsobars,
    showTerminator,
    showLabels,
    showBorders,
    timestamp,
    osint,
    osintEnabled,
    selectedEntity,
    probeCoords,
    interactionTool,
    rulerWaypoints,
    radiusScan,
    onSelectLocation,
    onSelectEntity,
    onCameraMove,
    onWebglUnavailable,
  };

  const baseTexRef = useRef<{ canvas: HTMLCanvasElement; tex: THREE.CanvasTexture } | null>(null);
  const weatherTexRef = useRef<{
    canvas: HTMLCanvasElement;
    tex: THREE.CanvasTexture;
    mat: THREE.MeshBasicMaterial;
  } | null>(null);
  const satOverlayARef = useRef<{
    canvas: HTMLCanvasElement;
    tex: THREE.CanvasTexture;
    mat: THREE.MeshBasicMaterial;
    mesh: THREE.Mesh;
  } | null>(null);
  const satOverlayBRef = useRef<{
    mat: THREE.MeshBasicMaterial;
    mesh: THREE.Mesh;
  } | null>(null);
  const radarFrameCacheRef = useRef<
    Map<
      string,
      {
        canvas: HTMLCanvasElement;
        tex: THREE.CanvasTexture;
        ctrl: AbortController;
      }
    >
  >(new Map());
  const osintGroupRef = useRef<THREE.Group | null>(null);
  const pickTargetsRef = useRef<Array<{ mesh: THREE.Object3D; entity: SelectedEntity }>>([]);
  const windLinesRef = useRef<THREE.LineSegments | null>(null);
  const flyTargetRef = useRef<{ active: boolean; pos: THREE.Vector3 }>({
    active: false,
    pos: new THREE.Vector3(0, 0.8, 2.7),
  });
  const lastExternalTargetRef = useRef<string>('');

  // Smooth camera fly-to when external cameraTarget changes
  useEffect(() => {
    const key = `${cameraTarget.lat.toFixed(2)}:${cameraTarget.lon.toFixed(2)}:${cameraTarget.zoom.toFixed(2)}`;
    if (key === lastExternalTargetRef.current) return;
    lastExternalTargetRef.current = key;

    const dist = Math.max(1.22, Math.min(3.8, 3.2 - (cameraTarget.zoom - 1) * 0.25));
    const dest = new THREE.Vector3();
    latLonToVec3(cameraTarget.lat, cameraTarget.lon, dist, dest);
    flyTargetRef.current = { active: true, pos: dest };
  }, [cameraTarget]);

  // Rebuild real satellite / OpenStreetMap / OpenTopoMap / CARTO base globe texture when provider or toggles change
  useEffect(() => {
    const entry = baseTexRef.current;
    if (!entry) return;
    const ctrl = new AbortController();

    stitchProviderToEquirectangularCanvas(
      entry.canvas,
      basemap,
      { showLabels, showBorders },
      () => {
        entry.tex.needsUpdate = true;
      },
      ctrl.signal,
    );

    return () => ctrl.abort();
  }, [basemap, showLabels, showBorders]);

  // Stream higher-resolution regional z=4/z=5 satellite & street detail when zoomed close on 3D globe
  useEffect(() => {
    const entry = baseTexRef.current;
    if (!entry || cameraTarget.zoom < 2.6 || basemap === 'stealth_vector') return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      stitchRegionalDetailToGlobeCanvas(
        entry.canvas,
        basemap,
        cameraTarget.lat,
        cameraTarget.lon,
        cameraTarget.zoom,
        { showLabels },
        () => {
          entry.tex.needsUpdate = true;
        },
        ctrl.signal,
      );
    }, 220);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [basemap, cameraTarget.lat, cameraTarget.lon, cameraTarget.zoom, showLabels]);

  // Repaint NWP weather overlay texture & opacity
  useEffect(() => {
    const entry = weatherTexRef.current;
    if (!entry) return;
    entry.mat.opacity = weatherOpacity;
    paintWeatherEquirectangularCanvas(entry.canvas, weatherGrid, activeLayer, {
      showIsobars,
      showTerminator,
      timestamp,
    });
    entry.tex.needsUpdate = true;
  }, [weatherGrid, activeLayer, weatherOpacity, showIsobars, showTerminator, timestamp]);

  // Bind NASA MODIS IR cloud or cached RainViewer radar composite textures to overlay spheres
  const frameAPath = radarTransition?.frameA.path ?? radar?.frames[radar.frames.length - 1]?.path;
  const frameBPath = radarTransition?.frameB.path ?? frameAPath;

  useEffect(() => {
    const entryA = satOverlayARef.current;
    const entryB = satOverlayBRef.current;
    if (!entryA || !entryB) return;

    const isSat = activeLayer === 'satellite' || activeLayer === 'clouds';
    const isRadar = activeLayer === 'radar' && Boolean(radar?.frames.length);

    if (!isSat && !isRadar) {
      entryA.mesh.visible = false;
      entryB.mesh.visible = false;
      return;
    }

    if (isSat) {
      entryB.mesh.visible = false;
      entryB.mat.map = null;
      if (entryA.mat.map !== entryA.tex) {
        entryA.mat.map = entryA.tex;
        entryA.mat.needsUpdate = true;
      }
      entryA.mat.opacity = 1;
      entryA.mesh.visible = true;

      const ctrl = new AbortController();
      paintSatelliteOverlayToCanvas(
        entryA.canvas,
        'satellite',
        undefined,
        () => {
          entryA.tex.needsUpdate = true;
        },
        ctrl.signal,
      );
      return () => ctrl.abort();
    }

    const cache = radarFrameCacheRef.current;
    const getOrBuildRadarTexture = (path: string | undefined): THREE.CanvasTexture | null => {
      if (!path) return null;
      const existing = cache.get(path);
      if (existing) return existing.tex;

      // Bound cache size so long sessions never leak GPU textures
      if (cache.size >= 16) {
        for (const [key, item] of cache.entries()) {
          if (key !== frameAPath && key !== frameBPath) {
            item.ctrl.abort();
            item.tex.dispose();
            cache.delete(key);
            break;
          }
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 512;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const ctrl = new AbortController();
      cache.set(path, { canvas, tex, ctrl });

      void paintSatelliteOverlayToCanvas(
        canvas,
        'radar',
        path,
        () => {
          tex.needsUpdate = true;
        },
        ctrl.signal,
      );
      return tex;
    };

    const texA = getOrBuildRadarTexture(frameAPath);
    const texB = frameBPath && frameBPath !== frameAPath ? getOrBuildRadarTexture(frameBPath) : null;

    if (texA && entryA.mat.map !== texA) {
      entryA.mat.map = texA;
      entryA.mat.needsUpdate = true;
    }
    if (entryB.mat.map !== texB) {
      entryB.mat.map = texB;
      entryB.mat.needsUpdate = true;
    }
  }, [activeLayer, radar, frameAPath, frameBPath]);

  // 60 FPS GPU alpha cross-fade updates (opacity float only — zero canvas repaints)
  const radarBlend = radarTransition?.blend ?? 0;
  useEffect(() => {
    const entryA = satOverlayARef.current;
    const entryB = satOverlayBRef.current;
    if (!entryA || !entryB) return;

    const isSat = activeLayer === 'satellite' || activeLayer === 'clouds';
    const isRadar = activeLayer === 'radar' && Boolean(radar?.frames.length);

    if (isSat) {
      entryA.mesh.visible = true;
      entryA.mat.opacity = 1;
      entryB.mesh.visible = false;
      return;
    }

    if (!isRadar) {
      entryA.mesh.visible = false;
      entryB.mesh.visible = false;
      return;
    }

    const blend = Math.max(0, Math.min(1, radarBlend));
    const hasPair = Boolean(frameAPath && frameBPath && frameBPath !== frameAPath);
    entryA.mesh.visible = true;
    entryA.mat.opacity = hasPair ? 1 - blend : 1;
    entryB.mesh.visible = hasPair && blend > 0.002;
    entryB.mat.opacity = hasPair ? blend : 0;
  }, [activeLayer, radar, frameAPath, frameBPath, radarBlend]);

  useEffect(() => {
    if (windLinesRef.current) {
      windLinesRef.current.visible = showWindParticles;
    }
  }, [showWindParticles]);

  // Rebuild OSINT 3D markers, subsea cables, aurora oval, GPS jamming rings, ruler arcs & radius scan
  useEffect(() => {
    const group = osintGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      if (child instanceof THREE.InstancedMesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
        child.dispose();
      } else if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
    }
    pickTargetsRef.current = [];

    const addGeoCurve = (
      coords: Array<[number, number]>,
      radius: number,
      colorHex: number,
      opacity: number,
    ) => {
      if (coords.length < 2) return;
      const pts: THREE.Vector3[] = [];
      for (const [lat, lon] of coords) {
        const v = new THREE.Vector3();
        latLonToVec3(lat, lon, radius, v);
        pts.push(v);
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity });
      group.add(new THREE.Line(geo, mat));
    };

    const addMarkerBatch = (
      entities: SelectedEntity[],
      colorHex: number,
      radiusScale: number,
      altOffset: number,
      shape: 'sphere' | 'diamond' | 'ring',
    ) => {
      if (entities.length === 0) return;
      const geo =
        shape === 'diamond'
          ? new THREE.OctahedronGeometry(radiusScale, 0)
          : shape === 'ring'
            ? new THREE.TorusGeometry(radiusScale * 1.4, radiusScale * 0.35, 8, 18)
            : new THREE.SphereGeometry(radiusScale, 10, 8);
      const mat = new THREE.MeshBasicMaterial({ color: colorHex });
      const inst = new THREE.InstancedMesh(geo, mat, entities.length);
      inst.frustumCulled = false;

      entities.forEach((ent, i) => {
        const r =
          ent.kind === 'satellite'
            ? 1.0 + Math.min(0.45, Math.max(0.05, ent.altitudeKm / 4500))
            : 1.0 + altOffset;
        latLonToVec3(ent.lat, ent.lon, r, _vA);
        _vB.copy(_vA).normalize();
        _quat.setFromUnitVectors(_up, _vB);
        const magScale =
          ent.kind === 'earthquake' ? Math.max(0.7, Math.min(2.6, ent.magnitude / 3.2)) : 1;
        _scale.setScalar(magScale);
        _mat4.compose(_vA, _quat, _scale);
        inst.setMatrixAt(i, _mat4);

        const pickProxy = new THREE.Mesh(
          new THREE.SphereGeometry(radiusScale * 2.4, 6, 6),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        pickProxy.position.copy(_vA);
        group.add(pickProxy);
        pickTargetsRef.current.push({ mesh: pickProxy, entity: ent });
      });

      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    };

    if (osint) {
      if (osintEnabled.flights) addMarkerBatch(osint.flights.items, 0x34d399, 0.0085, 0.022, 'diamond');
      if (osintEnabled.satellites) addMarkerBatch(osint.satellites.items, 0xa78bfa, 0.011, 0.06, 'diamond');
      if (osintEnabled.maritime) addMarkerBatch(osint.maritime.items, 0x2dd4bf, 0.011, 0.012, 'sphere');
      if (osintEnabled.earthquakes) addMarkerBatch(osint.earthquakes.items, 0xf59e0b, 0.012, 0.014, 'ring');
      if (osintEnabled.wildfires) addMarkerBatch(osint.wildfires.items, 0xef4444, 0.011, 0.015, 'sphere');
      if (osintEnabled.cctv) addMarkerBatch(osint.cctv.items, 0x10b981, 0.011, 0.016, 'sphere');
      if (osintEnabled.news) addMarkerBatch(osint.news.items, 0xfb7185, 0.012, 0.018, 'diamond');
      if (osintEnabled.spaceweather) {
        addMarkerBatch(osint.spaceweather.items, 0xfbbf24, 0.012, 0.017, 'ring');
        for (const jam of osint.spaceweather.items) {
          addGeoCurve(generateGeodesicCircle(jam.lat, jam.lon, jam.radiusKm, 40), 1.01, 0xf59e0b, 0.55);
        }
        const auroraLat = osint.spaceweather.telemetry.auroraOvalLat;
        const northRing: Array<[number, number]> = [];
        const southRing: Array<[number, number]> = [];
        for (let lon = -180; lon <= 180; lon += 6) {
          northRing.push([auroraLat, lon]);
          southRing.push([-auroraLat, lon]);
        }
        addGeoCurve(northRing, 1.016, 0x10b981, 0.65);
        addGeoCurve(southRing, 1.016, 0x10b981, 0.45);
      }
      if (osintEnabled.cables) {
        for (const cable of osint.cables.cables) {
          for (let i = 0; i < cable.path.length - 1; i++) {
            const [lat1, lon1] = cable.path[i];
            const [lat2, lon2] = cable.path[i + 1];
            addGeoCurve(generateGreatCircleArc(lat1, lon1, lat2, lon2, 18), 1.006, 0x10b981, 0.5);
          }
        }
        addMarkerBatch(osint.cables.items, 0x22c55e, 0.0125, 0.018, 'diamond');
      }
    }

    if (selectedEntity?.kind === 'satellite' && selectedEntity.orbitTrack.length > 1) {
      const r = 1.0 + Math.min(0.45, Math.max(0.05, selectedEntity.altitudeKm / 4500));
      addGeoCurve(
        selectedEntity.orbitTrack.map((p) => [p.lat, p.lon]),
        r,
        0xa78bfa,
        0.8,
      );
    }

    if (rulerWaypoints.length > 0) {
      for (let i = 0; i < rulerWaypoints.length; i++) {
        const wp = rulerWaypoints[i];
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(0.013, 12, 12),
          new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
        );
        latLonToVec3(wp.lat, wp.lon, 1.015, _vA);
        dot.position.copy(_vA);
        group.add(dot);
        if (i > 0) {
          const prev = rulerWaypoints[i - 1];
          addGeoCurve(
            generateGreatCircleArc(prev.lat, prev.lon, wp.lat, wp.lon, 48),
            1.014,
            0xf59e0b,
            0.92,
          );
        }
      }
    }

    if (radiusScan) {
      addGeoCurve(generateGeodesicCircle(radiusScan.lat, radiusScan.lon, radiusScan.radiusKm, 64), 1.012, 0x10b981, 0.9);
      addGeoCurve(generateGeodesicCircle(radiusScan.lat, radiusScan.lon, radiusScan.radiusKm * 0.5, 48), 1.011, 0x10b981, 0.4);
    }

    if (probeCoords) {
      const pinGeo = new THREE.CylinderGeometry(0.0025, 0.0025, 0.08, 8);
      const pinMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
      const pin = new THREE.Mesh(pinGeo, pinMat);
      latLonToVec3(probeCoords.lat, probeCoords.lon, 1.04, _vA);
      _vB.copy(_vA).normalize();
      pin.position.copy(_vA);
      pin.quaternion.setFromUnitVectors(_up, _vB);
      group.add(pin);

      const ringGeo = new THREE.RingGeometry(0.018, 0.025, 28);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x34d399,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      latLonToVec3(probeCoords.lat, probeCoords.lon, 1.01, _vA);
      ring.position.copy(_vA);
      ring.lookAt(_vA.clone().multiplyScalar(2));
      group.add(ring);
    }
  }, [osint, osintEnabled, selectedEntity, probeCoords, rulerWaypoints, radiusScan]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const glCanvas = document.createElement('canvas');
    const contextAttrs: WebGLContextAttributes = {
      antialias: true,
      alpha: false,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false,
    };
    const glCtx =
      (glCanvas.getContext('webgl2', contextAttrs) as WebGL2RenderingContext | null) ||
      (glCanvas.getContext('webgl', contextAttrs) as WebGLRenderingContext | null);

    if (!glCtx || glCtx.isContextLost()) {
      setWebglUnavailable(true);
      propsRef.current.onWebglUnavailable?.();
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: glCanvas,
        context: glCtx,
        antialias: true,
        powerPreference: 'default',
      });
    } catch {
      setWebglUnavailable(true);
      propsRef.current.onWebglUnavailable?.();
      return;
    }

    const initialGl = renderer.getContext();
    if (!initialGl || initialGl.isContextLost()) {
      renderer.dispose();
      setWebglUnavailable(true);
      propsRef.current.onWebglUnavailable?.();
      return;
    }

    const isSoftwareGl = isSoftwareGlContext(initialGl);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020305);
    scene.fog = new THREE.FogExp2(0x020305, 0.038);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    latLonToVec3(cameraTarget.lat, cameraTarget.lon, 2.75, camera.position);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    let envRT: THREE.WebGLRenderTarget | null = null;
    if (!initialGl.isContextLost()) {
      const roomEnv = new RoomEnvironment();
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      envRT = pmremGenerator.fromScene(roomEnv, 0.04);
      scene.environment = envRT.texture;
      pmremGenerator.dispose();
      roomEnv.dispose();
    }

    const hemi = new THREE.HemisphereLight(0xd1fae5, 0x050907, 1.35);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.95);
    keyLight.position.set(5, 3, 4);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x10b981, 0.85);
    rimLight.position.set(-4, -2, -5);
    scene.add(rimLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.22;
    controls.maxDistance = 4.2;
    controls.rotateSpeed = 0.65;
    controls.zoomSpeed = 0.85;

    controls.addEventListener('start', () => {
      flyTargetRef.current.active = false;
    });

    controls.addEventListener('end', () => {
      const { lat, lon } = vec3ToLatLon(camera.position);
      const dist = camera.position.length();
      const zoom = Math.max(1, Math.min(8, (3.2 - dist) / 0.25 + 1));
      lastExternalTargetRef.current = `${lat.toFixed(2)}:${lon.toFixed(2)}:${zoom.toFixed(2)}`;
      propsRef.current.onCameraMove({ lat, lon, zoom });
    });

    const globeGroup = new THREE.Group();
    scene.add(globeGroup);

    // 1. Satellite / OSM / Topographic Base Earth Sphere + Topographic Bump Relief
    const maxTexSize = renderer.capabilities.maxTextureSize || 2048;
    const baseWidth = isSoftwareGl || maxTexSize < 4096 ? 2048 : 4096;
    const baseCanvas = createBaseEarthCanvas(baseWidth, baseWidth / 2);
    const baseTexture = new THREE.CanvasTexture(baseCanvas);
    baseTexture.colorSpace = THREE.SRGBColorSpace;
    baseTexture.anisotropy = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
    baseTexRef.current = { canvas: baseCanvas, tex: baseTexture };

    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = 1024;
    bumpCanvas.height = 512;
    const bumpTex = new THREE.CanvasTexture(bumpCanvas);
    const bumpCtrl = new AbortController();
    buildTopographicBumpCanvas(
      bumpCanvas,
      () => {
        bumpTex.needsUpdate = true;
      },
      bumpCtrl.signal,
    );

    const earthGeo = new THREE.SphereGeometry(1, 96, 64);
    const earthMat = new THREE.MeshStandardMaterial({
      map: baseTexture,
      bumpMap: bumpTex,
      bumpScale: 0.024,
      roughness: 0.78,
      metalness: 0.08,
    });
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    globeGroup.add(earthMesh);

    // Trigger initial satellite/OSM stitch for current basemap
    const initBasemapCtrl = new AbortController();
    stitchProviderToEquirectangularCanvas(
      baseCanvas,
      propsRef.current.basemap,
      { showLabels: propsRef.current.showLabels, showBorders: propsRef.current.showBorders },
      () => {
        baseTexture.needsUpdate = true;
      },
      initBasemapCtrl.signal,
    );

    // 2. Dynamic NWP Weather / Isobars / Terminator Sphere (1024x512)
    const weatherCanvas = document.createElement('canvas');
    weatherCanvas.width = 1024;
    weatherCanvas.height = 512;
    paintWeatherEquirectangularCanvas(
      weatherCanvas,
      propsRef.current.weatherGrid,
      propsRef.current.activeLayer,
      {
        showIsobars: propsRef.current.showIsobars,
        showTerminator: propsRef.current.showTerminator,
        timestamp: propsRef.current.timestamp,
      },
    );
    const weatherTex = new THREE.CanvasTexture(weatherCanvas);
    weatherTex.colorSpace = THREE.SRGBColorSpace;

    const weatherGeo = new THREE.SphereGeometry(1.005, 80, 52);
    const weatherMat = new THREE.MeshBasicMaterial({
      map: weatherTex,
      transparent: true,
      opacity: propsRef.current.weatherOpacity,
      depthWrite: false,
    });
    weatherTexRef.current = { canvas: weatherCanvas, tex: weatherTex, mat: weatherMat };
    globeGroup.add(new THREE.Mesh(weatherGeo, weatherMat));

    // 3. Dedicated Real Satellite Cloud IR / Dual-Pass RainViewer Radar Cross-Fade Spheres
    const satOverlayCanvas = document.createElement('canvas');
    satOverlayCanvas.width = 1024;
    satOverlayCanvas.height = 512;
    const satOverlayTex = new THREE.CanvasTexture(satOverlayCanvas);
    satOverlayTex.colorSpace = THREE.SRGBColorSpace;
    const satOverlayAGeo = new THREE.SphereGeometry(1.0085, 80, 52);
    const satOverlayAMat = new THREE.MeshBasicMaterial({
      map: satOverlayTex,
      transparent: true,
      depthWrite: false,
    });
    const satOverlayAMesh = new THREE.Mesh(satOverlayAGeo, satOverlayAMat);
    satOverlayAMesh.visible = false;
    satOverlayARef.current = {
      canvas: satOverlayCanvas,
      tex: satOverlayTex,
      mat: satOverlayAMat,
      mesh: satOverlayAMesh,
    };
    globeGroup.add(satOverlayAMesh);

    const satOverlayBGeo = new THREE.SphereGeometry(1.0095, 80, 52);
    const satOverlayBMat = new THREE.MeshBasicMaterial({
      map: null,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const satOverlayBMesh = new THREE.Mesh(satOverlayBGeo, satOverlayBMat);
    satOverlayBMesh.visible = false;
    satOverlayBRef.current = {
      mat: satOverlayBMat,
      mesh: satOverlayBMesh,
    };
    globeGroup.add(satOverlayBMesh);

    // 4. Atmospheric Fresnel Rim Glow
    const atmosGeo = new THREE.SphereGeometry(1.055, 48, 32);
    const atmosMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec3 vNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        void main() {
          float ndot = clamp(0.62 - dot(normalize(vNormal), vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
          float intensity = pow(ndot, 3.2);
          gl_FragColor = vec4(0.06, 0.72, 0.48, 0.34) * intensity;
        }
      `,
    });
    globeGroup.add(new THREE.Mesh(atmosGeo, atmosMat));

    // 5. Starfield
    const starCount = 750;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 18 + Math.random() * 25;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({ color: 0x64748b, size: 0.055, transparent: true, opacity: 0.55 });
    scene.add(new THREE.Points(starGeo, starMat));

    // 6. 3D Animated Wind Streamlines
    const windCount = 1900;
    const windCoords = new Float32Array(windCount * 2);
    const windAges = new Float32Array(windCount);
    for (let i = 0; i < windCount; i++) {
      windCoords[i * 2] = Math.random() * 140 - 70;
      windCoords[i * 2 + 1] = Math.random() * 360 - 180;
      windAges[i] = Math.random() * 100;
    }
    const windLinePositions = new Float32Array(windCount * 6);
    const windGeo = new THREE.BufferGeometry();
    windGeo.setAttribute('position', new THREE.BufferAttribute(windLinePositions, 3));
    const windMat = new THREE.LineBasicMaterial({
      color: 0xa7f3d0,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    const windLines = new THREE.LineSegments(windGeo, windMat);
    windLines.visible = propsRef.current.showWindParticles;
    windLines.frustumCulled = false;
    globeGroup.add(windLines);
    windLinesRef.current = windLines;

    const osintGroup = new THREE.Group();
    globeGroup.add(osintGroup);
    osintGroupRef.current = osintGroup;

    let contextIsLost = renderer.getContext().isContextLost();

    if (!isSoftwareGl && !contextIsLost) {
      renderer.compile(scene, camera);
    }

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNdc, camera);
      if (propsRef.current.interactionTool === 'probe') {
        const targets = pickTargetsRef.current.map((t) => t.mesh);
        if (targets.length > 0) {
          const hits = raycaster.intersectObjects(targets, false);
          if (hits.length > 0) {
            const hitMesh = hits[0].object;
            const match = pickTargetsRef.current.find((t) => t.mesh === hitMesh);
            if (match) {
              propsRef.current.onSelectEntity(match.entity);
              return;
            }
          }
        }
      }

      const earthHit = raycaster.intersectObject(earthMesh, false);
      if (earthHit.length > 0) {
        const { lat, lon } = vec3ToLatLon(earthHit[0].point);
        propsRef.current.onSelectLocation(lat, lon);
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextIsLost = true;
      setContextLost(true);
    };
    const onContextRestored = () => {
      contextIsLost = false;
      setContextLost(false);
      baseTexture.needsUpdate = true;
      bumpTex.needsUpdate = true;
      weatherTex.needsUpdate = true;
      satOverlayTex.needsUpdate = true;
      for (const item of radarFrameCacheRef.current.values()) {
        item.tex.needsUpdate = true;
      }
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let disposed = false;
    const timer = new THREE.Timer();
    timer.connect(document);

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (disposed || contextIsLost || gl.isContextLost()) {
        frameId = window.setTimeout(cb, 250);
        return;
      }
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed || contextIsLost || gl.isContextLost()) {
          try {
            gl.deleteSync(sync);
          } catch {
            // ignore on lost context
          }
          if (!disposed) {
            frameId = window.setTimeout(cb, 250);
          }
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = (timestamp?: number) => {
      if (disposed) return;
      const gl = renderer.getContext();
      if (contextIsLost || gl.isContextLost()) {
        frameId = window.setTimeout(() => tick(), 250);
        return;
      }
      timer.update(timestamp);
      const delta = Math.min(0.1, timer.getDelta());

      if (flyTargetRef.current.active) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, flyTargetRef.current.pos.x, 5.5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, flyTargetRef.current.pos.y, 5.5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, flyTargetRef.current.pos.z, 5.5, delta);
        camera.lookAt(0, 0, 0);
        if (camera.position.distanceTo(flyTargetRef.current.pos) < 0.01) {
          flyTargetRef.current.active = false;
        }
      }

      controls.update();

      if (windLines.visible && propsRef.current.weatherGrid) {
        const grid = propsRef.current.weatherGrid;
        const posAttr = windGeo.getAttribute('position') as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const stepScale = delta * 0.11;
        const activeCount = Math.min(
          windCount,
          Math.max(250, Math.round(1250 * (propsRef.current.particleDensity ?? 1))),
        );
        windGeo.setDrawRange(0, activeCount * 2);

        for (let i = 0; i < activeCount; i++) {
          const lat = windCoords[i * 2];
          const lon = windCoords[i * 2 + 1];
          windAges[i] += delta * 24;

          const sampled = sampleWeatherField(grid, lat, lon);
          const u = sampled ? sampled.windU : 18;
          const v = sampled ? sampled.windV : 2;

          const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
          const dLon = (u * stepScale) / cosLat;
          const dLat = v * stepScale;

          latLonToVec3(lat, lon, 1.012, _vA);
          const nextLat = lat + dLat;
          const nextLon = ((((lon + dLon + 180) % 360) + 360) % 360) - 180;
          latLonToVec3(nextLat, nextLon, 1.012, _vB);
          _vB.sub(_vA).multiplyScalar(2.4).add(_vA);

          const o = i * 6;
          arr[o] = _vA.x;
          arr[o + 1] = _vA.y;
          arr[o + 2] = _vA.z;
          arr[o + 3] = _vB.x;
          arr[o + 4] = _vB.y;
          arr[o + 5] = _vB.z;

          if (windAges[i] > 100 || Math.abs(nextLat) > 74) {
            windCoords[i * 2] = Math.random() * 140 - 70;
            windCoords[i * 2 + 1] = Math.random() * 360 - 180;
            windAges[i] = 0;
          } else {
            windCoords[i * 2] = nextLat;
            windCoords[i * 2 + 1] = nextLon;
          }
        }
        posAttr.needsUpdate = true;
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      bumpCtrl.abort();
      initBasemapCtrl.abort();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      timer.dispose();
      controls.dispose();
      while (osintGroup.children.length > 0) {
        const child = osintGroup.children[0];
        osintGroup.remove(child);
        if (child instanceof THREE.InstancedMesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach((m) => m.dispose());
          } else {
            child.material.dispose();
          }
          child.dispose();
        } else if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach((m) => m.dispose());
          } else {
            child.material.dispose();
          }
        }
      }
      pickTargetsRef.current = [];
      baseTexRef.current = null;
      weatherTexRef.current = null;
      satOverlayARef.current = null;
      satOverlayBRef.current = null;
      osintGroupRef.current = null;
      windLinesRef.current = null;

      envRT?.dispose();
      baseTexture.dispose();
      bumpTex.dispose();
      weatherTex.dispose();
      satOverlayTex.dispose();
      for (const item of radarFrameCacheRef.current.values()) {
        item.ctrl.abort();
        item.tex.dispose();
      }
      radarFrameCacheRef.current.clear();
      earthGeo.dispose();
      earthMat.dispose();
      weatherGeo.dispose();
      weatherMat.dispose();
      satOverlayAGeo.dispose();
      satOverlayAMat.dispose();
      satOverlayBGeo.dispose();
      satOverlayBMat.dispose();
      atmosGeo.dispose();
      atmosMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      windGeo.dispose();
      windMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-full bg-[#020305]">
      <div ref={mountRef} className="w-full h-full cursor-crosshair" />
      {(contextLost || webglUnavailable) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#020305]/95 text-emerald-300 text-sm px-6 text-center">
          <p>
            {webglUnavailable
              ? '3D WebGL context was blocked by the browser session.'
              : 'Restoring 3D WebGL Earth renderer...'}
          </p>
          {onWebglUnavailable && (
            <button
              type="button"
              onClick={onWebglUnavailable}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold transition-colors"
            >
              Switch to 2D Map Engine
            </button>
          )}
        </div>
      )}
    </div>
  );
}
