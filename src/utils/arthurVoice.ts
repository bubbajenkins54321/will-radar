import type { ArthurVoiceProvider } from '../types/platform.ts';

let sharedAudioCtx: AudioContext | null = null;
let activeAudioEl: HTMLAudioElement | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

export function isValidLocalEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function stopArthurSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.src = '';
    activeAudioEl = null;
  }
}

export async function speakWithSherpaOnnx(
  text: string,
  options: { endpoint: string; speakerId: number; speed: number },
): Promise<boolean> {
  if (!isValidLocalEndpoint(options.endpoint)) {
    throw new Error('Invalid Sherpa-ONNX TTS endpoint URL');
  }

  const res = await fetch(options.endpoint.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      sid: options.speakerId,
      speed: options.speed,
    }),
    signal: AbortSignal.timeout(7000),
  });

  if (!res.ok) {
    throw new Error(`Sherpa-ONNX HTTP ${res.status}`);
  }

  const contentType = res.headers.get('content-type') || '';
  let audioBlob: Blob;

  if (contentType.includes('application/json')) {
    const json = (await res.json()) as { audio_base64?: string; audio?: string };
    const b64 = json.audio_base64 || json.audio;
    if (!b64) throw new Error('Sherpa-ONNX JSON response missing audio payload');
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    audioBlob = new Blob([bytes], { type: 'audio/wav' });
  } else {
    audioBlob = await res.blob();
  }

  const objectUrl = URL.createObjectURL(audioBlob);
  stopArthurSpeech();
  const audio = new Audio(objectUrl);
  activeAudioEl = audio;

  return new Promise<boolean>((resolve) => {
    audio.onended = () => {
      URL.revokeObjectURL(objectUrl);
      if (activeAudioEl === audio) activeAudioEl = null;
      resolve(true);
    };
    audio.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      if (activeAudioEl === audio) activeAudioEl = null;
      resolve(false);
    };
    audio.play().catch(() => {
      URL.revokeObjectURL(objectUrl);
      resolve(false);
    });
  });
}

export function speakWithWebSpeech(
  text: string,
  options: { rate: number; pitch: number },
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve(false);
      return;
    }

    stopArthurSpeech();
    const utter = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => /uk english male|daniel|alex|george|arthur|en-gb/i.test(v.name + v.lang)) ||
      voices.find((v) => v.lang.startsWith('en'));

    if (preferred) utter.voice = preferred;
    utter.rate = Math.max(0.7, Math.min(1.5, options.rate));
    utter.pitch = Math.max(0.5, Math.min(1.4, options.pitch));

    utter.onend = () => resolve(true);
    utter.onerror = () => resolve(false);

    try {
      window.speechSynthesis.speak(utter);
    } catch {
      resolve(false);
    }
  });
}

export async function speakArthurText(
  text: string,
  config: {
    voiceProvider: ArthurVoiceProvider;
    sherpaEndpoint: string;
    sherpaSpeakerId: number;
    speechRate: number;
    speechPitch: number;
  },
): Promise<{ usedProvider: string; fallbackNote?: string }> {
  const clean = text.trim();
  if (!clean || config.voiceProvider === 'muted') {
    return { usedProvider: 'muted' };
  }

  if (config.voiceProvider === 'sherpa-onnx') {
    try {
      const ok = await speakWithSherpaOnnx(clean, {
        endpoint: config.sherpaEndpoint,
        speakerId: config.sherpaSpeakerId,
        speed: config.speechRate,
      });
      if (ok) return { usedProvider: 'sherpa-onnx' };
    } catch {
      const okFallback = await speakWithWebSpeech(clean, {
        rate: config.speechRate,
        pitch: config.speechPitch,
      });
      return {
        usedProvider: okFallback ? 'webspeech-fallback' : 'silent',
        fallbackNote: 'Local Sherpa-ONNX daemon unreachable; used Web Speech voice.',
      };
    }
  }

  const ok = await speakWithWebSpeech(clean, {
    rate: config.speechRate,
    pitch: config.speechPitch,
  });
  return { usedProvider: ok ? 'webspeech' : 'silent' };
}

interface WhistleNote {
  freq: number;
  slideTo?: number;
  dur: number;
  gap: number;
}

const WHISTLE_MOTIFS: WhistleNote[][] = [
  // Melancholic Schopenhauer 4-note nocturnal drift
  [
    { freq: 1174.66, slideTo: 1244.51, dur: 0.24, gap: 0.05 },
    { freq: 1046.5, dur: 0.22, gap: 0.06 },
    { freq: 932.33, slideTo: 880.0, dur: 0.36, gap: 0.14 },
    { freq: 783.99, slideTo: 740.0, dur: 0.45, gap: 0 },
  ],
  // Lazy 2-tone impatient sigh whistle
  [
    { freq: 1318.5, slideTo: 1396.9, dur: 0.18, gap: 0.05 },
    { freq: 1174.66, slideTo: 880.0, dur: 0.55, gap: 0 },
  ],
  // Dry descending trill
  [
    { freq: 987.77, dur: 0.16, gap: 0.05 },
    { freq: 1108.73, dur: 0.16, gap: 0.05 },
    { freq: 987.77, dur: 0.18, gap: 0.08 },
    { freq: 830.61, slideTo: 783.99, dur: 0.42, gap: 0 },
  ],
  // Casual 3-note watch-floor whistle
  [
    { freq: 880.0, slideTo: 987.77, dur: 0.22, gap: 0.06 },
    { freq: 1174.66, dur: 0.28, gap: 0.08 },
    { freq: 1046.5, slideTo: 987.77, dur: 0.38, gap: 0 },
  ],
];

