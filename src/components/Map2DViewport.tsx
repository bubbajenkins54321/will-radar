import { useEffect, useRef, useState } from 'react';
import { BASEMAP_PROVIDERS } from '../data/ventuskyCatalog.ts';
import type {
  BasemapProviderId,
  CameraTarget,
  InteractionToolMode,
  OsintBundle,
  OsintLayerId,
  RadarCrossfadeState,
  RadarResponse,
  SelectedEntity,
  UnitPreferences,
  WeatherGridResponse,
  WeatherLayerId,
} from '../types/platform.ts';
import {
  drawMercatorTileToEquirect,
  getCachedTileSync,
  latToMercatorY,
} from '../utils/globeTextureBuilder.ts';
import {
  formatPressure,
  formatTemp,
  formatWind,
  generateGeodesicCircle,
  generateGreatCircleArc,
  haversineKm,
  paintWeatherEquirectangularCanvas,
  sampleWeatherField,
} from '../utils/weatherMath.ts';
import {
  fetchHighRes10mWorldData,
  getCached10mWorldData,
  getWorldVectorData,
  type WorldVectorData,
} from '../utils/worldGeo.ts';

interface Map2DViewportProps {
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
  highRes10m: boolean;
  timestamp: string;
  units: UnitPreferences;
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
}

interface HoverReadout {
  x: number;
  y: number;
  lat: number;
  lon: number;
  entityLabel?: string;
  tempText?: string;
  windText?: string;
  pressureText?: string;
}

