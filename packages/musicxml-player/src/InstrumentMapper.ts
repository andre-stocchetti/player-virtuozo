/**
 * InstrumentMapper — Maps MusicXML instrument names to GM program numbers.
 *
 * Verovio does not always insert MIDI program changes when the MusicXML lacks
 * explicit <midi-program> tags. This module parses the MusicXML to extract
 * instrument names from <part-name>, <instrument-name>, and <score-instrument>
 * elements, then injects the appropriate program change events at tick 0
 * of each MIDI track.
 */

import { BasicMIDI, midiMessageTypes } from 'spessasynth_core';

/**
 * Mapping of common instrument name patterns (lowercase) to GM program numbers.
 * Ordered by specificity — more specific patterns first.
 */
const INSTRUMENT_NAME_TO_GM: [RegExp, number][] = [
  // Strings — bowed (specific first)
  [/violoncell|cello|vc\b|vcl\b|vlc\b/i, 42],
  [/contrabass|double.?bass|kontrabass|cb\b|kb\b|basso\b/i, 43],
  [/viola|vla\b|bratsche/i, 41],
  [/violin|violon|violine|geige|vl\b|vln\b|violino/i, 40],
  [/tremolo.?str/i, 44],
  [/pizz/i, 45],

  // Strings — plucked
  [/harp|harpe|arpa/i, 46],
  [/guitar|guitare|gitarre|chitarra|guitarra/i, 24],
  [/banjo/i, 105],
  [/mandolin|mandoline|mandolino/i, 25],

  // Woodwinds (specific first)
  [/piccol|fl\.?\s*picc/i, 72],
  [/alto.?flute|flauto.?alto|fl\.?\s*alto/i, 73], // alto flute → same as flute (closest GM)
  [/flute|flauto|flöte|flauta|traverso|fl\b/i, 73],
  [/recorder|flauto.?dolce|blockflöte/i, 74],
  [/oboe|hautbois|ob\b/i, 68],
  [/english.?horn|cor.?anglais|corno.?inglese/i, 69],
  [/bass.?clarinet|clarinette.?basse|clarinetto.?basso/i, 71],
  [/clarinet|clarinette|klarinette|clarinetto|cl\b/i, 71],
  [/contrabassoon|contrebasson|kontrafagott/i, 70],
  [/bassoon|basson|fagott|fagotto|fg\b/i, 70],
  [/soprano.?sax/i, 64],
  [/alto.?sax/i, 65],
  [/tenor.?sax/i, 66],
  [/bari.?sax/i, 67],
  [/sax/i, 65], // generic sax → alto

  // Brass
  [/trumpet|trompette|tromba|trompeta|tr\b(?!omb)/i, 56],
  [/bass.?trombone/i, 57],
  [/trombone|posaune|trombón/i, 57],
  [/tuba/i, 58],
  [/french.?horn|cor(?!net)|horn\b|corno|cor\b|hr\b/i, 60],
  [/cornet|cornetta/i, 56],
  [/euphonium|eufonium|baryton/i, 58], // closest GM

  // Percussion (non-drum-channel)
  [/timpan|timbale|pauke|timp\b/i, 47],
  [/xylophon|xilofono/i, 13],
  [/marimba/i, 12],
  [/vibraphon|vibrafono/i, 11],
  [/glockenspiel|jeu.?de.?timbre|campanelli/i, 9],
  [/celesta/i, 8],
  [/tubular.?bell|chime|campane/i, 14],
  [/triangle|triangolo/i, 112], // closest: tinkle bell
  [/tamb(?:our|uro|or)/i, 116], // woodblock closest
  [/cymbals|piatti|cimbales/i, 119],
  [/snare|caisse.?claire|rullante/i, 115],
  [/bass.?drum|grosse.?caisse|gran.?cassa/i, 117],

  // Keyboard
  [/harpsichord|clavecin|cembalo|clavicembalo/i, 6],
  [/church.?organ/i, 19],
  [/organ|orgue|orgel|organo/i, 16],
  [/piano|klavier|pianoforte|pf\b/i, 0],
  [/fortepiano/i, 0],

  // Voice
  [/soprano/i, 52],
  [/alto|contralto|mezzo/i, 52],
  [/tenor/i, 52],
  [/bass|basse|baritone/i, 52],
  [/choir|chœur|chor|chorus|coro/i, 52],
  [/voice|voix|stimme|vox|voce/i, 53],

  // Ensemble strings (fallback for generic "strings")
  [/str(?:ing)?(?:s|\.)|archi/i, 48],
];

