//! Virtuozo Performance Engine — WASM wrapper around OxiSynth.
//!
//! Provides two API surfaces:
//! - `wasm-bindgen` exports (default) for use with wasm-pack / JS bundlers
//! - Raw `extern "C"` exports (feature = "worklet") for AudioWorklet where
//!   TextDecoder is unavailable

#[cfg(feature = "wasm-bindgen")]
mod wasm_api;

#[cfg(feature = "worklet")]
mod worklet_bindings;

use oxisynth::{MidiEvent, SoundFont, Synth, SynthDescriptor};
use std::io::Cursor;

// ---------------------------------------------------------------------------
// Handle management
// ---------------------------------------------------------------------------

/// Wraps an OxiSynth `Synth` behind a raw pointer that can cross the WASM
/// boundary as a plain `u32` handle.
type SynthHandle = u32;

fn synth_to_handle(synth: Synth) -> SynthHandle {
    let boxed = Box::new(synth);
    Box::into_raw(boxed) as SynthHandle
}

/// # Safety
/// The handle must have been produced by `synth_to_handle` and must not have
/// been freed yet.
unsafe fn handle_to_ref(handle: SynthHandle) -> &'static mut Synth {
    &mut *(handle as *mut Synth)
}

/// # Safety
/// Same as `handle_to_ref`; additionally the handle is consumed and freed.
unsafe fn handle_drop(handle: SynthHandle) {
    let _ = Box::from_raw(handle as *mut Synth);
}

// ---------------------------------------------------------------------------
// Core engine (shared by both API surfaces)
// ---------------------------------------------------------------------------

pub fn engine_create_synth(sample_rate: f32) -> SynthHandle {
    let mut desc = SynthDescriptor::default();
    desc.sample_rate = sample_rate;
    let synth = Synth::new(desc).expect("failed to create OxiSynth instance");
    synth_to_handle(synth)
}

pub fn engine_load_soundfont(handle: SynthHandle, data: &[u8]) {
    let synth = unsafe { handle_to_ref(handle) };
    let mut cursor = Cursor::new(data);
    let sf = SoundFont::load(&mut cursor).expect("failed to load SoundFont");
    synth.add_font(sf, true);
}

pub fn engine_note_on(handle: SynthHandle, channel: u8, key: u8, velocity: u8) {
    let synth = unsafe { handle_to_ref(handle) };
    let event = MidiEvent::NoteOn {
        channel,
        key,
        vel: velocity,
    };
    synth.send_event(event).ok();
}

pub fn engine_note_off(handle: SynthHandle, channel: u8, key: u8) {
    let synth = unsafe { handle_to_ref(handle) };
    let event = MidiEvent::NoteOff { channel, key };
    synth.send_event(event).ok();
}

pub fn engine_program_change(handle: SynthHandle, channel: u8, program: u8) {
    let synth = unsafe { handle_to_ref(handle) };
    let event = MidiEvent::ProgramChange {
        channel,
        program_id: program,
    };
    synth.send_event(event).ok();
}

pub fn engine_control_change(handle: SynthHandle, channel: u8, controller: u8, value: u8) {
    let synth = unsafe { handle_to_ref(handle) };
    let event = MidiEvent::ControlChange {
        channel,
        ctrl: controller,
        value,
    };
    synth.send_event(event).ok();
}

pub fn engine_pitch_bend(handle: SynthHandle, channel: u8, value: u16) {
    let synth = unsafe { handle_to_ref(handle) };
    let event = MidiEvent::PitchBend { channel, value };
    synth.send_event(event).ok();
}

pub fn engine_set_gain(handle: SynthHandle, gain: f32) {
    let synth = unsafe { handle_to_ref(handle) };
    synth.set_gain(gain);
}

pub fn engine_render(handle: SynthHandle, output: &mut [f32], num_frames: u32) {
    let synth = unsafe { handle_to_ref(handle) };
    let frames = num_frames as usize;

    // OxiSynth renders to separate left/right buffers.
    // We allocate temporary mono buffers then interleave into `output`.
    let mut left = vec![0.0f32; frames];
    let mut right = vec![0.0f32; frames];

    synth.write_f32(frames, &mut left, 0, 1, &mut right, 0, 1);

    // Interleave into the output slice (L R L R …)
    for i in 0..frames {
        let out_idx = i * 2;
        if out_idx + 1 < output.len() {
            output[out_idx] = left[i];
            output[out_idx + 1] = right[i];
        }
    }
}

pub fn engine_destroy_synth(handle: SynthHandle) {
    unsafe {
        handle_drop(handle);
    }
}
