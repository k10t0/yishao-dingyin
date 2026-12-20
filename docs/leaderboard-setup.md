# 每日榜 / 班级榜 · Supabase 配置与维护

《一勺定音》本体是纯静态站点（GitHub Pages）。跨设备榜单需要一张能写入的云数据库，v1.3 选用 Supabase 免费版。

## 当前状态（2026-12-20 已上线）

- 已创建并连接 Supabase 项目 `xuzhiyu001's Project`（Project ref：`qqbenwmeewdtqdtprrrx`，region：`eu-west-1`；GitHub 账号后来改名为 `k10t0`，Supabase 项目名未改）。
- 已执行 [supabase/schema.sql](../supabase/schema.sql)：创建 `scores` 表、两个 RPC 函数，并关闭表的直接读写权限。
- 前端使用的公开配置在 [src/leaderboard-config.ts](../src/leaderboard-config.ts)：
  - `LEADERBOARD_URL`：`https://qqbenwmeewdtqdtprrrx.supabase.co`
  - `LEADERBOARD_KEY`：Supabase 的 publishable key（`sb_publishable_...`），是设计上可以公开的客户端 key。
- 生产环境 RPC 已实测：读取榜单、提交成绩、同设备保留最高分、班级筛选都正常；我们的测试成绩已清空。**之后玩家真实提交的记录保留不动**（截至 v1.3.1 验证时有 `test2`、`phi7heta` 两条）。
- 端到端测试里的榜单提交使用 Playwright 网络 mock，不会写入线上数据库。

> **不要**把数据库密码、`service_role` secret key 或任何私人密钥写进仓库或发到聊天里。前端只应持有 Project URL 和 anon / publishable key。

## 如果以后要换一个 Supabase 项目（或从零复现）

1. 打开 <https://supabase.com/dashboard>，用 GitHub 登录，新建一个免费组织（Organization）和项目：
   - Name：`yishao-dingyin`
   - Database Password：自存，不需要发给任何人
   - Region：Singapore 或 Tokyo 等离使用者近的区域
   - Plan：Free
   - Data Access：只勾选 **Enable Data API**；另外两个自动授权/自动 RLS 的选项可以不勾，SQL 里会显式处理权限。
2. 左侧 **SQL Editor → New query**，粘贴 [supabase/schema.sql](../supabase/schema.sql) 全部内容并 **Run**。看到 `Success. No rows returned` 即成功。
   - SQL 可重复执行，不会清掉已有成绩。
   - 自检：`select * from public.get_daily_leaderboard(current_date, null, 10, null);` 第一次应为 0 行且不报错。
3. 在 **Project Settings → API**（或 **API Keys**）复制 **Project URL** 和 **anon public / Publishable key**，替换 `src/leaderboard-config.ts` 中对应的两个常量。
4. `pnpm build` 后重新部署 `gh-pages`，并在真实浏览器里跑一遍“提交 → 今日榜 → 班级榜”。

## 权限与数据设计

- `scores` 表启用 RLS，同时 `revoke` 了 `anon` / `authenticated` 对表的直接读写；客户端只能调用两个 `security definer` 函数：
  - `submit_daily_score(...)`：校验参数、同一 `player_id` 同一天只保留最高分，并返回今日榜/班级榜名次；
  - `get_daily_leaderboard(date, class_code, limit, viewer)`：返回某个日期（或某个班级码）的前 N 名，`is_me` 高亮自己，不暴露任何 `player_id`。
- 昵称 1–12 个字符；班级码 4–12 位大写字母/数字/下划线/短横线；分数 0–3000；统计字段均有范围校验。
- 每日一勺统一固定“挑战 ×1.32”难度（v1.3.1），因此 `scores` 表不需要保存难度模式；今日榜 / 班级榜上的成绩都在同一抖幅下产生。练习 / 标准 / 挑战只作用于主线。
- 浏览器在 `localStorage` 的 `yishao.profile.v1` 里保存：匿名 `playerId`（UUID）、昵称、上次使用的班级码。没有登录、手机号或真实姓名。
- 这是**娱乐榜单**：分数由客户端提交，服务端只能做范围和一致性检查，无法防止有人改前端作弊。要做严肃比赛，需要提交可重放的输入记录并在服务端复验。

## 线上数据清理（测试用）

在 Supabase SQL Editor 里执行（会弹出 “Potential issue detected” 确认框，点橙色的 **Run query** 才是真正执行）：

```sql
-- 只删测试班级码，不影响真实玩家
delete from public.scores where class_code = 'E2ETEST' returning nickname, score;

-- 查看剩余行数
select count(*) as remaining from public.scores where class_code = 'E2ETEST';
```

更完整的 v1.3 榜单说明见 [leaderboard-v1.3.md](leaderboard-v1.3.md)。
