/**
 * MidiWorkletBridge — Routes MIDI bytes from SpessaSynth Sequencer to an AudioWorklet.
 *
 * The SpessaSynth Sequencer sends raw MIDI bytes via connectMIDIOutput({ send }).
 * This bridge parses those bytes and forwards them as structured messages to the
 * OxiSynth WASM AudioWorklet processor.
 *
 * Usage:
 *   const bridge = new MidiWorkletBridge(workletNode);
 *   sequencer.connectMIDIOutput(bridge);
 */

export class MidiWorkletBridge {
  private _port: MessagePort;

  constructor(workletNode: AudioWorkletNode) {
    this._port = workletNode.port;
  }

  /**
   * Called by SpessaSynth Sequencer with raw MIDI bytes.
   * Parses the status byte and forwards to the worklet.
   */
  send(data: number[]): void {
    if (data.length < 1) return;

    const statusByte = data[0];
    const statusNibble = statusByte & 0xf0;
    const channel = statusByte & 0x0f;

    switch (statusNibble) {
      case 0x90: // Note On
        if (data.length >= 3) {
          if (data[2] > 0) {
            this._port.postMessage({
              type: 'midi',
              event: { type: 'noteOn', channel, data: [data[1], data[2]] },
            });
          } else {
            // Velocity 0 = note off
            this._port.postMessage({
              type: 'midi',
              event: { type: 'noteOff', channel, data: [data[1]] },
            });
          }
        }
        break;

      case 0x80: // Note Off
        if (data.length >= 3) {
          this._port.postMessage({
            type: 'midi',
            event: { type: 'noteOff', channel, data: [data[1]] },
          });
        }
        break;

      case 0xc0: // Program Change
        if (data.length >= 2) {
          this._port.postMessage({
            type: 'midi',
            event: { type: 'programChange', channel, data: [data[1]] },
          });
        }
        break;

      case 0xb0: // Control Change
        if (data.length >= 3) {
          this._port.postMessage({
            type: 'midi',
            event: {
              type: 'controlChange',
              channel,
              data: [data[1], data[2]],
            },
          });
        }
        break;

      case 0xe0: // Pitch Bend
        if (data.length >= 3) {
          this._port.postMessage({
            type: 'midi',
            event: {
              type: 'controlChange',
              channel,
              data: [128, (data[2] << 7) | data[1]], // encode as pseudo-CC
            },
          });
        }
        break;

      // Ignore SysEx (0xF0), meta events, etc.
    }
  }
}
