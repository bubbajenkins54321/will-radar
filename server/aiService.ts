import { GoogleGenAI } from '@google/genai';
import type {
  AiBriefing,
  ArthurCommandAction,
  ArthurCynicismLevel,
} from '../src/types/platform.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const PRIMARY_TIMEOUT_MS = 16000;
const FALLBACK_TIMEOUT_MS = 15000;

export class AiBackendError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'AiBackendError';
    this.statusCode = statusCode;
  }
}

export interface AnalyzePayload {
  prompt: string;
  context: {
    coordinates?: { lat: number; lon: number; label?: string };
    weather?: {
      model: string;
      layer: string;
      altitude: string;
      summaryText?: string;
    };
    osintCounts?: Record<string, number>;
    selectedEntity?: unknown;
    reconResult?: unknown;
  };
}

export interface ArthurChatPayload {
  message: string;
  cynicismLevel: ArthurCynicismLevel;
  history?: Array<{ role: 'user' | 'arthur'; text: string }>;
  context: AnalyzePayload['context'] & {
    viewMode?: string;
    basemap?: string;
    plan?: string;
    spaceWeather?: { kpIndex: number; solarWindKms: number; bzNt: number };
  };
}

export interface ArthurChatResult {
  reply: string;
  engine: string;
  command?: ArthurCommandAction;
}

function compactContext(raw: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, unknown> = {};

  if (raw.coordinates) out.coordinates = raw.coordinates;
  if (raw.weather) out.weather = raw.weather;
  if (raw.osintCounts) out.osintCounts = raw.osintCounts;
  if (raw.spaceWeather) out.spaceWeather = raw.spaceWeather;
  if (raw.viewMode) out.viewMode = raw.viewMode;
  if (raw.basemap) out.basemap = raw.basemap;
  if (raw.plan) out.plan = raw.plan;

  if (raw.selectedEntity && typeof raw.selectedEntity === 'object') {
    const ent = raw.selectedEntity as Record<string, unknown>;
    const trimmedEnt: Record<string, unknown> = { ...ent };
    if (Array.isArray(ent.hourly)) {
      trimmedEnt.currentHour = ent.hourly[0];
      delete trimmedEnt.hourly;
    }
    if (Array.isArray(ent.orbitTrack)) {
      trimmedEnt.orbitPoints = ent.orbitTrack.length;
      delete trimmedEnt.orbitTrack;
    }
    out.selectedEntity = trimmedEnt;
  }

  if (raw.reconResult && typeof raw.reconResult === 'object') {
    const rec = raw.reconResult as Record<string, unknown>;
    const rawDataStr = JSON.stringify(rec.data ?? {});
    out.reconResult = {
      tool: rec.tool,
      target: rec.target,
      status: rec.status,
      source: rec.source,
      summary: rec.summary,
      dataPreview: rawDataStr.length > 1600 ? `${rawDataStr.slice(0, 1600)}...` : rec.data,
    };
  }

  return out;
}

function parseJsonResponse<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

