import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LeaderboardError,
  PROFILE_STORAGE_KEY,
  fetchDailyLeaderboard,
  isValidClassCode,
  leaderboardErrorMessage,
  loadProfile,
  normalizeClassCode,
  normalizeNickname,
  saveProfile,
  submitDailyScore,
  type LeaderboardRow,
} from './leaderboard';
import { LEADERBOARD_KEY, LEADERBOARD_URL } from './leaderboard-config';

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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('榜单昵称、班级码与本地身份', () => {
  it('第一次打开会生成一个匿名 UUID，不要求登录或真实姓名', () => {
    const storage = new MemoryStorage();
    const profile = loadProfile(storage);
    expect(profile.playerId).toMatch(UUID_RE);
    expect(profile.nickname).toBe('');
    expect(profile.classCode).toBe('');
    expect(storage.getItem(PROFILE_STORAGE_KEY)).toBeNull();
  });

  it('昵称去首尾空格、去控制字符，并按字符数限制在 12 个以内', () => {
    expect(normalizeNickname('  手稳的番茄  ')).toBe('手稳的番茄');
    expect(normalizeNickname('干饭\n小勺\u0000')).toBe('干饭小勺');
    expect(Array.from(normalizeNickname('一二三四五六七八九十十一十二十三')).length).toBe(12);
    expect(Array.from(normalizeNickname('😀'.repeat(20))).length).toBe(12);
    expect(normalizeNickname('   ')).toBe('');
  });

  it('班级码只接受 4–12 位字母、数字、下划线或短横线；空值表示不上班级榜', () => {
    expect(isValidClassCode('')).toBe(true);
    expect(isValidClassCode('G23B')).toBe(true);
    expect(isValidClassCode('g-23_b')).toBe(true);
    expect(isValidClassCode('高二三班')).toBe(false);
    expect(isValidClassCode('G2')).toBe(false);
    expect(isValidClassCode('G23 B')).toBe(false);
    expect(isValidClassCode('G'.repeat(13))).toBe(false);
    expect(normalizeClassCode(' g23b ')).toBe('G23B');
    expect(normalizeClassCode('   ')).toBeNull();
  });

  it('本地资料存读往返一致；损坏的 playerId 或班级码会被安全替换/丢弃', () => {
    const storage = new MemoryStorage();
    const profile = loadProfile(storage);
    profile.nickname = '干饭小勺42';
    profile.classCode = 'G23B';
    expect(saveProfile(profile, storage)).toBe(true);
    expect(loadProfile(storage)).toEqual(profile);

    storage.setItem(
      PROFILE_STORAGE_KEY,
      JSON.stringify({ playerId: 'not-a-uuid', nickname: '  米饭师傅  ', classCode: 'bad code' }),
    );
    const sanitized = loadProfile(storage);
    expect(sanitized.playerId).toMatch(UUID_RE);
    expect(sanitized.nickname).toBe('米饭师傅');
    expect(sanitized.classCode).toBe('');

    storage.setItem(PROFILE_STORAGE_KEY, '{not json');
    const recovered = loadProfile(storage);
    expect(recovered.playerId).toMatch(UUID_RE);
    expect(recovered.nickname).toBe('');
  });
});

describe('榜单 RPC 客户端', () => {
  it('提交今日成绩时调用 submit_daily_score，并带上公开 key 与全部统计字段', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          improved: true,
          best_score: 1234,
          best_grade: 'S',
          rank: 2,
          total: 9,
          class_rank: 1,
          class_total: 4,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await submitDailyScore({
      dateKey: '2026-12-20',
      playerId: '11111111-1111-4111-8111-111111111111',
      nickname: '手稳的番茄',
      classCode: 'G23B',
      score: 1234,
      grade: 'S',
      maxCombo: 8,
      tremorIndex: 77,
      perfectCount: 4,
      servedCount: 8,
    });
    expect(result.rank).toBe(2);
    expect(result.class_rank).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${LEADERBOARD_URL}/rest/v1/rpc/submit_daily_score`);
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.apikey).toBe(LEADERBOARD_KEY);
    expect(headers.Authorization).toBe(`Bearer ${LEADERBOARD_KEY}`);
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({
      p_date_key: '2026-12-20',
      p_player_id: '11111111-1111-4111-8111-111111111111',
      p_nickname: '手稳的番茄',
      p_class_code: 'G23B',
      p_score: 1234,
      p_grade: 'S',
      p_max_combo: 8,
      p_tremor_index: 77,
      p_perfect_count: 4,
      p_served_count: 8,
    });
  });

  it('读取榜单时把日期、班级码、查看者和条数传给 get_daily_leaderboard', async () => {
    const rows: LeaderboardRow[] = [
      { rnk: 1, nickname: '干饭小勺42', score: 1500, grade: 'S', max_combo: 9, tremor_index: 88, perfect_count: 6, is_me: false },
      { rnk: 2, nickname: '手稳的番茄', score: 1234, grade: 'A', max_combo: 8, tremor_index: 77, perfect_count: 4, is_me: true },
    ];
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(rows), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await fetchDailyLeaderboard({
      dateKey: '2026-12-20',
      classCode: 'G23B',
      viewerId: '11111111-1111-4111-8111-111111111111',
      limit: 30,
    });
    expect(result).toEqual(rows);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${LEADERBOARD_URL}/rest/v1/rpc/get_daily_leaderboard`);
    expect(JSON.parse(String(init.body))).toEqual({
      p_date_key: '2026-12-20',
      p_class_code: 'G23B',
      p_limit: 30,
      p_viewer: '11111111-1111-4111-8111-111111111111',
    });
  });

  it('把数据库的班级码错误翻译成人话，而不是把 Postgres 报错直接丢给玩家', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ message: 'invalid_class_code' }), { status: 400 })),
    );
    const error = await submitDailyScore({
      dateKey: '2026-12-20',
      playerId: '11111111-1111-4111-8111-111111111111',
      nickname: '手稳的番茄',
      classCode: 'x',
      score: 100,
      grade: 'C',
      maxCombo: 1,
      tremorIndex: 50,
      perfectCount: 0,
      servedCount: 1,
    }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(LeaderboardError);
    expect((error as LeaderboardError).code).toBe('invalid_class_code');
    expect(leaderboardErrorMessage(error)).toContain('4–12 位');
  });

  it('断网时抛出可读的 LeaderboardError，并保留本机分数不受影响', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const error = await fetchDailyLeaderboard({ dateKey: '2026-12-20' }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(LeaderboardError);
    expect((error as LeaderboardError).code).toBe('network');
    expect(leaderboardErrorMessage(error)).toContain('榜单暂时没连上');
  });
});
