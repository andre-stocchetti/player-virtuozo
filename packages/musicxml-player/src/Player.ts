import pkg from '../package.json';
import pkg_lock from '../package-lock.json';
import type { IMIDIConverter } from './interfaces/IMIDIConverter';
import type { ISheetRenderer } from './interfaces/ISheetRenderer';
import type { IXSLTProcessor } from './interfaces/IXSLTProcessor';
import { BasicMIDI } from 'spessasynth_core';
import { SaxonJSProcessor } from './SaxonJSProcessor';
import { WorkletSynthesizer as Synthetizer, Sequencer } from 'spessasynth_lib';
import { midiMessageTypes } from 'spessasynth_core';
import {
  binarySearch,
  parseMusicXml,
  unrollMusicXml,
  MusicXmlParseResult,
  fetish,
  debounce,
} from './helpers';
import { expandOrnaments } from './ornaments';
import { injectProgramChanges } from './InstrumentMapper';
import { type EngineMode, resolveEngine } from './engines/engine-types';
import { VirtuozoPerformance } from './engines/VirtuozoPerformance';
import { VirtuozoHD } from './engines/VirtuozoHD';
import { MidiWorkletBridge } from './engines/MidiWorkletBridge';

const DEFAULT_SFZ_BASE_URL = '/sfz';

const DEBOUNCE_THROTTLE = 100;

export type MeasureIndex = number;
export type MillisecsTimestamp = number;

export enum PlayerState {
  Stopped = 0,
  Playing,
  Paused,
}

/**
 * A structure holding the Player creation options.
 */
export interface PlayerOptions {
  /**
   * The HTML element containing the sheet, as DOM element object or its id.
   */
  container: HTMLDivElement | string;
  /**
   * The input MusicXML score, as text string or ArrayBuffer (e.g. for compressed MXL).
   */
  musicXml: ArrayBuffer | string;
  /**
   * An instance of ISheetRenderer interface used to render the score.
   */
  renderer: ISheetRenderer;
  /**
   * An instance of IMIDIConverter interface used to convert the score to MIDI.
   */
  converter: IMIDIConverter;
  /**
   * An instance of the MIDI output to send the note events.
   * Optional, default: local Web Audio synthesizer
   */
  output?: WebMidi.MIDIOutput | null;
  /**
   * URL of soundfont for local Web Audio synthesizer.
   * Optional, default: https://spessasus.github.io/SpessaSynth/soundfonts/GeneralUserGS.sf3
   */
  soundfontUri?: string;
  /**
   * URL of MusicXML unrolling transformation.
   * Optional, default: https://raw.githubusercontent.com/infojunkie/musicxml-midi/main/build/unroll.sef.json
   */
  unrollXslUri?: string;
  /**
   * URL of MusicXML => Timemap XSL transformation.
   * Optional, default: https://raw.githubusercontent.com/infojunkie/musicxml-midi/main/build/timemap.sef.json
   * Note that the code expects to find the file unroll.xsl / unroll.sef.json at the same path.
   */
  timemapXslUri?: string;
  /**
   * A flag to unroll the score before displaying it and playing it.
   * Optional, default: false
   */
  unroll?: boolean;
  /**
   * A flag to mute the player's MIDI output.
   * Optional, default: false
   * Can also be changed dynamically via Player.mute attribute.
   */
  mute?: boolean;
  /**
   * Repeat count. A value of Infinity means loop forever.
   * Optional, default: 1
   * Can also be changed dynamically via Player.repeat attribute.
   */
  repeat?: number;
  /**
   * Playback speed. A value of 1 means normal speed.
   * Optional, default: 1
   * Can also be changed dynamically via Player.velocity attribute.
   */
  velocity?: number;
  /**
   * A flag to render the score as a single horizontal system.
   * Optional, default: false
   */
  horizontal?: boolean;
  /**
   * A flag to center the browser window around the cursor.
   * Optional, default: true
   */
  followCursor?: boolean;
  /**
   * XSLT processor instance for XML processing.
   * Optional, default: new SaxonJSAdapter()
   */
  xsltProcessor?: IXSLTProcessor;
  /**
   * Audio engine mode.
   * - 'auto': detect device capabilities (default)
   * - 'performance': WASM real-time (OxiSynth SF2, instant playback)
   * - 'hd': WASM pre-rendered (SFZ sampler, orchestral quality)
   * Optional, default: 'auto'
   */
  engineMode?: EngineMode;
  /**
   * Scroll mode for vertical layout.
   * - 'system': scroll per system (jump when changing line)
   * - 'smooth': continuous scroll keeping the active note in the center third
   * Optional, default: 'system'
   */
  smoothScroll?: boolean;
}

