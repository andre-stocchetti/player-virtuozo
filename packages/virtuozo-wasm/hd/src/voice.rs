use crate::envelope::AdsrEnvelope;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum LoopMode {
    NoLoop,
    OneShot,
    LoopContinuous,
    LoopSustain,
}

impl Default for LoopMode {
    fn default() -> Self {
        LoopMode::NoLoop
    }
}

/// A single playing voice in the sampler.
pub struct Voice {
    /// Pointer to sample data (borrowed from sampler storage).
    sample_data: *const f32,
    sample_len: usize,
    sample_channels: u8,
    sample_rate: f32,
    /// Fractional playback position (in sample frames).
    position: f64,
    /// Pitch ratio for resampling (target_rate / source_rate * pitch_shift).
    pitch_ratio: f64,
    velocity_gain: f32,
    pan_left: f32,
    pan_right: f32,
    pub envelope: AdsrEnvelope,
    pub channel: u8,
    pub key: u8,
    pub active: bool,
    loop_start: usize,
    loop_end: usize,
    loop_mode: LoopMode,
    one_shot: bool,
}

// SAFETY: Voice holds a raw pointer to sample data that lives in the sampler's
// HashMap and is never moved/freed while voices reference it. This is sound
// within single-threaded WASM.
unsafe impl Send for Voice {}
unsafe impl Sync for Voice {}

impl Voice {
    pub fn new(sample_rate: f32) -> Self {
        Self {
            sample_data: std::ptr::null(),
            sample_len: 0,
            sample_channels: 1,
            sample_rate,
            position: 0.0,
            pitch_ratio: 1.0,
            velocity_gain: 1.0,
            pan_left: 1.0,
            pan_right: 1.0,
            envelope: AdsrEnvelope::new(sample_rate),
            channel: 0,
            key: 0,
            active: false,
            loop_start: 0,
            loop_end: 0,
            loop_mode: LoopMode::NoLoop,
            one_shot: false,
        }
    }

    /// Start this voice with the given parameters.
    #[allow(clippy::too_many_arguments)]
    pub fn start(
        &mut self,
        sample_data: *const f32,
        sample_len: usize,
        sample_channels: u8,
        original_sample_rate: f32,
        output_sample_rate: f32,
        key: u8,
        pitch_keycenter: u8,
        tune_cents: i32,
        velocity: u8,
        amp_veltrack: f32,
        volume_db: f32,
        pan: f32,
        loop_mode: LoopMode,
        loop_start: usize,
        loop_end: usize,
        channel: u8,
    ) {
        self.sample_data = sample_data;
        self.sample_len = sample_len;
        self.sample_channels = sample_channels;
        self.sample_rate = original_sample_rate;
        self.position = 0.0;
        self.channel = channel;
        self.key = key;
        self.active = true;

        // Pitch ratio: semitone difference + fine tuning
        let semitone_diff = key as f64 - pitch_keycenter as f64;
        let cent_offset = semitone_diff * 100.0 + tune_cents as f64;
        let pitch_shift = (2.0_f64).powf(cent_offset / 1200.0);
        self.pitch_ratio = (original_sample_rate as f64 / output_sample_rate as f64) * pitch_shift;

        // Velocity gain with veltrack
        let vel_norm = velocity as f32 / 127.0;
        let vel_factor = 1.0 - amp_veltrack / 100.0 * (1.0 - vel_norm);
        let db_gain = volume_db;
        self.velocity_gain = vel_factor * (10.0_f32).powf(db_gain / 20.0);

        // Pan (-100 to 100) -> left/right gains
        let pan_norm = (pan.clamp(-100.0, 100.0) + 100.0) / 200.0; // 0..1
        self.pan_left = ((1.0 - pan_norm) * std::f32::consts::FRAC_PI_2).cos().max(0.0);
        self.pan_right = (pan_norm * std::f32::consts::FRAC_PI_2).cos().max(0.0);
        // Actually: left = cos(pan*pi/2), right = sin(pan*pi/2) for equal-power
        self.pan_left = ((1.0 - pan_norm) * std::f32::consts::FRAC_PI_2).sin().max(0.0);
        // Correction: use equal-power panning
        let angle = pan_norm * std::f32::consts::FRAC_PI_2;
        self.pan_left = angle.cos();
        self.pan_right = angle.sin();

        self.loop_mode = loop_mode;
        self.loop_start = loop_start;
        self.loop_end = if loop_end > 0 { loop_end } else { sample_len };
        self.one_shot = loop_mode == LoopMode::OneShot;

        self.envelope.trigger();
    }

    pub fn release_voice(&mut self) {
        if !self.one_shot {
            self.envelope.release();
        }
    }

    /// Render this voice additively into left/right buffers.
    pub fn render_add(&mut self, left: &mut [f32], right: &mut [f32], frames: usize) {
        if !self.active || self.sample_data.is_null() {
            return;
        }

        let total_frames = if self.sample_channels == 2 {
            self.sample_len / 2
        } else {
            self.sample_len
        };

        for i in 0..frames {
            let env = self.envelope.tick();
            if !self.envelope.is_active() {
                self.active = false;
                return;
            }

            let pos = self.position;
            let idx = pos as usize;

            if idx >= total_frames {
                // Check looping
                match self.loop_mode {
                    LoopMode::LoopContinuous | LoopMode::LoopSustain => {
                        if self.loop_end > self.loop_start {
                            let loop_len = (self.loop_end - self.loop_start) as f64;
                            self.position = self.loop_start as f64
                                + ((pos - self.loop_start as f64) % loop_len);
                        } else {
                            self.active = false;
                            return;
                        }
                    }
                    _ => {
                        self.active = false;
                        return;
                    }
                }
            }

            let pos = self.position;
            let idx = pos as usize;
            let frac = (pos - idx as f64) as f32;

            // Fetch sample with linear interpolation
            let (s_left, s_right) = if self.sample_channels == 2 {
                let i0 = idx * 2;
                let i1 = ((idx + 1).min(total_frames - 1)) * 2;
                unsafe {
                    let l0 = *self.sample_data.add(i0);
                    let r0 = *self.sample_data.add(i0 + 1);
                    let l1 = *self.sample_data.add(i1);
                    let r1 = *self.sample_data.add(i1 + 1);
                    (
                        l0 + (l1 - l0) * frac,
                        r0 + (r1 - r0) * frac,
                    )
                }
            } else {
                let i1 = (idx + 1).min(total_frames - 1);
                unsafe {
                    let s0 = *self.sample_data.add(idx);
                    let s1 = *self.sample_data.add(i1);
                    let mono = s0 + (s1 - s0) * frac;
                    (mono, mono)
                }
            };

            let gain = env * self.velocity_gain;
            left[i] += s_left * gain * self.pan_left;
            right[i] += s_right * gain * self.pan_right;

            // Advance position
            self.position += self.pitch_ratio;

            // Handle looping mid-buffer
            if self.loop_mode == LoopMode::LoopContinuous
                || self.loop_mode == LoopMode::LoopSustain
            {
                if self.loop_end > self.loop_start && self.position >= self.loop_end as f64 {
                    let loop_len = (self.loop_end - self.loop_start) as f64;
                    self.position = self.loop_start as f64
                        + ((self.position - self.loop_start as f64) % loop_len);
                }
            }
        }
    }
}
