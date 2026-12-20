-- ============================================================================
-- 《一勺定音》每日榜 / 班级榜 · Supabase schema
--
-- 用法：Supabase Dashboard → SQL Editor → New query → 粘贴本文件全部内容 → Run。
-- 可以重复运行：表、索引、函数都用 if not exists / create or replace。
--
-- 设计：
--   · scores 表保存每位匿名玩家某一天的最好成绩；同一 player_id 只保留最高分。
--   · player_id 是浏览器本地生成的随机 UUID，不是登录账号，也不会被榜单接口返回。
--   · 不开放表的直接读写权限；所有读写只经过下面两个 security definer 函数。
--   · 这是“娱乐榜单”：分数由客户端提交，做不到绝对防作弊；只做了合理的范围校验。
--   · class_code 为空 = 只上今日榜；填了 4–12 位字母/数字/下划线/短横线 = 同时上班级榜。
-- ============================================================================

create extension if not exists pgcrypto;

create table if not exists public.scores (
  id uuid primary key default gen_random_uuid(),
  date_key date not null,
  player_id uuid not null,
  nickname text not null,
  class_code text,
  score integer not null,
  grade text not null,
  max_combo integer not null default 0,
  tremor_index integer not null default 0,
  perfect_count integer not null default 0,
  served_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint scores_grade_chk check (grade in ('S', 'A', 'B', 'C')),
  constraint scores_score_chk check (score between 0 and 3000),
  constraint scores_combo_chk check (max_combo between 0 and 64),
  constraint scores_tremor_chk check (tremor_index between 0 and 99),
  constraint scores_perfect_chk check (perfect_count between 0 and 64),
  constraint scores_served_chk check (served_count between 0 and 64),
  constraint scores_nickname_len check (char_length(nickname) between 1 and 12),
  constraint scores_class_code_chk check (class_code is null or class_code ~ '^[A-Z0-9_-]{4,12}$')
);

create unique index if not exists scores_date_player_uidx
  on public.scores (date_key, player_id);

create index if not exists scores_date_score_idx
  on public.scores (date_key, score desc, updated_at asc);

create index if not exists scores_date_class_score_idx
  on public.scores (date_key, class_code, score desc, updated_at asc)
  where class_code is not null;

alter table public.scores enable row level security;

-- 只允许通过下面的 RPC 函数访问；客户端拿到的 anon/publishable key 不能直接读写表。
revoke all on table public.scores from anon, authenticated;
revoke all on table public.scores from public;