const DEFAULT_PLAYER_OPTIONS = {
  engineMode: 'auto' as EngineMode,
  soundfontUri:
    'https://cdn.jsdelivr.net/gh/musescore/MuseScore@2.1/share/sound/FluidR3Mono_GM.sf3',
  unrollXslUri:
    'https://raw.githubusercontent.com/infojunkie/musicxml-midi/main/build/unroll.sef.json',
  timemapXslUri:
    'https://raw.githubusercontent.com/infojunkie/musicxml-midi/main/build/timemap.sef.json',
  output: null,
  unroll: false,
  mute: false,
  repeat: 1,
  velocity: 1,
  horizontal: false,
  followCursor: true,
  smoothScroll: false,
  xsltProcessor: new SaxonJSProcessor(),
};

export class Player {
  /**
   * Create a new instance of the player.
   *
   * @param options Player options.
   * @returns A new instance of the player, ready to play.
   * @throws Error exception with various error messages.
   */
  static async create(_options: PlayerOptions): Promise<Player> {
    // Fill in the default option values.
    const options: Required<PlayerOptions> = {
      ...DEFAULT_PLAYER_OPTIONS,
      ..._options,
    };

    // Create the inner sheet element.
    const container =
      typeof options.container === 'string'
        ? document.getElementById(options.container)
        : options.container;
    if (!container) {
      throw new Error('[Player.load] Failed to find container element.');
    }
    const sheet = document.createElement('div');
    sheet.className = 'player-sheet';
    container.appendChild(sheet);

    // Parse the incoming MusicXML and unroll it if needed.
    // INFO  xsltProcessor is orchestred from here
    // parseMusicXml and unrollMusicXml expect an instance of IXSLTProcessor
    // converter and renderer expect an instance of IXSLTProcessor
    try {
      const parseResult = await parseMusicXml(
        options.musicXml,
        options.xsltProcessor,
        {
          title: '//work/work-title/text()',
          version: '//score-partwise/@version',
        },
      );
      let musicXml = parseResult.musicXml;
      if (options.unroll) {
        musicXml = await unrollMusicXml(
          musicXml,
          options.unrollXslUri,
          options.xsltProcessor,
        );
      }

      // Create the synth element.
      const context = new AudioContext();
      await context.audioWorklet.addModule(
        new URL('spessasynth_processor.js', import.meta.url),
      );
      const soundfont = await (
        await fetish(options.soundfontUri)
      ).arrayBuffer();
      const synth = new Synthetizer(context);

      // Resolve the audio engine mode.
      const resolved = resolveEngine(options.engineMode);
      let performanceEngine: VirtuozoPerformance | null = null;
      let hdEngine: VirtuozoHD | null = null;
      let useWasmSynth = false;

      if (resolved === 'hd') {
        // HD mode: SpessaSynth for sequencer timing, VirtuozoHD for pre-rendered audio.
        // SpessaSynth still needs to connect somewhere (required internally).
        try {
          performanceEngine = new VirtuozoPerformance({
            soundfontUrl: options.soundfontUri,
          });
          const fxInput = performanceEngine.initFXOnly(context);
          synth.connect(fxInput);

          hdEngine = new VirtuozoHD({
            sfzBaseUrl: DEFAULT_SFZ_BASE_URL,
            onRenderProgress: (pct) =>
              console.info(`[Player] HD pre-render: ${pct}%`),
          });
          await hdEngine.init(context);
          console.info(
            '[Player] Audio engine: HD (SFZ orchestral + per-family FX)',
          );
        } catch (error) {
          console.warn(
            '[Player] HD init failed, falling back to Performance:',
            error,
          );
          hdEngine = null;
          // performanceEngine already set up above with FX chain
        }
      } else if (resolved === 'performance') {
        try {
          performanceEngine = new VirtuozoPerformance({
            soundfontUrl: options.soundfontUri,
          });

          // Try to init the full WASM worklet (OxiSynth)
          await performanceEngine.init(context);

          if (performanceEngine.isWasmReady) {
            synth.connect(context.createGain()); // dummy (SpessaSynth requires a connection)
            useWasmSynth = true;
            console.info('[Player] Audio engine: Performance (OxiSynth WASM)');
          } else {
            const fxInput = performanceEngine.getFXInputNode();
            if (fxInput) {
              synth.connect(fxInput);
            } else {
              synth.connect(context.destination);
            }
            console.info(
              '[Player] Audio engine: Performance (FX chain, SpessaSynth)',
            );
          }
        } catch (error) {
          console.warn(
            '[Player] Performance init failed, using FX fallback:',
            error,
          );
          try {
            performanceEngine = new VirtuozoPerformance({
              soundfontUrl: options.soundfontUri,
            });
            const fxInput = performanceEngine.initFXOnly(context);
            synth.connect(fxInput);
          } catch {
            synth.connect(context.destination);
            performanceEngine = null;
          }
        }
      } else {
        synth.connect(context.destination);
        console.info('[Player] Audio engine: fallback (direct SpessaSynth)');
      }

      // Load SoundFont into SpessaSynth (needed for Sequencer even in HD mode)
      await synth.soundBankManager.addSoundBank(soundfont, 'main');

      // Initialize the various objects.
      await options.converter.initialize(musicXml, options);
      await options.renderer.initialize(sheet, musicXml, options);

      // Finally, create the player instance.
      return new Player(
        options,
        sheet,
        parseResult,
        musicXml,
        synth,
        context,
        performanceEngine,
        useWasmSynth,
        hdEngine,
      );
    } catch (error) {
      console.error(`[Player.create] ${error}`);
      throw error;
    }
  }

