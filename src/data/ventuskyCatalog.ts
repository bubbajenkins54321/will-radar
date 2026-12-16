import type { AltitudeLevel, NwpModelId, OsintLayerId, WeatherLayerId } from '../types/platform.ts';

export interface WeatherLayerConfig {
  id: WeatherLayerId;
  label: string;
  shortLabel: string;
  unitLabel: string;
  description: string;
  min: number;
  max: number;
  stops: Array<{ val: number; color: string; label: string }>;
}

export const WEATHER_LAYERS: WeatherLayerConfig[] = [
  {
    id: 'temperature',
    label: 'Temperature (2m / Level)',
    shortLabel: 'Temperature',
    unitLabel: '°C',
    description: 'Air temperature field across surface or selected pressure altitude.',
    min: -35,
    max: 45,
    stops: [
      { val: -30, color: '#6366F1', label: '-30°' },
      { val: -15, color: '#3B82F6', label: '-15°' },
      { val: 0, color: '#06B6D4', label: '0°' },
      { val: 12, color: '#10B981', label: '12°' },
      { val: 24, color: '#F59E0B', label: '24°' },
      { val: 36, color: '#EF4444', label: '36°' },
      { val: 45, color: '#991B1B', label: '45°' },
    ],
  },
  {
    id: 'radar',
    label: 'Live Radar (WORAD / EURAD / USRAD)',
    shortLabel: 'Radar',
    unitLabel: 'dBZ',
    description: 'Real-time precipitation radar reflectivity blended with RainViewer & EUMETSAT composites.',
    min: 0,
    max: 65,
    stops: [
      { val: 5, color: '#0EA5E9', label: 'Light' },
      { val: 20, color: '#22C55E', label: 'Mod' },
      { val: 35, color: '#EAB308', label: 'Heavy' },
      { val: 48, color: '#F97316', label: 'Intense' },
      { val: 60, color: '#EC4899', label: 'Hail/Extr' },
    ],
  },
  {
    id: 'wind',
    label: 'Wind Speed & Streamlines',
    shortLabel: 'Wind',
    unitLabel: 'km/h',
    description: 'Animated fluid atmospheric flow particles and isotach velocity field.',
    min: 0,
    max: 140,
    stops: [
      { val: 0, color: '#0F172A', label: '0' },
      { val: 20, color: '#0891B2', label: '20' },
      { val: 45, color: '#10B981', label: '45' },
      { val: 75, color: '#F59E0B', label: '75' },
      { val: 105, color: '#EF4444', label: '105' },
      { val: 140, color: '#A855F7', label: '140+' },
    ],
  },
  {
    id: 'gusts',
    label: 'Wind Gusts',
    shortLabel: 'Gusts',
    unitLabel: 'km/h',
    description: 'Peak turbulent surface wind gusts across convective and frontal zones.',
    min: 0,
    max: 160,
    stops: [
      { val: 10, color: '#1E293B', label: '10' },
      { val: 35, color: '#06B6D4', label: '35' },
      { val: 65, color: '#F59E0B', label: '65' },
      { val: 100, color: '#EF4444', label: '100' },
      { val: 145, color: '#C026D3', label: '145+' },
    ],
  },
  {
    id: 'precipitation',
    label: 'Precipitation Accumulation',
    shortLabel: 'Precipitation',
    unitLabel: 'mm',
    description: 'Forecast liquid and frozen precipitation rates from active NWP model.',
    min: 0,
    max: 35,
    stops: [
      { val: 0.2, color: '#1D4ED8', label: '0.2' },
      { val: 2, color: '#06B6D4', label: '2' },
      { val: 8, color: '#22C55E', label: '8' },
      { val: 18, color: '#F59E0B', label: '18' },
      { val: 35, color: '#EF4444', label: '35+' },
    ],
  },
  {
    id: 'satellite',
    label: 'Satellite GeoColor / Cloud IR',
    shortLabel: 'Satellite',
    unitLabel: '%',
    description: 'CIRA GeoColor & infrared cloud tops from GOES-16/17, Himawari, and METEOSAT.',
    min: 0,
    max: 100,
    stops: [
      { val: 0, color: '#07090E', label: 'Clear' },
      { val: 35, color: '#475569', label: 'Thin' },
      { val: 70, color: '#CBD5E1', label: 'Dense' },
      { val: 100, color: '#F8FAFC', label: 'Deep Conv' },
    ],
  },
  {
    id: 'pressure',
    label: 'Air Pressure & Isobars',
    shortLabel: 'Pressure',
    unitLabel: 'hPa',
    description: 'Mean sea-level barometric pressure field with 4 hPa isobar contours.',
    min: 965,
    max: 1045,
    stops: [
      { val: 970, color: '#8B5CF6', label: '970' },
      { val: 995, color: '#0EA5E9', label: '995' },
      { val: 1013, color: '#10B981', label: '1013' },
      { val: 1028, color: '#F59E0B', label: '1028' },
      { val: 1042, color: '#EF4444', label: '1042' },
    ],
  },
  {
    id: 'cape',
    label: 'Thunderstorms (CAPE)',
    shortLabel: 'CAPE',
    unitLabel: 'J/kg',
    description: 'Convective Available Potential Energy indicating severe storm instability.',
    min: 0,
    max: 3500,
    stops: [
      { val: 100, color: '#0F172A', label: 'Stable' },
      { val: 600, color: '#06B6D4', label: '600' },
      { val: 1400, color: '#F59E0B', label: '1400' },
      { val: 2400, color: '#EF4444', label: '2400' },
      { val: 3500, color: '#EC4899', label: '3500+' },
    ],
  },
  {
    id: 'aqi',
    label: 'Air Quality (SILAM / Copernicus)',
    shortLabel: 'Air Quality',
    unitLabel: 'AQI',
    description: 'Surface particulate matter and atmospheric composition index.',
    min: 0,
    max: 250,
    stops: [
      { val: 20, color: '#10B981', label: 'Good' },
      { val: 60, color: '#EAB308', label: 'Mod' },
      { val: 120, color: '#F97316', label: 'USG' },
      { val: 180, color: '#EF4444', label: 'Unhealthy' },
      { val: 250, color: '#9333EA', label: 'Hazard' },
    ],
  },
  {
    id: 'humidity',
    label: 'Relative Humidity',
    shortLabel: 'Humidity',
    unitLabel: '%',
    description: 'Near-surface water vapor saturation percentage.',
    min: 0,
    max: 100,
    stops: [
      { val: 15, color: '#D97706', label: '15%' },
      { val: 45, color: '#10B981', label: '45%' },
      { val: 75, color: '#06B6D4', label: '75%' },
      { val: 100, color: '#3B82F6', label: '100%' },
    ],
  },
  {
    id: 'clouds',
    label: 'Cloud Cover',
    shortLabel: 'Clouds',
    unitLabel: '%',
    description: 'Integrated total cloud fraction across low, mid, and high troposphere.',
    min: 0,
    max: 100,
    stops: [
      { val: 0, color: '#07090E', label: '0%' },
      { val: 50, color: '#64748B', label: '50%' },
      { val: 100, color: '#E2E8F0', label: '100%' },
    ],
  },
  {
    id: 'feels_like',
    label: 'Feels-Like Temperature',
    shortLabel: 'Feels Like',
    unitLabel: '°C',
    description: 'Apparent thermal index combining wind chill and humidity.',
    min: -40,
    max: 50,
    stops: [
      { val: -30, color: '#6366F1', label: '-30°' },
      { val: 0, color: '#06B6D4', label: '0°' },
      { val: 20, color: '#10B981', label: '20°' },
      { val: 35, color: '#F59E0B', label: '35°' },
      { val: 48, color: '#EF4444', label: '48°' },
    ],
  },
];

