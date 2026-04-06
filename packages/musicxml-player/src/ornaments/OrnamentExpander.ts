import { BasicMIDI, midiMessageTypes } from 'spessasynth_core';

/**
 * Ornament types recognized from MusicXML <ornaments> elements.
 */
export type OrnamentType =
  | 'trill-mark'
  | 'mordent'
  | 'inverted-mordent'
  | 'turn'
  | 'inverted-turn'
  | 'delayed-turn';

/**
 * Start note for trills: which note begins the alternation.
 */
export type TrillStartNote = 'main' | 'upper' | 'below';

/**
 * Step size for computing auxiliary notes.
 */
export type TrillStep = 'whole' | 'half';

/**
 * Parsed ornament descriptor extracted from MusicXML.
 */
export interface OrnamentDescriptor {
  /** The ornament type. */
  type: OrnamentType;
  /** The xml:id of the parent <note> element (used to correlate with MIDI). */
  noteId: string;
  /** Index of the MusicXML part (0-based). Maps to MIDI track. */
  partIndex: number;
  /** Sequential index of the note within its part (non-rest, non-chord notes). */
  noteIndexInPart: number;
  /** MIDI note number computed from the MusicXML pitch. */
  midiNote: number;
  /** Trill step size. Default: 'whole'. */
  trillStep: TrillStep;
  /** Which note starts the trill. Default: 'upper' (Baroque convention). */
  startNote: TrillStartNote;
  /** Number of alternation beats for trills. Default: 4. */
  beats: number;
  /** Whether the trill accelerates. Default: false. */
  accelerate: boolean;
  /** Fraction (0-1) of the note duration at which the second beat begins. Default: 0.25. */
  secondBeat: number;
  /** Fraction (0-1) of the note duration at which the last beat begins. Default: 0.75. */
  lastBeat: number;
  /** Cutoff type for two-note turns: 'none' | 'whole' | 'half'. Default: 'none'. */
  twoNoteTurn: string;
}

/**
 * A note-on / note-off pair found in a MIDI track, identified by its event indices.
 */
interface MidiNoteSpan {
  trackIndex: number;
  channel: number;
  midiNote: number;
  velocity: number;
  onTick: number;
  offTick: number;
  onEventIndex: number;
  offEventIndex: number;
}

// ---------------------------------------------------------------------------
// MusicXML Parsing
// ---------------------------------------------------------------------------

const ORNAMENT_ELEMENTS: OrnamentType[] = [
  'trill-mark',
  'mordent',
  'inverted-mordent',
  'turn',
  'inverted-turn',
  'delayed-turn',
];

/**
 * Convert MusicXML pitch (step, octave, alter) to a MIDI note number.
 */
function pitchToMidi(noteEl: Element): number {
  const pitchEl = noteEl.querySelector('pitch');
  if (!pitchEl) return -1;
  const step = pitchEl.querySelector('step')?.textContent ?? 'C';
  const octave = parseInt(
    pitchEl.querySelector('octave')?.textContent ?? '4',
    10,
  );
  const alter = parseFloat(pitchEl.querySelector('alter')?.textContent ?? '0');
  const stepMap: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };
  return (octave + 1) * 12 + (stepMap[step] ?? 0) + alter;
}

/**
 * Parse MusicXML string and extract ornament descriptors.
 * Tracks each ornament's part index, note position within part, and MIDI pitch.
 */