  protected _sequencer: Sequencer;
  protected _midi: BasicMIDI;
  protected _observer: ResizeObserver;
  protected _duration: number;
  protected _state: PlayerState;
  protected _abortController: AbortController;
  protected _performanceEngine: VirtuozoPerformance | null;
  protected _hdEngine: VirtuozoHD | null;
  protected _midiBridge: MidiWorkletBridge | null = null;
  protected _loopStart: MillisecsTimestamp | null = null;
  protected _loopEnd: MillisecsTimestamp | null = null;
  protected _loopAcceleration: number = 0;
  protected _loopCurrentSpeed: number = 1;
  protected _loopBaseSpeed: number = 1;
  protected _metronomeMode: 'off' | 'count-in' | 'accompany' = 'off';
  protected _metronomeTimerId: number = 0;
  protected _metronomeBeatIndex: number = 0;
  protected _hdReady: boolean = false;
  protected _pendingSeekTime: number | undefined = undefined;

  protected constructor(
    protected _options: Required<PlayerOptions>,
    protected _sheet: HTMLElement,
    protected _parseResult: MusicXmlParseResult,
    protected _musicXml: string,
    protected _synthesizer: Synthetizer,
    protected _context: AudioContext,
    performanceEngine: VirtuozoPerformance | null = null,
    useWasmSynth = false,
    hdEngine: VirtuozoHD | null = null,
  ) {
    this._performanceEngine = performanceEngine;
    this._hdEngine = hdEngine;
    // Inform the renderer that we're here.
    this._options.renderer.player = this;

    // Create the MIDI player.
    this._state = PlayerState.Stopped;
    this._midi = Player._adjustMidiDuration(this._options.converter);

    // Expand ornaments (trills, mordents, turns) in the MIDI data.
    // This post-processes the MIDI to add note sequences that Verovio omits.
    try {
      const expandedMidi = expandOrnaments(
        this._musicXml,
        this._midi.writeMIDI(),
      );
      this._midi = BasicMIDI.fromArrayBuffer(expandedMidi);
    } catch (error) {
      console.warn(
        `[Player] Ornament expansion failed, using original MIDI:`,
        error,
      );
    }

    // Remap each MIDI track to its own channel so tracks can be muted independently.
    // Verovio often puts all parts on channel 0; we spread them across channels 0-15.
    // Channel 9 is reserved for drums and is skipped.
    Player._remapChannels(this._midi);

    // Inject program changes based on MusicXML instrument names when Verovio
    // doesn't include them (no <midi-program> in the MusicXML).
    // This must run AFTER _remapChannels so channels are correctly assigned.
    injectProgramChanges(this._musicXml, this._midi);

    this._duration = this._midi.duration * 1000;
    this._sequencer = new Sequencer(this._synthesizer);
    if (this._options.output) {
      this._sequencer.connectMIDIOutput(this._options.output);
    }
    this._sequencer.loadNewSongList([{ binary: this._midi.writeMIDI() }]);

    // When using OxiSynth WASM, route MIDI events from the Sequencer
    // to the worklet via a bridge, and mute SpessaSynth.
    if (useWasmSynth && this._performanceEngine) {
      const workletNode = this._performanceEngine.workletNode;
      if (workletNode) {
        this._midiBridge = new MidiWorkletBridge(workletNode);
        this._sequencer.connectMIDIOutput(this._midiBridge);
        // Mute SpessaSynth — only OxiSynth produces audio
        for (let i = 0; i < this._synthesizer.channelsAmount; i++) {
          this._synthesizer.muteChannel(i, true);
        }
        console.info(
          '[Player] MIDI bridge connected: Sequencer → OxiSynth WASM',
        );
      }
    }

    // HD mode: trigger pre-rendering of all tracks in the background.
    // The HD engine uses spessasynth_core in a Web Worker to render each
    // MIDI channel into a separate AudioBuffer. Once ready, playback uses
    // the pre-rendered buffers routed through per-family FX chains.
    if (this._hdEngine?.isInitialized) {
      const midiData = this._midi.writeMIDI();
      // Count channels with notes
      const channelsWithNotes = new Set<number>();
      const channelPrograms = new Map<number, number>();
      for (const track of this._midi.tracks) {
        if (!track?.events) continue;
        for (const ev of track.events) {
          const nibble = ev.statusByte & 0xf0;
          const ch = ev.statusByte & 0x0f;
          if (nibble === 0x90 && ev.data[1] > 0) channelsWithNotes.add(ch);
          if (nibble === 0xc0) channelPrograms.set(ch, ev.data[0]);
        }
      }

      this._hdEngine
        .loadInstruments(channelPrograms)
        .then(() => {
          console.info(
            `[Player] HD: loading SFZ instruments for ${channelPrograms.size} channels`,
          );
          return this._hdEngine!.renderAllTracks(
            midiData,
            new ArrayBuffer(0), // soundfont not needed for SFZ mode
            Math.max(16, ...Array.from(channelsWithNotes)) + 1,
          );
        })
        .then(() => {
          console.info(
            '[Player] HD pre-render complete — ready for HD playback',
          );
          this._hdReady = true;
          // Mute SpessaSynth — HD engine takes over audio
          for (let i = 0; i < this._synthesizer.channelsAmount; i++) {
            this._synthesizer.muteChannel(i, true);
          }
        })
        .catch((err) => {
          console.warn('[Player] HD pre-render failed:', err);
        });
    }

    // Initialize the playback options.
    this.mute = this._options.mute;
    this._sequencer.playbackRate = this._options.velocity;
    this._sequencer.loopCount = this._options.repeat;

    // Handling DOM events.
    this._observer = new ResizeObserver(
      debounce(() => {
        this._options.renderer.onResize();
      }, DEBOUNCE_THROTTLE),
    );
    this._observer.observe(this._sheet);
    this._abortController = new AbortController();
    window.addEventListener(
      'scroll',
      debounce((event) => {
        this._options.renderer.onEvent('scroll', event);
      }, 0),
      { signal: this._abortController.signal },
    );
  }

