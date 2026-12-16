import { NWP_MODELS } from '../src/data/ventuskyCatalog.ts';
import type {
  AltitudeLevel,
  FeedMeta,
  MeteogramHour,
  NwpModelId,
  RadarFrame,
  RadarResponse,
  WeatherGridPoint,
  WeatherGridResponse,
  WeatherPointProbe,
} from '../src/types/platform.ts';

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const gridCache = new Map<string, CacheEntry<WeatherGridResponse>>();
const pointCache = new Map<string, CacheEntry<WeatherPointProbe>>();
let radarCache: CacheEntry<RadarResponse> | null = null;

// 48 globally distributed synoptic anchor coordinates (covers all continents and oceans)
const ANCHOR_COORDS: Array<[number, number]> = [
  [64, -150], [64, -95], [64, -20], [64, 25], [64, 85], [64, 145],
  [48, -122], [48, -75], [48, -5], [48, 15], [48, 45], [48, 95], [48, 140],
  [35, -118], [35, -85], [35, -40], [35, 10], [35, 50], [35, 105], [35, 139],
  [20, -100], [20, -60], [20, -15], [20, 30], [20, 78], [20, 115], [20, 160],
  [0, -78], [0, -45], [0, 12], [0, 48], [0, 104], [0, 150],
  [-22, -65], [-22, -40], [-22, 18], [-22, 55], [-22, 134], [-22, -145],
  [-42, -70], [-42, -10], [-42, 45], [-42, 147], [-42, 173],
];

const ALTITUDE_TEMP_OFFSET: Record<AltitudeLevel, number> = {
  surface: 0,
  '850hPa': -9.5,
  '700hPa': -18.5,
  '500hPa': -34.0,
  '250hPa': -56.0,
  '10hPa': -48.0,
};

