# v1.3 今日榜 / 班级榜（含 v1.3.1 每日难度公平性）

日期：2026-12-20（v1.3.1 同日修订）  
前置：v1.2 手感验证通过，玩法冻结；按用户选择进入“每日榜 / 班级榜”方向。

## 玩家看到的

### 主菜单奖杯

菜单右上角新增 **奖杯图标**（音效、设置旁边），点开“今日英雄榜”：

- **今日榜**：当天所有匿名玩家的“今日一勺”最高分排名（前 30 名），显示名次、昵称、评级、分数、最高连击、抖勺指数、完美勺数；自己的行有“我”的高亮。
- **班级榜**：输入一个由同学之间约定的班级码（4–12 位字母/数字/下划线/短横线，如 `G23B`），只看这个班**今天**的成绩。当前实现是“今日班级榜”，不是累计榜。
- 每日 00:00（玩家本地时间）换榜；同一天所有人“今日一勺”的订单/抖动种子相同，并**统一按最高难度“挑战 ×1.32”**计算，所以分数可以直接比较。
- 空榜、加载中、非法班级码、断网都有对应提示；没有 `player_id` 暴露在页面上。

### 今日一勺的结算页

完成 8 位同学的“今日一勺”后，结算页在“本局高光”和“再抖一勺”之间新增一张榜单卡：

1. 自动填好昵称（首次会生成一个随机昵称，如“加餐师傅49”，可以改）和上次用的班级码；
2. 填写昵称、**可选**班级码，点“上榜”；
3. 成功后提示：今日榜第 X 名 / 共 Y 人；填了班级码还会提示班级榜名次；
4. 同一设备同一天重复提交只保留最高分，但昵称和班级码可以随时改，再点“更新上榜”；
5. 不合法的昵称/班级码在本地就拦住，不发请求；网络失败不会影响本地成绩与主线进度。

“看完整榜单 →”会直接打开当前日期/当前班级的完整弹窗。

### 每日难度统一（v1.3.1 公平性修订）

在 v1.3 上线后，用户提出了一个关键问题：**每日挑战难度是否受玩家选择影响？** 答案原本是“部分会”，这是一个榜单公平性漏洞：

- 每日订单、学生种子、耐心、基础抖幅和手抖发作时间表都由日期种子决定，这部分不变；
- 但 `beginBriefing()` 把设置里的 `save.settings.tremor` 传给了每日会话，所以“练习 ×0.7 / 标准 ×1 / 挑战 ×1.32”会实际改变每日一勺的抖幅；
- 每天的上榜记录里没有保存难度模式，三类难度的成绩混在同一张今日榜 / 班级榜上。

**v1.3.1 的规则：每日一勺固定最高难度“挑战 ×1.32”；练习 / 标准 / 挑战只作用于主线五天。**

实现与说明：

- `src/game/config.ts` 新增 `DAILY_TREMOR_MODE = 'challenge'` 与 `tremorModeFor(mode, setting)`：每日恒为 `challenge`，主线才返回玩家设置。
- `src/main.ts` 的 `beginBriefing()` 用 `tremorModeFor(config.mode, save.settings.tremor)` 创建会话；每日简报的抖动强度固定显示 **“挑战（固定）”**，提示语写明“今日一勺固定挑战难度 ×1.32：同样的订单、同样的抖动”。
- `src/game/session.ts` 的构造器再加一道保险：`config.mode === 'daily'` 时无论调用方传什么 `tremorMode`，都强制 `'challenge'`。单元测试直接给每日会话传 `easy`，断言实际 `tremorMode === 'challenge'`、`tremor.modeMult === 1.32`；主线传 `easy` 仍是 `0.7`。
- 设置弹窗副标题改为“今日一勺固定挑战 ×1.32；这里的强度只作用于主线五天”，三档说明追加“只作用于主线”；玩法说明里的“今日一勺”同步写明固定挑战 ×1.32。
- 主菜单“今日一勺”按钮的无障碍标签、每日简报 tip 也同步说明；每日结算的榜单现在全部来自同一难度，“今日榜 / 班级榜”可比性成立。
- 局内的疲劳（按住 >0.9s，最高 +28%）和紧张（耐心 <38%，最高 +22%）仍然存在——它们是对玩家操作的反馈，不是可自由选择的低难度档位。