export const ALTITUDE_LEVELS: Array<{ id: AltitudeLevel; label: string; approxHeight: string }> = [
  { id: 'surface', label: 'Surface', approxHeight: '2m / 10m' },
  { id: '850hPa', label: '850 hPa', approxHeight: '~1.5 km' },
  { id: '700hPa', label: '700 hPa', approxHeight: '~3.0 km' },
  { id: '500hPa', label: '500 hPa', approxHeight: '~5.5 km' },
  { id: '250hPa', label: '250 hPa', approxHeight: '~10.5 km Jet' },
  { id: '10hPa', label: '10 hPa', approxHeight: '~30 km Strat' },
];

export interface NwpModelSpec {
  id: NwpModelId;
  name: string;
  agency: string;
  resolution: string;
  coverage: string;
  horizon: string;
  openMeteoKey: string;
}

export const NWP_MODELS: NwpModelSpec[] = [
  { id: 'auto', name: 'Auto (Best Resolution)', agency: 'Multi-Agency Composite', resolution: '1.3–9 km', coverage: 'Global Adaptive', horizon: '14 Days', openMeteoKey: 'best_match' },
  { id: 'ecmwf', name: 'ECMWF IFS', agency: 'ECMWF', resolution: '9 km', coverage: 'Global', horizon: '10 Days', openMeteoKey: 'ecmwf_ifs025' },
  { id: 'icon', name: 'ICON', agency: 'DWD', resolution: '13 km', coverage: 'Global', horizon: '7.5 Days', openMeteoKey: 'icon_global' },
  { id: 'icon_eu', name: 'ICON-EU', agency: 'DWD', resolution: '7 km', coverage: 'Europe', horizon: '5 Days', openMeteoKey: 'icon_eu' },
  { id: 'icon_de', name: 'ICON-D2', agency: 'DWD', resolution: '2.2 km', coverage: 'Central Europe', horizon: '48 Hours', openMeteoKey: 'icon_d2' },
  { id: 'icon_ch', name: 'ICON-CH', agency: 'MeteoSwiss', resolution: '1–2 km', coverage: 'Alpine Region', horizon: '5 Days', openMeteoKey: 'meteoswiss_icon_ch2' },
  { id: 'gfs', name: 'GFS', agency: 'NOAA / NOMADS', resolution: '25 km', coverage: 'Global', horizon: '14 Days', openMeteoKey: 'gfs_global' },
  { id: 'hrrr', name: 'HRRR', agency: 'NOAA / NOMADS', resolution: '3 km', coverage: 'CONUS', horizon: '48 Hours', openMeteoKey: 'gfs_hrrr' },
  { id: 'nam', name: 'NAM', agency: 'NOAA / NOMADS', resolution: '12 km', coverage: 'North America', horizon: '84 Hours', openMeteoKey: 'gfs_seamless' },
  { id: 'nbm', name: 'NBM', agency: 'NOAA / NOMADS', resolution: '2.5 km', coverage: 'CONUS Blend', horizon: '10 Days', openMeteoKey: 'ncep_nbm_conus' },
  { id: 'gem', name: 'GEM', agency: 'CMC Canada', resolution: '15 km', coverage: 'Global / Canada', horizon: '10 Days', openMeteoKey: 'gem_global' },
  { id: 'ukmo', name: 'UKMO', agency: 'Met Office', resolution: '10 km / 2 km', coverage: 'Global / UK', horizon: '6 Days', openMeteoKey: 'ukmo_seamless' },
  { id: 'arome', name: 'AROME', agency: 'Météo-France', resolution: '1.3 km', coverage: 'France / W. Europe', horizon: '42 Hours', openMeteoKey: 'meteofrance_arome_france' },
  { id: 'aladin', name: 'ALADIN', agency: 'ČHMÚ', resolution: '2.3 km', coverage: 'Central Europe', horizon: '72 Hours', openMeteoKey: 'icon_eu' },
  { id: 'harmonie', name: 'HARMONIE', agency: 'KNMI', resolution: '2.5 km', coverage: 'NL / Caribbean', horizon: '48 Hours', openMeteoKey: 'knmi_harmonie_arome_europe' },
  { id: 'meps', name: 'MEPS', agency: 'MET Norway', resolution: '2.5 km', coverage: 'Nordics', horizon: '66 Hours', openMeteoKey: 'metno_nordic' },
  { id: 'silam', name: 'SILAM', agency: 'FMI', resolution: '10 km', coverage: 'Global / Europe AQI', horizon: '5 Days', openMeteoKey: 'cams_europe' },
  { id: 'copernicus', name: 'Copernicus', agency: 'ECMWF / CAMS / CMEMS', resolution: '10 km', coverage: 'Global Atmosphere & Ocean', horizon: '5 Days', openMeteoKey: 'cams_global' },
];

