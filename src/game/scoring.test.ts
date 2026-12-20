import { describe, expect, it } from 'vitest';
import {
  comboMultiplier,
  evaluateScoop,
  gradeFromAverage,
  isPerfectScoop,
  landingFactor,
  portionPoints,
  savingsScore,
  tremorIndex,
  varietyForScoop,
} from './scoring';
import { orderToleranceText } from './scoring';
import { PLATE } from './config';

describe('落点系数', () => {
  it('盘心是完美落点，盘外为 0', () => {
    expect(landingFactor({ x: PLATE.x, y: PLATE.y })).toBe(1);
    expect(landingFactor({ x: PLATE.x + PLATE.rx * 0.5, y: PLATE.y })).toBe(1);
    expect(landingFactor({ x: PLATE.x + PLATE.rx * 1.2, y: PLATE.y })).toBe(0);
    expect(landingFactor({ x: 0, y: 0 })).toBe(0);
  });

  it('从完美区到外沿平滑衰减，并且左右对称', () => {
    const left = landingFactor({ x: PLATE.x - PLATE.rx * 0.9, y: PLATE.y });
    const right = landingFactor({ x: PLATE.x + PLATE.rx * 0.9, y: PLATE.y });
    expect(left).toBeCloseTo(right, 6);
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(1);
  });
});

describe('分量分', () => {
  it('黄金区给满 50 分', () => {
    expect(portionPoints(100, 100)).toBe(50);
    expect(portionPoints(105, 100)).toBe(50);
    expect(portionPoints(95, 100)).toBe(50);
    // v1.1：黄金区从 ±5% 放宽到 ±7%，100g 目标对应 93–107g。
    expect(portionPoints(107, 100)).toBe(50);
    expect(portionPoints(93, 100)).toBe(50);
    expect(portionPoints(107.1, 100)).toBeLessThan(50);
    expect(portionPoints(92.9, 100)).toBeLessThan(50);
  });

  it('可接受区内线性下降，区外继续衰减到 0', () => {
    expect(portionPoints(115, 100, 15)).toBeCloseTo(25, 6);
    expect(portionPoints(90, 100, 15)).toBeCloseTo(37.5, 6);
    expect(portionPoints(130, 100, 15)).toBeCloseTo(6.6667, 3);
    expect(portionPoints(160, 100, 15)).toBe(0);
    expect(portionPoints(60, 100, 15)).toBe(0);
  });

  it('尊重关卡自己的可接受误差', () => {
    // 周四、周五可接受误差更小
    expect(portionPoints(112, 100, 12)).toBeCloseTo(25, 6);
    expect(portionPoints(113, 100, 15)).toBeGreaterThan(25);
    expect(portionPoints(110, 100, 10)).toBeCloseTo(25, 6);
  });

  it('目标量与黄金区随订单变化', () => {
    expect(portionPoints(80, 80)).toBe(50);
    expect(portionPoints(120, 120)).toBe(50);
    expect(orderToleranceText({ target: 100 })).toBe('93–107g');
    expect(orderToleranceText({ target: 120 })).toBe('112–128g');
  });
});

describe('一勺的完整评分', () => {
  const baseInput = {
    servedWeight: 100,
    target: 100,
    landing: 1,
    patienceRatio: 1,
    comboBefore: 0,
  };

  it('分量、落点、速度全满且连击为 0 时是 100 分', () => {
    const result = evaluateScoop(baseInput);
    expect(result.portionPoints).toBe(50);
    expect(result.placementPoints).toBe(30);
    expect(result.speedPoints).toBe(20);
    expect(result.base).toBe(100);
    expect(result.total).toBe(100);
    expect(result.quality).toBe('perfect');
    expect(result.comboAfter).toBe(1);
  });

  it('连击倍率计入总分，10 连击封顶 2 倍', () => {
    expect(comboMultiplier(0)).toBe(1);
    expect(comboMultiplier(1)).toBeCloseTo(1.1, 6);
    expect(comboMultiplier(10)).toBe(2);
    expect(comboMultiplier(99)).toBe(2);
    const result = evaluateScoop({ ...baseInput, comboBefore: 3 });
    expect(result.multiplier).toBeCloseTo(1.3, 6);
    expect(result.total).toBe(130);
    expect(result.base).toBe(100);
    expect(result.comboAfter).toBe(4);
  });

  it('洒出一部分会同时拉低落点分和实际交付分量', () => {
    const result = evaluateScoop({ ...baseInput, servedWeight: 85, landing: 0.5, patienceRatio: 0.5 });
    expect(result.portionPoints).toBeLessThan(50);
    expect(result.placementPoints).toBe(15);
    expect(result.speedPoints).toBe(10);
    expect(result.quality).not.toBe('perfect');
    expect(result.base).toBeLessThan(70);
  });

  it('完美判定需要分量和落点同时够好', () => {
    expect(isPerfectScoop(100, 100, 1)).toBe(true);
    expect(isPerfectScoop(94, 100, 1)).toBe(true);
    expect(isPerfectScoop(92, 100, 1)).toBe(false);
    expect(isPerfectScoop(100, 100, 0.9)).toBe(false);
    expect(varietyForScoop(100, 100, 1)).toBe('perfect');
    expect(varietyForScoop(20, 100, 0.05)).toBe('miss');
  });
});

describe('评级、惜食与抖勺指数', () => {
  it('按不含连击加成的平均分评级', () => {
    expect(gradeFromAverage(90)).toBe('S');
    expect(gradeFromAverage(89.9)).toBe('A');
    expect(gradeFromAverage(80)).toBe('A');
    expect(gradeFromAverage(70)).toBe('B');
    expect(gradeFromAverage(69.9)).toBe('C');
  });

  it('惜食分是未浪费的比例；没有舀到东西时是 0', () => {
    expect(savingsScore(0, 500)).toBe(100);
    expect(savingsScore(50, 500)).toBe(90);
    expect(savingsScore(500, 500)).toBe(0);
    expect(savingsScore(0, 0)).toBe(0);
    expect(savingsScore(800, 500)).toBe(0);
  });

  it('抖勺指数随平均抖幅增长并被限制在 0–99', () => {
    expect(tremorIndex(0)).toBe(15);
    expect(tremorIndex(6)).toBeGreaterThan(tremorIndex(3));
    expect(tremorIndex(10)).toBeGreaterThan(tremorIndex(6));
    expect(tremorIndex(100)).toBe(99);
    expect(tremorIndex(-5)).toBe(0);
  });
});
