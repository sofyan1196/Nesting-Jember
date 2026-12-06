import React from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  isReservedProcessChannelName,
  SPOT_CHANNEL_PRESETS,
} from '../utils/tiffEncoder';

interface SpotChannelSelectorProps {
  value: string;
  disabled?: boolean;
  onChange: (name: string) => void;
}

export const SpotChannelSelector: React.FC<SpotChannelSelectorProps> = ({
  value,
  disabled = false,
  onChange,
}) => {
  const isReserved = isReservedProcessChannelName(value);
  const isPreset = (SPOT_CHANNEL_PRESETS as readonly string[]).includes(value);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400">Nama Spot Channel</span>
        <span className="font-mono-num text-[10px] text-slate-400">
          {isPreset ? 'Preset RIP' : 'Kustom'}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {SPOT_CHANNEL_PRESETS.map((preset) => {
          const active = value === preset;
          return (
            <button
              key={preset}
              type="button"
              disabled={disabled}
              onClick={() => onChange(preset)}
              className={`py-1.5 px-2 text-[11px] font-mono-num rounded border transition-colors whitespace-nowrap disabled:opacity-40 ${
                active
                  ? 'border-sky-500 bg-sky-500/15 text-sky-300 font-medium'
                  : 'border-[#34373D] bg-[#1A1B1E] text-slate-300 hover:text-white hover:border-slate-500'
              }`}
            >
              {preset}
            </button>
          );
        })}
      </div>

      <input
        type="text"
        value={value}
        disabled={disabled}
        maxLength={31}
        placeholder="Atau ketik nama kustom (mis. Spot_White)"
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => {
          if (!e.target.value.trim()) onChange('W1');
        }}
        className={`w-full font-mono-num text-xs bg-[#1A1B1E] border rounded px-2.5 py-1.5 text-slate-100 focus:outline-none disabled:opacity-50 ${
          isReserved
            ? 'border-amber-500/80 focus:border-amber-400'
            : 'border-[#34373D] focus:border-sky-500'
        }`}
      />

      {isReserved && (
        <div className="flex items-start gap-1.5 text-[11px] text-amber-300 bg-amber-950/50 border border-amber-700/50 rounded p-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
          <span>
            Nama warna proses ({value}) bentrok di Adobe Illustrator. Saat ekspor otomatis dialihkan ke <strong>W1</strong>.
          </span>
        </div>
      )}
    </div>
  );
};