## 数据流

```text
GameSession 结算 RunResult (score/grade/maxCombo/tremorIndex/perfectCount/servedCount)
        │
        ▼
main.ts  handleResultBoardSubmit()
        │  normalizeNickname / normalizeClassCode 本地校验
        ▼
src/leaderboard.ts  submitDailyScore() ──POST──►  Supabase RPC submit_daily_score
        │                                          │
        │                                          ├─ 参数范围 / 班级码 / 日期 ±1 天校验
        │                                          ├─ 同 player_id+date 只保留最高分
        │                                          └─ 计算今日榜名次、班级榜名次
        │
        ▼
结算页反馈：已上榜 + 名次；profile 写回 localStorage

菜单奖杯 → openBoardModal()
        │
        ▼
fetchDailyLeaderboard({dateKey, classCode, viewerId, limit:30})
        └──POST──► Supabase RPC get_daily_leaderboard
```

- 匿名身份：`localStorage['yishao.profile.v1'] = { playerId, nickname, classCode }`。`playerId` 是首次加载时生成的 UUID；榜单接口只返回 `is_me`，不返回它。
- 公开配置：`src/leaderboard-config.ts` 里是 Project URL 和 publishable key，可以安全地打包进前端；权限由 RLS + RPC 限制。
- 数据库：`supabase/schema.sql`；完整配置/清理步骤见 [leaderboard-setup.md](leaderboard-setup.md)。

## 接口约定

### `submit_daily_score`

参数（全部由 PostgREST 按名字传入）：
`p_date_key date, p_player_id uuid, p_nickname text, p_class_code text, p_score int, p_grade text, p_max_combo int, p_tremor_index int, p_perfect_count int, p_served_count int`

返回：

```json
{
  "ok": true,
  "improved": true,
  "best_score": 1012,
  "best_grade": "S",
  "rank": 2,
  "total": 2,
  "class_rank": 2,
  "class_total": 2
}
```

`improved=false` 表示今天已有一份不低于本次的成绩：保留原最高分，只更新昵称/班级码，名次仍返回当前最高分的名次。

### `get_daily_leaderboard`

参数：`p_date_key date, p_class_code text, p_limit int (1–100), p_viewer uuid`

返回数组，每行：

```json
{
  "rnk": 1,
  "nickname": "干饭小勺42",
  "score": 1580,
  "grade": "S",
  "max_combo": 9,
  "tremor_index": 86,
  "perfect_count": 6,
  "is_me": false
}
```

并列分数按 `updated_at` 先到先得；显示前 30 名。

## 防作弊边界（诚实说明）

- 已做：服务端校验分数 0–3000、评级 ∈ {S,A,B,C}、统计范围、`perfect_count ≤ served_count`、昵称/班级码长度与格式、日期在服务器前后 1 天内；表不开放直接读写；`player_id` 不出现在公开返回值。
- 没做：账号登录、设备指纹、请求限流、输入轨迹复验。懂开发者工具的人仍然可以伪造一条分数后调用 RPC；班级码也只是“约定俗成”的共享口令，不是私密房间。**这是一个同学之间图一乐的榜单，不是正式比赛系统。**
- 后续如果要更严肃：在 `submit_daily_score` 里加输入事件日志哈希/重放校验、按 IP/设备限流、加班级管理员或邀请码；或者迁到带匿名登录与 Row Level Security 的正式架构。

## 验证记录

