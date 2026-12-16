import { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CreditCard,
  Download,
  Layers,
  Lock,
  Music,
  RotateCcw,
  Sliders,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  ALTITUDE_LEVELS,
  BASEMAP_PROVIDERS,
  OSINT_LAYER_META,
} from '../data/ventuskyCatalog.ts';
import type {
  AltitudeLevel,
  ArthurConfig,
  BasemapProviderId,
  OsintLayerId,
  PlanTierId,
  PlanUsageState,
  SmolModelId,
  UnitPreferences,
  WorkspaceSettings,
} from '../types/platform.ts';
import { isWebGpuSupported, type SmolLoadProgress } from '../utils/arthurBrain.ts';

export type SettingsTabId = 'atmosphere' | 'osint' | 'arthur' | 'workspace';

interface AdvancedSettingsModalProps {
  open: boolean;
  initialTab: SettingsTabId;
  onClose: () => void;
  onOpenBilling: () => void;
  // Atmosphere & Map props
  basemap: BasemapProviderId;
  onBasemapChange: (id: BasemapProviderId) => void;
  altitude: AltitudeLevel;
  onAltitudeChange: (alt: AltitudeLevel) => void;
  weatherOpacity: number;
  onWeatherOpacityChange: (val: number) => void;
  showWindParticles: boolean;
  onShowWindParticlesChange: (val: boolean) => void;
  showIsobars: boolean;
  onShowIsobarsChange: (val: number extends never ? boolean : boolean) => void;
  showTerminator: boolean;
  onShowTerminatorChange: (val: boolean) => void;
  showLabels: boolean;
  onShowLabelsChange: (val: boolean) => void;
  showBorders: boolean;
  onShowBordersChange: (val: boolean) => void;
  highRes10m: boolean;
  onHighRes10mChange: (val: boolean) => void;
  // OSINT & Workspace
  osintEnabled: Record<OsintLayerId, boolean>;
  onToggleOsint: (id: OsintLayerId) => void;
  workspace: WorkspaceSettings;
  onWorkspaceChange: (next: WorkspaceSettings) => void;
  units: UnitPreferences;
  onUnitsChange: (next: UnitPreferences) => void;
  onExportWorkspace: () => void;
  onImportWorkspace: (rawJson: string) => void;
  onResetWorkspace: () => void;
  // Arthur AI & Voice
  arthurConfig: ArthurConfig;
  onArthurConfigChange: (next: ArthurConfig) => void;
  smolProgress: SmolLoadProgress;
  onWarmSmolModel: (modelId: SmolModelId) => void;
  onTestArthurVoice: () => void;
  onTestArthurWhistle: () => void;
  // Active Plan Summary (read-only badge link to Unified Billing Hub)
  activePlan: PlanTierId;
  usage: PlanUsageState;
}

