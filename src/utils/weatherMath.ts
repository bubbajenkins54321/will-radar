import { WEATHER_LAYERS } from '../data/ventuskyCatalog.ts';
import type {
  UnitPreferences,
  WeatherGridPoint,
  WeatherGridResponse,
  WeatherLayerId,
} from '../types/platform.ts';

export interface SampledField {
  tempC: number;
  feelsLikeC: number;
  precipMm: number;
  radarDbz: number;
  cloudPct: number;
  windSpeedKmh: number;
  windGustKmh: number;
  windDirDeg: number;
  windU: number;
  windV: number;
  pressureHpa: number;
  humidityPct: number;
  capeJkg: number;
  aqi: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

const LAYER_STOP_RGB = new Map<
  WeatherLayerId,
  Array<{ val: number; rgb: [number, number, number] }>
>();

for (const cfg of WEATHER_LAYERS) {
  LAYER_STOP_RGB.set(
    cfg.id,
    cfg.stops.map((s) => ({ val: s.val, rgb: hexToRgb(s.color) })),
  );
}

export function getLayerScalar(pt: WeatherGridPoint | SampledField, layerId: WeatherLayerId): number {
  switch (layerId) {
    case 'temperature':
      return pt.tempC;
    case 'feels_like':
      return pt.feelsLikeC;
    case 'precipitation':
      return pt.precipMm;
    case 'radar':
      return pt.radarDbz;
    case 'satellite':
      return pt.cloudPct;
    case 'wind':
      return pt.windSpeedKmh;
    case 'gusts':
      return pt.windGustKmh;
    case 'pressure':
      return pt.pressureHpa;
    case 'humidity':
      return pt.humidityPct;
    case 'clouds':
      return pt.cloudPct;
    case 'cape':
      return pt.capeJkg;
    case 'aqi':
      return pt.aqi;
  }
}

export function colorForLayerValue(
  layerId: WeatherLayerId,
  value: number,
): [number, number, number, number] {
  const stops = LAYER_STOP_RGB.get(layerId);
  if (!stops || stops.length === 0) return [6, 182, 212, 120];

  // Transparent below trace threshold for precip, radar, cape, clouds
  if (layerId === 'radar' && value < 4) return [0, 0, 0, 0];
  if (layerId === 'precipitation' && value < 0.12) return [0, 0, 0, 0];
  if (layerId === 'cape' && value < 120) return [0, 0, 0, 0];

  let r = stops[stops.length - 1].rgb[0];
  let g = stops[stops.length - 1].rgb[1];
  let b = stops[stops.length - 1].rgb[2];

  if (value <= stops[0].val) {
    [r, g, b] = stops[0].rgb;
  } else {
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const z = stops[i + 1];
      if (value >= a.val && value <= z.val) {
        const t = (value - a.val) / Math.max(0.0001, z.val - a.val);
        r = Math.round(a.rgb[0] + (z.rgb[0] - a.rgb[0]) * t);
        g = Math.round(a.rgb[1] + (z.rgb[1] - a.rgb[1]) * t);
        b = Math.round(a.rgb[2] + (z.rgb[2] - a.rgb[2]) * t);
        break;
      }
    }
  }

  let alpha = 135;
  if (layerId === 'radar') {
    alpha = Math.min(220, Math.round(90 + (value / 65) * 130));
  } else if (layerId === 'precipitation') {
    alpha = Math.min(210, Math.round(80 + Math.min(1, value / 20) * 130));
  } else if (layerId === 'satellite' || layerId === 'clouds') {
    alpha = Math.round(Math.max(0, (value - 12) / 88) * 195);
  } else if (layerId === 'wind' || layerId === 'gusts') {
    alpha = Math.min(165, Math.round(45 + (value / 110) * 120));
  } else if (layerId === 'cape') {
    alpha = Math.min(195, Math.round(70 + (value / 3000) * 125));
  }

  return [r, g, b, alpha];
}

