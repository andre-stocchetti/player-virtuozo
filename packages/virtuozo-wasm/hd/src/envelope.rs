/// ADSR envelope generator with Delay and Hold stages,
/// optimized for SFZ sampler use.

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum EnvelopeStage {
    Idle,
    Delay,
    Attack,
    Hold,
    Decay,
    Sustain,
    Release,
    Off,
}

#[derive(Clone, Debug)]
pub struct EnvelopeParams {
    pub delay: f32,
    pub attack: f32,
    pub hold: f32,
    pub decay: f32,
    pub sustain: f32,  // 0.0-1.0
    pub release: f32,
}

impl Default for EnvelopeParams {
    fn default() -> Self {
        Self {
            delay: 0.0,
            attack: 0.001,
            hold: 0.0,
            decay: 0.0,
            sustain: 1.0,
            release: 0.001,
        }
    }
}

#[derive(Clone, Debug)]
pub struct AdsrEnvelope {
    delay: f32,
    attack: f32,
    hold: f32,
    decay: f32,
    sustain: f32,
    release: f32,
    stage: EnvelopeStage,
    level: f32,
    stage_time: f32,
    sample_rate: f32,
    release_level: f32,
}

impl AdsrEnvelope {
    pub fn new(sample_rate: f32) -> Self {
        Self {
            delay: 0.0,
            attack: 0.001,
            hold: 0.0,
            decay: 0.0,
            sustain: 1.0,
            release: 0.001,
            stage: EnvelopeStage::Idle,
            level: 0.0,
            stage_time: 0.0,
            sample_rate,
            release_level: 0.0,
        }
    }

    pub fn set_params(&mut self, params: &EnvelopeParams) {
        self.delay = params.delay.max(0.0);
        self.attack = params.attack.max(0.001);
        self.hold = params.hold.max(0.0);
        self.decay = params.decay.max(0.0);
        self.sustain = params.sustain.clamp(0.0, 1.0);
        self.release = params.release.max(0.001);
    }

    pub fn trigger(&mut self) {
        self.stage_time = 0.0;
        self.level = 0.0;
        if self.delay > 0.0 {
            self.stage = EnvelopeStage::Delay;
        } else {
            self.stage = EnvelopeStage::Attack;
        }
    }

    pub fn release(&mut self) {
        if self.stage != EnvelopeStage::Off && self.stage != EnvelopeStage::Idle {
            self.release_level = self.level;
            self.stage = EnvelopeStage::Release;
            self.stage_time = 0.0;
        }
    }

    pub fn is_active(&self) -> bool {
        self.stage != EnvelopeStage::Off && self.stage != EnvelopeStage::Idle
    }

    pub fn stage(&self) -> EnvelopeStage {
        self.stage
    }

    /// Returns current envelope level and advances one sample.
    pub fn tick(&mut self) -> f32 {
        let dt = 1.0 / self.sample_rate;
        let out = self.level;

        match self.stage {
            EnvelopeStage::Idle | EnvelopeStage::Off => {
                return 0.0;
            }
            EnvelopeStage::Delay => {
                self.level = 0.0;
                self.stage_time += dt;
                if self.stage_time >= self.delay {
                    self.stage = EnvelopeStage::Attack;
                    self.stage_time = 0.0;
                }
            }
            EnvelopeStage::Attack => {
                self.stage_time += dt;
                self.level = (self.stage_time / self.attack).min(1.0);
                if self.stage_time >= self.attack {
                    self.level = 1.0;
                    self.stage = EnvelopeStage::Hold;
                    self.stage_time = 0.0;
                }
            }
            EnvelopeStage::Hold => {
                self.level = 1.0;
                self.stage_time += dt;
                if self.stage_time >= self.hold {
                    self.stage = EnvelopeStage::Decay;
                    self.stage_time = 0.0;
                }
            }
            EnvelopeStage::Decay => {
                self.stage_time += dt;
                let progress = if self.decay > 0.0 {
                    (self.stage_time / self.decay).min(1.0)
                } else {
                    1.0
                };
                self.level = 1.0 + (self.sustain - 1.0) * progress;
                if progress >= 1.0 {
                    self.level = self.sustain;
                    self.stage = EnvelopeStage::Sustain;
                    self.stage_time = 0.0;
                }
            }
            EnvelopeStage::Sustain => {
                self.level = self.sustain;
            }
            EnvelopeStage::Release => {
                self.stage_time += dt;
                let progress = if self.release > 0.0 {
                    (self.stage_time / self.release).min(1.0)
                } else {
                    1.0
                };
                self.level = self.release_level * (1.0 - progress);
                if progress >= 1.0 {
                    self.level = 0.0;
                    self.stage = EnvelopeStage::Off;
                }
            }
        }

        out
    }
}
