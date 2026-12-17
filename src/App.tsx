import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Cable,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  CloudLightning,
  CloudRain,
  Command,
  Compass,
  Crosshair,
  Droplets,
  Eye,
  Flame,
  Gauge,
  Globe,
  Info,
  Layers,
  Lock,
  Map as MapIcon,
  Pause,
  Plane,
  Play,
  Radar,
  Radio,
  RefreshCw,
  Ruler,
  Satellite,
  Search,
  Settings,
  ShieldAlert,
  Thermometer,
  Video,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import AdvancedSettingsModal, { type SettingsTabId } from './components/AdvancedSettingsModal.tsx';
import ArthurConsole, { type ArthurActivityState } from './components/ArthurConsole.tsx';
import BillingModal from './components/BillingModal.tsx';
import CommandPaletteModal from './components/CommandPaletteModal.tsx';
import DataSourcesModal from './components/DataSourcesModal.tsx';
import Globe3DViewport from './components/Globe3DViewport.tsx';
import LocationProbeCard from './components/LocationProbeCard.tsx';
import Map2DViewport from './components/Map2DViewport.tsx';
import ReconAiDrawer from './components/ReconAiDrawer.tsx';
import {
  ALTITUDE_LEVELS,
  BASEMAP_PROVIDERS,
  NWP_MODELS,
  OSINT_LAYER_META,
  WEATHER_LAYERS,
} from './data/ventuskyCatalog.ts';
import type {
  AiBriefing,
  AltitudeLevel,
  ArthurChatMessage,
  ArthurCommandAction,
  ArthurConfig,
  BasemapProviderId,
  BillingSummary,
  CameraTarget,
  InteractionToolMode,
  LiveEventItem,
  NwpModelId,
  OsintBundle,
  OsintLayerId,
  RadarCrossfadeState,
  RadarResponse,
  ReconExecutionResult,
  ReconToolId,
  SelectedEntity,
  SmolModelId,
  UnitPreferences,
  ViewMode,
  WatchlistPin,
  WeatherGridResponse,
  WeatherLayerId,
  WorkspaceSettings,
} from './types/platform.ts';
import {
  generateArthurResponse,
  loadSmolLmModel,
  pickArthurBoredRemark,
  type SmolLoadProgress,
} from './utils/arthurBrain.ts';
import { playArthurWhistle, speakArthurText } from './utils/arthurVoice.ts';
import { prefetchRainViewerFrameTiles } from './utils/globeTextureBuilder.ts';
import { haversineKm, initialBearingDeg } from './utils/weatherMath.ts';

interface GeocodeHit {
  id: number;
  name: string;
  country?: string;
  admin1?: string;
  latitude: number;
  longitude: number;
}

const STORAGE_WATCHLIST_KEY = 'aether_osiris_watchlist_v1';
const STORAGE_UNITS_KEY = 'aether_osiris_units_v1';
const STORAGE_ARTHUR_KEY = 'aether_osiris_arthur_v1';
const STORAGE_WORKSPACE_KEY = 'aether_osiris_workspace_v1';

const DEFAULT_ARTHUR_CONFIG: ArthurConfig = {
  engine: 'hybrid',
  smolModelId: 'onnx-community/SmolLM2-135M-Instruct-ONNX',
  ollamaEndpoint: 'http://127.0.0.1:11434',
  ollamaModel: 'smollm2:360m',
  voiceProvider: 'webspeech',
  sherpaEndpoint: 'http://127.0.0.1:5000/tts',
  sherpaSpeakerId: 0,
  speechRate: 1.05,
  speechPitch: 0.84,
  cynicismLevel: 'unfiltered',
  boredomEnabled: true,
  idleDelaySec: 45,
  whistleEnabled: true,
  autoSpeak: true,
};

const DEFAULT_WORKSPACE: WorkspaceSettings = {
  particleDensity: 1.0,
  refreshIntervalSec: 90,
  alertThresholds: {
    minQuakeMag: 4.0,
    minWindKmh: 75,
    minKpIndex: 5,
  },
  hotkeysEnabled: true,
};

function todayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

