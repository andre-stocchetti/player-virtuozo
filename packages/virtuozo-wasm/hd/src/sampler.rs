use std::collections::HashMap;
use std::path::Path;

use crate::envelope::EnvelopeParams;
use crate::voice::{LoopMode, Voice};
use crate::wav;

const MAX_POLYPHONY: usize = 128;

#[derive(Clone, Debug)]
pub struct Region {
    pub sample_name: String,
    pub lo_key: u8,
    pub hi_key: u8,
    pub lo_vel: u8,
    pub hi_vel: u8,
    pub pitch_keycenter: u8,
    pub volume: f32,
    pub pan: f32,
    pub tune: i32,
    pub loop_mode: LoopMode,
    pub loop_start: usize,
    pub loop_end: usize,
    pub amp_veltrack: f32,
    pub envelope: EnvelopeParams,
    pub seq_position: u32,
    pub seq_length: u32,
    pub lo_cc: Vec<(u8, u8)>,
    pub hi_cc: Vec<(u8, u8)>,
}

impl Default for Region {
    fn default() -> Self {
        Self {
            sample_name: String::new(),
            lo_key: 0,
            hi_key: 127,
            lo_vel: 0,
            hi_vel: 127,
            pitch_keycenter: 60,
            volume: 0.0,
            pan: 0.0,
            tune: 0,
            loop_mode: LoopMode::NoLoop,
            loop_start: 0,
            loop_end: 0,
            amp_veltrack: 100.0,
            envelope: EnvelopeParams::default(),
            seq_position: 1,
            seq_length: 1,
            lo_cc: Vec::new(),
            hi_cc: Vec::new(),
        }
    }
}

pub struct SampleData {
    pub data: Vec<f32>,
    pub channels: u8,
    pub sample_rate: f32,
}

#[derive(Clone)]
struct ChannelState {
    cc: [u8; 128],
    seq_counter: u32,
}

impl Default for ChannelState {
    fn default() -> Self {
        Self {
            cc: [0u8; 128],
            seq_counter: 0,
        }
    }
}

pub struct SfzSampler {
    regions: Vec<Region>,
    samples: HashMap<String, SampleData>,
    voices: Vec<Voice>,
    sample_rate: f32,
    channel_state: [ChannelState; 16],
}

impl SfzSampler {
    pub fn new(sample_rate: f32) -> Self {
        let mut voices = Vec::with_capacity(MAX_POLYPHONY);
        for _ in 0..MAX_POLYPHONY {
            voices.push(Voice::new(sample_rate));
        }
        Self {
            regions: Vec::new(),
            samples: HashMap::new(),
            voices,
            sample_rate,
            channel_state: std::array::from_fn(|_| ChannelState::default()),
        }
    }

    /// Parse SFZ text using the sofiza crate and populate regions.
    pub fn load_sfz(&mut self, text: &str) -> Result<(), String> {
        let instrument = sofiza::Instrument::from_sfz(text, Path::new(""))
            .map_err(|e| format!("SFZ parse error: {:?}", e))?;

        self.regions.clear();

        for region_idx in 0..instrument.regions.len() {
            let sfz_region = &instrument.regions[region_idx];
            let mut region = Region::default();

            // Collect opcodes: global -> group -> region (region overrides)
            let mut merged: HashMap<String, &sofiza::Opcode> = HashMap::new();

            // Global opcodes
            for (key, op) in &instrument.global {
                merged.insert(key.clone(), op);
            }

            // Group opcodes (if region belongs to a group)
            if let Some(group_idx) = sfz_region.group {
                if group_idx < instrument.groups.len() {
                    for (key, op) in &instrument.groups[group_idx].opcodes {
                        merged.insert(key.clone(), op);
                    }
                }
            }

            // Region opcodes (highest priority)
            for (key, op) in &sfz_region.opcodes {
                merged.insert(key.clone(), op);
            }

            // Apply merged opcodes to our Region struct
            for (_key, opcode) in &merged {
                self.apply_opcode(&mut region, opcode);
            }

            // Only add regions that have a sample
            if !region.sample_name.is_empty() {
                region.sample_name = normalize_sample_path(&region.sample_name);
                self.regions.push(region);
            }
        }

        Ok(())
    }