export default function Map2DViewport({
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
  highRes10m,
  timestamp,
  units,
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
}: Map2DViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const weatherOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const world10mRef = useRef<WorldVectorData | null>(getCached10mWorldData());
  const [hover, setHover] = useState<HoverReadout | null>(null);

  const viewRef = useRef({
    centerLon: cameraTarget.lon,
    centerLat: cameraTarget.lat,
    zoom: cameraTarget.zoom,
    targetLon: cameraTarget.lon,
    targetLat: cameraTarget.lat,
    targetZoom: cameraTarget.zoom,
  });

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
    highRes10m,
    timestamp,
    units,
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
    highRes10m,
    timestamp,
    units,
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
  };

  useEffect(() => {
    viewRef.current.targetLon = cameraTarget.lon;
    viewRef.current.targetLat = cameraTarget.lat;
    viewRef.current.targetZoom = cameraTarget.zoom;
  }, [cameraTarget]);

  useEffect(() => {
    if ((highRes10m || cameraTarget.zoom >= 3.0) && !world10mRef.current) {
      fetchHighRes10mWorldData().then((data) => {
        if (data.resolution === '10m') {
          world10mRef.current = data;
        }
      });
    }
  }, [highRes10m, cameraTarget.zoom]);

  useEffect(() => {
    if (!weatherOffscreenRef.current) {
      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 512;
      weatherOffscreenRef.current = c;
    }
    paintWeatherEquirectangularCanvas(weatherOffscreenRef.current, weatherGrid, activeLayer, {
      showIsobars,
      showTerminator,
      timestamp,
    });
  }, [weatherGrid, activeLayer, showIsobars, showTerminator, timestamp]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const world50m = getWorldVectorData();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const particleCount = 2600;
    const particles = Array.from({ length: particleCount }, () => ({
      lat: Math.random() * 144 - 72,
      lon: Math.random() * 360 - 180,
      prevLat: 0,
      prevLon: 0,
      age: Math.random() * 90,
    }));
    particles.forEach((p) => {
      p.prevLat = p.lat;
      p.prevLon = p.lon;
    });

    const getWorldDims = (w: number, zoom: number) => {
      const worldWidth = Math.max(w, w * 0.9 * Math.pow(2, zoom - 1));
      const worldHeight = worldWidth * 0.5;
      return { worldWidth, worldHeight };
    };

    const project = (lat: number, lon: number, w: number, h: number) => {
      const v = viewRef.current;
      const { worldWidth, worldHeight } = getWorldDims(w, v.zoom);
      const cx = w / 2;
      const cy = h / 2;
      let dLon = lon - v.centerLon;
      if (dLon > 180) dLon -= 360;
      if (dLon < -180) dLon += 360;
      const x = cx + (dLon / 360) * worldWidth;
      const y = cy + ((v.centerLat - lat) / 180) * worldHeight;
      return { x, y, worldWidth, worldHeight };
    };

    const unproject = (sx: number, sy: number, w: number, h: number) => {
      const v = viewRef.current;
      const { worldWidth, worldHeight } = getWorldDims(w, v.zoom);
      const cx = w / 2;
      const cy = h / 2;
      let lon = v.centerLon + ((sx - cx) / worldWidth) * 360;
      lon = ((((lon + 180) % 360) + 360) % 360) - 180;
      const lat = Math.max(-85, Math.min(85, v.centerLat - ((sy - cy) / worldHeight) * 180));
      return { lat, lon };
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    let dragging = false;
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;

    const getScreenEntities = (w: number, h: number) => {
      const p = propsRef.current;
      const hits: Array<{ x: number; y: number; entity: SelectedEntity }> = [];
      if (!p.osint) return hits;

      const pushList = (list: SelectedEntity[]) => {
        for (const ent of list) {
          const pt = project(ent.lat, ent.lon, w, h);
          if (pt.x >= -20 && pt.x <= w + 20 && pt.y >= -20 && pt.y <= h + 20) {
            hits.push({ x: pt.x, y: pt.y, entity: ent });
          }
        }
      };

      if (p.osintEnabled.flights) pushList(p.osint.flights.items);
      if (p.osintEnabled.satellites) pushList(p.osint.satellites.items);
      if (p.osintEnabled.maritime) pushList(p.osint.maritime.items);
      if (p.osintEnabled.earthquakes) pushList(p.osint.earthquakes.items);
      if (p.osintEnabled.wildfires) pushList(p.osint.wildfires.items);
      if (p.osintEnabled.cctv) pushList(p.osint.cctv.items);
      if (p.osintEnabled.news) pushList(p.osint.news.items);
      if (p.osintEnabled.spaceweather) pushList(p.osint.spaceweather.items);
      if (p.osintEnabled.cables) pushList(p.osint.cables.items);
      return hits;
    };

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      downX = e.clientX;
      downY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const w = rect.width;
      const h = rect.height;

      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        const v = viewRef.current;
        const { worldWidth, worldHeight } = getWorldDims(w, v.zoom);
        v.centerLon = ((((v.centerLon - (dx / worldWidth) * 360 + 180) % 360) + 360) % 360) - 180;
        v.centerLat = Math.max(-78, Math.min(78, v.centerLat + (dy / worldHeight) * 180));
        v.targetLon = v.centerLon;
        v.targetLat = v.centerLat;
        return;
      }

      const { lat, lon } = unproject(sx, sy, w, h);
      const hits = getScreenEntities(w, h);
      let nearestLabel: string | undefined;
      for (const hit of hits) {
        if (Math.hypot(hit.x - sx, hit.y - sy) < 12) {
          const ent = hit.entity;
          nearestLabel =
            ent.kind === 'flight'
              ? `${ent.callsign} (${Math.round(ent.altitudeM)}m)`
              : ent.kind === 'satellite'
                ? `${ent.name} (${ent.altitudeKm}km)`
                : ent.kind === 'earthquake'
                  ? `M${ent.magnitude} · ${ent.place}`
                  : ent.kind === 'maritime'
                    ? `${ent.name} · ${ent.chokepoint}`
                    : ent.kind === 'cctv'
                      ? `${ent.city} · ${ent.name}`
                      : ent.kind === 'spaceweather'
                        ? `${ent.name} · ${ent.severity}`
                        : ent.kind === 'cables'
                          ? `${ent.title} (${ent.asn})`
                          : ent.kind === 'wildfire' || ent.kind === 'news'
                            ? ent.title
                            : ent.label;
          break;
        }
      }

      const sampled = sampleWeatherField(propsRef.current.weatherGrid, lat, lon);
      setHover({
        x: sx,
        y: sy,
        lat,
        lon,
        entityLabel: nearestLabel,
        tempText: sampled ? formatTemp(sampled.tempC, propsRef.current.units) : undefined,
        windText: sampled ? formatWind(sampled.windSpeedKmh, propsRef.current.units) : undefined,
        pressureText: sampled ? formatPressure(sampled.pressureHpa, propsRef.current.units) : undefined,
      });
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved > 5) {
        propsRef.current.onCameraMove({
          lat: viewRef.current.centerLat,
          lon: viewRef.current.centerLon,
          zoom: viewRef.current.zoom,
        });
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (propsRef.current.interactionTool === 'probe') {
        const hits = getScreenEntities(rect.width, rect.height);
        for (const hit of hits) {
          if (Math.hypot(hit.x - sx, hit.y - sy) < 13) {
            propsRef.current.onSelectEntity(hit.entity);
            return;
          }
        }
      }

      const { lat, lon } = unproject(sx, sy, rect.width, rect.height);
      propsRef.current.onSelectLocation(lat, lon);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.42 : -0.42;
      const nextZoom = Math.max(1, Math.min(11, viewRef.current.targetZoom + step));
      viewRef.current.targetZoom = nextZoom;
      propsRef.current.onCameraMove({
        lat: viewRef.current.targetLat,
        lon: viewRef.current.targetLon,
        zoom: nextZoom,
      });
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    let rafId = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;

      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const v = viewRef.current;
      const p = propsRef.current;

      const lerpFactor = 1 - Math.exp(-9 * dt);
      v.centerLat += (v.targetLat - v.centerLat) * lerpFactor;
      v.zoom += (v.targetZoom - v.zoom) * lerpFactor;
      let dLonTarget = v.targetLon - v.centerLon;
      if (dLonTarget > 180) dLonTarget -= 360;
      if (dLonTarget < -180) dLonTarget += 360;
      v.centerLon = ((((v.centerLon + dLonTarget * lerpFactor + 180) % 360) + 360) % 360) - 180;

      // 1. Pitch-Black Backdrop
      ctx.fillStyle = '#020305';
      ctx.fillRect(0, 0, w, h);

      const { worldWidth, worldHeight } = getWorldDims(w, v.zoom);
      const originX = w / 2 - ((v.centerLon + 180) / 360) * worldWidth;
      const originY = h / 2 - ((90 - v.centerLat) / 180) * worldHeight;
      const wrapOffsets = [-worldWidth, 0, worldWidth];

      const activeWorld =
        (p.highRes10m || v.zoom >= 3.0) && world10mRef.current ? world10mRef.current : world50m;

      // 2. Vector Landmass Fallback (visible underneath while high-zoom tiles stream)
      if (p.basemap === 'stealth_vector' || p.basemap === 'carto_dark') {
        ctx.fillStyle = '#09100C';
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.34)';
        ctx.lineWidth = v.zoom >= 3 ? 0.75 : 0.9;
        for (const offset of wrapOffsets) {
          const baseX = originX + offset;
          if (baseX > w || baseX + worldWidth < 0) continue;
          for (const ring of activeWorld.landPolygons) {
            if (ring.coords.length < 3) continue;
            ctx.beginPath();
            for (let i = 0; i < ring.coords.length; i++) {
              const [lon, lat] = ring.coords[i];
              const x = baseX + ((lon + 180) / 360) * worldWidth;
              const y = originY + ((90 - lat) / 180) * worldHeight;
              if (i === 0 || Math.abs(lon - ring.coords[i - 1][0]) > 180) {
                ctx.moveTo(x, y);
              } else {
                ctx.lineTo(x, y);
              }
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
        }
      }

      // 3. Real Satellite Photography / OpenStreetMap / OpenTopoMap / CARTO Tiles
      const providerSpec = BASEMAP_PROVIDERS.find((b) => b.id === p.basemap);
      if (p.basemap !== 'stealth_vector' && providerSpec) {
        const idealZ = Math.max(2, Math.round(Math.log2(worldWidth / 256)));
        const z = Math.min(providerSpec.maxZoom, idealZ);
        const n = 1 << z;
        const topLat = Math.min(84.5, v.centerLat + (h / 2 / worldHeight) * 180);
        const botLat = Math.max(-84.5, v.centerLat - (h / 2 / worldHeight) * 180);
        const tyMin = Math.max(0, Math.floor(latToMercatorY(topLat) * n));
        const tyMax = Math.min(n - 1, Math.floor(latToMercatorY(botLat) * n));
        const strips = z >= 6 ? 4 : 10;

        for (const offset of wrapOffsets) {
          const baseX = originX + offset;
          if (baseX > w || baseX + worldWidth < 0) continue;
          for (let tx = 0; tx < n; tx++) {
            const x0 = baseX + (tx / n) * worldWidth;
            const x1 = baseX + ((tx + 1) / n) * worldWidth;
            if (x1 < 0 || x0 > w) continue;
            for (let ty = tyMin; ty <= tyMax; ty++) {
              const tileUrl = `/api/tiles/${p.basemap}/${z}/${tx}/${ty}`;
              const img = getCachedTileSync(tileUrl);
              if (img) {
                drawMercatorTileToEquirect(ctx, img, z, tx, ty, baseX, originY, worldWidth, worldHeight, strips);
              } else if (z > 2) {
                // Fallback to parent tile z-1 so zooming never shows blank black gaps
                const pz = Math.max(2, z - 2);
                const shift = z - pz;
                const ptx = tx >> shift;
                const pty = ty >> shift;
                const pImg = getCachedTileSync(`/api/tiles/${p.basemap}/${pz}/${ptx}/${pty}`);
                if (pImg) {
                  drawMercatorTileToEquirect(ctx, pImg, pz, ptx, pty, baseX, originY, worldWidth, worldHeight, 8);
                }
              }
            }
          }
        }

        // Optional Place/Road Labels over Photographic Basemaps
        if (p.showLabels && providerSpec.isPhotographic) {
          const lz = Math.min(12, z);
          const ln = 1 << lz;
          const ltyMin = Math.max(0, Math.floor(latToMercatorY(topLat) * ln));
          const ltyMax = Math.min(ln - 1, Math.floor(latToMercatorY(botLat) * ln));
          for (const offset of wrapOffsets) {
            const baseX = originX + offset;
            if (baseX > w || baseX + worldWidth < 0) continue;
            for (let tx = 0; tx < ln; tx++) {
              const x0 = baseX + (tx / ln) * worldWidth;
              const x1 = baseX + ((tx + 1) / ln) * worldWidth;
              if (x1 < 0 || x0 > w) continue;
              for (let ty = ltyMin; ty <= ltyMax; ty++) {
                const lblImg = getCachedTileSync(`/api/tiles/carto_labels/${lz}/${tx}/${ty}`);
                if (lblImg) {
                  drawMercatorTileToEquirect(ctx, lblImg, lz, tx, ty, baseX, originY, worldWidth, worldHeight, strips);
                }
              }
            }
          }
        }
      }

      // 4. Optional Vector Coastline & Border Overlay (50m / 10m)
      if (p.showBorders && p.basemap !== 'stealth_vector') {
        ctx.strokeStyle = 'rgba(167, 243, 208, 0.34)';
        ctx.lineWidth = v.zoom >= 3 ? 0.75 : 0.9;
        for (const offset of wrapOffsets) {
          const baseX = originX + offset;
          if (baseX > w || baseX + worldWidth < 0) continue;
          for (const ring of activeWorld.landPolygons) {
            if (ring.coords.length < 3) continue;
            ctx.beginPath();
            for (let i = 0; i < ring.coords.length; i++) {
              const [lon, lat] = ring.coords[i];
              const x = baseX + ((lon + 180) / 360) * worldWidth;
              const y = originY + ((90 - lat) / 180) * worldHeight;
              if (i === 0 || Math.abs(lon - ring.coords[i - 1][0]) > 180) {
                ctx.moveTo(x, y);
              } else {
                ctx.lineTo(x, y);
              }
            }
            ctx.closePath();
            ctx.stroke();
          }
        }
      }

      // 5. Night-Vision Emerald Graticule
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.09)';
      ctx.lineWidth = 1;
      for (const offset of wrapOffsets) {
        const baseX = originX + offset;
        if (baseX > w || baseX + worldWidth < 0) continue;
        for (let lon = -180; lon <= 180; lon += 30) {
          const x = baseX + ((lon + 180) / 360) * worldWidth;
          ctx.beginPath();
          ctx.moveTo(x, originY);
          ctx.lineTo(x, originY + worldHeight);
          ctx.stroke();
        }
        for (let lat = -60; lat <= 60; lat += 30) {
          const y = originY + ((90 - lat) / 180) * worldHeight;
          ctx.beginPath();
          ctx.moveTo(baseX, y);
          ctx.lineTo(baseX + worldWidth, y);
          ctx.stroke();
        }
      }

      // 6. Ventusky 1024x512 NWP Weather / Isobars / Terminator Overlay
      if (weatherOffscreenRef.current && p.weatherOpacity > 0.01) {
        ctx.save();
        ctx.globalAlpha = p.weatherOpacity;
        for (const offset of wrapOffsets) {
          const baseX = originX + offset;
          if (baseX > w || baseX + worldWidth < 0) continue;
          ctx.drawImage(weatherOffscreenRef.current, baseX, originY, worldWidth, worldHeight);
        }
        ctx.restore();
      }

      // 7. Real RainViewer Radar (Smooth Cross-Fade) or NASA MODIS IR Satellite Tiles Overlay
      const showLiveRadarTiles = p.activeLayer === 'radar' && p.radar?.frames.length;
      const showSatIrTiles = p.activeLayer === 'satellite' || p.activeLayer === 'clouds';
      if (showLiveRadarTiles || showSatIrTiles) {
        const maxLayerZ = showLiveRadarTiles ? 8 : 7;
        const oz = Math.max(2, Math.min(maxLayerZ, Math.round(Math.log2(worldWidth / 256))));
        const on = 1 << oz;
        const topLat = Math.min(84, v.centerLat + (h / 2 / worldHeight) * 180);
        const botLat = Math.max(-84, v.centerLat - (h / 2 / worldHeight) * 180);
        const otyMin = Math.max(0, Math.floor(latToMercatorY(topLat) * on));
        const otyMax = Math.min(on - 1, Math.floor(latToMercatorY(botLat) * on));

        const drawRadarFramePass = (framePath: string, alpha: number, drawFrame: boolean) => {
          ctx.save();
          ctx.globalAlpha = alpha;
          for (const offset of wrapOffsets) {
            const baseX = originX + offset;
            if (baseX > w || baseX + worldWidth < 0) continue;
            for (let tx = 0; tx < on; tx++) {
              const x0 = baseX + (tx / on) * worldWidth;
              const x1 = baseX + ((tx + 1) / on) * worldWidth;
              if (x1 < 0 || x0 > w) continue;
              for (let ty = otyMin; ty <= otyMax; ty++) {
                const url = `/api/tiles/rainviewer/${oz}/${tx}/${ty}?path=${encodeURIComponent(framePath)}`;
                const img = getCachedTileSync(url);
                if (drawFrame && img) {
                  drawMercatorTileToEquirect(ctx, img, oz, tx, ty, baseX, originY, worldWidth, worldHeight, 8);
                }
              }
            }
          }
          ctx.restore();
        };

        if (showLiveRadarTiles) {
          const frameAPath = p.radarTransition?.frameA.path ?? p.radar?.frames[p.radar.frames.length - 1]?.path;
          const frameBPath = p.radarTransition?.frameB.path ?? frameAPath;
          const blend = p.radarTransition ? Math.max(0, Math.min(1, p.radarTransition.blend)) : 0;
          const hasPair = Boolean(frameAPath && frameBPath && frameBPath !== frameAPath);

          if (frameAPath) {
            const alphaA = hasPair ? 0.82 * (1 - blend) : 0.82;
            if (alphaA > 0.005) {
              drawRadarFramePass(frameAPath, alphaA, true);
            }
          }
          if (hasPair && frameBPath) {
            const alphaB = 0.82 * blend;
            // Always trigger getCachedTileSync for frameB to pre-warm tiles at current zoom before fade peaks
            drawRadarFramePass(frameBPath, alphaB, alphaB > 0.005);
          }
        } else {
          ctx.save();
          ctx.globalAlpha = Math.min(0.75, p.weatherOpacity + 0.12);
          for (const offset of wrapOffsets) {
            const baseX = originX + offset;
            if (baseX > w || baseX + worldWidth < 0) continue;
            for (let tx = 0; tx < on; tx++) {
              const x0 = baseX + (tx / on) * worldWidth;
              const x1 = baseX + ((tx + 1) / on) * worldWidth;
              if (x1 < 0 || x0 > w) continue;
              for (let ty = otyMin; ty <= otyMax; ty++) {
                const url = `/api/tiles/nasa_clouds_ir/${oz}/${tx}/${ty}`;
                const img = getCachedTileSync(url);
                if (img) {
                  drawMercatorTileToEquirect(ctx, img, oz, tx, ty, baseX, originY, worldWidth, worldHeight, 8);
                }
              }
            }
          }
          ctx.restore();
        }
      }

      // 8. 2D Animated Fluid Wind Particles
      if (p.showWindParticles && p.weatherGrid) {
        ctx.strokeStyle = 'rgba(167, 243, 208, 0.62)';
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        const advectScale = dt * 0.14;
        const activeCount = Math.min(
          particles.length,
          Math.max(300, Math.round(1700 * (p.particleDensity ?? 1))),
        );

        for (let i = 0; i < activeCount; i++) {
          const pt = particles[i];
          pt.age += dt * 26;
          pt.prevLat = pt.lat;
          pt.prevLon = pt.lon;

          const sampled = sampleWeatherField(p.weatherGrid, pt.lat, pt.lon);
          const u = sampled ? sampled.windU : 16;
          const vWind = sampled ? sampled.windV : 2;
          const cosLat = Math.max(0.25, Math.cos((pt.lat * Math.PI) / 180));
          pt.lon += (u * advectScale) / cosLat;
          pt.lat += vWind * advectScale;

          if (pt.age > 90 || Math.abs(pt.lat) > 74 || pt.lon > 180 || pt.lon < -180) {
            pt.lat = Math.random() * 140 - 70;
            pt.lon = Math.random() * 360 - 180;
            pt.prevLat = pt.lat;
            pt.prevLon = pt.lon;
            pt.age = 0;
            continue;
          }

          const s0 = project(pt.prevLat, pt.prevLon, w, h);
          const s1 = project(pt.lat, pt.lon, w, h);
          if (
            s0.x >= 0 &&
            s0.x <= w &&
            s0.y >= 0 &&
            s0.y <= h &&
            Math.hypot(s1.x - s0.x, s1.y - s0.y) < 35
          ) {
            ctx.moveTo(s0.x, s0.y);
            ctx.lineTo(s0.x + (s1.x - s0.x) * 3.2, s0.y + (s1.y - s0.y) * 3.2);
          }
        }
        ctx.stroke();
      }

      const drawGeoPolyline = (
        coords: Array<[number, number]>,
        strokeStyle: string,
        lineWidth: number,
        dash: number[] = [],
      ) => {
        if (coords.length < 2) return;
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = lineWidth;
        ctx.setLineDash(dash);
        ctx.beginPath();
        for (let i = 0; i < coords.length; i++) {
          const [lat, lon] = coords[i];
          const sp = project(lat, lon, w, h);
          if (i === 0 || Math.abs(lon - coords[i - 1][1]) > 160) {
            ctx.moveTo(sp.x, sp.y);
          } else {
            ctx.lineTo(sp.x, sp.y);
          }
        }
        ctx.stroke();
        ctx.setLineDash([]);
      };

      // 9. OSINT Geospatial Layers
      if (p.osint) {
        if (p.osintEnabled.cables) {
          for (const cable of p.osint.cables.cables) {
            drawGeoPolyline(cable.path, 'rgba(16, 185, 129, 0.55)', 1.4);
          }
        }

        if (p.osintEnabled.spaceweather) {
          const aurLat = p.osint.spaceweather.telemetry.auroraOvalLat;
          const northPts: Array<[number, number]> = [];
          const southPts: Array<[number, number]> = [];
          for (let lon = -180; lon <= 180; lon += 6) {
            northPts.push([aurLat, lon]);
            southPts.push([-aurLat, lon]);
          }
          drawGeoPolyline(northPts, 'rgba(16, 185, 129, 0.65)', 1.5, [6, 4]);
          drawGeoPolyline(southPts, 'rgba(16, 185, 129, 0.4)', 1.2, [6, 4]);

          for (const jam of p.osint.spaceweather.items) {
            const ring = generateGeodesicCircle(jam.lat, jam.lon, jam.radiusKm, 40);
            drawGeoPolyline(ring, 'rgba(245, 158, 11, 0.72)', 1.4, [4, 3]);
            const sp = project(jam.lat, jam.lon, w, h);
            ctx.fillStyle = '#FBBF24';
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        if (p.selectedEntity?.kind === 'satellite' && p.selectedEntity.orbitTrack.length > 1) {
          const track = p.selectedEntity.orbitTrack;
          drawGeoPolyline(
            track.map((op) => [op.lat, op.lon]),
            'rgba(167, 139, 250, 0.82)',
            1.6,
            [4, 4],
          );
        }

        if (p.osintEnabled.flights) {
          ctx.fillStyle = '#34D399';
          for (const flt of p.osint.flights.items) {
            const sp = project(flt.lat, flt.lon, w, h);
            if (sp.x < -10 || sp.x > w + 10) continue;
            ctx.save();
            ctx.translate(sp.x, sp.y);
            ctx.rotate((flt.headingDeg * Math.PI) / 180);
            ctx.beginPath();
            ctx.moveTo(0, -5);
            ctx.lineTo(3.5, 4);
            ctx.lineTo(0, 2);
            ctx.lineTo(-3.5, 4);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }

        if (p.osintEnabled.satellites) {
          for (const sat of p.osint.satellites.items) {
            const sp = project(sat.lat, sat.lon, w, h);
            ctx.fillStyle = '#A78BFA';
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(167, 139, 250, 0.5)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 7.5, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        if (p.osintEnabled.maritime) {
          ctx.fillStyle = '#2DD4BF';
          for (const ship of p.osint.maritime.items) {
            const sp = project(ship.lat, ship.lon, w, h);
            ctx.save();
            ctx.translate(sp.x, sp.y);
            ctx.rotate((ship.headingDeg * Math.PI) / 180);
            ctx.beginPath();
            ctx.moveTo(0, -5);
            ctx.lineTo(3.5, 3);
            ctx.lineTo(-3.5, 3);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }

        if (p.osintEnabled.earthquakes) {
          for (const eq of p.osint.earthquakes.items) {
            const sp = project(eq.lat, eq.lon, w, h);
            const r = Math.max(4, Math.min(14, eq.magnitude * 2.1));
            ctx.strokeStyle = '#F59E0B';
            ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }

        if (p.osintEnabled.wildfires) {
          for (const fire of p.osint.wildfires.items) {
            const sp = project(fire.lat, fire.lon, w, h);
            ctx.fillStyle = '#EF4444';
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(239, 68, 68, 0.5)';
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 7, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        if (p.osintEnabled.cctv) {
          for (const cam of p.osint.cctv.items) {
            const sp = project(cam.lat, cam.lon, w, h);
            ctx.fillStyle = '#10B981';
            ctx.fillRect(sp.x - 4, sp.y - 4, 8, 8);
            ctx.strokeStyle = '#020305';
            ctx.lineWidth = 1;
            ctx.strokeRect(sp.x - 4, sp.y - 4, 8, 8);
          }
        }

        if (p.osintEnabled.news) {
          for (const ev of p.osint.news.items) {
            const sp = project(ev.lat, ev.lon, w, h);
            ctx.fillStyle = '#FB7185';
            ctx.beginPath();
            ctx.moveTo(sp.x, sp.y - 5);
            ctx.lineTo(sp.x + 5, sp.y);
            ctx.lineTo(sp.x, sp.y + 5);
            ctx.lineTo(sp.x - 5, sp.y);
            ctx.closePath();
            ctx.fill();
          }
        }

        if (p.osintEnabled.cables) {
          for (const out of p.osint.cables.items) {
            const sp = project(out.lat, out.lon, w, h);
            ctx.fillStyle = '#22C55E';
            ctx.strokeStyle = '#020305';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(sp.x, sp.y - 5.5);
            ctx.lineTo(sp.x + 5.5, sp.y);
            ctx.lineTo(sp.x, sp.y + 5.5);
            ctx.lineTo(sp.x - 5.5, sp.y);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
        }
      }

      // 10. Great-Circle Distance Ruler Arcs & Segment Labels
      if (p.rulerWaypoints.length > 0) {
        for (let i = 0; i < p.rulerWaypoints.length; i++) {
          const wp = p.rulerWaypoints[i];
          const sp = project(wp.lat, wp.lon, w, h);
          if (i > 0) {
            const prev = p.rulerWaypoints[i - 1];
            const arc = generateGreatCircleArc(prev.lat, prev.lon, wp.lat, wp.lon, 40);
            drawGeoPolyline(arc, '#F59E0B', 2);
            const mid = arc[Math.floor(arc.length / 2)];
            const midPt = project(mid[0], mid[1], w, h);
            const distKm = Math.round(haversineKm(prev.lat, prev.lon, wp.lat, wp.lon));
            ctx.fillStyle = 'rgba(5, 9, 7, 0.9)';
            ctx.fillRect(midPt.x - 28, midPt.y - 10, 56, 16);
            ctx.strokeStyle = '#F59E0B';
            ctx.lineWidth = 1;
            ctx.strokeRect(midPt.x - 28, midPt.y - 10, 56, 16);
            ctx.fillStyle = '#FCD34D';
            ctx.font = '10px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`${distKm} km`, midPt.x, midPt.y + 1);
          }
          ctx.fillStyle = '#F59E0B';
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 11. Geodesic Radius Proximity Scan Ring
      if (p.radiusScan) {
        const outer = generateGeodesicCircle(p.radiusScan.lat, p.radiusScan.lon, p.radiusScan.radiusKm, 64);
        const inner = generateGeodesicCircle(p.radiusScan.lat, p.radiusScan.lon, p.radiusScan.radiusKm * 0.5, 48);
        drawGeoPolyline(outer, '#10B981', 1.8);
        drawGeoPolyline(inner, 'rgba(16, 185, 129, 0.45)', 1, [4, 4]);
      }

      // 12. Weather Probe Crosshair Pin
      if (p.probeCoords) {
        const sp = project(p.probeCoords.lat, p.probeCoords.lon, w, h);
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 8, 0, Math.PI * 2);
        ctx.moveTo(sp.x - 13, sp.y);
        ctx.lineTo(sp.x + 13, sp.y);
        ctx.moveTo(sp.x, sp.y - 13);
        ctx.lineTo(sp.x, sp.y + 13);
        ctx.stroke();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, []);

  return (
    <div ref={containerRef} className="relative w-full h-full bg-[#020305] select-none">
      <canvas ref={canvasRef} className="w-full h-full cursor-crosshair block" />
      {hover && (
        <div
          className="pointer-events-none absolute z-10 px-2.5 py-1.5 rounded bg-[#050907]/95 border border-[#142A1F] text-xs text-slate-200 shadow-lg"
          style={{
            left: Math.min(window.innerWidth - 250, hover.x + 14),
            top: Math.max(58, hover.y - 16),
          }}
        >
          <div className="font-mono-tabular text-[11px] text-emerald-400">
            {hover.lat.toFixed(3)}°, {hover.lon.toFixed(3)}°
          </div>
          {hover.entityLabel && (
            <div className="text-[11px] font-medium text-white truncate max-w-[220px] mt-0.5">
              {hover.entityLabel}
            </div>
          )}
          {hover.tempText && (
            <div className="font-mono-tabular text-[11px] text-slate-300 mt-0.5 flex items-center gap-2">
              <span>{hover.tempText}</span>
              <span className="text-slate-500">·</span>
              <span>{hover.windText}</span>
              <span className="text-slate-500">·</span>
              <span>{hover.pressureText}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
