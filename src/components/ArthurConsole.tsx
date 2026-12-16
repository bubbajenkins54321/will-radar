import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Cpu,
  Mic,
  MicOff,
  Music,
  Send,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ArthurChatMessage, ArthurConfig } from '../types/platform.ts';
import type { SmolLoadProgress } from '../utils/arthurBrain.ts';
import { isSpeechRecognitionSupported, listenForVoiceCommand } from '../utils/arthurVoice.ts';

export type ArthurActivityState =
  | 'ready'
  | 'thinking'
  | 'speaking'
  | 'whistling'
  | 'listening'
  | 'bored';

interface ArthurConsoleProps {
  expanded: boolean;
  onToggleExpand: () => void;
  messages: ArthurChatMessage[];
  loading: boolean;
  error: string | null;
  activity: ArthurActivityState;
  config: ArthurConfig;
  smolProgress: SmolLoadProgress;
  onSendMessage: (text: string) => void;
  onToggleMute: () => void;
  onTriggerWhistle: () => void;
  onWarmSmol: () => void;
  onOpenArthurSettings: () => void;
}

const QUICK_PROMPTS = [
  'Roast this sector’s telemetry.',
  'Check Space Weather & GPS jamming.',
  'Fly to Reykjavik and switch to Wind.',
];

