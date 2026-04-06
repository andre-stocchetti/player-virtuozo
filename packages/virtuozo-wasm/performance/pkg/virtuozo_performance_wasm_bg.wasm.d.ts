/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const control_change: (a: number, b: number, c: number, d: number) => void;
export const create_synth: (a: number) => number;
export const destroy_synth: (a: number) => void;
export const load_soundfont: (a: number, b: number, c: number) => void;
export const note_off: (a: number, b: number, c: number) => void;
export const note_on: (a: number, b: number, c: number, d: number) => void;
export const pitch_bend: (a: number, b: number, c: number) => void;
export const program_change: (a: number, b: number, c: number) => void;
export const render: (a: number, b: number, c: number, d: any, e: number) => void;
export const set_gain: (a: number, b: number) => void;
export const __wbindgen_externrefs: WebAssembly.Table;
export const __wbindgen_malloc: (a: number, b: number) => number;
export const __wbindgen_start: () => void;
