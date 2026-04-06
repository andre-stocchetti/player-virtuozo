// Legacy engine (kept for backward compatibility)
export { VirtuozoSoundFontFX } from './VirtuozoSoundFontFX';
export type { VirtuozoFXConfig } from './VirtuozoSoundFontFX';

// WASM-based engines
export { VirtuozoPerformance } from './VirtuozoPerformance';
export type { PerformanceEngineConfig } from './VirtuozoPerformance';

export { VirtuozoHD } from './VirtuozoHD';
export type { HDEngineConfig } from './VirtuozoHD';

// Engine selection and types
export {
  type EngineMode,
  type ResolvedEngine,
  type DeviceCapabilities,
  type FamilyFXPreset,
  InstrumentFamily,
  classifyProgram,
  detectDeviceCapabilities,
  resolveEngine,
  DEFAULT_FAMILY_PRESETS,
  SOUNDFONT_URLS,
} from './engine-types';

// Utilities
export { generateImpulseResponse } from './audio-utils';
export { MidiWorkletBridge } from './MidiWorkletBridge';
