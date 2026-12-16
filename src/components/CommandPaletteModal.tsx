import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Compass,
  CreditCard,
  Globe,
  Layers,
  Map as MapIcon,
  Search,
  Sliders,
  X,
} from 'lucide-react';
import { BASEMAP_PROVIDERS, WEATHER_LAYERS } from '../data/ventuskyCatalog.ts';
import type {
  BasemapProviderId,
  ViewMode,
  WeatherLayerId,
} from '../types/platform.ts';
import type { SettingsTabId } from './AdvancedSettingsModal.tsx';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint: string;
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  viewMode: ViewMode;
  onSetViewMode: (v: ViewMode) => void;
  onFlyTo: (lat: number, lon: number, label: string, zoom?: number) => void;
  onSetLayer: (layer: WeatherLayerId) => void;
  onSetBasemap: (basemap: BasemapProviderId) => void;
  onOpenSettings: (tab: SettingsTabId) => void;
  onOpenBilling: () => void;
  onSummonArthur: () => void;
}

const SECTOR_PRESETS = [
  { label: 'Zurich / Alpine ICON-CH', lat: 47.37, lon: 8.54 },
  { label: 'Reykjavik / North Atlantic', lat: 64.14, lon: -21.94 },
  { label: 'Tokyo / Himawari Pacific', lat: 35.68, lon: 139.77 },
  { label: 'Strait of Hormuz / Chokepoint', lat: 26.56, lon: 56.25 },
  { label: 'New York / North Atlantic Jet', lat: 40.71, lon: -74.01 },
  { label: 'Baltic GNSS Jamming Corridor', lat: 57.6, lon: 20.5 },
  { label: 'Panama Canal / Maritime Hub', lat: 9.08, lon: -79.68 },
  { label: 'Taiwan Strait / West Pacific', lat: 24.3, lon: 119.5 },
];

export default function CommandPaletteModal({
  open,
  onClose,
  viewMode,
  onSetViewMode,
  onFlyTo,
  onSetLayer,
  onSetBasemap,
  onOpenSettings,
  onOpenBilling,
  onSummonArthur,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      window.setTimeout(() => inputRef.current?.focus(), 25);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      {
        id: 'act-arthur',
        group: 'Arthur Jarvis',
        label: 'Summon Arthur Console',
        hint: 'Shortcut: J',
        icon: <Bot className="w-3.5 h-3.5 text-emerald-400" />,
        run: onSummonArthur,
      },
      {
        id: 'act-view',
        group: 'Viewport',
        label: viewMode === '3d' ? 'Switch to 2D Tactical Map' : 'Switch to 3D Satellite Globe',
        hint: 'Toggle 2D / 3D',
        icon: viewMode === '3d' ? <MapIcon className="w-3.5 h-3.5 text-emerald-400" /> : <Globe className="w-3.5 h-3.5 text-emerald-400" />,
        run: () => onSetViewMode(viewMode === '3d' ? '2d' : '3d'),
      },
      {
        id: 'act-settings',
        group: 'Configuration',
        label: 'Open Advanced Settings',
        hint: 'Shortcut: ,',
        icon: <Sliders className="w-3.5 h-3.5 text-slate-300" />,
        run: () => onOpenSettings('atmosphere'),
      },
      {
        id: 'act-plan',
        group: 'Billing',
        label: 'Open Unified Billing, Plans & API Keys',
        hint: 'Checkout & Invoices',
        icon: <CreditCard className="w-3.5 h-3.5 text-amber-400" />,
        run: onOpenBilling,
      },
    ];

    for (const sec of SECTOR_PRESETS) {
      list.push({
        id: `sec-${sec.label}`,
        group: 'Fly To Sector',
        label: sec.label,
        hint: `${sec.lat.toFixed(1)}°, ${sec.lon.toFixed(1)}°`,
        icon: <Compass className="w-3.5 h-3.5 text-emerald-400" />,
        run: () => onFlyTo(sec.lat, sec.lon, sec.label, 4.6),
      });
    }

    for (const l of WEATHER_LAYERS) {
      list.push({
        id: `layer-${l.id}`,
        group: 'Weather Layer',
        label: l.label,
        hint: l.unitLabel,
        icon: <Layers className="w-3.5 h-3.5 text-emerald-400" />,
        run: () => onSetLayer(l.id),
      });
    }

    for (const bp of BASEMAP_PROVIDERS) {
      list.push({
        id: `base-${bp.id}`,
        group: 'Basemap Imagery',
        label: bp.name,
        hint: bp.kind,
        icon: <Globe className="w-3.5 h-3.5 text-amber-300" />,
        run: () => onSetBasemap(bp.id),
      });
    }

    return list;
  }, [viewMode, onSetViewMode, onFlyTo, onSetLayer, onSetBasemap, onOpenSettings, onOpenBilling, onSummonArthur]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 14);
    return items
      .filter((it) => `${it.group} ${it.label} ${it.hint}`.toLowerCase().includes(q))
      .slice(0, 14);
  }, [items, query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-20 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="hud-surface-elevated rounded-xl w-full max-w-xl overflow-hidden shadow-2xl"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#142A1F]">
          <Search className="w-4 h-4 text-emerald-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filtered[0]) {
                filtered[0].run();
                onClose();
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder="Jump to sector, switch weather layer, change basemap, or summon Arthur..."
            className="flex-1 bg-transparent text-xs text-white placeholder:text-slate-500 outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto thin-scroll divide-y divide-[#0E1E16]">
          {filtered.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 text-center">No matching commands.</div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.run();
                  onClose();
                }}
                className="w-full px-4 py-2.5 text-left hover:bg-[#0B1A12] transition-colors flex items-center justify-between gap-3 text-xs"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {item.icon}
                  <span className="text-slate-200 font-medium truncate">{item.label}</span>
                  <span className="text-[11px] text-slate-500 shrink-0">{item.group}</span>
                </span>
                <span className="font-mono-tabular text-[11px] text-emerald-400 shrink-0">
                  {item.hint}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
