import { describe, expect, it } from 'vitest';
import { DAYS, POT, PLATE, createCampaignConfig, createDailyConfig } from './config';
import {
  GameSession,
  MISS_DELAY,
  SERVE_DELAY,
  WALKOUT_DELAY,
  type GameEvent,
} from './session';
import { hashString } from './rng';
import type { OrderSpec, ResolveState, SessionConfig } from './types';

const DT = 1 / 60;
const assert: (condition: unknown, message?: string) => asserts condition = (
  condition,
  message = 'assertion failed',
) => {
  if (!condition) throw new Error(message);
};

function step(session: GameSession, frames: number): void {
  for (let i = 0; i < frames; i += 1) session.update(DT);
}

/**
 * 用真实的 pointer 事件和固定步长把一个订单完美地做完：
 * 手停在盆里舀到接近目标 -> 匀速拖到盘心 -> 等勺子停稳 -> 松手。
 */
function servePerfect(session: GameSession): { delivered: number; quality: string; total: number } {
  const order = session.order;
  assert(session.phase === 'playing' && !session.resolve && order, 'should be ready for an order');
  session.pointerDownAt(POT.x, POT.y, 'mouse', 1);
  let guard = 0;
  while (session.weight < order.target - 4.0 && !session.resolve && session.phase === 'playing') {
    session.update(DT);
    guard += 1;
    assert(guard < 900, 'holding should reach near target');
  }
  const steps = 70;
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    session.pointerMoveTo(POT.x + (PLATE.x - POT.x) * t, POT.y + (PLATE.y - POT.y) * t, 1);
    session.update(DT);
  }
  step(session, 14);
  session.pointerUp(1);
  // 断言把上一次的 null 窄化保留了下来；这里显式取回被更新后的 resolve 状态。
  const resolved = session.resolve as ResolveState | null;
  assert(resolved?.kind === 'served', `expected served, got ${resolved?.kind}`);
  const evaluation = resolved.eval;
  assert(evaluation, 'served should carry an eval');
  const delivered = resolved.delivered ?? 0;
  const summary = { delivered, quality: evaluation.quality, total: evaluation.total };
  // 推进出餐后的停顿，进入下一位（或结算）。
  let settle = 0;
  while (session.resolve && session.phase === 'playing') {
    session.update(DT);
    settle += 1;
    assert(settle < 300, 'resolve should finish');
  }
  return summary;
}

function makeShortPatienceConfig(): SessionConfig {
  const config = createDailyConfig('2026-12-20', '12月20日', hashString('test-short-patience'));
  config.orders = config.orders.slice(0, 2).map(
    (order): OrderSpec => ({
      ...order,
      patience: 0.25,
      noLeave: false,
    }),
  );
  config.bursts = [];
  return config;
}

describe('GameSession 基础状态', () => {
  it('简报阶段不接受指针输入，开始后才进入 playing', () => {
    const session = new GameSession(createCampaignConfig(DAYS[0], 1));
    expect(session.phase).toBe('briefing');
    session.pointerDownAt(POT.x, POT.y, 'mouse', 1);
    step(session, 30);
    expect(session.weight).toBe(0);
    expect(session.time).toBe(0);
    const events: GameEvent[] = [];
    session.onEvent((e) => events.push(e));
    session.beginPlay();
    expect(session.phase).toBe('playing');
    expect(events.map((e) => e.type)).toEqual(['begin']);
  });

  it('第一位同学不着急，不会因为时间流逝而离开', () => {
    const session = new GameSession(createCampaignConfig(DAYS[0], 2));
    session.beginPlay();
    step(session, 60 * 20);
    expect(session.currentIndex).toBe(0);
    expect(session.resolve).toBeNull();
    expect(session.patienceRatio).toBe(1);
  });

  it('指针类型和坐标夹在舞台范围内', () => {
    const session = new GameSession(createCampaignConfig(DAYS[0], 2));
    session.beginPlay();
    session.pointerMoveTo(999, -50, 1);
    expect(session.pointerX).toBe(390);
    expect(session.pointerY).toBe(0);
  });
});

