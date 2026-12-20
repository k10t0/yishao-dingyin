import { describe, expect, it } from 'vitest';
import { DAYS, GRADE_RANK } from './config';
import {
  SAVE_KEY,
  applyRunResult,
  clearSave,
  completedIndices,
  defaultSave,
  isDayUnlocked,
  loadSave,
  persistSave,
  recommendedDayIndex,
  unlockedThrough,
} from './storage';
import type { Grade, RunResult, SaveData } from './types';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
}

function makeResult(overrides: Partial<RunResult> = {}): RunResult {
  return {
    mode: 'campaign',
    dayId: 'mon',
    weekday: '周一',
    title: '实习窗口',
    shortTitle: '实习窗口',
    score: 500,
    grade: 'A',
    avgBase: 86,
    avgError: 5.2,
    maxCombo: 4,
    satisfactionRate: 100,
    savingsScore: 98,
    tremorIndex: 52,
    totalOrders: 5,
    servedCount: 5,
    satisfiedCount: 5,
    walkouts: 0,
    perfectCount: 1,
    durationSec: 32,
    highlight: null,
    orderResults: [],
    createdAt: '2026-12-20T12:00:00.000Z',
    ...overrides,
  };
}

describe('存档读写', () => {
  it('没有存档时返回干净的默认值', () => {
    const storage = new MemoryStorage();
    const save = loadSave(storage);
    expect(save.version).toBe(1);
    expect(save.settings).toEqual({ sound: true, tremor: 'standard', reducedMotion: false });
    expect(save.results).toEqual({});
    expect(save.daily).toBeNull();
    expect(save.stats).toEqual({ totalServed: 0, totalShifts: 0, graduated: false, bestGrade: null });
  });

  it('保存再读取可以还原完整存档', () => {
    const storage = new MemoryStorage();
    const save = defaultSave({ sound: false, tremor: 'challenge' });
    applyRunResult(save, makeResult({ grade: 'S', score: 1234 }));
    save.daily = { dateKey: '2026-12-20', score: 432, grade: 'A', updatedAt: '2026-12-20T09:00:00.000Z' };
    save.stats.graduated = true;
    expect(persistSave(save, storage)).toBe(true);
    const loaded = loadSave(storage);
    expect(loaded).toEqual(save);
  });

  it('损坏的 JSON 会回退到默认值，不会让游戏崩掉', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_KEY, '{not valid json');
    const save = loadSave(storage);
    expect(save.results).toEqual({});
    expect(save.settings.sound).toBe(true);
    expect(loadSave(null).stats.totalServed).toBe(0);
  });

  it('部分损坏的字段会被净化，合法字段保留', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      SAVE_KEY,
      JSON.stringify({
        settings: { sound: false, tremor: 'impossible', reducedMotion: true },
        results: {
          mon: { score: 888, grade: 'S', bestCombo: 5, updatedAt: 'x' },
          tue: { score: -5, grade: 'Z' },
          notaday: { score: 999, grade: 'S' },
        },
        daily: { dateKey: 123, grade: 'A', score: 400 },
        stats: { totalServed: -4, totalShifts: 3, bestGrade: 'A' },
      }),
    );
    const save = loadSave(storage);
    expect(save.settings.sound).toBe(false);
    expect(save.settings.tremor).toBe('standard');
    expect(save.settings.reducedMotion).toBe(true);
    expect(Object.keys(save.results)).toEqual(['mon']);
    expect(save.results.mon.score).toBe(888);
    expect(save.daily).toBeNull();
    expect(save.stats.totalServed).toBe(0);
    expect(save.stats.totalShifts).toBe(3);
    expect(save.stats.bestGrade).toBe('A');
    expect(save.stats.graduated).toBe(false);
  });

  it('持久化失败不会抛出异常', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota exceeded');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    expect(loadSave(broken).results).toEqual({});
    expect(persistSave(defaultSave(), broken)).toBe(false);
    expect(() => clearSave(broken)).not.toThrow();
  });
});