  /**
   * Destroy the instance by freeing all resources and disconnecting observers.
   */
  destroy(): void {
    // Never fail during destruction.
    try {
      this._sheet?.remove();
      this._observer?.disconnect();
      this._sequencer?.pause();
      this._options?.renderer?.destroy();
      this._abortController?.abort();
      this._performanceEngine?.disconnect();
      this._hdEngine?.disconnect();
    } catch (error) {
      console.error(`[Player.destroy] ${error}`);
    }
  }

  /**
   * Advance the playback and visual cursor to a given location.
   *
   * @param measureIndex Measure index (0-based)
   * @param measureStart Timestamp of measure onset in real time (ms)
   * @param measureOffset Timestamp offset within measure (ms)
   */
  moveTo(
    measureIndex: MeasureIndex,
    measureStart: MillisecsTimestamp,
    measureOffset: MillisecsTimestamp,
  ) {
    // Find the closest instance of the measure based on current playback position.
    const position = this.position - measureOffset;
    const sorted = this._options.converter.timemap
      .filter((e) => e.measure == measureIndex)
      .sort((a, b) => {
        const a_distance = Math.abs(a.timestamp - position);
        const b_distance = Math.abs(b.timestamp - position);
        return b_distance - a_distance;
      });
    const entry = sorted[sorted.length - 1];

    // Store the target timestamp for when play() is called next.
    if (entry) {
      this._pendingSeekTime = (entry.timestamp + measureOffset - 1) / 1000;
    }

    // If currently playing, seek the sequencer immediately.
    // Otherwise, just move the cursor — the user will press Play to resume.
    if (this._state === PlayerState.Playing && entry) {
      this._sequencer.currentTime = this._pendingSeekTime!;
      this._pendingSeekTime = undefined;
    }

    // Set the cursor position.
    this._options.renderer.moveTo(measureIndex, measureStart, measureOffset);
  }

