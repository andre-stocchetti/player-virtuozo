/* tslint:disable */
/* eslint-disable */

export function control_change(handle: number, channel: number, controller: number, value: number): void;

export function create_synth(sample_rate: number): number;

export function destroy_synth(handle: number): void;

export function load_soundfont(handle: number, data: Uint8Array): void;

export function note_off(handle: number, channel: number, key: number): void;

export function note_on(handle: number, channel: number, key: number, velocity: number): void;

export function pitch_bend(handle: number, channel: number, value: number): void;

export function program_change(handle: number, channel: number, program: number): void;

/**
 * Renders `num_frames` of interleaved stereo audio into the provided buffer.
 *
 * The output buffer must be at least `num_frames * 2` floats long.
 */
export function render(handle: number, output: Float32Array, num_frames: number): void;

export function set_gain(handle: number, gain: number): void;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly control_change: (a: number, b: number, c: number, d: number) => void;
    readonly create_synth: (a: number) => number;
    readonly destroy_synth: (a: number) => void;
    readonly load_soundfont: (a: number, b: number, c: number) => void;
    readonly note_off: (a: number, b: number, c: number) => void;
    readonly note_on: (a: number, b: number, c: number, d: number) => void;
    readonly pitch_bend: (a: number, b: number, c: number) => void;
    readonly program_change: (a: number, b: number, c: number) => void;
    readonly render: (a: number, b: number, c: number, d: any, e: number) => void;
    readonly set_gain: (a: number, b: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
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
