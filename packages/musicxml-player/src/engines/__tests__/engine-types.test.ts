import { describe, it, expect } from 'vitest';
import {
  classifyProgram,
  InstrumentFamily,
  resolveEngine,
  DEFAULT_FAMILY_PRESETS,
  type DeviceCapabilities,
} from '../engine-types';

describe('classifyProgram', () => {
  it('classifies piano (0-7) as Keyboards', () => {
    for (let p = 0; p <= 7; p++) {
      expect(classifyProgram(p)).toBe(InstrumentFamily.Keyboards);
    }
  });

  it('classifies chromatic percussion (8-15) as Keyboards', () => {
    for (let p = 8; p <= 15; p++) {
      expect(classifyProgram(p)).toBe(InstrumentFamily.Keyboards);
    }
  });

  it('classifies organ (16-23) as Keyboards', () => {
    expect(classifyProgram(16)).toBe(InstrumentFamily.Keyboards);
    expect(classifyProgram(23)).toBe(InstrumentFamily.Keyboards);
  });

  it('classifies guitar (24-31) as Strings', () => {
    expect(classifyProgram(24)).toBe(InstrumentFamily.Strings);
    expect(classifyProgram(31)).toBe(InstrumentFamily.Strings);
  });

  it('classifies bass (32-39) as Strings', () => {
    expect(classifyProgram(32)).toBe(InstrumentFamily.Strings);
    expect(classifyProgram(39)).toBe(InstrumentFamily.Strings);
  });

  it('classifies orchestral strings (40-47) as Strings', () => {
    expect(classifyProgram(40)).toBe(InstrumentFamily.Strings); // violin
    expect(classifyProgram(41)).toBe(InstrumentFamily.Strings); // viola
    expect(classifyProgram(42)).toBe(InstrumentFamily.Strings); // cello
    expect(classifyProgram(43)).toBe(InstrumentFamily.Strings); // contrabass
    expect(classifyProgram(46)).toBe(InstrumentFamily.Strings); // harp
    expect(classifyProgram(47)).toBe(InstrumentFamily.Strings); // timpani
  });

  it('classifies ensemble strings (48-51) as Strings', () => {
    expect(classifyProgram(48)).toBe(InstrumentFamily.Strings);
    expect(classifyProgram(51)).toBe(InstrumentFamily.Strings);
  });

  it('classifies choir (52-55) as Voices', () => {
    expect(classifyProgram(52)).toBe(InstrumentFamily.Voices);
    expect(classifyProgram(55)).toBe(InstrumentFamily.Voices);
  });

  it('classifies brass (56-63) as Brass', () => {
    expect(classifyProgram(56)).toBe(InstrumentFamily.Brass); // trumpet
    expect(classifyProgram(57)).toBe(InstrumentFamily.Brass); // trombone
    expect(classifyProgram(58)).toBe(InstrumentFamily.Brass); // tuba
    expect(classifyProgram(60)).toBe(InstrumentFamily.Brass); // french horn
    expect(classifyProgram(63)).toBe(InstrumentFamily.Brass);
  });

  it('classifies saxophone (64-67) as Woodwinds', () => {
    expect(classifyProgram(64)).toBe(InstrumentFamily.Woodwinds);
    expect(classifyProgram(67)).toBe(InstrumentFamily.Woodwinds);
  });

  it('classifies woodwinds (68-79) as Woodwinds', () => {
    expect(classifyProgram(68)).toBe(InstrumentFamily.Woodwinds); // oboe
    expect(classifyProgram(71)).toBe(InstrumentFamily.Woodwinds); // clarinet
    expect(classifyProgram(73)).toBe(InstrumentFamily.Woodwinds); // flute
    expect(classifyProgram(79)).toBe(InstrumentFamily.Woodwinds);
  });

  it('classifies percussive instruments (112-119) as Percussion', () => {
    expect(classifyProgram(112)).toBe(InstrumentFamily.Percussion);
    expect(classifyProgram(119)).toBe(InstrumentFamily.Percussion);
  });

  it('classifies synth/FX/ethnic as Other', () => {
    expect(classifyProgram(80)).toBe(InstrumentFamily.Other);
    expect(classifyProgram(95)).toBe(InstrumentFamily.Other);
    expect(classifyProgram(100)).toBe(InstrumentFamily.Other);
    expect(classifyProgram(127)).toBe(InstrumentFamily.Other);
  });

  it('covers all 128 GM programs without throwing', () => {
    for (let p = 0; p <= 127; p++) {
      const family = classifyProgram(p);
      expect(Object.values(InstrumentFamily)).toContain(family);
    }
  });
});

describe('DEFAULT_FAMILY_PRESETS', () => {
  it('has presets for all families', () => {
    for (const family of Object.values(InstrumentFamily)) {
      expect(DEFAULT_FAMILY_PRESETS[family]).toBeDefined();
      expect(DEFAULT_FAMILY_PRESETS[family].reverbMix).toBeGreaterThanOrEqual(
        0,
      );
      expect(DEFAULT_FAMILY_PRESETS[family].reverbMix).toBeLessThanOrEqual(1);
    }
  });

  it('strings have more reverb than percussion', () => {
    expect(
      DEFAULT_FAMILY_PRESETS[InstrumentFamily.Strings].reverbMix,
    ).toBeGreaterThan(
      DEFAULT_FAMILY_PRESETS[InstrumentFamily.Percussion].reverbMix,
    );
  });
});

describe('resolveEngine', () => {
  const desktopCaps: DeviceCapabilities = {
    memory: 8,
    cores: 8,
    isMobile: false,
    downlink: 50,
    supportsWasm: true,
    supportsWorklet: true,
  };

  const mobileCaps: DeviceCapabilities = {
    memory: 3,
    cores: 4,
    isMobile: true,
    downlink: 10,
    supportsWasm: true,
    supportsWorklet: true,
  };

  const noWasmCaps: DeviceCapabilities = {
    memory: 8,
    cores: 8,
    isMobile: false,
    downlink: 50,
    supportsWasm: false,
    supportsWorklet: true,
  };

  const lowEndCaps: DeviceCapabilities = {
    memory: 2,
    cores: 2,
    isMobile: false,
    downlink: 1,
    supportsWasm: true,
    supportsWorklet: true,
  };

  it('returns "hd" for auto on powerful desktop', () => {
    expect(resolveEngine('auto', desktopCaps)).toBe('hd');
  });

  it('returns "performance" for auto on mobile', () => {
    expect(resolveEngine('auto', mobileCaps)).toBe('performance');
  });

  it('returns "performance" for auto on low-end device', () => {
    expect(resolveEngine('auto', lowEndCaps)).toBe('performance');
  });

  it('returns "fallback" when WASM is not available', () => {
    expect(resolveEngine('auto', noWasmCaps)).toBe('fallback');
    expect(resolveEngine('performance', noWasmCaps)).toBe('fallback');
    expect(resolveEngine('hd', noWasmCaps)).toBe('fallback');
  });

  it('respects manual override on capable device', () => {
    expect(resolveEngine('performance', desktopCaps)).toBe('performance');
    expect(resolveEngine('hd', desktopCaps)).toBe('hd');
  });

  it('respects manual override even on mobile', () => {
    expect(resolveEngine('hd', mobileCaps)).toBe('hd');
    expect(resolveEngine('performance', mobileCaps)).toBe('performance');
  });
});
