# 每日榜 / 班级榜 · Supabase 配置步骤

《一勺定音》本体是纯静态站点（GitHub Pages）。跨设备榜单需要一张能写入的云数据库，这里选用 Supabase 免费版。**不要把数据库密码、`service_role` secret 或任何私人密钥发给别人，也不要写进前端代码。** 前端只需要 Project URL 和 anon / publishable key——它们本来就是给浏览器公开使用的。

## 1. 创建免费项目

1. 打开 <https://supabase.com/dashboard>，用 GitHub 登录（授权 Supabase 访问你的 GitHub 账号即可，不需要给本仓库任何权限）。
2. 点 **New project**：
   - Name：`yishao-dingyin`
   - Database Password：点 Generate 生成一个强密码并自己保存好（不需要发给任何人）
   - Region：选离你近的，例如 **Southeast Asia (Singapore)** 或 **Northeast Asia (Tokyo)**
   - Plan：Free
3. 等 1–2 分钟，直到项目状态变成 Active。

## 2. 执行榜单 SQL

1. 左侧菜单打开 **SQL Editor** → **New query**。
2. 把 [supabase/schema.sql](../supabase/schema.sql) 的全部内容粘贴进去。
3. 点 **Run**。看到 `Success. No rows returned` 就是成功了。
   - SQL 会创建 `scores` 表和两个只允许匿名调用的函数：`submit_daily_score`、`get_daily_leaderboard`。
   - 表的直接读写权限被关闭，客户端只能通过这两个函数提交/读取榜单。
   - 可以重复运行，不会清掉已有成绩。
4. 自检（可选）：在 SQL Editor 新开一个 query，运行：

   ```sql
   select * from public.get_daily_leaderboard(current_date, null, 10, null);
   ```

   第一次应该是 0 行；不报错就说明函数可用。

## 3. 把两个公开配置发给我

在 Supabase 左侧 **Project Settings → API**（有些界面叫 **Data API**）里找到并复制：

- **Project URL**：形如 `https://xxxxxxxxxxxx.supabase.co`
- **anon public key** 或新的 **Publishable key**：形如 `sb_publishable_...`（或一串 JWT）

把这两个值发到聊天里即可。**不要发送 `service_role` secret、数据库密码或 GitHub 密码。** 这两个值会被写进前端配置中，所有人打开网页都能看到，这是 Supabase 的正常用法（权限由上面的 RLS + 函数控制）。

## 4. 接下来我会做的

1. 把 Project URL 和 publishable/anon key 写入前端配置；
2. 在“今日一勺”的结算页加入昵称、可选班级码和“上今日榜”按钮；
3. 在主菜单加入“今日榜 / 班级榜”面板；
4. 重新构建并部署 `gh-pages`，用真实浏览器跑一遍提交、排行榜读取和班级筛选；
5. 用测试记录验证后，清空测试数据。

## 数据与隐私说明（会写进游戏内说明）

- 昵称由玩家自己填写，最多 12 个字符；班级码可选，4–12 位字母/数字/下划线/短横线。
- 浏览器会在 `localStorage` 里生成一个随机匿名 `player_id`；它不是登录账号，只用于同一设备同一天只保留最高分，不会在榜单接口中返回。
- 榜单是娱乐性质的：只对分数范围、连击、完美数量做合理性检查，不能防止有心人伪造成绩。以后要做严肃比赛，需要提交可重放的输入记录并在服务端校验。
- 不采集真实姓名、手机号、学校名称；请用昵称或班级自拟代码。
