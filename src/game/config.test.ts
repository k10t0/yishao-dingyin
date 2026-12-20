import { describe, expect, it } from 'vitest';
import {
  DAILY_TREMOR_MODE,
  DAYS,
  DISHES,
  TREMOR_LEVELS,
  buildBursts,
  buildOrders,
  createCampaignConfig,
  createDailyConfig,
  tremorModeFor,
  variantMultiplier,
} from './config';
import { hashString, localDateKey } from './rng';

describe('菜品与关卡配置', () => {
  it('五个关卡按顺序排列且数据完整', () => {
    expect(DAYS).toHaveLength(5);
    DAYS.forEach((day, index) => {
      expect(day.index).toBe(index);
      expect(day.students).toBeGreaterThan(0);
      expect(day.baseTremor).toBeGreaterThan(0);
      expect(day.patience).toBeGreaterThan(0);
      expect(day.dishes.length).toBeGreaterThan(0);
      for (const dish of day.dishes) expect(DISHES[dish]).toBeDefined();
    });
  });

  it('三种菜都有不同手感和配色', () => {
    const ids = Object.keys(DISHES);
    expect(ids).toEqual(['rice', 'tomato', 'mapo']);
    expect(DISHES.rice.safeSpeed).toBeGreaterThan(DISHES.tomato.safeSpeed);
    expect(DISHES.tomato.safeSpeed).toBeGreaterThan(DISHES.mapo.safeSpeed);
    expect(DISHES.mapo.slosh).toBeGreaterThan(DISHES.tomato.slosh);
    expect(DISHES.tomato.slosh).toBeGreaterThan(DISHES.rice.slosh);
  });
});

describe('订单生成', () => {
  it('周一有 5 位同学，第一位不着急，其他同学有耐心限制', () => {
    const orders = buildOrders(DAYS[0], 123);
    expect(orders).toHaveLength(5);
    expect(orders[0].noLeave).toBe(true);
    expect(orders[0].target).toBe(100);
    expect(orders[0].dishId).toBe('rice');
    expect(orders[0].label).toBe('正常份');
    expect(orders.slice(1).every((o) => !o.noLeave)).toBe(true);
  });

  it('每位同学有可复现的随机外观种子', () => {
    const a = buildOrders(DAYS[1], 456);
    const b = buildOrders(DAYS[1], 456);
    const c = buildOrders(DAYS[1], 457);
    expect(a).toEqual(b);
    expect(c.map((o) => o.studentSeed)).not.toEqual(a.map((o) => o.studentSeed));
  });

  it('周四订单轮换三种菜与三种分量', () => {
    const orders = buildOrders(DAYS[3], 1);
    expect(orders).toHaveLength(8);
    expect(new Set(orders.map((o) => o.dishId)).size).toBe(3);
    expect(new Set(orders.map((o) => o.target))).toEqual(new Set([80, 100, 120]));
    expect(orders[0].label).toBe('半份');
    expect(orders[1].label).toBe('加量');
  });

  it('周五的“多一点 / 少一点”会换算成最终目标量', () => {
    const orders = buildOrders(DAYS[4], 7);
    expect(orders).toHaveLength(9);
    // 第 3 位：基础 100g，多一点 -> 120g
    expect(orders[2].variant).toBe('more');
    expect(orders[2].target).toBe(120);
    expect(orders[2].label).toBe('多一点');
    // 第 5 位：基础 100g，少一点 -> 80g
    expect(orders[4].variant).toBe('less');
    expect(orders[4].target).toBe(80);
    expect(orders[4].label).toBe('少一点');
    expect(variantMultiplier('more')).toBe(1.2);
    expect(variantMultiplier('less')).toBe(0.8);
  });

  it('所有订单的目标量都是 5 的倍数，便于阅读', () => {
    for (const day of DAYS) {
      for (const order of buildOrders(day, 99)) {
        expect(order.target % 5).toBe(0);
        expect(order.acceptHalf).toBeGreaterThanOrEqual(10);
      }
    }
  });
});

describe('关卡会话配置', () => {
  it('主线配置带教程标记、每日菜单和可选的手抖发作', () => {
    const mon = createCampaignConfig(DAYS[0], 123);
    expect(mon.mode).toBe('campaign');
    expect(mon.tutorial).toBe(true);
    expect(mon.bursts).toHaveLength(0);
    const fri = createCampaignConfig(DAYS[4], 123);
    expect(fri.bursts.length).toBeGreaterThan(0);
    for (const b of fri.bursts) {
      expect(b.duration).toBeGreaterThan(0);
      expect(b.strength).toBeGreaterThan(1);
      expect(b.start).toBeGreaterThan(0);
    }
  });

  it('同一个种子生成的关卡完全相同', () => {
    expect(createCampaignConfig(DAYS[2], 777)).toEqual(createCampaignConfig(DAYS[2], 777));
  });

  it('手抖发作只在启用时生成，并且前半局不会立刻发作', () => {
    expect(buildBursts(false, 1, 9, 8)).toEqual([]);
    const bursts = buildBursts(true, 42, 9, 8);
    expect(bursts.length).toBeGreaterThan(0);
    expect(bursts[0].start).toBeGreaterThan(3.5);
    for (let i = 1; i < bursts.length; i += 1) {
      expect(bursts[i].start).toBeGreaterThan(bursts[i - 1].start + bursts[i - 1].duration);
    }
  });

  it('今日一勺同一天同种子完全复现，换一天订单与手抖相位会变化', () => {
    const key = '2026-12-20';
    const seed = hashString(`yishao-daily-${key}`);
    const a = createDailyConfig(key, '12月20日', seed);
    const b = createDailyConfig(key, '12月20日', seed);
    const c = createDailyConfig('2026-12-21', '12月21日', hashString('yishao-daily-2026-12-21'));
    expect(a).toEqual(b);
    expect(a.orders).toHaveLength(8);
    expect(a.orders[0].variant).toBe('normal');
    expect(a.orders.every((o) => o.target % 5 === 0)).toBe(true);
    expect(c.seed).not.toBe(a.seed);
    expect(a.dateLabel).toBe('12月20日');
    expect(a.dateKey).toBe(key);
    expect(a.tip).toContain('挑战');
  });

  it('每日一勺固定最高难度：不论手抖设置如何都用挑战 ×1.32，主线仍跟随设置', () => {
    expect(DAILY_TREMOR_MODE).toBe('challenge');
    expect(TREMOR_LEVELS.challenge.mult).toBe(Math.max(...Object.values(TREMOR_LEVELS).map((level) => level.mult)));
    expect(TREMOR_LEVELS.challenge.mult).toBe(1.32);
    for (const setting of ['easy', 'standard', 'challenge'] as const) {
      expect(tremorModeFor('daily', setting)).toBe('challenge');
    }
    expect(tremorModeFor('campaign', 'easy')).toBe('easy');
    expect(tremorModeFor('campaign', 'standard')).toBe('standard');
    expect(tremorModeFor('campaign', 'challenge')).toBe('challenge');
  });

  it('本地日期键使用本地时区，格式正确', () => {
    expect(localDateKey(new Date(2026, 11, 20, 23, 59))).toBe('2026-12-20');
    expect(localDateKey(new Date(2026, 0, 2, 0, 1))).toBe('2026-01-02');
  });
});
