import { useEffect, useState } from 'react';
import {
  Activity,
  Bookmark,
  Cable,
  Camera,
  Compass,
  ExternalLink,
  Flame,
  GitCompare,
  Lock,
  Navigation,
  Plane,
  Radio,
  Satellite,
  ShieldAlert,
  Sparkles,
  Waves,
  X,
} from 'lucide-react';
import { NWP_MODELS } from '../data/ventuskyCatalog.ts';
import type {
  AltitudeLevel,
  NwpModelId,
  SelectedEntity,
  UnitPreferences,
  WeatherPointProbe,
} from '../types/platform.ts';
import { formatPressure, formatTemp, formatWind } from '../utils/weatherMath.ts';

interface LocationProbeCardProps {
  entity: SelectedEntity;
  units: UnitPreferences;
  altitude: AltitudeLevel;
  isPinned: boolean;
  onClose: () => void;
  onFlyTo: (lat: number, lon: number, zoom?: number) => void;
  onTogglePin: () => void;
  onAskAi: (entity: SelectedEntity) => void;
  onRunReconTarget: (target: string) => void;
  canCompareModels?: boolean;
  onRequirePro?: (reason: string) => void;
}

export default function LocationProbeCard({
  entity,
  units,
  altitude,
  isPinned,
  onClose,
  onFlyTo,
  onTogglePin,
  onAskAi,
  onRunReconTarget,
  canCompareModels = true,
  onRequirePro,
}: LocationProbeCardProps) {
  const [hoverHourIdx, setHoverHourIdx] = useState<number | null>(null);
  const [cctvImgFailed, setCctvImgFailed] = useState(false);

  // Dual NWP Model Side-by-Side Comparison State
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareModelId, setCompareModelId] = useState<NwpModelId>('gfs');
  const [compareProbe, setCompareProbe] = useState<WeatherPointProbe | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);

  useEffect(() => {
    setCctvImgFailed(false);
    setCompareProbe(null);
  }, [entity.id]);

  useEffect(() => {
    if (!compareOpen || entity.kind !== 'weather_point') return;
    let cancelled = false;
    setCompareLoading(true);
    fetch(
      `/api/weather/point?lat=${entity.lat.toFixed(3)}&lon=${entity.lon.toFixed(3)}&model=${encodeURIComponent(compareModelId)}&alt=${encodeURIComponent(altitude)}`,
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data: WeatherPointProbe | null) => {
        if (!cancelled && data?.kind === 'weather_point') {
          setCompareProbe(data);
        }
      })
      .catch(() => {
        // ignore transient error
      })
      .finally(() => {
        if (!cancelled) setCompareLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [compareOpen, compareModelId, entity, altitude]);

  const lat = entity.lat;
  const lon = entity.lon;

  return (
    <aside
      aria-label="Entity and Weather Inspector"
      className="hud-surface rounded-xl shadow-2xl w-[380px] max-w-[calc(100vw-2rem)] max-h-[64vh] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-[#142A1F]">
        <div className="min-w-0">
          <div className="text-[11px] font-mono-tabular text-emerald-400 flex items-center gap-1.5">
            {entity.kind === 'weather_point' && <Compass className="w-3.5 h-3.5 shrink-0" />}
            {entity.kind === 'flight' && <Plane className="w-3.5 h-3.5 shrink-0 text-emerald-400" />}
            {entity.kind === 'satellite' && <Satellite className="w-3.5 h-3.5 shrink-0 text-purple-400" />}
            {entity.kind === 'maritime' && <Waves className="w-3.5 h-3.5 shrink-0 text-teal-400" />}
            {entity.kind === 'earthquake' && <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-400" />}
            {entity.kind === 'wildfire' && <Flame className="w-3.5 h-3.5 shrink-0 text-red-400" />}
            {entity.kind === 'cctv' && <Camera className="w-3.5 h-3.5 shrink-0 text-emerald-400" />}
            {entity.kind === 'news' && <Radio className="w-3.5 h-3.5 shrink-0 text-rose-400" />}
            {entity.kind === 'spaceweather' && <Activity className="w-3.5 h-3.5 shrink-0 text-amber-400" />}
            {entity.kind === 'cables' && <Cable className="w-3.5 h-3.5 shrink-0 text-emerald-400" />}
            <span className="truncate">
              {lat.toFixed(3)}°, {lon.toFixed(3)}°
            </span>
          </div>
          <h3 className="font-display text-sm font-semibold text-white truncate mt-0.5">
            {entity.kind === 'weather_point'
              ? entity.label
              : entity.kind === 'flight'
                ? `${entity.callsign} (${entity.icao24})`
                : entity.kind === 'satellite'
                  ? entity.name
                  : entity.kind === 'maritime'
                    ? entity.name
                    : entity.kind === 'earthquake'
                      ? `M${entity.magnitude} · ${entity.place}`
                      : entity.kind === 'wildfire'
                        ? entity.title
                        : entity.kind === 'cctv'
                          ? entity.name
                          : entity.kind === 'spaceweather'
                            ? entity.name
                            : entity.title}
          </h3>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onTogglePin}
            title={isPinned ? 'Remove from Watchlist' : 'Pin to Watchlist'}
            className={`p-1.5 rounded-md transition-colors ${
              isPinned
                ? 'text-amber-400 bg-amber-500/10 hover:bg-amber-500/20'
                : 'text-slate-400 hover:text-white hover:bg-[#102219]'
            }`}
          >
            <Bookmark className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#102219] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-4 overflow-y-auto thin-scroll space-y-3.5 text-xs">
        {entity.kind === 'weather_point' && (() => {
          const idx = hoverHourIdx ?? 0;
          const activeHour = entity.hourly[idx];
          const compareHour = compareOpen && compareProbe ? compareProbe.hourly[idx] : undefined;

          const baseTemps = entity.hourly.slice(0, 24).map((h) => h.tempC);
          const compTemps = compareOpen && compareProbe ? compareProbe.hourly.slice(0, 24).map((h) => h.tempC) : [];
          const allTemps = [...baseTemps, ...compTemps];
          const minT = Math.min(...allTemps);
          const maxT = Math.max(...allTemps);
          const spanT = Math.max(2, maxT - minT);

          const polyPts = entity.hourly
            .slice(0, 24)
            .map((h, i) => {
              const x = (i / 23) * 324;
              const y = 58 - ((h.tempC - minT) / spanT) * 44;
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ');

          const comparePolyPts =
            compareOpen && compareProbe
              ? compareProbe.hourly
                  .slice(0, 24)
                  .map((h, i) => {
                    const x = (i / 23) * 324;
                    const y = 58 - ((h.tempC - minT) / spanT) * 44;
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  })
                  .join(' ')
              : '';

          return (
            <>
              <div className="text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-emerald-300 font-medium">{entity.resolvedModel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{entity.altitude}</span>
                  {typeof entity.elevationM === 'number' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{Math.round(entity.elevationM)}m</span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!canCompareModels) {
                      onRequirePro?.(
                        'Dual NWP Model Side-by-Side Comparison requires Operator Pro.',
                      );
                      return;
                    }
                    setCompareOpen((v) => !v);
                  }}
                  className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1 transition-colors whitespace-nowrap ${
                    compareOpen
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-[#08120D] border-[#142A1F] text-slate-300 hover:text-emerald-300'
                  }`}
                >
                  {!canCompareModels ? (
                    <Lock className="w-3 h-3 text-amber-400" />
                  ) : (
                    <GitCompare className="w-3 h-3" />
                  )}
                  {compareOpen ? 'Hide Compare' : 'Compare Model'}
                </button>
              </div>

              {compareOpen && (
                <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-amber-300 font-medium whitespace-nowrap">
                      Model B Overlay
                    </span>
                    <select
                      value={compareModelId}
                      onChange={(e) => setCompareModelId(e.target.value as NwpModelId)}
                      aria-label="Comparison NWP model"
                      className="bg-[#040806] border border-[#1C3B2B] rounded px-2 py-1 text-[11px] text-slate-100 outline-none max-w-[200px]"
                    >
                      {NWP_MODELS.filter((m) => m.id !== 'auto').map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.agency})
                        </option>
                      ))}
                    </select>
                  </div>
                  {compareLoading && (
                    <div className="text-[11px] text-slate-400">Sampling Model B forecast...</div>
                  )}
                  {compareHour && activeHour && !compareLoading && (
                    <div className="grid grid-cols-3 gap-1.5 font-mono-tabular text-[11px]">
                      <div className="bg-[#040806] rounded p-1.5 border border-[#142A1F]">
                        <div className="text-[10px] text-slate-400">Δ Temp</div>
                        <div className="text-amber-300 font-semibold">
                          {(compareHour.tempC - activeHour.tempC >= 0 ? '+' : '') +
                            (compareHour.tempC - activeHour.tempC).toFixed(1)}
                          °C
                        </div>
                      </div>
                      <div className="bg-[#040806] rounded p-1.5 border border-[#142A1F]">
                        <div className="text-[10px] text-slate-400">Δ Wind</div>
                        <div className="text-amber-300 font-semibold">
                          {(compareHour.windKmh - activeHour.windKmh >= 0 ? '+' : '') +
                            Math.round(compareHour.windKmh - activeHour.windKmh)}{' '}
                          km/h
                        </div>
                      </div>
                      <div className="bg-[#040806] rounded p-1.5 border border-[#142A1F]">
                        <div className="text-[10px] text-slate-400">Δ Precip</div>
                        <div className="text-amber-300 font-semibold">
                          {(compareHour.precipMm - activeHour.precipMm >= 0 ? '+' : '') +
                            (compareHour.precipMm - activeHour.precipMm).toFixed(1)}{' '}
                          mm
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeHour && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                    <div className="text-[11px] text-slate-400">Temperature</div>
                    <div className="font-mono-tabular text-base font-semibold text-white mt-0.5">
                      {formatTemp(activeHour.tempC, units)}
                    </div>
                    <div className="font-mono-tabular text-[11px] text-slate-400">
                      Feels {formatTemp(activeHour.feelsLikeC, units)}
                    </div>
                  </div>
                  <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                    <div className="text-[11px] text-slate-400">Wind / Gust</div>
                    <div className="font-mono-tabular text-base font-semibold text-emerald-300 mt-0.5">
                      {formatWind(activeHour.windKmh, units)}
                    </div>
                    <div className="font-mono-tabular text-[11px] text-slate-400">
                      Gust {formatWind(activeHour.gustKmh, units)} · {activeHour.windDirDeg}°
                    </div>
                  </div>
                  <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                    <div className="text-[11px] text-slate-400">Pressure / Rain</div>
                    <div className="font-mono-tabular text-sm font-semibold text-white mt-0.5">
                      {formatPressure(activeHour.pressureHpa, units)}
                    </div>
                    <div className="font-mono-tabular text-[11px] text-amber-300">
                      {activeHour.precipMm.toFixed(1)} mm · {activeHour.precipProb}%
                    </div>
                  </div>
                </div>
              )}

              {/* 24-Hour Interactive Dual-Curve Meteogram */}
              <div className="border border-[#142A1F] rounded-lg p-2.5 bg-[#030605]">
                <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
                  <span className="flex items-center gap-2">
                    <span>24h Meteogram</span>
                    {compareOpen && compareProbe && (
                      <span className="text-[10px] font-mono-tabular text-amber-300">
                        ● A vs B
                      </span>
                    )}
                  </span>
                  <span className="font-mono-tabular text-emerald-300">
                    {activeHour ? activeHour.time.slice(11, 16) : ''}
                  </span>
                </div>
                <svg
                  viewBox="0 0 324 72"
                  className="w-full h-20 overflow-visible cursor-crosshair"
                  onMouseLeave={() => setHoverHourIdx(null)}
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    setHoverHourIdx(Math.min(23, Math.round(rel * 23)));
                  }}
                >
                  {entity.hourly.slice(0, 24).map((h, i) => {
                    const barH = Math.min(24, h.precipMm * 4);
                    return (
                      <rect
                        key={h.time}
                        x={(i / 23) * 324 - 3}
                        y={68 - barH}
                        width={6}
                        height={barH}
                        fill="rgba(16, 185, 129, 0.28)"
                        rx={1}
                      />
                    );
                  })}
                  <polyline fill="none" stroke="#10B981" strokeWidth="2" points={polyPts} />
                  {comparePolyPts && (
                    <polyline
                      fill="none"
                      stroke="#F59E0B"
                      strokeWidth="1.8"
                      strokeDasharray="4 2"
                      points={comparePolyPts}
                    />
                  )}
                  {hoverHourIdx !== null && entity.hourly[hoverHourIdx] && (
                    <line
                      x1={(hoverHourIdx / 23) * 324}
                      y1={4}
                      x2={(hoverHourIdx / 23) * 324}
                      y2={68}
                      stroke="#F59E0B"
                      strokeWidth="1"
                      strokeDasharray="3 2"
                    />
                  )}
                </svg>
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono-tabular mt-1">
                  <span>CAPE: {activeHour?.capeJkg ?? 0} J/kg</span>
                  <span>Humidity: {activeHour?.humidityPct ?? 0}%</span>
                  <span>AQI: {activeHour?.aqi ?? 0}</span>
                </div>
              </div>
            </>
          );
        })()}

        {entity.kind === 'flight' && (
          <div className="space-y-2">
            <div className="text-slate-400 flex items-center gap-2">
              <span>{entity.originCountry}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{entity.category} Aviation</span>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono-tabular">
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                <div className="text-[11px] text-slate-400">Baro Altitude</div>
                <div className="text-sm font-semibold text-white mt-0.5">
                  {entity.altitudeM.toLocaleString()} m
                </div>
              </div>
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                <div className="text-[11px] text-slate-400">Ground Speed</div>
                <div className="text-sm font-semibold text-emerald-400 mt-0.5">
                  {Math.round(entity.velocityMs * 1.94384)} kt
                </div>
              </div>
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                <div className="text-[11px] text-slate-400">Track Heading</div>
                <div className="text-sm font-semibold text-white mt-0.5">{entity.headingDeg}°</div>
              </div>
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                <div className="text-[11px] text-slate-400">Vertical Rate</div>
                <div className="text-sm font-semibold text-white mt-0.5">
                  {entity.verticalRate.toFixed(1)} m/s
                </div>
              </div>
            </div>
          </div>
        )}

        {entity.kind === 'satellite' && (
          <div className="space-y-2">
            <div className="text-slate-400 flex items-center gap-2">
              <span>NORAD #{entity.noradId}</span>
              <span aria-hidden="true">·</span>
              <span>{entity.constellation}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono-tabular">
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2">
                <div className="text-[11px] text-slate-400">Altitude</div>
                <div className="text-sm font-semibold text-purple-300 mt-0.5">{entity.altitudeKm} km</div>
              </div>
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2">
                <div className="text-[11px] text-slate-400">Velocity</div>
                <div className="text-sm font-semibold text-white mt-0.5">{entity.velocityKms} km/s</div>
              </div>
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2">
                <div className="text-[11px] text-slate-400">Inclination</div>
                <div className="text-sm font-semibold text-white mt-0.5">{entity.inclinationDeg}°</div>
              </div>
            </div>
            <div className="text-[11px] text-slate-400">
              Propagated in real time via SGP4 orbital elements; orbital ground arc rendered on canvas.
            </div>
          </div>
        )}

        {entity.kind === 'maritime' && (
          <div className="space-y-2">
            <div className="text-slate-400 flex items-center gap-2">
              <span>MMSI {entity.mmsi}</span>
              <span aria-hidden="true">·</span>
              <span>{entity.vesselType}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono-tabular">
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                <div className="text-[11px] text-slate-400">Chokepoint</div>
                <div className="text-xs font-medium text-teal-300 mt-0.5">{entity.chokepoint}</div>
              </div>
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                <div className="text-[11px] text-slate-400">Speed / Heading</div>
                <div className="text-xs font-medium text-white mt-0.5">
                  {entity.speedKnots} kn · {entity.headingDeg}°
                </div>
              </div>
            </div>
            <div className="text-slate-300">
              Destination: <span className="font-mono-tabular text-white">{entity.destination}</span> · {entity.status}
            </div>
          </div>
        )}

        {entity.kind === 'earthquake' && (
          <div className="space-y-2">
            <div className="text-slate-400 flex items-center gap-2">
              <span className="font-mono-tabular text-amber-400 font-semibold">Magnitude {entity.magnitude}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">Depth {entity.depthKm} km</span>
              {entity.tsunami && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-rose-400 font-semibold">Tsunami Advisory</span>
                </>
              )}
            </div>
            <div className="text-[11px] font-mono-tabular text-slate-400">
              Origin Time: {new Date(entity.time).toUTCString()}
            </div>
            <a
              href={entity.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 transition-colors"
            >
              View USGS Event Detail <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {entity.kind === 'wildfire' && (
          <div className="space-y-2">
            <div className="text-slate-400 flex items-center gap-2">
              <span>{entity.source}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">Confidence: {entity.confidence}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono-tabular">
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                <div className="text-[11px] text-slate-400">Radiative Power</div>
                <div className="text-sm font-semibold text-red-400 mt-0.5">{entity.frpMw} MW</div>
              </div>
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                <div className="text-[11px] text-slate-400">Brightness Temp</div>
                <div className="text-sm font-semibold text-white mt-0.5">{entity.brightnessK} K</div>
              </div>
            </div>
          </div>
        )}

        {entity.kind === 'cctv' && (
          <div className="space-y-2.5">
            <div className="text-slate-400 flex items-center gap-2">
              <span>{entity.city}, {entity.country}</span>
              <span aria-hidden="true">·</span>
              <span>{entity.provider}</span>
            </div>
            <div className="relative rounded-lg overflow-hidden border border-[#142A1F] bg-[#030605] aspect-video flex items-center justify-center">
              {entity.imageUrl && !cctvImgFailed ? (
                <img
                  src={entity.imageUrl}
                  alt={`${entity.city} public traffic camera`}
                  referrerPolicy="no-referrer"
                  onError={() => setCctvImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="p-4 text-center space-y-1.5">
                  <Camera className="w-6 h-6 text-emerald-400 mx-auto" />
                  <div className="text-xs font-medium text-slate-200">{entity.provider} Corridor Feed</div>
                  <div className="text-[11px] font-mono-tabular text-slate-400">
                    {entity.viewDirection} · {entity.status} Telemetry Node
                  </div>
                </div>
              )}
              <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/80 text-[10px] font-mono-tabular text-emerald-300">
                {entity.viewDirection} · {entity.status}
              </div>
            </div>
          </div>
        )}

        {entity.kind === 'news' && (
          <div className="space-y-2">
            <div className="text-slate-400 flex items-center gap-2">
              <span>{entity.category}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize text-amber-400">{entity.severity}</span>
              <span aria-hidden="true">·</span>
              <span>{entity.source}</span>
            </div>
            <p className="text-slate-300 leading-relaxed">{entity.summary}</p>
            {entity.url && (
              <div className="flex items-center gap-3 pt-1">
                <a
                  href={entity.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                >
                  Source Report <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      onRunReconTarget(new URL(entity.url!).hostname);
                    } catch {
                      // ignore invalid URL
                    }
                  }}
                  className="text-amber-300 hover:text-amber-200 underline underline-offset-2"
                >
                  Recon Source Host
                </button>
              </div>
            )}
          </div>
        )}

        {entity.kind === 'spaceweather' && (
          <div className="space-y-2">
            <div className="text-slate-400 flex items-center gap-2">
              <span className="text-amber-400 font-medium">{entity.severity}</span>
              <span aria-hidden="true">·</span>
              <span>{entity.region}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono-tabular">
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                <div className="text-[11px] text-slate-400">Affected Band</div>
                <div className="text-xs font-semibold text-amber-300 mt-0.5">{entity.band}</div>
              </div>
              <div className="bg-[#08120D] border border-[#142A1F] rounded-lg p-2.5">
                <div className="text-[11px] text-slate-400">Zone Radius</div>
                <div className="text-xs font-semibold text-white mt-0.5">{entity.radiusKm} km</div>
              </div>
            </div>
            <p className="text-slate-300 leading-relaxed">{entity.summary}</p>
            <div className="text-[11px] text-slate-500">Source: {entity.source}</div>
          </div>
        )}

        {entity.kind === 'cables' && (
          <div className="space-y-2">
            <div className="text-slate-400 flex items-center gap-2">
              <span className="text-amber-400 font-medium">{entity.severity}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-emerald-300">{entity.asn}</span>
            </div>
            <div className="text-[11px] text-slate-400">
              {entity.region} · {entity.provider}
            </div>
            <p className="text-slate-300 leading-relaxed">{entity.summary}</p>
            <div className="text-[11px] font-mono-tabular text-slate-500">
              Detected: {new Date(entity.detectedAt).toUTCString()}
            </div>
          </div>
        )}

        {/* Action Footer */}
        <div className="pt-2 border-t border-[#142A1F] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onFlyTo(lat, lon, 4.5)}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#0B1711] hover:bg-[#12261C] border border-[#183426] text-slate-100 font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Navigation className="w-3.5 h-3.5 text-emerald-400" />
            Center View
          </button>
          <button
            type="button"
            onClick={() => onAskAi(entity)}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Analyze with AI
          </button>
        </div>
      </div>
    </aside>
  );
}
