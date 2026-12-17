import type { BasemapProviderId } from '../types/platform.ts';
import { createBaseEarthCanvas, getWorldVectorData } from './worldGeo.ts';

type CachedImageEntry = HTMLImageElement | Promise<HTMLImageElement | null> | 'error';

const CLIENT_TILE_CACHE = new Map<string, CachedImageEntry>();

export function mercatorYToLat(my: number): number {
  const n = Math.PI - 2 * Math.PI * my;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

export function latToMercatorY(lat: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

export function loadTileImageAsync(url: string): Promise<HTMLImageElement | null> {
  const existing = CLIENT_TILE_CACHE.get(url);
  if (existing === 'error') return Promise.resolve(null);
  if (existing instanceof HTMLImageElement) return Promise.resolve(existing);
  if (existing) return existing;

  if (CLIENT_TILE_CACHE.size > 900) {
    // Keep cache bounded
    let removed = 0;
    for (const k of CLIENT_TILE_CACHE.keys()) {
      CLIENT_TILE_CACHE.delete(k);
      removed++;
      if (removed > 200) break;
    }
  }

  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      CLIENT_TILE_CACHE.set(url, img);
      resolve(img);
    };
    img.onerror = () => {
      CLIENT_TILE_CACHE.set(url, 'error');
      resolve(null);
    };
    img.src = url;
  });

  CLIENT_TILE_CACHE.set(url, p);
  return p;
}

export function getCachedTileSync(url: string, onLoad?: () => void): HTMLImageElement | null {
  const existing = CLIENT_TILE_CACHE.get(url);
  if (existing instanceof HTMLImageElement) return existing;
  if (!existing) {
    loadTileImageAsync(url).then((img) => {
      if (img && onLoad) onLoad();
    });
  }
  return null;
}

export function drawMercatorTileToEquirect(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  z: number,
  tx: number,
  ty: number,
  baseX: number,
  originY: number,
  worldWidth: number,
  worldHeight: number,
  strips = 12,
) {
  const n = 1 << z;
  const x0 = baseX + (tx / n) * worldWidth;
  const x1 = baseX + ((tx + 1) / n) * worldWidth;
  const srcStripH = img.height / strips;

  for (let s = 0; s < strips; s++) {
    const my0 = (ty + s / strips) / n;
    const my1 = (ty + (s + 1) / strips) / n;
    const lat0 = mercatorYToLat(my0);
    const lat1 = mercatorYToLat(my1);
    const dy0 = originY + ((90 - lat0) / 180) * worldHeight;
    const dy1 = originY + ((90 - lat1) / 180) * worldHeight;
    ctx.drawImage(
      img,
      0,
      s * srcStripH,
      img.width,
      srcStripH,
      x0,
      dy0,
      x1 - x0 + 0.6,
      dy1 - dy0 + 0.6,
    );
  }
}

async function runWithConcurrency<T>(tasks: Array<() => Promise<T>>, limit = 8): Promise<void> {
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    while (idx < tasks.length) {
      const current = idx++;
      await tasks[current]();
    }
  });
  await Promise.all(workers);
}