/**
 * Extract instrument names from MusicXML for each part.
 * Returns a Map<partIndex, instrumentName>.
 */
function extractPartInstruments(musicXml: string): Map<number, string> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(musicXml, 'application/xml');
  const result = new Map<number, string>();

  // Try <score-part> elements in <part-list>
  const scoreParts = Array.from(doc.querySelectorAll('score-part'));
  for (let i = 0; i < scoreParts.length; i++) {
    const sp = scoreParts[i];

    // Check for explicit MIDI program — if present, Verovio handles it
    const midiProgram = sp.querySelector('midi-instrument midi-program');
    if (midiProgram) {
      // Already has a program — skip this part
      continue;
    }

    // Try various name sources
    const partName = sp.querySelector('part-name')?.textContent?.trim();
    const instrName = sp
      .querySelector('score-instrument instrument-name')
      ?.textContent?.trim();

    const name = instrName || partName || '';
    if (name) {
      result.set(i, name);
    }
  }

  return result;
}

/**
 * Match an instrument name to a GM program number.
 */
function nameToGMProgram(name: string): number | null {
  for (const [pattern, program] of INSTRUMENT_NAME_TO_GM) {
    if (pattern.test(name)) {
      return program;
    }
  }
  return null;
}

/**
 * Inject program change events into MIDI tracks based on MusicXML instrument names.
 *
 * For each part that lacks explicit <midi-program> in the MusicXML, we:
 * 1. Match the instrument name to a GM program number
 * 2. Insert a program change event at tick 0 of the corresponding MIDI track
 *
 * Verovio maps MusicXML part N to MIDI track N+1 (track 0 is tempo/meta).
 *
 * @param musicXml - The MusicXML source string
 * @param midi - The parsed MIDI data (modified in place)
 */
export function injectProgramChanges(musicXml: string, midi: BasicMIDI): void {
  const partInstruments = extractPartInstruments(musicXml);

  if (partInstruments.size === 0) {
    return; // All parts have explicit MIDI programs, or no instruments found
  }

  let injected = 0;

  for (const [partIndex, name] of partInstruments) {
    const program = nameToGMProgram(name);
    if (program === null) {
      console.warn(
        `[InstrumentMapper] No GM match for "${name}" (part ${partIndex})`,
      );
      continue;
    }

    // Verovio: part N → track N+1 (track 0 is tempo/meta)
    const trackIndex = partIndex + 1;
    if (trackIndex >= midi.tracks.length) continue;

    const track = midi.tracks[trackIndex];
    if (!track?.events) continue;

    // Find the channel used by this track (from existing note events)
    let channel = 0;
    for (const ev of track.events) {
      const statusNibble = ev.statusByte & 0xf0;
      if (statusNibble === 0x90 && ev.data[1] > 0) {
        channel = ev.statusByte & 0x0f;
        break;
      }
    }

    // Check if a program change already exists at tick 0
    const hasPC = track.events.some(
      (ev) =>
        ev.ticks === 0 &&
        (ev.statusByte & 0xf0) === midiMessageTypes.programChange,
    );

    if (!hasPC) {
      // Insert program change at tick 0
      track.pushEvent({
        ticks: 0,
        statusByte: (midiMessageTypes.programChange | channel) as any,
        data: new Uint8Array([program]),
      });
      injected++;
      console.info(
        `[InstrumentMapper] Part ${partIndex} "${name}" → GM ${program} (ch ${channel})`,
      );
    }
  }

  if (injected > 0) {
    midi.flush();
  }
}