describe('解锁与推荐下一关', () => {
  it('初始只解锁周一，推荐从周一开始', () => {
    const save = defaultSave();
    expect(unlockedThrough(save)).toBe(0);
    expect(completedIndices(save)).toEqual([]);
    expect(isDayUnlocked(save, DAYS[0])).toBe(true);
    expect(isDayUnlocked(save, DAYS[1])).toBe(false);
    expect(recommendedDayIndex(save)).toBe(0);
  });

  it('完成一天解锁下一天，推荐未完成的第一天', () => {
    const save = defaultSave();
    const outcome = applyRunResult(save, makeResult({ dayId: 'mon', grade: 'B', score: 420 }));
    expect(outcome.improved).toBe(true);
    expect(outcome.previousGrade).toBeNull();
    expect(outcome.newUnlock?.id).toBe('tue');
    expect(unlockedThrough(save)).toBe(1);
    expect(isDayUnlocked(save, DAYS[1])).toBe(true);
    expect(isDayUnlocked(save, DAYS[2])).toBe(false);
    expect(recommendedDayIndex(save)).toBe(1);
    expect(save.stats.totalShifts).toBe(1);
    expect(save.stats.totalServed).toBe(5);
    expect(save.stats.bestGrade).toBe('B');
  });

  it('重玩某天时保留更好的评级和最高分，不降级', () => {
    const save = defaultSave();
    applyRunResult(save, makeResult({ dayId: 'mon', grade: 'A', score: 700, maxCombo: 5 }));
    const worse = applyRunResult(save, makeResult({ dayId: 'mon', grade: 'B', score: 450, maxCombo: 2 }));
    expect(worse.improved).toBe(false);
    expect(worse.newUnlock).toBeNull();
    expect(save.results.mon.grade).toBe('A');
    expect(save.results.mon.score).toBe(700);
    // 出战次数和出餐数仍如实累加
    expect(save.stats.totalShifts).toBe(2);
    expect(save.stats.totalServed).toBe(10);
  });

  it('同评级下更高分才会刷新纪录', () => {
    const save = defaultSave();
    applyRunResult(save, makeResult({ dayId: 'mon', grade: 'A', score: 700 }));
    const betterScore = applyRunResult(save, makeResult({ dayId: 'mon', grade: 'A', score: 750 }));
    expect(betterScore.improved).toBe(true);
    expect(save.results.mon.score).toBe(750);
    expect(save.results.mon.grade).toBe('A');
  });

  it('更高评级即使分数更低也会刷新最佳评级', () => {
    const save = defaultSave();
    applyRunResult(save, makeResult({ dayId: 'mon', grade: 'A', score: 900 }));
    const betterGrade = applyRunResult(save, makeResult({ dayId: 'mon', grade: 'S', score: 800 }));
    expect(betterGrade.improved).toBe(true);
    expect(save.results.mon.grade).toBe('S');
    expect(save.results.mon.score).toBe(800);
    expect(save.stats.bestGrade).toBe('S');
    expect(GRADE_RANK.S).toBeGreaterThan(GRADE_RANK.A);
  });

  it('完成周五后标记毕业，只触发一次', () => {
    const save = defaultSave();
    for (const day of DAYS) applyRunResult(save, makeResult({ dayId: day.id, grade: 'A' }));
    expect(save.stats.graduated).toBe(true);
    expect(unlockedThrough(save)).toBe(4);
    expect(recommendedDayIndex(save)).toBe(4);
    const replay = applyRunResult(save, makeResult({ dayId: 'fri', grade: 'S', score: 999 }));
    expect(replay.firstGraduation).toBe(false);
    expect(save.results.fri.grade).toBe('S');
  });
});

describe('今日一勺', () => {
  it('当天第一次提交会记录，并保存最佳成绩', () => {
    const save = defaultSave();
    const dateKey = '2026-12-20';
    const first = applyRunResult(save, makeResult({ mode: 'daily', dayId: `daily-${dateKey}`, grade: 'B', score: 400 }), dateKey);
    expect(first.improved).toBe(true);
    expect(first.previousGrade).toBeNull();
    expect(save.daily?.dateKey).toBe(dateKey);
    expect(save.daily?.grade).toBe('B');
    const second = applyRunResult(save, makeResult({ mode: 'daily', dayId: `daily-${dateKey}`, grade: 'A', score: 500 }), dateKey);
    expect(second.improved).toBe(true);
    expect(second.previousGrade).toBe('B');
    expect(save.daily?.grade).toBe('A');
    const worse = applyRunResult(save, makeResult({ mode: 'daily', dayId: `daily-${dateKey}`, grade: 'C', score: 100 }), dateKey);
    expect(worse.improved).toBe(false);
    expect(save.daily?.grade).toBe('A');
    // 每日挑战不影响主线解锁和毕业统计中关于主线结果的判断
    expect(unlockedThrough(save)).toBe(0);
    expect(save.stats.totalShifts).toBe(3);
  });

  it('换了一天会重新记录今日最佳，不把昨天的成绩当成今天的', () => {
    const save = defaultSave();
    applyRunResult(save, makeResult({ mode: 'daily', dayId: 'daily-2026-12-20', grade: 'S', score: 900 }), '2026-12-20');
    const nextDay = applyRunResult(save, makeResult({ mode: 'daily', dayId: 'daily-2026-12-21', grade: 'C', score: 200 }), '2026-12-21');
    expect(nextDay.improved).toBe(true);
    expect(nextDay.previousGrade).toBeNull();
    expect(save.daily?.dateKey).toBe('2026-12-21');
    expect(save.daily?.grade).toBe('C');
  });
});

describe('工具函数', () => {
  it('defaultSave 可以带初始设置且不共享引用', () => {
    const save: SaveData = defaultSave({ tremor: 'easy' });
    save.results.mon = { score: 1, grade: 'C' as Grade, bestCombo: 0, updatedAt: 'x' };
    expect(save.settings.tremor).toBe('easy');
    expect(defaultSave().results).toEqual({});
  });
});
