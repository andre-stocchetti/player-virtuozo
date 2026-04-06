/**
 * Web Worker for VirtuozoHD pre-rendering.
 *
 * Loads the SFZ sampler WASM module and renders each MIDI channel
 * into separate Float32Array buffers. Results are sent back to the
 * main thread via Transferable objects (zero-copy).
 */

interface WasmExports {
  memory: WebAssembly.Memory;
  create_sampler: (sample_rate: number) => number;
  load_sfz: (handle: number, ptr: number, len: number) => void;
  load_sample: (
    handle: number,
    name_ptr: number,
    name_len: number,
    data_ptr: number,
    data_len: number,
  ) => void;
  note_on: (handle: number, ch: number, key: number, vel: number) => void;
  note_off: (handle: number, ch: number, key: number) => void;
  control_change: (handle: number, ch: number, cc: number, val: number) => void;
  render: (handle: number, out_ptr: number, num_frames: number) => void;
  destroy_sampler: (handle: number) => void;
  alloc: (size: number) => number;
  dealloc: (ptr: number, size: number) => void;
}

interface MidiEvent {
  tick: number;
  type: 'noteOn' | 'noteOff' | 'programChange' | 'controlChange';
  channel: number;
  data: number[];
}

let wasm: WasmExports | null = null;
let samplerHandle = 0;
let currentSampleRate = 44100;

const encoder = new TextEncoder();

function writeString(str: string): [number, number] {
  if (!wasm) throw new Error('WASM not loaded');
  const bytes = encoder.encode(str);
  const ptr = wasm.alloc(bytes.length);
  new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
  return [ptr, bytes.length];
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data;

  switch (msg.type) {
    case 'init': {
      try {
        currentSampleRate = msg.sampleRate;
        const wasmModule = await WebAssembly.instantiate(msg.wasmBytes, {});
        wasm = wasmModule.instance.exports as unknown as WasmExports;
        samplerHandle = wasm.create_sampler(currentSampleRate);
        self.postMessage({ type: 'ready' });
      } catch (error) {
        self.postMessage({ type: 'error', message: `WASM init: ${error}` });
      }
      break;
    }

    case 'load-sfz': {
      if (!wasm || !samplerHandle) break;
      const [ptr, len] = writeString(msg.sfzText);
      wasm.load_sfz(samplerHandle, ptr, len);
      wasm.dealloc(ptr, len);
      self.postMessage({ type: 'loaded' });
      break;
    }

    case 'load-sample': {
      if (!wasm || !samplerHandle) break;
      const [namePtr, nameLen] = writeString(msg.name);
      const data = new Uint8Array(msg.data);
      const dataPtr = wasm.alloc(data.length);
      new Uint8Array(wasm.memory.buffer, dataPtr, data.length).set(data);
      wasm.load_sample(samplerHandle, namePtr, nameLen, dataPtr, data.length);
      wasm.dealloc(namePtr, nameLen);
      wasm.dealloc(dataPtr, data.length);
      self.postMessage({ type: 'loaded' });
      break;
    }

    case 'render': {
      if (!wasm || !samplerHandle) {
        self.postMessage({ type: 'error', message: 'Sampler not initialized' });
        break;
      }

      const { midiEvents, channels, totalFrames } = msg as {
        midiEvents: MidiEvent[];
        channels: number[];
        totalFrames: number;
      };

      const BLOCK_SIZE = 512;
      const outputSize = BLOCK_SIZE * 2 * 4; // stereo interleaved float32
      const outputPtr = wasm.alloc(outputSize);

      for (let ci = 0; ci < channels.length; ci++) {
        const channel = channels[ci];

        // Filter events for this channel
        const channelEvents = midiEvents.filter((ev) => ev.channel === channel);

        // Sort by tick
        channelEvents.sort((a, b) => a.tick - b.tick);

        // Allocate output buffers
        const left = new Float32Array(totalFrames);
        const right = new Float32Array(totalFrames);

        // Reset sampler state for this channel render
        // (In a real implementation, we'd create a fresh sampler per channel
        //  or implement a reset function. For now, we re-use the same instance.)

        let eventIdx = 0;
        let framesRendered = 0;

        while (framesRendered < totalFrames) {
          const framesToRender = Math.min(
            BLOCK_SIZE,
            totalFrames - framesRendered,
          );

          // Process MIDI events up to this point
          const currentTick = framesRendered; // simplified: 1 frame = 1 tick
          while (
            eventIdx < channelEvents.length &&
            channelEvents[eventIdx].tick <= currentTick
          ) {
            const ev = channelEvents[eventIdx];
            switch (ev.type) {
              case 'noteOn':
                wasm!.note_on(
                  samplerHandle,
                  ev.channel,
                  ev.data[0],
                  ev.data[1],
                );
                break;
              case 'noteOff':
                wasm!.note_off(samplerHandle, ev.channel, ev.data[0]);
                break;
              case 'controlChange':
                wasm!.control_change(
                  samplerHandle,
                  ev.channel,
                  ev.data[0],
                  ev.data[1],
                );
                break;
            }
            eventIdx++;
          }

          // Render block
          wasm!.render(samplerHandle, outputPtr, framesToRender);

          // De-interleave from WASM memory
          const interleaved = new Float32Array(
            wasm!.memory.buffer,
            outputPtr,
            framesToRender * 2,
          );

          for (let i = 0; i < framesToRender; i++) {
            left[framesRendered + i] = interleaved[i * 2];
            right[framesRendered + i] = interleaved[i * 2 + 1];
          }

          framesRendered += framesToRender;
        }

        // Transfer buffers (zero-copy)
        self.postMessage(
          {
            type: 'channel-done',
            channel,
            left,
            right,
          },
          [left.buffer, right.buffer] as any,
        );

        // Report progress
        self.postMessage({
          type: 'progress',
          percent: Math.round(((ci + 1) / channels.length) * 100),
          channel,
        });
      }

      wasm.dealloc(outputPtr, outputSize);
      self.postMessage({ type: 'complete' });
      break;
    }

    case 'abort': {
      // Clean up
      if (wasm && samplerHandle) {
        wasm.destroy_sampler(samplerHandle);
        samplerHandle = 0;
      }
      break;
    }
  }
};