function drawSubtleBorders(ctx: CanvasRenderingContext2D, w: number, h: number, photographic: boolean) {
  const world = getWorldVectorData();
  ctx.save();
  ctx.strokeStyle = photographic ? 'rgba(167, 243, 208, 0.24)' : 'rgba(52, 211, 153, 0.30)';
  ctx.lineWidth = Math.max(0.8, w / 3200);
  for (const ring of world.landPolygons) {
    if (ring.coords.length < 3) continue;
    ctx.beginPath();
    for (let i = 0; i < ring.coords.length; i++) {
      const [lon, lat] = ring.coords[i];
      const x = ((lon + 180) / 360) * w;
      const y = ((90 - lat) / 180) * h;
      if (i === 0 || Math.abs(lon - ring.coords[i - 1][0]) > 180) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

export async function stitchProviderToEquirectangularCanvas(
  canvas: HTMLCanvasElement,
  provider: BasemapProviderId,
  options: {
    showLabels: boolean;
    showBorders: boolean;
  },
  onUpdate: () => void,
  signal: AbortSignal,
): Promise<void> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  if (provider === 'stealth_vector') {
    const base = createBaseEarthCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(base, 0, 0);
    onUpdate();
    return;
  }

  // Paint instant vector fallback & polar caps while real satellite/OSM tiles stream in
  const fallback = createBaseEarthCanvas(Math.min(2048, w), Math.min(1024, h));
  ctx.drawImage(fallback, 0, 0, w, h);

  // Polar cap shading matching photographic basemaps (Arctic ocean + Antarctic ice shelf)
  if (provider === 'esri_satellite' || provider === 'nasa_bluemarble' || provider === 'nasa_viirs') {
    ctx.fillStyle = '#071422';
    ctx.fillRect(0, 0, w, h * 0.032);
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(0, h * 0.968, w, h * 0.032);
  }
  onUpdate();

  const stitchZoom = async (z: number, overlayLabels: boolean) => {
    const n = 1 << z;
    const tasks: Array<() => Promise<void>> = [];
    for (let tx = 0; tx < n; tx++) {
      for (let ty = 0; ty < n; ty++) {
        tasks.push(async () => {
          if (signal.aborted) return;
          const img = await loadTileImageAsync(`/api/tiles/${provider}/${z}/${tx}/${ty}`);
          if (signal.aborted || !img) return;
          drawMercatorTileToEquirect(ctx, img, z, tx, ty, 0, 0, w, h, z === 2 ? 16 : 10);
          if (overlayLabels) {
            const lbl = await loadTileImageAsync(`/api/tiles/carto_labels/${z}/${tx}/${ty}`);
            if (!signal.aborted && lbl) {
              drawMercatorTileToEquirect(ctx, lbl, z, tx, ty, 0, 0, w, h, z === 2 ? 16 : 10);
            }
          }
        });
      }
    }
    await runWithConcurrency(tasks, 8);
  };

  const needsLabels =
    options.showLabels &&
    (provider === 'esri_satellite' ||
      provider === 'nasa_viirs' ||
      provider === 'nasa_bluemarble' ||
      provider === 'nasa_night');

  // Pass 1: Fast global z=2 (16 tiles)
  await stitchZoom(2, needsLabels);
  if (signal.aborted) return;
  if (options.showBorders) {
    drawSubtleBorders(ctx, w, h, provider !== 'carto_dark');
  }
  onUpdate();

  // Pass 2: High-res global z=3 (64 tiles) for crisp 4096x2048 globe imagery
  await stitchZoom(3, needsLabels);
  if (signal.aborted) return;
  if (options.showBorders) {
    drawSubtleBorders(ctx, w, h, provider !== 'carto_dark');
  }
  onUpdate();
}

export async function stitchRegionalDetailToGlobeCanvas(
  canvas: HTMLCanvasElement,
  provider: BasemapProviderId,
  centerLat: number,
  centerLon: number,
  zoom: number,
  options: { showLabels: boolean },
  onUpdate: () => void,
  signal: AbortSignal,
): Promise<void> {
  if (provider === 'stealth_vector' || zoom < 2.6) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const targetZ = zoom >= 5.2 ? 5 : 4;
  const n = 1 << targetZ;
  const cx = Math.floor(((centerLon + 180) / 360) * n);
  const cy = Math.floor(latToMercatorY(centerLat) * n);

  const tasks: Array<() => Promise<void>> = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const tx = ((cx + dx) % n + n) % n;
      const ty = cy + dy;
      if (ty < 0 || ty >= n) continue;
      tasks.push(async () => {
        if (signal.aborted) return;
        const img = await loadTileImageAsync(`/api/tiles/${provider}/${targetZ}/${tx}/${ty}`);
        if (signal.aborted || !img) return;
        drawMercatorTileToEquirect(ctx, img, targetZ, tx, ty, 0, 0, canvas.width, canvas.height, 8);
        if (
          options.showLabels &&
          (provider === 'esri_satellite' ||
            provider === 'nasa_viirs' ||
            provider === 'nasa_bluemarble' ||
            provider === 'nasa_night')
        ) {
          const lbl = await loadTileImageAsync(`/api/tiles/carto_labels/${targetZ}/${tx}/${ty}`);
          if (!signal.aborted && lbl) {
            drawMercatorTileToEquirect(ctx, lbl, targetZ, tx, ty, 0, 0, canvas.width, canvas.height, 8);
          }
        }
      });
    }
  }

  await runWithConcurrency(tasks, 6);
  if (!signal.aborted) {
    onUpdate();
  }
}

export async function buildTopographicBumpCanvas(
  canvas: HTMLCanvasElement,
  onUpdate: () => void,
  signal: AbortSignal,
): Promise<void> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#404040';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const z = 2;
  const n = 1 << z;
  const tasks: Array<() => Promise<void>> = [];
  for (let tx = 0; tx < n; tx++) {
    for (let ty = 0; ty < n; ty++) {
      tasks.push(async () => {
        if (signal.aborted) return;
        const img = await loadTileImageAsync(`/api/tiles/esri_shaded/${z}/${tx}/${ty}`);
        if (signal.aborted || !img) return;
        drawMercatorTileToEquirect(ctx, img, z, tx, ty, 0, 0, canvas.width, canvas.height, 14);
      });
    }
  }
  await runWithConcurrency(tasks, 8);
  if (!signal.aborted) onUpdate();
}

export async function paintSatelliteOverlayToCanvas(
  canvas: HTMLCanvasElement,
  kind: 'radar' | 'satellite',
  radarFramePath: string | undefined,
  onUpdate: () => void,
  signal: AbortSignal,
): Promise<void> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const z = 2;
  const n = 1 << z;
  const tasks: Array<() => Promise<void>> = [];
  for (let tx = 0; tx < n; tx++) {
    for (let ty = 0; ty < n; ty++) {
      tasks.push(async () => {
        if (signal.aborted) return;
        const url =
          kind === 'radar' && radarFramePath
            ? `/api/tiles/rainviewer/${z}/${tx}/${ty}?path=${encodeURIComponent(radarFramePath)}`
            : `/api/tiles/nasa_clouds_ir/${z}/${tx}/${ty}`;
        const img = await loadTileImageAsync(url);
        if (signal.aborted || !img) return;
        ctx.save();
        ctx.globalAlpha = kind === 'radar' ? 0.85 : 0.62;
        drawMercatorTileToEquirect(ctx, img, z, tx, ty, 0, 0, canvas.width, canvas.height, 12);
        ctx.restore();
      });
    }
  }
  await runWithConcurrency(tasks, 8);
  if (!signal.aborted) onUpdate();
}

export function prefetchRainViewerFrameTiles(radarFramePath: string | undefined, z = 2): void {
  if (!radarFramePath || typeof Image === 'undefined') return;
  const n = 1 << z;
  const tasks: Array<() => Promise<HTMLImageElement | null>> = [];
  for (let tx = 0; tx < n; tx++) {
    for (let ty = 0; ty < n; ty++) {
      const url = `/api/tiles/rainviewer/${z}/${tx}/${ty}?path=${encodeURIComponent(radarFramePath)}`;
      if (!CLIENT_TILE_CACHE.has(url)) {
        tasks.push(() => loadTileImageAsync(url));
      }
    }
  }
  if (tasks.length > 0) {
    void runWithConcurrency(tasks, 6);
  }
}

