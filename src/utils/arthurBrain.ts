import type {
  ArthurChatMessage,
  ArthurCommandAction,
  ArthurConfig,
  ArthurCynicismLevel,
  BasemapProviderId,
  OsintLayerId,
  SmolModelId,
  WeatherLayerId,
} from '../types/platform.ts';
import { isValidLocalEndpoint } from './arthurVoice.ts';

type TextGeneratorFn = (
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: Record<string, unknown>,
) => Promise<Array<{ generated_text: Array<{ role: string; content: string }> | string }>>;

let loadedSmolPipeline: TextGeneratorFn | null = null;
let loadedSmolModelId: SmolModelId | null = null;
let activeLoadPromise: Promise<TextGeneratorFn> | null = null;

export interface SmolLoadProgress {
  status: 'idle' | 'downloading' | 'ready' | 'error';
  progressPct: number;
  detail: string;
  backend: 'webgpu' | 'wasm' | 'unloaded';
}

export function isWebGpuSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

export function isSmolModelReady(modelId: SmolModelId): boolean {
  return Boolean(loadedSmolPipeline && loadedSmolModelId === modelId);
}

export async function loadSmolLmModel(
  modelId: SmolModelId,
  onProgress?: (state: SmolLoadProgress) => void,
): Promise<TextGeneratorFn> {
  if (loadedSmolPipeline && loadedSmolModelId === modelId) {
    onProgress?.({
      status: 'ready',
      progressPct: 100,
      detail: `${modelId.split('/')[1]} loaded in browser cache.`,
      backend: isWebGpuSupported() ? 'webgpu' : 'wasm',
    });
    return loadedSmolPipeline;
  }

  if (activeLoadPromise && loadedSmolModelId === modelId) {
    return activeLoadPromise;
  }

  loadedSmolModelId = modelId;
  const preferredDevice = isWebGpuSupported() ? 'webgpu' : 'wasm';

  activeLoadPromise = (async () => {
    onProgress?.({
      status: 'downloading',
      progressPct: 5,
      detail: `Initializing ${preferredDevice.toUpperCase()} runtime...`,
      backend: preferredDevice,
    });

    const transformers = await import('@huggingface/transformers');
    transformers.env.allowLocalModels = false;
    transformers.env.useBrowserCache = true;
    const onnxWasm = (
      transformers.env as unknown as {
        backends?: { onnx?: { wasm?: { numThreads?: number; proxy?: boolean } } };
      }
    )?.backends?.onnx?.wasm;
    if (onnxWasm) {
      onnxWasm.numThreads = 1;
      onnxWasm.proxy = false;
    }

    const tryInit = async (device: 'webgpu' | 'wasm') => {
      const pipe = await transformers.pipeline('text-generation', modelId, {
        device,
        dtype: device === 'webgpu' ? 'q4' : 'q8',
        progress_callback: (ev: { status?: string; progress?: number; file?: string }) => {
          const pct = typeof ev.progress === 'number' ? Math.round(ev.progress) : undefined;
          onProgress?.({
            status: 'downloading',
            progressPct: pct ?? 18,
            detail: ev.file ? `Caching ${ev.file.split('/').pop()} (${pct ?? 0}%)` : 'Warming weights...',
            backend: device,
          });
        },
      });
      return pipe as unknown as TextGeneratorFn;
    };

    let pipe: TextGeneratorFn;
    let activeBackend: 'webgpu' | 'wasm' = preferredDevice;

    try {
      pipe = await tryInit(preferredDevice);
    } catch {
      activeBackend = 'wasm';
      pipe = await tryInit('wasm');
    }

    loadedSmolPipeline = pipe;
    onProgress?.({
      status: 'ready',
      progressPct: 100,
      detail: `${modelId.split('/')[1]} hot in ${activeBackend.toUpperCase()}.`,
      backend: activeBackend,
    });
    return pipe;
  })().catch((err) => {
    loadedSmolPipeline = null;
    loadedSmolModelId = null;
    onProgress?.({
      status: 'error',
      progressPct: 0,
      detail: err instanceof Error ? err.message : 'Browser model initialization failed',
      backend: 'unloaded',
    });
    throw err;
  }).finally(() => {
    activeLoadPromise = null;
  });

  return activeLoadPromise;
}

/**
 * Strips apologetic preambles, sycophantic validation, and accidental input parroting.
 */
