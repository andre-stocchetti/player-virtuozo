/**
 * VirtuozoPerformance — Real-time WASM audio engine.
 *
 * Uses OxiSynth (Rust/WASM) running inside an AudioWorkletProcessor for
 * zero-GC, low-latency SoundFont (SF2) synthesis. Designed for mobile and
 * instant playback scenarios.
 *
 * Signal flow:
 *   MIDI events → AudioWorklet (OxiSynth WASM) → EQ → Compressor → Reverb → destination
 *
 * Fallback: if WASM fails to load, delegates to SpessaSynth JS (current behavior).
 */

import { generateImpulseResponse } from './audio-utils';

const DEFAULT_SOUNDFONT_URL =
  'https://cdn.jsdelivr.net/gh/musescore/MuseScore@2.1/share/sound/FluidR3Mono_GM.sf3';

/** Real concert hall IR (La Scala, Milan) — 346 KB, royalty-free */
const DEFAULT_IR_URL =
  'https://oramics.github.io/sampled/IR/Voxengo/samples/scala_milan_opera_hall.wav';

export interface PerformanceEngineConfig {
  soundfontUrl?: string;
  impulseResponseUrl?: string;
  reverbMix?: number;
  eqFrequency?: number;
  eqGain?: number;
  compressionThreshold?: number;
}

export class VirtuozoPerformance {
  private _config: Required<PerformanceEngineConfig>;
  private _context: AudioContext | null = null;
  private _workletNode: AudioWorkletNode | null = null;
  private _wasmReady = false;
  private _useFallback = false;

  // FX chain nodes
  private _eq: BiquadFilterNode | null = null;
  private _compressor: DynamicsCompressorNode | null = null;
  private _convolver: ConvolverNode | null = null;
  private _dryGain: GainNode | null = null;
  private _wetGain: GainNode | null = null;
  private _masterGain: GainNode | null = null;

  constructor(config?: PerformanceEngineConfig) {
    this._config = {
      soundfontUrl: config?.soundfontUrl ?? DEFAULT_SOUNDFONT_URL,
      impulseResponseUrl: config?.impulseResponseUrl ?? DEFAULT_IR_URL,
      reverbMix: config?.reverbMix ?? 0.2,
      eqFrequency: config?.eqFrequency ?? 2500,
      eqGain: config?.eqGain ?? 1.5,
      compressionThreshold: config?.compressionThreshold ?? -20,
    };
  }

  get soundfontUrl(): string {
    return this._config.soundfontUrl;
  }

  get isWasmReady(): boolean {
    return this._wasmReady;
  }

  get isFallback(): boolean {
    return this._useFallback;
  }

  get workletNode(): AudioWorkletNode | null {
    return this._workletNode;
  }

  /**
   * Initialize the engine: load WASM, register the AudioWorklet, build FX chain.
   */
  async init(audioContext: AudioContext): Promise<void> {
    this._context = audioContext;

    try {
      // Load WASM module
      const wasmUrl = new URL(
        'virtuozo_performance_wasm_bg.wasm',
        import.meta.url,
      );
      const wasmResponse = await fetch(wasmUrl);
      const wasmBytes = await wasmResponse.arrayBuffer();

      // Register the AudioWorklet processor (resolved at runtime, not build time)
      const workletPath = 'performance-worklet.ts';
      const workletUrl = new URL(workletPath, import.meta.url);
      await audioContext.audioWorklet.addModule(workletUrl);

      // Create worklet node
      this._workletNode = new AudioWorkletNode(
        audioContext,
        'virtuozo-performance-processor',
      );

      // Send WASM bytes to the worklet
      this._workletNode.port.postMessage({ type: 'init-wasm', wasmBytes }, [
        wasmBytes,
      ]);

      // Load SoundFont
      const sfResponse = await fetch(this._config.soundfontUrl);
      const sfBytes = await sfResponse.arrayBuffer();
      this._workletNode.port.postMessage(
        { type: 'load-soundfont', data: sfBytes },
        [sfBytes],
      );

      this._wasmReady = true;
    } catch (error) {
      console.warn(
        '[VirtuozoPerformance] WASM init failed, will use fallback:',
        error,
      );
      this._useFallback = true;
    }

    // Build FX chain regardless of WASM status
    this._buildFXChain(audioContext);
  }

