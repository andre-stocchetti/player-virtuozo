/**
 * VirtuozoSoundFontFX - Enhanced SpessaSynth playback with Web Audio effects chain.
 *
 * Wraps the existing SpessaSynth synthesizer output through a series of
 * Web Audio API nodes: ConvolverNode (reverb), BiquadFilterNode (parametric EQ),
 * and DynamicsCompressorNode (compression).
 */

const DEFAULT_SOUNDFONT_URL =
  'https://github.com/musescore/MuseScore/raw/master/share/sound/MuseScore_General_Lite.sf3';

export interface VirtuozoFXConfig {
  /** Reverb wet/dry mix, 0 = fully dry, 1 = fully wet. Default: 0.3 */
  reverbMix?: number;
  /** EQ center frequency in Hz. Default: 1000 */
  eqFrequency?: number;
  /** EQ gain in dB. Default: 0 (flat) */
  eqGain?: number;
  /** Compressor threshold in dB. Default: -24 */
  compressionThreshold?: number;
  /** SoundFont URL. Default: MuseScore_General_Lite */
  soundfontUrl?: string;
}

const DEFAULT_FX_CONFIG: Required<VirtuozoFXConfig> = {
  reverbMix: 0.3,
  eqFrequency: 1000,
  eqGain: 0,
  compressionThreshold: -24,
  soundfontUrl: DEFAULT_SOUNDFONT_URL,
};

/**
 * Generate a simple synthetic impulse response buffer for convolution reverb.
 * Creates an exponentially decaying noise burst (stereo, ~2 seconds).
 */
function generateImpulseResponse(
  context: AudioContext,
  duration = 2,
  decay = 2,
): AudioBuffer {
  const sampleRate = context.sampleRate;
  const length = sampleRate * duration;
  const impulse = context.createBuffer(2, length, sampleRate);

  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }

  return impulse;
}

export class VirtuozoSoundFontFX {
  private _config: Required<VirtuozoFXConfig>;

  // Web Audio nodes
  private _context: AudioContext | null = null;
  private _inputNode: GainNode | null = null;
  private _dryGain: GainNode | null = null;
  private _wetGain: GainNode | null = null;
  private _convolver: ConvolverNode | null = null;
  private _eq: BiquadFilterNode | null = null;
  private _compressor: DynamicsCompressorNode | null = null;
  private _outputNode: GainNode | null = null;

  constructor(config?: VirtuozoFXConfig) {
    this._config = { ...DEFAULT_FX_CONFIG, ...config };
  }

  /**
   * The recommended SoundFont URL for this engine.
   */
  get soundfontUrl(): string {
    return this._config.soundfontUrl;
  }

  /**
   * Build and connect the effects chain within the given AudioContext.
   * Returns the input GainNode that the synthesizer should connect to
   * (instead of `context.destination`).
   *
   * Signal flow:
   *   synthOutput -> inputNode -> EQ -> compressor -> dryGain  -> outputNode -> destination
   *                                                -> convolver -> wetGain  -^
   */
  connect(audioContext: AudioContext): GainNode {
    this._context = audioContext;

    // Input stage
    this._inputNode = audioContext.createGain();
    this._inputNode.gain.value = 1;

    // Parametric EQ
    this._eq = audioContext.createBiquadFilter();
    this._eq.type = 'peaking';
    this._eq.frequency.value = this._config.eqFrequency;
    this._eq.gain.value = this._config.eqGain;
    this._eq.Q.value = 1;

    // Dynamics compressor
    this._compressor = audioContext.createDynamicsCompressor();
    this._compressor.threshold.value = this._config.compressionThreshold;
    this._compressor.knee.value = 30;
    this._compressor.ratio.value = 4;
    this._compressor.attack.value = 0.003;
    this._compressor.release.value = 0.25;

    // Convolution reverb (wet path)
    this._convolver = audioContext.createConvolver();
    this._convolver.buffer = generateImpulseResponse(audioContext);

    // Dry/wet mix gains
    this._dryGain = audioContext.createGain();
    this._dryGain.gain.value = 1 - this._config.reverbMix;

    this._wetGain = audioContext.createGain();
    this._wetGain.gain.value = this._config.reverbMix;

    // Output stage
    this._outputNode = audioContext.createGain();
    this._outputNode.gain.value = 1;

    // Wire up the graph
    this._inputNode.connect(this._eq);
    this._eq.connect(this._compressor);

    // Dry path
    this._compressor.connect(this._dryGain);
    this._dryGain.connect(this._outputNode);

    // Wet path (reverb)
    this._compressor.connect(this._convolver);
    this._convolver.connect(this._wetGain);
    this._wetGain.connect(this._outputNode);

    // Final output
    this._outputNode.connect(audioContext.destination);

    return this._inputNode;
  }

  /**
   * Disconnect all effects nodes and release resources.
   */
  disconnect(): void {
    const nodes = [
      this._inputNode,
      this._eq,
      this._compressor,
      this._convolver,
      this._dryGain,
      this._wetGain,
      this._outputNode,
    ];

    for (const node of nodes) {
      try {
        node?.disconnect();
      } catch {
        // Node may already be disconnected.
      }
    }

    this._inputNode = null;
    this._eq = null;
    this._compressor = null;
    this._convolver = null;
    this._dryGain = null;
    this._wetGain = null;
    this._outputNode = null;
    this._context = null;
  }

  /**
   * Set the reverb wet/dry mix (0 = dry, 1 = fully wet).
   */
  setReverbMix(value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    this._config.reverbMix = clamped;

    if (this._dryGain && this._wetGain) {
      this._dryGain.gain.value = 1 - clamped;
      this._wetGain.gain.value = clamped;
    }
  }

  /**
   * Set the parametric EQ center frequency and gain.
   *
   * @param freq Center frequency in Hz
   * @param gain Gain in dB (positive = boost, negative = cut)
   */
  setEQ(freq: number, gain: number): void {
    this._config.eqFrequency = freq;
    this._config.eqGain = gain;

    if (this._eq) {
      this._eq.frequency.value = freq;
      this._eq.gain.value = gain;
    }
  }

  /**
   * Set the compressor threshold in dB.
   */
  setCompressionThreshold(threshold: number): void {
    this._config.compressionThreshold = threshold;

    if (this._compressor) {
      this._compressor.threshold.value = threshold;
    }
  }
}