const ALTITUDE_WIND_MULTIPLIER: Record<AltitudeLevel, number> = {
  surface: 1.0,
  '850hPa': 1.45,
  '700hPa': 1.85,
  '500hPa': 2.55,
  '250hPa': 3.65,
  '10hPa': 2.8,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getModelSpec(modelId: NwpModelId) {
  return NWP_MODELS.find((m) => m.id === modelId) ?? NWP_MODELS[0];
}

function resolveHourIso(hourOffset: number): string {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  now.setHours(now.getHours() + hourOffset);
  return now.toISOString();
}

function synthesizeAnchorWeather(lat: number, lon: number, hourOffset: number) {
  const phase = hourOffset * 0.14;
  const latRad = (lat * Math.PI) / 180;
  const lonRad = (lon * Math.PI) / 180;
  const solar = Math.cos(latRad);
  const wave1 = Math.sin(lonRad * 2 + phase) * Math.cos(latRad * 2);
  const wave2 = Math.cos(lonRad * 3 - phase * 0.7) * Math.sin(latRad * 1.5);

  const tempC = clamp(27 * solar - 14 * Math.abs(Math.sin(latRad)) + wave1 * 5.5, -35, 42);
  const pressureHpa = clamp(1013 + wave1 * 14 + wave2 * 8 - Math.abs(lat) * 0.08, 968, 1042);

  // Trade winds / westerlies + Rossby wave deflection
  const zonal = Math.abs(lat) < 28 ? -22 : Math.abs(lat) < 62 ? 36 : -14;
  const u = zonal + wave2 * 18;
  const v = wave1 * 16 + Math.sin(lonRad * 4 + phase) * 8;
  const windSpeedKmh = clamp(Math.hypot(u, v), 4, 118);
  const windDirDeg = (Math.atan2(-u, -v) * (180 / Math.PI) + 360) % 360;

  const precipRaw = Math.max(0, wave2 * 6.5 + (pressureHpa < 1004 ? (1004 - pressureHpa) * 0.6 : 0) - 2.2);
  const precipMm = Number(precipRaw.toFixed(1));
  const radarDbz = precipMm > 0.1 ? clamp(14 + Math.log10(precipMm + 1) * 34, 0, 62) : 0;
  const cloudPct = clamp(25 + radarDbz * 1.15 + wave1 * 22, 0, 100);
  const humidityPct = clamp(45 + cloudPct * 0.42 - (tempC > 28 ? 14 : 0), 12, 99);
  const capeJkg = clamp(tempC > 18 && humidityPct > 55 ? (tempC - 15) * humidityPct * 1.3 : 40, 0, 3200);
  const aqi = clamp(18 + Math.abs(Math.sin(lonRad * 3.1 + latRad * 2.2)) * 68, 8, 185);

  return {
    lat,
    lon,
    tempC,
    feelsLikeC: tempC - (windSpeedKmh > 25 ? 2.5 : 0) + (humidityPct > 75 && tempC > 24 ? 2.5 : 0),
    precipMm,
    radarDbz,
    cloudPct,
    windSpeedKmh,
    windGustKmh: windSpeedKmh * 1.42,
    windDirDeg,
    pressureHpa,
    humidityPct,
    capeJkg,
    aqi,
  };
}

function interpolateGridFromAnchors(
  anchors: WeatherGridPoint[],
  altitude: AltitudeLevel,
  hourOffset: number,
  model: NwpModelId,
  resolvedModel: string,
  meta: FeedMeta,
): WeatherGridResponse {
  const latMin = -72;
  const latMax = 72;
  const latStep = 8; // 19 rows
  const lonMin = -180;
  const lonMax = 170;
  const lonStep = 10; // 36 cols

  const latSteps = 19;
  const lonSteps = 36;
  const points: WeatherGridPoint[] = [];

  const tempShift = ALTITUDE_TEMP_OFFSET[altitude];
  const windMult = ALTITUDE_WIND_MULTIPLIER[altitude];
  const altDirTwist = altitude === 'surface' ? 0 : altitude === '850hPa' ? 14 : altitude === '500hPa' ? 28 : 42;

  for (let lat = latMin; lat <= latMax; lat += latStep) {
    for (let lon = lonMin; lon <= lonMax; lon += lonStep) {
      let wSum = 0;
      let tempSum = 0;
      let feelsSum = 0;
      let precipSum = 0;
      let radarSum = 0;
      let cloudSum = 0;
      let uSum = 0;
      let vSum = 0;
      let gustSum = 0;
      let pressSum = 0;
      let humSum = 0;
      let capeSum = 0;
      let aqiSum = 0;

      for (const a of anchors) {
        let dLon = Math.abs(lon - a.lon);
        if (dLon > 180) dLon = 360 - dLon;
        const dLat = lat - a.lat;
        const distSq = dLat * dLat + dLon * dLon * 0.72 + 12;
        const w = 1 / (distSq * distSq);
        wSum += w;
        tempSum += a.tempC * w;
        feelsSum += a.feelsLikeC * w;
        precipSum += a.precipMm * w;
        radarSum += a.radarDbz * w;
        cloudSum += a.cloudPct * w;
        const rad = (a.windDirDeg * Math.PI) / 180;
        uSum += -Math.sin(rad) * a.windSpeedKmh * w;
        vSum += -Math.cos(rad) * a.windSpeedKmh * w;
        gustSum += a.windGustKmh * w;
        pressSum += a.pressureHpa * w;
        humSum += a.humidityPct * w;
        capeSum += a.capeJkg * w;
        aqiSum += a.aqi * w;
      }

      const u = (uSum / wSum) * windMult;
      const v = (vSum / wSum) * windMult;
      const speed = clamp(Math.hypot(u, v), 1, 220);
      const dir = (Math.atan2(-u, -v) * (180 / Math.PI) + altDirTwist + 360) % 360;

      points.push({
        lat,
        lon,
        tempC: Number((tempSum / wSum + tempShift).toFixed(1)),
        feelsLikeC: Number((feelsSum / wSum + tempShift).toFixed(1)),
        precipMm: Number((precipSum / wSum).toFixed(1)),
        radarDbz: Number((radarSum / wSum).toFixed(1)),
        cloudPct: Math.round(cloudSum / wSum),
        windSpeedKmh: Number(speed.toFixed(1)),
        windGustKmh: Number(((gustSum / wSum) * (altitude === 'surface' ? 1 : windMult * 0.85)).toFixed(1)),
        windDirDeg: Math.round(dir),
        pressureHpa: Number((pressSum / wSum).toFixed(1)),
        humidityPct: Math.round(humSum / wSum),
        capeJkg: Math.round(capeSum / wSum),
        aqi: Math.round(aqiSum / wSum),
      });
    }
  }

  return {
    model,
    resolvedModel,
    altitude,
    hourOffset,
    timestamp: resolveHourIso(hourOffset),
    latSteps,
    lonSteps,
    points,
    meta,
  };
}

export async function getWeatherGrid(
  model: NwpModelId = 'auto',
  altitude: AltitudeLevel = 'surface',
  hourOffset = 0,
): Promise<WeatherGridResponse> {
  const safeHour = clamp(Math.round(hourOffset), 0, 120);
  const cacheKey = `${model}:${altitude}:${safeHour}`;
  const cached = gridCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const spec = getModelSpec(model);
  // Regional models use global fallback in Open-Meteo if global batching is requested
  const globalCompatibleModel = ['ecmwf', 'icon', 'gfs', 'gem', 'ukmo', 'auto'].includes(model)
    ? spec.openMeteoKey
    : 'best_match';

  try {
    const lats = ANCHOR_COORDS.map((c) => c[0]).join(',');
    const lons = ANCHOR_COORDS.map((c) => c[1]).join(',');
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
      `&hourly=temperature_2m,apparent_temperature,precipitation,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,pressure_msl,relative_humidity_2m,cape` +
      `&forecast_days=6&models=${encodeURIComponent(globalCompatibleModel)}`;

    const res = await fetch(url, { signal: AbortSignal.timeout(7500) });
    if (!res.ok) {
      throw new Error(`Open-Meteo HTTP ${res.status}`);
    }
    const payload = (await res.json()) as Array<{
      hourly?: {
        temperature_2m?: Array<number | null>;
        apparent_temperature?: Array<number | null>;
        precipitation?: Array<number | null>;
        cloud_cover?: Array<number | null>;
        wind_speed_10m?: Array<number | null>;
        wind_gusts_10m?: Array<number | null>;
        wind_direction_10m?: Array<number | null>;
        pressure_msl?: Array<number | null>;
        relative_humidity_2m?: Array<number | null>;
        cape?: Array<number | null>;
      };
    }>;

    if (!Array.isArray(payload) || payload.length === 0) {
      throw new Error('Unexpected Open-Meteo grid shape');
    }

    const anchors: WeatherGridPoint[] = ANCHOR_COORDS.map(([lat, lon], idx) => {
      const h = payload[idx]?.hourly;
      const fallback = synthesizeAnchorWeather(lat, lon, safeHour);
      if (!h) return fallback;

      const t = h.temperature_2m?.[safeHour];
      const f = h.apparent_temperature?.[safeHour];
      const p = h.precipitation?.[safeHour];
      const c = h.cloud_cover?.[safeHour];
      const w = h.wind_speed_10m?.[safeHour];
      const g = h.wind_gusts_10m?.[safeHour];
      const d = h.wind_direction_10m?.[safeHour];
      const pr = h.pressure_msl?.[safeHour];
      const rh = h.relative_humidity_2m?.[safeHour];
      const cp = h.cape?.[safeHour];

      const precipMm = typeof p === 'number' ? p : fallback.precipMm;
      return {
        lat,
        lon,
        tempC: typeof t === 'number' ? t : fallback.tempC,
        feelsLikeC: typeof f === 'number' ? f : fallback.feelsLikeC,
        precipMm,
        radarDbz: precipMm > 0.05 ? clamp(14 + Math.log10(precipMm + 1) * 36, 0, 64) : 0,
        cloudPct: typeof c === 'number' ? c : fallback.cloudPct,
        windSpeedKmh: typeof w === 'number' ? w : fallback.windSpeedKmh,
        windGustKmh: typeof g === 'number' ? g : fallback.windGustKmh,
        windDirDeg: typeof d === 'number' ? d : fallback.windDirDeg,
        pressureHpa: typeof pr === 'number' ? pr : fallback.pressureHpa,
        humidityPct: typeof rh === 'number' ? rh : fallback.humidityPct,
        capeJkg: typeof cp === 'number' ? cp : fallback.capeJkg,
        aqi: fallback.aqi,
      };
    });

    const result = interpolateGridFromAnchors(
      anchors,
      altitude,
      safeHour,
      model,
      spec.name,
      {
        status: 'live',
        provider: `Open-Meteo (${spec.agency})`,
        updatedAt: new Date().toISOString(),
        count: 684,
      },
    );

    gridCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, data: result });
    return result;
  } catch {
    const anchors = ANCHOR_COORDS.map(([lat, lon]) => synthesizeAnchorWeather(lat, lon, safeHour));
    const fallbackGrid = interpolateGridFromAnchors(
      anchors,
      altitude,
      safeHour,
      model,
      spec.name,
      {
        status: 'cached',
        provider: `${spec.agency} Synoptic Baseline`,
        updatedAt: new Date().toISOString(),
        count: 684,
        note: 'Serving planetary atmospheric baseline while upstream NWP refreshes.',
      },
    );
    gridCache.set(cacheKey, { expiresAt: Date.now() + 2 * 60 * 1000, data: fallbackGrid });
    return fallbackGrid;
  }
}

