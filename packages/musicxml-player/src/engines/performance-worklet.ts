// AudioWorklet globals — not in standard TS lib
declare function registerProcessor(name: string, processorCtor: any): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean;
}

/**
 * AudioWorkletProcessor for VirtuozoPerformance.
 *
 * Runs OxiSynth WASM inside the audio rendering thread for zero-GC,
 * low-latency SoundFont synthesis. Receives MIDI events via MessagePort.
 *
 * NOTE: This processor uses raw WASM bindings (not wasm-bindgen) because
 * TextDecoder is not available in the AudioWorklet scope.
 */

// The worklet runs in a separate scope — these types need to be declared.
declare const sampleRate: number;

interface WasmExports {
  memory: WebAssembly.Memory;
  create_synth: (sample_rate: number) => number;
  load_soundfont: (handle: number, ptr: number, len: number) => void;
  note_on: (handle: number, ch: number, key: number, vel: number) => void;
  note_off: (handle: number, ch: number, key: number) => void;
  program_change: (handle: number, ch: number, program: number) => void;
  control_change: (handle: number, ch: number, cc: number, val: number) => void;
  render: (handle: number, out_ptr: number, num_frames: number) => void;
  set_gain: (handle: number, gain: number) => void;
  destroy_synth: (handle: number) => void;
  alloc: (size: number) => number;
  dealloc: (ptr: number, size: number) => void;
}

class VirtuozoPerformanceProcessor extends AudioWorkletProcessor {
  private wasm: WasmExports | null = null;
  private synthHandle = 0;
  private outputPtr = 0;
  private outputSize = 0;

  constructor() {
    super();
    this.port.onmessage = this.handleMessage.bind(this);
  }

  private async handleMessage(e: MessageEvent): Promise<void> {
    const msg = e.data;

    switch (msg.type) {
      case 'init-wasm': {
        try {
          const wasmModule = await WebAssembly.instantiate(msg.wasmBytes, {
            env: {
              // Minimal imports — OxiSynth may need math functions
              Math_sin: Math.sin,
              Math_cos: Math.cos,
              Math_pow: Math.pow,
              Math_log: Math.log,
              Math_exp: Math.exp,
            },
          });
          this.wasm = wasmModule.instance.exports as unknown as WasmExports;
          this.synthHandle = this.wasm.create_synth(sampleRate);

          // Pre-allocate output buffer (128 frames × 2 channels × 4 bytes)
          this.outputSize = 128 * 2 * 4;
          this.outputPtr = this.wasm.alloc(this.outputSize);

          this.port.postMessage({ type: 'ready' });
        } catch (error) {
          this.port.postMessage({
            type: 'error',
            message: `WASM init failed: ${error}`,
          });
        }
        break;
      }

      case 'load-soundfont': {
        if (!this.wasm || !this.synthHandle) break;
        const data = new Uint8Array(msg.data);
        const ptr = this.wasm.alloc(data.length);
        const mem = new Uint8Array(this.wasm.memory.buffer, ptr, data.length);
        mem.set(data);
        this.wasm.load_soundfont(this.synthHandle, ptr, data.length);
        this.wasm.dealloc(ptr, data.length);
        this.port.postMessage({ type: 'loaded' });
        break;
      }

      case 'midi': {
        if (!this.wasm || !this.synthHandle) break;
        const { event } = msg;
        switch (event.type) {
          case 'noteOn':
            this.wasm.note_on(
              this.synthHandle,
              event.channel,
              event.data[0],
              event.data[1],
            );
            break;
          case 'noteOff':
            this.wasm.note_off(this.synthHandle, event.channel, event.data[0]);
            break;
          case 'programChange':
            this.wasm.program_change(
              this.synthHandle,
              event.channel,
              event.data[0],
            );
            break;
          case 'controlChange':
            this.wasm.control_change(
              this.synthHandle,
              event.channel,
              event.data[0],
              event.data[1],
            );
            break;
        }
        break;
      }

      case 'set-gain': {
        if (this.wasm && this.synthHandle) {
          this.wasm.set_gain(this.synthHandle, msg.gain);
        }
        break;
      }

      case 'destroy': {
        if (this.wasm && this.synthHandle) {
          this.wasm.destroy_synth(this.synthHandle);
          if (this.outputPtr) {
            this.wasm.dealloc(this.outputPtr, this.outputSize);
          }
          this.synthHandle = 0;
          this.outputPtr = 0;
        }
        break;
      }
    }
  }

  override process(
    _inputs: Float32Array[][],
    outputs: Float32Array[][],
    _parameters: Record<string, Float32Array>,
  ): boolean {
    if (!this.wasm || !this.synthHandle || !this.outputPtr) {
      return true; // Keep alive, output silence
    }

    const output = outputs[0];
    if (!output || output.length < 2) return true;

    const left = output[0];
    const right = output[1];
    const frames = left.length; // typically 128

    // Render interleaved stereo into WASM memory
    this.wasm.render(this.synthHandle, this.outputPtr, frames);

    // Read interleaved output from WASM memory and de-interleave
    const interleaved = new Float32Array(
      this.wasm.memory.buffer,
      this.outputPtr,
      frames * 2,
    );

    for (let i = 0; i < frames; i++) {
      left[i] = interleaved[i * 2];
      right[i] = interleaved[i * 2 + 1];
    }

    return true;
  }
}

registerProcessor(
  'virtuozo-performance-processor',
  VirtuozoPerformanceProcessor,
);