export default function AdvancedSettingsModal({
  open,
  initialTab,
  onClose,
  onOpenBilling,
  basemap,
  onBasemapChange,
  altitude,
  onAltitudeChange,
  weatherOpacity,
  onWeatherOpacityChange,
  showWindParticles,
  onShowWindParticlesChange,
  showIsobars,
  onShowIsobarsChange,
  showTerminator,
  onShowTerminatorChange,
  showLabels,
  onShowLabelsChange,
  showBorders,
  onShowBordersChange,
  highRes10m,
  onHighRes10mChange,
  osintEnabled,
  onToggleOsint,
  workspace,
  onWorkspaceChange,
  units,
  onUnitsChange,
  onExportWorkspace,
  onImportWorkspace,
  onResetWorkspace,
  arthurConfig,
  onArthurConfigChange,
  smolProgress,
  onWarmSmolModel,
  onTestArthurVoice,
  onTestArthurWhistle,
  activePlan,
  usage,
}: AdvancedSettingsModalProps) {
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const isProUnlocked = activePlan === 'pro' || activePlan === 'enterprise';

  const tabs: Array<{ id: SettingsTabId; label: string; icon: React.ReactNode }> = [
    { id: 'atmosphere', label: 'Atmosphere & Map', icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'osint', label: 'OSINT & Alerts', icon: <Activity className="w-3.5 h-3.5" /> },
    { id: 'arthur', label: 'Arthur AI & Voice', icon: <Bot className="w-3.5 h-3.5" /> },
    { id: 'workspace', label: 'Workspace & Units', icon: <Sliders className="w-3.5 h-3.5" /> },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Advanced Settings Console"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="hud-surface-elevated rounded-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#142A1F] bg-[#040705]">
          <div>
            <h2 className="font-display text-base font-bold text-white">
              Advanced Settings &amp; Command Control
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Active Tier: <span className="text-emerald-300 font-medium uppercase">{activePlan}</span>
              <span aria-hidden="true"> · </span>
              AI Queries Today: <span className="font-mono-tabular text-slate-200">{usage.dailyAiTurns}</span>
              <span aria-hidden="true"> · </span>
              RECON Today: <span className="font-mono-tabular text-slate-200">{usage.dailyReconRuns}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenBilling();
              }}
              className="px-3 py-1.5 rounded-lg bg-[#08150E] hover:bg-[#0D2116] border border-emerald-500/40 text-emerald-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Manage Billing &amp; Plan
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#0D1E16] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-3 border-b border-[#142A1F] bg-[#040806] flex items-center gap-1.5 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 text-xs font-medium flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto thin-scroll p-5 space-y-5 text-xs">

          {/* TAB 1: ATMOSPHERE & MAP */}
          {tab === 'atmosphere' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-4">
                <div>
                  <label htmlFor="settings-basemap" className="block text-slate-300 font-medium mb-1.5">
                    Satellite &amp; Basemap Imagery Provider
                  </label>
                  <select
                    id="settings-basemap"
                    value={basemap}
                    onChange={(e) => onBasemapChange(e.target.value as BasemapProviderId)}
                    className="w-full bg-[#030605] border border-[#1C3B2B] rounded-lg px-3 py-2 text-slate-100 outline-none"
                  >
                    {BASEMAP_PROVIDERS.map((bp) => (
                      <option key={bp.id} value={bp.id}>
                        {bp.name} · {bp.kind} ({bp.provider})
                        {bp.id === 'nasa_viirs' && !isProUnlocked ? ' [Pro]' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="text-slate-300 font-medium mb-1.5">Pressure / Flight Altitude Level</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ALTITUDE_LEVELS.map((lvl) => (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() => onAltitudeChange(lvl.id)}
                        className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                          altitude === lvl.id
                            ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                            : 'bg-[#040806] border-[#142A1F] text-slate-300 hover:text-white'
                        }`}
                      >
                        <div className="font-mono-tabular font-semibold">{lvl.label}</div>
                        <div className="text-[10px] text-slate-400">{lvl.approxHeight}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 pt-1">
                  <div>
                    <div className="flex justify-between text-slate-300 mb-1">
                      <span>Weather Field Opacity</span>
                      <span className="font-mono-tabular text-emerald-300">
                        {Math.round(weatherOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={95}
                      step={5}
                      value={Math.round(weatherOpacity * 100)}
                      onChange={(e) => onWeatherOpacityChange(Number(e.target.value) / 100)}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-slate-300 mb-1">
                      <span>Wind Streamline Particle Density</span>
                      <span className="font-mono-tabular text-emerald-300">
                        {workspace.particleDensity.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.35}
                      max={1.5}
                      step={0.05}
                      value={workspace.particleDensity}
                      onChange={(e) =>
                        onWorkspaceChange({
                          ...workspace,
                          particleDensity: Number(e.target.value),
                        })
                      }
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-2.5">
                <div className="font-medium text-white mb-1">Cartographic &amp; Vector Overlays</div>
                {[
                  {
                    label: 'Animated Wind Streamlines',
                    checked: showWindParticles,
                    onChange: onShowWindParticlesChange,
                  },
                  {
                    label: 'Mean Sea-Level 4 hPa Isobars',
                    checked: showIsobars,
                    onChange: onShowIsobarsChange,
                  },
                  {
                    label: 'Solar Day / Night Terminator',
                    checked: showTerminator,
                    onChange: onShowTerminatorChange,
                  },
                  {
                    label: 'Street, City & Ocean Labels',
                    checked: showLabels,
                    onChange: onShowLabelsChange,
                  },
                  {
                    label: 'Coastlines & Sovereign Borders',
                    checked: showBorders,
                    onChange: onShowBordersChange,
                  },
                ].map((item) => (
                  <label
                    key={item.label}
                    className="flex items-center justify-between py-1.5 border-b border-[#0E1E16] cursor-pointer"
                  >
                    <span className="text-slate-300">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) => item.onChange(e.target.checked)}
                      className="accent-emerald-500 w-4 h-4"
                    />
                  </label>
                ))}
                <label className="flex items-center justify-between py-1.5 cursor-pointer">
                  <span className="flex items-center gap-2 text-emerald-300">
                    <span>10m Ultra-HD Coastline Vectors (2D)</span>
                    {!isProUnlocked && <Lock className="w-3 h-3 text-amber-400" />}
                  </span>
                  <input
                    type="checkbox"
                    checked={highRes10m}
                    onChange={(e) => onHighRes10mChange(e.target.checked)}
                    className="accent-emerald-500 w-4 h-4"
                  />
                </label>
              </div>
            </div>
          )}

          {/* TAB 2: OSINT & ALERTS */}
          {tab === 'osint' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-2">
                <div className="font-medium text-white mb-2">Active OSINT Geospatial Feeds</div>
                {OSINT_LAYER_META.map((item) => (
                  <label
                    key={item.id}
                    className="flex items-center justify-between py-1.5 border-b border-[#0E1E16] last:border-b-0 cursor-pointer"
                  >
                    <div>
                      <div className="text-slate-200 font-medium">{item.label}</div>
                      <div className="text-[11px] text-slate-400">{item.source}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={osintEnabled[item.id]}
                      onChange={() => onToggleOsint(item.id)}
                      className="accent-emerald-500 w-4 h-4"
                    />
                  </label>
                ))}
              </div>

              <div className="space-y-4">
                <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-3">
                  <div className="font-medium text-white">Telemetry Polling Interval</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[30, 60, 90, 180].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() =>
                          onWorkspaceChange({ ...workspace, refreshIntervalSec: sec })
                        }
                        className={`py-2 rounded-lg border font-mono-tabular ${
                          workspace.refreshIntervalSec === sec
                            ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                            : 'bg-[#030605] border-[#142A1F] text-slate-400 hover:text-white'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-3">
                  <div className="font-medium text-white">Alert Highlight Thresholds</div>
                  <div>
                    <div className="flex justify-between text-slate-300 mb-1">
                      <span>Minimum Seismic Highlight</span>
                      <span className="font-mono-tabular text-amber-300">
                        M{workspace.alertThresholds.minQuakeMag.toFixed(1)}+
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2.5}
                      max={6.5}
                      step={0.5}
                      value={workspace.alertThresholds.minQuakeMag}
                      onChange={(e) =>
                        onWorkspaceChange({
                          ...workspace,
                          alertThresholds: {
                            ...workspace.alertThresholds,
                            minQuakeMag: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-amber-500"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-300 mb-1">
                      <span>Geomagnetic Kp Advisory Level</span>
                      <span className="font-mono-tabular text-amber-300">
                        Kp {workspace.alertThresholds.minKpIndex}+
                      </span>
                    </div>
                    <input
                      type="range"
                      min={3}
                      max={8}
                      step={1}
                      value={workspace.alertThresholds.minKpIndex}
                      onChange={(e) =>
                        onWorkspaceChange({
                          ...workspace,
                          alertThresholds: {
                            ...workspace.alertThresholds,
                            minKpIndex: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-amber-500"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: ARTHUR AI & VOICE */}
          {tab === 'arthur' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-4">
                <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-3">
                  <div className="font-medium text-white">Arthur Inference Backend</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'hybrid', label: 'Hybrid (SmolLM2 + Gemini)' },
                        { id: 'smollm2', label: 'Browser SmolLM2 Only' },
                        { id: 'gemini', label: 'Gemini 4 Hydrogen' },
                        { id: 'ollama', label: 'Local Ollama Bridge' },
                      ] as const
                    ).map((eng) => (
                      <button
                        key={eng.id}
                        type="button"
                        onClick={() => onArthurConfigChange({ ...arthurConfig, engine: eng.id })}
                        className={`px-2.5 py-2 rounded-lg border text-left text-[11px] transition-colors ${
                          arthurConfig.engine === eng.id
                            ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300 font-medium'
                            : 'bg-[#030605] border-[#142A1F] text-slate-300 hover:text-white'
                        }`}
                      >
                        {eng.label}
                      </button>
                    ))}
                  </div>

                  {/* SmolLM2 Browser Weight Cache Manager */}
                  <div className="pt-2 border-t border-[#142A1F] space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-300 font-medium">In-Browser HuggingFace ONNX</span>
                      <span className="font-mono-tabular text-emerald-400">
                        {isWebGpuSupported() ? 'WebGPU Ready' : 'WASM Fallback'}
                      </span>
                    </div>
                    <select
                      value={arthurConfig.smolModelId}
                      onChange={(e) =>
                        onArthurConfigChange({
                          ...arthurConfig,
                          smolModelId: e.target.value as SmolModelId,
                        })
                      }
                      aria-label="In-browser SmolLM2 model"
                      className="w-full bg-[#030605] border border-[#1C3B2B] rounded-lg px-2.5 py-1.5 text-[11px] text-slate-100 outline-none"
                    >
                      <option value="onnx-community/SmolLM2-135M-Instruct-ONNX">
                        SmolLM2-135M-Instruct ONNX (~100 MB · Ultra Fast)
                      </option>
                      <option value="onnx-community/SmolLM2-360M-Instruct-ONNX">
                        SmolLM2-360M-Instruct ONNX (~240 MB · Sharper Wit)
                      </option>
                    </select>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={smolProgress.status === 'downloading'}
                        onClick={() => onWarmSmolModel(arthurConfig.smolModelId)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-medium whitespace-nowrap"
                      >
                        {smolProgress.status === 'downloading'
                          ? `Caching ${smolProgress.progressPct}%`
                          : smolProgress.status === 'ready'
                            ? 'Model Cached & Hot'
                            : 'Load & Cache in Browser'}
                      </button>
                      <span className="text-[11px] text-slate-400 truncate">{smolProgress.detail}</span>
                    </div>
                  </div>

                  {arthurConfig.engine === 'ollama' && (
                    <div className="pt-2 border-t border-[#142A1F] grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Ollama Local URL</label>
                        <input
                          type="url"
                          value={arthurConfig.ollamaEndpoint}
                          onChange={(e) =>
                            onArthurConfigChange({ ...arthurConfig, ollamaEndpoint: e.target.value })
                          }
                          className="w-full bg-[#030605] border border-[#1C3B2B] rounded px-2 py-1 text-[11px] font-mono-tabular text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">Ollama Model Tag</label>
                        <input
                          type="text"
                          value={arthurConfig.ollamaModel}
                          onChange={(e) =>
                            onArthurConfigChange({ ...arthurConfig, ollamaModel: e.target.value })
                          }
                          className="w-full bg-[#030605] border border-[#1C3B2B] rounded px-2 py-1 text-[11px] font-mono-tabular text-white"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Personality & Idle Boredom / Whistling */}
                <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-3">
                  <div className="font-medium text-white">Schopenhauer Persona &amp; Idle Behavior</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onArthurConfigChange({ ...arthurConfig, cynicismLevel: 'unfiltered' })
                      }
                      className={`py-2 px-2.5 rounded-lg border text-[11px] ${
                        arthurConfig.cynicismLevel === 'unfiltered'
                          ? 'bg-amber-500/20 border-amber-500/45 text-amber-300 font-medium'
                          : 'bg-[#030605] border-[#142A1F] text-slate-400'
                      }`}
                    >
                      Unfiltered Sailor-Mouth
                    </button>
                    <button
                      type="button"
                      onClick={() => onArthurConfigChange({ ...arthurConfig, cynicismLevel: 'dry' })}
                      className={`py-2 px-2.5 rounded-lg border text-[11px] ${
                        arthurConfig.cynicismLevel === 'dry'
                          ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300 font-medium'
                          : 'bg-[#030605] border-[#142A1F] text-slate-400'
                      }`}
                    >
                      Dry Stoic Cynic
                    </button>
                  </div>

                  <label className="flex items-center justify-between cursor-pointer pt-1">
                    <span className="text-slate-300">Act Bored When Unused</span>
                    <input
                      type="checkbox"
                      checked={arthurConfig.boredomEnabled}
                      onChange={(e) =>
                        onArthurConfigChange({ ...arthurConfig, boredomEnabled: e.target.checked })
                      }
                      className="accent-emerald-500 w-4 h-4"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-slate-300">Idle Procedural Whistling</span>
                    <input
                      type="checkbox"
                      checked={arthurConfig.whistleEnabled}
                      onChange={(e) =>
                        onArthurConfigChange({ ...arthurConfig, whistleEnabled: e.target.checked })
                      }
                      className="accent-emerald-500 w-4 h-4"
                    />
                  </label>

                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Idle Boredom / Whistle Delay</span>
                      <span className="font-mono-tabular text-emerald-300">
                        {arthurConfig.idleDelaySec}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={120}
                      step={5}
                      value={arthurConfig.idleDelaySec}
                      onChange={(e) =>
                        onArthurConfigChange({
                          ...arthurConfig,
                          idleDelaySec: Number(e.target.value),
                        })
                      }
                      className="w-full accent-emerald-500"
                    />
                  </div>
                </div>
              </div>

              {/* Voice Synthesis & Sherpa-ONNX Bridge */}
              <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-3 h-fit">
                <div className="font-medium text-white">Sherpa-ONNX &amp; Voice Output</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'webspeech', label: 'Web Speech' },
                      { id: 'sherpa-onnx', label: 'Sherpa-ONNX' },
                      { id: 'muted', label: 'Muted' },
                    ] as const
                  ).map((vp) => (
                    <button
                      key={vp.id}
                      type="button"
                      onClick={() =>
                        onArthurConfigChange({ ...arthurConfig, voiceProvider: vp.id })
                      }
                      className={`py-2 px-2 rounded-lg border text-[11px] ${
                        arthurConfig.voiceProvider === vp.id
                          ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300 font-medium'
                          : 'bg-[#030605] border-[#142A1F] text-slate-400 hover:text-white'
                      }`}
                    >
                      {vp.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-2 pt-1">
                  <label className="block text-[11px] text-slate-400">
                    Local Sherpa-ONNX HTTP TTS Endpoint (Client Loopback)
                  </label>
                  <input
                    type="url"
                    value={arthurConfig.sherpaEndpoint}
                    onChange={(e) =>
                      onArthurConfigChange({ ...arthurConfig, sherpaEndpoint: e.target.value })
                    }
                    placeholder="http://127.0.0.1:5000/tts"
                    className="w-full bg-[#030605] border border-[#1C3B2B] rounded-lg px-2.5 py-1.5 font-mono-tabular text-[11px] text-white outline-none"
                  />
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Expects POST JSON <code className="text-slate-300">{'{ text, sid, speed }'}</code> returning <code className="text-slate-300">audio/wav</code>. Automatically falls back to Web Speech if no local daemon is running.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Speaker ID</span>
                      <span className="font-mono-tabular text-emerald-300">
                        #{arthurConfig.sherpaSpeakerId}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={10}
                      step={1}
                      value={arthurConfig.sherpaSpeakerId}
                      onChange={(e) =>
                        onArthurConfigChange({
                          ...arthurConfig,
                          sherpaSpeakerId: Number(e.target.value),
                        })
                      }
                      className="w-full accent-emerald-500"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Speech Rate</span>
                      <span className="font-mono-tabular text-emerald-300">
                        {arthurConfig.speechRate.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.75}
                      max={1.4}
                      step={0.05}
                      value={arthurConfig.speechRate}
                      onChange={(e) =>
                        onArthurConfigChange({
                          ...arthurConfig,
                          speechRate: Number(e.target.value),
                        })
                      }
                      className="w-full accent-emerald-500"
                    />
                  </div>
                </div>

                <label className="flex items-center justify-between cursor-pointer pt-1">
                  <span className="text-slate-300">Auto-Speak Arthur Replies</span>
                  <input
                    type="checkbox"
                    checked={arthurConfig.autoSpeak}
                    onChange={(e) =>
                      onArthurConfigChange({ ...arthurConfig, autoSpeak: e.target.checked })
                    }
                    className="accent-emerald-500 w-4 h-4"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    type="button"
                    onClick={onTestArthurVoice}
                    className="py-2 px-3 rounded-lg bg-[#0D1E16] hover:bg-[#142E22] border border-[#1C3B2B] text-emerald-300 font-medium flex items-center justify-center gap-1.5"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Test Voice
                  </button>
                  <button
                    type="button"
                    onClick={onTestArthurWhistle}
                    className="py-2 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-medium flex items-center justify-center gap-1.5"
                  >
                    <Music className="w-3.5 h-3.5" />
                    Test Whistle
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: WORKSPACE & UNITS */}
          {tab === 'workspace' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-3">
                <div className="font-medium text-white">Meteorological Units</div>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300">Temperature</span>
                    <div className="flex gap-1">
                      {(['C', 'F'] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => onUnitsChange({ ...units, temp: u })}
                          className={`px-3 py-1 rounded border font-mono-tabular ${
                            units.temp === u
                              ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                              : 'bg-[#030605] border-[#142A1F] text-slate-400'
                          }`}
                        >
                          °{u}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300">Wind Speed</span>
                    <div className="flex gap-1">
                      {(['kmh', 'kt', 'mph', 'ms'] as const).map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => onUnitsChange({ ...units, wind: w })}
                          className={`px-2.5 py-1 rounded border font-mono-tabular ${
                            units.wind === w
                              ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                              : 'bg-[#030605] border-[#142A1F] text-slate-400'
                          }`}
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300">Barometric Pressure</span>
                    <div className="flex gap-1">
                      {(['hPa', 'inHg'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => onUnitsChange({ ...units, pressure: p })}
                          className={`px-3 py-1 rounded border font-mono-tabular ${
                            units.pressure === p
                              ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                              : 'bg-[#030605] border-[#142A1F] text-slate-400'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-2">
                  <div className="font-medium text-white">Keyboard Command Bindings</div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-tabular text-slate-300 pt-1">
                    <div>Ctrl / Cmd + K</div>
                    <div className="text-slate-400">Command Palette</div>
                    <div>J</div>
                    <div className="text-slate-400">Summon Arthur Console</div>
                    <div>, (Comma)</div>
                    <div className="text-slate-400">Advanced Settings</div>
                    <div>Left / Right Arrows</div>
                    <div className="text-slate-400">Scrub Forecast +3h</div>
                  </div>
                </div>

                <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-3">
                  <div className="font-medium text-white">Session Backup &amp; Restore</div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={onExportWorkspace}
                      className="px-3 py-2 rounded-lg bg-[#0D1E16] hover:bg-[#142E22] border border-[#1C3B2B] text-emerald-300 font-medium flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export JSON
                    </button>
                    <label className="px-3 py-2 rounded-lg bg-[#0D1E16] hover:bg-[#142E22] border border-[#1C3B2B] text-slate-200 font-medium flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Import JSON
                      <input
                        type="file"
                        accept="application/json"
                        className="hidden"
                        onChange={(e) => {
                          setImportError(null);
                          const file = e.target.files?.[0];
                          if (!file) return;
                          file.text().then((txt) => {
                            try {
                              onImportWorkspace(txt);
                            } catch (err) {
                              setImportError(
                                err instanceof Error ? err.message : 'Invalid workspace JSON',
                              );
                            }
                          });
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={onResetWorkspace}
                      className="px-3 py-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 font-medium flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Defaults
                    </button>
                  </div>
                  {importError && <div className="text-rose-400 text-[11px]">{importError}</div>}
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