export const VENTUSKY_DATA_SOURCES = {
  mainProviders: [
    { name: 'DWD', full: 'Deutscher Wetterdienst — German Meteorological Service', scope: 'ICON, ICON-EU, ICON-D2, National Radar' },
    { name: 'NOAA', full: 'National Oceanic and Atmospheric Administration', scope: 'GFS, HRRR, RTOFS, STOFS, NAM, NBM, GOES Satellites' },
  ],
  nwpModels: [
    { provider: 'NOAA / NOMADS', models: 'GFS, HRRR, RTOFS, STOFS, NAM, NBM' },
    { provider: 'DWD (Open Data Server)', models: 'ICON, ICON (EU), ICON (DE)' },
    { provider: 'MeteoSwiss', models: 'ICON (CH)' },
    { provider: 'Government of Canada (CMC)', models: 'GEM' },
    { provider: 'ECMWF', models: 'ECMWF IFS' },
    { provider: 'Met Office (UK)', models: 'UKMO, UKMO (UK)' },
    { provider: 'Météo-France (Données publiques)', models: 'AROME, MFWAM' },
    { provider: 'FMI (Finnish Meteorological Institute)', models: 'SILAM, SILAM (EU)' },
    { provider: 'Meteorologisk institutt (Norway)', models: 'MEPS (NO), WAVEWATCH (NO)' },
    { provider: 'ČHMÚ (Czech Hydrometeorological Institute)', models: 'ALADIN' },
    { provider: 'KNMI (Data Platform)', models: 'HARMONIE (EU), HARMONIE (CAR)' },
    { provider: 'Copernicus Services Catalogue', models: 'CAMS Air Quality & Marine Layers' },
  ],
  satelliteLayers: [
    { satellite: 'GOES-16 & GOES-17', agency: 'NOAA (processed via CIRA GeoColor)', coverage: 'Americas, Atlantic & Eastern Pacific' },
    { satellite: 'Himawari', agency: 'JMA (Japan Meteorological Agency, CIRA GeoColor)', coverage: 'East Asia, Western Pacific & Oceania' },
    { satellite: 'METEOSAT', agency: 'EUMETSAT', coverage: 'Europe, Africa & Indian Ocean' },
  ],
  radarNetworks: [
    { region: 'USA & Canada', providers: 'NOAA, CMC (USRAD)' },
    { region: 'Germany', providers: 'DWD' },
    { region: 'United Kingdom', providers: 'Met Office' },
    { region: 'France', providers: 'Météo-France' },
    { region: 'Spain', providers: 'AEMET' },
    { region: 'Nordics', providers: 'SMHI (Sweden), FMI (Finland), MET (Norway)' },
    { region: 'Central & Eastern Europe', providers: 'SHMÚ (Slovakia), ČHMÚ (Czechia), IMGW (Poland)' },
    { region: 'Netherlands', providers: 'KNMI' },
    { region: 'East Asia', providers: 'JMA (Japan), KMA (Korea), CWA (Taiwan)' },
    { region: 'World / Global Composite', providers: 'EUMETSAT, RainViewer (EURAD / WORAD)' },
  ],
};

