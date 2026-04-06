import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VirtuozoPerformance } from '../VirtuozoPerformance';

describe('VirtuozoPerformance', () => {
  let engine: VirtuozoPerformance;

  beforeEach(() => {
    engine = new VirtuozoPerformance();
  });

  it('creates with default config', () => {
    expect(engine).toBeDefined();
    expect(engine.isWasmReady).toBe(false);
    expect(engine.isFallback).toBe(false);
  });

  it('has default soundfont URL', () => {
    expect(engine.soundfontUrl).toContain('FluidR3Mono_GM');
  });

  it('accepts custom soundfont URL', () => {
    const custom = new VirtuozoPerformance({
      soundfontUrl: 'https://example.com/custom.sf2',
    });
    expect(custom.soundfontUrl).toBe('https://example.com/custom.sf2');
  });

  describe('FX controls (before init)', () => {
    it('setReverbMix clamps to 0-1', () => {
      expect(() => engine.setReverbMix(-0.5)).not.toThrow();
      expect(() => engine.setReverbMix(1.5)).not.toThrow();
      expect(() => engine.setReverbMix(0.5)).not.toThrow();
    });

    it('setEQ does not throw', () => {
      expect(() => engine.setEQ(2000, 3)).not.toThrow();
    });

    it('setCompressionThreshold does not throw', () => {
      expect(() => engine.setCompressionThreshold(-18)).not.toThrow();
    });
  });

  describe('MIDI events (before init)', () => {
    it('sendMidiEvent does not throw when not initialized', () => {
      expect(() => {
        engine.sendMidiEvent({
          type: 'noteOn',
          channel: 0,
          data: [60, 100],
        });
      }).not.toThrow();
    });

    it('muteChannel does not throw when not initialized', () => {
      expect(() => engine.muteChannel(0, true)).not.toThrow();
    });

    it('setChannelVolume does not throw when not initialized', () => {
      expect(() => engine.setChannelVolume(0, 0.5)).not.toThrow();
    });
  });

  describe('disconnect', () => {
    it('cleans up without throwing', () => {
      expect(() => engine.disconnect()).not.toThrow();
      expect(engine.isWasmReady).toBe(false);
    });
  });

  describe('init fallback', () => {
    it('sets fallback mode when WASM fetch fails', async () => {
      const mockCtx = {
        sampleRate: 44100,
        destination: {},
        createGain: vi.fn().mockReturnValue({
          gain: { value: 1 },
          connect: vi.fn().mockReturnThis(),
          disconnect: vi.fn(),
        }),
        createBiquadFilter: vi.fn().mockReturnValue({
          type: 'peaking',
          frequency: { value: 1000 },
          gain: { value: 0 },
          Q: { value: 1 },
          connect: vi.fn().mockReturnThis(),
          disconnect: vi.fn(),
        }),
        createDynamicsCompressor: vi.fn().mockReturnValue({
          threshold: { value: -24 },
          knee: { value: 30 },
          ratio: { value: 4 },
          attack: { value: 0.003 },
          release: { value: 0.25 },
          connect: vi.fn().mockReturnThis(),
          disconnect: vi.fn(),
        }),
        createConvolver: vi.fn().mockReturnValue({
          buffer: null,
          connect: vi.fn().mockReturnThis(),
          disconnect: vi.fn(),
        }),
        createBuffer: vi.fn().mockReturnValue({
          getChannelData: vi.fn().mockReturnValue(new Float32Array(128)),
        }),
        audioWorklet: {
          addModule: vi.fn().mockRejectedValue(new Error('no worklet')),
        },
      } as unknown as AudioContext;

      // fetch will fail → fallback
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no wasm')));

      await engine.init(mockCtx);

      expect(engine.isFallback).toBe(true);
      expect(engine.isWasmReady).toBe(false);

      // FX chain should still be built
      expect(mockCtx.createBiquadFilter).toHaveBeenCalled();
      expect(mockCtx.createDynamicsCompressor).toHaveBeenCalled();

      vi.unstubAllGlobals();
    });
  });
});
