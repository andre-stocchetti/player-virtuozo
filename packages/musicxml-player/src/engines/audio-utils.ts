/**
 * Shared audio utility functions for Virtuozo engines.
 */

/**
 * Generate a simple synthetic impulse response buffer for convolution reverb.
 * Creates an exponentially decaying noise burst (stereo, configurable duration).
 * Used as fallback when a real concert hall IR is not available.
 */
export function generateImpulseResponse(
  context: BaseAudioContext,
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
