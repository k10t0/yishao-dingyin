import type { GameEvent } from './game/session';

type AudioContextCtor = typeof AudioContext;

/** 全程 WebAudio 合成的小音效包，不依赖任何音频文件。 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled: boolean;
  private readonly volume = 0.62;

  constructor(enabled = true) {
    this.enabled = enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    // 还没创建 AudioContext 时不主动创建，等第一次用户手势再解锁。
    if (!this.master || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(enabled ? this.volume : 0, now, 0.02);
    if (enabled && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** 必须在一次用户手势里调用，解锁浏览器音频。 */
  unlock(): void {
    const ctx = this.ensure();
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  }

  private ensure(): AudioContext | null {
    if (!this.enabled) return null;
    if (this.ctx) return this.ctx;
    try {
      const Ctor: AudioContextCtor | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 16;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      this.noiseBuffer = this.makeNoiseBuffer(this.ctx);
      return this.ctx;
    } catch {
      return null;
    }
  }

  private makeNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 1.2);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  private tone(
    freq: number,
    opts: { delay?: number; dur?: number; type?: OscillatorType; vol?: number; slideTo?: number } = {},
  ): void {
    if (!this.enabled) return;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime + (opts.delay ?? 0);
    const dur = opts.dur ?? 0.16;
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, now);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), now + dur);
    const g = ctx.createGain();
    const vol = opts.vol ?? 0.12;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  private noise(
    opts: { delay?: number; dur?: number; vol?: number; type?: BiquadFilterType; freq?: number; q?: number; slideTo?: number } = {},
  ): void {
    if (!this.enabled) return;
    const ctx = this.ensure();
    if (!ctx || !this.master || !this.noiseBuffer) return;
    const now = ctx.currentTime + (opts.delay ?? 0);
    const dur = opts.dur ?? 0.12;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type ?? 'bandpass';
    filter.frequency.setValueAtTime(opts.freq ?? 900, now);
    if (opts.slideTo) filter.frequency.exponentialRampToValueAtTime(Math.max(30, opts.slideTo), now + dur);
    filter.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    const vol = opts.vol ?? 0.09;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(now, Math.random() * 0.3, dur + 0.04);
  }

  click(): void {
    this.tone(560, { dur: 0.075, type: 'triangle', vol: 0.09, slideTo: 420 });
    this.noise({ dur: 0.035, vol: 0.025, type: 'highpass', freq: 1700 });
  }

  back(): void {
    this.tone(430, { dur: 0.08, type: 'triangle', vol: 0.075, slideTo: 320 });
  }

  toggle(on: boolean): void {
    if (on) {
      this.tone(520, { dur: 0.09, type: 'sine', vol: 0.1 });
      this.tone(780, { delay: 0.06, dur: 0.11, type: 'sine', vol: 0.09 });
    } else {
      this.tone(440, { dur: 0.09, type: 'sine', vol: 0.07, slideTo: 300 });
    }
  }

  handleEvent(evt: GameEvent): void {
    if (!this.enabled) return;
    switch (evt.type) {
      case 'begin':
        this.tone(392, { dur: 0.12, type: 'triangle', vol: 0.12 });
        this.tone(523.25, { delay: 0.08, dur: 0.16, type: 'triangle', vol: 0.12 });
        this.tone(659.25, { delay: 0.16, dur: 0.22, type: 'triangle', vol: 0.11 });
        break;
      case 'scoop-start':
        this.noise({ dur: 0.1, vol: 0.032, type: 'bandpass', freq: 2400, q: 0.7 });
        this.tone(240, { dur: 0.07, type: 'sine', vol: 0.035 });
        break;
      case 'scoop-tick':
        // 细小的米粒碰撞声。频率和重量有一点点关系，越舀越有节奏。
        this.noise({ dur: 0.03, vol: 0.018 + Math.min(0.025, evt.weight * 0.00012), type: 'highpass', freq: 2600 + (evt.weight % 60) * 17 });
        break;
      case 'carry-start':
        this.noise({ dur: 0.14, vol: 0.032, type: 'lowpass', freq: 700, slideTo: 380 });
        break;
      case 'drip':
        this.noise({ dur: 0.04, vol: 0.03, type: 'bandpass', freq: 1200, q: 2 });
        break;
      case 'served': {
        const q = evt.eval.quality;
        const lift = 2 ** (Math.min(Math.max(evt.combo - 1, 0), 7) / 12);
        if (q === 'perfect') {
          const notes = [523.25, 659.25, 783.99, 1046.5];
          notes.forEach((n, i) => this.tone(n * (i === 0 ? 1 : Math.min(lift, 1.38)), { delay: 0.05 + i * 0.065, dur: 0.28, type: 'sine', vol: 0.105 }));
          this.noise({ delay: 0.04, dur: 0.35, vol: 0.036, type: 'highpass', freq: 5200 });
        } else if (q === 'good') {
          this.tone(523.25 * lift, { delay: 0.04, dur: 0.18, type: 'triangle', vol: 0.1 });
          this.tone(659.25 * lift, { delay: 0.11, dur: 0.24, type: 'triangle', vol: 0.095 });
        } else if (q === 'ok') {
          this.tone(440 * lift, { delay: 0.04, dur: 0.18, type: 'sine', vol: 0.085 });
        } else {
          this.tone(329.63, { delay: 0.04, dur: 0.17, type: 'triangle', vol: 0.075 });
          this.tone(293.66, { delay: 0.13, dur: 0.2, type: 'triangle', vol: 0.065 });
        }
        break;
      }
      case 'miss':
        this.noise({ dur: 0.25, vol: 0.16, type: 'lowpass', freq: 1100, slideTo: 180, q: 0.7 });
        this.tone(150, { delay: 0.02, dur: 0.28, type: 'sine', vol: 0.14, slideTo: 65 });
        break;
      case 'walkout':
        this.tone(392, { delay: 0.02, dur: 0.16, type: 'triangle', vol: 0.08, slideTo: 349.23 });
        this.tone(349.23, { delay: 0.17, dur: 0.16, type: 'triangle', vol: 0.075, slideTo: 293.66 });
        this.tone(293.66, { delay: 0.32, dur: 0.28, type: 'triangle', vol: 0.07, slideTo: 220 });
        break;
      case 'burst':
        for (let i = 0; i < 7; i += 1) {
          const f = i % 2 === 0 ? 310 : 370;
          this.tone(f, { delay: i * 0.045, dur: 0.05, type: 'square', vol: 0.018 });
        }
        break;
      case 'cancel':
        this.tone(300, { dur: 0.07, type: 'sine', vol: 0.045, slideTo: 240 });
        break;
      case 'next':
        this.tone(660, { delay: 0.02, dur: 0.07, type: 'sine', vol: 0.028 });
        break;
      case 'finished': {
        const grade = evt.result.grade;
        const notes =
          grade === 'S'
            ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
            : grade === 'A'
              ? [523.25, 659.25, 783.99, 1046.5]
              : grade === 'B'
                ? [523.25, 659.25, 783.99]
                : [392, 523.25, 659.25];
        notes.forEach((n, i) => this.tone(n, { delay: 0.15 + i * 0.11, dur: 0.36, type: 'triangle', vol: 0.09 }));
        if (grade === 'S' || grade === 'A') {
          notes.forEach((n, i) => this.tone(n * 2, { delay: 0.17 + i * 0.11, dur: 0.24, type: 'sine', vol: 0.035 }));
        }
        break;
      }
      default:
        break;
    }
  }
}