export function sampleWeatherField(
  grid: WeatherGridResponse | null,
  lat: number,
  lon: number,
): SampledField | null {
  if (!grid || grid.points.length === 0) return null;

  const latMin = -72;
  const latStep = 8;
  const lonMin = -180;
  const lonStep = 10;

  const clampedLat = Math.max(-72, Math.min(72, lat));
  const normLon = ((((lon + 180) % 360) + 360) % 360) - 180;

  const fLat = (clampedLat - latMin) / latStep;
  const fLon = (normLon - lonMin) / lonStep;

  const i0 = Math.max(0, Math.min(grid.latSteps - 2, Math.floor(fLat)));
  const i1 = i0 + 1;
  const ty = Math.max(0, Math.min(1, fLat - i0));

  const j0 = ((Math.floor(fLon) % grid.lonSteps) + grid.lonSteps) % grid.lonSteps;
  const j1 = (j0 + 1) % grid.lonSteps;
  const tx = Math.max(0, Math.min(1, fLon - Math.floor(fLon)));

  const p00 = grid.points[i0 * grid.lonSteps + j0];
  const p10 = grid.points[i0 * grid.lonSteps + j1];
  const p01 = grid.points[i1 * grid.lonSteps + j0];
  const p11 = grid.points[i1 * grid.lonSteps + j1];

  if (!p00 || !p10 || !p01 || !p11) return null;

  const bilerp = (k: keyof WeatherGridPoint) => {
    const a = Number(p00[k]);
    const b = Number(p10[k]);
    const c = Number(p01[k]);
    const d = Number(p11[k]);
    return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
  };

  const toUV = (p: WeatherGridPoint): [number, number] => {
    const rad = (p.windDirDeg * Math.PI) / 180;
    return [-Math.sin(rad) * p.windSpeedKmh, -Math.cos(rad) * p.windSpeedKmh];
  };

  const [u00, v00] = toUV(p00);
  const [u10, v10] = toUV(p10);
  const [u01, v01] = toUV(p01);
  const [u11, v11] = toUV(p11);

  const windU = u00 * (1 - tx) * (1 - ty) + u10 * tx * (1 - ty) + u01 * (1 - tx) * ty + u11 * tx * ty;
  const windV = v00 * (1 - tx) * (1 - ty) + v10 * tx * (1 - ty) + v01 * (1 - tx) * ty + v11 * tx * ty;
  const windSpeedKmh = Math.hypot(windU, windV);
  const windDirDeg = (Math.atan2(-windU, -windV) * (180 / Math.PI) + 360) % 360;

  return {
    tempC: bilerp('tempC'),
    feelsLikeC: bilerp('feelsLikeC'),
    precipMm: bilerp('precipMm'),
    radarDbz: bilerp('radarDbz'),
    cloudPct: bilerp('cloudPct'),
    windSpeedKmh,
    windGustKmh: bilerp('windGustKmh'),
    windDirDeg,
    windU,
    windV,
    pressureHpa: bilerp('pressureHpa'),
    humidityPct: bilerp('humidityPct'),
    capeJkg: bilerp('capeJkg'),
    aqi: bilerp('aqi'),
  };
}

export function getSolarSubpoint(isoTimestamp: string): { lat: number; lon: number } {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return { lat: 0, lon: 0 };

  const startOfYear = new Date(Date.UTC(date.getUTCFullYear(), 0, 0));
  const dayOfYear = (date.getTime() - startOfYear.getTime()) / 86400000;
  // Solar declination approximation
  const decl = -23.44 * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60;
  const subLon = ((12 - utcHours) * 15 + 540) % 360 - 180;
  return { lat: decl, lon: subLon };
}

export function isNightAt(lat: number, lon: number, sunLat: number, sunLon: number): number {
  const d2r = Math.PI / 180;
  const cosZenith =
    Math.sin(lat * d2r) * Math.sin(sunLat * d2r) +
    Math.cos(lat * d2r) * Math.cos(sunLat * d2r) * Math.cos((lon - sunLon) * d2r);
  // Returns darkness factor 0 (day) to 1 (night) with smooth twilight transition
  if (cosZenith >= 0.08) return 0;
  if (cosZenith <= -0.14) return 1;
  return (0.08 - cosZenith) / 0.22;
}

