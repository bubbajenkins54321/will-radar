export type ViewMode = '3d' | '2d';

export type BasemapProviderId =
  | 'esri_satellite'
  | 'nasa_viirs'
  | 'nasa_bluemarble'
  | 'nasa_night'
  | 'osm'
  | 'opentopo'
  | 'carto_dark'
  | 'stealth_vector';

export type WeatherLayerId =
  | 'temperature'
  | 'feels_like'
  | 'precipitation'
  | 'radar'
  | 'satellite'
  | 'wind'
  | 'gusts'
  | 'pressure'
  | 'humidity'
  | 'clouds'
  | 'cape'
  | 'aqi';

export type AltitudeLevel =
  | 'surface'
  | '850hPa'
  | '700hPa'
  | '500hPa'
  | '250hPa'
  | '10hPa';

export type NwpModelId =
  | 'auto'
  | 'ecmwf'
  | 'icon'
  | 'icon_eu'
  | 'icon_de'
  | 'icon_ch'
  | 'gfs'
  | 'hrrr'
  | 'nam'
  | 'nbm'
  | 'gem'
  | 'ukmo'
  | 'arome'
  | 'aladin'
  | 'harmonie'
  | 'meps'
  | 'silam'
  | 'copernicus';

export type OsintLayerId =
  | 'flights'
  | 'satellites'
  | 'maritime'
  | 'earthquakes'
  | 'wildfires'
  | 'cctv'
  | 'news'
  | 'spaceweather'
  | 'cables';

export type InteractionToolMode = 'probe' | 'ruler' | 'radius';

export type FeedSourceStatus = 'live' | 'cached' | 'loading' | 'error';

export interface FeedMeta {
  status: FeedSourceStatus;
  provider: string;
  updatedAt: string;
  count: number;
  note?: string;
}

export interface WeatherGridPoint {
  lat: number;
  lon: number;
  tempC: number;
  feelsLikeC: number;
  precipMm: number;
  radarDbz: number;
  cloudPct: number;
  windSpeedKmh: number;
  windGustKmh: number;
  windDirDeg: number;
  pressureHpa: number;
  humidityPct: number;
  capeJkg: number;
  aqi: number;
}

export interface WeatherGridResponse {
  model: NwpModelId;
  resolvedModel: string;
  altitude: AltitudeLevel;
  hourOffset: number;
  timestamp: string;
  latSteps: number;
  lonSteps: number;
  points: WeatherGridPoint[];
  meta: FeedMeta;
}

export interface MeteogramHour {
  time: string;
  tempC: number;
  feelsLikeC: number;
  precipMm: number;
  precipProb: number;
  windKmh: number;
  gustKmh: number;
  windDirDeg: number;
  pressureHpa: number;
  humidityPct: number;
  cloudPct: number;
  capeJkg: number;
  aqi: number;
}

export interface WeatherPointProbe {
  kind: 'weather_point';
  id: string;
  lat: number;
  lon: number;
  label: string;
  model: NwpModelId;
  resolvedModel: string;
  altitude: AltitudeLevel;
  elevationM?: number;
  timezone?: string;
  hourly: MeteogramHour[];
  meta: FeedMeta;
}

export interface RadarFrame {
  time: number;
  path: string;
  tileUrlTemplate: string;
  type: 'past' | 'nowcast';
}

export interface RadarResponse {
  host: string;
  generated: number;
  frames: RadarFrame[];
  meta: FeedMeta;
}

export interface RadarCrossfadeState {
  frameA: RadarFrame;
  frameB: RadarFrame;
  blend: number;
  activeIndex: number;
  totalFrames: number;
}

export interface FlightEntity {
  kind: 'flight';
  id: string;
  icao24: string;
  callsign: string;
  originCountry: string;
  lat: number;
  lon: number;
  altitudeM: number;
  velocityMs: number;
  headingDeg: number;
  verticalRate: number;
  onGround: boolean;
  category: 'commercial' | 'cargo' | 'government' | 'general';
}

export interface SatelliteEntity {
  kind: 'satellite';
  id: string;
  noradId: number;
  name: string;
  constellation: 'Station' | 'Weather' | 'Recon / Earth Obs' | 'Comms / Starlink' | 'Navigation';
  lat: number;
  lon: number;
  altitudeKm: number;
  velocityKms: number;
  inclinationDeg: number;
  orbitTrack: Array<{ lat: number; lon: number }>;
}

