/**
 * Engine auto-detection and selection logic.
 *
 * Detects device capabilities (RAM, CPU cores, mobile, network speed)
 * and resolves the optimal engine: Performance (real-time WASM) or HD (pre-rendered SFZ WASM).
 * Falls back to SpessaSynth JS if WASM is not available.
 */

export {
  type EngineMode,
  type ResolvedEngine,
  type DeviceCapabilities,
  detectDeviceCapabilities,
  resolveEngine,
} from './engine-types';
