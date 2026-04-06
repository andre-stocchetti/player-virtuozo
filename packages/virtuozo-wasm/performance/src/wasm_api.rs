//! wasm-bindgen exported API surface.
//!
//! Used when building with `wasm-pack build --target web`.

use wasm_bindgen::prelude::*;

use crate::{
    engine_control_change, engine_create_synth, engine_destroy_synth, engine_load_soundfont,
    engine_note_off, engine_note_on, engine_pitch_bend, engine_program_change, engine_render,
    engine_set_gain, SynthHandle,
};

#[wasm_bindgen]
pub fn create_synth(sample_rate: f32) -> SynthHandle {
    engine_create_synth(sample_rate)
}

#[wasm_bindgen]
pub fn load_soundfont(handle: SynthHandle, data: &[u8]) {
    engine_load_soundfont(handle, data);
}

#[wasm_bindgen]
pub fn note_on(handle: SynthHandle, channel: u8, key: u8, velocity: u8) {
    engine_note_on(handle, channel, key, velocity);
}

#[wasm_bindgen]
pub fn note_off(handle: SynthHandle, channel: u8, key: u8) {
    engine_note_off(handle, channel, key);
}

#[wasm_bindgen]
pub fn program_change(handle: SynthHandle, channel: u8, program: u8) {
    engine_program_change(handle, channel, program);
}

#[wasm_bindgen]
pub fn control_change(handle: SynthHandle, channel: u8, controller: u8, value: u8) {
    engine_control_change(handle, channel, controller, value);
}

#[wasm_bindgen]
pub fn pitch_bend(handle: SynthHandle, channel: u8, value: u16) {
    engine_pitch_bend(handle, channel, value);
}

#[wasm_bindgen]
pub fn set_gain(handle: SynthHandle, gain: f32) {
    engine_set_gain(handle, gain);
}

/// Renders `num_frames` of interleaved stereo audio into the provided buffer.
///
/// The output buffer must be at least `num_frames * 2` floats long.
#[wasm_bindgen]
pub fn render(handle: SynthHandle, output: &mut [f32], num_frames: u32) {
    engine_render(handle, output, num_frames);
}

#[wasm_bindgen]
pub fn destroy_synth(handle: SynthHandle) {
    engine_destroy_synth(handle);
}
