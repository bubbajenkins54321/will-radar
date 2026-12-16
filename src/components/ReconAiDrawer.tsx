import { useState } from 'react';
import {
  Activity,
  Bookmark,
  Check,
  Copy,
  Download,
  Globe,
  History,
  Lock,
  Mail,
  Navigation,
  Radar,
  Search,
  Server,
  Shield,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiBriefing,
  LiveEventItem,
  ReconExecutionResult,
  ReconToolId,
  SelectedEntity,
  WatchlistPin,
} from '../types/platform.ts';

interface ReconAiDrawerProps {
  open: boolean;
  activeTab: 'recon' | 'events' | 'ai' | 'watchlist';
  onTabChange: (tab: 'recon' | 'events' | 'ai' | 'watchlist') => void;
  onClose: () => void;
  reconTool: ReconToolId;
  onReconToolChange: (tool: ReconToolId) => void;
  reconTargetInput: string;
  onReconTargetInputChange: (val: string) => void;
  reconResult: ReconExecutionResult | null;
  reconLoading: boolean;
  reconError: string | null;
  onRunRecon: (tool: ReconToolId, target: string) => void;
  aiPrompt: string;
  onAiPromptChange: (val: string) => void;
  aiLoading: boolean;
  aiError: string | null;
  aiBriefings: AiBriefing[];
  onRunAiAnalysis: (prompt: string) => void;
  liveEvents: LiveEventItem[];
  onSelectLiveEvent: (ev: LiveEventItem) => void;
  watchlist: WatchlistPin[];
  onFlyToPin: (pin: WatchlistPin) => void;
  onRemovePin: (id: string) => void;
  selectedEntity: SelectedEntity | null;
  canExportMcp?: boolean;
  onRequireEnterprise?: (reason: string) => void;
}

const RECON_TOOLS: Array<{ id: ReconToolId; label: string; placeholder: string }> = [
  { id: 'dns', label: 'DNS', placeholder: 'ventusky.com' },
  { id: 'rdap', label: 'WHOIS / RDAP', placeholder: 'noaa.gov' },
  { id: 'ssl', label: 'SSL / crt.sh', placeholder: 'openstreetmap.org' },
  { id: 'ip', label: 'IP / ASN', placeholder: '1.1.1.1 or domain' },
  { id: 'internetdb', label: 'Shodan Ports', placeholder: '1.1.1.1 or host' },
  { id: 'ioc', label: 'Threat IOC', placeholder: 'domain or url' },
  { id: 'email', label: 'SPF / DMARC', placeholder: 'proton.me' },
  { id: 'wayback', label: 'Wayback', placeholder: 'noaa.gov' },
  { id: 'cve', label: 'CVE Search', placeholder: 'CVE-2024-3094 or nginx' },
  { id: 'probe', label: 'Port & HTTP', placeholder: 'ecmwf.int' },
  { id: 'mcp', label: 'MCP Export', placeholder: 'Export active context' },
];

const EVENT_FILTERS: Array<'All' | LiveEventItem['category']> = [
  'All',
  'Seismic',
  'Wildfire',
  'Space / GPS',
  'Subsea / BGP',
  'Geopolitical',
];

const QUICK_AI_PROMPTS = [
  'Correlate active weather hazards with nearby aviation, maritime, and seismic tracks.',
  'Assess Space Weather Kp, GPS jamming corridors, and subsea/BGP infrastructure resilience.',
  'Analyze latest RECON scan posture and highlight exposed ports, CVEs, or email auth gaps.',
];

