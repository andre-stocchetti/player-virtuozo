/**
 * VirtuozoHD — Pre-rendered WASM SFZ orchestral audio engine.
 *
 * Uses a custom SFZ sampler (Rust/WASM) running in a Web Worker to pre-render
 * each MIDI track into individual AudioBuffers. Playback uses AudioBufferSourceNode
 * per track, routed through per-family FX chains (EQ, compression, reverb).
 *
 * Designed for desktop / high-quality orchestral playback with real instrument samples.
 *
 * Signal flow (per track):
 *   Pre-rendered AudioBuffer → BufferSourceNode → TrackGainNode → FamilyFXChain → MasterGain → destination
 *
 * Family FX chain:
 *   familyInput → EQ → Compressor → dryGain → masterGain
 *                                   → convolver (shared) → wetGain → masterGain
 */

import {
  InstrumentFamily,
  classifyProgram,
  DEFAULT_FAMILY_PRESETS,
  type FamilyFXPreset,
} from './engine-types';
import { generateImpulseResponse } from './audio-utils';

export interface HDEngineConfig {
  sfzBaseUrl: string;
  impulseResponseUrl?: string;
  familyPresets?: Partial<Record<InstrumentFamily, FamilyFXPreset>>;
  onRenderProgress?: (percent: number) => void;
  onRenderComplete?: () => void;
  onSampleLoadProgress?: (instrument: string, percent: number) => void;
}

interface FamilyFXChain {
  input: GainNode;
  eq: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  dryGain: GainNode;
  wetGain: GainNode;
}

interface ActiveTrack {
  source: AudioBufferSourceNode;
  gain: GainNode;
  channel: number;
  family: InstrumentFamily;
}

export class VirtuozoHD {
  private _config: HDEngineConfig;
  private _context: AudioContext | null = null;
  private _worker: Worker | null = null;
  private _wasmReady = false;

  // Cache
  private _trackBuffers: Map<number, AudioBuffer> = new Map();
  private _cacheKey = '';
  private _channelPrograms: Map<number, number> = new Map();

  // FX chains
  private _familyChains: Map<InstrumentFamily, FamilyFXChain> = new Map();
  private _convolver: ConvolverNode | null = null;
  private _masterGain: GainNode | null = null;

  // Playback state
  private _activeTracks: ActiveTrack[] = [];
  private _startTime = 0;
  private _startOffset = 0;
  private _playing = false;
  private _playbackRate = 1;

  constructor(config: HDEngineConfig) {
    this._config = config;
  }

  get isInitialized(): boolean {
    return this._wasmReady;
  }

  get isReady(): boolean {
    return this._wasmReady && this._trackBuffers.size > 0;
  }

  get position(): number {
    if (!this._context || !this._playing) return this._startOffset * 1000;
    return (
      ((this._context.currentTime - this._startTime) * this._playbackRate +
        this._startOffset) *
      1000
    );
  }

  /**
   * Initialize the engine: load WASM into Web Worker, build FX chains.
   */
  async init(audioContext: AudioContext): Promise<void> {
    this._context = audioContext;

    try {
      // Create the pre-render worker (resolved at runtime, not build time)
      const workerPath = 'prerender-worker.ts';
      const workerUrl = new URL(workerPath, import.meta.url);
      this._worker = new Worker(workerUrl, { type: 'module' });
      this._wasmReady = true;
    } catch (error) {
      console.error('[VirtuozoHD] Worker init failed:', error);
      throw error;
    }

    // Build per-family FX chains
    this._buildFXChains(audioContext);
  }

