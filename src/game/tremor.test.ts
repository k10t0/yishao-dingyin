import { describe, expect, it } from 'vitest';
import { TremorModel, fatigueFactor, smoothNoise, stressFactor } from './tremor';

describe('程序化抖动', () => {
  it('相同的种子与时间产生完全相同的抖动', () => {
    const a = new TremorModel(2026, 8, 1);
    const b = new TremorModel(2026, 8, 1);
    for (const t of [0, 0.1, 0.75, 2.3, 8.8]) {
      expect(a.sample(t)).toEqual(b.sample(t));
    }
    expect(a.sample(1.2)).not.toEqual(a.sample(1.25));
  });

  it('不同种子给出不同的轨迹', () => {
    const a = new TremorModel(1, 8, 1);
    const b = new TremorModel(2, 8, 1);
    expect(a.sample(0.5).x).not.toBe(b.sample(0.5).x);
    expect(a.sample(0.5).y).not.toBe(b.sample(0.5).y);
  });

  it('抖幅随基础值、难度、疲劳、紧张和发作成比例放大', () => {
    const easy = new TremorModel(9, 10, 0.7).sample(1.1);
    const standard = new TremorModel(9, 10, 1).sample(1.1);
    const challenge = new TremorModel(9, 10, 1.32).sample(1.1);
    expect(easy.amp).toBeCloseTo(7, 6);
    expect(standard.amp).toBeCloseTo(10, 6);
    expect(challenge.amp).toBeCloseTo(13.2, 6);
    expect(new TremorModel(9, 10).sample(1.1, { fatigue: 1.2 }).amp).toBeCloseTo(12, 6);
    expect(new TremorModel(9, 10).sample(1.1, { stress: 1.1 }).amp).toBeCloseTo(11, 6);
    expect(new TremorModel(9, 10).sample(1.1, { burst: 1.5 }).amp).toBeCloseTo(15, 6);
  });

  it('抖动始终落在合理范围内，不会变成随机乱跳', () => {
    const model = new TremorModel(42, 10, 1);
    for (let i = 0; i < 600; i += 1) {
      const s = model.sample(i / 60, { fatigue: 1.2, stress: 1.2, burst: 1.5 });
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
      // 三个分量加权和最多为 1，y 再乘 0.78。
      expect(Math.abs(s.x)).toBeLessThanOrEqual(s.amp + 1e-9);
      expect(Math.abs(s.y)).toBeLessThanOrEqual(s.amp * 0.78 + 1e-9);
    }
  });

  it('疲劳与紧张系数温和且有上限', () => {
    expect(fatigueFactor(0)).toBe(1);
    expect(fatigueFactor(0.9)).toBe(1);
    expect(fatigueFactor(2.2)).toBeGreaterThan(1.1);
    expect(fatigueFactor(100)).toBeCloseTo(1.28, 6);
    expect(stressFactor(1, false)).toBe(1);
    expect(stressFactor(0.1, false)).toBeGreaterThan(1.1);
    expect(stressFactor(0.1, true)).toBe(1);
    expect(stressFactor(0, false)).toBeLessThanOrEqual(1.22);
  });

  it('平滑噪声是确定且有界的', () => {
    expect(smoothNoise(0.3, 5)).toBe(smoothNoise(0.3, 5));
    for (const t of [0, 0.25, 1.5, 6.7, 100.2]) {
      expect(Math.abs(smoothNoise(t, 9))).toBeLessThanOrEqual(1);
    }
  });
});