export interface MaritimeEntity {
  kind: 'maritime';
  id: string;
  mmsi: string;
  name: string;
  vesselType: 'Container' | 'Tanker' | 'Bulk Carrier' | 'Naval / Coast Guard' | 'LNG';
  chokepoint: string;
  lat: number;
  lon: number;
  speedKnots: number;
  headingDeg: number;
  destination: string;
  status: string;
}

export interface EarthquakeEntity {
  kind: 'earthquake';
  id: string;
  title: string;
  place: string;
  magnitude: number;
  depthKm: number;
  lat: number;
  lon: number;
  time: string;
  tsunami: boolean;
  url: string;
}

export interface WildfireEntity {
  kind: 'wildfire';
  id: string;
  title: string;
  source: string;
  lat: number;
  lon: number;
  frpMw: number;
  brightnessK: number;
  confidence: 'high' | 'nominal' | 'low';
  detectedAt: string;
  url?: string;
}

export interface CctvEntity {
  kind: 'cctv';
  id: string;
  name: string;
  city: string;
  country: string;
  provider: string;
  lat: number;
  lon: number;
  streamType: 'Live Image' | 'Traffic Corridor';
  imageUrl?: string;
  viewDirection: string;
  status: 'Active' | 'Snapshot';
}

export interface NewsEntity {
  kind: 'news';
  id: string;
  title: string;
  category: 'Geopolitics' | 'Infrastructure' | 'Aviation / Maritime' | 'Climate / Hazard';
  region: string;
  lat: number;
  lon: number;
  source: string;
  publishedAt: string;
  severity: 'elevated' | 'advisory' | 'critical';
  url?: string;
  summary: string;
}

export interface GpsJammingEntity {
  kind: 'spaceweather';
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  radiusKm: number;
  severity: 'High Interference' | 'Moderate Interference' | 'Aurora Watch';
  band: string;
  source: string;
  summary: string;
}

export interface SpaceWeatherTelemetry {
  kpIndex: number;
  kpScale: string;
  solarWindKms: number;
  bzNt: number;
  auroraOvalLat: number;
  updatedAt: string;
}

export interface SubseaCableEntity {
  id: string;
  name: string;
  capacityTbps: number;
  lengthKm: number;
  owners: string;
  rfsYear: number;
  path: Array<[number, number]>; // [lat, lon]
  landingPoints: string[];
}

export interface BgpOutageEntity {
  kind: 'cables';
  id: string;
  title: string;
  region: string;
  asn: string;
  provider: string;
  lat: number;
  lon: number;
  severity: 'Major Disruption' | 'Degraded Routing' | 'Subsea Maintenance';
  detectedAt: string;
  summary: string;
}

export interface LiveEventItem {
  id: string;
  timestamp: string;
  category: 'Seismic' | 'Wildfire' | 'Space / GPS' | 'Subsea / BGP' | 'Geopolitical';
  severity: 'critical' | 'elevated' | 'advisory';
  title: string;
  region: string;
  lat: number;
  lon: number;
  entity: SelectedEntity;
}

export type SelectedEntity =
  | WeatherPointProbe
  | FlightEntity
  | SatelliteEntity
  | MaritimeEntity
  | EarthquakeEntity
  | WildfireEntity
  | CctvEntity
  | NewsEntity
  | GpsJammingEntity
  | BgpOutageEntity;

export interface OsintBundle {
  flights: { items: FlightEntity[]; meta: FeedMeta };
  satellites: { items: SatelliteEntity[]; meta: FeedMeta };
  maritime: { items: MaritimeEntity[]; meta: FeedMeta };
  earthquakes: { items: EarthquakeEntity[]; meta: FeedMeta };
  wildfires: { items: WildfireEntity[]; meta: FeedMeta };
  cctv: { items: CctvEntity[]; meta: FeedMeta };
  news: { items: NewsEntity[]; meta: FeedMeta };
  spaceweather: { items: GpsJammingEntity[]; telemetry: SpaceWeatherTelemetry; meta: FeedMeta };
  cables: { items: BgpOutageEntity[]; cables: SubseaCableEntity[]; meta: FeedMeta };
}

export type ReconToolId =
  | 'dns'
  | 'rdap'
  | 'ssl'
  | 'ip'
  | 'internetdb'
  | 'ioc'
  | 'email'
  | 'wayback'
  | 'cve'
  | 'probe'
  | 'mcp';

export interface ReconExecutionResult {
  tool: ReconToolId;
  target: string;
  timestamp: string;
  status: 'ok' | 'error';
  source: string;
  summary: string;
  data: Record<string, unknown>;
}

