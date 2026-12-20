/**
 * 自愿打赏 / “请作者喝杯豆浆”的配置。
 *
 * 这里不接任何支付 SDK，也不收集/记录任何打赏数据：只是把作者自己的
 * 微信赞赏码图片或爱发电主页展示在弹窗里。两个字段都留空时，入口会自动隐藏。
 *
 * 开启微信赞赏码：
 *   1. 把微信保存下来的赞赏码图片放到 public/support/wechat-tip.png
 *   2. 把 wechatQrImage 设为 './support/wechat-tip.png'
 * 开启爱发电：
 *   把 afdianUrl 设为你的主页 HTTPS 链接，例如 'https://afdian.com/a/yourname'
 */
export interface SupportConfig {
  wechatQrImage: string;
  /** 二维码下方的称呼；留空时显示通用的“微信扫一扫 / 长按识别 · 赞赏码”。 */
  wechatQrCaption?: string;
  afdianUrl: string;
}

export const SUPPORT_CONFIG: SupportConfig = {
  // 作者提供的“XZY 的赞赏码”：已裁掉多余留白与底部横幅（public/support/wechat-tip.png）。
  wechatQrImage: './support/wechat-tip.png',
  wechatQrCaption: 'XZY 的赞赏码',
  afdianUrl: '',
};

export function supportEnabled(config: SupportConfig = SUPPORT_CONFIG): boolean {
  return Boolean(config.wechatQrImage.trim() || safeSupportUrl(config.afdianUrl));
}

/** 只允许 https 外链，避免把不安全或无效的链接塞进打赏弹窗。 */
export function safeSupportUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}
