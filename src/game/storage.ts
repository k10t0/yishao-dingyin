import { DAYS, GRADE_RANK } from './config';
import type { DayDef, Grade, RunResult, SaveData, SaveSettings, DayRecord } from './types';

export const SAVE_KEY = 'yishao.save.v1';

export const DEFAULT_SETTINGS: SaveSettings = {
  sound: true,
  tremor: 'standard',
  reducedMotion: false,
};

export function defaultSave(settings: Partial<SaveSettings> = {}): SaveData {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    results: {},
    daily: null,
    stats: {
      totalServed: 0,
      totalShifts: 0,
      graduated: false,
      bestGrade: null,
    },
  };
}

function sanitizeGrade(value: unknown): Grade | null {
  return value === 'S' || value === 'A' || value === 'B' || value === 'C' ? value : null;
}

function sanitizeRecord(raw: unknown): DayRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const grade = sanitizeGrade(r.grade);
  if (!grade || typeof r.score !== 'number' || !Number.isFinite(r.score)) return null;
  return {
    score: Math.max(0, Math.round(r.score)),
    grade,
    bestCombo: typeof r.bestCombo === 'number' ? Math.max(0, Math.round(r.bestCombo)) : 0,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString(),
  };
}

/** 尽力读档；任何损坏的字段都回退到默认值，永远不让坏存档卡住游戏。 */
export function loadSave(storage: Storage | null = safeStorage()): SaveData {
  const fallback = defaultSave();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(SAVE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SaveData> | null;
    if (!parsed || typeof parsed !== 'object') return fallback;
    const out = fallback;
    if (parsed.settings && typeof parsed.settings === 'object') {
      out.settings.sound = parsed.settings.sound !== false;
      out.settings.tremor =
        parsed.settings.tremor === 'easy' ||
        parsed.settings.tremor === 'challenge' ||
        parsed.settings.tremor === 'standard'
          ? parsed.settings.tremor
          : 'standard';
      out.settings.reducedMotion = parsed.settings.reducedMotion === true;
    }
    if (parsed.results && typeof parsed.results === 'object') {
      for (const day of DAYS) {
        const rec = sanitizeRecord((parsed.results as Record<string, unknown>)[day.id]);
        if (rec) out.results[day.id] = rec;
      }
    }
    if (parsed.daily && typeof parsed.daily === 'object') {
      const d = parsed.daily as unknown as Record<string, unknown>;
      const grade = sanitizeGrade(d.grade);
      if (typeof d.dateKey === 'string' && grade && typeof d.score === 'number') {
        out.daily = {
          dateKey: d.dateKey,
          score: Math.max(0, Math.round(d.score)),
          grade,
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : new Date().toISOString(),
        };
      }
    }
    if (parsed.stats && typeof parsed.stats === 'object') {
      const s = parsed.stats as Record<string, unknown>;
      out.stats.totalServed = typeof s.totalServed === 'number' ? Math.max(0, Math.round(s.totalServed)) : 0;
      out.stats.totalShifts = typeof s.totalShifts === 'number' ? Math.max(0, Math.round(s.totalShifts)) : 0;
      out.stats.graduated = s.graduated === true;
      out.stats.bestGrade = sanitizeGrade(s.bestGrade);
    }
    return out;
  } catch {
    return fallback;
  }
}

export function persistSave(save: SaveData, storage: Storage | null = safeStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

export function clearSave(storage: Storage | null = safeStorage()): void {
  try {
    storage?.removeItem(SAVE_KEY);
  } catch {
    // ignore storage failures; progress reset still works in memory
  }
}

export function safeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function completedIndices(save: SaveData): number[] {
  return DAYS.filter((d) => Boolean(save.results[d.id])).map((d) => d.index);
}

/** 解锁到第几天（0-based）。完成前一天就解锁后一天。 */
export function unlockedThrough(save: SaveData): number {
  const completed = completedIndices(save);
  if (completed.length === 0) return 0;
  return Math.min(DAYS.length - 1, Math.max(...completed) + 1);
}

export function isDayUnlocked(save: SaveData, day: DayDef): boolean {
  return day.index <= unlockedThrough(save) || Boolean(save.results[day.id]);
}

/** 主按钮推荐从哪一天开始：优先下一天，全部完成后推荐加餐日。 */
export function recommendedDayIndex(save: SaveData): number {
  const unlocked = unlockedThrough(save);
  for (let i = 0; i <= unlocked; i += 1) {
    if (!save.results[DAYS[i].id]) return i;
  }
  return unlocked;
}

export function betterGrade(a: Grade | null | undefined, b: Grade | null | undefined): boolean {
  if (!a) return false;
  if (!b) return true;
  return GRADE_RANK[a] > GRADE_RANK[b];
}

export interface ApplyResultOutcome {
  improved: boolean;
  previousGrade: Grade | null;
  newUnlock: DayDef | null;
  firstGraduation: boolean;
}

/**
 * 把一局结果写进存档（原地修改）。返回是否刷新纪录、是否新解锁等，供 UI 做反馈。
 */
export function applyRunResult(save: SaveData, result: RunResult, dateKey?: string): ApplyResultOutcome {
  const outcome: ApplyResultOutcome = {
    improved: false,
    previousGrade: null,
    newUnlock: null,
    firstGraduation: false,
  };
  save.stats.totalServed += result.servedCount;
  save.stats.totalShifts += 1;
  if (betterGrade(result.grade, save.stats.bestGrade)) save.stats.bestGrade = result.grade;
  if (result.mode === 'daily') {
    const key = dateKey ?? result.dayId.replace(/^daily-/, '');
    if (save.daily?.dateKey === key) {
      const old = save.daily;
      if (betterGrade(result.grade, old.grade) || (result.grade === old.grade && result.score > old.score)) {
        save.daily = { ...old, score: result.score, grade: result.grade, updatedAt: result.createdAt };
        outcome.improved = true;
        outcome.previousGrade = old.grade;
      }
    } else {
      save.daily = { dateKey: key, score: result.score, grade: result.grade, updatedAt: result.createdAt };
      outcome.improved = true;
      outcome.previousGrade = null;
    }
    return outcome;
  }
  const day = DAYS.find((d) => d.id === result.dayId);
  if (!day) return outcome;
  const beforeUnlocked = unlockedThrough(save);
  const old = save.results[day.id];
  outcome.previousGrade = old?.grade ?? null;
  const improved = !old || betterGrade(result.grade, old.grade) || (result.grade === old.grade && result.score > old.score);
  if (improved) {
    save.results[day.id] = {
      score: result.score,
      grade: result.grade,
      bestCombo: Math.max(old?.bestCombo ?? 0, result.maxCombo),
      updatedAt: result.createdAt,
    };
    outcome.improved = true;
  } else if (old) {
    old.bestCombo = Math.max(old.bestCombo, result.maxCombo);
  }
  const afterUnlocked = unlockedThrough(save);
  if (afterUnlocked > beforeUnlocked) {
    outcome.newUnlock = DAYS[afterUnlocked] ?? null;
  }
  if (day.id === 'fri' && !save.stats.graduated) {
    save.stats.graduated = true;
    outcome.firstGraduation = true;
  }
  return outcome;
}

/** 根据已有成绩重新计算解锁边界（通常无需调用，applyRunResult 已处理）。 */
export function normalizeProgress(save: SaveData): void {
  if (Object.keys(save.results).length === 0) return;
  // 保持 unlockedThrough 由完成情况动态推导，无需单独存字段。
}
