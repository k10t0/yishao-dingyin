import { GOLDEN_RATIO, MIN_GOLDEN_HALF, PLATE } from './config';
import type { OrderSpec, ScoopEval, TracePoint } from './types';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * 落点系数：勺心落在餐盘中心 55% 范围内为完美，从 55% 到 112% 逐渐降为 0。
 * 使用归一化椭圆距离，因此视觉上落在椭圆边缘附近仍有一点点“擦边”的分数。
 */
export function landingFactor(
  point: { x: number; y: number },
  plate: { x: number; y: number; rx: number; ry: number } = PLATE,
): number {
  const nx = (point.x - plate.x) / plate.rx;
  const ny = (point.y - plate.y) / plate.ry;
  const d = Math.sqrt(nx * nx + ny * ny);
  if (d <= 0.55) return 1;
  if (d >= 1.12) return 0;
  return 1 - smoothstep(0.55, 1.12, d);
}

export function portionPoints(weight: number, target: number, acceptHalf = target * 0.15): number {
  const diff = Math.abs(weight - target);
  const golden = Math.max(MIN_GOLDEN_HALF, target * GOLDEN_RATIO);
  const accept = Math.max(acceptHalf, golden + 0.001);
  if (diff <= golden) return 50;
  if (diff <= accept) {
    return 45 - 20 * ((diff - golden) / Math.max(0.001, accept - golden));
  }
  const beyond = diff - accept;
  return Math.max(0, 20 - 20 * (beyond / Math.max(0.001, accept * 1.5)));
}

export function comboMultiplier(comboBefore: number): number {
  return 1 + 0.1 * Math.min(Math.max(0, comboBefore), 10);
}

export function gradeFromAverage(avgBase: number): 'S' | 'A' | 'B' | 'C' {
  if (avgBase >= 90) return 'S';
  if (avgBase >= 80) return 'A';
  if (avgBase >= 70) return 'B';
  return 'C';
}

export interface EvaluateScoopInput {
  servedWeight: number;
  target: number;
  acceptHalf?: number;
  landing: number;
  patienceRatio: number;
  comboBefore: number;
}

export function evaluateScoop(input: EvaluateScoopInput): ScoopEval {
  const portion = portionPoints(input.servedWeight, input.target, input.acceptHalf);
  const placement = 30 * clamp01(input.landing);
  const speed = 20 * clamp01(input.patienceRatio);
  const base = portion + placement + speed;
  const multiplier = comboMultiplier(input.comboBefore);
  const total = Math.round(base * multiplier);
  const comboAfter = input.comboBefore + 1;
  let quality: ScoopEval['quality'];
  if (portion >= 49.999 && placement >= 29.4) quality = 'perfect';
  else if (base >= 82) quality = 'good';
  else if (base >= 58) quality = 'ok';
  else quality = 'poor';
  return {
    portionPoints: round1(portion),
    placementPoints: round1(placement),
    speedPoints: round1(speed),
    base: round1(base),
    comboBefore: input.comboBefore,
    comboAfter,
    multiplier,
    total,
    quality,
  };
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function satisfied(evalResult: ScoopEval): boolean {
  return evalResult.base >= 76 && evalResult.placementPoints >= 20;
}

export function savingsScore(wasted: number, totalScooped: number): number {
  if (totalScooped < 1) return 0;
  return Math.round(clamp01(1 - wasted / totalScooped) * 100);
}

export function tremorIndex(avgAmplitude: number): number {
  return Math.round(clamp(15 + avgAmplitude * 5.5, 0, 99));
}

export function isPerfectScoop(
  servedWeight: number,
  target: number,
  landing: number,
  acceptHalf?: number,
): boolean {
  return portionPoints(servedWeight, target, acceptHalf) >= 50 && landing >= 0.98;
}

export function varietyForScoop(
  servedWeight: number,
  target: number,
  landing: number,
  acceptHalf?: number,
): string {
  if (isPerfectScoop(servedWeight, target, landing, acceptHalf)) return 'perfect';
  if (landing < 0.25) return 'miss';
  if (portionPoints(servedWeight, target, acceptHalf) < 20) return 'portion-way-off';
  return 'ok';
}

/** 路径长度，用于给分享卡挑一个够戏剧性的轨迹。 */
export function pathLength(path: readonly TracePoint[]): number {
  let len = 0;
  for (let i = 1; i < path.length; i += 1) {
    len += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  }
  return len;
}

export function orderToleranceText(order: Pick<OrderSpec, 'target'>): string {
  const half = Math.max(MIN_GOLDEN_HALF, Math.round(order.target * GOLDEN_RATIO));
  return `${Math.round(order.target - half)}–${Math.round(order.target + half)}g`;
}