describe('舀取、运输与出餐', () => {
  it('按住停稳才会加量，开始拖动就停止加量', () => {
    const session = new GameSession(createCampaignConfig(DAYS[0], 5));
    session.beginPlay();
    session.pointerDownAt(POT.x, POT.y, 'mouse', 1);
    step(session, 30);
    expect(session.weight).toBeGreaterThan(40);
    expect(session.isScooping).toBe(true);
    const beforeMove = session.weight;
    for (let i = 1; i <= 12; i += 1) {
      session.pointerMoveTo(POT.x + i * 2.5, POT.y, 1);
      session.update(DT);
    }
    expect(session.isScooping).toBe(false);
    expect(session.weight).toBeLessThan(beforeMove + 0.01);
  });

  it('在菜盆上方松手是把菜放回去，不扣分也不计入浪费', () => {
    const session = new GameSession(createCampaignConfig(DAYS[0], 5));
    session.beginPlay();
    const events: GameEvent[] = [];
    session.onEvent((e) => events.push(e));
    session.pointerDownAt(POT.x, POT.y, 'mouse', 1);
    step(session, 25);
    expect(session.weight).toBeGreaterThan(30);
    session.pointerUp(1);
    expect(session.resolve).toBeNull();
    expect(session.weight).toBe(0);
    expect(session.scoopedTotal).toBe(0);
    expect(session.wastedTotal).toBe(0);
    expect(session.score).toBe(0);
    expect(events.some((e) => e.type === 'cancel')).toBe(true);
  });

  it('拖得太快会让菜从勺里滴掉，并给出滴漏事件', () => {
    const session = new GameSession(createCampaignConfig(DAYS[2], 5));
    session.beginPlay();
    const events: GameEvent[] = [];
    session.onEvent((e) => events.push(e));
    session.pointerDownAt(POT.x, POT.y, 'mouse', 1);
    step(session, 46);
    const before = session.weight;
    expect(before).toBeGreaterThan(55);
    // 只用了 7 帧就把勺子从盆里甩到盘子上，远超麻婆豆腐的安全速度。
    for (let i = 1; i <= 7; i += 1) {
      const t = i / 7;
      session.pointerMoveTo(POT.x + (PLATE.x - POT.x) * t, POT.y + (PLATE.y - POT.y) * t, 1);
      session.update(DT);
    }
    expect(session.wastedTotal).toBeGreaterThan(0.3);
    expect(session.weight).toBeLessThan(before);
    expect(session.wastedTotal + session.weight).toBeCloseTo(before, 0);
    expect(events.some((e) => e.type === 'drip')).toBe(true);
    // 停几帧再松手：过程里滴掉的分量不会被算进餐盘。
    step(session, 5);
    session.pointerUp(1);
    expect(['served', 'miss']).toContain(session.resolve?.kind);
  });

  it('急拖急停会激起汤汁晃动并滴漏，拿不到完美；这是端稳阶段的技巧空间', () => {
    const session = new GameSession(createCampaignConfig(DAYS[0], 5));
    session.beginPlay();
    session.pointerDownAt(POT.x, POT.y, 'mouse', 1);
    let guard = 0;
    while (session.weight < 96 && guard < 200) {
      session.update(DT);
      guard += 1;
    }
    // 30 帧（0.5 秒）把约 250px 拖完：比安全速度明显更快，到盘心后急停。
    for (let i = 1; i <= 30; i += 1) {
      const t = i / 30;
      session.pointerMoveTo(POT.x + (PLATE.x - POT.x) * t, POT.y + (PLATE.y - POT.y) * t, 1);
      session.update(DT);
    }
    step(session, 14);
    expect(session.swayOver, '急停后汤汁应晃过这盘菜的容忍上限').toBeGreaterThan(0);
    expect(session.wastedTotal, '晃过头的汤汁会滴漏').toBeGreaterThan(1);
    expect(session.swayMag).toBeGreaterThan(session.swayLimit);
    session.pointerUp(1);
    const resolved = session.resolve as ResolveState | null;
    expect(resolved).not.toBeNull();
    expect(resolved?.eval?.quality).not.toBe('perfect');
  });

  it('慢慢拖、在盘子上方停一停，晃动保持在容忍范围内，可以拿到完美', () => {
    const session = new GameSession(createCampaignConfig(DAYS[0], 5));
    session.beginPlay();
    session.pointerDownAt(POT.x, POT.y, 'mouse', 1);
    let guard = 0;
    while (session.weight < 96 && guard < 200) {
      session.update(DT);
      guard += 1;
    }
    // 70 帧（约 1.17 秒）完成同样约 250px 的路程，速度约 213px/s。
    for (let i = 1; i <= 70; i += 1) {
      const t = i / 70;
      session.pointerMoveTo(POT.x + (PLATE.x - POT.x) * t, POT.y + (PLATE.y - POT.y) * t, 1);
      session.update(DT);
    }
    expect(session.swayMag).toBeLessThan(session.swayLimit * 0.4);
    // 到盘后多等一会儿，让惯性晃过最厉害的那一下。
    step(session, 28);
    expect(session.swayOver).toBe(0);
    expect(session.wastedTotal).toBe(0);
    session.pointerUp(1);
    const resolved = session.resolve as ResolveState | null;
    expect(resolved?.kind).toBe('served');
    expect(resolved?.eval?.quality).toBe('perfect');
  });

  it('越滑的菜对晃动的容忍上限越低', () => {
    const rice = new GameSession(createCampaignConfig(DAYS[0], 1));
    const tomato = new GameSession(createCampaignConfig(DAYS[1], 1));
    const mapo = new GameSession(createCampaignConfig(DAYS[2], 1));
    expect(rice.swayLimit).toBeGreaterThan(tomato.swayLimit);
    expect(tomato.swayLimit).toBeGreaterThan(mapo.swayLimit);
  });

  it('完美出餐：分量在黄金区、落点满、得分和连击都正确', () => {
    const session = new GameSession(createCampaignConfig(DAYS[0], 5));
    session.beginPlay();
    const events: GameEvent[] = [];
    session.onEvent((e) => events.push(e));
    const served = servePerfect(session);
    assert(served.delivered >= 95 && served.delivered <= 105, `delivered ${served.delivered}`);
    expect(served.quality).toBe('perfect');
    expect(session.score).toBeGreaterThanOrEqual(98);
    expect(session.combo).toBe(1);
    expect(session.maxCombo).toBe(1);
    expect(session.currentIndex).toBe(1);
    expect(session.orderResults).toHaveLength(1);
    expect(session.orderResults[0].served).toBe(true);
    expect(session.orderResults[0].satisfied).toBe(true);
    expect(session.orderResults[0].eval?.quality).toBe('perfect');
    const servedEvent = events.find((e) => e.type === 'served');
    assert(servedEvent && servedEvent.type === 'served');
    expect(servedEvent.perfect).toBe(true);
    expect(servedEvent.combo).toBe(1);
    expect(events.some((e) => e.type === 'served')).toBe(true);
    expect(events.some((e) => e.type === 'next')).toBe(true);
  });

  it('连续完美出餐会累积连击倍率并打出 S 评级', () => {
    const session = new GameSession(createCampaignConfig(DAYS[0], 77));
    session.beginPlay();
    const evals = [];
    for (let i = 0; i < 5; i += 1) evals.push(servePerfect(session));
    expect(session.phase).toBe('finished');
    const result = session.result;
    assert(result, 'result should exist');
    expect(result.servedCount).toBe(5);
    expect(result.grade).toBe('S');
    expect(result.avgBase).toBeGreaterThanOrEqual(90);
    expect(result.perfectCount).toBe(5);
    expect(result.maxCombo).toBe(5);
    expect(result.walkouts).toBe(0);
    expect(result.savingsScore).toBe(100);
    expect(result.satisfactionRate).toBe(100);
    expect(result.score).toBeGreaterThan(500);
    expect(result.highlight?.kind).toBe('golden');
    expect(result.highlight?.path.length).toBeGreaterThan(5);
    expect(evals.every((e) => e.quality === 'perfect')).toBe(true);
    expect(result.orderResults).toHaveLength(5);
    // 连击倍率从第二勺开始生效
    expect(result.orderResults[1].eval?.multiplier).toBeCloseTo(1.1, 6);
    expect(result.orderResults[4].eval?.multiplier).toBeCloseTo(1.4, 6);
  });

  it('洒到盘外算全洒，打断连击、浪费食材、需要重舀同一单', () => {
    const session = new GameSession(createCampaignConfig(DAYS[0], 5));
    session.beginPlay();
    const events: GameEvent[] = [];
    session.onEvent((e) => events.push(e));
    session.pointerDownAt(POT.x, POT.y, 'mouse', 1);
    step(session, 32);
    const scooped = session.weight;
    expect(scooped).toBeGreaterThan(50);
    // 用正常速度拖到盘外右侧：全程速度不超过米饭的安全速度，不会在半路滴光，
    // 松手后生米落在大盘之外，算出餐失败。
    for (let i = 1; i <= 100; i += 1) {
      const t = i / 100;
      session.pointerMoveTo(POT.x + (390 - POT.x) * t, POT.y + (PLATE.y - POT.y) * t, 1);
      session.update(DT);
    }
    step(session, 12);
    session.pointerUp(1);
    expect(session.resolve?.kind).toBe('miss');
    expect(session.currentIndex).toBe(0);
    expect(session.combo).toBe(0);
    expect(session.score).toBe(0);
    expect(session.wastedTotal).toBeGreaterThan(40);
    expect(session.orderResults).toHaveLength(0);
    expect(events.some((e) => e.type === 'miss')).toBe(true);
    // 等这次“全洒了”的停顿过去
    step(session, Math.ceil(MISS_DELAY / DT) + 2);
    expect(session.resolve).toBeNull();
    expect(session.currentIndex).toBe(0);
    expect(session.weight).toBe(0);
    // 重新舀一勺，这次好好送
    const served = servePerfect(session);
    expect(served.quality).toBe('perfect');
    expect(session.currentIndex).toBe(1);
    expect(session.orderResults).toHaveLength(1);
    expect(session.orderResults[0].wastedWeight).toBeGreaterThan(20);
    expect(session.wastedTotal).toBeGreaterThan(20);
  });

  it('学生等不及会离开，连击清零，随后自动轮到下一位', () => {
    const config = createCampaignConfig(DAYS[1], 8);
    config.orders[0].patience = 0.3;
    const session = new GameSession(config);
    session.beginPlay();
    const events: GameEvent[] = [];
    session.onEvent((e) => events.push(e));
    step(session, 25);
    expect(session.resolve?.kind).toBe('walkout');
    expect(session.combo).toBe(0);
    expect(session.orderResults).toHaveLength(1);
    expect(session.orderResults[0].walkout).toBe(true);
    expect(session.orderResults[0].served).toBe(false);
    expect(events.some((e) => e.type === 'walkout')).toBe(true);
    step(session, Math.ceil(WALKOUT_DELAY / DT) + 2);
    expect(session.currentIndex).toBe(1);
    expect(session.resolve).toBeNull();
  });

  it('整局都让学生等走时仍会正常结束，而不是卡死', () => {
    const session = new GameSession(makeShortPatienceConfig());
    session.beginPlay();
    let guard = 0;
    while (session.phase === 'playing' && guard < 1000) {
      session.update(DT);
      guard += 1;
    }
    expect(session.phase).toBe('finished');
    const result = session.result;
    assert(result, 'result');
    expect(result.servedCount).toBe(0);
    expect(result.walkouts).toBe(2);
    expect(result.grade).toBe('C');
    expect(result.score).toBe(0);
    expect(result.savingsScore).toBe(0);
    expect(result.highlight).toBeNull();
    expect(result.orderResults).toHaveLength(2);
  });

  it('暂停时的宽容取消会把端着的菜放回盆里，不扣分', () => {
    const session = new GameSession(createCampaignConfig(DAYS[0], 5));
    session.beginPlay();
    session.pointerDownAt(POT.x, POT.y, 'mouse', 1);
    step(session, 30);
    expect(session.weight).toBeGreaterThan(40);
    session.cancelHold();
    expect(session.weight).toBe(0);
    expect(session.pointerDown).toBe(false);
    expect(session.scoopedTotal).toBe(0);
    expect(session.wastedTotal).toBe(0);
    expect(session.score).toBe(0);
    expect(session.resolve).toBeNull();
    // 取消后仍可正常开始下一勺
    const served = servePerfect(session);
    expect(served.quality).toBe('perfect');
  });

  it('手抖发作时抖幅短暂上升', () => {
    const config = createCampaignConfig(DAYS[4], 9);
    const session = new GameSession(config);
    session.beginPlay();
    assert(config.bursts.length > 0, 'Friday should have bursts');
    // 把时间快进到第一次发作的中间。update 会驱动内部时间。
    const targetTime = config.bursts[0].start + config.bursts[0].duration * 0.5;
    while (session.time < targetTime) session.update(DT);
    expect(session.burstActive).toBe(true);
    expect(session.tremorAmp).toBeGreaterThan(config.baseTremor * 1.2);
  });

  it('相同种子的一局是可复现的（订单、种子和初始抖动相位）', () => {
    const configA = createDailyConfig('2026-12-20', '12月20日', 20261220);
    const configB = createDailyConfig('2026-12-20', '12月20日', 20261220);
    const a = new GameSession(configA);
    const b = new GameSession(configB);
    expect(a.tremor.sample(1.234)).toEqual(b.tremor.sample(1.234));
    expect(a.orders).toEqual(b.orders);
  });

  it('每日一勺强制最高难度：传入练习也按挑战 ×1.32 计算；主线仍跟随传入设置', () => {
    const daily = new GameSession(createDailyConfig('2026-12-20', '12月20日', 20261220), {
      tremorMode: 'easy',
    });
    expect(daily.tremorMode).toBe('challenge');
    expect(daily.tremor.modeMult).toBe(1.32);

    const campaign = new GameSession(createCampaignConfig(DAYS[0], 5), { tremorMode: 'easy' });
    expect(campaign.tremorMode).toBe('easy');
    expect(campaign.tremor.modeMult).toBe(0.7);
  });
});