  /**
   * Build per-family FX chains with shared reverb.
   */
  private _buildFXChains(context: AudioContext): void {
    // Shared reverb
    this._convolver = context.createConvolver();
    this._convolver.buffer = generateImpulseResponse(context);

    // Master output
    this._masterGain = context.createGain();
    this._masterGain.gain.value = 1;
    this._masterGain.connect(context.destination);

    // Load IR if configured
    if (this._config.impulseResponseUrl) {
      fetch(this._config.impulseResponseUrl)
        .then((r) => r.arrayBuffer())
        .then((buf) => context.decodeAudioData(buf))
        .then((irBuffer) => {
          if (this._convolver) this._convolver.buffer = irBuffer;
        })
        .catch(() => {
          /* keep synthetic IR */
        });
    }

    // Create a chain per family
    const families = Object.values(InstrumentFamily);
    for (const family of families) {
      const preset =
        this._config.familyPresets?.[family] ?? DEFAULT_FAMILY_PRESETS[family];

      const input = context.createGain();
      input.gain.value = 1;

      const eq = context.createBiquadFilter();
      eq.type = 'peaking';
      eq.frequency.value = preset.eqFrequency;
      eq.gain.value = preset.eqGain;
      eq.Q.value = preset.eqQ;

      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = preset.compressionThreshold;
      compressor.knee.value = 30;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.25;

      const dryGain = context.createGain();
      dryGain.gain.value = 1 - preset.reverbMix;

      const wetGain = context.createGain();
      wetGain.gain.value = preset.reverbMix;

      // Wire: input → EQ → compressor → dry → master
      //                                → convolver → wet → master
      input.connect(eq);
      eq.connect(compressor);
      compressor.connect(dryGain);
      dryGain.connect(this._masterGain);
      compressor.connect(this._convolver);
      this._convolver.connect(wetGain);
      wetGain.connect(this._masterGain);

      this._familyChains.set(family, {
        input,
        eq,
        compressor,
        dryGain,
        wetGain,
      });
    }
  }

  /**
   * Load SFZ instruments required by the MIDI data.
   */
  async loadInstruments(channelPrograms: Map<number, number>): Promise<void> {
    this._channelPrograms = channelPrograms;

    // Determine unique instruments needed
    const programs = new Set(channelPrograms.values());

    for (const program of programs) {
      const sfzPath = this._getSFZPath(program);
      if (!sfzPath) continue;

      try {
        // Fetch SFZ definition
        const sfzUrl = `${this._config.sfzBaseUrl}/${sfzPath}`;
        const sfzResponse = await fetch(sfzUrl);
        const sfzText = await sfzResponse.text();

        // Send SFZ to worker
        await this._sendWorkerMessage({ type: 'load-sfz', sfzText });

        // Parse sample references from SFZ and load them
        const sampleNames = this._parseSampleReferences(sfzText);
        for (const sampleName of sampleNames) {
          const sampleUrl = `${this._config.sfzBaseUrl}/${sampleName}`;
          const sampleResponse = await fetch(sampleUrl);
          const sampleData = await sampleResponse.arrayBuffer();

          await this._sendWorkerMessage({
            type: 'load-sample',
            name: sampleName,
            data: sampleData,
          });

          this._config.onSampleLoadProgress?.(sfzPath, 0);
        }
      } catch (error) {
        console.warn(
          `[VirtuozoHD] Failed to load instrument ${sfzPath}:`,
          error,
        );
      }
    }
  }

  /**
   * Pre-render all tracks from MIDI data using spessasynth_core.
   * Renders each MIDI channel into a separate AudioBuffer via processSplit().
   *
   * @param midiData - The MIDI file as ArrayBuffer
   * @param soundfontData - The SoundFont as ArrayBuffer
   * @param channelCount - Number of MIDI channels to render separately
   */
  async renderAllTracks(
    midiData: ArrayBuffer,
    soundfontData: ArrayBuffer,
    channelCount: number,
  ): Promise<void> {
    if (!this._worker || !this._context) {
      throw new Error('[VirtuozoHD] Engine not initialized');
    }

    const newCacheKey = this._computeCacheKey(midiData);
    if (newCacheKey === this._cacheKey && this._trackBuffers.size > 0) {
      return; // Cache is valid
    }

    this._trackBuffers.clear();
    this._cacheKey = newCacheKey;

    return new Promise((resolve, reject) => {
      if (!this._worker || !this._context) {
        reject(new Error('Engine not initialized'));
        return;
      }

      const context = this._context;

      this._worker.onmessage = (e) => {
        const msg = e.data;

        switch (msg.type) {
          case 'progress':
            this._config.onRenderProgress?.(msg.percent);
            break;

          case 'channel-done': {
            const buffer = context.createBuffer(
              2,
              msg.left.length,
              context.sampleRate,
            );
            buffer.copyToChannel(msg.left, 0);
            buffer.copyToChannel(msg.right, 1);
            this._trackBuffers.set(msg.channel, buffer);
            break;
          }

          case 'complete':
            console.info(
              `[VirtuozoHD] Pre-render complete: ${this._trackBuffers.size} channels cached`,
            );
            this._config.onRenderComplete?.();
            resolve();
            break;

          case 'error':
            reject(new Error(msg.message));
            break;
        }
      };

      // Send MIDI + SoundFont to the Worker for offline rendering
      this._worker.postMessage(
        {
          type: 'render',
          midiData,
          soundfontData,
          sampleRate: context.sampleRate,
          channelCount,
        },
        [midiData.slice(0), soundfontData.slice(0)], // clone before transferring
      );
    });
  }