  /**
   * Start playback.
   */
  play() {
    const synchronizeMidi = () => {
      if (this.state !== PlayerState.Playing) return;

      // A-B loop: if playback has reached point B, jump back to point A.
      if (
        this._loopStart !== null &&
        this._loopEnd !== null &&
        this.position >= this._loopEnd
      ) {
        this._sequencer.currentTime = this._loopStart / 1000;
        // Accelerate on each loop iteration.
        if (this._loopAcceleration > 0) {
          this._loopCurrentSpeed +=
            this._loopBaseSpeed * (this._loopAcceleration / 100);
          this._sequencer.playbackRate = this._loopCurrentSpeed;
        }
      }

      // Lookup the current measure number by binary-searching the timemap.
      // TODO Optimize search by starting at current measure.
      const timestamp = this.position;
      const index = binarySearch(
        this._options.converter.timemap,
        {
          measure: 0,
          timestamp,
          duration: 0,
        },
        (a, b) => {
          const d = a.timestamp - b.timestamp;
          if (Math.abs(d) < Number.EPSILON) return 0;
          return d;
        },
      );

      // Update the cursors and listeners.
      const entry =
        this._options.converter.timemap[
          index >= 0 ? index : Math.max(0, -index - 2)
        ];

      this._options.renderer.moveTo(
        entry.measure,
        entry.timestamp,
        Math.max(0, timestamp - entry.timestamp),
        entry.duration,
      );

      // Schedule next cursor movement.
      requestAnimationFrame(synchronizeMidi);
    };

    // Apply pending seek position from a click-to-seek before playback starts.
    if (this._pendingSeekTime !== undefined) {
      this._sequencer.currentTime = this._pendingSeekTime;
      if (this._hdReady && this._hdEngine) {
        this._hdEngine.seek(this._pendingSeekTime);
      }
      this._pendingSeekTime = undefined;
    }

    // Activate the MIDI player.
    if (
      this._metronomeMode === 'count-in' ||
      this._metronomeMode === 'accompany'
    ) {
      // Count-in first, then play
      this._context.resume().then(() => {
        this.playWithCountIn(() => {
          this._state = PlayerState.Playing;
          this._sequencer.play();
          if (this._hdReady && this._hdEngine) {
            this._hdEngine.play(this._sequencer.currentTime);
          }
          requestAnimationFrame(synchronizeMidi);
          if (this._metronomeMode === 'accompany') {
            this._startMetronomeAccompany();
          }
        });
      });
    } else {
      this._context.resume().then(() => {
        this._state = PlayerState.Playing;
        requestAnimationFrame(synchronizeMidi);
        this._sequencer.play();
        if (this._hdReady && this._hdEngine) {
          this._hdEngine.play(this._sequencer.currentTime);
        }
      });
    }
  }

  /**
   * Pause playback.
   */
  pause() {
    this._state = PlayerState.Paused;
    this._sequencer.pause();
    if (this._hdReady && this._hdEngine) {
      this._hdEngine.pause();
    }
    this._stopMetronome();
  }

  /**
   * Stop playback and rewind to start.
   */
  rewind() {
    this._sequencer.currentTime = 0;
    if (this._hdReady && this._hdEngine) {
      this._hdEngine.seek(0);
    }
    this._options.renderer.moveTo(0, 0, 0);
  }

  /**
   * Seek to a given timestamp (ms) and update both playback position and cursor.
   */
  seekTo(timestamp: MillisecsTimestamp) {
    const ts = Math.max(0, Math.min(timestamp, this._duration - 1));
    this._sequencer.currentTime = ts / 1000;
    if (this._hdReady && this._hdEngine) {
      this._hdEngine.seek(ts / 1000);
    }

    // Find the measure at this timestamp.
    const index = binarySearch(
      this._options.converter.timemap,
      { measure: 0, timestamp: ts, duration: 0 },
      (a, b) => {
        const d = a.timestamp - b.timestamp;
        if (Math.abs(d) < Number.EPSILON) return 0;
        return d;
      },
    );
    const entry =
      this._options.converter.timemap[
        index >= 0 ? index : Math.max(0, -index - 2)
      ];
    this._options.renderer.moveTo(
      entry.measure,
      entry.timestamp,
      Math.max(0, ts - entry.timestamp),
      entry.duration,
    );
  }

