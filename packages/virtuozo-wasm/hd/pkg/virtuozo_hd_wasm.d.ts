/* tslint:disable */
/* eslint-disable */

/**
 * Send a MIDI CC event.
 */
export function control_change(handle: number, channel: number, cc: number, value: number): void;

/**
 * Create a new sampler instance and return its handle (index).
 */
export function create_sampler(sample_rate: number): number;

/**
 * Destroy a sampler instance and free its resources.
 */
export function destroy_sampler(handle: number): void;

/**
 * Load a WAV sample by name. The name should match the sample= opcode path.
 */
export function load_sample(handle: number, name: string, wav_data: Uint8Array): void;

/**
 * Parse SFZ text and load region definitions.
 */
export function load_sfz(handle: number, sfz_text: string): void;

/**
 * Send a MIDI note-off event.
 */
export function note_off(handle: number, channel: number, key: number): void;

/**
 * Send a MIDI note-on event.
 */
export function note_on(handle: number, channel: number, key: number, velocity: number): void;

/**
 * Render interleaved stereo audio into the provided buffer.
 * The buffer must have space for num_frames * 2 floats.
 */
export function render(handle: number, output: Float32Array, num_frames: number): void;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly control_change: (a: number, b: number, c: number, d: number) => void;
    readonly create_sampler: (a: number) => number;
    readonly destroy_sampler: (a: number) => void;
    readonly load_sample: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly load_sfz: (a: number, b: number, c: number) => [number, number];
    readonly note_off: (a: number, b: number, c: number) => void;
    readonly note_on: (a: number, b: number, c: number, d: number) => void;
    readonly render: (a: number, b: number, c: number, d: any, e: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