  /**
   * Start playback from the cached buffers.
   */
  play(offsetSeconds = 0): void {
    if (!this._context || this._trackBuffers.size === 0) return;

    this.stop();

    const context = this._context;
    this._startTime = context.currentTime;
    this._startOffset = offsetSeconds;
    this._activeTracks = [];

    for (const [channel, buffer] of this._trackBuffers) {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = this._playbackRate;

      const gain = context.createGain();
      gain.gain.value = 1;

      const program = this._channelPrograms.get(channel) ?? 0;
      const family =
        channel === 9 ? InstrumentFamily.Percussion : classifyProgram(program);
      const chain =
        this._familyChains.get(family) ??
        this._familyChains.get(InstrumentFamily.Other)!;

      source.connect(gain);
      gain.connect(chain.input);

      source.start(0, offsetSeconds);

      this._activeTracks.push({ source, gain, channel, family });
    }

    this._playing = true;
    this._context.resume();
  }

  pause(): void {
    // Stop all active sources but keep the offset for resume
    if (this._context && this._playing) {
      this._startOffset +=
        (this._context.currentTime - this._startTime) * this._playbackRate;
    }
    for (const track of this._activeTracks) {
      try {
        track.source.stop();
        track.source.disconnect();
        track.gain.disconnect();
      } catch {
        /* already stopped */
      }
    }
    this._activeTracks = [];
    this._playing = false;
  }

  resume(): void {
    // Restart playback from the saved offset
    this.play(this._startOffset);
  }

  stop(): void {
    for (const track of this._activeTracks) {
      try {
        track.source.stop();
        track.source.disconnect();
        track.gain.disconnect();
      } catch {
        // May already be stopped
      }
    }
    this._activeTracks = [];
    this._playing = false;
    this._startOffset = 0;
  }

  seek(seconds: number): void {
    if (this._playing) {
      this.play(seconds);
    } else {
      this._startOffset = seconds;
    }
  }

  set playbackRate(rate: number) {
    this._playbackRate = rate;
    for (const track of this._activeTracks) {
      track.source.playbackRate.value = rate;
    }
  }

  /**
   * Set volume for a specific track (0-1).
   */
  setTrackVolume(channel: number, volume: number): void {
    const track = this._activeTracks.find((t) => t.channel === channel);
    if (track) {
      track.gain.gain.value = volume;
    }
  }

  /**
   * Mute/unmute a specific track.
   */
  muteTrack(channel: number, muted: boolean): void {
    this.setTrackVolume(channel, muted ? 0 : 1);
  }

  /**
   * Set volume for an entire instrument family.
   */
  setFamilyVolume(family: InstrumentFamily, volume: number): void {
    const chain = this._familyChains.get(family);
    if (chain) {
      chain.input.gain.value = volume;
    }
  }

  /**
   * Mute/unmute an instrument family.
   */
  muteFamily(family: InstrumentFamily, muted: boolean): void {
    this.setFamilyVolume(family, muted ? 0 : 1);
  }

  /**
   * Update FX preset for a family.
   */
  setFamilyPreset(
    family: InstrumentFamily,
    preset: Partial<FamilyFXPreset>,
  ): void {
    const chain = this._familyChains.get(family);
    if (!chain) return;

    if (preset.eqFrequency !== undefined)
      chain.eq.frequency.value = preset.eqFrequency;
    if (preset.eqGain !== undefined) chain.eq.gain.value = preset.eqGain;
    if (preset.eqQ !== undefined) chain.eq.Q.value = preset.eqQ;
    if (preset.compressionThreshold !== undefined) {
      chain.compressor.threshold.value = preset.compressionThreshold;
    }
    if (preset.reverbMix !== undefined) {
      chain.dryGain.gain.value = 1 - preset.reverbMix;
      chain.wetGain.gain.value = preset.reverbMix;
    }
  }