  /**
   * The version numbers of the player components.
   */
  get version(): Record<string, string> {
    return {
      player: `${pkg.name} v${pkg.version}`,
      renderer: this._options.renderer.version,
      converter: this._options.converter.version,
      sequencer: `spessasynth_lib v${pkg_lock.packages['node_modules/spessasynth_lib'].version}`,
    };
  }

  /**
   * The MusicXML score.
   */
  get musicXml(): string {
    return this._musicXml;
  }

  /**
   * The MIDI buffer.
   */
  get midi(): ArrayBuffer {
    return this._midi.writeMIDI();
  }

  /**
   * The player state.
   */
  get state(): PlayerState {
    return this._state;
  }

  /**
   * The score title (can be blank).
   */
  get title(): string {
    return this._parseResult.queries['title'].result ?? '';
  }

  /**
   * The duration of the score/MIDI file (ms).
   */
  get duration(): number {
    return this._duration;
  }

  /**
   * Current position of the player (ms).
   */
  get position(): number {
    return Math.max(
      0,
      Math.min(this._sequencer.currentTime * 1000, this._duration - 1),
    );
  }

  /**
   * Repeat count. A value of Infinity means loop forever.
   */
  set repeat(value: number) {
    this._sequencer.loopCount = value;
  }

  /**
   * Set an A-B loop between two timestamps (ms).
   * The player will jump back to loopStart when it reaches loopEnd.
   */
  setLoop(loopStart: MillisecsTimestamp, loopEnd: MillisecsTimestamp) {
    this._loopStart = Math.max(0, loopStart);
    this._loopEnd = Math.min(loopEnd, this._duration);
  }

  /**
   * Set the acceleration percentage for the A-B loop.
   * 0 = no acceleration, 10 = +10% speed per loop iteration.
   */
  set loopAcceleration(percent: number) {
    this._loopAcceleration = Math.max(0, percent);
    // Reset speed to current playback rate when changing acceleration.
    this._loopBaseSpeed = this._sequencer.playbackRate;
    this._loopCurrentSpeed = this._sequencer.playbackRate;
  }

  /**
   * Get the current loop speed multiplier.
   */
  get loopCurrentSpeed(): number {
    return this._loopCurrentSpeed;
  }

  /**
   * Set an A-B loop between two measure numbers (1-based, inclusive).
   * Returns true if the measures were found and the loop was set.
   */
  setLoopMeasures(startMeasure: number, endMeasure: number): boolean {
    const timemap = this._options.converter.timemap;
    const startEntry = timemap.find((e) => e.measure === startMeasure - 1);
    const endEntry = timemap.find((e) => e.measure === endMeasure - 1);
    if (!startEntry || !endEntry) return false;
    this.setLoop(startEntry.timestamp, endEntry.timestamp + endEntry.duration);
    // Jump to the start of the loop.
    this._sequencer.currentTime = startEntry.timestamp / 1000;
    this._options.renderer.moveTo(startEntry.measure, startEntry.timestamp, 0);
    // Highlight looped measures on the score.
    this._highlightMeasures(startMeasure - 1, endMeasure - 1);
    return true;
  }

  /**
   * Clear the A-B loop.
   */
  clearLoop() {
    // Restore speed to base before clearing.
    if (this._loopAcceleration > 0) {
      this._sequencer.playbackRate = this._loopBaseSpeed;
    }
    this._loopStart = null;
    this._loopEnd = null;
    this._loopAcceleration = 0;
    this._loopCurrentSpeed = this._loopBaseSpeed;
    this._clearHighlight();
  }

  /**
   * Add a colored overlay on measures within the loop range.
   */
  protected _highlightMeasures(startIndex: number, endIndex: number) {
    this._clearHighlight();
    const measures = this._sheet.querySelectorAll('g.measure');
    measures.forEach((g, i) => {
      if (i < startIndex || i > endIndex) return;
      const bbox = (g as SVGGraphicsElement).getBBox();
      const rect = document.createElementNS(
        'http://www.w3.org/2000/svg',
        'rect',
      );
      rect.setAttribute('x', String(bbox.x));
      rect.setAttribute('y', String(bbox.y));
      rect.setAttribute('width', String(bbox.width));
      rect.setAttribute('height', String(bbox.height));
      rect.setAttribute('fill', 'rgba(249, 115, 22, 0.12)');
      rect.setAttribute('rx', '8');
      rect.classList.add('loop-highlight');
      g.insertBefore(rect, g.firstChild);
    });
  }

  /**
   * Remove all loop highlight overlays from the score.
   */
  protected _clearHighlight() {
    this._sheet
      ?.querySelectorAll('.loop-highlight')
      .forEach((el) => el.remove());
  }