    fn apply_opcode(&self, region: &mut Region, opcode: &sofiza::Opcode) {
        use sofiza::Opcode;
        match opcode {
            Opcode::sample(path) => {
                region.sample_name = path.to_string_lossy().to_string();
            }
            Opcode::lokey(v) => region.lo_key = *v,
            Opcode::hikey(v) => region.hi_key = *v,
            Opcode::key(v) => {
                region.lo_key = *v;
                region.hi_key = *v;
                region.pitch_keycenter = *v;
            }
            Opcode::lovel(v) => region.lo_vel = *v,
            Opcode::hivel(v) => region.hi_vel = *v,
            Opcode::pitch_keycenter(v) => region.pitch_keycenter = *v,
            Opcode::volume(v) => region.volume = *v,
            Opcode::pan(v) => region.pan = *v,
            Opcode::tune(v) => region.tune = *v as i32,
            Opcode::pitch(v) => region.tune = *v as i32,
            Opcode::transpose(v) => region.tune += (*v as i32) * 100,
            Opcode::amp_veltrack(v) => region.amp_veltrack = *v,
            Opcode::loop_mode(lm) => {
                region.loop_mode = match lm {
                    sofiza::loop_mode::no_loop => LoopMode::NoLoop,
                    sofiza::loop_mode::one_shot => LoopMode::OneShot,
                    sofiza::loop_mode::loop_continuous => LoopMode::LoopContinuous,
                    sofiza::loop_mode::loop_sustain => LoopMode::LoopSustain,
                };
            }
            Opcode::loop_start(v) => region.loop_start = *v as usize,
            Opcode::loop_end(v) => region.loop_end = *v as usize,
            Opcode::seq_position(v) => region.seq_position = *v as u32,
            Opcode::seq_length(v) => region.seq_length = *v as u32,
            // Amplitude envelope opcodes
            Opcode::ampeg_delay(v) => region.envelope.delay = *v,
            Opcode::ampeg_attack(v) => region.envelope.attack = *v,
            Opcode::ampeg_hold(v) => region.envelope.hold = *v,
            Opcode::ampeg_decay(v) => region.envelope.decay = *v,
            Opcode::ampeg_sustain(v) => region.envelope.sustain = *v / 100.0, // SFZ uses 0-100
            Opcode::ampeg_release(v) => region.envelope.release = *v,
            // CC conditions — handled via the key naming convention
            // loccN and hiccN are mapped via Opcode variants with N suffix
            _ => {} // Ignore unsupported opcodes
        }
    }

    /// Load a WAV sample and store it.
    pub fn load_sample(&mut self, name: &str, wav_bytes: &[u8]) -> Result<(), String> {
        let wav_data = wav::decode_wav(wav_bytes).map_err(|e| e.to_string())?;
        let normalized = normalize_sample_path(name);
        self.samples.insert(
            normalized,
            SampleData {
                data: wav_data.samples,
                channels: wav_data.channels as u8,
                sample_rate: wav_data.sample_rate as f32,
            },
        );
        Ok(())
    }