  /**
   * Disconnect all nodes and free resources.
   */
  disconnect(): void {
    this.stop();

    for (const chain of this._familyChains.values()) {
      try {
        chain.input.disconnect();
        chain.eq.disconnect();
        chain.compressor.disconnect();
        chain.dryGain.disconnect();
        chain.wetGain.disconnect();
      } catch {
        /* already disconnected */
      }
    }

    try {
      this._convolver?.disconnect();
    } catch {
      /* */
    }
    try {
      this._masterGain?.disconnect();
    } catch {
      /* */
    }

    this._familyChains.clear();
    this._convolver = null;
    this._masterGain = null;
    this._trackBuffers.clear();
    this._worker?.terminate();
    this._worker = null;
    this._context = null;
  }

  // --- Private helpers ---

  private _getSFZPath(program: number): string | null {
    // Map GM program to SFZ file path (VSCO 2 CE + Salamander)
    const GM_SFZ_MAP: Record<number, string> = {
      // Keys
      0: 'keys/upright-piano.sfz',
      // Percussion chromatique
      8: 'percussion/glock.sfz', // Celesta → Glockenspiel
      9: 'percussion/glock.sfz',
      11: 'percussion/glock.sfz', // Vibraphone → Glock (closest)
      12: 'percussion/marimba.sfz',
      13: 'percussion/xylo.sfz',
      // Strings
      40: 'strings/violin-sustain.sfz',
      41: 'strings/viola-sustain.sfz',
      42: 'strings/cello-sustain.sfz',
      43: 'strings/contrabass-sustain.sfz',
      44: 'strings/tremolo-strings.sfz',
      45: 'strings/pizzicato-strings.sfz',
      46: 'strings/harp.sfz',
      47: 'percussion/timpani.sfz',
      48: 'strings/violin-section.sfz', // String Ensemble
      49: 'strings/violin-section.sfz', // Slow Strings
      // Brass
      56: 'brass/trumpet.sfz',
      57: 'brass/tenor-trombone.sfz',
      58: 'brass/tuba.sfz',
      59: 'brass/trumpet.sfz', // Muted Trumpet → Trumpet
      60: 'brass/f-horn.sfz',
      61: 'brass/trumpet.sfz', // Brass Section → Trumpet
      // Woodwinds
      64: 'woodwinds/oboe.sfz', // Soprano Sax → Oboe (closest)
      65: 'woodwinds/clarinet.sfz', // Alto Sax → Clarinet (closest)
      66: 'woodwinds/clarinet.sfz', // Tenor Sax → Clarinet
      67: 'woodwinds/bassoon.sfz', // Baritone Sax → Bassoon (closest)
      68: 'woodwinds/oboe.sfz',
      69: 'woodwinds/oboe.sfz', // English Horn → Oboe (closest)
      70: 'woodwinds/bassoon.sfz',
      71: 'woodwinds/clarinet.sfz',
      72: 'woodwinds/piccolo.sfz',
      73: 'woodwinds/flute.sfz',
      74: 'woodwinds/flute.sfz', // Recorder → Flute
    };
    return GM_SFZ_MAP[program] ?? null;
  }

  private _parseSampleReferences(sfzText: string): string[] {
    const samples: Set<string> = new Set();
    const regex = /sample=(.+)/g;
    let match;
    while ((match = regex.exec(sfzText)) !== null) {
      const samplePath = match[1].trim().replace(/\\/g, '/');
      samples.add(samplePath);
    }
    return Array.from(samples);
  }

  private _computeCacheKey(midiData: ArrayBuffer): string {
    // Simple hash based on buffer length and first/last bytes
    const view = new Uint8Array(midiData);
    let hash = view.length;
    for (let i = 0; i < Math.min(64, view.length); i++) {
      hash = (hash * 31 + view[i]) | 0;
    }
    return `${hash}-${this._config.sfzBaseUrl}`;
  }

  private _sendWorkerMessage(msg: any): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this._worker) {
        reject(new Error('Worker not initialized'));
        return;
      }

      const handler = (e: MessageEvent) => {
        if (e.data.type === 'ready' || e.data.type === 'loaded') {
          this._worker?.removeEventListener('message', handler);
          resolve();
        } else if (e.data.type === 'error') {
          this._worker?.removeEventListener('message', handler);
          reject(new Error(e.data.message));
        }
      };

      this._worker.addEventListener('message', handler);

      if (msg.type === 'init' && msg.wasmBytes) {
        this._worker.postMessage(msg, [msg.wasmBytes]);
      } else if (msg.type === 'load-sample' && msg.data) {
        this._worker.postMessage(msg, [msg.data]);
      } else {
        this._worker.postMessage(msg);
      }
    });
  }
}