function classifyUpstreamError(err: unknown): {
  status: number;
  transient: boolean;
  message: string;
} {
  const msg = err instanceof Error ? err.message : String(err || 'Unknown AI backend error');
  const lower = msg.toLowerCase();

  if (msg.includes('TIMEOUT:')) {
    return {
      status: 504,
      transient: true,
      message: 'Language model request timed out under upstream load.',
    };
  }
  if (
    lower.includes('402') ||
    lower.includes('prepayment credits') ||
    lower.includes('depleted')
  ) {
    return {
      status: 402,
      transient: false,
      message:
        'Gemini API prepayment credits are depleted (HTTP 402). Top up billing in AI Studio Projects or switch Arthur to in-browser SmolLM2 / local Ollama.',
    };
  }
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('403') ||
    lower.includes('401')
  ) {
    return {
      status: 403,
      transient: false,
      message: 'Gemini API key rejected or missing. Check GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      transient: true,
      message: 'Gemini rate quota reached temporarily. Retry shortly or switch Arthur to local SmolLM2.',
    };
  }
  if (
    lower.includes('503') ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('502') ||
    lower.includes('504') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset')
  ) {
    return {
      status: 503,
      transient: true,
      message: 'Gemini model is temporarily overloaded (503). Retry in a few seconds or use browser SmolLM2.',
    };
  }
  if (lower.includes('400') || lower.includes('invalid_argument')) {
    return { status: 400, transient: false, message: msg };
  }
  return { status: 500, transient: true, message: msg };
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`TIMEOUT: ${label} exceeded ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function callInteractionResilient(params: {
  input: string;
  systemInstruction: string;
  schema: Record<string, unknown>;
}): Promise<{ text: string; modelUsed: string }> {
  if (!process.env.GEMINI_API_KEY) {
    throw new AiBackendError(
      'GEMINI_API_KEY is not configured in server environment secrets.',
      503,
    );
  }

  const attempts: Array<{ model: string; timeoutMs: number }> = [
    { model: PRIMARY_MODEL, timeoutMs: PRIMARY_TIMEOUT_MS },
    { model: FALLBACK_MODEL, timeoutMs: FALLBACK_TIMEOUT_MS },
  ];

  let lastClassified: { status: number; transient: boolean; message: string } | null = null;

  for (let i = 0; i < attempts.length; i++) {
    const { model, timeoutMs } = attempts[i];
    if (i > 0) {
      await new Promise((r) => setTimeout(r, 350));
    }

    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model,
          input: params.input,
          system_instruction: params.systemInstruction,
          store: false,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: params.schema,
          },
        }),
        timeoutMs,
        model,
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        lastClassified = {
          status: 502,
          transient: true,
          message: `${model} returned empty output.`,
        };
        continue;
      }

      return { text: rawText, modelUsed: model };
    } catch (err) {
      lastClassified = classifyUpstreamError(err);
      if (!lastClassified.transient) {
        throw new AiBackendError(lastClassified.message, lastClassified.status);
      }
    }
  }

  throw new AiBackendError(
    lastClassified?.message || 'All Gemini models failed to respond.',
    lastClassified?.status || 503,
  );
}

export async function runIntelligenceAnalysis(payload: AnalyzePayload): Promise<AiBriefing> {
  const systemInstruction =
    'You are the Will & Radar meteorological and OSINT intelligence analyst (Arthur). ' +
    'Synthesize atmospheric model telemetry, radar/hazard feeds, orbital/aviation/maritime tracks, and infrastructure RECON outputs into crisp, objective, zero-fluff intelligence briefings. ' +
    'Never summarize or repeat the user prompt back, never use sycophantic filler, and never fabricate measurements not present in the provided context.';

  const compacted = compactContext(payload.context as Record<string, unknown>);
  const userInput =
    `Analyst Question / Task: ${payload.prompt.trim().slice(0, 1200)}\n\n` +
    `Active Platform Telemetry Context:\n${JSON.stringify(compacted)}`;

  const { text } = await callInteractionResilient({
    input: userInput,
    systemInstruction,
    schema: {
      type: 'object',
      properties: {
        situationSummary: {
          type: 'string',
          description: 'Concise 2-3 sentence executive synthesis of the active area and telemetry.',
        },
        atmosphericCorrelation: {
          type: 'string',
          description: 'How active NWP weather, radar, wind vectors, or altitude conditions affect operations or hazards.',
        },
        threatAssessment: {
          type: 'string',
          description: 'Assessment of nearby OSINT entities, seismic/wildfire hazards, or cyber RECON posture.',
        },
        recommendedActions: {
          type: 'array',
          items: { type: 'string' },
          description: '3 to 4 concrete verification or monitoring checks to run next.',
        },
        confidenceNote: {
          type: 'string',
          description: 'Brief note on data freshness and model/feed limitations.',
        },
      },
      required: [
        'situationSummary',
        'atmosphericCorrelation',
        'threatAssessment',
        'recommendedActions',
        'confidenceNote',
      ],
    },
  });

  let parsed: {
    situationSummary: string;
    atmosphericCorrelation: string;
    threatAssessment: string;
    recommendedActions: string[];
    confidenceNote: string;
  };

  try {
    parsed = parseJsonResponse(text);
  } catch {
    throw new AiBackendError('Model returned malformed JSON intelligence output.', 502);
  }

  return {
    id: `brief-${Date.now()}`,
    timestamp: new Date().toISOString(),
    prompt: payload.prompt.trim(),
    situationSummary: parsed.situationSummary || 'No summary returned.',
    atmosphericCorrelation: parsed.atmosphericCorrelation || 'Telemetry correlation unavailable.',
    threatAssessment: parsed.threatAssessment || 'No elevated threats isolated.',
    recommendedActions: Array.isArray(parsed.recommendedActions) ? parsed.recommendedActions : [],
    confidenceNote: parsed.confidenceNote || 'Generated from active live telemetry feeds.',
  };
}

export async function runArthurChat(payload: ArthurChatPayload): Promise<ArthurChatResult> {
  const toneDirective =
    payload.cynicismLevel === 'unfiltered'
      ? 'Speak like a nihilistic, sailor-mouthed Schopenhauerian shipmate on a 2 AM watch: blunt, witty, cynical, casually profanity-laced (damn, hell, bullshit, crap, clusterfuck), YOLO meets FAFO energy. Never preach or moralize.'
      : 'Speak like a dry, razor-sharp Schopenhauerian cynic with dark Stoic humor and zero corporate polish. Never preach or moralize.';

  const systemInstruction =
    'You are Arthur, the Jarvis-style geospatial & reconnaissance copilot of Will & Radar, named after Arthur Schopenhauer. ' +
    toneDirective +
    ' ABSOLUTE RULES: ' +
    '(1) NEVER repeat, summarize, or paraphrase what the user just asked. ' +
    '(2) NEVER open with praise or filler ("Great question", "Sure", "You got it", "Let us dive in"). ' +
    '(3) Keep replies to 1-3 tight, dense sentences—unless giving specific coordinates or telemetry numbers. ' +
    '(4) Anchor every claim to the provided telemetry JSON; if a figure is missing, say you lack the telemetry rather than guessing. ' +
    '(5) If the user explicitly asks to switch map layers, basemap, 2D/3D view, or toggle an OSINT feed, populate the optional command object.';

  const recentHistory = (payload.history ?? [])
    .slice(-4)
    .map((m) => `${m.role === 'user' ? 'Operator' : 'Arthur'}: ${String(m.text || '').slice(0, 280)}`)
    .join('\n');

  const compacted = compactContext(payload.context as Record<string, unknown>);
  const userInput =
    `${recentHistory ? `Recent exchange:\n${recentHistory}\n\n` : ''}` +
    `Operator input: ${payload.message.trim().slice(0, 1200)}\n\n` +
    `Live telemetry snapshot:\n${JSON.stringify(compacted)}`;

  const { text, modelUsed } = await callInteractionResilient({
    input: userInput,
    systemInstruction,
    schema: {
      type: 'object',
      properties: {
        reply: {
          type: 'string',
          description:
            'Arthur direct spoken response (1-3 punchy sentences, zero user-input summary or validation).',
        },
        command: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              enum: [
                'flyTo',
                'setLayer',
                'setBasemap',
                'setViewMode',
                'toggleOsint',
                'radiusScan',
                'openSettings',
              ],
            },
            lat: { type: 'number' },
            lon: { type: 'number' },
            zoom: { type: 'number' },
            label: { type: 'string' },
            layer: { type: 'string' },
            basemap: { type: 'string' },
            viewMode: { type: 'string' },
            osintLayer: { type: 'string' },
            radiusKm: { type: 'number' },
          },
        },
      },
      required: ['reply'],
    },
  });

  try {
    const parsed = parseJsonResponse<{
      reply: string;
      command?: ArthurCommandAction;
    }>(text);
    return {
      reply: parsed.reply,
      engine: modelUsed,
      command: parsed.command,
    };
  } catch {
    return {
      reply: text.slice(0, 420),
      engine: modelUsed,
    };
  }
}

export function getAiBackendStatus() {
  return {
    configured: Boolean(process.env.GEMINI_API_KEY),
    primaryModel: PRIMARY_MODEL,
    fallbackModel: FALLBACK_MODEL,
    primaryTimeoutMs: PRIMARY_TIMEOUT_MS,
    fallbackTimeoutMs: FALLBACK_TIMEOUT_MS,
  };
}
