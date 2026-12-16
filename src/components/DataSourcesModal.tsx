import { Info, X } from 'lucide-react';
import { VENTUSKY_DATA_SOURCES } from '../data/ventuskyCatalog.ts';
import type { FeedMeta, OsintBundle, RadarResponse, WeatherGridResponse } from '../types/platform.ts';

interface DataSourcesModalProps {
  open: boolean;
  onClose: () => void;
  weatherGrid: WeatherGridResponse | null;
  radar: RadarResponse | null;
  osint: OsintBundle | null;
}

function StatusLabel({ meta }: { meta?: FeedMeta }) {
  if (!meta) return <span className="text-slate-500">Pending</span>;
  const isLive = meta.status === 'live';
  return (
    <span className={`font-mono-tabular text-[11px] ${isLive ? 'text-emerald-400' : 'text-amber-400'}`}>
      {isLive ? '● Live' : '▲ Cached'} · {meta.count.toLocaleString()} pts
    </span>
  );
}

export default function DataSourcesModal({
  open,
  onClose,
  weatherGrid,
  radar,
  osint,
}: DataSourcesModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ventusky and OSIRIS Data Sources"
        className="hud-surface-elevated rounded-xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#142A1F]">
          <div className="flex items-center gap-2.5">
            <Info className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                Meteorological, Space &amp; OSINT Data Sources
              </h2>
              <p className="text-xs text-slate-400">
                Ventusky NWP, satellite, and radar provider architecture combined with OSIRIS live intelligence &amp; RECON engines
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close data sources modal"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#102219] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto thin-scroll space-y-6 text-sm">
          {/* Active Session Telemetry Provenance */}
          <section className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-emerald-300">
              01. Active Feed Telemetry Status
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="border border-[#142A1F] rounded-lg p-3 bg-[#060E0A] flex items-center justify-between">
                <div>
                  <div className="font-medium text-white">NWP Atmospheric Grid ({weatherGrid?.resolvedModel || 'Auto'})</div>
                  <div className="text-slate-400 mt-0.5">{weatherGrid?.meta.provider || 'Open-Meteo'}</div>
                </div>
                <StatusLabel meta={weatherGrid?.meta} />
              </div>
              <div className="border border-[#142A1F] rounded-lg p-3 bg-[#060E0A] flex items-center justify-between">
                <div>
                  <div className="font-medium text-white">Global Radar Composite</div>
                  <div className="text-slate-400 mt-0.5">{radar?.meta.provider || 'RainViewer / EUMETSAT'}</div>
                </div>
                <StatusLabel meta={radar?.meta} />
              </div>
              {osint && (
                <>
                  <div className="border border-[#142A1F] rounded-lg p-3 bg-[#060E0A] flex items-center justify-between">
                    <div>
                      <div className="font-medium text-white">Aviation ADS-B Stream</div>
                      <div className="text-slate-400 mt-0.5">{osint.flights.meta.provider}</div>
                    </div>
                    <StatusLabel meta={osint.flights.meta} />
                  </div>
                  <div className="border border-[#142A1F] rounded-lg p-3 bg-[#060E0A] flex items-center justify-between">
                    <div>
                      <div className="font-medium text-white">Orbital SGP4 Satellites</div>
                      <div className="text-slate-400 mt-0.5">{osint.satellites.meta.provider}</div>
                    </div>
                    <StatusLabel meta={osint.satellites.meta} />
                  </div>
                  <div className="border border-[#142A1F] rounded-lg p-3 bg-[#060E0A] flex items-center justify-between">
                    <div>
                      <div className="font-medium text-white">Seismic &amp; Wildfire Hazards</div>
                      <div className="text-slate-400 mt-0.5">USGS M2.5+ &amp; NASA EONET / FIRMS</div>
                    </div>
                    <StatusLabel meta={osint.earthquakes.meta} />
                  </div>
                  <div className="border border-[#142A1F] rounded-lg p-3 bg-[#060E0A] flex items-center justify-between">
                    <div>
                      <div className="font-medium text-white">NOAA Space Weather &amp; GNSS</div>
                      <div className="text-slate-400 mt-0.5">
                        Kp {osint.spaceweather.telemetry.kpIndex} · {osint.spaceweather.telemetry.solarWindKms} km/s
                      </div>
                    </div>
                    <StatusLabel meta={osint.spaceweather.meta} />
                  </div>
                  <div className="border border-[#142A1F] rounded-lg p-3 bg-[#060E0A] flex items-center justify-between">
                    <div>
                      <div className="font-medium text-white">Subsea Fiber Cables &amp; BGP Watch</div>
                      <div className="text-slate-400 mt-0.5">{osint.cables.meta.provider}</div>
                    </div>
                    <StatusLabel meta={osint.cables.meta} />
                  </div>
                  <div className="border border-[#142A1F] rounded-lg p-3 bg-[#060E0A] flex items-center justify-between">
                    <div>
                      <div className="font-medium text-white">RECON &amp; Archive Intelligence</div>
                      <div className="text-slate-400 mt-0.5">Shodan InternetDB · URLhaus · Wayback · NVD</div>
                    </div>
                    <span className="font-mono-tabular text-[11px] text-emerald-400">● Live Proxy</span>
                  </div>
                </>
              )}
            </div>
          </section>

          {/* Main Meteorological & Satellite Imagery Providers */}
          <section className="space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-white">
              02. Satellite Imagery, OpenStreetMap &amp; Meteorological Providers
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {VENTUSKY_DATA_SOURCES.mainProviders.map((p) => (
                <div key={p.name} className="border border-[#142A1F] rounded-lg p-3.5 bg-[#040806]">
                  <div className="font-semibold text-emerald-300">{p.name}</div>
                  <div className="text-slate-200 mt-0.5">{p.full}</div>
                  <div className="text-slate-400 mt-1">{p.scope}</div>
                </div>
              ))}
              <div className="border border-[#142A1F] rounded-lg p-3.5 bg-[#040806]">
                <div className="font-semibold text-amber-300">Esri World Imagery &amp; Shaded Relief</div>
                <div className="text-slate-200 mt-0.5">Maxar / Earthstar Geographics High-Res Satellite</div>
                <div className="text-slate-400 mt-1">Sub-meter to regional satellite photos + global terrain bump relief</div>
              </div>
              <div className="border border-[#142A1F] rounded-lg p-3.5 bg-[#040806]">
                <div className="font-semibold text-amber-300">NASA GIBS (EOSDIS)</div>
                <div className="text-slate-200 mt-0.5">VIIRS SNPP True Color, Blue Marble NG, Black Marble &amp; MODIS IR</div>
                <div className="text-slate-400 mt-1">Daily global orbital satellite photography, night lights, and infrared cloud tops</div>
              </div>
              <div className="border border-[#142A1F] rounded-lg p-3.5 bg-[#040806]">
                <div className="font-semibold text-emerald-300">OpenStreetMap &amp; OpenTopoMap</div>
                <div className="text-slate-200 mt-0.5">OpenStreetMap Contributors · SRTM Elevation Contours</div>
                <div className="text-slate-400 mt-1">Global road, city, rail, waterway, and topographic relief tiles</div>
              </div>
              <div className="border border-[#142A1F] rounded-lg p-3.5 bg-[#040806]">
                <div className="font-semibold text-amber-300">CARTO &amp; NOAA SWPC / OSIRIS</div>
                <div className="text-slate-200 mt-0.5">CARTO Dark Matter / Labels · Planetary Kp, GNSS &amp; Subsea Fiber</div>
                <div className="text-slate-400 mt-1">Place labels, stealth basemap, aurora oval, and routing outage overlays</div>
              </div>
            </div>
          </section>

          {/* NWP Models */}
          <section className="space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-white">
              03. Numerical Weather Prediction (NWP) Models
            </h3>
            <div className="border border-[#142A1F] rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#060E0A] text-slate-400 border-b border-[#142A1F]">
                  <tr>
                    <th className="py-2 px-3 font-medium">Agency / Provider</th>
                    <th className="py-2 px-3 font-medium">Models Integrated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#142A1F]">
                  {VENTUSKY_DATA_SOURCES.nwpModels.map((row) => (
                    <tr key={row.provider} className="hover:bg-[#08120D]">
                      <td className="py-2 px-3 text-slate-200 font-medium">{row.provider}</td>
                      <td className="py-2 px-3 text-emerald-300 font-mono-tabular">{row.models}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Satellite & Radar Networks */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="space-y-2.5">
              <h3 className="font-display text-sm font-semibold text-white">
                04. Satellite GeoColor &amp; IR Layers
              </h3>
              <div className="space-y-2 text-xs">
                {VENTUSKY_DATA_SOURCES.satelliteLayers.map((s) => (
                  <div key={s.satellite} className="border border-[#142A1F] rounded-lg p-3 bg-[#040806]">
                    <div className="font-semibold text-white">{s.satellite}</div>
                    <div className="text-emerald-400/90 mt-0.5">{s.agency}</div>
                    <div className="text-slate-400 mt-0.5">{s.coverage}</div>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2.5">
              <h3 className="font-display text-sm font-semibold text-white">
                05. Country &amp; Global Radar Composites
              </h3>
              <div className="border border-[#142A1F] rounded-lg divide-y divide-[#142A1F] text-xs bg-[#040806]">
                {VENTUSKY_DATA_SOURCES.radarNetworks.map((r) => (
                  <div key={r.region} className="px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-slate-300">{r.region}</span>
                    <span className="font-mono-tabular text-slate-400 text-right">{r.providers}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