export default function ReconAiDrawer({
  open,
  activeTab,
  onTabChange,
  onClose,
  reconTool,
  onReconToolChange,
  reconTargetInput,
  onReconTargetInputChange,
  reconResult,
  reconLoading,
  reconError,
  onRunRecon,
  aiPrompt,
  onAiPromptChange,
  aiLoading,
  aiError,
  aiBriefings,
  onRunAiAnalysis,
  liveEvents,
  onSelectLiveEvent,
  watchlist,
  onFlyToPin,
  onRemovePin,
  selectedEntity,
  canExportMcp = true,
  onRequireEnterprise,
}: ReconAiDrawerProps) {
  const [copied, setCopied] = useState(false);
  const [eventFilter, setEventFilter] = useState<'All' | LiveEventItem['category']>('All');

  if (!open) return null;

  const activeToolMeta = RECON_TOOLS.find((t) => t.id === reconTool) ?? RECON_TOOLS[0];
  const filteredEvents =
    eventFilter === 'All' ? liveEvents : liveEvents.filter((e) => e.category === eventFilter);

  const mcpBundle = {
    protocol: 'model-context-protocol/1.0',
    platform: 'Will & Radar Geospatial & Recon Engine',
    exportedAt: new Date().toISOString(),
    tools: [
      { name: 'get_weather_point', description: 'Fetch NWP multi-model forecast & meteogram at lat/lon' },
      { name: 'query_osint_feeds', description: 'Retrieve OpenSky flights, SGP4 sats, Space Weather, Subsea Cables, USGS quakes' },
      { name: 'run_recon_internetdb', description: 'Query Shodan InternetDB open ports, CPEs, and CVEs for IP/host' },
      { name: 'run_recon_ioc', description: 'Check Abuse.ch URLhaus threat reputation for host or URL' },
      { name: 'run_recon_email', description: 'Audit SPF, DMARC, MX, and BIMI DNS records' },
      { name: 'run_recon_wayback', description: 'Query Internet Archive Wayback Machine CDX snapshots' },
      { name: 'run_recon_cve', description: 'Query NIST NVD v2.0 vulnerability advisories' },
    ],
    activeContext: {
      selectedEntity,
      latestRecon: reconResult,
      savedWatchlist: watchlist,
    },
  };

  const handleCopyJson = async (obj: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(obj, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadJson = (obj: unknown, filename: string) => {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside
      aria-label="OSIRIS Reconnaissance, Events, and AI Analyst Drawer"
      className="fixed top-14 right-3 bottom-24 z-30 w-[440px] max-w-[calc(100vw-1.5rem)] hud-surface rounded-xl shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Drawer Tabs */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#142A1F] bg-[#040806]">
        <div className="flex items-center gap-1 bg-[#08120D] p-1 rounded-lg border border-[#142A1F] overflow-x-auto">
          <button
            type="button"
            onClick={() => onTabChange('recon')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'recon'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            Recon
          </button>
          <button
            type="button"
            onClick={() => onTabChange('events')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'events'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            Events ({liveEvents.length})
          </button>
          <button
            type="button"
            onClick={() => onTabChange('ai')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'ai'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI
          </button>
          <button
            type="button"
            onClick={() => onTabChange('watchlist')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'watchlist'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            Pins ({watchlist.length})
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Collapse drawer"
          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#102219] transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Drawer Content */}
      <div className="flex-1 overflow-y-auto thin-scroll p-4 space-y-4">
        {activeTab === 'recon' && (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              {RECON_TOOLS.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onReconToolChange(tool.id)}
                  className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 border ${
                    reconTool === tool.id
                      ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                      : 'bg-[#08120D] border-[#142A1F] text-slate-400 hover:text-white'
                  }`}
                >
                  {tool.label}
                </button>
              ))}
            </div>

            {reconTool === 'mcp' ? (
              <div className="space-y-3">
                <div className="text-xs text-slate-300 leading-relaxed">
                  Export active meteorological context, OSINT entity state, and RECON findings as a Model Context Protocol (MCP) intelligence bundle.
                </div>
                {!canExportMcp ? (
                  <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-amber-300 font-medium">
                      <Lock className="w-3.5 h-3.5" />
                      Command Enterprise Required
                    </div>
                    <p className="text-xs text-amber-100/80">
                      Automated MCP JSON intelligence bundle exports and programmable API keys are included in Command Enterprise.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onRequireEnterprise?.(
                          'Automated MCP Bundle Export requires Command Enterprise.',
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs"
                    >
                      View Enterprise Tier
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyJson(mcpBundle)}
                      className="flex-1 py-2 px-3 rounded-lg bg-[#0D1E16] hover:bg-[#142E22] border border-[#1D402F] text-xs font-medium text-white flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copied JSON' : 'Copy MCP Bundle'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadJson(mcpBundle, 'will-and-radar-mcp-bundle.json')}
                      className="flex-1 py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-medium text-emerald-300 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download JSON
                    </button>
                  </div>
                )}
                <pre className="p-3 rounded-lg bg-[#030605] border border-[#142A1F] font-mono-tabular text-[11px] text-slate-300 overflow-x-auto max-h-[360px]">
                  {JSON.stringify(mcpBundle, null, 2)}
                </pre>
              </div>
            ) : (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (reconTargetInput.trim()) {
                      onRunRecon(reconTool, reconTargetInput.trim());
                    }
                  }}
                  className="flex items-center gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={reconTargetInput}
                      onChange={(e) => onReconTargetInputChange(e.target.value)}
                      placeholder={activeToolMeta.placeholder}
                      className="w-full bg-[#030605] border border-[#1C3B2B] focus:border-emerald-500 rounded-lg pl-8 pr-3 py-2 text-xs font-mono-tabular text-white placeholder:text-slate-500 outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={reconLoading}
                    className="py-2 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                  >
                    {reconLoading ? 'Running...' : 'Run Scan'}
                  </button>
                </form>

                {reconError && (
                  <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-300">
                    {reconError}
                  </div>
                )}

                {!reconResult && !reconLoading && !reconError && (
                  <div className="border border-[#142A1F] rounded-lg p-4 bg-[#040806] text-xs text-slate-400 space-y-2">
                    <div className="font-medium text-slate-200 flex items-center gap-1.5">
                      {reconTool === 'dns' && <Globe className="w-4 h-4 text-emerald-400" />}
                      {reconTool === 'rdap' && <Server className="w-4 h-4 text-emerald-400" />}
                      {reconTool === 'ssl' && <Lock className="w-4 h-4 text-emerald-400" />}
                      {reconTool === 'ip' && <Navigation className="w-4 h-4 text-emerald-400" />}
                      {reconTool === 'internetdb' && <Radar className="w-4 h-4 text-amber-400" />}
                      {reconTool === 'ioc' && <ShieldAlert className="w-4 h-4 text-amber-400" />}
                      {reconTool === 'email' && <Mail className="w-4 h-4 text-emerald-400" />}
                      {reconTool === 'wayback' && <History className="w-4 h-4 text-emerald-400" />}
                      {reconTool === 'cve' && <Shield className="w-4 h-4 text-amber-400" />}
                      {reconTool === 'probe' && <Terminal className="w-4 h-4 text-emerald-400" />}
                      <span>Ready for {activeToolMeta.label} Reconnaissance</span>
                    </div>
                    <p>
                      Executes via SSRF-guarded server proxy against public DNS, RDAP, Shodan InternetDB, Abuse.ch URLhaus, Wayback CDX, crt.sh, and NIST NVD.
                    </p>
                  </div>
                )}

                {reconResult && (
                  <div className="space-y-3">
                    <div className="border border-[#142A1F] rounded-lg p-3 bg-[#040806] space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="text-emerald-300">{reconResult.source}</span>
                        <span className="font-mono-tabular">{reconResult.timestamp.slice(11, 19)} UTC</span>
                      </div>
                      <div className="text-xs font-medium text-white">{reconResult.summary}</div>
                      <div className="flex items-center gap-3 pt-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyJson(reconResult)}
                          className="text-[11px] text-slate-300 hover:text-white flex items-center gap-1"
                        >
                          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          Copy JSON
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onTabChange('ai');
                            onRunAiAnalysis(
                              `Analyze the ${reconResult.tool.toUpperCase()} reconnaissance output for ${reconResult.target} and identify operational or security implications.`,
                            );
                          }}
                          className="text-[11px] text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                        >
                          <Sparkles className="w-3 h-3" />
                          Send to AI Analyst
                        </button>
                      </div>
                    </div>

                    <pre className="p-3 rounded-lg bg-[#030605] border border-[#142A1F] font-mono-tabular text-[11px] text-slate-300 overflow-x-auto max-h-[340px]">
                      {JSON.stringify(reconResult.data, null, 2)}
                    </pre>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {activeTab === 'events' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {EVENT_FILTERS.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setEventFilter(cat)}
                  className={`px-2 py-1 rounded text-[11px] border transition-colors whitespace-nowrap ${
                    eventFilter === cat
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 font-medium'
                      : 'bg-[#08120D] border-[#142A1F] text-slate-400 hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {filteredEvents.length === 0 ? (
              <div className="border border-[#142A1F] rounded-lg p-4 bg-[#040806] text-xs text-slate-400 text-center">
                No streaming alerts matching this filter.
              </div>
            ) : (
              <div className="space-y-2">
                {filteredEvents.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => onSelectLiveEvent(ev)}
                    className="w-full text-left border border-[#142A1F] hover:border-emerald-500/45 rounded-lg p-3 bg-[#040806] hover:bg-[#08120D] transition-colors space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular">
                      <span
                        className={
                          ev.severity === 'critical'
                            ? 'text-rose-400 font-semibold'
                            : ev.severity === 'elevated'
                              ? 'text-amber-400 font-semibold'
                              : 'text-emerald-400'
                        }
                      >
                        {ev.category.toUpperCase()} · {ev.severity.toUpperCase()}
                      </span>
                      <span className="text-slate-500">{ev.timestamp.slice(11, 16)} UTC</span>
                    </div>
                    <div className="text-xs font-medium text-white line-clamp-2">{ev.title}</div>
                    <div className="text-[11px] text-slate-400 flex items-center justify-between">
                      <span className="truncate">{ev.region}</span>
                      <span className="font-mono-tabular text-emerald-400 shrink-0 ml-2">
                        {ev.lat.toFixed(1)}°, {ev.lon.toFixed(1)}°
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'ai' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs text-slate-400">
                Synthesizes active NWP weather, radar, Space Weather, OSINT tracks, and RECON data via Gemini.
              </div>
              <div className="space-y-1.5">
                {QUICK_AI_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      onAiPromptChange(q);
                      onRunAiAnalysis(q);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg border border-[#142A1F] bg-[#060E0A] hover:bg-[#0B1A12] text-xs text-slate-300 hover:text-emerald-200 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (aiPrompt.trim()) onRunAiAnalysis(aiPrompt.trim());
              }}
              className="space-y-2"
            >
              <textarea
                rows={3}
                value={aiPrompt}
                onChange={(e) => onAiPromptChange(e.target.value)}
                placeholder="Ask the analyst to correlate weather, radar, flights, GPS jamming, or RECON telemetry..."
                className="w-full bg-[#030605] border border-[#1C3B2B] focus:border-emerald-500 rounded-lg p-2.5 text-xs text-white placeholder:text-slate-500 outline-none resize-none"
              />
              <button
                type="submit"
                disabled={aiLoading || !aiPrompt.trim()}
                className="w-full py-2 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {aiLoading ? 'Synthesizing Telemetry...' : 'Generate Intelligence Briefing'}
              </button>
            </form>

            {aiError && (
              <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-300">
                {aiError}
              </div>
            )}

            <div className="space-y-3">
              {aiBriefings.map((brief) => (
                <div
                  key={brief.id}
                  className="border border-[#142A1F] rounded-lg p-3.5 bg-[#040806] space-y-2.5 text-xs"
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-medium text-emerald-400">Intelligence Briefing</span>
                    <span className="font-mono-tabular">{brief.timestamp.slice(11, 19)} UTC</span>
                  </div>
                  <div className="text-slate-200 font-medium">{brief.situationSummary}</div>
                  <div className="space-y-1.5 pt-1 border-t border-[#142A1F]">
                    <div className="text-[11px] font-semibold text-slate-300">Atmospheric Correlation</div>
                    <p className="text-slate-400 leading-relaxed">{brief.atmosphericCorrelation}</p>
                  </div>
                  <div className="space-y-1.5 pt-1 border-t border-[#142A1F]">
                    <div className="text-[11px] font-semibold text-slate-300">Threat &amp; OSINT Assessment</div>
                    <p className="text-slate-400 leading-relaxed">{brief.threatAssessment}</p>
                  </div>
                  {brief.recommendedActions.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-[#142A1F]">
                      <div className="text-[11px] font-semibold text-slate-300">Recommended Checks</div>
                      <ul className="list-disc list-inside text-slate-400 space-y-0.5">
                        {brief.recommendedActions.map((act, idx) => (
                          <li key={idx}>{act}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="text-[11px] text-slate-500 pt-1">{brief.confidenceNote}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'watchlist' && (
          <div className="space-y-2.5">
            {watchlist.length === 0 ? (
              <div className="border border-[#142A1F] rounded-lg p-4 bg-[#040806] text-xs text-slate-400 text-center">
                No pinned locations yet. Click any coordinate or OSINT entity on the globe/map and press the bookmark icon to save it here.
              </div>
            ) : (
              watchlist.map((pin) => (
                <div
                  key={pin.id}
                  className="border border-[#142A1F] rounded-lg p-3 bg-[#040806] flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => onFlyToPin(pin)}
                    className="text-left min-w-0 flex-1 group"
                  >
                    <div className="text-xs font-medium text-white group-hover:text-emerald-300 truncate">
                      {pin.label}
                    </div>
                    <div className="text-[11px] font-mono-tabular text-slate-400 mt-0.5">
                      {pin.lat.toFixed(2)}°, {pin.lon.toFixed(2)}° · {pin.kind}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemovePin(pin.id)}
                    aria-label="Remove pin"
                    className="p-1.5 rounded-md text-slate-500 hover:text-rose-400 hover:bg-[#102219] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