export async function playArthurWhistle(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  if (ctx.state !== 'running') return false;

  const motif = WHISTLE_MOTIFS[Math.floor(Math.random() * WHISTLE_MOTIFS.length)];
  const now = ctx.currentTime + 0.03;

  // Breath noise generator (subtle airy texture behind the whistle)
  const totalSec = motif.reduce((acc, n) => acc + n.dur + n.gap, 0.2);
  const sampleCount = Math.floor(ctx.sampleRate * totalSec);
  const noiseBuffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const channel = noiseBuffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    channel[i] = (Math.random() * 2 - 1) * 0.22;
  }

  let cursor = now;

  for (const note of motif) {
    const osc = ctx.createOscillator();
    const oscOver = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const masterGain = ctx.createGain();

    // Soft whistle fundamental + quiet 2nd harmonic
    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.freq, cursor);
    if (note.slideTo) {
      osc.frequency.exponentialRampToValueAtTime(note.slideTo, cursor + note.dur);
    }

    oscOver.type = 'triangle';
    oscOver.frequency.setValueAtTime(note.freq * 2, cursor);
    if (note.slideTo) {
      oscOver.frequency.exponentialRampToValueAtTime(note.slideTo * 2, cursor + note.dur);
    }
    const overGain = ctx.createGain();
    overGain.gain.value = 0.06;

    // Human-like vibrato (5.4 Hz)
    lfo.type = 'sine';
    lfo.frequency.value = 5.4;
    lfoGain.gain.value = 9.5;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    // Smooth whistle breath envelope
    masterGain.gain.setValueAtTime(0.0001, cursor);
    masterGain.gain.exponentialRampToValueAtTime(0.085, cursor + 0.045);
    masterGain.gain.setValueAtTime(0.075, cursor + Math.max(0.05, note.dur - 0.06));
    masterGain.gain.exponentialRampToValueAtTime(0.0001, cursor + note.dur);

    // Filtered airy breath layer synced with the note
    const breathSrc = ctx.createBufferSource();
    breathSrc.buffer = noiseBuffer;
    const breathFilter = ctx.createBiquadFilter();
    breathFilter.type = 'bandpass';
    breathFilter.frequency.setValueAtTime(note.freq * 1.4, cursor);
    breathFilter.Q.value = 6.5;
    const breathGain = ctx.createGain();
    breathGain.gain.setValueAtTime(0.0001, cursor);
    breathGain.gain.exponentialRampToValueAtTime(0.032, cursor + 0.04);
    breathGain.gain.exponentialRampToValueAtTime(0.0001, cursor + note.dur);

    osc.connect(masterGain);
    oscOver.connect(overGain);
    overGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    breathSrc.connect(breathFilter);
    breathFilter.connect(breathGain);
    breathGain.connect(ctx.destination);

    osc.start(cursor);
    oscOver.start(cursor);
    lfo.start(cursor);
    breathSrc.start(cursor);

    const stopAt = cursor + note.dur + 0.02;
    osc.stop(stopAt);
    oscOver.stop(stopAt);
    lfo.stop(stopAt);
    breathSrc.stop(stopAt);

    cursor += note.dur + note.gap;
  }

  return true;
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function listenForVoiceCommand(
  onTranscript: (text: string) => void,
  onError: (msg: string) => void,
  onEnd: () => void,
): () => void {
  const w = window as unknown as {
    SpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: (ev: { error?: string }) => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    };
    webkitSpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: (ev: { error?: string }) => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    };
  };

  const RecCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!RecCtor) {
    onError('Browser speech recognition is unavailable here; type your command instead.');
    onEnd();
    return () => {};
  }

  const recognition = new RecCtor();
  recognition.lang = 'en-US';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  recognition.onresult = (ev) => {
    const first = ev.results?.[0]?.[0]?.transcript;
    if (first && first.trim()) {
      onTranscript(first.trim());
    }
  };

  recognition.onerror = (ev) => {
    onError(ev.error === 'not-allowed' ? 'Microphone access blocked.' : `Mic error: ${ev.error || 'unknown'}`);
  };

  recognition.onend = () => {
    onEnd();
  };

  recognition.start();
  return () => {
    try {
      recognition.stop();
    } catch {
      // ignore
    }
  };
}
