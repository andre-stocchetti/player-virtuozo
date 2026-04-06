/**
 * Pre-render Worker — Renders MIDI tracks to separate AudioBuffers using spessasynth_core.
 *
 * Uses SpessaSynthProcessor.processSplit() to render each MIDI channel
 * into separate stereo Float32Array pairs in a single pass.
 * Results are sent back to the main thread via Transferable (zero-copy).
 *
 * This Worker runs spessasynth_core (pure software synthesis, no Web Audio)
 * for maximum speed and no main-thread blocking.
 */

import {
  SpessaSynthProcessor,
  SpessaSynthSequencer,
  BasicMIDI,
  SoundBankLoader,
} from 'spessasynth_core';

interface RenderRequest {
  type: 'render';
  midiData: ArrayBuffer;
  soundfontData: ArrayBuffer;
  sampleRate: number;
  channelCount: number; // number of MIDI channels to render separately
}

interface ProgressMessage {
  type: 'progress';
  percent: number;
}

interface ChannelDoneMessage {
  type: 'channel-done';
  channel: number;
  left: Float32Array;
  right: Float32Array;
}

interface CompleteMessage {
  type: 'complete';
}

interface ErrorMessage {
  type: 'error';
  message: string;
}

const BLOCK_SIZE = 128;

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data as RenderRequest;

  if (msg.type !== 'render') return;

  try {
    const { midiData, soundfontData, sampleRate, channelCount } = msg;

    // Initialize synthesizer
    const synth = new SpessaSynthProcessor(sampleRate, {
      enableEventSystem: false,
      enableEffects: false,
    });

    // Load SoundFont
    const sf = SoundBankLoader.fromArrayBuffer(soundfontData);
    synth.soundBankManager.addSoundBank(sf, 'main');
    await synth.processorInitialized;

    // Load MIDI
    const midi = BasicMIDI.fromArrayBuffer(midiData);
    const seq = new SpessaSynthSequencer(synth);
    seq.loadNewSongList([midi]);

    // Calculate total samples
    const durationSeconds = midi.duration;
    const totalSamples = Math.ceil(durationSeconds * sampleRate) + sampleRate; // +1s safety

    // Allocate output buffers for all channels
    const channelOutputs: Float32Array[][] = [];
    for (let ch = 0; ch < channelCount; ch++) {
      channelOutputs.push([
        new Float32Array(totalSamples), // left
        new Float32Array(totalSamples), // right
      ]);
    }
    const effectsLeft = new Float32Array(BLOCK_SIZE);
    const effectsRight = new Float32Array(BLOCK_SIZE);

    // Render in blocks
    let samplesRendered = 0;
    let lastProgressPercent = 0;

    while (samplesRendered < totalSamples) {
      const remaining = totalSamples - samplesRendered;
      const blockSize = Math.min(BLOCK_SIZE, remaining);

      // Advance sequencer
      seq.processTick();

      // Create block-sized views for processSplit
      const blockOutputs: Float32Array[][] = [];
      for (let ch = 0; ch < channelCount; ch++) {
        blockOutputs.push([
          channelOutputs[ch][0].subarray(
            samplesRendered,
            samplesRendered + blockSize,
          ),
          channelOutputs[ch][1].subarray(
            samplesRendered,
            samplesRendered + blockSize,
          ),
        ]);
      }

      // Render all channels in one pass
      synth.processSplit(blockOutputs, effectsLeft, effectsRight, 0, blockSize);

      samplesRendered += blockSize;

      // Report progress every 5%
      const percent = Math.round((samplesRendered / totalSamples) * 100);
      if (percent >= lastProgressPercent + 5) {
        lastProgressPercent = percent;
        (self as any).postMessage({
          type: 'progress',
          percent,
        } satisfies ProgressMessage);
      }
    }

    // Send each channel's buffer back (Transferable, zero-copy)
    for (let ch = 0; ch < channelCount; ch++) {
      const left = channelOutputs[ch][0];
      const right = channelOutputs[ch][1];

      // Check if channel has any audio (skip silent channels)
      let hasAudio = false;
      for (let i = 0; i < left.length; i += 1000) {
        if (Math.abs(left[i]) > 0.0001 || Math.abs(right[i]) > 0.0001) {
          hasAudio = true;
          break;
        }
      }

      if (hasAudio) {
        (self as any).postMessage(
          {
            type: 'channel-done',
            channel: ch,
            left,
            right,
          } satisfies ChannelDoneMessage,
          [left.buffer, right.buffer],
        );
      }
    }

    (self as any).postMessage({ type: 'complete' } satisfies CompleteMessage);
  } catch (error) {
    (self as any).postMessage({
      type: 'error',
      message: `Pre-render failed: ${error}`,
    } satisfies ErrorMessage);
  }
};
