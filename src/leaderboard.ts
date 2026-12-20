import { LEADERBOARD_KEY, LEADERBOARD_URL } from './leaderboard-config';
import type { Grade } from './game/types';

export const PROFILE_STORAGE_KEY = 'yishao.profile.v1';
export const NICKNAME_MAX = 12;
export const CLASS_CODE_PATTERN = /^[A-Z0-9_-]{4,12}$/;

export interface PlayerProfile {
  /** 匿名 UUID；同一天同一设备只保留最高分，不会出现在榜单返回值里。 */
  playerId: string;
  nickname: string;
  classCode: string;
}

export interface LeaderboardRow {
  rnk: number;
  nickname: string;
  score: number;
  grade: Grade;
  max_combo: number;
  tremor_index: number;
  perfect_count: number;
  is_me: boolean;
}

export interface SubmitDailyScoreInput {
  dateKey: string;
  playerId: string;
  nickname: string;
  classCode: string | null;
  score: number;
  grade: Grade;
  maxCombo: number;
  tremorIndex: number;
  perfectCount: number;
  servedCount: number;
}

export interface SubmitDailyScoreResult {
  ok: boolean;
  improved: boolean;
  best_score: number;
  best_grade: Grade;
  rank: number;
  total: number;
  class_rank: number | null;
  class_total: number | null;
}

export class LeaderboardError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 0) {
    super(message);
    this.name = 'LeaderboardError';
    this.code = code;
    this.status = status;
  }
}

export function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function makePlayerId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fall through to the simple UUID v4 fallback
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function normalizeNickname(raw: string): string {
  return Array.from(raw.replace(/[\u0000-\u001f\u007f]/g, '').trim())
    .slice(0, NICKNAME_MAX)
    .join('');
}

export function normalizeClassCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return code.length > 0 ? code : null;
}

export function isValidClassCode(raw: string): boolean {
  const code = raw.trim().toUpperCase();
  return code.length === 0 || CLASS_CODE_PATTERN.test(code);
}

export function makeDefaultNickname(): string {
  const prefixes = ['手稳的', '干饭的', '抖勺的', '黄金', '加餐', '米粒'];
  const nouns = ['番茄', '豆腐', '米粒', '饭团', '汤勺', '师傅'];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  const noun = nouns[Math.floor(Math.random() * nouns.length)];
  return `${prefix}${noun}${Math.floor(10 + Math.random() * 90)}`;
}

export function loadProfile(storage: Storage | null = safeLocalStorage()): PlayerProfile {
  const fallback: PlayerProfile = { playerId: makePlayerId(), nickname: '', classCode: '' };
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PlayerProfile> | null;
    if (!parsed || typeof parsed !== 'object') return fallback;
    const uuidLike =
      typeof parsed.playerId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed.playerId)
        ? parsed.playerId
        : fallback.playerId;
    const nickname = typeof parsed.nickname === 'string' ? normalizeNickname(parsed.nickname) : '';
    const classCandidate = typeof parsed.classCode === 'string' ? normalizeClassCode(parsed.classCode) : null;
    return {
      playerId: uuidLike,
      nickname,
      classCode: classCandidate && CLASS_CODE_PATTERN.test(classCandidate) ? classCandidate : '',
    };
  } catch {
    return fallback;
  }
}

export function saveProfile(profile: PlayerProfile, storage: Storage | null = safeLocalStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

function userMessage(code: string): string {
  switch (code) {
    case 'nickname_required':
      return '先给自己起个 1–12 个字的昵称吧';
    case 'invalid_class_code':
      return '班级码要用 4–12 位字母、数字、下划线或短横线';
    case 'date_out_of_range':
      return '今天的榜单已经换锅啦，回主页再开一局今日一勺吧';
    case 'invalid_stats':
    case 'invalid_score':
    case 'invalid_grade':
      return '这份成绩看起来不太对，换一局再来吧';
    default:
      return '榜单暂时没连上，稍后再试（成绩还在本机）';
  }
}

async function callRpc<T>(name: string, payload: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${LEADERBOARD_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: LEADERBOARD_KEY,
        Authorization: `Bearer ${LEADERBOARD_KEY}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (error) {
    if ((error as { name?: string } | null)?.name === 'AbortError') throw error;
    throw new LeaderboardError('network', userMessage('network'));
  }
  if (!response.ok) {
    let code = 'unknown';
    let text = '';
    try {
      const body = (await response.json()) as { message?: string; code?: string; hint?: string };
      text = body.message ?? body.hint ?? '';
      // PostgREST 的 raise exception 文本通常在 message 里，例如 "invalid_class_code"
      const found = Object.keys({
        nickname_required: 1,
        invalid_class_code: 1,
        date_out_of_range: 1,
        invalid_stats: 1,
        invalid_score: 1,
        invalid_grade: 1,
      }).find((candidate) => text.includes(candidate));
      code = found ?? body.code ?? 'unknown';
    } catch {
      // ignore body parse failures
    }
    throw new LeaderboardError(code, userMessage(code), response.status);
  }
  return (await response.json()) as T;
}

export async function submitDailyScore(
  input: SubmitDailyScoreInput,
  signal?: AbortSignal,
): Promise<SubmitDailyScoreResult> {
  return callRpc<SubmitDailyScoreResult>(
    'submit_daily_score',
    {
      p_date_key: input.dateKey,
      p_player_id: input.playerId,
      p_nickname: input.nickname,
      p_class_code: input.classCode,
      p_score: input.score,
      p_grade: input.grade,
      p_max_combo: input.maxCombo,
      p_tremor_index: input.tremorIndex,
      p_perfect_count: input.perfectCount,
      p_served_count: input.servedCount,
    },
    signal,
  );
}

export async function fetchDailyLeaderboard(
  input: { dateKey: string; classCode?: string | null; viewerId?: string | null; limit?: number },
  signal?: AbortSignal,
): Promise<LeaderboardRow[]> {
  const rows = await callRpc<LeaderboardRow[]>(
    'get_daily_leaderboard',
    {
      p_date_key: input.dateKey,
      p_class_code: input.classCode ?? null,
      p_limit: input.limit ?? 30,
      p_viewer: input.viewerId ?? null,
    },
    signal,
  );
  return Array.isArray(rows) ? rows : [];
}

export function leaderboardErrorMessage(error: unknown): string {
  if (error instanceof LeaderboardError) return error.message;
  return userMessage('network');
}
