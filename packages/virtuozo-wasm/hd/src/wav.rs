/// Minimal WAV (RIFF/WAVE) decoder for PCM 16-bit and 24-bit samples.
/// Supports mono and stereo. Returns interleaved f32 samples.

pub struct WavData {
    pub samples: Vec<f32>,
    pub channels: u16,
    pub sample_rate: u32,
}

pub fn decode_wav(data: &[u8]) -> Result<WavData, &'static str> {
    if data.len() < 44 {
        return Err("WAV data too short");
    }
    if &data[0..4] != b"RIFF" || &data[8..12] != b"WAVE" {
        return Err("Not a RIFF/WAVE file");
    }

    // Find fmt chunk
    let (channels, sample_rate, bits_per_sample) = find_fmt_chunk(data)?;

    // Find data chunk
    let (data_offset, data_size) = find_data_chunk(data)?;

    let bytes_per_sample = (bits_per_sample / 8) as usize;
    let num_samples = data_size / bytes_per_sample;
    let mut samples = Vec::with_capacity(num_samples);
    let raw = &data[data_offset..data_offset + data_size];

    match bits_per_sample {
        16 => {
            for i in (0..raw.len()).step_by(2) {
                if i + 1 >= raw.len() {
                    break;
                }
                let s = i16::from_le_bytes([raw[i], raw[i + 1]]);
                samples.push(s as f32 / 32768.0);
            }
        }
        24 => {
            for i in (0..raw.len()).step_by(3) {
                if i + 2 >= raw.len() {
                    break;
                }
                let s = ((raw[i] as i32) << 8 | (raw[i + 1] as i32) << 16 | (raw[i + 2] as i32) << 24) >> 8;
                samples.push(s as f32 / 8388608.0);
            }
        }
        _ => return Err("Unsupported bit depth (only 16 and 24 supported)"),
    }

    Ok(WavData {
        samples,
        channels,
        sample_rate,
    })
}

fn find_fmt_chunk(data: &[u8]) -> Result<(u16, u32, u16), &'static str> {
    let mut pos = 12;
    while pos + 8 <= data.len() {
        let id = &data[pos..pos + 4];
        let size = u32::from_le_bytes([data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]]) as usize;
        if id == b"fmt " {
            if pos + 8 + 16 > data.len() {
                return Err("fmt chunk too short");
            }
            let d = &data[pos + 8..];
            let audio_format = u16::from_le_bytes([d[0], d[1]]);
            if audio_format != 1 {
                return Err("Only PCM format supported");
            }
            let channels = u16::from_le_bytes([d[2], d[3]]);
            let sample_rate = u32::from_le_bytes([d[4], d[5], d[6], d[7]]);
            let bits_per_sample = u16::from_le_bytes([d[14], d[15]]);
            return Ok((channels, sample_rate, bits_per_sample));
        }
        pos += 8 + size;
    }
    Err("fmt chunk not found")
}

fn find_data_chunk(data: &[u8]) -> Result<(usize, usize), &'static str> {
    let mut pos = 12;
    while pos + 8 <= data.len() {
        let id = &data[pos..pos + 4];
        let size = u32::from_le_bytes([data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]]) as usize;
        if id == b"data" {
            let offset = pos + 8;
            let actual_size = size.min(data.len() - offset);
            return Ok((offset, actual_size));
        }
        pos += 8 + size;
    }
    Err("data chunk not found")
}