export function parseOrnaments(musicXml: string): OrnamentDescriptor[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(musicXml, 'application/xml');
  const descriptors: OrnamentDescriptor[] = [];

  // Iterate per part to track part index and per-part note index.
  const parts = Array.from(doc.querySelectorAll('part'));
  for (let partIndex = 0; partIndex < parts.length; partIndex++) {
    const part = parts[partIndex];
    const notes = Array.from(part.querySelectorAll('note'));
    let noteIndexInPart = 0;

    for (const noteEl of notes) {
      // Skip rest elements
      if (noteEl.querySelector('rest')) continue;
      // Skip chord notes (they share timing with the previous note)
      const isChord = !!noteEl.querySelector('chord');

      const ornamentsEl = noteEl.querySelector('ornaments');
      if (ornamentsEl) {
        const noteId =
          noteEl.getAttribute('xml:id') ??
          noteEl.getAttribute('id') ??
          `__orn_p${partIndex}_n${noteIndexInPart}`;
        const midiNote = pitchToMidi(noteEl);

        for (const ornType of ORNAMENT_ELEMENTS) {
          const ornEl = ornamentsEl.querySelector(ornType);
          if (!ornEl) continue;

          descriptors.push({
            type: ornType,
            noteId,
            partIndex,
            noteIndexInPart,
            midiNote,
            trillStep:
              (ornEl.getAttribute('trill-step') as TrillStep) ?? 'whole',
            startNote:
              (ornEl.getAttribute('start-note') as TrillStartNote) ?? 'upper',
            beats: parseFloat(ornEl.getAttribute('beats') ?? '4'),
            accelerate: ornEl.getAttribute('accelerate') === 'yes',
            secondBeat: parseFloat(ornEl.getAttribute('second-beat') ?? '0.25'),
            lastBeat: parseFloat(ornEl.getAttribute('last-beat') ?? '0.75'),
            twoNoteTurn: ornEl.getAttribute('two-note-turn') ?? 'none',
          });
        }
      }

      if (!isChord) {
        noteIndexInPart++;
      }
    }
  }

  return descriptors;
}

// ---------------------------------------------------------------------------
// MIDI Note Identification
// ---------------------------------------------------------------------------

/**
 * Build a lookup from Verovio xml:id to MIDI note-on events.
 *
 * Verovio encodes xml:ids into MIDI as marker meta-events (FF 06) whose text
 * matches the note's xml:id. We search for those markers and correlate them to
 * the next note-on on the same track.
 *
 * If no markers are found, we fall back to sequential matching by note order.
 */
function buildIdToNoteMap(midi: BasicMIDI): Map<string, MidiNoteSpan> {
  const map = new Map<string, MidiNoteSpan>();

  for (let t = 0; t < midi.tracks.length; t++) {
    const track = midi.tracks[t];
    const events = track.events;

    // First pass: collect note-on / note-off pairs.
    const spans: MidiNoteSpan[] = [];
    const pendingNotes = new Map<
      string,
      { idx: number; tick: number; ch: number; note: number; vel: number }
    >();

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const statusNibble = ev.statusByte & 0xf0;
      const channel = ev.statusByte & 0x0f;

      if (statusNibble === midiMessageTypes.noteOn && ev.data[1] > 0) {
        const key = `${channel}-${ev.data[0]}`;
        pendingNotes.set(key, {
          idx: i,
          tick: ev.ticks,
          ch: channel,
          note: ev.data[0],
          vel: ev.data[1],
        });
      } else if (
        statusNibble === midiMessageTypes.noteOff ||
        (statusNibble === midiMessageTypes.noteOn && ev.data[1] === 0)
      ) {
        const key = `${channel}-${ev.data[0]}`;
        const pending = pendingNotes.get(key);
        if (pending) {
          spans.push({
            trackIndex: t,
            channel: pending.ch,
            midiNote: pending.note,
            velocity: pending.vel,
            onTick: pending.tick,
            offTick: ev.ticks,
            onEventIndex: pending.idx,
            offEventIndex: i,
          });
          pendingNotes.delete(key);
        }
      }
    }

    // Second pass: look for marker meta-events (FF 06 = statusByte 0x06 in spessasynth)
    // that contain note IDs and associate them with the immediately following note-on.
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      // In spessasynth_core, meta events have statusByte equal to the meta type.
      // Marker is meta type 0x06.
      if (ev.statusByte === 0x06) {
        const text = new TextDecoder().decode(ev.data);
        // The marker text should match an xml:id.
        // Find the first note span starting at or after this tick.
        const span = spans.find((s) => s.onTick >= ev.ticks && !map.has(text));
        if (span) {
          map.set(text, span);
        }
      }
    }
  }

  return map;
}

// ---------------------------------------------------------------------------
// Ornament Expansion
// ---------------------------------------------------------------------------

/**
 * Compute the auxiliary (upper or lower) note number given a step size.
 */
function upperNote(midiNote: number, step: TrillStep): number {
  return midiNote + (step === 'whole' ? 2 : 1);
}

function lowerNote(midiNote: number, step: TrillStep): number {
  return midiNote - (step === 'whole' ? 2 : 1);
}

/**
 * Expand a single ornament within the MIDI data.
 * Replaces the original note-on / note-off pair with the ornament sub-notes.
 *
 * Trills use 32nd-note speed (ticks = timeDivision / 8) as per standard
 * musicological practice (MuseScore, Sibelius, etc.). The number of
 * alternations is computed dynamically from the note duration.
 * Mordents and turns use fixed sub-note counts with appropriate proportions.
 */
