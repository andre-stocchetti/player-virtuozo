//! Raw `extern "C"` exports for AudioWorklet environments.
//!
//! AudioWorklets in some browsers lack `TextDecoder`, which wasm-bindgen
//! requires. This module provides the same API surface using plain C ABI
//! exports so the .wasm can be instantiated with a minimal JS shim.
//!
//! Build with:
//! ```sh
//! cargo build --target wasm32-unknown-unknown --release \
//!     --no-default-features --features worklet
//! ```

use crate::{
    engine_control_change, engine_create_synth, engine_destroy_synth, engine_load_soundfont,
    engine_note_off, engine_note_on, engine_pitch_bend, engine_program_change, engine_render,
    engine_set_gain, SynthHandle,
};

#[no_mangle]
pub extern "C" fn wk_create_synth(sample_rate: f32) -> SynthHandle {
    engine_create_synth(sample_rate)
}

/// # Safety
/// `data_ptr` must point to `data_len` readable bytes of a valid SF2/SF3 file.
#[no_mangle]
pub unsafe extern "C" fn wk_load_soundfont(
    handle: SynthHandle,
    data_ptr: *const u8,
    data_len: u32,
) {
    let data = std::slice::from_raw_parts(data_ptr, data_len as usize);
    engine_load_soundfont(handle, data);
}

#[no_mangle]
pub extern "C" fn wk_note_on(handle: SynthHandle, channel: u8, key: u8, velocity: u8) {
    engine_note_on(handle, channel, key, velocity);
}

#[no_mangle]
pub extern "C" fn wk_note_off(handle: SynthHandle, channel: u8, key: u8) {
    engine_note_off(handle, channel, key);
}

#[no_mangle]
pub extern "C" fn wk_program_change(handle: SynthHandle, channel: u8, program: u8) {
    engine_program_change(handle, channel, program);
}

#[no_mangle]
pub extern "C" fn wk_control_change(
    handle: SynthHandle,
    channel: u8,
    controller: u8,
    value: u8,
) {
    engine_control_change(handle, channel, controller, value);
}

#[no_mangle]
pub extern "C" fn wk_pitch_bend(handle: SynthHandle, channel: u8, value: u16) {
    engine_pitch_bend(handle, channel, value);
}

#[no_mangle]
pub extern "C" fn wk_set_gain(handle: SynthHandle, gain: f32) {
    engine_set_gain(handle, gain);
}

/// # Safety
/// `output_ptr` must point to a writable buffer of at least `num_frames * 2`
/// f32 samples (interleaved stereo).
#[no_mangle]
pub unsafe extern "C" fn wk_render(
    handle: SynthHandle,
    output_ptr: *mut f32,
    num_frames: u32,
) {
    let output = std::slice::from_raw_parts_mut(output_ptr, (num_frames as usize) * 2);
    engine_render(handle, output, num_frames);
}

#[no_mangle]
pub extern "C" fn wk_destroy_synth(handle: SynthHandle) {
    engine_destroy_synth(handle);
}
