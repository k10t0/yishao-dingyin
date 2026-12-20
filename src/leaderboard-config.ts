/**
 * Supabase 项目的公开连接信息。
 *
 * 这里只有 Project URL 和 Publishable key：它们会被打包进前端，任何玩家都能看到，
 * 本来就是给浏览器使用的公开值。数据库的写权限由 supabase/schema.sql 里的
 * RLS 与 security definer 函数控制；不要在这里放 service_role / secret key。
 */
export const LEADERBOARD_URL = 'https://qqbenwmeewdtqdtprrrx.supabase.co';
export const LEADERBOARD_KEY = 'sb_publishable_QDIdANLG2ujfJJGfMfJiHQ_ZRjcxPZh';