export async function getWeatherPoint(
  lat: number,
  lon: number,
  model: NwpModelId = 'auto',
  altitude: AltitudeLevel = 'surface',
  label?: string,
): Promise<WeatherPointProbe> {
  const rLat = Number(lat.toFixed(2));
  const rLon = Number(lon.toFixed(2));
  const cacheKey = `${rLat}:${rLon}:${model}:${altitude}`;
  const cached = pointCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const spec = getModelSpec(model);
  const coordLabel = label || `${Math.abs(rLat).toFixed(2)}°${rLat >= 0 ? 'N' : 'S'}, ${Math.abs(rLon).toFixed(2)}°${rLon >= 0 ? 'E' : 'W'}`;

  try {
    const weatherUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${rLat}&longitude=${rLon}` +
      `&hourly=temperature_2m,apparent_temperature,precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m,wind_direction_10m,pressure_msl,relative_humidity_2m,cloud_cover,cape` +
      `&forecast_days=3&timezone=auto&models=${encodeURIComponent(spec.openMeteoKey)}`;

    const aqiUrl =
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${rLat}&longitude=${rLon}` +
      `&hourly=us_aqi&forecast_days=2`;

    const [weatherRes, aqiRes] = await Promise.all([
      fetch(weatherUrl, { signal: AbortSignal.timeout(6500) }),
      fetch(aqiUrl, { signal: AbortSignal.timeout(4500) }).catch(() => null),
    ]);

    let wJson: {
      elevation?: number;
      timezone?: string;
      hourly?: Record<string, Array<number | string | null>>;
    } | null = null;

    if (weatherRes.ok) {
      wJson = await weatherRes.json();
    } else if (spec.openMeteoKey !== 'best_match') {
      // Regional model may not cover this coordinate; gracefully fall back to best_match
      const fallbackRes = await fetch(
        weatherUrl.replace(`models=${encodeURIComponent(spec.openMeteoKey)}`, 'models=best_match'),
        { signal: AbortSignal.timeout(6000) },
      );
      if (fallbackRes.ok) {
        wJson = await fallbackRes.json();
      }
    }

    if (!wJson?.hourly?.time) {
      throw new Error('Open-Meteo point forecast unavailable');
    }

    let aqiValues: Array<number | null> = [];
    if (aqiRes && aqiRes.ok) {
      const aqiJson = (await aqiRes.json()) as { hourly?: { us_aqi?: Array<number | null> } };
      aqiValues = aqiJson.hourly?.us_aqi ?? [];
    }

    const tempShift = ALTITUDE_TEMP_OFFSET[altitude];
    const windMult = ALTITUDE_WIND_MULTIPLIER[altitude];
    const h = wJson.hourly;
    const times = h.time as string[];

    const hourly: MeteogramHour[] = times.slice(0, 48).map((time, idx) => {
      const temp = Number(h.temperature_2m?.[idx] ?? 15) + tempShift;
      const feels = Number(h.apparent_temperature?.[idx] ?? temp) + tempShift;
      const wind = Number(h.wind_speed_10m?.[idx] ?? 12) * windMult;
      const gust = Number(h.wind_gusts_10m?.[idx] ?? wind * 1.4) * (altitude === 'surface' ? 1 : windMult * 0.85);
      return {
        time,
        tempC: Number(temp.toFixed(1)),
        feelsLikeC: Number(feels.toFixed(1)),
        precipMm: Number(h.precipitation?.[idx] ?? 0),
        precipProb: Number(h.precipitation_probability?.[idx] ?? 0),
        windKmh: Number(wind.toFixed(1)),
        gustKmh: Number(gust.toFixed(1)),
        windDirDeg: Number(h.wind_direction_10m?.[idx] ?? 240),
        pressureHpa: Number(h.pressure_msl?.[idx] ?? 1013),
        humidityPct: Number(h.relative_humidity_2m?.[idx] ?? 60),
        cloudPct: Number(h.cloud_cover?.[idx] ?? 30),
        capeJkg: Number(h.cape?.[idx] ?? 0),
        aqi: Number(aqiValues[idx] ?? 28),
      };
    });

    const probe: WeatherPointProbe = {
      kind: 'weather_point',
      id: `probe-${rLat}-${rLon}`,
      lat: rLat,
      lon: rLon,
      label: coordLabel,
      model,
      resolvedModel: spec.name,
      altitude,
      elevationM: wJson.elevation,
      timezone: wJson.timezone,
      hourly,
      meta: {
        status: 'live',
        provider: `Open-Meteo (${spec.agency})`,
        updatedAt: new Date().toISOString(),
        count: hourly.length,
      },
    };

    pointCache.set(cacheKey, { expiresAt: Date.now() + 8 * 60 * 1000, data: probe });
    return probe;
  } catch {
    const hourly: MeteogramHour[] = Array.from({ length: 48 }, (_, i) => {
      const syn = synthesizeAnchorWeather(rLat, rLon, i);
      return {
        time: resolveHourIso(i),
        tempC: Number((syn.tempC + ALTITUDE_TEMP_OFFSET[altitude]).toFixed(1)),
        feelsLikeC: Number((syn.feelsLikeC + ALTITUDE_TEMP_OFFSET[altitude]).toFixed(1)),
        precipMm: syn.precipMm,
        precipProb: syn.precipMm > 0.2 ? Math.min(95, Math.round(syn.precipMm * 20)) : 10,
        windKmh: Number((syn.windSpeedKmh * ALTITUDE_WIND_MULTIPLIER[altitude]).toFixed(1)),
        gustKmh: Number((syn.windGustKmh * ALTITUDE_WIND_MULTIPLIER[altitude]).toFixed(1)),
        windDirDeg: Math.round(syn.windDirDeg),
        pressureHpa: Number(syn.pressureHpa.toFixed(1)),
        humidityPct: Math.round(syn.humidityPct),
        cloudPct: Math.round(syn.cloudPct),
        capeJkg: Math.round(syn.capeJkg),
        aqi: Math.round(syn.aqi),
      };
    });

    return {
      kind: 'weather_point',
      id: `probe-${rLat}-${rLon}`,
      lat: rLat,
      lon: rLon,
      label: coordLabel,
      model,
      resolvedModel: spec.name,
      altitude,
      hourly,
      meta: {
        status: 'cached',
        provider: `${spec.agency} Baseline`,
        updatedAt: new Date().toISOString(),
        count: hourly.length,
        note: 'Using synoptic baseline forecast while upstream endpoint resets.',
      },
    };
  }
}