  /**
   * The total number of measures in the score.
   */
  get measureCount(): number {
    const timemap = this._options.converter.timemap;
    let max = 0;
    for (const entry of timemap) {
      if (entry.measure + 1 > max) max = entry.measure + 1;
    }
    return max;
  }

  /**
   * A flag to mute the player's MIDI output.
   */
  set mute(value: boolean) {
    for (let i = 0; i < this._synthesizer.channelsAmount; i++) {
      this._synthesizer.muteChannel(i, value);
    }
  }

  /**
   * Playback speed. A value of 1 means normal speed.
   */
  set velocity(value: number) {
    this._sequencer.playbackRate = value;
    if (this._hdReady && this._hdEngine) {
      this._hdEngine.playbackRate = value;
    }
  }

  /**
   * MIDI output. A value of undefined means internal synth.
   */
  set output(output: WebMidi.MIDIOutput | undefined) {
    this._sequencer.connectMIDIOutput(output);
  }

  /**
   * The number of MIDI channels used by the score.
   */
  get channelsAmount(): number {
    return this._synthesizer.channelsAmount;
  }

  /**
   * Mute or unmute a specific MIDI channel.
   */
  muteChannel(channel: number, muted: boolean): void {
    this._synthesizer.muteChannel(channel, muted);
  }

  /**
   * Set the volume of a specific MIDI channel (0-1).
   */
  setChannelVolume(channel: number, volume: number): void {
    this._synthesizer.controllerChange(channel, 7, Math.round(volume * 127));
  }

  /**
   * Change the instrument (GM program) on a specific MIDI channel.
   */
  programChange(channel: number, program: number): void {
    this._synthesizer.programChange(channel, program);
    // Also forward to WASM worklet if active
    this._performanceEngine?.sendMidiEvent({
      type: 'programChange',
      channel,
      data: [program],
    });
  }

  /**
   * Get the MIDI data for track/channel inspection.
   */
  get midiData(): BasicMIDI {
    return this._midi;
  }

  /**
   * Get tempo (BPM) and time signature from the score.
   */
  get metronomeInfo(): {
    bpm: number;
    beatsPerMeasure: number;
    beatDurationMs: number;
  } {
    const bpm = this._midi.tempoChanges[0]?.tempo ?? 120;
    // Extract time signature from MusicXML
    let beatsPerMeasure = 4;
    try {
      const match = this._musicXml.match(/<beats>(\d+)<\/beats>/);
      if (match) beatsPerMeasure = parseInt(match[1], 10);
    } catch {
      /* use default */
    }
    const beatDurationMs = 60000 / bpm;
    return { bpm, beatsPerMeasure, beatDurationMs };
  }

  /**
   * Set the metronome mode.
   */
  set metronomeMode(mode: 'off' | 'count-in' | 'accompany') {
    this._metronomeMode = mode;
    if (mode === 'off') {
      this._stopMetronome();
    }
  }

  get metronomeMode(): 'off' | 'count-in' | 'accompany' {
    return this._metronomeMode;
  }

  /**
   * Play a metronome click sound.
   * Downbeat: louder, higher pitch, longer decay.
   * Other beats: softer, lower pitch.
   */
  protected _clickMetronome(isDownbeat: boolean) {
    const osc = this._context.createOscillator();
    const gain = this._context.createGain();
    osc.type = 'triangle';
    osc.frequency.value = isDownbeat ? 1400 : 800;
    const volume = isDownbeat ? 0.5 : 0.25;
    const decay = isDownbeat ? 0.12 : 0.06;
    gain.gain.setValueAtTime(volume, this._context.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      0.001,
      this._context.currentTime + decay,
    );
    osc.connect(gain);
    gain.connect(this._context.destination);
    osc.start(this._context.currentTime);
    osc.stop(this._context.currentTime + decay);
  }

  /**
   * Start the metronome accompaniment (clicks synchronized with playback).
   * Uses the sequencer's current time to stay in sync with the music.
   */
  protected _startMetronomeAccompany() {
    this._stopMetronome();
    const { beatsPerMeasure, beatDurationMs } = this.metronomeInfo;

    // Play the downbeat of measure 1 immediately
    this._clickMetronome(true);
    let lastBeatPlayed = 0;

    const tick = () => {
      if (
        this._state !== PlayerState.Playing ||
        this._metronomeMode !== 'accompany'
      )
        return;

      // Calculate which beat we're on based on actual playback position
      const positionMs = this._sequencer.currentTime * 1000;
      const currentBeat = Math.floor(positionMs / beatDurationMs);

      // Play click only when we enter a new beat
      if (currentBeat !== lastBeatPlayed && currentBeat >= 0) {
        const isDownbeat = currentBeat % beatsPerMeasure === 0;
        this._clickMetronome(isDownbeat);
        lastBeatPlayed = currentBeat;
      }

      // Check frequently (every 10ms) to stay tight with the beat
      this._metronomeTimerId = window.setTimeout(tick, 10);
    };
    // Start polling after a short delay (first beat already played)
    this._metronomeTimerId = window.setTimeout(tick, 10);
  }