  /**
   * Build the global FX chain: EQ → Compressor → Dry/Wet Reverb → Master.
   */
  private _buildFXChain(context: AudioContext): void {
    // EQ
    this._eq = context.createBiquadFilter();
    this._eq.type = 'peaking';
    this._eq.frequency.value = this._config.eqFrequency;
    this._eq.gain.value = this._config.eqGain;
    this._eq.Q.value = 1;

    // Compressor
    this._compressor = context.createDynamicsCompressor();
    this._compressor.threshold.value = this._config.compressionThreshold;
    this._compressor.knee.value = 30;
    this._compressor.ratio.value = 4;
    this._compressor.attack.value = 0.003;
    this._compressor.release.value = 0.25;

    // Reverb — start with synthetic IR, then load real concert hall IR
    this._convolver = context.createConvolver();
    this._convolver.buffer = generateImpulseResponse(context);

    // Load real IR asynchronously (La Scala, Milan)
    if (this._config.impulseResponseUrl) {
      fetch(this._config.impulseResponseUrl)
        .then((r) => r.arrayBuffer())
        .then((buf) => context.decodeAudioData(buf))
        .then((irBuffer) => {
          if (this._convolver) {
            this._convolver.buffer = irBuffer;
            console.info('[VirtuozoPerformance] Concert hall IR loaded');
          }
        })
        .catch((err) => {
          console.warn(
            '[VirtuozoPerformance] IR load failed, using synthetic:',
            err,
          );
        });
    }

    // Dry/wet
    this._dryGain = context.createGain();
    this._dryGain.gain.value = 1 - this._config.reverbMix;

    this._wetGain = context.createGain();
    this._wetGain.gain.value = this._config.reverbMix;

    // Master
    this._masterGain = context.createGain();
    this._masterGain.gain.value = 1;

    // Wire: source → EQ → compressor → dry/wet → master → destination
    if (this._workletNode && !this._useFallback) {
      this._workletNode.connect(this._eq);
    }

    this._eq.connect(this._compressor);
    this._compressor.connect(this._dryGain);
    this._dryGain.connect(this._masterGain);
    this._compressor.connect(this._convolver);
    this._convolver.connect(this._wetGain);
    this._wetGain.connect(this._masterGain);
    this._masterGain.connect(context.destination);
  }

  /**
   * Initialize FX chain only (no WASM). Use this to route an external
   * synthesizer (e.g. SpessaSynth) through the FX chain.
   * Returns the input GainNode to connect the synth output to.
   */
  initFXOnly(audioContext: AudioContext): GainNode {
    this._context = audioContext;
    this._useFallback = true;
    this._buildFXChain(audioContext);

    // Create an explicit input node for external synth connection
    const inputGain = audioContext.createGain();
    inputGain.gain.value = 1;
    inputGain.connect(this._eq!);
    return inputGain;
  }

  /**
   * Get the input node for the FX chain (used when in fallback mode
   * to connect SpessaSynth output).
   */
  getFXInputNode(): AudioNode | null {
    return this._eq;
  }

  /**
   * Send a MIDI event to the worklet.
   */
  sendMidiEvent(event: {
    type: 'noteOn' | 'noteOff' | 'programChange' | 'controlChange';
    channel: number;
    data: number[];
  }): void {
    if (this._workletNode && this._wasmReady) {
      this._workletNode.port.postMessage({ type: 'midi', event });
    }
  }

  /**
   * Mute/unmute a specific MIDI channel.
   */
  muteChannel(channel: number, muted: boolean): void {
    this.sendMidiEvent({
      type: 'controlChange',
      channel,
      data: [7, muted ? 0 : 127], // CC7 = volume
    });
  }

  /**
   * Set the volume of a specific MIDI channel (0-1).
   */
  setChannelVolume(channel: number, volume: number): void {
    this.sendMidiEvent({
      type: 'controlChange',
      channel,
      data: [7, Math.round(volume * 127)],
    });
  }

  setReverbMix(value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    this._config.reverbMix = clamped;
    if (this._dryGain && this._wetGain) {
      this._dryGain.gain.value = 1 - clamped;
      this._wetGain.gain.value = clamped;
    }
  }

  setEQ(freq: number, gain: number): void {
    this._config.eqFrequency = freq;
    this._config.eqGain = gain;
    if (this._eq) {
      this._eq.frequency.value = freq;
      this._eq.gain.value = gain;
    }
  }

  setCompressionThreshold(threshold: number): void {
    this._config.compressionThreshold = threshold;
    if (this._compressor) {
      this._compressor.threshold.value = threshold;
    }
  }

  /**
   * Disconnect all nodes and free resources.
   */
  disconnect(): void {
    const nodes = [
      this._workletNode,
      this._eq,
      this._compressor,
      this._convolver,
      this._dryGain,
      this._wetGain,
      this._masterGain,
    ];

    for (const node of nodes) {
      try {
        node?.disconnect();
      } catch {
        // Node may already be disconnected.
      }
    }

    if (this._workletNode) {
      this._workletNode.port.postMessage({ type: 'destroy' });
    }

    this._workletNode = null;
    this._eq = null;
    this._compressor = null;
    this._convolver = null;
    this._dryGain = null;
    this._wetGain = null;
    this._masterGain = null;
    this._context = null;
    this._wasmReady = false;
  }
}