-- ----------------------------------------------------------------------------
-- 提交一局“今日一勺”的成绩。
-- 同一设备同一天只保留最高分；昵称/班级码每次提交都会更新（方便后来加入班级）。
-- 返回：{ ok, improved, best_score, best_grade, rank, total, class_rank, class_total }
-- ----------------------------------------------------------------------------
create or replace function public.submit_daily_score(
  p_date_key date,
  p_player_id uuid,
  p_nickname text,
  p_class_code text,
  p_score integer,
  p_grade text,
  p_max_combo integer,
  p_tremor_index integer,
  p_perfect_count integer,
  p_served_count integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nick text;
  v_class text;
  v_existing public.scores%rowtype;
  v_improved boolean := false;
  v_rank integer;
  v_total integer;
  v_class_rank integer;
  v_class_total integer;
begin
  v_nick := left(btrim(regexp_replace(coalesce(p_nickname, ''), '[[:cntrl:]]', '', 'g')), 12);
  v_class := nullif(upper(btrim(coalesce(p_class_code, ''))), '');

  if char_length(v_nick) < 1 then
    raise exception 'nickname_required';
  end if;
  if v_class is not null and v_class !~ '^[A-Z0-9_-]{4,12}$' then
    raise exception 'invalid_class_code';
  end if;
  if p_player_id is null then
    raise exception 'invalid_player_id';
  end if;
  if p_date_key is null or p_date_key < (current_date - 1) or p_date_key > (current_date + 1) then
    raise exception 'date_out_of_range';
  end if;
  if p_score is null or p_score < 0 or p_score > 3000 then
    raise exception 'invalid_score';
  end if;
  if p_grade is null or p_grade not in ('S', 'A', 'B', 'C') then
    raise exception 'invalid_grade';
  end if;
  if p_max_combo is null or p_max_combo < 0 or p_max_combo > 64
     or p_tremor_index is null or p_tremor_index < 0 or p_tremor_index > 99
     or p_perfect_count is null or p_perfect_count < 0 or p_perfect_count > 64
     or p_served_count is null or p_served_count < 0 or p_served_count > 64
     or p_perfect_count > p_served_count then
    raise exception 'invalid_stats';
  end if;

  select * into v_existing
  from public.scores
  where date_key = p_date_key and player_id = p_player_id
  for update;

  if found then
    if p_score > v_existing.score then
      update public.scores
      set nickname = v_nick,
          class_code = v_class,
          score = p_score,
          grade = p_grade,
          max_combo = greatest(v_existing.max_combo, p_max_combo),
          tremor_index = p_tremor_index,
          perfect_count = greatest(v_existing.perfect_count, p_perfect_count),
          served_count = greatest(v_existing.served_count, p_served_count),
          updated_at = now()
      where id = v_existing.id;
      v_improved := true;
    else
      -- 成绩没有更高，只更新展示信息，不降分。
      update public.scores
      set nickname = v_nick,
          class_code = v_class
      where id = v_existing.id;
    end if;
  else
    insert into public.scores (
      date_key, player_id, nickname, class_code, score, grade,
      max_combo, tremor_index, perfect_count, served_count
    ) values (
      p_date_key, p_player_id, v_nick, v_class, p_score, p_grade,
      p_max_combo, p_tremor_index, p_perfect_count, p_served_count
    );
    v_improved := true;
  end if;

  select * into v_existing
  from public.scores
  where date_key = p_date_key and player_id = p_player_id;

  with ranked as (
    select id,
           (rank() over (order by score desc, updated_at asc))::integer as rnk,
           (count(*) over ())::integer as total
    from public.scores
    where date_key = p_date_key
  )
  select rnk, total into v_rank, v_total from ranked where id = v_existing.id;

  if v_class is not null then
    with class_ranked as (
      select id,
             (rank() over (order by score desc, updated_at asc))::integer as rnk,
             (count(*) over ())::integer as total
      from public.scores
      where date_key = p_date_key and class_code = v_class
    )
    select rnk, total into v_class_rank, v_class_total
    from class_ranked
    where id = v_existing.id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'improved', v_improved,
    'best_score', v_existing.score,
    'best_grade', v_existing.grade,
    'rank', v_rank,
    'total', v_total,
    'class_rank', v_class_rank,
    'class_total', v_class_total
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 读取某天的今日榜；传入班级码时只返回该班的榜单；最多 100 条。
-- is_me 用来高亮自己的那一行，不会暴露任何 player_id。
-- ----------------------------------------------------------------------------
create or replace function public.get_daily_leaderboard(
  p_date_key date,
  p_class_code text default null,
  p_limit integer default 50,
  p_viewer uuid default null
) returns table (
  rnk integer,
  nickname text,
  score integer,
  grade text,
  max_combo integer,
  tremor_index integer,
  perfect_count integer,
  is_me boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_class text;
  v_limit integer;
begin
  v_class := nullif(upper(btrim(coalesce(p_class_code, ''))), '');
  v_limit := least(greatest(coalesce(p_limit, 50), 1), 100);
  if v_class is not null and v_class !~ '^[A-Z0-9_-]{4,12}$' then
    raise exception 'invalid_class_code';
  end if;

  return query
  with ranked as (
    select s.id,
           s.player_id,
           s.nickname,
           s.score,
           s.grade,
           s.max_combo,
           s.tremor_index,
           s.perfect_count,
           s.updated_at,
           (rank() over (order by s.score desc, s.updated_at asc))::integer as rnk
    from public.scores s
    where s.date_key = p_date_key
      and (v_class is null or s.class_code = v_class)
  )
  select r.rnk,
         r.nickname,
         r.score,
         r.grade,
         r.max_combo,
         r.tremor_index,
         r.perfect_count,
         (p_viewer is not null and r.player_id = p_viewer) as is_me
  from ranked r
  order by r.score desc, r.updated_at asc
  limit v_limit;
end;
$$;

-- 客户端只拿 anon / publishable key；仅这两个函数可执行。
grant execute on function public.submit_daily_score(date, uuid, text, text, integer, text, integer, integer, integer, integer) to anon, authenticated;
grant execute on function public.get_daily_leaderboard(date, text, integer, uuid) to anon, authenticated;

-- 让 PostgREST/Supabase API 立刻识别刚创建的函数（Schema cache 刷新）。
notify pgrst, 'reload schema';

-- 自检：下面两句只会返回统计，不应报错；如果你愿意可以运行看看。
-- select public.get_daily_leaderboard(current_date, null, 10, null);
-- select count(*) as scores_table_rows from public.scores;
