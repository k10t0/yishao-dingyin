import { describe, expect, it } from 'vitest';
import {
  DAYS,
  DISHES,
  GOLDEN_RATIO,
  MIN_GOLDEN_HALF,
  PLATE,
  POT,
  buildOrders,
  createDailyConfig,
} from './config';
import { hashString, localDateKey } from './rng';
import type { OrderSpec } from './types';

/**
 * “手感护栏”测试。
 *
 * 这些不是游戏规则对错的测试，而是防止以后调参数时不小心把操作窗口调得太窄、
 * 或把舀饭时间调得太长。v1.1 校准的目标：
 *   - 任何订单的黄金区分量窗口 ≥ 115ms（一次从容的“看到—动手”反应）；
 *   - 任何订单的可接受窗口 ≥ 200ms；
 *   - 舀到目标量不超过 2 秒，避免等待感。
 */

interface Measured {
  label: string;
  order: OrderSpec;
  goldenWindowMs: number;
  acceptWindowMs: number;
  holdToTargetMs: number;
}

function measure(label: string, order: OrderSpec): Measured {
  const dish = DISHES[order.dishId];
  const goldenHalf = Math.max(MIN_GOLDEN_HALF, order.target * GOLDEN_RATIO);
  return {
    label,
    order,
    goldenWindowMs: (2 * goldenHalf * 1000) / dish.fillRate,
    acceptWindowMs: (2 * order.acceptHalf * 1000) / dish.fillRate,
    holdToTargetMs: (order.target * 1000) / dish.fillRate,
  };
}

function allOrders(): Measured[] {
  const out: Measured[] = [];
  for (const day of DAYS) {
    for (const [i, order] of buildOrders(day, 20261220).entries()) {
      out.push(measure(`${day.weekday} 第${i + 1} 位`, order));
    }
  }
  // 每日挑战的订单每天不同，扫一整年确保极端组合（80g、144g、三种菜）也被覆盖。
  for (let offset = 0; offset < 366; offset += 1) {
    const date = new Date(2026, 0, 1 + offset, 12, 0, 0);
    const key = localDateKey(date);
    const config = createDailyConfig(key, key, hashString(`yishao-daily-${key}`));
    for (const [i, order] of config.orders.entries()) {
      out.push(measure(`每日 ${key} 第${i + 1} 位`, order));
    }
  }
  return out;
}

const ORDERS = allOrders();

describe('v1.1 手感护栏', () => {
  it('覆盖所有主线订单和全年每日挑战订单', () => {
    expect(ORDERS.length).toBeGreaterThan(2900);
    // 每日挑战不能出现 65g 这种过小的目标
    expect(Math.min(...ORDERS.map((m) => m.order.target))).toBeGreaterThanOrEqual(80);
    expect(Math.max(...ORDERS.map((m) => m.order.target))).toBeLessThanOrEqual(145);
  });

  it('任何订单的黄金区分量窗口都不小于 115ms', () => {
    const worst = [...ORDERS].sort((a, b) => a.goldenWindowMs - b.goldenWindowMs)[0];
    expect(worst.goldenWindowMs).toBeGreaterThanOrEqual(115);
    // 防止回退到“手一抖就错过”的区间
    for (const item of ORDERS) {
      expect(item.goldenWindowMs, `${item.label} ${item.order.dishId} ${item.order.target}g`).toBeGreaterThanOrEqual(115);
    }
  });

  it('任何订单的可接受窗口都不小于 200ms', () => {
    const worst = [...ORDERS].sort((a, b) => a.acceptWindowMs - b.acceptWindowMs)[0];
    expect(worst.acceptWindowMs).toBeGreaterThanOrEqual(200);
    for (const item of ORDERS) {
      expect(item.acceptWindowMs, `${item.label}`).toBeGreaterThanOrEqual(200);
    }
  });

  it('舀到目标量的时间不超过 2 秒，不会为了宽容而变得拖沓', () => {
    const slowest = [...ORDERS].sort((a, b) => b.holdToTargetMs - a.holdToTargetMs)[0];
    expect(slowest.holdToTargetMs).toBeLessThanOrEqual(2000);
    // 黄金区的最大窗口也保持克制：它只是在食物上多停一小会儿，不是无限宽容。
    expect(Math.max(...ORDERS.map((m) => m.goldenWindowMs))).toBeLessThanOrEqual(280);
  });

  it('手感梯度的方向没有变：米饭最稳，番茄炒蛋次之，麻婆豆腐最需要小心', () => {
    expect(DISHES.rice.safeSpeed).toBeGreaterThan(DISHES.tomato.safeSpeed);
    expect(DISHES.tomato.safeSpeed).toBeGreaterThan(DISHES.mapo.safeSpeed);
    expect(DISHES.mapo.slosh).toBeGreaterThan(DISHES.tomato.slosh);
    expect(DISHES.tomato.slosh).toBeGreaterThan(DISHES.rice.slosh);
    // v1.1 校准后的绝对值：给普通拖动留下余量，但麻婆豆腐仍明显更苛刻。
    expect(DISHES.rice.safeSpeed).toBeGreaterThanOrEqual(390);
    expect(DISHES.tomato.safeSpeed).toBeGreaterThanOrEqual(330);
    expect(DISHES.mapo.safeSpeed).toBeGreaterThanOrEqual(290);
    expect(DISHES.mapo.slosh).toBeLessThanOrEqual(1.18);
  });

  it('v1.2 手机端运输距离护栏：菜盆到餐盘至少 240px，不再是 187px 的“一步到位”', () => {
    const distance = Math.hypot(PLATE.x - POT.x, PLATE.y - POT.y);
    expect(distance).toBeGreaterThanOrEqual(240);
    // 餐盘甜区也收小了一点（v1.0 是 78×56，v1.1 是 64×46）。
    expect(PLATE.rx).toBeLessThanOrEqual(66);
    expect(PLATE.ry).toBeLessThanOrEqual(48);
  });
});
