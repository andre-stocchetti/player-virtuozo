/**
 * Shared types for Virtuozo audio engines.
 */

/**
 * Engine mode selection.
 * - 'auto': detect device capabilities and pick the best engine
 * - 'performance': real-time WASM synthesis (OxiSynth SF2), instant playback
 * - 'hd': pre-rendered WASM synthesis (SFZ sampler), orchestral quality
 */
export type EngineMode = 'auto' | 'performance' | 'hd';

/**
 * Resolved engine after auto-detection or manual override.
 * 'fallback' means WASM is not available and SpessaSynth JS is used.
 */
export type ResolvedEngine = 'performance' | 'hd' | 'fallback';

/**
 * Instrument family classification based on GM program numbers.
 */
export enum InstrumentFamily {
  Keyboards = 'keyboards',
  Strings = 'strings',
  Woodwinds = 'woodwinds',
  Brass = 'brass',
  Percussion = 'percussion',
  Voices = 'voices',
  Other = 'other',
}

/**
 * FX preset for an instrument family (used in HD mode).
 */
export interface FamilyFXPreset {
  reverbMix: number;
  eqFrequency: number;
  eqGain: number;
  eqQ: number;
  compressionThreshold: number;
}

/**
 * Default FX presets per instrument family.
 */
export const DEFAULT_FAMILY_PRESETS: Record<InstrumentFamily, FamilyFXPreset> =
  {
    [InstrumentFamily.Strings]: {
      reverbMix: 0.4,
      eqFrequency: 3000,
      eqGain: 2,
      eqQ: 1.5,
      compressionThreshold: -20,
    },
    [InstrumentFamily.Woodwinds]: {
      reverbMix: 0.3,
      eqFrequency: 2000,
      eqGain: 1.5,
      eqQ: 1.2,
      compressionThreshold: -22,
    },
    [InstrumentFamily.Brass]: {
      reverbMix: 0.25,
      eqFrequency: 1200,
      eqGain: 2,
      eqQ: 1.0,
      compressionThreshold: -18,
    },
    [InstrumentFamily.Percussion]: {
      reverbMix: 0.15,
      eqFrequency: 1000,
      eqGain: 0,
      eqQ: 1.0,
      compressionThreshold: -28,
    },
    [InstrumentFamily.Keyboards]: {
      reverbMix: 0.2,
      eqFrequency: 1000,
      eqGain: 0,
      eqQ: 1.0,
      compressionThreshold: -24,
    },
    [InstrumentFamily.Voices]: {
      reverbMix: 0.45,
      eqFrequency: 1500,
      eqGain: 1,
      eqQ: 1.0,
      compressionThreshold: -22,
    },
    [InstrumentFamily.Other]: {
      reverbMix: 0.25,
      eqFrequency: 1000,
      eqGain: 0,
      eqQ: 1.0,
      compressionThreshold: -24,
    },
  };

/**
 * Classify a GM program number into an instrument family.
 */
export function classifyProgram(program: number): InstrumentFamily {
  if (program >= 0 && program <= 7) return InstrumentFamily.Keyboards;
  if (program >= 8 && program <= 15) return InstrumentFamily.Keyboards; // chromatic percussion
  if (program >= 16 && program <= 23) return InstrumentFamily.Keyboards; // organ
  if (program >= 24 && program <= 31) return InstrumentFamily.Strings; // guitar
  if (program >= 32 && program <= 39) return InstrumentFamily.Strings; // bass
  if (program >= 40 && program <= 47) return InstrumentFamily.Strings; // orchestral strings
  if (program >= 48 && program <= 51) return InstrumentFamily.Strings; // ensemble strings
  if (program >= 52 && program <= 55) return InstrumentFamily.Voices; // choir/voice
  if (program >= 56 && program <= 63) return InstrumentFamily.Brass;
  if (program >= 64 && program <= 67) return InstrumentFamily.Woodwinds; // sax (reed)
  if (program >= 68 && program <= 79) return InstrumentFamily.Woodwinds;
  if (program >= 80 && program <= 95) return InstrumentFamily.Other; // synth leads/pads
  if (program >= 96 && program <= 103) return InstrumentFamily.Other; // FX
  if (program >= 104 && program <= 111) return InstrumentFamily.Other; // ethnic
  if (program >= 112 && program <= 119) return InstrumentFamily.Percussion;
  if (program >= 120 && program <= 127) return InstrumentFamily.Other; // sound effects
  return InstrumentFamily.Other;
}

/**
 * SoundFont URLs for the Performance engine tiers.
 */
export const SOUNDFONT_URLS = {
  lite: 'https://spessasus.github.io/SpessaSynth/soundfonts/GeneralUserGS.sf3',
  standard:
    'https://spessasus.github.io/SpessaSynth/soundfonts/GeneralUserGS.sf3',
} as const;

/**
 * Device capabilities detected at runtime.
 */
export interface DeviceCapabilities {
  memory: number;
  cores: number;
  isMobile: boolean;
  downlink: number;
  supportsWasm: boolean;
  supportsWorklet: boolean;
}

/**
 * Detect device capabilities for engine auto-selection.
 */
export function detectDeviceCapabilities(): DeviceCapabilities {
  return {
    memory: (navigator as any).deviceMemory ?? 4,
    cores: navigator.hardwareConcurrency ?? 4,
    isMobile: /Mobi|Android/i.test(navigator.userAgent),
    downlink: (navigator as any).connection?.downlink ?? 10,
    supportsWasm: typeof WebAssembly !== 'undefined',
    supportsWorklet: typeof AudioWorkletNode !== 'undefined',
  };
}

/**
 * Resolve the engine mode based on capabilities and user preference.
 */
export function resolveEngine(
  mode: EngineMode,
  capabilities?: DeviceCapabilities,
): ResolvedEngine {
  const caps = capabilities ?? detectDeviceCapabilities();

  if (!caps.supportsWasm) return 'fallback';

  if (mode === 'performance') return 'performance';
  if (mode === 'hd') return 'hd';

  // Auto mode
  if (caps.isMobile || caps.memory < 4 || caps.cores < 4) {
    return 'performance';
  }
  if (caps.memory >= 4 && caps.cores >= 4 && caps.downlink >= 5) {
    return 'hd';
  }
  return 'performance';
}