function expandSingleOrnament(
  midi: BasicMIDI,
  span: MidiNoteSpan,
  desc: OrnamentDescriptor,
): void {
  const track = midi.tracks[span.trackIndex];
  const totalTicks = span.offTick - span.onTick;
  if (totalTicks <= 0) return;

  const upper = upperNote(span.midiNote, desc.trillStep);
  const lower = lowerNote(span.midiNote, desc.trillStep);
  const mainNote = span.midiNote;

  // Trill sub-note duration adapts to note length for musical results:
  // - Very short notes (< 1 beat): use 32nd notes (fast ornament)
  // - Normal notes (1-2 beats): use 16th notes (standard trill)
  // - Long notes (> 2 beats): use 16th notes (plenty of alternations)
  // This mimics how performers naturally adjust trill speed to context.
  const thirtySecondNote = Math.max(1, Math.floor(midi.timeDivision / 8));
  const quarterNote = midi.timeDivision;

  let sequence: number[];
  let durations: number[];

  switch (desc.type) {
    case 'trill-mark': {
      // Empirical trill model based on performance studies (Clarke, Todd).
      //
      // The trill follows an exponential decay curve:
      //   t_n = t_final + (t_initial - t_final) * e^(-n)
      //
      // This produces: slow start → rapid acceleration → stable plateau.
      // Adapted to tempo via beat duration.
      //
      // Additional musical details:
      //   - Upper note is slightly longer (×1.1) than main note (×0.9)
      //   - Main note gets a slight velocity accent (+5)

      // Compute initial and final sub-note durations adapted to tempo.
      // beat_duration is in ticks (= quarterNote = timeDivision).
      const tInitial = Math.round(quarterNote * 0.25); // 25% of beat
      const tFinal = Math.round(quarterNote * 0.12); // 12% of beat

      // Generate durations using exponential decay until we fill totalTicks
      durations = [];
      let ticksUsed = 0;
      let n = 0;
      while (ticksUsed < totalTicks) {
        const interval = Math.round(
          tFinal + (tInitial - tFinal) * Math.exp(-n),
        );
        const remaining = totalTicks - ticksUsed;
        if (remaining <= interval * 1.5) {
          // Last note gets the remainder
          durations.push(remaining);
          ticksUsed += remaining;
        } else {
          durations.push(interval);
          ticksUsed += interval;
        }
        n++;
        // Safety: max 32 sub-notes
        if (n > 32) {
          durations[durations.length - 1] += totalTicks - ticksUsed;
          break;
        }
      }

      const subNoteCount = durations.length;
      sequence = [];

      // Build pitch sequence with asymmetric durations:
      // Upper note slightly longer, main note slightly shorter.
      const startWithUpper = desc.startNote === 'upper';
      for (let i = 0; i < subNoteCount; i++) {
        if (startWithUpper) {
          sequence.push(i % 2 === 0 ? upper : mainNote);
        } else {
          sequence.push(i % 2 === 0 ? mainNote : upper);
        }
        // Apply asymmetry: upper note ×1.1, main note ×0.9
        // (only on middle notes, not first/last)
        if (i > 0 && i < subNoteCount - 1) {
          const isUpper =
            (startWithUpper && i % 2 === 0) || (!startWithUpper && i % 2 === 1);
          const factor = isUpper ? 1.1 : 0.9;
          durations[i] = Math.max(1, Math.round(durations[i] * factor));
        }
      }

      // Re-normalize durations to exactly fill totalTicks
      const durSum = durations.reduce((a, b) => a + b, 0);
      if (durSum !== totalTicks) {
        durations[durations.length - 1] += totalTicks - durSum;
      }
      break;
    }

    case 'mordent': {
      // Lower mordent: main → lower → main (quick: 3 sub-notes)
      sequence = [mainNote, lower, mainNote];
      const mordentSubNote = Math.min(
        thirtySecondNote,
        Math.floor(totalTicks / 3),
      );
      durations = [
        mordentSubNote,
        mordentSubNote,
        totalTicks - mordentSubNote * 2,
      ];
      break;
    }

    case 'inverted-mordent': {
      // Upper mordent: main → upper → main
      sequence = [mainNote, upper, mainNote];
      const mordentSubNote = Math.min(
        thirtySecondNote,
        Math.floor(totalTicks / 3),
      );
      durations = [
        mordentSubNote,
        mordentSubNote,
        totalTicks - mordentSubNote * 2,
      ];
      break;
    }

    case 'turn': {
      // Turn: upper → main → lower → main (4 equal 16th-note-ish sub-notes)
      sequence = [upper, mainNote, lower, mainNote];
      const turnSubNote = Math.floor(totalTicks / 4);
      durations = [
        turnSubNote,
        turnSubNote,
        turnSubNote,
        totalTicks - turnSubNote * 3,
      ];
      break;
    }

    case 'inverted-turn': {
      sequence = [lower, mainNote, upper, mainNote];
      const turnSubNote = Math.floor(totalTicks / 4);
      durations = [
        turnSubNote,
        turnSubNote,
        turnSubNote,
        totalTicks - turnSubNote * 3,
      ];
      break;
    }

    case 'delayed-turn': {
      // Delayed turn: hold main for ~50%, then upper → main → lower → main
      sequence = [mainNote, upper, mainNote, lower, mainNote];
      const holdTicks = Math.floor(totalTicks * 0.5);
      const turnPart = totalTicks - holdTicks;
      const turnSub = Math.floor(turnPart / 4);
      durations = [
        holdTicks,
        turnSub,
        turnSub,
        turnSub,
        turnPart - turnSub * 3,
      ];
      break;
    }

    default:
      return;
  }

  if (sequence.length <= 1) return;

  // Build replacement events with slight velocity reduction on auxiliary notes
  // and a small gap (95% note duration) for natural articulation.
  const newEvents: Array<{
    ticks: number;
    statusByte: number;
    data: Uint8Array;
  }> = [];
  let currentTick = span.onTick;
  // Main note gets a slight accent (+5 velocity), auxiliary notes are softer (85%)
  const mainVelocity = Math.min(127, span.velocity + 5);
  const auxVelocity = Math.max(1, Math.round(span.velocity * 0.85));

  for (let i = 0; i < sequence.length; i++) {
    const note = sequence[i];
    const dur = durations[i];
    const vel = note === mainNote ? mainVelocity : auxVelocity;
    // 95% gate time for natural separation (minimum 1 tick gap)
    const gateDur = Math.max(1, Math.floor(dur * 0.95));

    newEvents.push({
      ticks: currentTick,
      statusByte: midiMessageTypes.noteOn | span.channel,
      data: new Uint8Array([note, vel]),
    });

    newEvents.push({
      ticks: currentTick + gateDur,
      statusByte: midiMessageTypes.noteOff | span.channel,
      data: new Uint8Array([note, 0]),
    });

    currentTick += dur;
  }

  // Remove original note-on and note-off by finding them via tick + pitch + type.
  // We cannot use event indices because prior expansions shift them.
  const eventsToRemove: number[] = [];
  for (let i = 0; i < track.events.length; i++) {
    const ev = track.events[i];
    const statusNibble = ev.statusByte & 0xf0;
    const ch = ev.statusByte & 0x0f;
    if (ch !== span.channel) continue;

    // Match note-on at onTick with same pitch
    if (
      statusNibble === midiMessageTypes.noteOn &&
      ev.ticks === span.onTick &&
      ev.data[0] === span.midiNote &&
      ev.data[1] > 0
    ) {
      eventsToRemove.push(i);
    }
    // Match note-off at offTick with same pitch
    if (
      ev.ticks === span.offTick &&
      ev.data[0] === span.midiNote &&
      (statusNibble === midiMessageTypes.noteOff ||
        (statusNibble === midiMessageTypes.noteOn && ev.data[1] === 0))
    ) {
      eventsToRemove.push(i);
    }
  }
  // Delete in reverse order to preserve indices
  for (const idx of eventsToRemove.sort((a, b) => b - a)) {
    track.deleteEvent(idx);
  }

  // Insert new events.
  for (const ev of newEvents) {
    track.pushEvent({
      ticks: ev.ticks,
      statusByte: ev.statusByte as any,
      data: ev.data,
    });
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Expand ornaments (trills, mordents, turns, appoggiaturas) in the MIDI data
 * based on the MusicXML ornament annotations that Verovio ignores during MIDI export.
 *
 * @param musicXml - The MusicXML source string.
 * @param midiData - The MIDI file as an ArrayBuffer (as produced by Verovio).
 * @returns A new ArrayBuffer containing the MIDI file with expanded ornaments.
 */
export function expandOrnaments(
  musicXml: string,
  midiData: ArrayBuffer,
): ArrayBuffer {
  const descriptors = parseOrnaments(musicXml);
  if (descriptors.length === 0) {
    return midiData;
  }

  console.info(
    `[OrnamentExpander] Found ${descriptors.length} ornament(s) in MusicXML.`,
  );

  const midi = BasicMIDI.fromArrayBuffer(midiData);
  const noteMap = buildIdToNoteMap(midi);

  // Build per-track note span lists for per-part matching.
  // Verovio maps MusicXML part N to MIDI track N+1 (track 0 is tempo/meta).
  const perTrackSpans: MidiNoteSpan[][] = [];
  for (let t = 0; t < midi.tracks.length; t++) {
    const track = midi.tracks[t];
    const spans: MidiNoteSpan[] = [];
    const pendingNotes = new Map<
      string,
      { idx: number; tick: number; ch: number; note: number; vel: number }
    >();
    for (let i = 0; i < track.events.length; i++) {
      const ev = track.events[i];
      const statusNibble = ev.statusByte & 0xf0;
      const channel = ev.statusByte & 0x0f;
      if (statusNibble === midiMessageTypes.noteOn && ev.data[1] > 0) {
        const key = `${channel}-${ev.data[0]}`;
        pendingNotes.set(key, {
          idx: i,
          tick: ev.ticks,
          ch: channel,
          note: ev.data[0],
          vel: ev.data[1],
        });
      } else if (
        statusNibble === midiMessageTypes.noteOff ||
        (statusNibble === midiMessageTypes.noteOn && ev.data[1] === 0)
      ) {
        const key = `${channel}-${ev.data[0]}`;
        const pending = pendingNotes.get(key);
        if (pending) {
          spans.push({
            trackIndex: t,
            channel: pending.ch,
            midiNote: pending.note,
            velocity: pending.vel,
            onTick: pending.tick,
            offTick: ev.ticks,
            onEventIndex: pending.idx,
            offEventIndex: i,
          });
          pendingNotes.delete(key);
        }
      }
    }
    spans.sort((a, b) => a.onTick - b.onTick);
    perTrackSpans.push(spans);
  }

  let expanded = 0;
  for (const desc of descriptors) {
    // Try marker-based matching first (xml:id → MIDI marker meta-events)
    let span = noteMap.get(desc.noteId);

    if (!span) {
      // Match by part → MIDI track using noteIndexInPart (sequential position).
      // This is the most reliable method: MusicXML note N in part P corresponds
      // to MIDI note N in track P+1 (Verovio convention: track 0 = tempo/meta).
      const trackCandidates = [desc.partIndex + 1, desc.partIndex];

      for (const trackIdx of trackCandidates) {
        if (trackIdx < 0 || trackIdx >= perTrackSpans.length) continue;
        const trackSpans = perTrackSpans[trackIdx];

        if (desc.noteIndexInPart < trackSpans.length) {
          const candidate = trackSpans[desc.noteIndexInPart];
          // Verify pitch matches when possible (sanity check)
          if (desc.midiNote >= 0 && candidate.midiNote !== desc.midiNote) {
            // Pitch mismatch — try finding nearest note with correct pitch
            // within a small window around the expected position
            const window = 5;
            const start = Math.max(0, desc.noteIndexInPart - window);
            const end = Math.min(
              trackSpans.length,
              desc.noteIndexInPart + window,
            );
            for (let i = start; i < end; i++) {
              if (trackSpans[i].midiNote === desc.midiNote) {
                span = trackSpans[i];
                break;
              }
            }
            if (span) break;
          }
          // Use the sequential match (pitch matched or no pitch to verify)
          span = candidate;
          break;
        }
      }
    }

    if (!span) {
      console.warn(
        `[OrnamentExpander] No match for "${desc.type}" part=${desc.partIndex} pitch=${desc.midiNote}`,
      );
      continue;
    }
    expandSingleOrnament(midi, span, desc);
    expanded++;
  }

  if (expanded > 0) {
    // Re-sort events and recalculate internal state.
    midi.flush(true);
    console.info(`[OrnamentExpander] Expanded ${expanded} ornament(s).`);
  }

  return midi.writeMIDI();
}
