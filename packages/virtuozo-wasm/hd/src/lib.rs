mod wav;
mod voice;
mod envelope;
mod sampler;

use std::sync::Mutex;
use wasm_bindgen::prelude::*;

use sampler::SfzSampler;

static SAMPLERS: Mutex<Vec<Option<SfzSampler>>> = Mutex::new(Vec::new());

/// Create a new sampler instance and return its handle (index).
#[wasm_bindgen]
pub fn create_sampler(sample_rate: f32) -> usize {
    let mut samplers = SAMPLERS.lock().unwrap();
    let sampler = SfzSampler::new(sample_rate);

    // Find a free slot or push a new one
    for (i, slot) in samplers.iter_mut().enumerate() {
        if slot.is_none() {
            *slot = Some(sampler);
            return i;
        }
    }
    let idx = samplers.len();
    samplers.push(Some(sampler));
    idx
}

/// Parse SFZ text and load region definitions.
#[wasm_bindgen]
pub fn load_sfz(handle: usize, sfz_text: &str) -> Result<(), JsError> {
    let mut samplers = SAMPLERS.lock().unwrap();
    let sampler = samplers
        .get_mut(handle)
        .and_then(|s| s.as_mut())
        .ok_or_else(|| JsError::new("Invalid sampler handle"))?;
    sampler.load_sfz(sfz_text).map_err(|e| JsError::new(&e))
}

/// Load a WAV sample by name. The name should match the sample= opcode path.
#[wasm_bindgen]
pub fn load_sample(handle: usize, name: &str, wav_data: &[u8]) -> Result<(), JsError> {
    let mut samplers = SAMPLERS.lock().unwrap();
    let sampler = samplers
        .get_mut(handle)
        .and_then(|s| s.as_mut())
        .ok_or_else(|| JsError::new("Invalid sampler handle"))?;
    sampler
        .load_sample(name, wav_data)
        .map_err(|e| JsError::new(&e))
}

/// Send a MIDI note-on event.
#[wasm_bindgen]
pub fn note_on(handle: usize, channel: u8, key: u8, velocity: u8) {
    let mut samplers = SAMPLERS.lock().unwrap();
    if let Some(Some(sampler)) = samplers.get_mut(handle) {
        sampler.note_on(channel, key, velocity);
    }
}

/// Send a MIDI note-off event.
#[wasm_bindgen]
pub fn note_off(handle: usize, channel: u8, key: u8) {
    let mut samplers = SAMPLERS.lock().unwrap();
    if let Some(Some(sampler)) = samplers.get_mut(handle) {
        sampler.note_off(channel, key);
    }
}

/// Send a MIDI CC event.
#[wasm_bindgen]
pub fn control_change(handle: usize, channel: u8, cc: u8, value: u8) {
    let mut samplers = SAMPLERS.lock().unwrap();
    if let Some(Some(sampler)) = samplers.get_mut(handle) {
        sampler.control_change(channel, cc, value);
    }
}

/// Render interleaved stereo audio into the provided buffer.
/// The buffer must have space for num_frames * 2 floats.
#[wasm_bindgen]
pub fn render(handle: usize, output: &mut [f32], num_frames: u32) {
    let mut samplers = SAMPLERS.lock().unwrap();
    if let Some(Some(sampler)) = samplers.get_mut(handle) {
        sampler.render(output, num_frames as usize);
    }
}

/// Destroy a sampler instance and free its resources.
#[wasm_bindgen]
pub fn destroy_sampler(handle: usize) {
    let mut samplers = SAMPLERS.lock().unwrap();
    if let Some(slot) = samplers.get_mut(handle) {
        *slot = None;
    }
}
