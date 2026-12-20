import { clamp01 } from './scoring';
import { mulberry32 } from './rng';

export interface TremorSample {
  x: number;
  y: number;
  /** 此刻的基准抖幅（逻辑像素），用于抖勺指数和调试 */
  amp: number;
  fatigue: number;
  stress: number;
  burst: number;
}

/**
 * 可复现的“手抖”模型。
 *
 * 它不是在测量玩家真实的手，而是叠加在指针上的程序化抖动：
 *   3 个低频 + 中频 + 高频正弦波，每个方向有独立的频率和相位。
 * 这样既有肉眼可见的摆动，也有细碎的高频颤动，而且同一个种子永远产生同一段抖动。
 */
export class TremorModel {
  readonly baseAmp: number;
  readonly modeMult: number;
  private readonly phases: number[];

  constructor(seed: number, baseAmp: number, modeMult = 1) {
    this.baseAmp = baseAmp;
    this.modeMult = modeMult;
    const rng = mulberry32((seed ^ 0x7a11a0d) >>> 0);
    this.phases = Array.from({ length: 6 }, () => rng() * Math.PI * 2);
  }

  sample(
    time: number,
    opts: { fatigue?: number; stress?: number; burst?: number } = {},
  ): TremorSample {
    const fatigue = opts.fatigue ?? 1;
    const stress = opts.stress ?? 1;
    const burst = opts.burst ?? 1;
    const amp = this.baseAmp * this.modeMult * fatigue * stress * burst;
    const [px1, py1, px2, py2, px3, py3] = this.phases;
    const tx = 2 * Math.PI * time;
    // 两个方向使用互质的频率，轨迹就不会退化成一条直线。
    const nx =
      0.56 * Math.sin(1.07 * tx + px1) +
      0.29 * Math.sin(2.71 * tx + px2) +
      0.15 * Math.sin(6.83 * tx + px3);
    const ny =
      0.54 * Math.sin(1.39 * tx + py1) +
      0.3 * Math.sin(3.13 * tx + py2) +
      0.16 * Math.sin(7.23 * tx + py3);
    return {
      x: amp * nx,
      y: amp * 0.78 * ny,
      amp,
      fatigue,
      stress,
      burst,
    };
  }
}

/** 端得越久，手越酸。0.9 秒后开始缓慢增加，最多 +28%。 */
export function fatigueFactor(holdSeconds: number): number {
  return 1 + Math.min(0.28, Math.max(0, holdSeconds - 0.9) * 0.18);
}

/** 学生快没耐心时，打饭师傅也会跟着紧张。最多 +22%。 */
export function stressFactor(patienceRatio: number, noLeave: boolean): number {
  if (noLeave) return 1;
  return 1 + clamp01((0.38 - patienceRatio) / 0.38) * 0.22;
}

/** 在两个相邻随机采样之间平滑插值，得到每帧可用的噪声值。 */
export function smoothNoise(time: number, seed: number): number {
  const i = Math.floor(time);
  const f = time - i;
  const rand = (n: number) => mulberry32((seed + Math.imul(n, 374761393)) >>> 0)();
  const a = rand(i) * 2 - 1;
  const b = rand(i + 1) * 2 - 1;
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}