export const OSINT_LAYER_META: Array<{
  id: OsintLayerId;
  label: string;
  source: string;
  accent: string;
}> = [
  { id: 'flights', label: 'Aviation', source: 'OpenSky Network', accent: '#34D399' },
  { id: 'satellites', label: 'Satellites', source: 'CelesTrak SGP4', accent: '#A78BFA' },
  { id: 'maritime', label: 'Maritime', source: 'Chokepoints & AIS', accent: '#2DD4BF' },
  { id: 'earthquakes', label: 'Seismic', source: 'USGS M2.5+', accent: '#F59E0B' },
  { id: 'wildfires', label: 'Wildfires', source: 'NASA EONET / FIRMS', accent: '#EF4444' },
  { id: 'cctv', label: 'Public CCTV', source: 'TfL / Caltrans / DOT', accent: '#10B981' },
  { id: 'news', label: 'Geo Events', source: 'GDELT / Incident Feed', accent: '#FB7185' },
  { id: 'spaceweather', label: 'Space & GPS', source: 'NOAA SWPC / GNSS', accent: '#FBBF24' },
  { id: 'cables', label: 'Cables & BGP', source: 'Subsea Fiber / Outages', accent: '#22C55E' },
];

export interface BasemapProviderSpec {
  id: import('../types/platform.ts').BasemapProviderId;
  name: string;
  provider: string;
  kind: 'Satellite Photo' | 'Street / Vector' | 'Topographic' | 'Night Lights' | 'Local Vector';
  maxZoom: number;
  isPhotographic: boolean;
}

export const BASEMAP_PROVIDERS: BasemapProviderSpec[] = [
  {
    id: 'esri_satellite',
    name: 'Esri World Imagery',
    provider: 'Esri / Maxar / Earthstar',
    kind: 'Satellite Photo',
    maxZoom: 14,
    isPhotographic: true,
  },
  {
    id: 'nasa_viirs',
    name: 'NASA VIIRS True Color',
    provider: 'NASA GIBS / Suomi NPP',
    kind: 'Satellite Photo',
    maxZoom: 9,
    isPhotographic: true,
  },
  {
    id: 'nasa_bluemarble',
    name: 'NASA Blue Marble NG',
    provider: 'NASA Earth Observatory',
    kind: 'Satellite Photo',
    maxZoom: 8,
    isPhotographic: true,
  },
  {
    id: 'osm',
    name: 'OpenStreetMap',
    provider: 'OpenStreetMap Contributors',
    kind: 'Street / Vector',
    maxZoom: 14,
    isPhotographic: false,
  },
  {
    id: 'opentopo',
    name: 'OpenTopoMap Relief',
    provider: 'OpenTopoMap / SRTM / OSM',
    kind: 'Topographic',
    maxZoom: 13,
    isPhotographic: false,
  },
  {
    id: 'carto_dark',
    name: 'CARTO Dark Matter',
    provider: 'CARTO / OpenStreetMap',
    kind: 'Street / Vector',
    maxZoom: 14,
    isPhotographic: false,
  },
  {
    id: 'nasa_night',
    name: 'NASA Black Marble',
    provider: 'NASA GIBS / VIIRS Night',
    kind: 'Night Lights',
    maxZoom: 8,
    isPhotographic: true,
  },
  {
    id: 'stealth_vector',
    name: 'Stealth Vector HUD',
    provider: 'Natural Earth 50m / 10m',
    kind: 'Local Vector',
    maxZoom: 12,
    isPhotographic: false,
  },
];