  /**
   * Play a 2-measure count-in, then call onComplete when the music should start.
   * Plays 2 full measures of clicks, then waits one beat duration
   * so the downbeat of the first measure of music falls in the right place.
   */
  playWithCountIn(onComplete: () => void) {
    const { beatsPerMeasure, beatDurationMs } = this.metronomeInfo;
    const totalBeats = beatsPerMeasure * 2;
    let beat = 0;
    const tick = () => {
      if (beat < totalBeats) {
        const isDownbeat = beat % beatsPerMeasure === 0;
        this._clickMetronome(isDownbeat);
        beat++;
        this._metronomeTimerId = window.setTimeout(tick, beatDurationMs);
      } else {
        // Wait one beat after the last click, then start the music
        this._metronomeTimerId = window.setTimeout(onComplete, beatDurationMs);
      }
    };
    tick();
  }

  protected _stopMetronome() {
    if (this._metronomeTimerId) {
      clearTimeout(this._metronomeTimerId);
      this._metronomeTimerId = 0;
    }
  }

  /**
   * Adjust the incoming MIDI file by inserting a no-op CC message at the end of the last measure
   * based on the durations reported by the timemap. This forces the MIDI player to end on the
   * measure boundary.
   *
   * @see https://github.com/spessasus/SpessaSynth/discussions/176
   */
  /**
   * Remap MIDI tracks so each track with notes gets its own unique channel.
   * This allows per-track mute/volume control via the synthesizer.
   * Channel 9 (drums) is skipped.
   */
  protected static _remapChannels(midi: BasicMIDI): void {
    // Find tracks that contain note events
    const trackChannelMap = new Map<number, number>();
    let nextChannel = 0;

    for (let t = 0; t < midi.tracks.length; t++) {
      const track = midi.tracks[t];
      if (!track?.events) continue;
      let hasNotes = false;

      for (const ev of track.events) {
        const statusNibble = ev.statusByte & 0xf0;
        if (statusNibble === 0x90 && ev.data[1] > 0) {
          hasNotes = true;
          break;
        }
      }

      if (!hasNotes) continue;

      // Assign a unique channel to this track
      if (nextChannel === 9) nextChannel++; // skip drums channel
      // Multi-port: allow channels beyond 15 for WASM engines
      // SpessaSynth and OxiSynth support unlimited channels
      if (nextChannel > 255) break; // safety limit

      trackChannelMap.set(t, nextChannel);
      nextChannel++;
    }

    // Rewrite channel in all channel-voice messages for remapped tracks
    const channelMessageTypes = [
      0x80,
      0x90,
      0xa0,
      0xb0,
      0xc0,
      0xd0,
      0xe0, // noteOff, noteOn, polyAT, CC, PC, chanAT, pitchBend
    ];

    for (const [trackIdx, newChannel] of trackChannelMap) {
      const track = midi.tracks[trackIdx];
      if (!track?.events) continue;
      for (const ev of track.events) {
        const statusNibble = ev.statusByte & 0xf0;
        if (channelMessageTypes.includes(statusNibble)) {
          // Replace the channel nibble
          ev.statusByte = (statusNibble | newChannel) as any;
        }
      }
      // Update the track's channel set
      track.channels.clear();
      track.channels.add(newChannel);
    }

    midi.flush();
  }

  protected static _adjustMidiDuration(converter: IMIDIConverter): BasicMIDI {
    const midi = BasicMIDI.fromArrayBuffer(converter.midi);
    const duration = converter.timemap.reduce(
      (duration, entry) => duration + entry.duration,
      0,
    );
    const ticks = Math.round(
      duration / (60000 / midi.tempoChanges[0].tempo / midi.timeDivision),
    );
    midi.tracks[0].pushEvent({
      ticks,
      statusByte: midiMessageTypes.controllerChange,
      data: new Uint8Array([50, 0]),
    });
    midi.flush();
    return midi;
  }
}
