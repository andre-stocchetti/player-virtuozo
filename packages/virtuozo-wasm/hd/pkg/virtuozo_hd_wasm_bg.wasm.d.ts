/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const control_change: (a: number, b: number, c: number, d: number) => void;
export const create_sampler: (a: number) => number;
export const destroy_sampler: (a: number) => void;
export const load_sample: (a: number, b: number, c: number, d: number, e: number) => [number, number];
export const load_sfz: (a: number, b: number, c: number) => [number, number];
export const note_off: (a: number, b: number, c: number) => void;
export const note_on: (a: number, b: number, c: number, d: number) => void;
export const render: (a: number, b: number, c: number, d: any, e: number) => void;
export const __wbindgen_externrefs: WebAssembly.Table;
export const __wbindgen_malloc: (a: number, b: number) => number;
export const __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
export const __externref_table_dealloc: (a: number) => void;
export const __wbindgen_start: () => void;