- **单元测试**：`src/leaderboard.test.ts` 新增 8 条，覆盖匿名 UUID、昵称/班级码归一化、本地资料损坏恢复、RPC 参数与公开 key 请求头、班级码错误翻译、断网错误；`config.test.ts` / `session.test.ts` 各新增 1 条每日难度公平性测试（每日强制挑战 ×1.32，主线仍跟随设置）。合计 **78 条**通过。
- **端到端**：`tests/e2e.mjs` 新增“今日榜与班级榜”一组，使用 Playwright 拦截 RPC：
  - 主菜单奖杯 → 今日榜加载 → “我”的高亮 → 指标文案；
  - 切班级榜 → 非法班级码被拦 → `G23B` 只加载该班；
  - 今日一勺 8 单全部送达（固定挑战难度下不要求每单 perfect，避免实时测试抖动）→ 结算页上榜表单 → 客户端拦非法班级码 → 合法提交；
  - 每日一勺开始前把设置切到“练习”，简报仍显示“挑战（固定）”，实际会话 `tremorMode === 'challenge'`，主线设置仍是 `easy`；榜单提交组也断言每日会话为 `challenge`；
  - 断言 payload 的日期、昵称、班级码、分数、评级、完美数 / 连击 / 抖勺指数与实际结算一致、匿名 `player_id` 与 localStorage 一致；
  - 成功后按钮变“已上榜 ✓”，改班级码变“更新上榜”；“看完整榜单”带 viewer 高亮自己。
  - 合计 **6 组** E2E 通过；该组不访问线上 Supabase。
- **线上实测**（v1.3 上线时，每日固定挑战之前；本地预览 + 真实 Supabase + 真浏览器）：
  - 用 8 单完美打了一局，提交 `榜单测试员 / E2ETEST / 1012 分`，返回 `今日榜第 2 名 / 共 2 人 · 班级榜第 2 名 / 共 2 人`；
  - 今日榜与班级榜弹窗都读到该记录并用“我”高亮；
  - 随后在 Supabase SQL Editor 里删除了 `class_code = 'E2ETEST'` 的两条测试数据并验证 `remaining = 0`。
- **生产域名实测**（当时为 `https://xuzhiyu001.github.io/yishao-dingyin/`；GitHub 账号后来改名 `k10t0`，现地址为 `https://k10t0.github.io/yishao-dingyin/`）：
  - 部署完成后在公网页面里直接调用同一套 RPC 写入一条 `端到端验证 / E2ETEST2 / 432 分 / B 级` 的临时成绩（验证 GitHub Pages → Supabase 的 CORS 与 publishable key POST 链路）；
  - 打开班级榜 `E2ETEST2`，UI 正常显示该行与“班级码 E2ETEST2 · 1 位同学上榜”；
  - 随后再次在 SQL Editor 里删除所有 `E2ETEST*` 测试数据，并确认 `select count(*) from public.scores` 为 **0**——v1.3 以空榜状态交付。此后已有玩家提交记录，线上以实时榜单为准，这些真实成绩不应由我们清理。

### v1.3.1 部署后验证记录

- 单元测试 **78 条**、E2E **6 组**（含练习设置下每日仍为挑战难度的断言）全部通过。
- v1.3.1 部署到 GitHub Pages 后，用公网页面检查：设置切到练习后，每日简报仍显示“挑战（固定）”，`?test=1` 的每日会话状态为 `{ tremorMode: 'challenge', setting: 'easy', mode: 'daily' }`；同一设置下回到主线周一，简报显示“练习”，会话状态为 `{ tremorMode: 'easy', setting: 'easy', mode: 'campaign' }`，确认设置只作用于主线。
- v1.3.1 验证只读取/修改了浏览器本地设置和进行中的会话，没有写入任何测试成绩。线上数据库保留已有玩家记录（验证时看到 `test2` 913 分、`phi7heta` 709 分两条），未做清空或改动——它们可能是规则调整前提交的；若要从零开始按新规则比今日榜，需要另行确认后再清理。

## 后续可做（按性价比）

1. **周榜 / 月榜**：现在只按单日；把 `get_daily_leaderboard` 扩展为日期范围窗口即可，前端加“今日/本周”切换。
2. **班级码入口更显眼**：首次使用引导“和同学约定同一个班级码”，或在班级码旁一键复制挑战文案。
3. **成绩卡带排名**：分享图加上“今日榜第 X 名”，传播性更好。
4. **输入验证与限流**：在信任度提升后再做，不阻碍同学间娱乐使用。
5. **管理端**：一个只读的 SQL 清理脚本已够当前规模；不要把删除权限做成公开 RPC。