    /// Trigger a note on event.
    pub fn note_on(&mut self, channel: u8, key: u8, velocity: u8) {
        if velocity == 0 {
            self.note_off(channel, key);
            return;
        }

        let ch = (channel as usize).min(15);
        self.channel_state[ch].seq_counter += 1;
        let seq = self.channel_state[ch].seq_counter;
        let sample_rate = self.sample_rate;

        // Find matching regions and collect voice parameters
        // (avoids borrow conflicts between regions/samples and voices)
        struct VoiceParams {
            data_ptr: *const f32,
            data_len: usize,
            sample_channels: u8,
            original_sample_rate: f32,
            pitch_keycenter: u8,
            tune: i32,
            amp_veltrack: f32,
            volume: f32,
            pan: f32,
            loop_mode: LoopMode,
            loop_start: usize,
            loop_end: usize,
            envelope: EnvelopeParams,
        }

        let mut params_list: Vec<VoiceParams> = Vec::new();

        for i in 0..self.regions.len() {
            if !self.region_matches(i, ch, key, velocity, seq) {
                continue;
            }
            let region = &self.regions[i];
            if let Some(sample) = self.samples.get(&region.sample_name) {
                params_list.push(VoiceParams {
                    data_ptr: sample.data.as_ptr(),
                    data_len: sample.data.len(),
                    sample_channels: sample.channels,
                    original_sample_rate: sample.sample_rate,
                    pitch_keycenter: region.pitch_keycenter,
                    tune: region.tune,
                    amp_veltrack: region.amp_veltrack,
                    volume: region.volume,
                    pan: region.pan,
                    loop_mode: region.loop_mode,
                    loop_start: region.loop_start,
                    loop_end: region.loop_end,
                    envelope: region.envelope.clone(),
                });
            }
        }

        for params in params_list {
            if let Some(voice_idx) = self.allocate_voice_idx() {
                let voice = &mut self.voices[voice_idx];
                voice.start(
                    params.data_ptr,
                    params.data_len,
                    params.sample_channels,
                    params.original_sample_rate,
                    sample_rate,
                    key,
                    params.pitch_keycenter,
                    params.tune,
                    velocity,
                    params.amp_veltrack,
                    params.volume,
                    params.pan,
                    params.loop_mode,
                    params.loop_start,
                    params.loop_end,
                    channel,
                );
                voice.envelope.set_params(&params.envelope);
                voice.envelope.trigger();
            }
        }
    }

    /// Trigger a note off event.
    pub fn note_off(&mut self, channel: u8, key: u8) {
        for voice in &mut self.voices {
            if voice.active && voice.channel == channel && voice.key == key {
                voice.release_voice();
            }
        }
    }

    /// Update CC state for a channel.
    pub fn control_change(&mut self, channel: u8, cc: u8, value: u8) {
        let ch = (channel as usize).min(15);
        self.channel_state[ch].cc[cc as usize] = value;
    }

    /// Render interleaved stereo audio into separate left/right buffers,
    /// then interleave into the output slice.
    pub fn render(&mut self, output: &mut [f32], num_frames: usize) {
        let frames = num_frames.min(output.len() / 2);

        // Temp buffers
        let mut left = vec![0.0f32; frames];
        let mut right = vec![0.0f32; frames];

        for voice in &mut self.voices {
            if voice.active {
                voice.render_add(&mut left, &mut right, frames);
            }
        }

        // Interleave into output
        for i in 0..frames {
            output[i * 2] = left[i];
            output[i * 2 + 1] = right[i];
        }
    }

    fn region_matches(
        &self,
        region_idx: usize,
        channel: usize,
        key: u8,
        velocity: u8,
        seq_counter: u32,
    ) -> bool {
        let region = &self.regions[region_idx];

        // Key range
        if key < region.lo_key || key > region.hi_key {
            return false;
        }

        // Velocity range
        if velocity < region.lo_vel || velocity > region.hi_vel {
            return false;
        }

        // Round-robin
        if region.seq_length > 1 {
            let pos = ((seq_counter - 1) % region.seq_length) + 1;
            if pos != region.seq_position {
                return false;
            }
        }

        // CC conditions
        let cc = &self.channel_state[channel].cc;
        for &(cc_num, lo_val) in &region.lo_cc {
            if cc[cc_num as usize] < lo_val {
                return false;
            }
        }
        for &(cc_num, hi_val) in &region.hi_cc {
            if cc[cc_num as usize] > hi_val {
                return false;
            }
        }

        true
    }

    fn allocate_voice_idx(&self) -> Option<usize> {
        // First try to find an inactive voice
        for (i, voice) in self.voices.iter().enumerate() {
            if !voice.active {
                return Some(i);
            }
        }

        // Voice stealing: prefer released voices
        let mut min_level = f32::MAX;
        let mut min_idx = 0;
        for (i, voice) in self.voices.iter().enumerate() {
            let level = if voice.envelope.stage() == crate::envelope::EnvelopeStage::Release {
                0.0
            } else {
                1.0
            };
            if level < min_level {
                min_level = level;
                min_idx = i;
            }
        }
        Some(min_idx)
    }
}

/// Normalize sample paths: convert backslashes to forward slashes, lowercase.
fn normalize_sample_path(path: &str) -> String {
    path.replace('\\', "/").to_lowercase()
}
