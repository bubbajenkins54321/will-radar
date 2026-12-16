export type TileProviderKey =
  | 'esri_satellite'
  | 'nasa_viirs'
  | 'nasa_bluemarble'
  | 'nasa_night'
  | 'osm'
  | 'opentopo'
  | 'carto_dark'
  | 'carto_labels'
  | 'esri_shaded'
  | 'nasa_clouds_ir';

interface CachedTile {
  data: Buffer;
  contentType: string;
  expiresAt: number;
}

const TILE_CACHE = new Map<string, CachedTile>();
const MAX_CACHE_ENTRIES = 700;
const CACHE_TTL_MS = 60 * 60 * 1000;

const PROVIDER_MAX_ZOOM: Record<TileProviderKey, number> = {
  esri_satellite: 14,
  nasa_viirs: 9,
  nasa_bluemarble: 8,
  nasa_night: 8,
  osm: 14,
  opentopo: 13,
  carto_dark: 14,
  carto_labels: 14,
  esri_shaded: 13,
  nasa_clouds_ir: 7,
};

function buildUpstreamTileUrl(provider: TileProviderKey, z: number, x: number, y: number): string {
  const sub = ['a', 'b', 'c'][(x + y) % 3];
  switch (provider) {
    case 'esri_satellite':
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
    case 'nasa_viirs':
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/default/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`;
    case 'nasa_bluemarble':
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpg`;
    case 'nasa_night':
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${z}/${y}/${x}.png`;
    case 'osm':
      return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
    case 'opentopo':
      return `https://${sub}.tile.opentopomap.org/${z}/${x}/${y}.png`;
    case 'carto_dark':
      return `https://${sub}.basemaps.cartocdn.com/dark_all/${z}/${x}/${y}.png`;
    case 'carto_labels':
      return `https://${sub}.basemaps.cartocdn.com/dark_only_labels/${z}/${x}/${y}.png`;
    case 'esri_shaded':
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/${z}/${y}/${x}`;
    case 'nasa_clouds_ir':
      return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_Brightness_Temp_Band31_Day/default/default/GoogleMapsCompatible_Level7/${z}/${y}/${x}.png`;
  }
}

export function isValidTileProvider(raw: string): raw is TileProviderKey {
  return raw in PROVIDER_MAX_ZOOM;
}

export async function fetchAllowlistedTile(
  provider: TileProviderKey,
  z: number,
  x: number,
  y: number,
): Promise<{ data: Buffer; contentType: string }> {
  const maxZ = PROVIDER_MAX_ZOOM[provider];
  if (!Number.isInteger(z) || z < 0 || z > maxZ) {
    throw new Error(`Zoom level out of range (0..${maxZ})`);
  }
  const n = 1 << z;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= n || y < 0 || y >= n) {
    throw new Error('Tile coordinates out of bounds');
  }

  const cacheKey = `${provider}/${z}/${x}/${y}`;
  const cached = TILE_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { data: cached.data, contentType: cached.contentType };
  }

  const url = buildUpstreamTileUrl(provider, z, x, y);
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'WillAndRadar/2.0 (Geospatial & Meteorological Research)',
      Accept: 'image/webp,image/apng,image/png,image/jpeg,*/*;q=0.8',
    },
    signal: AbortSignal.timeout(7000),
  });

  if (!res.ok) {
    throw new Error(`Upstream tile HTTP ${res.status}`);
  }

  const contentType = res.headers.get('content-type') || 'image/png';
  if (!contentType.startsWith('image/')) {
    throw new Error('Upstream response is not an image tile');
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (TILE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = TILE_CACHE.keys().next().value;
    if (oldestKey) TILE_CACHE.delete(oldestKey);
  }
  TILE_CACHE.set(cacheKey, {
    data: buf,
    contentType,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  return { data: buf, contentType };
}

export async function fetchRainViewerTile(
  radarPath: string,
  z: number,
  x: number,
  y: number,
): Promise<{ data: Buffer; contentType: string }> {
  if (!/^\/v2\/radar\/[a-zA-Z0-9_/-]{1,80}$/.test(radarPath)) {
    throw new Error('Invalid RainViewer radar path');
  }
  if (!Number.isInteger(z) || z < 0 || z > 10) {
    throw new Error('Radar zoom out of range (0..10)');
  }
  const n = 1 << z;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= n || y < 0 || y >= n) {
    throw new Error('Radar tile coordinates out of bounds');
  }

  const cacheKey = `rv:${radarPath}/${z}/${x}/${y}`;
  const cached = TILE_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { data: cached.data, contentType: cached.contentType };
  }

  const url = `https://tilecache.rainviewer.com${radarPath}/256/${z}/${x}/${y}/2/1_1.png`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'WillAndRadar/2.0' },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) {
    throw new Error(`RainViewer tile HTTP ${res.status}`);
  }
  const contentType = res.headers.get('content-type') || 'image/png';
  const buf = Buffer.from(await res.arrayBuffer());
  if (TILE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = TILE_CACHE.keys().next().value;
    if (oldestKey) TILE_CACHE.delete(oldestKey);
  }
  TILE_CACHE.set(cacheKey, {
    data: buf,
    contentType,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });

  return { data: buf, contentType };
}