const DEFAULT_BILLING_SUMMARY: BillingSummary = {
  activePlan: 'scout',
  billingCycle: 'monthly',
  status: 'active',
  customerEmail: 'operator@willandradar.local',
  paymentMethod: null,
  currentPeriodEnd: new Date(Date.now() + 30 * 86400_000).toISOString(),
  stripeConfigured: false,
  usage: { dailyAiTurns: 0, dailyReconRuns: 0, resetDate: todayDateKey() },
  plans: [],
  invoices: [],
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function loadStoredWatchlist(): WatchlistPin[] {
  try {
    const raw = localStorage.getItem(STORAGE_WATCHLIST_KEY);
    if (raw) return JSON.parse(raw) as WatchlistPin[];
  } catch {
    // ignore
  }
  return [
    { id: 'pin-zurich', label: 'Zurich / Alpine ICON-CH Sector', lat: 47.37, lon: 8.54, kind: 'weather_point', savedAt: new Date().toISOString() },
    { id: 'pin-nyc', label: 'New York / North Atlantic Jet', lat: 40.71, lon: -74.01, kind: 'weather_point', savedAt: new Date().toISOString() },
    { id: 'pin-tokyo', label: 'Tokyo / Himawari Pacific Sector', lat: 35.68, lon: 139.77, kind: 'weather_point', savedAt: new Date().toISOString() },
  ];
}

function renderLayerIcon(id: WeatherLayerId) {
  switch (id) {
    case 'temperature':
    case 'feels_like':
      return <Thermometer className="w-3.5 h-3.5 shrink-0" />;
    case 'radar':
      return <Radio className="w-3.5 h-3.5 shrink-0" />;
    case 'precipitation':
      return <CloudRain className="w-3.5 h-3.5 shrink-0" />;
    case 'wind':
    case 'gusts':
      return <Wind className="w-3.5 h-3.5 shrink-0" />;
    case 'pressure':
      return <Gauge className="w-3.5 h-3.5 shrink-0" />;
    case 'humidity':
      return <Droplets className="w-3.5 h-3.5 shrink-0" />;
    case 'clouds':
    case 'satellite':
      return <Cloud className="w-3.5 h-3.5 shrink-0" />;
    case 'cape':
      return <CloudLightning className="w-3.5 h-3.5 shrink-0" />;
    case 'aqi':
      return <Eye className="w-3.5 h-3.5 shrink-0" />;
  }
}

function renderOsintIcon(id: OsintLayerId) {
  switch (id) {
    case 'flights':
      return <Plane className="w-3.5 h-3.5 shrink-0 text-emerald-400" />;
    case 'satellites':
      return <Satellite className="w-3.5 h-3.5 shrink-0 text-purple-400" />;
    case 'maritime':
      return <Waves className="w-3.5 h-3.5 shrink-0 text-teal-400" />;
    case 'earthquakes':
      return <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-400" />;
    case 'wildfires':
      return <Flame className="w-3.5 h-3.5 shrink-0 text-red-400" />;
    case 'cctv':
      return <Video className="w-3.5 h-3.5 shrink-0 text-emerald-400" />;
    case 'news':
      return <Compass className="w-3.5 h-3.5 shrink-0 text-rose-400" />;
    case 'spaceweather':
      return <Activity className="w-3.5 h-3.5 shrink-0 text-amber-300" />;
    case 'cables':
      return <Cable className="w-3.5 h-3.5 shrink-0 text-emerald-400" />;
  }
}

export default function App() {
  // Primary Workspace & Geospatial Viewport State
  const [viewMode, setViewMode] = useState<ViewMode>('3d');
  const [basemap, setBasemap] = useState<BasemapProviderId>('esri_satellite');
  const [cameraTarget, setCameraTarget] = useState<CameraTarget>({ lat: 28, lon: 10, zoom: 1.6 });

  // Ventusky Meteorological & Cartographic State
  const [activeLayer, setActiveLayer] = useState<WeatherLayerId>('wind');
  const [altitude, setAltitude] = useState<AltitudeLevel>('surface');
  const [model, setModel] = useState<NwpModelId>('auto');
  const [hourOffset, setHourOffset] = useState<number>(0);
  const [isTimelinePlaying, setIsTimelinePlaying] = useState<boolean>(false);
  const [weatherOpacity, setWeatherOpacity] = useState<number>(0.54);
  const [showWindParticles, setShowWindParticles] = useState<boolean>(true);
  const [showIsobars, setShowIsobars] = useState<boolean>(true);
  const [showTerminator, setShowTerminator] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showBorders, setShowBorders] = useState<boolean>(true);
  const [highRes10m, setHighRes10m] = useState<boolean>(false);
  const [units, setUnits] = useState<UnitPreferences>(() =>
    loadJson<UnitPreferences>(STORAGE_UNITS_KEY, { temp: 'C', wind: 'kmh', pressure: 'hPa' }),
  );
  const [workspace, setWorkspace] = useState<WorkspaceSettings>(() =>
    loadJson<WorkspaceSettings>(STORAGE_WORKSPACE_KEY, DEFAULT_WORKSPACE),
  );

  const [weatherGrid, setWeatherGrid] = useState<WeatherGridResponse | null>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(false);
  const [radar, setRadar] = useState<RadarResponse | null>(null);
  const [radarPosition, setRadarPosition] = useState<number>(0);
  const radarInitializedRef = useRef<boolean>(false);

  // Streamlined Floating Popovers (Collapsed by default so 3D satellite globe breathes)
  const [layersExpanded, setLayersExpanded] = useState<boolean>(false);
  const [osintPanelExpanded, setOsintPanelExpanded] = useState<boolean>(false);

  // Tactical Ruler & Radius Proximity Scan State
  const [interactionTool, setInteractionTool] = useState<InteractionToolMode>('probe');
  const [rulerWaypoints, setRulerWaypoints] = useState<Array<{ lat: number; lon: number }>>([]);
  const [radiusScan, setRadiusScan] = useState<{ lat: number; lon: number; radiusKm: number } | null>(null);
  const [radiusPresetKm, setRadiusPresetKm] = useState<number>(500);

  // OSIRIS OSINT Feeds State
  const [osint, setOsint] = useState<OsintBundle | null>(null);
  const [osintLoading, setOsintLoading] = useState<boolean>(false);
  const [osintEnabled, setOsintEnabled] = useState<Record<OsintLayerId, boolean>>({
    flights: true,
    satellites: true,
    maritime: true,
    earthquakes: true,
    wildfires: true,
    cctv: false,
    news: true,
    spaceweather: true,
    cables: true,
  });

  // Search, Probe & Entity Selection State
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodeHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedEntity, setSelectedEntity] = useState<SelectedEntity | null>(null);
  const [probeCoords, setProbeCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [probeLoading, setProbeLoading] = useState(false);

  // Modals & Drawers
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('atmosphere');
  const [billingOpen, setBillingOpen] = useState(false);
  const [gateReason, setGateReason] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'recon' | 'events' | 'ai' | 'watchlist'>('recon');

  // Unified Billing Hub State (authoritative from /api/billing/summary)
  const [billingSummary, setBillingSummary] = useState<BillingSummary>(DEFAULT_BILLING_SUMMARY);
  const activePlan = billingSummary.activePlan;
  const usage = billingSummary.usage;

  // RECON State
  const [reconTool, setReconTool] = useState<ReconToolId>('dns');
  const [reconTargetInput, setReconTargetInput] = useState('ventusky.com');
  const [reconResult, setReconResult] = useState<ReconExecutionResult | null>(null);
  const [reconLoading, setReconLoading] = useState(false);
  const [reconError, setReconError] = useState<string | null>(null);

  // Gemini Structured Intelligence Analyst State
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiBriefings, setAiBriefings] = useState<AiBriefing[]>([]);

  // Arthur Jarvis Schopenhauer Copilot State
  const [arthurConfig, setArthurConfig] = useState<ArthurConfig>(() =>
    loadJson<ArthurConfig>(STORAGE_ARTHUR_KEY, DEFAULT_ARTHUR_CONFIG),
  );
  const [arthurExpanded, setArthurExpanded] = useState(false);
  const [arthurLoading, setArthurLoading] = useState(false);
  const [arthurError, setArthurError] = useState<string | null>(null);
  const [arthurActivity, setArthurActivity] = useState<ArthurActivityState>('ready');
  const [smolProgress, setSmolProgress] = useState<SmolLoadProgress>({
    status: 'idle',
    progressPct: 0,
    detail: 'Not loaded yet',
    backend: 'unloaded',
  });
  const [arthurMessages, setArthurMessages] = useState<ArthurChatMessage[]>([
    {
      id: 'arthur-boot',
      role: 'arthur',
      text: 'Watch is live. Point at something worth scanning or let me enjoy the quiet.',
      engine: 'standby',
      timestamp: new Date().toISOString(),
    },
  ]);

  // Watchlist State
  const [watchlist, setWatchlist] = useState<WatchlistPin[]>(loadStoredWatchlist);

  // Inactivity Tracking for Arthur Boredom & Whistling
  const lastActivityRef = useRef<number>(Date.now());
  const lastIdleTriggerRef = useRef<number>(0);
  const lastBoredRemarkRef = useRef<string>('');

  const bumpActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_UNITS_KEY, JSON.stringify(units));
    } catch {
      // ignore
    }
  }, [units]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WORKSPACE_KEY, JSON.stringify(workspace));
    } catch {
      // ignore
    }
  }, [workspace]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ARTHUR_KEY, JSON.stringify(arthurConfig));
    } catch {
      // ignore
    }
  }, [arthurConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WATCHLIST_KEY, JSON.stringify(watchlist));
    } catch {
      // ignore
    }
  }, [watchlist]);

  // Fetch Unified Billing Summary on mount
  const refreshBillingSummary = useCallback(async () => {
    try {
      const r = await fetch('/api/billing/summary');
      if (r.ok) {
        const data = (await r.json()) as BillingSummary;
        setBillingSummary(data);
      }
    } catch {
      // keep fallback state
    }
  }, []);

  useEffect(() => {
    refreshBillingSummary();
  }, [refreshBillingSummary]);

  const openGateModal = useCallback(
    (reason: string) => {
      setGateReason(reason);
      setSettingsOpen(false);
      refreshBillingSummary();
      setBillingOpen(true);
    },
    [refreshBillingSummary],
  );

  const isProUnlocked = activePlan === 'pro' || activePlan === 'enterprise';
  const isEnterpriseUnlocked = activePlan === 'enterprise';

  const handleSelectBasemap = useCallback(
    (next: BasemapProviderId) => {
      if (next === 'nasa_viirs' && !isProUnlocked) {
        openGateModal('NASA VIIRS Live Daily True-Color Satellite requires Operator Pro.');
        return;
      }
      setBasemap(next);
    },
    [isProUnlocked, openGateModal],
  );

  const handleToggleHighRes10m = useCallback(
    (next: boolean) => {
      if (next && !isProUnlocked) {
        openGateModal('On-demand 10m Ultra-HD Coastline Vectors require Operator Pro.');
        return;
      }
      setHighRes10m(next);
    },
    [isProUnlocked, openGateModal],
  );

  // Fetch Weather Grid
  useEffect(() => {
    let cancelled = false;
    setWeatherLoading(true);
    fetch(
      `/api/weather/grid?model=${encodeURIComponent(model)}&alt=${encodeURIComponent(altitude)}&hour=${hourOffset}`,
    )
      .then((r) => r.json())
      .then((data: WeatherGridResponse) => {
        if (!cancelled && data?.points) {
          setWeatherGrid(data);
        }
      })
      .catch(() => {
        // Retain previous grid if transient error
      })
      .finally(() => {
        if (!cancelled) setWeatherLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [model, altitude, hourOffset]);

  // Fetch RainViewer Radar Frames & OSINT Bundle on configurable cadence
  const refreshOsint = useCallback(async () => {
    setOsintLoading(true);
    try {
      const [osintRes, radarRes] = await Promise.all([
        fetch('/api/osint/all').then((r) => r.json()),
        fetch('/api/radar/frames').then((r) => r.json()),
      ]);
      if (osintRes?.flights) setOsint(osintRes as OsintBundle);
      if (radarRes?.frames) {
        const nextRadar = radarRes as RadarResponse;
        setRadar(nextRadar);
        const count = nextRadar.frames.length;
        if (count > 0) {
          if (!radarInitializedRef.current) {
            radarInitializedRef.current = true;
            setRadarPosition(count - 1);
          } else {
            setRadarPosition((prev) => Math.max(0, Math.min(count - 1, prev)));
          }
        }
      }
    } catch {
      // keep existing state
    } finally {
      setOsintLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshOsint();
    const timer = window.setInterval(
      refreshOsint,
      Math.max(30, workspace.refreshIntervalSec) * 1000,
    );
    return () => window.clearInterval(timer);
  }, [refreshOsint, workspace.refreshIntervalSec]);

  const isRadarMode = activeLayer === 'radar' && Boolean(radar?.frames.length);

  const radarTransition = useMemo<RadarCrossfadeState | null>(() => {
    if (!isRadarMode || !radar?.frames.length) return null;
    const frames = radar.frames;
    const totalFrames = frames.length;
    const clamped = Math.max(0, Math.min(totalFrames - 1, radarPosition));
    const idxA = Math.floor(clamped);
    const idxB = Math.min(totalFrames - 1, idxA + 1);
    const blend = idxA === idxB ? 0 : clamped - idxA;
    const activeIndex = Math.round(clamped);
    return {
      frameA: frames[idxA],
      frameB: frames[idxB],
      blend,
      activeIndex,
      totalFrames,
    };
  }, [isRadarMode, radar, radarPosition]);

  // Pre-warm upcoming RainViewer radar composite tiles ahead of cross-fade
  useEffect(() => {
    if (!isRadarMode || !radar?.frames.length) return;
    const frames = radar.frames;
    const baseIdx = Math.floor(Math.max(0, Math.min(frames.length - 1, radarPosition)));
    prefetchRainViewerFrameTiles(frames[baseIdx]?.path, 2);
    prefetchRainViewerFrameTiles(frames[(baseIdx + 1) % frames.length]?.path, 2);
    prefetchRainViewerFrameTiles(frames[(baseIdx + 2) % frames.length]?.path, 2);
  }, [isRadarMode, radar, Math.floor(radarPosition)]);

  // Timeline playback loop (smooth rAF cross-fade in Radar mode, 3h NWP steps otherwise)
  useEffect(() => {
    if (!isTimelinePlaying) return;

    if (isRadarMode && radar?.frames.length && radar.frames.length > 1) {
      const maxIdx = radar.frames.length - 1;
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (prefersReducedMotion) {
        const id = window.setInterval(() => {
          setRadarPosition((prev) => {
            const next = Math.round(prev) + 1;
            return next > maxIdx ? 0 : next;
          });
        }, 1100);
        return () => window.clearInterval(id);
      }

      let rafId = 0;
      let lastTime = performance.now();
      let dwellRemainingMs = 0;
      const framesPerSecond = 0.78;

      const step = (now: number) => {
        const dtMs = Math.min(100, Math.max(0, now - lastTime));
        lastTime = now;

        if (dwellRemainingMs > 0) {
          dwellRemainingMs -= dtMs;
          if (dwellRemainingMs <= 0) {
            setRadarPosition(0);
          }
        } else {
          setRadarPosition((prev) => {
            const next = prev + (dtMs / 1000) * framesPerSecond;
            if (next >= maxIdx) {
              dwellRemainingMs = 650;
              return maxIdx;
            }
            return next;
          });
        }

        rafId = window.requestAnimationFrame(step);
      };

      rafId = window.requestAnimationFrame(step);
      return () => window.cancelAnimationFrame(rafId);
    }

    const id = window.setInterval(() => {
      setHourOffset((prev) => (prev >= 120 ? 0 : prev + 3));
    }, 1500);
    return () => window.clearInterval(id);
  }, [isTimelinePlaying, isRadarMode, radar]);

  // Track user pointer/keyboard activity for Arthur idle clock
  useEffect(() => {
    const mark = () => bumpActivity();
    window.addEventListener('pointerdown', mark, { passive: true });
    window.addEventListener('wheel', mark, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', mark);
      window.removeEventListener('wheel', mark);
    };
  }, [bumpActivity]);

  // Global Hotkeys (Ctrl+K Command Palette, J Arthur, , Settings, Left/Right Arrows, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      bumpActivity();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        setSourcesOpen(false);
        setSettingsOpen(false);
        setBillingOpen(false);
        setPaletteOpen(false);
        return;
      }

      if (!workspace.hotkeysEnabled) return;

      if (e.key === 'ArrowRight') {
        if (isRadarMode && radar?.frames.length) {
          setRadarPosition((p) => Math.min(radar.frames.length - 1, Math.round(p) + 1));
        } else {
          setHourOffset((h) => Math.min(120, h + 3));
        }
      } else if (e.key === 'ArrowLeft') {
        if (isRadarMode && radar?.frames.length) {
          setRadarPosition((p) => Math.max(0, Math.round(p) - 1));
        } else {
          setHourOffset((h) => Math.max(0, h - 3));
        }
      } else if (e.key.toLowerCase() === 'j') {
        setArthurExpanded((v) => !v);
      } else if (e.key === ',') {
        setGateReason(null);
        setSettingsTab('atmosphere');
        setSettingsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bumpActivity, workspace.hotkeysEnabled, isRadarMode, radar]);

  const activeTimestamp = useMemo(() => {
    if (weatherGrid?.timestamp) return weatherGrid.timestamp;
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + hourOffset);
    return d.toISOString();
  }, [weatherGrid, hourOffset]);

  // Speak helper for Arthur
  const speakArthur = useCallback(
    async (text: string) => {
      if (!arthurConfig.autoSpeak || arthurConfig.voiceProvider === 'muted') return;
      setArthurActivity('speaking');
      try {
        await speakArthurText(text, arthurConfig);
      } finally {
        setArthurActivity('ready');
      }
    },
    [arthurConfig],
  );

  // Trigger procedural Arthur whistle
  const triggerArthurWhistle = useCallback(async () => {
    setArthurActivity('whistling');
    const played = await playArthurWhistle();
    if (played) {
      setArthurMessages((prev) => [
        ...prev.slice(-14),
        {
          id: `whistle-${Date.now()}`,
          role: 'arthur',
          text: '*whistles idly while staring at empty airspace*',
          engine: 'idle-whistle',
          timestamp: new Date().toISOString(),
          isIdleRemark: true,
        },
      ]);
    }
    window.setTimeout(() => {
      setArthurActivity((cur) => (cur === 'whistling' ? 'ready' : cur));
    }, 1800);
  }, []);

  // Arthur Idle Boredom & Whistling Background Loop
  useEffect(() => {
    if (!arthurConfig.boredomEnabled && !arthurConfig.whistleEnabled) return;

    const timer = window.setInterval(() => {
      if (arthurLoading || settingsOpen || billingOpen || paletteOpen) return;
      const now = Date.now();
      const idleMs = arthurConfig.idleDelaySec * 1000;
      if (now - lastActivityRef.current < idleMs) return;
      if (now - lastIdleTriggerRef.current < idleMs) return;

      lastIdleTriggerRef.current = now;

      const canWhistle = arthurConfig.whistleEnabled && arthurConfig.voiceProvider !== 'muted';
      const doWhistle = canWhistle && (!arthurConfig.boredomEnabled || Math.random() < 0.45);

      if (doWhistle) {
        triggerArthurWhistle();
      } else if (arthurConfig.boredomEnabled) {
        const remark = pickArthurBoredRemark(
          arthurConfig.cynicismLevel,
          {
            kpIndex: osint?.spaceweather.telemetry.kpIndex,
            flightsCount: osint?.flights.items.length,
            quakesCount: osint?.earthquakes.items.length,
            layer: activeLayer,
          },
          lastBoredRemarkRef.current,
        );
        lastBoredRemarkRef.current = remark;
        setArthurActivity('bored');
        setArthurMessages((prev) => [
          ...prev.slice(-14),
          {
            id: `bored-${Date.now()}`,
            role: 'arthur',
            text: remark,
            engine: 'idle-boredom',
            timestamp: new Date().toISOString(),
            isIdleRemark: true,
          },
        ]);
        speakArthur(remark);
      }
    }, 5000);

    return () => window.clearInterval(timer);
  }, [
    arthurConfig,
    arthurLoading,
    settingsOpen,
    billingOpen,
    paletteOpen,
    osint,
    activeLayer,
    triggerArthurWhistle,
    speakArthur,
  ]);

  // Execute Jarvis Map Commands emitted by Arthur
  const applyArthurCommand = useCallback(
    (cmd?: ArthurCommandAction) => {
      if (!cmd) return;
      switch (cmd.type) {
        case 'flyTo':
          if (typeof cmd.lat === 'number' && typeof cmd.lon === 'number') {
            setCameraTarget({ lat: cmd.lat, lon: cmd.lon, zoom: cmd.zoom ?? 4.6 });
          }
          break;
        case 'setLayer':
          if (cmd.layer) setActiveLayer(cmd.layer);
          break;
        case 'setBasemap':
          if (cmd.basemap) handleSelectBasemap(cmd.basemap);
          break;
        case 'setViewMode':
          if (cmd.viewMode) setViewMode(cmd.viewMode);
          break;
        case 'toggleOsint':
          if (cmd.osintLayer) {
            setOsintEnabled((prev) => ({
              ...prev,
              [cmd.osintLayer!]: !prev[cmd.osintLayer!],
            }));
          }
          break;
        case 'radiusScan':
          setInteractionTool('radius');
          setRadiusScan({
            lat: cameraTarget.lat,
            lon: cameraTarget.lon,
            radiusKm: cmd.radiusKm ?? 500,
          });
          break;
        case 'openSettings':
          setGateReason(null);
          setSettingsTab('arthur');
          setSettingsOpen(true);
          break;
      }
    },
    [cameraTarget, handleSelectBasemap],
  );

  // Send message to Arthur Jarvis Brain
  const handleArthurSend = useCallback(
    async (text: string) => {
      bumpActivity();
      const dailyLimit = activePlan === 'scout' ? 25 : activePlan === 'pro' ? 250 : Infinity;
      if (usage.dailyAiTurns >= dailyLimit) {
        openGateModal(
          `Scout daily AI limit (${dailyLimit} queries) reached. Upgrade to Operator Pro or Enterprise for higher quotas.`,
        );
        return;
      }

      const userMsg: ArthurChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text,
        engine: 'operator',
        timestamp: new Date().toISOString(),
      };

      setArthurMessages((prev) => [...prev.slice(-14), userMsg]);
      setArthurExpanded(true);
      setArthurLoading(true);
      setArthurError(null);
      setArthurActivity('thinking');

      try {
        const coords = selectedEntity
          ? { lat: selectedEntity.lat, lon: selectedEntity.lon }
          : probeCoords ?? { lat: cameraTarget.lat, lon: cameraTarget.lon };

        const result = await generateArthurResponse({
          message: text,
          config: arthurConfig,
          history: arthurMessages,
          context: {
            coordinates: coords,
            weather: {
              model: weatherGrid?.resolvedModel || model,
              layer: activeLayer,
              altitude,
              summaryText: `+${hourOffset}h (${activeTimestamp})`,
            },
            osintCounts: osint
              ? {
                  flights: osint.flights.items.length,
                  satellites: osint.satellites.items.length,
                  maritime: osint.maritime.items.length,
                  earthquakes: osint.earthquakes.items.length,
                  wildfires: osint.wildfires.items.length,
                  spaceweather: osint.spaceweather.items.length,
                  cables: osint.cables.items.length,
                }
              : undefined,
            spaceWeather: osint?.spaceweather.telemetry,
            selectedEntity,
            viewMode,
            basemap,
            plan: activePlan,
          },
        });

        applyArthurCommand(result.command);

        const arthurReply: ArthurChatMessage = {
          id: `a-${Date.now()}`,
          role: 'arthur',
          text: result.reply,
          engine: result.engine,
          timestamp: new Date().toISOString(),
          actionNote: result.actionNote,
        };

        setArthurMessages((prev) => [...prev.slice(-14), arthurReply]);
        setBillingSummary((prev) => ({
          ...prev,
          usage: { ...prev.usage, dailyAiTurns: prev.usage.dailyAiTurns + 1 },
        }));
        speakArthur(result.reply);
      } catch (err) {
        setArthurError(err instanceof Error ? err.message : 'Arthur core error');
        setArthurActivity('ready');
      } finally {
        setArthurLoading(false);
      }
    },
    [
      bumpActivity,
      activePlan,
      usage.dailyAiTurns,
      openGateModal,
      selectedEntity,
      probeCoords,
      cameraTarget,
      arthurConfig,
      arthurMessages,
      weatherGrid,
      model,
      activeLayer,
      altitude,
      hourOffset,
      activeTimestamp,
      osint,
      viewMode,
      basemap,
      applyArthurCommand,
      speakArthur,
    ],
  );

  // Warm / Cache SmolLM2 in Browser
  const handleWarmSmolModel = useCallback(async (modelId: SmolModelId) => {
    try {
      await loadSmolLmModel(modelId, setSmolProgress);
      setArthurError(null);
    } catch (err) {
      setArthurError(err instanceof Error ? err.message : 'Browser SmolLM2 load failed');
    }
  }, []);

  // Probe Weather Point OR place Tactical Ruler / Radius Scan Pin
  const handleSelectLocation = useCallback(
    async (lat: number, lon: number, customLabel?: string) => {
      bumpActivity();
      if (interactionTool === 'ruler') {
        setRulerWaypoints((prev) => [...prev, { lat, lon }]);
        return;
      }
      if (interactionTool === 'radius') {
        setRadiusScan({ lat, lon, radiusKm: radiusPresetKm });
        return;
      }

      setProbeCoords({ lat, lon });
      setProbeLoading(true);
      try {
        const res = await fetch(
          `/api/weather/point?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&model=${encodeURIComponent(model)}&alt=${encodeURIComponent(altitude)}${customLabel ? `&label=${encodeURIComponent(customLabel)}` : ''}`,
        );
        if (res.ok) {
          const probe = (await res.json()) as SelectedEntity;
          setSelectedEntity(probe);
        }
      } finally {
        setProbeLoading(false);
      }
    },
    [bumpActivity, interactionTool, radiusPresetKm, model, altitude],
  );

  // Location / Coordinate Search
  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    const coordMatch = q.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (coordMatch) {
      const lat = Math.max(-85, Math.min(85, Number(coordMatch[1])));
      const lon = Math.max(-180, Math.min(180, Number(coordMatch[2])));
      setSearchResults([]);
      setCameraTarget({ lat, lon, zoom: 4.5 });
      setInteractionTool('probe');
      setProbeCoords({ lat, lon });
      const res = await fetch(
        `/api/weather/point?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&model=${encodeURIComponent(model)}&alt=${encodeURIComponent(altitude)}`,
      );
      if (res.ok) setSelectedEntity((await res.json()) as SelectedEntity);
      return;
    }

    setSearching(true);
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
      if (res.ok) {
        const data = (await res.json()) as { results?: GeocodeHit[] };
        setSearchResults(data.results ?? []);
      }
    } finally {
      setSearching(false);
    }
  };

  // Run OSIRIS RECON Tool (with daily tier quota check)
  const handleRunRecon = useCallback(
    async (tool: ReconToolId, target: string) => {
      bumpActivity();
      const reconLimit = activePlan === 'scout' ? 15 : activePlan === 'pro' ? 200 : Infinity;
      if (usage.dailyReconRuns >= reconLimit) {
        openGateModal(
          `Scout daily RECON limit (${reconLimit} scans) reached. Upgrade to Operator Pro or Enterprise.`,
        );
        return;
      }

      setReconTool(tool);
      setReconTargetInput(target);
      setReconLoading(true);
      setReconError(null);
      try {
        const res = await fetch(`/api/recon/${encodeURIComponent(tool)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || 'Recon query failed');
        }
        setReconResult(json as ReconExecutionResult);
        setBillingSummary((prev) => ({
          ...prev,
          usage: { ...prev.usage, dailyReconRuns: prev.usage.dailyReconRuns + 1 },
        }));
        fetch('/api/billing/usage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'recon' }),
        }).catch(() => {});
      } catch (err) {
        setReconError(err instanceof Error ? err.message : 'Recon execution failed');
      } finally {
        setReconLoading(false);
      }
    },
    [bumpActivity, activePlan, usage.dailyReconRuns, openGateModal],
  );

  // Run Gemini Intelligence Briefing inside Drawer
  const handleRunAiAnalysis = useCallback(
    async (promptText: string) => {
      bumpActivity();
      const dailyLimit = activePlan === 'scout' ? 25 : activePlan === 'pro' ? 250 : Infinity;
      if (usage.dailyAiTurns >= dailyLimit) {
        openGateModal(`Daily AI briefing quota (${dailyLimit}) reached.`);
        return;
      }

      setAiLoading(true);
      setAiError(null);
      try {
        const coords = selectedEntity
          ? { lat: selectedEntity.lat, lon: selectedEntity.lon }
          : probeCoords ?? { lat: cameraTarget.lat, lon: cameraTarget.lon };

        const res = await fetch('/api/ai/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(35000),
          body: JSON.stringify({
            prompt: promptText,
            context: {
              coordinates: coords,
              weather: {
                model: weatherGrid?.resolvedModel || model,
                layer: activeLayer,
                altitude,
                summaryText: `Forecast hour +${hourOffset}h (${weatherGrid?.timestamp || 'live'})`,
              },
              osintCounts: osint
                ? {
                    flights: osint.flights.items.length,
                    satellites: osint.satellites.items.length,
                    maritime: osint.maritime.items.length,
                    earthquakes: osint.earthquakes.items.length,
                    wildfires: osint.wildfires.items.length,
                    cctv: osint.cctv.items.length,
                    news: osint.news.items.length,
                    spaceweather: osint.spaceweather.items.length,
                    cables: osint.cables.items.length,
                  }
                : undefined,
              selectedEntity: selectedEntity
                ? selectedEntity.kind === 'weather_point'
                  ? {
                      kind: 'weather_point',
                      label: selectedEntity.label,
                      lat: selectedEntity.lat,
                      lon: selectedEntity.lon,
                      currentHour: selectedEntity.hourly[0],
                    }
                  : selectedEntity
                : undefined,
              reconResult,
            },
          }),
        });
        const rawText = await res.text();
        let json: Record<string, unknown> = {};
        try {
          json = JSON.parse(rawText);
        } catch {
          throw new Error(res.ok ? 'Invalid briefing JSON' : `AI backend HTTP ${res.status}`);
        }
        if (!res.ok) {
          throw new Error(String(json.error || `AI briefing failed (HTTP ${res.status})`));
        }
        setAiBriefings((prev) => [json as unknown as AiBriefing, ...prev.slice(0, 6)]);
        setBillingSummary((prev) => ({
          ...prev,
          usage: { ...prev.usage, dailyAiTurns: prev.usage.dailyAiTurns + 1 },
        }));
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'Gemini intelligence analysis failed');
      } finally {
        setAiLoading(false);
      }
    },
    [
      bumpActivity,
      activePlan,
      usage.dailyAiTurns,
      openGateModal,
      selectedEntity,
      probeCoords,
      cameraTarget,
      weatherGrid,
      model,
      activeLayer,
      altitude,
      hourOffset,
      osint,
      reconResult,
    ],
  );

  const activeLayerMeta = useMemo(
    () => WEATHER_LAYERS.find((l) => l.id === activeLayer) ?? WEATHER_LAYERS[0],
    [activeLayer],
  );

  const activeBasemapMeta = useMemo(
    () => BASEMAP_PROVIDERS.find((b) => b.id === basemap) ?? BASEMAP_PROVIDERS[0],
    [basemap],
  );

  // Live Streaming OSINT Event & Alert Feed (uses configured alertThresholds)
  const liveEvents = useMemo<LiveEventItem[]>(() => {
    if (!osint) return [];
    const items: LiveEventItem[] = [];

    for (const eq of osint.earthquakes.items) {
      if (eq.magnitude < Math.min(2.5, workspace.alertThresholds.minQuakeMag - 1.5)) continue;
      items.push({
        id: `ev-${eq.id}`,
        timestamp: eq.time,
        category: 'Seismic',
        severity:
          eq.magnitude >= workspace.alertThresholds.minQuakeMag + 1.2 || eq.tsunami
            ? 'critical'
            : eq.magnitude >= workspace.alertThresholds.minQuakeMag
              ? 'elevated'
              : 'advisory',
        title: `M${eq.magnitude} Earthquake · ${eq.place}`,
        region: `Depth ${eq.depthKm} km`,
        lat: eq.lat,
        lon: eq.lon,
        entity: eq,
      });
    }

    for (const fire of osint.wildfires.items) {
      items.push({
        id: `ev-${fire.id}`,
        timestamp: fire.detectedAt,
        category: 'Wildfire',
        severity: fire.frpMw >= 80 ? 'critical' : 'elevated',
        title: fire.title,
        region: `${fire.source} · ${fire.frpMw} MW`,
        lat: fire.lat,
        lon: fire.lon,
        entity: fire,
      });
    }

    for (const jam of osint.spaceweather.items) {
      items.push({
        id: `ev-${jam.id}`,
        timestamp: osint.spaceweather.telemetry.updatedAt,
        category: 'Space / GPS',
        severity:
          jam.severity === 'High Interference' ||
          osint.spaceweather.telemetry.kpIndex >= workspace.alertThresholds.minKpIndex
            ? 'critical'
            : 'elevated',
        title: `${jam.name} (${jam.band})`,
        region: jam.region,
        lat: jam.lat,
        lon: jam.lon,
        entity: jam,
      });
    }

    for (const bgp of osint.cables.items) {
      items.push({
        id: `ev-${bgp.id}`,
        timestamp: bgp.detectedAt,
        category: 'Subsea / BGP',
        severity: bgp.severity === 'Major Disruption' ? 'critical' : 'advisory',
        title: `${bgp.title} (${bgp.asn})`,
        region: bgp.region,
        lat: bgp.lat,
        lon: bgp.lon,
        entity: bgp,
      });
    }

    for (const nw of osint.news.items) {
      items.push({
        id: `ev-${nw.id}`,
        timestamp: nw.publishedAt,
        category: 'Geopolitical',
        severity: nw.severity,
        title: nw.title,
        region: `${nw.region} · ${nw.source}`,
        lat: nw.lat,
        lon: nw.lon,
        entity: nw,
      });
    }

    return items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [osint, workspace.alertThresholds]);

  // Great-Circle Ruler Telemetry
  const rulerMetrics = useMemo(() => {
    if (rulerWaypoints.length < 2) return null;
    let totalKm = 0;
    for (let i = 1; i < rulerWaypoints.length; i++) {
      totalKm += haversineKm(
        rulerWaypoints[i - 1].lat,
        rulerWaypoints[i - 1].lon,
        rulerWaypoints[i].lat,
        rulerWaypoints[i].lon,
      );
    }
    const lastA = rulerWaypoints[rulerWaypoints.length - 2];
    const lastB = rulerWaypoints[rulerWaypoints.length - 1];
    const bearingDeg = initialBearingDeg(lastA.lat, lastA.lon, lastB.lat, lastB.lon);
    return {
      totalKm,
      totalNm: totalKm * 0.539957,
      bearingDeg,
    };
  }, [rulerWaypoints]);

  // Geodesic Radius Proximity Scan Hits
  const radiusHits = useMemo(() => {
    if (!radiusScan || !osint) return [];
    const results: Array<{ label: string; distKm: number; entity: SelectedEntity }> = [];
    const collect = (list: SelectedEntity[], labelFn: (e: SelectedEntity) => string) => {
      for (const ent of list) {
        const d = haversineKm(radiusScan.lat, radiusScan.lon, ent.lat, ent.lon);
        if (d <= radiusScan.radiusKm) {
          results.push({ label: labelFn(ent), distKm: d, entity: ent });
        }
      }
    };

    if (osintEnabled.flights) {
      collect(osint.flights.items, (e) => (e.kind === 'flight' ? `Flight ${e.callsign}` : ''));
    }
    if (osintEnabled.satellites) {
      collect(osint.satellites.items, (e) => (e.kind === 'satellite' ? e.name : ''));
    }
    if (osintEnabled.maritime) {
      collect(osint.maritime.items, (e) => (e.kind === 'maritime' ? e.name : ''));
    }
    if (osintEnabled.earthquakes) {
      collect(osint.earthquakes.items, (e) => (e.kind === 'earthquake' ? `M${e.magnitude} ${e.place}` : ''));
    }
    if (osintEnabled.wildfires) {
      collect(osint.wildfires.items, (e) => (e.kind === 'wildfire' ? e.title : ''));
    }
    if (osintEnabled.spaceweather) {
      collect(osint.spaceweather.items, (e) => (e.kind === 'spaceweather' ? e.name : ''));
    }
    if (osintEnabled.cables) {
      collect(osint.cables.items, (e) => (e.kind === 'cables' ? e.title : ''));
    }
    if (osintEnabled.news) {
      collect(osint.news.items, (e) => (e.kind === 'news' ? e.title : ''));
    }

    return results.sort((a, b) => a.distKm - b.distKm);
  }, [radiusScan, osint, osintEnabled]);

  const isCurrentEntityPinned = useMemo(() => {
    if (!selectedEntity) return false;
    return watchlist.some(
      (p) => Math.abs(p.lat - selectedEntity.lat) < 0.05 && Math.abs(p.lon - selectedEntity.lon) < 0.05,
    );
  }, [selectedEntity, watchlist]);

  const handleTogglePinSelected = () => {
    if (!selectedEntity) return;
    const existing = watchlist.find(
      (p) => Math.abs(p.lat - selectedEntity.lat) < 0.05 && Math.abs(p.lon - selectedEntity.lon) < 0.05,
    );
    if (existing) {
      setWatchlist((prev) => prev.filter((p) => p.id !== existing.id));
      return;
    }
    const label =
      selectedEntity.kind === 'weather_point'
        ? selectedEntity.label
        : selectedEntity.kind === 'flight'
          ? `Flight ${selectedEntity.callsign}`
          : selectedEntity.kind === 'satellite' || selectedEntity.kind === 'maritime' || selectedEntity.kind === 'spaceweather'
            ? selectedEntity.name
            : selectedEntity.kind === 'earthquake'
              ? `M${selectedEntity.magnitude} ${selectedEntity.place}`
              : selectedEntity.kind === 'cctv'
                ? `${selectedEntity.city} Cam`
                : selectedEntity.title;

    setWatchlist((prev) => [
      {
        id: `pin-${Date.now()}`,
        label,
        lat: selectedEntity.lat,
        lon: selectedEntity.lon,
        kind: selectedEntity.kind,
        savedAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  const handleExportWorkspace = () => {
    const bundle = {
      exportedAt: new Date().toISOString(),
      viewMode,
      basemap,
      activeLayer,
      altitude,
      model,
      cameraTarget,
      units,
      workspace,
      osintEnabled,
      watchlist,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'will-and-radar-workspace.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportWorkspace = (rawJson: string) => {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (parsed.viewMode === '3d' || parsed.viewMode === '2d') setViewMode(parsed.viewMode);
    if (typeof parsed.basemap === 'string') handleSelectBasemap(parsed.basemap as BasemapProviderId);
    if (typeof parsed.activeLayer === 'string') setActiveLayer(parsed.activeLayer as WeatherLayerId);
    if (typeof parsed.altitude === 'string') setAltitude(parsed.altitude as AltitudeLevel);
    if (typeof parsed.model === 'string') setModel(parsed.model as NwpModelId);
    if (parsed.units && typeof parsed.units === 'object') {
      setUnits(parsed.units as UnitPreferences);
    }
    if (parsed.workspace && typeof parsed.workspace === 'object') {
      setWorkspace(parsed.workspace as WorkspaceSettings);
    }
    if (Array.isArray(parsed.watchlist)) {
      setWatchlist(parsed.watchlist as WatchlistPin[]);
    }
  };

  const handleResetWorkspace = () => {
    setArthurConfig(DEFAULT_ARTHUR_CONFIG);
    setWorkspace(DEFAULT_WORKSPACE);
    setUnits({ temp: 'C', wind: 'kmh', pressure: 'hPa' });
    setBasemap('esri_satellite');
    setActiveLayer('wind');
    setAltitude('surface');
    setModel('auto');
    setHighRes10m(false);
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#020305] text-slate-100 select-none">
      {/* 3-Zone Top Navigation Contract */}
      <header className="relative z-40 h-12 px-5 border-b border-[#142A1F] bg-[#040705] flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setCameraTarget({ lat: 28, lon: 10, zoom: 1.6 });
          }}
          className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          Will &amp; Radar
        </a>

        {/* Zone 2: 5 Clean Single-Line Nav Links */}
        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-400">
          <button
            type="button"
            onClick={() => setViewMode(viewMode === '3d' ? '2d' : '3d')}
            className="py-1 border-b-2 border-transparent hover:text-white transition-colors whitespace-nowrap shrink-0 text-emerald-300"
          >
            {viewMode === '3d' ? '3D Globe' : '2D Map'}
          </button>
          <button
            type="button"
            onClick={() => {
              setDrawerTab('recon');
              setDrawerOpen(true);
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              drawerOpen && drawerTab === 'recon'
                ? 'text-emerald-300 border-emerald-400'
                : 'border-transparent hover:text-white'
            }`}
          >
            Recon
          </button>
          <button
            type="button"
            onClick={() => {
              setDrawerTab('events');
              setDrawerOpen(true);
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              drawerOpen && drawerTab === 'events'
                ? 'text-amber-300 border-amber-400'
                : 'border-transparent hover:text-white'
            }`}
          >
            Live Events
          </button>
          <button
            type="button"
            onClick={() => {
              setGateReason(null);
              setSettingsTab('atmosphere');
              setSettingsOpen(true);
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              settingsOpen
                ? 'text-emerald-300 border-emerald-400'
                : 'border-transparent hover:text-white'
            }`}
          >
            Settings
          </button>
          <button
            type="button"
            onClick={() => {
              setGateReason(null);
              refreshBillingSummary();
              setBillingOpen(true);
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              billingOpen
                ? 'text-amber-300 border-amber-400'
                : 'border-transparent hover:text-amber-300'
            }`}
          >
            Billing · {activePlan.toUpperCase()}
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setArthurExpanded((v) => !v)}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Bot className="w-3.5 h-3.5" />
            Arthur
          </button>
        </div>
      </header>

      {/* Main Geospatial Viewport */}
      <main className="relative w-full h-[calc(100vh-3rem)]">
        {viewMode === '3d' ? (
          <Globe3DViewport
            basemap={basemap}
            weatherGrid={weatherGrid}
            radar={radar}
            radarTransition={radarTransition}
            activeLayer={activeLayer}
            weatherOpacity={weatherOpacity}
            showWindParticles={showWindParticles}
            particleDensity={workspace.particleDensity}
            showIsobars={showIsobars}
            showTerminator={showTerminator}
            showLabels={showLabels}
            showBorders={showBorders}
            timestamp={activeTimestamp}
            osint={osint}
            osintEnabled={osintEnabled}
            cameraTarget={cameraTarget}
            selectedEntity={selectedEntity}
            probeCoords={probeCoords}
            interactionTool={interactionTool}
            rulerWaypoints={rulerWaypoints}
            radiusScan={radiusScan}
            onSelectLocation={(lat, lon) => handleSelectLocation(lat, lon)}
            onSelectEntity={(ent) => {
              setSelectedEntity(ent);
              setProbeCoords({ lat: ent.lat, lon: ent.lon });
            }}
            onCameraMove={setCameraTarget}
            onWebglUnavailable={() => setViewMode('2d')}
          />
        ) : (
          <Map2DViewport
            basemap={basemap}
            weatherGrid={weatherGrid}
            radar={radar}
            radarTransition={radarTransition}
            activeLayer={activeLayer}
            weatherOpacity={weatherOpacity}
            showWindParticles={showWindParticles}
            particleDensity={workspace.particleDensity}
            showIsobars={showIsobars}
            showTerminator={showTerminator}
            showLabels={showLabels}
            showBorders={showBorders}
            highRes10m={highRes10m}
            timestamp={activeTimestamp}
            units={units}
            osint={osint}
            osintEnabled={osintEnabled}
            cameraTarget={cameraTarget}
            selectedEntity={selectedEntity}
            probeCoords={probeCoords}
            interactionTool={interactionTool}
            rulerWaypoints={rulerWaypoints}
            radiusScan={radiusScan}
            onSelectLocation={(lat, lon) => handleSelectLocation(lat, lon)}
            onSelectEntity={(ent) => {
              setSelectedEntity(ent);
              setProbeCoords({ lat: ent.lat, lon: ent.lon });
            }}
            onCameraMove={setCameraTarget}
          />
        )}

        {/* Top-Left Streamlined Search, Tool Mode & Collapsible Layers Capsule */}
        <div className="absolute top-3 left-3 z-20 flex flex-col gap-2 w-72 max-w-[calc(100vw-1.5rem)]">
          <form onSubmit={handleSearchSubmit} className="relative flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (!e.target.value.trim()) setSearchResults([]);
                }}
                placeholder="Search city or lat, lon..."
                className="w-full hud-surface rounded-lg pl-8 pr-12 py-2 text-xs text-white placeholder:text-slate-400 outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={searching}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded bg-[#0C1912] hover:bg-[#13291D] border border-[#1C3B2B] text-[10px] font-medium text-emerald-300 whitespace-nowrap"
              >
                {searching ? '...' : 'Go'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title="Command Palette (Ctrl+K)"
              aria-label="Open Command Palette"
              className="hud-surface h-[34px] px-2.5 rounded-lg text-[11px] font-mono-tabular text-slate-300 hover:text-emerald-300 flex items-center gap-1 shrink-0"
            >
              <Command className="w-3 h-3" />
              <span>K</span>
            </button>
          </form>

          {searchResults.length > 0 && (
            <div className="hud-surface-elevated rounded-lg divide-y divide-[#142A1F] overflow-hidden shadow-xl">
              {searchResults.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => {
                    setSearchResults([]);
                    setSearchQuery(`${hit.name}${hit.country ? `, ${hit.country}` : ''}`);
                    setCameraTarget({ lat: hit.latitude, lon: hit.longitude, zoom: 4.6 });
                    setInteractionTool('probe');
                    handleSelectLocation(
                      hit.latitude,
                      hit.longitude,
                      `${hit.name}${hit.country ? `, ${hit.country}` : ''}`,
                    );
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[#0C1912] transition-colors flex items-center justify-between gap-2 text-xs"
                >
                  <span className="truncate text-white">
                    {hit.name}
                    {hit.admin1 ? `, ${hit.admin1}` : ''}
                    {hit.country ? ` · ${hit.country}` : ''}
                  </span>
                  <span className="font-mono-tabular text-[10px] text-emerald-400 shrink-0">
                    {hit.latitude.toFixed(1)}°, {hit.longitude.toFixed(1)}°
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Compact Interaction Mode Row: Probe | Ruler | Radius */}
          <div className="hud-surface rounded-lg p-1 grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => setInteractionTool('probe')}
              className={`py-1 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                interactionTool === 'probe'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Crosshair className="w-3 h-3" />
              Probe
            </button>
            <button
              type="button"
              onClick={() => setInteractionTool('ruler')}
              className={`py-1 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                interactionTool === 'ruler'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Ruler className="w-3 h-3" />
              Ruler
            </button>
            <button
              type="button"
              onClick={() => setInteractionTool('radius')}
              className={`py-1 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                interactionTool === 'radius'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Radar className="w-3 h-3" />
              Radius
            </button>
          </div>

          {/* Streamlined Collapsible Layers & Basemap Capsule */}
          <div className="hud-surface rounded-xl overflow-hidden shadow-xl">
            <button
              type="button"
              onClick={() => setLayersExpanded((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#0A1710] transition-colors"
            >
              <span className="flex items-center gap-2 truncate">
                <Layers className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">{activeLayerMeta.shortLabel}</span>
                <span className="text-[11px] text-slate-400 font-normal truncate">
                  · {activeBasemapMeta.name}
                </span>
              </span>
              {layersExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>

            {layersExpanded && (
              <div className="p-2 border-t border-[#142A1F] space-y-2 max-h-[52vh] overflow-y-auto thin-scroll">
                <div className="grid grid-cols-2 gap-1">
                  {WEATHER_LAYERS.map((layer) => {
                    const active = activeLayer === layer.id;
                    return (
                      <button
                        key={layer.id}
                        type="button"
                        onClick={() => setActiveLayer(layer.id)}
                        className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-md text-[11px] transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-emerald-500/20 text-emerald-300 font-medium'
                            : 'text-slate-300 hover:bg-[#0A1710] hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          {renderLayerIcon(layer.id)}
                          <span className="truncate">{layer.shortLabel}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Quick Basemap Switcher */}
                <div className="pt-2 border-t border-[#142A1F] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-emerald-300 font-medium">Satellite &amp; Map</span>
                    <button
                      type="button"
                      onClick={() => {
                        setGateReason(null);
                        setSettingsTab('atmosphere');
                        setSettingsOpen(true);
                      }}
                      className="text-[10px] text-slate-400 hover:text-white flex items-center gap-1"
                    >
                      <Settings className="w-3 h-3" />
                      Tune
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        { id: 'esri_satellite', label: 'Esri' },
                        { id: 'nasa_viirs', label: 'VIIRS' },
                        { id: 'osm', label: 'OSM' },
                        { id: 'opentopo', label: 'Topo' },
                      ] as const
                    ).map((q) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => handleSelectBasemap(q.id)}
                        className={`py-1 rounded text-[10px] border transition-colors flex items-center justify-center gap-1 ${
                          basemap === q.id
                            ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300 font-medium'
                            : 'bg-[#08120D] border-[#142A1F] text-slate-400 hover:text-white'
                        }`}
                      >
                        {q.id === 'nasa_viirs' && !isProUnlocked && (
                          <Lock className="w-2.5 h-2.5 text-amber-400" />
                        )}
                        {q.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {ALTITUDE_LEVELS.map((lvl) => (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() => setAltitude(lvl.id)}
                        className={`py-1 rounded text-[10px] font-mono-tabular border ${
                          altitude === lvl.id
                            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                            : 'bg-[#08120D] border-[#142A1F] text-slate-400 hover:text-white'
                        }`}
                      >
                        {lvl.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Mobile Quick Switchers */}
          <div className="flex md:hidden items-center gap-1.5">
            <button
              type="button"
              onClick={() => setViewMode(viewMode === '3d' ? '2d' : '3d')}
              className="hud-surface px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-emerald-300 flex items-center gap-1 whitespace-nowrap"
            >
              {viewMode === '3d' ? <MapIcon className="w-3.5 h-3.5" /> : <Globe className="w-3.5 h-3.5" />}
              {viewMode === '3d' ? '2D' : '3D'}
            </button>
            <button
              type="button"
              onClick={() => {
                setGateReason(null);
                setSettingsTab('atmosphere');
                setSettingsOpen(true);
              }}
              className="hud-surface px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-slate-200 whitespace-nowrap"
            >
              Settings
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerTab('events');
                setDrawerOpen(true);
              }}
              className="hud-surface px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-amber-300 whitespace-nowrap"
            >
              Events
            </button>
          </div>
        </div>

        {/* Top-Right Compact OSINT Feeds Capsule (Collapsible) */}
        {!drawerOpen && (
          <div className="hidden sm:flex absolute top-3 right-3 z-20 w-56 flex-col gap-2">
            <div className="hud-surface rounded-xl overflow-hidden shadow-xl">
              <div className="flex items-center justify-between px-3 py-2">
                <button
                  type="button"
                  onClick={() => setOsintPanelExpanded((v) => !v)}
                  className="text-xs font-medium text-slate-200 flex items-center gap-1.5 hover:text-white min-w-0"
                >
                  <span className="truncate">OSINT Feeds</span>
                  {osint?.spaceweather && (
                    <span className="font-mono-tabular text-[10px] text-amber-300 shrink-0">
                      · Kp {osint.spaceweather.telemetry.kpIndex}
                    </span>
                  )}
                  {osintPanelExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={refreshOsint}
                  disabled={osintLoading}
                  title="Refresh live OSINT streams"
                  className="p-1 rounded text-slate-400 hover:text-emerald-300 transition-colors shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${osintLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {osintPanelExpanded && (
                <>
                  <div className="p-1.5 border-t border-[#142A1F] space-y-0.5">
                    {OSINT_LAYER_META.map((item) => {
                      const enabled = osintEnabled[item.id];
                      const count = osint ? osint[item.id].items.length : 0;
                      const status = osint ? osint[item.id].meta.status : 'loading';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            setOsintEnabled((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                          }
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors whitespace-nowrap ${
                            enabled
                              ? 'bg-[#0C1A13] text-white'
                              : 'text-slate-400 hover:bg-[#08120D] hover:text-slate-200'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            {renderOsintIcon(item.id)}
                            <span className="truncate">{item.label}</span>
                          </span>
                          <span className="font-mono-tabular text-[11px] text-emerald-400/80 shrink-0">
                            {status === 'loading' ? '...' : count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {osint?.spaceweather && (
                    <div className="px-3 py-2 border-t border-[#142A1F] bg-[#040806] text-[10px] font-mono-tabular text-slate-400 flex items-center justify-between">
                      <span className="text-amber-300">Kp {osint.spaceweather.telemetry.kpIndex}</span>
                      <span aria-hidden="true">·</span>
                      <span>{osint.spaceweather.telemetry.solarWindKms} km/s</span>
                      <span aria-hidden="true">·</span>
                      <span>Bz {osint.spaceweather.telemetry.bzNt} nT</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Tactical Great-Circle Ruler / Radius Proximity Scan Floating Readout */}
        {((interactionTool === 'ruler' && rulerWaypoints.length > 0) ||
          (interactionTool === 'radius' && radiusScan)) && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 hud-surface-elevated rounded-xl px-3.5 py-2.5 shadow-2xl max-w-[92vw] w-[360px]">
            {interactionTool === 'ruler' && (
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-amber-300 flex items-center gap-1.5">
                    <Ruler className="w-3.5 h-3.5" />
                    Great-Circle Ruler ({rulerWaypoints.length} pts)
                  </span>
                  <button
                    type="button"
                    onClick={() => setRulerWaypoints([])}
                    className="text-slate-400 hover:text-white p-0.5"
                    aria-label="Clear ruler waypoints"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {rulerMetrics ? (
                  <div className="font-mono-tabular text-[11px] text-slate-200 flex items-center gap-2">
                    <span className="text-white font-semibold">
                      {Math.round(rulerMetrics.totalKm).toLocaleString()} km
                    </span>
                    <span className="text-slate-500">·</span>
                    <span>{Math.round(rulerMetrics.totalNm).toLocaleString()} nm</span>
                    <span className="text-slate-500">·</span>
                    <span>Brg {Math.round(rulerMetrics.bearingDeg)}°</span>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400">
                    Click another point on the globe or map to measure geodesic arc distance.
                  </div>
                )}
              </div>
            )}

            {interactionTool === 'radius' && radiusScan && (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-emerald-300 flex items-center gap-1.5">
                    <Radar className="w-3.5 h-3.5" />
                    Proximity Scan ({radiusHits.length} targets)
                  </span>
                  <div className="flex items-center gap-1">
                    {[250, 500, 1000].map((km) => (
                      <button
                        key={km}
                        type="button"
                        onClick={() => {
                          setRadiusPresetKm(km);
                          setRadiusScan((prev) => (prev ? { ...prev, radiusKm: km } : null));
                        }}
                        className={`px-1.5 py-0.5 rounded font-mono-tabular text-[10px] border ${
                          radiusScan.radiusKm === km
                            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                            : 'bg-[#08120D] border-[#142A1F] text-slate-400'
                        }`}
                      >
                        {km}km
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setRadiusScan(null)}
                      className="text-slate-400 hover:text-white p-0.5 ml-1"
                      aria-label="Clear radius scan"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="max-h-28 overflow-y-auto thin-scroll space-y-1">
                  {radiusHits.length === 0 ? (
                    <div className="text-[11px] text-slate-400">
                      No active OSINT tracks within {radiusScan.radiusKm} km.
                    </div>
                  ) : (
                    radiusHits.slice(0, 8).map((hit, idx) => (
                      <button
                        key={`${hit.entity.id}-${idx}`}
                        type="button"
                        onClick={() => {
                          setSelectedEntity(hit.entity);
                          setProbeCoords({ lat: hit.entity.lat, lon: hit.entity.lon });
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#08120D] hover:bg-[#102219] text-[11px]"
                      >
                        <span className="truncate text-slate-200">{hit.label}</span>
                        <span className="font-mono-tabular text-emerald-400 shrink-0">
                          {Math.round(hit.distKm)} km
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Selected Location Probe / Entity Inspector */}
        {(selectedEntity || probeLoading) && (
          <div className="absolute bottom-24 left-3 z-20">
            {probeLoading && !selectedEntity ? (
              <div className="hud-surface rounded-xl px-4 py-3 text-xs text-emerald-300">
                Sampling atmospheric profile...
              </div>
            ) : (
              selectedEntity && (
                <LocationProbeCard
                  entity={selectedEntity}
                  units={units}
                  altitude={altitude}
                  isPinned={isCurrentEntityPinned}
                  canCompareModels={isProUnlocked}
                  onRequirePro={openGateModal}
                  onClose={() => {
                    setSelectedEntity(null);
                    setProbeCoords(null);
                  }}
                  onFlyTo={(lat, lon, zoom = 4.5) => setCameraTarget({ lat, lon, zoom })}
                  onTogglePin={handleTogglePinSelected}
                  onAskAi={(ent) => {
                    const q =
                      ent.kind === 'weather_point'
                        ? `Give me the blunt weather and OSINT read on ${ent.label}.`
                        : `Assess ${ent.kind} at ${ent.lat.toFixed(2)}, ${ent.lon.toFixed(2)}.`;
                    handleArthurSend(q);
                  }}
                  onRunReconTarget={(host) => {
                    setDrawerTab('recon');
                    setDrawerOpen(true);
                    handleRunRecon('dns', host);
                  }}
                />
              )
            )}
          </div>
        )}

        {/* Floating Arthur Jarvis Console (Bottom-Right above Legend) */}
        {!drawerOpen && (
          <div className="absolute bottom-24 right-3 z-30">
            <ArthurConsole
              expanded={arthurExpanded}
              onToggleExpand={() => setArthurExpanded((v) => !v)}
              messages={arthurMessages}
              loading={arthurLoading}
              error={arthurError}
              activity={arthurActivity}
              config={arthurConfig}
              smolProgress={smolProgress}
              onSendMessage={handleArthurSend}
              onToggleMute={() =>
                setArthurConfig((prev) => ({
                  ...prev,
                  voiceProvider: prev.voiceProvider === 'muted' ? 'webspeech' : 'muted',
                }))
              }
              onTriggerWhistle={triggerArthurWhistle}
              onWarmSmol={() => handleWarmSmolModel(arthurConfig.smolModelId)}
              onOpenArthurSettings={() => {
                setGateReason(null);
                setSettingsTab('arthur');
                setSettingsOpen(true);
              }}
            />
          </div>
        )}

        {/* Collapsible OSIRIS Recon, Live Events & Gemini Briefings Drawer */}
        <ReconAiDrawer
          open={drawerOpen}
          activeTab={drawerTab}
          onTabChange={setDrawerTab}
          onClose={() => setDrawerOpen(false)}
          reconTool={reconTool}
          onReconToolChange={setReconTool}
          reconTargetInput={reconTargetInput}
          onReconTargetInputChange={setReconTargetInput}
          reconResult={reconResult}
          reconLoading={reconLoading}
          reconError={reconError}
          onRunRecon={handleRunRecon}
          aiPrompt={aiPrompt}
          onAiPromptChange={setAiPrompt}
          aiLoading={aiLoading}
          aiError={aiError}
          aiBriefings={aiBriefings}
          onRunAiAnalysis={handleRunAiAnalysis}
          liveEvents={liveEvents}
          onSelectLiveEvent={(ev) => {
            setCameraTarget({ lat: ev.lat, lon: ev.lon, zoom: 4.5 });
            setSelectedEntity(ev.entity);
            setProbeCoords({ lat: ev.lat, lon: ev.lon });
          }}
          watchlist={watchlist}
          onFlyToPin={(pin) => {
            setCameraTarget({ lat: pin.lat, lon: pin.lon, zoom: 4.5 });
            setInteractionTool('probe');
            handleSelectLocation(pin.lat, pin.lon, pin.label);
          }}
          onRemovePin={(id) => setWatchlist((prev) => prev.filter((p) => p.id !== id))}
          selectedEntity={selectedEntity}
          canExportMcp={isEnterpriseUnlocked}
          onRequireEnterprise={openGateModal}
        />

        {/* Minimal Ventusky Bottom Dock */}
        <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-col lg:flex-row items-stretch lg:items-end justify-between gap-2 pointer-events-none">
          {/* Bottom-Left: NWP Model Selector + Info + Quick Watchlist */}
          <div className="pointer-events-auto hud-surface rounded-xl px-2.5 py-2 flex items-center gap-2 self-start">
            <button
              type="button"
              onClick={() => setSourcesOpen(true)}
              title="Data Sources & Attribution (Ventusky & OSIRIS)"
              aria-label="Open Data Sources Info"
              className="w-7 h-7 rounded-lg bg-[#08120D] hover:bg-emerald-500/20 hover:text-emerald-300 border border-[#1C3B2B] flex items-center justify-center text-slate-300 transition-colors shrink-0"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
            <div className="flex flex-col">
              <label htmlFor="nwp-model-select" className="text-[10px] text-slate-400 leading-none mb-1">
                Forecast Model {weatherLoading ? '· Updating' : ''}
              </label>
              <select
                id="nwp-model-select"
                value={model}
                onChange={(e) => setModel(e.target.value as NwpModelId)}
                className="bg-transparent text-xs font-medium text-white outline-none cursor-pointer pr-2"
              >
                {NWP_MODELS.map((m) => (
                  <option key={m.id} value={m.id} className="bg-[#050907] text-slate-100">
                    {m.name} ({m.agency}) · {m.resolution}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Bottom-Center: Ventusky Forecast / RainViewer Radar Cross-Fade Timeline Scrubber */}
          <div className="pointer-events-auto hud-surface rounded-xl px-3 py-2 flex items-center gap-3 flex-1 max-w-2xl mx-auto w-full">
            <button
              type="button"
              onClick={() => {
                if (!isTimelinePlaying && isRadarMode && radar?.frames.length) {
                  const maxIdx = radar.frames.length - 1;
                  if (radarPosition >= maxIdx - 0.05) {
                    setRadarPosition(0);
                  }
                }
                setIsTimelinePlaying((p) => !p);
              }}
              aria-label={
                isTimelinePlaying
                  ? isRadarMode
                    ? 'Pause radar composite animation'
                    : 'Pause forecast animation'
                  : isRadarMode
                    ? 'Play radar composite animation'
                    : 'Play forecast animation'
              }
              className="w-8 h-8 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 flex items-center justify-center shrink-0 transition-colors"
            >
              {isTimelinePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (isRadarMode && radar?.frames.length) {
                  setRadarPosition((p) => Math.max(0, Math.round(p) - 1));
                } else {
                  setHourOffset((h) => Math.max(0, h - 3));
                }
              }}
              aria-label={isRadarMode ? 'Previous radar composite frame' : 'Previous forecast step'}
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#102219] shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex-1 min-w-0">
              {isRadarMode && radarTransition && radar?.frames.length ? (
                <>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="font-mono-tabular text-emerald-300 font-medium">
                      Frame {radarTransition.activeIndex + 1}/{radarTransition.totalFrames} ·{' '}
                      {new Date(
                        (radarTransition.blend >= 0.5
                          ? radarTransition.frameB.time
                          : radarTransition.frameA.time) * 1000,
                      )
                        .toUTCString()
                        .slice(0, 22)}{' '}
                      UTC
                    </span>
                    <span className="font-mono-tabular text-slate-400 hidden sm:inline">
                      {(radarTransition.blend >= 0.5
                        ? radarTransition.frameB.type
                        : radarTransition.frameA.type) === 'nowcast'
                        ? 'Nowcast'
                        : 'Historical'}{' '}
                      · Cross-Fade {Math.round(radarTransition.blend * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(1, radar.frames.length - 1)}
                    step={0.05}
                    value={Math.min(radar.frames.length - 1, radarPosition)}
                    onChange={(e) => setRadarPosition(Number(e.target.value))}
                    aria-label="Radar composite frame scrubber"
                    className="w-full accent-emerald-500 h-1.5 bg-[#0C1912] rounded-lg cursor-pointer"
                  />
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="font-mono-tabular text-emerald-300 font-medium">
                      +{hourOffset}h · {new Date(activeTimestamp).toUTCString().slice(0, 22)} UTC
                    </span>
                    <span className="text-slate-400 hidden sm:inline">
                      {weatherGrid?.meta.status === 'live' ? '● Live NWP' : '▲ Synoptic Baseline'}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={120}
                    step={3}
                    value={hourOffset}
                    onChange={(e) => setHourOffset(Number(e.target.value))}
                    aria-label="Forecast hour scrubber"
                    className="w-full accent-emerald-500 h-1.5 bg-[#0C1912] rounded-lg cursor-pointer"
                  />
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (isRadarMode && radar?.frames.length) {
                  setRadarPosition((p) => Math.min(radar.frames.length - 1, Math.round(p) + 1));
                } else {
                  setHourOffset((h) => Math.min(120, h + 3));
                }
              }}
              aria-label={isRadarMode ? 'Next radar composite frame' : 'Next forecast step'}
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#102219] shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Bottom-Right: Color Scale Legend + Unit Switchers */}
          <div className="pointer-events-auto hud-surface rounded-xl px-3 py-2 flex flex-col gap-1.5 self-end">
            <div className="flex items-center justify-between gap-4 text-[11px]">
              <span className="text-slate-300 font-medium whitespace-nowrap">
                {activeLayerMeta.shortLabel} ({activeLayerMeta.unitLabel})
              </span>
              <div className="flex items-center gap-1.5 font-mono-tabular">
                <button
                  type="button"
                  onClick={() => setUnits((u) => ({ ...u, temp: u.temp === 'C' ? 'F' : 'C' }))}
                  className="px-1.5 py-0.5 rounded bg-[#08120D] hover:bg-[#102219] border border-[#142A1F] text-emerald-300"
                >
                  °{units.temp}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setUnits((u) => ({
                      ...u,
                      wind: u.wind === 'kmh' ? 'kt' : u.wind === 'kt' ? 'mph' : u.wind === 'mph' ? 'ms' : 'kmh',
                    }))
                  }
                  className="px-1.5 py-0.5 rounded bg-[#08120D] hover:bg-[#102219] border border-[#142A1F] text-emerald-300"
                >
                  {units.wind}
                </button>
                <button
                  type="button"
                  onClick={() => setUnits((u) => ({ ...u, pressure: u.pressure === 'hPa' ? 'inHg' : 'hPa' }))}
                  className="px-1.5 py-0.5 rounded bg-[#08120D] hover:bg-[#102219] border border-[#142A1F] text-emerald-300"
                >
                  {units.pressure}
                </button>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <div
                className="h-2 w-44 rounded-sm"
                style={{
                  background: `linear-gradient(to right, ${activeLayerMeta.stops.map((s) => s.color).join(', ')})`,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-400">
              <span>{activeLayerMeta.stops[0]?.label}</span>
              <span>{activeLayerMeta.stops[Math.floor(activeLayerMeta.stops.length / 2)]?.label}</span>
              <span>{activeLayerMeta.stops[activeLayerMeta.stops.length - 1]?.label}</span>
            </div>
          </div>
        </div>
      </main>

      {/* Command Palette (Ctrl+K) */}
      <CommandPaletteModal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        viewMode={viewMode}
        onSetViewMode={setViewMode}
        onFlyTo={(lat, lon, label, zoom = 4.6) => {
          setCameraTarget({ lat, lon, zoom });
          handleSelectLocation(lat, lon, label);
        }}
        onSetLayer={setActiveLayer}
        onSetBasemap={handleSelectBasemap}
        onOpenSettings={(t) => {
          setGateReason(null);
          setSettingsTab(t);
          setSettingsOpen(true);
        }}
        onOpenBilling={() => {
          setGateReason(null);
          refreshBillingSummary();
          setBillingOpen(true);
        }}
        onSummonArthur={() => setArthurExpanded(true)}
      />

      {/* 4-Tab Advanced Settings Modal */}
      <AdvancedSettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => {
          setSettingsOpen(false);
        }}
        onOpenBilling={() => {
          setGateReason(null);
          refreshBillingSummary();
          setBillingOpen(true);
        }}
        basemap={basemap}
        onBasemapChange={handleSelectBasemap}
        altitude={altitude}
        onAltitudeChange={setAltitude}
        weatherOpacity={weatherOpacity}
        onWeatherOpacityChange={setWeatherOpacity}
        showWindParticles={showWindParticles}
        onShowWindParticlesChange={setShowWindParticles}
        showIsobars={showIsobars}
        onShowIsobarsChange={setShowIsobars}
        showTerminator={showTerminator}
        onShowTerminatorChange={setShowTerminator}
        showLabels={showLabels}
        onShowLabelsChange={setShowLabels}
        showBorders={showBorders}
        onShowBordersChange={setShowBorders}
        highRes10m={highRes10m}
        onHighRes10mChange={handleToggleHighRes10m}
        osintEnabled={osintEnabled}
        onToggleOsint={(id) => setOsintEnabled((prev) => ({ ...prev, [id]: !prev[id] }))}
        workspace={workspace}
        onWorkspaceChange={setWorkspace}
        units={units}
        onUnitsChange={setUnits}
        onExportWorkspace={handleExportWorkspace}
        onImportWorkspace={handleImportWorkspace}
        onResetWorkspace={handleResetWorkspace}
        arthurConfig={arthurConfig}
        onArthurConfigChange={setArthurConfig}
        smolProgress={smolProgress}
        onWarmSmolModel={handleWarmSmolModel}
        onTestArthurVoice={() =>
          speakArthurText(
            arthurConfig.cynicismLevel === 'unfiltered'
              ? 'Voice check complete. Telemetry is rolling, now stop wasting my cycles.'
              : 'Voice synthesis online. Telemetry nominal.',
            arthurConfig,
          )
        }
        onTestArthurWhistle={triggerArthurWhistle}
        activePlan={activePlan}
        usage={usage}
      />

      {/* Single Centralized Unified Billing, Checkout, Invoices & API Keys Hub */}
      <BillingModal
        open={billingOpen}
        gateReason={gateReason}
        summary={billingSummary}
        onClose={() => {
          setBillingOpen(false);
          setGateReason(null);
        }}
        onSummaryChange={(next) => {
          setBillingSummary(next);
          setGateReason(null);
        }}
      />

      {/* Ventusky & OSIRIS Data Sources Modal */}
      <DataSourcesModal
        open={sourcesOpen}
        onClose={() => setSourcesOpen(false)}
        weatherGrid={weatherGrid}
        radar={radar}
        osint={osint}
      />
    </div>
  );
}