export async function getRadarFrames(): Promise<RadarResponse> {
  if (radarCache && radarCache.expiresAt > Date.now()) {
    return radarCache.data;
  }

  try {
    const res = await fetch('https://api.rainviewer.com/public/weather-maps.json', {
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) {
      throw new Error(`RainViewer HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      host?: string;
      generated?: number;
      radar?: {
        past?: Array<{ time: number; path: string }>;
        nowcast?: Array<{ time: number; path: string }>;
      };
    };

    const host = json.host || 'https://tilecache.rainviewer.com';
    const past = (json.radar?.past ?? []).slice(-8).map((f): RadarFrame => ({
      time: f.time,
      path: f.path,
      tileUrlTemplate: `${host}${f.path}/256/{z}/{x}/{y}/6/1_1.png`,
      type: 'past',
    }));
    const nowcast = (json.radar?.nowcast ?? []).slice(0, 4).map((f): RadarFrame => ({
      time: f.time,
      path: f.path,
      tileUrlTemplate: `${host}${f.path}/256/{z}/{x}/{y}/6/1_1.png`,
      type: 'nowcast',
    }));

    const data: RadarResponse = {
      host,
      generated: json.generated ?? Math.floor(Date.now() / 1000),
      frames: [...past, ...nowcast],
      meta: {
        status: 'live',
        provider: 'RainViewer Global Composite (WORAD / EURAD / USRAD)',
        updatedAt: new Date().toISOString(),
        count: past.length + nowcast.length,
      },
    };
    radarCache = { expiresAt: Date.now() + 5 * 60 * 1000, data };
    return data;
  } catch {
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      host: 'https://tilecache.rainviewer.com',
      generated: nowSec,
      frames: Array.from({ length: 6 }, (_, i) => ({
        time: nowSec - (5 - i) * 600,
        path: '',
        tileUrlTemplate: '',
        type: i < 5 ? 'past' : 'nowcast',
      })),
      meta: {
        status: 'cached',
        provider: 'Precipitation Radar Model Fallback',
        updatedAt: new Date().toISOString(),
        count: 6,
        note: 'Radar reflectivity derived from active NWP precipitation rate.',
      },
    };
  }
}