export function paintWeatherEquirectangularCanvas(
  canvas: HTMLCanvasElement,
  grid: WeatherGridResponse | null,
  layerId: WeatherLayerId,
  options: { showIsobars: boolean; showTerminator: boolean; timestamp: string },
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const sun = getSolarSubpoint(options.timestamp);

  for (let py = 0; py < h; py++) {
    const lat = 90 - (py / (h - 1)) * 180;
    for (let px = 0; px < w; px++) {
      const lon = (px / (w - 1)) * 360 - 180;
      const idx = (py * w + px) * 4;

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      if (grid) {
        const sampled = sampleWeatherField(grid, lat, lon);
        if (sampled) {
          const val = getLayerScalar(sampled, layerId);
          [r, g, b, a] = colorForLayerValue(layerId, val);

          // Crisp 4 hPa isobar contour overlay
          if (options.showIsobars || layerId === 'pressure') {
            const mod = Math.abs(((sampled.pressureHpa % 4) + 4) % 4);
            if (mod < 0.28 || mod > 3.72) {
              r = 226;
              g = 232;
              b = 240;
              a = Math.max(a, 155);
            }
          }
        }
      }

      if (options.showTerminator) {
        const night = isNightAt(lat, lon, sun.lat, sun.lon);
        if (night > 0) {
          const dim = 1 - night * 0.45;
          r = Math.round(r * dim);
          g = Math.round(g * dim);
          b = Math.round(b * dim + night * 8);
          a = Math.min(235, Math.round(a + night * 65));
        }
      }

      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }

  ctx.putImageData(img, 0, 0);
}

export function formatTemp(tempC: number, units: UnitPreferences): string {
  if (units.temp === 'F') {
    return `${((tempC * 9) / 5 + 32).toFixed(1)} °F`;
  }
  return `${tempC.toFixed(1)} °C`;
}

export function formatWind(windKmh: number, units: UnitPreferences): string {
  switch (units.wind) {
    case 'kt':
      return `${(windKmh * 0.539957).toFixed(0)} kt`;
    case 'mph':
      return `${(windKmh * 0.621371).toFixed(0)} mph`;
    case 'ms':
      return `${(windKmh / 3.6).toFixed(1)} m/s`;
    default:
      return `${windKmh.toFixed(0)} km/h`;
  }
}

export function formatPressure(hpa: number, units: UnitPreferences): string {
  if (units.pressure === 'inHg') {
    return `${(hpa * 0.02953).toFixed(2)} inHg`;
  }
  return `${hpa.toFixed(1)} hPa`;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const d2r = Math.PI / 180;
  const dLat = (lat2 - lat1) * d2r;
  const dLon = (lon2 - lon1) * d2r;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * d2r) * Math.cos(lat2 * d2r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function initialBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const d2r = Math.PI / 180;
  const phi1 = lat1 * d2r;
  const phi2 = lat2 * d2r;
  const lam1 = lon1 * d2r;
  const lam2 = lon2 * d2r;
  const y = Math.sin(lam2 - lam1) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(lam2 - lam1);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function generateGreatCircleArc(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
  steps = 40,
): Array<[number, number]> {
  const d2r = Math.PI / 180;
  const r2d = 180 / Math.PI;
  const p1 = lat1 * d2r;
  const l1 = lon1 * d2r;
  const p2 = lat2 * d2r;
  const l2 = lon2 * d2r;

  const d =
    2 *
    Math.asin(
      Math.sqrt(
        Math.pow(Math.sin((p1 - p2) / 2), 2) +
          Math.cos(p1) * Math.cos(p2) * Math.pow(Math.sin((l1 - l2) / 2), 2),
      ),
    );
  if (d < 1e-6) return [[lat1, lon1], [lat2, lon2]];

  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    const z = A * Math.sin(p1) + B * Math.sin(p2);
    const lat = Math.atan2(z, Math.hypot(x, y)) * r2d;
    const lon = Math.atan2(y, x) * r2d;
    pts.push([lat, lon]);
  }
  return pts;
}

export function generateGeodesicCircle(
  centerLat: number,
  centerLon: number,
  radiusKm: number,
  segments = 64,
): Array<[number, number]> {
  const R = 6371;
  const angDist = radiusKm / R;
  const d2r = Math.PI / 180;
  const r2d = 180 / Math.PI;
  const lat1 = centerLat * d2r;
  const lon1 = centerLon * d2r;
  const pts: Array<[number, number]> = [];

  for (let i = 0; i <= segments; i++) {
    const brng = (i / segments) * Math.PI * 2;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(angDist) + Math.cos(lat1) * Math.sin(angDist) * Math.cos(brng),
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(brng) * Math.sin(angDist) * Math.cos(lat1),
        Math.cos(angDist) - Math.sin(lat1) * Math.sin(lat2),
      );
    let degLon = lon2 * r2d;
    degLon = ((((degLon + 180) % 360) + 360) % 360) - 180;
    pts.push([lat2 * r2d, degLon]);
  }
  return pts;
}