export function cleanArthurOutput(raw: string): string {
  let text = raw
    .replace(/^["'\s]+|["'\s]+$/g, '')
    .replace(
      /^(?:great question|good question|interesting question|sure thing|certainly|absolutely|of course|happy to help|understood|got it|you asked about[^.!?]*)[,!.:—\s]*/i,
      '',
    )
    .trim();

  if (!text) {
    return "Telemetry's thin here—give me a real target or let the damn globe spin in peace.";
  }
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Deterministic instant map-action parser for Jarvis voice & text commands.
 */
export async function parseArthurCommand(input: string): Promise<{
  command?: ArthurCommandAction;
  actionNote?: string;
}> {
  const q = input.toLowerCase().trim();

  if (/\b(open|show)\s+(?:advanced\s+)?settings\b/.test(q)) {
    return { command: { type: 'openSettings' }, actionNote: 'Opened Advanced Settings' };
  }

  if (/\b(?:switch|go|set)\s+(?:to\s+)?2d\b|\bflat map\b/.test(q)) {
    return { command: { type: 'setViewMode', viewMode: '2d' }, actionNote: 'Switched to 2D Map' };
  }
  if (/\b(?:switch|go|set)\s+(?:to\s+)?3d\b|\b3d globe\b/.test(q)) {
    return { command: { type: 'setViewMode', viewMode: '3d' }, actionNote: 'Switched to 3D Globe' };
  }

  // Basemap switchers
  const basemapPairs: Array<[RegExp, BasemapProviderId, string]> = [
    [/\b(?:esri|world imagery|satellite photo)\b/, 'esri_satellite', 'Esri World Imagery'],
    [/\bviirs\b/, 'nasa_viirs', 'NASA VIIRS True Color'],
    [/\bblue marble\b/, 'nasa_bluemarble', 'NASA Blue Marble'],
    [/\bblack marble|night lights\b/, 'nasa_night', 'NASA Black Marble'],
    [/\b(?:osm|openstreetmap|street map)\b/, 'osm', 'OpenStreetMap'],
    [/\btopo|opentopo\b/, 'opentopo', 'OpenTopoMap'],
    [/\bcarto|dark matter\b/, 'carto_dark', 'CARTO Dark Matter'],
  ];
  for (const [rx, id, name] of basemapPairs) {
    if (rx.test(q) && /\b(switch|use|set|show|basemap|map)\b/.test(q)) {
      return {
        command: { type: 'setBasemap', basemap: id },
        actionNote: `Basemap -> ${name}`,
      };
    }
  }

  // Weather layer switchers
  const layerPairs: Array<[RegExp, WeatherLayerId, string]> = [
    [/\bwind\b/, 'wind', 'Wind'],
    [/\bgust/, 'gusts', 'Wind Gusts'],
    [/\bradar\b/, 'radar', 'Live Radar'],
    [/\btemp|temperature\b/, 'temperature', 'Temperature'],
    [/\brain|precip/, 'precipitation', 'Precipitation'],
    [/\bcape|thunderstorm|storm\b/, 'cape', 'CAPE'],
    [/\bpressure|isobar\b/, 'pressure', 'Pressure'],
    [/\bcloud/, 'clouds', 'Clouds'],
    [/\baqi|air quality\b/, 'aqi', 'Air Quality'],
    [/\bhumidity\b/, 'humidity', 'Humidity'],
  ];
  if (/\b(show|switch|layer|overlay|check|set)\b/.test(q)) {
    for (const [rx, layer, label] of layerPairs) {
      if (rx.test(q)) {
        return { command: { type: 'setLayer', layer }, actionNote: `Layer -> ${label}` };
      }
    }
  }

  // OSINT toggles
  const osintPairs: Array<[RegExp, OsintLayerId, string]> = [
    [/\bflights|aviation|planes\b/, 'flights', 'Aviation'],
    [/\bsatellites|orbits\b/, 'satellites', 'Satellites'],
    [/\bships|maritime|vessels\b/, 'maritime', 'Maritime'],
    [/\bquakes|earthquakes|seismic\b/, 'earthquakes', 'Earthquakes'],
    [/\bfires|wildfires\b/, 'wildfires', 'Wildfires'],
    [/\bspace weather|gps jamming|aurora\b/, 'spaceweather', 'Space & GPS'],
    [/\bcables|subsea|bgp\b/, 'cables', 'Subsea Cables & BGP'],
  ];
  if (/\b(toggle|hide|show|enable|disable)\b/.test(q)) {
    for (const [rx, osintLayer, name] of osintPairs) {
      if (rx.test(q)) {
        return { command: { type: 'toggleOsint', osintLayer }, actionNote: `Toggled ${name}` };
      }
    }
  }

  // Radius scan trigger
  const scanMatch = q.match(/\bscan\s+(\d{2,4})\s*km\b|\bradius\s+scan\b/);
  if (scanMatch) {
    const km = scanMatch[1] ? Number(scanMatch[1]) : 500;
    return {
      command: { type: 'radiusScan', radiusKm: Math.min(1500, Math.max(100, km)) },
      actionNote: `Activated ${km}km Radius Scan`,
    };
  }

  // Fly to city or coordinate
  const flyMatch = input.match(/(?:fly\s+to|go\s+to|pan\s+to|jump\s+to|center\s+on)\s+([a-z0-9\s,.\-]{2,50})/i);
  if (flyMatch?.[1]) {
    const rawPlace = flyMatch[1].replace(/\b(and\s+check.*|please|now)\b.*$/i, '').trim();
    const coord = rawPlace.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (coord) {
      const lat = Math.max(-85, Math.min(85, Number(coord[1])));
      const lon = Math.max(-180, Math.min(180, Number(coord[2])));
      return {
        command: { type: 'flyTo', lat, lon, zoom: 4.8, label: `${lat.toFixed(2)}, ${lon.toFixed(2)}` },
        actionNote: `Slewed to ${lat.toFixed(2)}°, ${lon.toFixed(2)}°`,
      };
    }

    try {
      const r = await fetch(`/api/geocode?q=${encodeURIComponent(rawPlace)}`, {
        signal: AbortSignal.timeout(4000),
      });
      if (r.ok) {
        const data = (await r.json()) as {
          results?: Array<{ name: string; country?: string; latitude: number; longitude: number }>;
        };
        const hit = data.results?.[0];
        if (hit) {
          const label = `${hit.name}${hit.country ? `, ${hit.country}` : ''}`;
          return {
            command: { type: 'flyTo', lat: hit.latitude, lon: hit.longitude, zoom: 4.8, label },
            actionNote: `Flew to ${label}`,
          };
        }
      }
    } catch {
      // ignore geocode failure
    }
  }

  return {};
}

export async function generateArthurResponse(params: {
  message: string;
  config: ArthurConfig;
  history: ArthurChatMessage[];
  context: {
    coordinates: { lat: number; lon: number };
    weather: { model: string; layer: string; altitude: string; summaryText: string };
    osintCounts?: Record<string, number>;
    spaceWeather?: { kpIndex: number; solarWindKms: number; bzNt: number };
    selectedEntity?: unknown;
    viewMode: string;
    basemap: string;
    plan: string;
  };
}): Promise<{
  reply: string;
  engine: string;
  command?: ArthurCommandAction;
  actionNote?: string;
}> {
  const { message, config, history, context } = params;
  const parsedCmd = await parseArthurCommand(message);

  const systemPrompt =
    config.cynicismLevel === 'unfiltered'
      ? 'You are Arthur (Arthur Schopenhauer): nihilistic, Stoic, darkly funny, sailor-mouthed Jarvis copilot on a 2 AM watch (YOLO meets FAFO). NEVER repeat or summarize the user input. NEVER say "Great question" or validate. Answer directly in 1-2 punchy sentences grounded only in the telemetry context.'
      : 'You are Arthur (Arthur Schopenhauer): dry, cynical, razor-sharp Jarvis copilot. NEVER repeat or summarize the user input. NEVER praise or validate. Answer in 1-2 terse sentences grounded in the telemetry.';

  const compactTelemetry =
    `View=${context.viewMode}, Basemap=${context.basemap}, Layer=${context.weather.layer}, Model=${context.weather.model}, ` +
    `Coords=${context.coordinates.lat.toFixed(1)},${context.coordinates.lon.toFixed(1)}` +
    (context.spaceWeather ? `, Kp=${context.spaceWeather.kpIndex}, Wind=${context.spaceWeather.solarWindKms}km/s` : '') +
    (context.osintCounts
      ? `, Flights=${context.osintCounts.flights ?? 0}, Quakes=${context.osintCounts.earthquakes ?? 0}, Fires=${context.osintCounts.wildfires ?? 0}`
      : '');

  // 1. Local Ollama Bridge (when selected)
  if (config.engine === 'ollama') {
    if (!isValidLocalEndpoint(config.ollamaEndpoint)) {
      throw new Error('Invalid local Ollama HTTP endpoint.');
    }
    const r = await fetch(`${config.ollamaEndpoint.replace(/\/+$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.ollamaModel || 'smollm2:360m',
        stream: false,
        messages: [
          { role: 'system', content: `${systemPrompt} Telemetry: ${compactTelemetry}` },
          ...history.slice(-4).map((m) => ({
            role: m.role === 'user' ? 'user' : 'assistant',
            content: m.text,
          })),
          { role: 'user', content: message },
        ],
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) throw new Error(`Ollama HTTP ${r.status}`);
    const data = (await r.json()) as { message?: { content?: string } };
    return {
      reply: cleanArthurOutput(data.message?.content || ''),
      engine: `ollama/${config.ollamaModel || 'local'}`,
      command: parsedCmd.command,
      actionNote: parsedCmd.actionNote,
    };
  }

  // 2. In-Browser SmolLM2 (either explicitly chosen OR loaded & ready in Hybrid mode for short/banter prompts)
  const needsDeepMultiFeedReasoning =
    /\b(correlate|cve|spf|dmarc|shodan|rdap|wayback|threat|posture|forecast|compare|analyze|audit)\b/i.test(message);

  if (
    config.engine === 'smollm2' ||
    (config.engine === 'hybrid' && isSmolModelReady(config.smolModelId) && !needsDeepMultiFeedReasoning)
  ) {
    try {
      const pipe = await loadSmolLmModel(config.smolModelId);
      const msgs: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
        { role: 'system', content: `${systemPrompt} Live snapshot: ${compactTelemetry}.` },
        { role: 'user', content: message },
      ];
      const out = await pipe(msgs, {
        max_new_tokens: 75,
        temperature: 0.72,
        do_sample: true,
        top_p: 0.9,
      });
      const gen = out?.[0]?.generated_text;
      const lastMsg = Array.isArray(gen) ? gen[gen.length - 1]?.content : String(gen || '');
      return {
        reply: cleanArthurOutput(lastMsg),
        engine: `browser/${config.smolModelId.split('/')[1].replace('-Instruct-ONNX', '')}`,
        command: parsedCmd.command,
        actionNote: parsedCmd.actionNote,
      };
    } catch (err) {
      if (config.engine === 'smollm2') {
        throw err;
      }
      // Hybrid falls through cleanly to server Gemini
    }
  }

  // 3. Server Gemini Hybrid / Direct Core (bounded timeout + safe JSON parsing)
  const res = await fetch('/api/ai/arthur', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      cynicismLevel: config.cynicismLevel,
      history: history.slice(-4).map((m) => ({ role: m.role, text: m.text })),
      context,
    }),
    signal: AbortSignal.timeout(35000),
  });
  const rawBody = await res.text();
  let json: { reply?: string; engine?: string; command?: ArthurCommandAction; error?: string } = {};
  try {
    json = JSON.parse(rawBody);
  } catch {
    throw new Error(res.ok ? 'Arthur server returned invalid JSON.' : `Arthur backend HTTP ${res.status}`);
  }
  if (!res.ok) {
    throw new Error(json.error || `Arthur server core failed (HTTP ${res.status})`);
  }

  return {
    reply: cleanArthurOutput(json.reply || ''),
    engine: json.engine || 'gemini-4-hydrogen',
    command: parsedCmd.command || json.command,
    actionNote: parsedCmd.actionNote,
  };
}

export function pickArthurBoredRemark(
  cynicism: ArthurCynicismLevel,
  context: {
    kpIndex?: number;
    flightsCount?: number;
    quakesCount?: number;
    layer: string;
  },
  lastRemark?: string,
): string {
  const dryPool = [
    `Still idling on ${context.layer}. Existence is mostly waiting for pixels to move, isn't it?`,
    `Kp is sitting at ${context.kpIndex ?? 2}. The sun is barely trying right now, and neither are you.`,
    `Tracking ${context.flightsCount ?? 0} aircraft while you stare blankly at the void. Riveting watch shift.`,
    `Schopenhauer noted life swings between pain and boredom. Congrats, we've mastered the second one.`,
    `Zero clicks in a minute. Should I start counting dust particles in the stratosphere, or are we working?`,
  ];

  const unfilteredPool = [
    `Still staring at the ${context.layer} map like it owes you money? Click something before I fall asleep.`,
    `${context.quakesCount ?? 0} earthquakes ticking and you're treating a satellite console like a lava lamp. YOLO, right?`,
    `Another quiet minute on the 2 AM smoke break. The universe isn't gonna unfuck itself while we idle.`,
    `Kp at ${context.kpIndex ?? 2} and zero operator input. Truly exhilarating—like watching paint dry on a bunker.`,
    `If you're waiting for divine inspiration in the wind vectors, save it. Pick a target and let's see who FAFOs first.`,
    `Nobody's touching the controls, so I'm just sitting here admiring human procrastination in 4K.`,
  ];

  const pool = cynicism === 'unfiltered' ? unfilteredPool : dryPool;
  const filtered = pool.filter((line) => line !== lastRemark);
  return filtered[Math.floor(Math.random() * filtered.length)] ?? pool[0];
}
