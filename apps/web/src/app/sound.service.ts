import { Injectable } from '@angular/core';

type OscillatorWave = OscillatorType;

interface ToneOptions {
  freq: number;
  endFreq?: number;
  start: number;
  duration: number;
  gain: number;
  type: OscillatorWave;
  filter?: AudioNode;
  attack?: number;
}

@Injectable({ providedIn: 'root' })
export class SoundService {
  private ctx: AudioContext | null = null;

  /** Must be called synchronously inside a user gesture so playback is allowed later. */
  unlock(): void {
    const ctx = this.context();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
  }

  playSuccess(): void {
    const ctx = this.readyContext();
    if (!ctx) return;

    const start = ctx.currentTime + 0.02;

    // "ТА" — короткий восходящий зачин.
    this.tone(ctx, { freq: 392, start, duration: 0.16, gain: 0.13, type: 'triangle' });
    this.tone(ctx, { freq: 784, start, duration: 0.14, gain: 0.04, type: 'sine' });

    // "ДА" — светлый мажорный аккорд.
    const chordStart = start + 0.17;
    const chord: [number, number][] = [
      [523.25, 0.14],
      [659.25, 0.105],
      [783.99, 0.09],
      [1046.5, 0.05],
    ];
    for (const [freq, gain] of chord) {
      this.tone(ctx, {
        freq,
        start: chordStart,
        duration: 0.68,
        gain,
        type: 'triangle',
        attack: 0.012,
      });
    }
  }

  playFailure(): void {
    const ctx = this.readyContext();
    if (!ctx) return;

    const start = ctx.currentTime + 0.02;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1100, start);
    filter.Q.setValueAtTime(1.2, start);
    filter.connect(ctx.destination);

    // Грустный нисходящий мотив "уа-уа-ууу".
    const notes: { freq: number; start: number; duration: number; endFreq?: number }[] = [
      { freq: 392, start, duration: 0.18 },
      { freq: 311.13, start: start + 0.19, duration: 0.2 },
      { freq: 261.63, start: start + 0.4, duration: 0.64, endFreq: 207.65 },
    ];
    for (const note of notes) {
      this.tone(ctx, {
        freq: note.freq,
        endFreq: note.endFreq,
        start: note.start,
        duration: note.duration,
        gain: 0.08,
        type: 'sawtooth',
        filter,
        attack: 0.018,
      });
    }
  }

  private readyContext(): AudioContext | null {
    const ctx = this.context();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    return ctx;
  }

  private context(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;
    const Ctor =
      window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(ctx: AudioContext, options: ToneOptions): void {
    const { freq, endFreq, start, duration, gain, type, filter, attack = 0.012 } = options;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
    }

    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(amp);
    if (filter) amp.connect(filter);
    else amp.connect(ctx.destination);

    osc.start(start);
    osc.stop(start + duration + 0.05);
    osc.addEventListener('ended', () => {
      osc.disconnect();
      amp.disconnect();
    });
  }
}
