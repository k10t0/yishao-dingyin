import { describe, expect, it } from 'vitest';
import { SUPPORT_CONFIG, safeSupportUrl, supportEnabled } from './support';

describe('自愿打赏配置', () => {
  it('没有配置任何打赏渠道时，不打开展示入口', () => {
    expect(supportEnabled({ wechatQrImage: '', afdianUrl: '' })).toBe(false);
    expect(supportEnabled({ wechatQrImage: '   ', afdianUrl: '' })).toBe(false);
  });

  it('配置了微信赞赏码或爱发电链接就开启入口', () => {
    expect(supportEnabled({ wechatQrImage: './support/wechat-tip.png', afdianUrl: '' })).toBe(true);
    expect(supportEnabled({ wechatQrImage: '', afdianUrl: 'https://afdian.com/a/example' })).toBe(true);
    // 非 HTTPS 的链接不算数
    expect(supportEnabled({ wechatQrImage: '', afdianUrl: 'http://afdian.com/a/example' })).toBe(false);
  });

  it('打赏外链只接受 HTTPS，拒绝 javascript: / http 等不安全地址；当前已配置微信赞赏码', () => {
    expect(safeSupportUrl('https://afdian.com/a/example')).toBe('https://afdian.com/a/example');
    expect(safeSupportUrl('http://afdian.com/a/example')).toBeNull();
    expect(safeSupportUrl('javascript:alert(1)')).toBeNull();
    expect(safeSupportUrl('not a url')).toBeNull();
    expect(SUPPORT_CONFIG.wechatQrImage).toBe('./support/wechat-tip.png');
    expect(SUPPORT_CONFIG.wechatQrCaption).toBe('XZY 的赞赏码');
    expect(SUPPORT_CONFIG.afdianUrl).toBe('');
    expect(supportEnabled()).toBe(true);
  });
});