export interface AiBriefing {
  id: string;
  timestamp: string;
  prompt: string;
  situationSummary: string;
  atmosphericCorrelation: string;
  threatAssessment: string;
  recommendedActions: string[];
  confidenceNote: string;
}

export interface UnitPreferences {
  temp: 'C' | 'F';
  wind: 'kmh' | 'kt' | 'mph' | 'ms';
  pressure: 'hPa' | 'inHg';
}

export interface WatchlistPin {
  id: string;
  label: string;
  lat: number;
  lon: number;
  kind: string;
  savedAt: string;
}

export interface CameraTarget {
  lat: number;
  lon: number;
  zoom: number; // 1 = global view, 8 = regional zoom
}

export type ArthurEngineMode = 'hybrid' | 'smollm2' | 'gemini' | 'ollama';

export type SmolModelId =
  | 'onnx-community/SmolLM2-135M-Instruct-ONNX'
  | 'onnx-community/SmolLM2-360M-Instruct-ONNX';

export type ArthurVoiceProvider = 'webspeech' | 'sherpa-onnx' | 'muted';

export type ArthurCynicismLevel = 'dry' | 'unfiltered';

export interface ArthurChatMessage {
  id: string;
  role: 'user' | 'arthur';
  text: string;
  engine: string;
  timestamp: string;
  actionNote?: string;
  isIdleRemark?: boolean;
}

export interface ArthurCommandAction {
  type: 'flyTo' | 'setLayer' | 'setBasemap' | 'setViewMode' | 'toggleOsint' | 'radiusScan' | 'openSettings';
  lat?: number;
  lon?: number;
  zoom?: number;
  label?: string;
  layer?: WeatherLayerId;
  basemap?: BasemapProviderId;
  viewMode?: ViewMode;
  osintLayer?: OsintLayerId;
  radiusKm?: number;
}

export interface ArthurConfig {
  engine: ArthurEngineMode;
  smolModelId: SmolModelId;
  ollamaEndpoint: string;
  ollamaModel: string;
  voiceProvider: ArthurVoiceProvider;
  sherpaEndpoint: string;
  sherpaSpeakerId: number;
  speechRate: number;
  speechPitch: number;
  cynicismLevel: ArthurCynicismLevel;
  boredomEnabled: boolean;
  idleDelaySec: number;
  whistleEnabled: boolean;
  autoSpeak: boolean;
}

export interface AlertThresholds {
  minQuakeMag: number;
  minWindKmh: number;
  minKpIndex: number;
}

export interface WorkspaceSettings {
  particleDensity: number; // 0.35 to 1.6 multiplier
  refreshIntervalSec: number;
  alertThresholds: AlertThresholds;
  hotkeysEnabled: boolean;
}

export type PlanTierId = 'scout' | 'pro' | 'enterprise';

export interface PlanUsageState {
  dailyAiTurns: number;
  dailyReconRuns: number;
  resetDate: string;
}

export interface ApiKeyPublicRecord {
  id: string;
  name: string;
  prefix: string;
  tier: PlanTierId;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  requestCount: number;
  revoked: boolean;
}

export interface ApiKeyCreateResponse {
  record: ApiKeyPublicRecord;
  rawToken: string;
}

export type BillingCycle = 'monthly' | 'annual';

export type SubscriptionStatus = 'active' | 'trialing' | 'canceled';

export interface PaymentMethodSummary {
  brand: 'Visa' | 'Mastercard' | 'Amex' | 'Invoice';
  last4: string;
  expMonth: number;
  expYear: number;
}

export interface BillingInvoice {
  id: string;
  createdAt: string;
  plan: PlanTierId;
  cycle: BillingCycle;
  amountUsd: number;
  status: 'paid' | 'refunded';
  methodSummary: string;
  mode: 'stripe' | 'unified_gateway';
  promoApplied?: string;
}

export interface BillingPlanSpec {
  id: PlanTierId;
  name: string;
  monthlyUsd: number;
  annualUsd: number;
  tagline: string;
  aiDailyLimit: number | null;
  reconDailyLimit: number | null;
  highlights: string[];
}

export interface BillingSummary {
  activePlan: PlanTierId;
  billingCycle: BillingCycle;
  status: SubscriptionStatus;
  customerEmail: string;
  paymentMethod: PaymentMethodSummary | null;
  currentPeriodEnd: string;
  stripeConfigured: boolean;
  usage: PlanUsageState;
  plans: BillingPlanSpec[];
  invoices: BillingInvoice[];
}