export default function ArthurConsole({
  expanded,
  onToggleExpand,
  messages,
  loading,
  error,
  activity,
  config,
  smolProgress,
  onSendMessage,
  onToggleMute,
  onTriggerWhistle,
  onWarmSmol,
  onOpenArthurSettings,
}: ArthurConsoleProps) {
  const [input, setInput] = useState('');
  const [micActive, setMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const stopMicRef = useRef<(() => void) | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (expanded) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, expanded]);

  useEffect(() => {
    return () => {
      stopMicRef.current?.();
    };
  }, []);

  const handleToggleMic = () => {
    setMicError(null);
    if (micActive) {
      stopMicRef.current?.();
      stopMicRef.current = null;
      setMicActive(false);
      return;
    }

    if (!isSpeechRecognitionSupported()) {
      setMicError('Speech recognition unavailable in this browser.');
      return;
    }

    setMicActive(true);
    stopMicRef.current = listenForVoiceCommand(
      (transcript) => {
        onSendMessage(transcript);
      },
      (err) => {
        setMicError(err);
      },
      () => {
        setMicActive(false);
        stopMicRef.current = null;
      },
    );
  };

  const isAnimatingAudio =
    activity === 'speaking' || activity === 'whistling' || activity === 'listening' || micActive;

  const statusLabel = micActive
    ? 'Listening'
    : activity === 'thinking'
      ? 'Thinking'
      : activity === 'speaking'
        ? 'Speaking'
        : activity === 'whistling'
          ? 'Whistling'
          : activity === 'bored'
            ? 'Bored'
            : 'Standby';

  return (
    <section
      aria-label="Arthur Jarvis Assistant"
      className={`hud-surface-elevated rounded-xl shadow-2xl overflow-hidden transition-all ${
        expanded ? 'w-[375px] max-w-[calc(100vw-1.5rem)]' : 'w-auto'
      }`}
    >
      {/* Compact Header / Floating Jarvis Strip */}
      <div className="px-3 py-2 flex items-center justify-between gap-2.5 bg-[#040806] border-b border-[#142A1F]">
        <button
          type="button"
          onClick={onToggleExpand}
          className="flex items-center gap-2 text-left min-w-0 group"
        >
          <Bot className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="font-display text-xs font-semibold text-white group-hover:text-emerald-300 whitespace-nowrap">
            Arthur
          </span>
          <span className="font-mono-tabular text-[10px] text-slate-400 whitespace-nowrap">
            · {statusLabel}
          </span>
          {isAnimatingAudio && (
            <span className="flex items-end gap-0.5 h-3 ml-1" aria-hidden="true">
              <span className="w-0.5 bg-emerald-400 animate-bounce h-2" />
              <span className="w-0.5 bg-amber-400 animate-bounce h-3" style={{ animationDelay: '90ms' }} />
              <span className="w-0.5 bg-emerald-400 animate-bounce h-1.5" style={{ animationDelay: '180ms' }} />
            </span>
          )}
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleToggleMic}
            title={micActive ? 'Stop voice capture' : 'Speak command to Arthur'}
            aria-label={micActive ? 'Stop voice capture' : 'Speak command to Arthur'}
            className={`p-1.5 rounded-md transition-colors ${
              micActive
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                : 'text-slate-400 hover:text-emerald-300 hover:bg-[#0C1912]'
            }`}
          >
            {micActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={onTriggerWhistle}
            title="Play Arthur idle whistle"
            aria-label="Play Arthur idle whistle"
            className="p-1.5 rounded-md text-slate-400 hover:text-amber-300 hover:bg-[#0C1912] transition-colors"
          >
            <Music className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={config.voiceProvider === 'muted' ? 'Unmute Arthur voice' : 'Mute Arthur voice'}
            aria-label={config.voiceProvider === 'muted' ? 'Unmute Arthur voice' : 'Mute Arthur voice'}
            className={`p-1.5 rounded-md transition-colors ${
              config.voiceProvider === 'muted'
                ? 'text-amber-400 bg-amber-500/10'
                : 'text-slate-400 hover:text-white hover:bg-[#0C1912]'
            }`}
          >
            {config.voiceProvider === 'muted' ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenArthurSettings}
            title="Arthur AI & Voice Settings"
            aria-label="Arthur AI & Voice Settings"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#0C1912] transition-colors"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleExpand}
            aria-label={expanded ? 'Collapse Arthur console' : 'Expand Arthur console'}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#0C1912] transition-colors"
          >
            {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Expanded Console */}
      {expanded && (
        <div className="flex flex-col max-h-[380px]">
          {/* Compact Engine Strip */}
          <div className="px-3 py-1.5 bg-[#030605] border-b border-[#142A1F] flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-400 font-mono-tabular truncate">
              {config.engine} · {config.voiceProvider}
            </span>
            {smolProgress.status !== 'ready' ? (
              <button
                type="button"
                disabled={smolProgress.status === 'downloading'}
                onClick={onWarmSmol}
                className="text-[10px] text-emerald-300 hover:text-emerald-200 flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Cpu className="w-3 h-3" />
                {smolProgress.status === 'downloading'
                  ? `SmolLM2 ${smolProgress.progressPct}%`
                  : 'Warm Local SmolLM2'}
              </button>
            ) : (
              <span className="text-[10px] font-mono-tabular text-emerald-400 whitespace-nowrap shrink-0">
                SmolLM2 Hot ({smolProgress.backend})
              </span>
            )}
          </div>

          {/* Messages */}
          <div className="p-3 space-y-2.5 overflow-y-auto thin-scroll flex-1 min-h-[160px] max-h-[245px]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-[#0C1A13] border border-[#193527] text-slate-100 ml-6'
                    : msg.isIdleRemark
                      ? 'bg-[#090B07] border border-amber-500/30 text-amber-100 mr-4'
                      : 'bg-[#040806] border border-[#142A1F] text-slate-200 mr-4'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular text-slate-500 mb-1">
                  <span className={msg.role === 'arthur' ? 'text-emerald-400' : 'text-slate-400'}>
                    {msg.role === 'arthur' ? 'Arthur' : 'You'} · {msg.engine}
                  </span>
                  <span>{msg.timestamp.slice(11, 16)}</span>
                </div>
                <p>{msg.text}</p>
                {msg.actionNote && (
                  <div className="mt-1 text-[10px] font-mono-tabular text-amber-300">
                    ↳ {msg.actionNote}
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="text-[11px] font-mono-tabular text-emerald-400 px-1">
                Arthur is chewing on telemetry...
              </div>
            )}
            {(error || micError) && (
              <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded px-2.5 py-2 space-y-1.5">
                <div>{error || micError}</div>
                {error && (
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={onWarmSmol}
                      className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-[10px] font-medium"
                    >
                      Load Browser SmolLM2 (Free Local)
                    </button>
                    <button
                      type="button"
                      onClick={onOpenArthurSettings}
                      className="px-2 py-1 rounded bg-[#08120D] hover:bg-[#102219] border border-[#142A1F] text-slate-300 text-[10px]"
                    >
                      Backend Settings
                    </button>
                  </div>
                )}
              </div>
            )}
            <div ref={listEndRef} />
          </div>

          {/* Quick Cynical Prompts */}
          <div className="px-3 pb-2 flex items-center gap-1.5 overflow-x-auto thin-scroll">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onSendMessage(q)}
                className="px-2 py-1 rounded bg-[#08120D] hover:bg-[#102219] border border-[#142A1F] text-[10px] text-slate-300 hover:text-emerald-200 whitespace-nowrap shrink-0"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = input.trim();
              if (!clean || loading) return;
              setInput('');
              onSendMessage(clean);
            }}
            className="p-2.5 border-t border-[#142A1F] bg-[#040806] flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Talk to Arthur (J)..."
              className="flex-1 bg-[#020403] border border-[#1C3B2B] focus:border-emerald-500 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message to Arthur"
              className="p-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 transition-colors shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
