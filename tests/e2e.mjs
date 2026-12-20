/**
 * 《一勺定音》端到端验收测试
 *
 * 运行：pnpm test:e2e
 * 会在本地构建生产包、用 Vite Preview 起一个临时端口，并用 Playwright 驱动
 * 系统自带的 Edge / Chrome（找不到时尝试 Playwright Chromium）完成真实操作：
 * 鼠标舀饭、暂停、S 评级结算、分享图下载、设置与重置、每日一勺、触屏输入、
 * 从周五打到毕业页，以及小屏 / 桌面布局检查。
 */
import { chromium } from 'playwright';
import { build, preview } from 'vite';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'test-results');
const PORT = Number(process.env.E2E_PORT ?? 4188);
const BASE = `http://127.0.0.1:${PORT}/?test=1`;
const POT = { x: 92, y: 698 };
const PLATE = { x: 322, y: 602 };
const KEY = 'yishao.save.v1';

await fs.mkdir(OUT, { recursive: true });

function findBrowser() {
  const candidates = [
    process.env.EDGE_PATH,
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}

const sleep = (page, ms) => page.waitForTimeout(ms);
const state = (page) => page.evaluate(() => window.__YISHAO__.getState());

function trackErrors(page, bucket) {
  page.on('pageerror', (error) => bucket.push(`pageerror: ${error.stack ?? error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') bucket.push(`console: ${message.text()}`);
  });
}

async function openGame(page) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await sleep(page, 400);
}

/** 把逻辑舞台坐标 (390×844) 换成页面上的 CSS 像素坐标。 */
async function toPagePoint(page, x, y) {
  const rect = await page.evaluate(() => document.querySelector('#game-canvas').getBoundingClientRect().toJSON());
  return { x: rect.left + (x / 390) * rect.width, y: rect.top + (y / 844) * rect.height };
}

/**
 * v1.2/v1.3.1 之后，松手瞬间的晃动和勺子位置都会影响落点；每日一勺还固定挑战 ×1.32。
 * 模拟一个认真的玩家：在盘心上方等一个“预测落点接近盘心”的窗口再松手。
 * 条件用和游戏落点公式相同的预测值（已经包含 sway 的落点偏移），最多等 4 秒；等不到就按当前状态松手。
 * 不额外要求 swayMag 小：只要预测落点够正，说明这一刻的晃动位移也在可接受范围内。
 */
async function waitForGoodRelease(page, timeout = 4000) {
  await page
    .waitForFunction(
      (plate) => {
        const s = window.__YISHAO__?.getState().session;
        if (!s || !s.pointerDown) return false;
        const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
        const lx = s.spoon.x + clamp(s.spoon.vx * 0.055, -46, 46) + clamp(s.swayX * 2.0, -48, 48);
        const ly = s.spoon.y + clamp(s.spoon.vy * 0.04, -28, 28) + clamp(s.swayY * 2.0 * 0.85, -38, 38);
        const dx = (lx - plate.x) / plate.rx;
        const dy = (ly - plate.y) / plate.ry;
        return dx * dx + dy * dy < 0.08;
      },
      PLATE,
      { polling: 'raf', timeout },
    )
    .catch(() => {});
}

/**
 * 鼠标方式完美出餐一次：手停稳舀到接近目标 -> 匀速拖到盘心 -> 松手。
 * 返回这一次的评分，不负责等待下一位入座。如果意外“全洒了”会返回 kind=miss。
 */
async function serveOnceMouse(page, holdOverride = null) {
  const st = await state(page);
  assert.equal(st.ui, 'playing');
  assert.ok(st.session && !st.session.resolveKind, '应当处于可舀饭的等待状态');
  const target = st.session.order.target;
  const index = st.session.currentIndex;
  // 每日一勺固定挑战 ×1.32，运输中的晃动会滴掉 1–6g，所以要舀到目标上方约 1.5g 再拖；
  // 标准主线（周一 / 周五）滴漏少，仍按原来的目标下方 4.05g 停手，避免拖着拖着超过黄金区上沿。
  const holdDelta = holdOverride ?? (st.session.tremorMode === 'challenge' ? 1.5 : -4.05);
  const pot = await toPagePoint(page, POT.x, POT.y);
  const plate = await toPagePoint(page, PLATE.x, PLATE.y);
  await page.mouse.move(pot.x, pot.y);
  await sleep(page, 60);
  await page.mouse.down();
  await page.waitForFunction(
    ({ t, delta }) => {
      const s = window.__YISHAO__?.getState().session;
      return Boolean(s && s.weight >= t + delta);
    },
    { t: target, delta: holdDelta },
    { polling: 'raf', timeout: 7000 },
  );
  // 一开始拖动，加量就会停；然后以大约 170–200 逻辑像素/秒的速度拖过去。
  const steps = 34;
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    await page.mouse.move(pot.x + (plate.x - pot.x) * t, pot.y + (plate.y - pot.y) * t);
    await sleep(page, 26);
  }
  // 等到“晃得小、预测落点靠近盘心”的窗口再松手，模拟认真玩的人，也适应每日挑战 ×1.32。
  await waitForGoodRelease(page);
  await page.mouse.up();
  await page.waitForFunction(
    () => {
      const full = window.__YISHAO__?.getState();
      const s = full?.session;
      return full?.ui === 'result' || s?.resolveKind === 'served' || s?.resolveKind === 'miss';
    },
    null,
    { polling: 'raf', timeout: 5000 },
  );
  const after = await state(page);
  return {
    index,
    target,
    kind: after.session?.resolveKind ?? null,
    eval: after.session?.lastEval ?? null,
    servedWeight: after.session?.orderResults.at(-1)?.servedWeight ?? null,
    ui: after.ui,
  };
}

async function waitNextOrResult(page, previousIndex) {
  await page.waitForFunction(
    (prev) => {
      const st = window.__YISHAO__?.getState();
      if (!st) return false;
      if (st.ui === 'result') return true;
      return Boolean(st.session && st.session.currentIndex > prev && !st.session.resolveKind);
    },
    previousIndex,
    { polling: 'raf', timeout: 5000 },
  );
}

/** 鼠标完美出餐并确认进入下一位或结算。返回本次评分。 */
async function servePerfectMouse(page, label = '') {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await serveOnceMouse(page);
    if (result.kind === 'miss') {
      console.log(`  ↻ ${label} 意外全洒了，按玩法重舀一勺`);
      await page.waitForFunction(
        () => !window.__YISHAO__?.getState().session?.resolveKind,
        null,
        { polling: 'raf', timeout: 3000 },
      );
      continue;
    }
    assert.equal(result.kind, 'served', `${label} 应当成功出餐`);
    assert.equal(result.eval?.quality, 'perfect', `${label} 应当是完美出餐`);
    await waitNextOrResult(page, result.index);
    return result;
  }
  throw new Error(`${label} 连续两次未能出餐`);
}

/**
 * 宽容版：只要求这一勺成功送达（不要求达到 perfect），全洒了会按玩法重舀。
 * 用于每日最高难度和周五这种长时间流程：它们验证“能完整出餐 / 能毕业”，
 * 不把测试绑死在“每次都必须 perfect”这种对实时输入抖动极敏感的条件上。
 */
async function serveTolerantMouse(page, label = '') {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    // 宽容流程里统一多舀一点，抵消晃动滴漏，至少保证分量落进黄金区附近；是否 perfect 不作要求。
    const result = await serveOnceMouse(page, 1.5);
    if (result.kind === 'miss') {
      console.log(`  ↻ ${label} 意外全洒了，按玩法重舀一勺`);
      await page.waitForFunction(
        () => !window.__YISHAO__?.getState().session?.resolveKind,
        null,
        { polling: 'raf', timeout: 3000 },
      );
      continue;
    }
    assert.equal(result.kind, 'served', `${label} 应当成功出餐`);
    await waitNextOrResult(page, result.index);
    return result;
  }
  throw new Error(`${label} 连续五次未能出餐`);
}

async function openShiftFromMenu(page) {
  await page.locator('#start-btn').click();
  await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'briefing');
  await page.locator('#briefing-start').click();
  await page.waitForFunction(
    () => {
      const st = window.__YISHAO__?.getState();
      return st?.ui === 'playing' && st.session?.phase === 'playing';
    },
    null,
    { polling: 'raf' },
  );
  await sleep(page, 180);
}

let browser;
let server;
const failures = [];
let passed = 0;

async function runTest(name, fn) {
  const started = Date.now();
  try {
    await fn();
    passed += 1;
    console.log(`✓ ${name}（${((Date.now() - started) / 1000).toFixed(1)}s）`);
  } catch (error) {
    failures.push({ name, error });
    console.error(`✗ ${name}\n${error.stack ?? error}`);
  }
}

try {
  console.log('▸ 构建生产包并启动临时预览服务…');
  await build({ root: ROOT, logLevel: 'warn' });
  server = await preview({
    root: ROOT,
    logLevel: 'warn',
    preview: { host: '127.0.0.1', port: PORT, strictPort: true },
  });
  const executablePath = findBrowser();
  if (executablePath) {
    console.log(`▸ 使用浏览器：${executablePath}`);
    browser = await chromium.launch({ executablePath, headless: true });
  } else {
    console.log('▸ 未找到系统 Edge / Chrome，尝试使用 Playwright 自带 Chromium…');
    browser = await chromium.launch({ headless: true });
  }

  // =======================================================================
  // 1. 响应式：手机、小屏手机、桌面
  // =======================================================================
  await runTest('响应式：375×667 小屏完整容纳，1440×900 桌面有侧栏和居中舞台', async () => {
    const errors = [];
    const small = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 1 });
    const pageSmall = await small.newPage();
    trackErrors(pageSmall, errors);
    await openGame(pageSmall);
    const smallInfo = await pageSmall.evaluate(() => {
      const stage = document.querySelector('#stage').getBoundingClientRect();
      const actions = document.querySelector('.menu-actions').getBoundingClientRect();
      const footer = document.querySelector('.menu-footer').getBoundingClientRect();
      const cta = document.querySelector('#start-btn').getBoundingClientRect();
      return {
        stage: stage.toJSON(),
        actions: actions.toJSON(),
        footer: footer.toJSON(),
        cta: cta.toJSON(),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth,
        innerHeight,
        ui: window.__YISHAO__.getState().ui,
      };
    });
    assert.ok(smallInfo.stage.left >= -0.5 && smallInfo.stage.top >= -0.5, '舞台不应超出小屏左上角');
    assert.ok(smallInfo.stage.right <= 375.5 && smallInfo.stage.bottom <= 667.5, '舞台不应被小屏底部裁掉');
    assert.ok(smallInfo.actions.bottom <= smallInfo.stage.bottom + 0.5, '主按钮、关卡条和底部按钮都应在舞台内');
    assert.ok(smallInfo.footer.bottom <= smallInfo.stage.bottom + 0.5, '页脚应在舞台内');
    assert.ok(smallInfo.cta.width > 200 && smallInfo.cta.height > 40, '主按钮仍应可点、足够大');
    assert.equal(smallInfo.scrollWidth, smallInfo.innerWidth, '不应出现横向滚动条');
    await pageSmall.screenshot({ path: path.join(OUT, 'final-menu-small.png') });
    await small.close();
    assert.deepEqual(errors, []);

    const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const pageDesktop = await desktop.newPage();
    trackErrors(pageDesktop, errors);
    await openGame(pageDesktop);
    const desktopInfo = await pageDesktop.evaluate(() => {
      const stage = document.querySelector('#stage').getBoundingClientRect();
      return {
        stage: stage.toJSON(),
        leftDisplay: getComputedStyle(document.querySelector('.desktop-left')).display,
        rightDisplay: getComputedStyle(document.querySelector('.desktop-right')).display,
        innerWidth,
        innerHeight,
      };
    });
    assert.equal(desktopInfo.leftDisplay, 'block', '桌面应展示左侧文案');
    assert.equal(desktopInfo.rightDisplay, 'block', '桌面应展示右侧菜单卡');
    assert.ok(desktopInfo.stage.top >= 0 && desktopInfo.stage.bottom <= desktopInfo.innerHeight, '桌面舞台应在视口内');
    assert.ok(desktopInfo.stage.left > 350 && desktopInfo.stage.right < desktopInfo.innerWidth - 350, '桌面舞台应居中且留出两侧空间');
    await pageDesktop.screenshot({ path: path.join(OUT, 'final-menu-desktop.png') });
    await openShiftFromMenu(pageDesktop);
    await sleep(pageDesktop, 250);
    await pageDesktop.screenshot({ path: path.join(OUT, 'final-playing-desktop.png') });
    await desktop.close();
    assert.deepEqual(errors, []);
  });

  // =======================================================================
  // 2. 主线周一：鼠标完整通关、暂停、S 评级、分享、解锁、设置、重置
  // =======================================================================
  await runTest('主线周一：完美出餐 S 评级、暂停恢复、分享卡下载/复制、解锁周二、设置持久化与重置', async () => {
    const errors = [];
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      acceptDownloads: true,
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();
    trackErrors(page, errors);
    await openGame(page);

    assert.equal((await state(page)).ui, 'menu');
    assert.equal(await page.locator('#start-label').textContent(), '开始打饭');
    assert.equal(await page.locator('#start-sub').textContent(), '周一 · 实习窗口');
    assert.equal(await page.locator('#week-progress').textContent(), '0 / 5');
    assert.equal(await page.locator('#day-strip .day-chip').count(), 5);
    assert.equal(await page.locator('#day-strip .day-chip.current').count(), 1);
    assert.equal(await page.locator('#day-strip .day-chip.locked').count(), 4);
    await page.screenshot({ path: path.join(OUT, 'final-menu.png') });

    // 简报
    await page.locator('#start-btn').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'briefing');
    assert.equal(await page.locator('#briefing-title').textContent(), '实习窗口');
    assert.equal(await page.locator('#briefing-count').textContent(), '5');
    assert.equal(await page.locator('#briefing-tremor').textContent(), '标准');
    assert.equal(await page.locator('#hud').isVisible(), false);
    await sleep(page, 320);
    await page.screenshot({ path: path.join(OUT, 'final-briefing.png') });

    await page.locator('#briefing-start').click();
    await page.waitForFunction(
      () => {
        const st = window.__YISHAO__?.getState();
        return st?.ui === 'playing' && st.session?.phase === 'playing';
      },
      null,
      { polling: 'raf' },
    );
    await sleep(page, 220);
    assert.equal(await page.locator('#hud').isVisible(), true);
    assert.equal(await page.locator('#hint-bar').isVisible(), true);
    assert.match(await page.locator('#hint-text').textContent(), /第一位同学不着急|看准黄金区/);

    // 第一勺：先观察舀取过程（截图后把这一勺放回盆里），再做一勺真正的完美出餐
    const potPoint = await toPagePoint(page, POT.x, POT.y);
    await page.mouse.move(potPoint.x, potPoint.y);
    await page.mouse.down();
    await sleep(page, 320);
    const scooping = await state(page);
    assert.ok(scooping.session.isScooping, '按住并停稳时应处于舀取状态');
    assert.ok(scooping.session.weight > 25 && scooping.session.weight < 70, '舀取时分量应随时间增加');
    await page.screenshot({ path: path.join(OUT, 'final-scooping.png') });
    // 截图耗时期间分量还在长；直接在盆上方松手，把这一勺原样放回去。
    await page.mouse.up();
    await sleep(page, 150);
    const cancelled = await state(page);
    assert.equal(cancelled.session.weight, 0, '在盆上方松手应放回，不保留分量');
    assert.equal(cancelled.session.score, 0);
    assert.equal(cancelled.session.wastedTotal, 0);
    assert.equal(cancelled.session.resolveKind, null);

    const first = await serveOnceMouse(page);
    assert.equal(first.kind, 'served');
    assert.equal(first.eval?.quality, 'perfect', '第一勺应当完美');
    const firstRow = await state(page);
    assert.equal(firstRow.session.combo, 1);
    assert.ok(firstRow.session.score >= 98);
    await sleep(page, 150);
    await page.screenshot({ path: path.join(OUT, 'final-served.png') });
    await waitNextOrResult(page, first.index);

    // 暂停 / 恢复：在第二位同学入座后验证
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'paused');
    assert.equal(await page.locator('#screen-pause').isVisible(), true);
    assert.equal(await page.locator('#pause-sub').textContent(), '周一 · 实习窗口');
    await sleep(page, 250);
    await page.screenshot({ path: path.join(OUT, 'final-pause.png') });
    const pausedTime = (await state(page)).session.time;
    await sleep(page, 350);
    assert.equal((await state(page)).session.time, pausedTime, '暂停期间游戏时间不应继续流逝');
    await page.locator('#pause-resume').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'playing');
    assert.equal(await page.locator('#hint-bar').isVisible(), true);
    await sleep(page, 180);

    // 剩下的 4 位同学
    for (let who = 1; who < 5; who += 1) {
      await servePerfectMouse(page, `周一第 ${who + 1} 位`);
    }
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'result', null, { polling: 'raf', timeout: 5000 });
    await sleep(page, 950);
    const resultState = await state(page);
    const result = resultState.currentResult;
    assert.ok(result, '结算结果应存在');
    assert.equal(result.grade, 'S');
    assert.equal(result.perfectCount, 5);
    assert.equal(result.maxCombo, 5);
    assert.equal(result.savingsScore, 100);
    assert.equal(result.satisfactionRate, 100);
    assert.equal(result.servedCount, 5);
    assert.ok(result.score >= 500, `score ${result.score}`);
    assert.equal(resultState.save.results.mon.grade, 'S');
    assert.equal(resultState.save.results.mon.score, result.score);
    assert.equal(resultState.save.stats.totalShifts, 1);
    assert.equal(resultState.save.stats.totalServed, 5);
    assert.equal(await page.locator('#grade-letter').textContent(), 'S');
    assert.equal(await page.locator('#result-score').textContent(), String(result.score));
    assert.match(await page.locator('#result-primary-label').textContent(), /^下一天 · 周二/);
    assert.equal(await page.locator('#result-retry').textContent(), '再来一次');
    const layout = await page.evaluate(() => {
      const screen = document.querySelector('#screen-result');
      const thanks = document.querySelector('.result-thanks').getBoundingClientRect();
      const primary = document.querySelector('#result-primary').getBoundingClientRect();
      return { scrollTop: screen.scrollTop, thanksBottom: thanks.bottom, primaryBottom: primary.bottom, height: innerHeight };
    });
    assert.equal(layout.scrollTop, 0, '390×844 下结算页不应需要滚动');
    assert.ok(layout.thanksBottom <= layout.height + 0.5 && layout.primaryBottom < layout.height);
    await page.screenshot({ path: path.join(OUT, 'final-result.png') });

    // 分享
    await page.locator('#result-share').click();
    await page.waitForSelector('#share-preview-img', { timeout: 7000 });
    await page.waitForFunction(
      () => {
        const img = document.querySelector('#share-preview-img');
        return Boolean(img && img.complete && img.naturalWidth === 1080);
      },
      null,
      { timeout: 5000 },
    );
    const shareInfo = await page.evaluate(() => {
      const img = document.querySelector('#share-preview-img');
      return { w: img.naturalWidth, h: img.naturalHeight, alt: img.alt, src: img.src };
    });
    assert.equal(shareInfo.w, 1080);
    assert.equal(shareInfo.h, 1440);
    assert.match(shareInfo.alt, /周一 实习窗口.*S 级战绩卡/);
    const shareB64 = shareInfo.src.split(',')[1];
    await fs.writeFile(path.join(OUT, 'share-card.png'), Buffer.from(shareB64, 'base64'));
    await sleep(page, 300);
    await page.screenshot({ path: path.join(OUT, 'final-share-modal.png') });
    assert.equal(await page.locator('.modal-card .modal-title').textContent(), '战绩出炉！');
    assert.match(await page.locator('.share-modal .modal-sub').textContent(), /二维码、网址和班级码/);

    // 复制文案（授予剪贴板权限）
    await page.locator('#share-copy').click();
    await sleep(page, 250);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(clip, /《一勺定音》周一 · 实习窗口拿到了 S 级/);
    assert.match(clip, /手可以抖，饭不能洒/);
    assert.match(clip, /https?:\/\//);

    // 下载 PNG
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 6000 }),
      page.locator('#share-download').click(),
    ]);
    assert.match(download.suggestedFilename(), /^yishao-dingyin-mon-S\.png$/);
    const saved = path.join(OUT, 'downloaded-share.png');
    await download.saveAs(saved);
    const size = (await fs.stat(saved)).size;
    assert.ok(size > 50000, `downloaded share card should be >50KB, got ${size}`);
    await page.locator('.modal-close').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().modalOpen === false);

    // 进入周二简报，再返回菜单确认解锁
    await page.locator('#result-primary').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'briefing');
    assert.equal(await page.locator('#briefing-title').textContent(), '小炒窗口');
    assert.equal(await page.locator('#briefing-weekday').textContent(), '周二');
    await page.locator('#briefing-back').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'menu');
    assert.equal(await page.locator('#start-label').textContent(), '继续打饭');
    assert.equal(await page.locator('#start-sub').textContent(), '周二 · 小炒窗口');
    assert.equal(await page.locator('#week-progress').textContent(), '1 / 5');
    assert.equal(await page.locator('#day-strip .day-chip.done').count(), 1);
    assert.ok(await page.locator('#day-strip .day-chip').nth(0).evaluate((el) => el.classList.contains('grade-S')));
    assert.ok(await page.locator('#day-strip .day-chip').nth(1).evaluate((el) => el.classList.contains('current')));
    assert.ok(await page.locator('#day-strip .day-chip').nth(2).evaluate((el) => el.classList.contains('locked')));
    // 点未解锁关卡：给出解释性提示而不是没反应
    await page.locator('#day-strip .day-chip').nth(2).click();
    await page.waitForFunction(() => {
      const t = document.querySelector('#toast');
      return t && !t.hidden && t.classList.contains('show');
    });
    assert.match(await page.locator('#toast').textContent(), /先完成前一天/);
    assert.equal((await state(page)).ui, 'menu');
    await sleep(page, 300);
    await page.screenshot({ path: path.join(OUT, 'final-menu-after-mon.png') });

    // 刷新后进度与纪录仍在
    await page.reload({ waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await sleep(page, 350);
    assert.equal(await page.locator('#week-progress').textContent(), '1 / 5');
    assert.equal(await page.locator('#start-label').textContent(), '继续打饭');
    assert.equal((await state(page)).save.results.mon.grade, 'S');

    // 设置：手抖强度、音效、减少动效
    await page.locator('#menu-settings').click();
    await page.waitForSelector('.modal-card');
    await page.locator('[data-tremor="easy"]').click();
    assert.equal(await page.locator('[data-tremor="easy"]').getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('#set-tremor-note').textContent(), /手稳一点/);
    await page.locator('#set-sound').click();
    assert.equal(await page.locator('#set-sound').getAttribute('aria-pressed'), 'false');
    await page.locator('#set-motion').click();
    assert.equal(await page.locator('#set-motion').getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator('#app').evaluate((el) => el.classList.contains('reduce-motion')));
    await page.locator('.modal-close').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().modalOpen === false);
    const settingsAfter = (await state(page)).save.settings;
    assert.deepEqual(settingsAfter, { sound: false, tremor: 'easy', reducedMotion: true });
    await page.reload({ waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await sleep(page, 350);
    assert.deepEqual((await state(page)).save.settings, { sound: false, tremor: 'easy', reducedMotion: true });
    assert.ok(await page.locator('#app').evaluate((el) => el.classList.contains('reduce-motion')));
    assert.equal(await page.locator('#menu-sound svg').count(), 1);

    // 重置进度（保留设置）
    await page.locator('#menu-settings').click();
    await page.waitForSelector('.modal-card');
    await page.locator('#set-reset').click();
    await page.waitForSelector('#reset-yes');
    assert.match(await page.locator('.modal-card').textContent(), /要重新开始吗/);
    await page.screenshot({ path: path.join(OUT, 'final-reset-confirm.png') });
    await page.locator('#reset-yes').click();
    await page.waitForFunction(() => {
      const st = window.__YISHAO__?.getState();
      return st && st.ui === 'menu' && !st.modalOpen && Object.keys(st.save.results).length === 0;
    });
    assert.equal(await page.locator('#week-progress').textContent(), '0 / 5');
    assert.equal(await page.locator('#start-label').textContent(), '开始打饭');
    assert.equal(await page.locator('#day-strip .day-chip.locked').count(), 4);
    const resetSave = (await state(page)).save;
    assert.deepEqual(resetSave.results, {});
    assert.deepEqual(resetSave.settings, { sound: false, tremor: 'easy', reducedMotion: true });
    assert.equal(resetSave.stats.totalServed, 0);
    await sleep(page, 100);
    await page.screenshot({ path: path.join(OUT, 'final-menu-after-reset.png') });

    await context.close();
    assert.deepEqual(errors, [], '页面不应出现未处理的 console error / pageerror');
  });

  // =======================================================================
  // 3. 今日一勺：按本地日期固定种子、同一天重开订单相同
  // =======================================================================
  await runTest('今日一勺：固定挑战 ×1.32（不受练习设置影响）/ 8 位同学 / 3 种菜轮换，重开同种子', async () => {
    const errors = [];
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();
    trackErrors(page, errors);
    await openGame(page);
    // 先把主线设置成“练习”，验证每日一勺仍然强制最高难度，而且说明写清楚只作用于主线
    await page.locator('#menu-settings').click();
    await page.waitForSelector('[data-tremor="easy"]');
    await page.locator('[data-tremor="easy"]').click();
    assert.match(await page.locator('.modal-sub').textContent(), /今日一勺固定挑战/);
    assert.match(await page.locator('#set-tremor-note').textContent(), /只作用于主线/);
    assert.equal((await state(page)).save.settings.tremor, 'easy');
    await page.locator('.modal-close').click();
    await page.waitForFunction(() => document.querySelector('#modal-root').hidden);
    await page.locator('#daily-btn').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'briefing');
    assert.equal(await page.locator('#briefing-badge').textContent(), '每日限定');
    assert.equal(await page.locator('#briefing-title').textContent(), '今日一勺');
    assert.equal(await page.locator('#briefing-count').textContent(), '8');
    assert.equal(await page.locator('#briefing-dish').textContent(), '3 种菜轮换');
    assert.equal(await page.locator('#briefing-tremor').textContent(), '挑战（固定）');
    assert.match(await page.locator('#briefing-tip').textContent(), /固定挑战难度/);
    await sleep(page, 350);
    await page.screenshot({ path: path.join(OUT, 'final-daily-briefing.png') });
    await page.locator('#briefing-start').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'playing', null, { polling: 'raf' });
    const firstRun = await state(page);
    assert.equal(firstRun.session.orders.length, 8);
    assert.equal(new Set(firstRun.session.orders.map((o) => o.dishId)).size, 3);
    assert.equal(firstRun.session.orders[0].variant, 'normal');
    assert.equal(firstRun.session.orders.every((o) => o.target % 5 === 0), true);
    assert.equal(firstRun.session.tremorMode, 'challenge', '练习设置不能降低每日一勺的难度');
    assert.equal(firstRun.save.settings.tremor, 'easy', '主线设置本身仍保留为练习');
    assert.equal(await page.locator('#hud-weekday').textContent(), '今日一勺');
    assert.match(await page.locator('#hud-title').textContent(), /^\d+月\d+日$/);
    assert.equal(await page.locator('#daily-date').textContent(), await page.locator('#hud-title').textContent());
    await sleep(page, 220);
    await page.screenshot({ path: path.join(OUT, 'final-daily-playing.png') });

    // 先出餐一勺，验证每日挑战也可以正常游玩
    await serveOnceMouse(page);
    const afterServe = await state(page);
    assert.ok(['served', 'miss'].includes(afterServe.session.resolveKind));
    // 等这次出餐的结算和 animated 结束，再暂停回家
    await page.waitForFunction(
      () => {
        const s = window.__YISHAO__?.getState().session;
        return !s?.resolveKind || window.__YISHAO__?.getState().ui === 'result';
      },
      null,
      { polling: 'raf', timeout: 4000 },
    );
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'paused');
    await page.locator('#pause-home').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'menu');

    // 同一天重新进入：订单、顺序和学生种子必须一致
    await page.locator('#daily-btn').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'briefing');
    await page.locator('#briefing-start').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'playing', null, { polling: 'raf' });
    const secondRun = await state(page);
    assert.deepEqual(secondRun.session.orders, firstRun.session.orders, '同一天的每日挑战订单应完全复现');
    assert.equal(secondRun.session.tremorMode, 'challenge');
    assert.deepEqual(
      secondRun.session.orders.map((o) => o.studentSeed),
      firstRun.session.orders.map((o) => o.studentSeed),
    );
    // 每日挑战不应写主线成绩
    assert.deepEqual(secondRun.save.results, {});
    await context.close();
    assert.deepEqual(errors, []);
  });

  // =======================================================================
  // 4. 今日榜 / 班级榜：用 mock RPC 跑通完整 UI，避免污染线上榜单
  // =======================================================================
  await runTest('今日榜与班级榜：榜单弹窗、班级码筛选、今日一勺上榜与错误提示', async () => {
    const errors = [];
    const calls = [];
    let submitted = null;
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();
    trackErrors(page, errors);
    const globalRows = [
      { rnk: 1, nickname: '干饭小勺42', score: 1580, grade: 'S', max_combo: 9, tremor_index: 86, perfect_count: 6, is_me: false },
      { rnk: 2, nickname: '手稳的番茄', score: 1234, grade: 'A', max_combo: 8, tremor_index: 60, perfect_count: 4, is_me: true },
      { rnk: 3, nickname: '米粒师傅', score: 900, grade: 'B', max_combo: 5, tremor_index: 50, perfect_count: 2, is_me: false },
    ];
    const classRows = [
      { rnk: 1, nickname: '番茄炒蛋侠', score: 1430, grade: 'S', max_combo: 8, tremor_index: 68, perfect_count: 6, is_me: false },
      { rnk: 2, nickname: '手稳的番茄', score: 1234, grade: 'A', max_combo: 8, tremor_index: 60, perfect_count: 4, is_me: true },
    ];
    await page.route('**/rest/v1/rpc/**', async (route) => {
      const request = route.request();
      const fn = request.url().split('/').pop();
      const body = request.postDataJSON();
      calls.push({ fn, body });
      if (fn === 'get_daily_leaderboard') {
        const rows = body.p_class_code === 'G23B' ? classRows : globalRows;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        return;
      }
      if (fn === 'submit_daily_score') {
        submitted = body;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            improved: true,
            best_score: body.p_score,
            best_grade: body.p_grade,
            rank: 2,
            total: 9,
            class_rank: 1,
            class_total: 3,
          }),
        });
        return;
      }
      await route.abort();
    });
    await openGame(page);

    // 自愿打赏：已配置微信赞赏码；入口出现在主菜单，弹窗显示真实赞赏码与“不卖数值”说明
    assert.equal(await page.locator('#menu-support').isVisible(), true, '配置赞赏码后应显示爱心打赏入口');
    await page.locator('#menu-support').click();
    await page.waitForSelector('.tip-modal');
    await page.waitForFunction(() => {
      const img = document.querySelector('.tip-qr');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    });
    const tipText = await page.locator('.tip-modal').innerText();
    assert.match(tipText, /请作者喝杯豆浆/);
    assert.match(tipText, /打赏不解锁任何内容/);
    assert.match(tipText, /未成年人请先征得家长同意/);
    assert.match(tipText, /XZY 的赞赏码/);
    assert.match(tipText, /谢谢你把这五分钟，留给一勺热饭/);
    assert.match(tipText, /请不请都没关系/);
    assert.equal(await page.locator('.tip-afdian').count(), 0, '只配置微信赞赏码时不应出现爱发电按钮');
    const tipBox = await page.locator('.tip-modal').boundingBox();
    assert.ok(tipBox && tipBox.y + tipBox.height < 844, '390×844 下打赏弹窗应完整显示');
    await sleep(page, 350);
    await page.screenshot({ path: path.join(OUT, 'final-support.png') });
    await page.locator('.tip-close').click();
    await page.waitForFunction(() => document.querySelector('#modal-root').hidden);

    // 设置里的低调文字入口：不知道爱心含义的人也能找到打赏页
    await page.locator('#menu-settings').click();
    await page.waitForSelector('#set-support');
    assert.equal(await page.locator('#set-support').isVisible(), true);
    assert.match(await page.locator('#set-support').innerText(), /请作者喝杯豆浆/);
    await page.locator('#set-support').click();
    await page.waitForSelector('.tip-modal');
    await page.locator('.tip-close').click();
    await page.waitForFunction(() => document.querySelector('#modal-root').hidden);

    // 主菜单的奖杯按钮：今日榜默认加载、显示“我”的高亮、榜单信息完整
    await page.locator('#menu-board').click();
    await page.waitForSelector('.board-row');
    assert.equal(await page.locator('.board-row').count(), 3);
    assert.equal(await page.locator('.board-row.is-me').count(), 1);
    let text = await page.locator('.board-modal').innerText();
    assert.match(text, /今日英雄榜/);
    assert.match(text, /干饭小勺42/);
    assert.match(text, /1580/);
    assert.match(text, /连击 ×9 · 抖勺 86 · 完美 6 勺/);
    const firstBoardCall = calls.filter((call) => call.fn === 'get_daily_leaderboard').at(-1);
    assert.equal(firstBoardCall.body.p_class_code, null);
    assert.equal(firstBoardCall.body.p_limit, 30);
    const profileBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('yishao.profile.v1')));
    assert.match(profileBefore.playerId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.equal(firstBoardCall.body.p_viewer, profileBefore.playerId);
    await page.screenshot({ path: path.join(OUT, 'final-board.png') });

    // 切到班级榜：先验证非法班级码，再输入真实班级码，只加载这个班
    await page.locator('[data-board-tab="class"]').click();
    await page.waitForSelector('#board-class-row:not([hidden])');
    await page.locator('#board-class-input').fill('g2');
    await page.locator('#board-class-go').click();
    await page.waitForFunction(() => document.querySelector('#board-list .board-empty')?.textContent?.includes('班级码格式不对'));
    await page.locator('#board-class-input').fill('g23b');
    await page.locator('#board-class-go').click();
    await page.waitForFunction(() => [...document.querySelectorAll('.board-row')].some((el) => el.textContent?.includes('番茄炒蛋侠')));
    const classCall = calls.filter((call) => call.fn === 'get_daily_leaderboard').at(-1);
    assert.equal(classCall.body.p_class_code, 'G23B');
    text = await page.locator('.board-modal').innerText();
    assert.match(text, /番茄炒蛋侠/);
    assert.match(text, /班级码 G23B · 2 位同学上榜/);
    await page.screenshot({ path: path.join(OUT, 'final-board-class.png') });
    // 榜单底部的一行文字入口：看完榜、参与感最强的时候才轻轻出现
    assert.equal(await page.locator('#board-support').isVisible(), true, '榜单底部应有低调的打赏文字入口');
    await page.locator('#board-support').click();
    await page.waitForSelector('.tip-modal');
    assert.equal(await page.locator('.tip-qr').count(), 1);
    await page.locator('.tip-close').click();
    await page.waitForFunction(() => document.querySelector('#modal-root').hidden);

    // 打完今日一勺 8 单，在结算页提交成绩
    await page.locator('#daily-btn').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'briefing');
    await page.locator('#briefing-start').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'playing', null, { polling: 'raf' });
    assert.equal((await state(page)).session.tremorMode, 'challenge', '今日榜必须在固定挑战难度下产生');
    for (let i = 0; i < 8; i += 1) {
      // 每日一勺现在是最高难度；这一组验证榜单流程，8 单全部送达即可，不要求每次都 perfect。
      await serveTolerantMouse(page, `今日榜第 ${i + 1} 位`);
    }
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'result');
    await sleep(page, 650);
    const dailyResult = (await state(page)).currentResult;
    assert.equal(dailyResult.mode, 'daily');
    assert.equal(dailyResult.servedCount, 8, '今日一勺 8 单应全部送达');
    assert.equal(dailyResult.walkouts, 0);
    assert.equal(await page.locator('#result-board').isVisible(), true, '今日一勺结算应显示上榜表单');
    assert.match(await page.locator('#result-board-title').textContent(), /· 每天一锅/);
    const boardBox = await page.locator('#result-board').boundingBox();
    assert.ok(boardBox && boardBox.y + boardBox.height < 844, '390×844 下上榜表单不应被屏幕裁掉');

    // 非法班级码在客户端拦住，不发请求，也不清空昵称
    await page.locator('#lb-nickname').fill('手稳的番茄');
    await page.locator('#lb-class').fill('x');
    await page.locator('#lb-submit').click();
    await page.waitForFunction(() => document.querySelector('#lb-feedback')?.classList.contains('err'));
    assert.match(await page.locator('#lb-feedback').textContent(), /4–12 位/);
    assert.equal(submitted, null, '客户端校验失败时不应提交到 Supabase');

    // 合法提交：昵称/班级码归一化、payload 字段正确、反馈含今日榜与班级榜名次
    await page.locator('#lb-class').fill('g23b');
    await page.locator('#lb-submit').click();
    await page.waitForFunction(() => document.querySelector('#lb-feedback')?.classList.contains('ok'), null, { timeout: 10000 });
    const feedback = await page.locator('#lb-feedback').textContent();
    assert.match(feedback, /已上榜！今日榜第 2 名 \/ 共 9 人/);
    assert.match(feedback, /班级榜第 1 名 \/ 共 3 人/);
    assert.ok(submitted, '应当发出 submit_daily_score');
    // 用这一局实际的开局日期，而不是断言时的 new Date()——否则跨午夜运行会误判成“提交了明天”。
    assert.equal(submitted.p_date_key, dailyResult.dayId.replace(/^daily-/, ''));
    assert.equal(submitted.p_nickname, '手稳的番茄');
    assert.equal(submitted.p_class_code, 'G23B');
    assert.equal(submitted.p_served_count, 8);
    assert.equal(submitted.p_perfect_count, dailyResult.perfectCount);
    assert.equal(submitted.p_score, dailyResult.score);
    assert.equal(submitted.p_grade, dailyResult.grade);
    assert.equal(submitted.p_max_combo, dailyResult.maxCombo);
    assert.equal(submitted.p_tremor_index, dailyResult.tremorIndex);
    assert.equal(submitted.p_player_id, profileBefore.playerId, '同一设备应复用同一个匿名 player_id');
    const profileAfter = await page.evaluate(() => JSON.parse(localStorage.getItem('yishao.profile.v1')));
    assert.equal(profileAfter.nickname, '手稳的番茄');
    assert.equal(profileAfter.classCode, 'G23B');
    assert.equal(await page.locator('#lb-submit').textContent(), '已上榜 ✓');
    assert.equal(await page.locator('#lb-submit').isDisabled(), true);
    await page.screenshot({ path: path.join(OUT, 'final-daily-result.png') });

    // 带班级码的战绩卡：保存图片供目检，并验证复制文案包含班级码与网址
    await page.locator('#result-share').click();
    await page.waitForSelector('#share-preview-img', { timeout: 7000 });
    await page.waitForFunction(
      () => {
        const img = document.querySelector('#share-preview-img');
        return Boolean(img && img.complete && img.naturalWidth === 1080);
      },
      null,
      { timeout: 5000 },
    );
    assert.match(await page.locator('.share-modal .modal-sub').textContent(), /二维码、网址和班级码/);
    const dailyCard = await page.evaluate(() => document.querySelector('#share-preview-img').src);
    await fs.writeFile(path.join(OUT, 'share-card-daily.png'), Buffer.from(dailyCard.split(',')[1], 'base64'));
    await page.locator('#share-copy').click();
    await sleep(page, 250);
    const dailyClip = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(dailyClip, /班级码 G23B/);
    assert.match(dailyClip, /https?:\/\//);
    await page.locator('.modal-close').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().modalOpen === false);
    await sleep(page, 200);

    // 修改班级码后按钮恢复成“更新上榜”，让玩家可以把同一成绩补进另一个班
    await page.locator('#lb-class').fill('g24c');
    await page.waitForFunction(() => document.querySelector('#lb-submit')?.textContent === '更新上榜');
    assert.equal(await page.locator('#lb-submit').isDisabled(), false);

    // “看完整榜单”打开弹窗，并带上查看者身份高亮自己
    await page.locator('#result-board-open').click();
    await page.waitForSelector('.board-row');
    assert.equal(await page.locator('.board-row.is-me').count(), 1);
    const lastCall = calls.filter((call) => call.fn === 'get_daily_leaderboard').at(-1);
    assert.equal(lastCall.body.p_viewer, profileBefore.playerId);
    await page.locator('.modal-close').click();
    await context.close();
    assert.deepEqual(errors, []);
  });

  // =======================================================================
  // 5. 触屏输入：DPR 2、isMobile + hasTouch、CDP 真实触摸滑动
  // =======================================================================
  await runTest('触屏：真实 touch 拖拽可以成功出餐，勺尖自动上移 30px 不被手指遮挡', async () => {
    const errors = [];
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      screen: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    trackErrors(page, errors);
    const cdp = await context.newCDPSession(page);
    const touch = async (type, x, y) => {
      await cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y, radiusX: 8, radiusY: 8, force: 1, id: 1 }],
      });
    };
    await openGame(page);
    await page.locator('#start-btn').tap();
    await sleep(page, 320);
    await page.locator('#briefing-start').tap();
    await page.waitForFunction(
      () => {
        const st = window.__YISHAO__?.getState();
        return st?.ui === 'playing' && st.session?.phase === 'playing';
      },
      null,
      { polling: 'raf' },
    );
    await sleep(page, 200);
    const pot = await toPagePoint(page, POT.x, POT.y);
    // 手指点在盘心下方 30px，勺尖正好落在盘心（30px 触屏偏移）
    const plateFinger = await toPagePoint(page, PLATE.x, PLATE.y + 30);
    await touch('touchStart', pot.x, pot.y);
    await page.waitForFunction(
      () => {
        const s = window.__YISHAO__?.getState().session;
        // 触屏的 CDP 指针事件比鼠标稍慢半拍；略微超过目标再拖，给运输中的晃动滴漏留出余量。
        return s && s.weight >= 99.5;
      },
      null,
      { polling: 'raf', timeout: 6000 },
    );
    const held = await state(page);
    assert.equal(held.session.pointerType, 'touch');
    assert.equal(held.session.isScooping, true);
    const steps = 34;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      await touch('touchMove', pot.x + (plateFinger.x - pot.x) * t, pot.y + (plateFinger.y - pot.y) * t);
      await sleep(page, 26);
    }
    await waitForGoodRelease(page);
    const carrying = await state(page);
    assert.equal(carrying.session.pointerType, 'touch');
    assert.ok(Math.abs(carrying.session.spoon.y - PLATE.y) < 10, `勺尖应在盘心附近，实际 y=${carrying.session.spoon.y}`);
    await touch('touchEnd', 0, 0);
    await page.waitForFunction(
      () => {
        const s = window.__YISHAO__?.getState().session;
        return s?.resolveKind === 'served' || s?.resolveKind === 'miss';
      },
      null,
      { polling: 'raf', timeout: 5000 },
    );
    const served = await state(page);
    assert.equal(served.session.resolveKind, 'served');
    assert.ok(served.session.lastEval.base >= 58, `触屏这一勺至少应为 ok，实际 base=${served.session.lastEval.base}`);
    assert.equal(served.session.orderResults[0].served, true);
    await sleep(page, 150);
    await page.screenshot({ path: path.join(OUT, 'final-touch-served.png') });
    await context.close();
    assert.deepEqual(errors, []);
  });

  // =======================================================================
  // 5. 周五加餐日 → 9 单全部送达（含手抖发作与特殊订单）→ 毕业页 → 再战按钮
  // =======================================================================
  await runTest('周五加餐日：9 单全部出餐（含手抖发作与加量/减量单）、收下毕业卡并返回全通菜单', async () => {
    const errors = [];
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    trackErrors(page, errors);
    const dayIds = ['mon', 'tue', 'wed', 'thu'];
    const results = {};
    dayIds.forEach((id, i) => {
      results[id] = { score: 600 + i * 80, grade: 'S', bestCombo: 5 + i, updatedAt: '2026-12-20T08:00:00.000Z' };
    });
    await page.addInitScript(
      ({ key, data }) => localStorage.setItem(key, JSON.stringify(data)),
      {
        key: KEY,
        data: {
          version: 1,
          settings: { sound: false, tremor: 'standard', reducedMotion: false },
          results,
          daily: null,
          stats: { totalServed: 26, totalShifts: 4, graduated: false, bestGrade: 'S' },
        },
      },
    );
    await openGame(page);
    assert.equal(await page.locator('#start-sub').textContent(), '周五 · 加餐日');
    await page.locator('#start-btn').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'briefing');
    assert.equal(await page.locator('#briefing-title').textContent(), '加餐日');
    assert.equal(await page.locator('#briefing-dish').textContent(), '3 种菜轮换');
    assert.match(await page.locator('.briefing-meta').textContent(), /9\s*位同学/);
    assert.match(await page.locator('.briefing-meta').textContent(), /抖动强度\s*标准/);
    await page.locator('#briefing-start').click();
    await page.waitForFunction(
      () => {
        const st = window.__YISHAO__?.getState();
        return st?.ui === 'playing' && st.session?.phase === 'playing';
      },
      null,
      { polling: 'raf' },
    );
    const initial = await state(page);
    assert.equal(initial.session.orders.length, 9);
    assert.ok(initial.session.orders.some((o) => o.variant === 'more'));
    assert.ok(initial.session.orders.some((o) => o.variant === 'less'));
    const seenDishes = new Set();
    for (let i = 0; i < 9; i += 1) {
      const before = await state(page);
      seenDishes.add(before.session.order.dishId);
      await serveTolerantMouse(page, `周五第 ${i + 1} 位`);
    }
    assert.equal(seenDishes.size, 3, '周五三位同学应轮换三种菜');
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'result', null, { polling: 'raf', timeout: 5000 });
    await sleep(page, 950);
    const finalState = await state(page);
    const result = finalState.currentResult;
    assert.equal(result.servedCount, 9, '周五 9 单应全部送达');
    assert.equal(result.totalOrders, 9);
    assert.equal(result.walkouts, 0);
    assert.ok(result.score > 0, `Friday score ${result.score}`);
    assert.ok(['S', 'A', 'B'].includes(result.grade), `Friday grade ${result.grade}`);
    assert.equal(await page.locator('#result-primary-label').textContent(), '收下毕业卡');
    assert.equal(finalState.save.stats.graduated, true);
    assert.equal(finalState.save.stats.totalServed, 35);
    assert.equal(finalState.save.stats.totalShifts, 5);
    assert.equal(finalState.save.results.fri.grade, result.grade);
    assert.equal(Object.keys(finalState.save.results).length, 5);
    await page.screenshot({ path: path.join(OUT, 'final-friday-result.png') });

    // 毕业页
    await page.locator('#result-primary').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'ending');
    await sleep(page, 350);
    assert.equal(await page.locator('#ending-served').textContent(), '35');
    assert.equal(await page.locator('#ending-shifts').textContent(), '5');
    assert.equal(await page.locator('#ending-best').textContent(), 'S');
    assert.match(await page.locator('#screen-ending').textContent(), /辛苦了，打饭的叔叔阿姨/);
    const endingLayout = await page.evaluate(() => {
      const screen = document.querySelector('#screen-ending');
      const foot = document.querySelector('.ending-foot').getBoundingClientRect();
      return { scrollHeight: screen.scrollHeight, clientHeight: screen.clientHeight, footBottom: foot.bottom, height: innerHeight };
    });
    assert.equal(endingLayout.scrollHeight, endingLayout.clientHeight, '毕业页在 390×844 上应一屏显示');
    assert.ok(endingLayout.footBottom <= endingLayout.height + 0.5);
    await page.screenshot({ path: path.join(OUT, 'final-ending.png') });

    // 回到主页：全部窗口完成
    await page.locator('#ending-home').click();
    await page.waitForFunction(() => window.__YISHAO__?.getState().ui === 'menu');
    assert.equal(await page.locator('#week-progress').textContent(), '5 / 5');
    assert.equal(await page.locator('#start-label').textContent(), '再战周五');
    assert.equal(await page.locator('#day-strip .day-chip.done').count(), 5);
    assert.equal(await page.locator('#day-strip .day-chip.locked').count(), 0);
    await sleep(page, 250);
    await page.screenshot({ path: path.join(OUT, 'final-menu-complete.png') });
    await context.close();
    assert.deepEqual(errors, []);
  });
} catch (error) {
  failures.push({ name: '测试运行器', error });
  console.error(error.stack ?? error);
} finally {
  try {
    await browser?.close();
  } catch {
    // ignore
  }
  try {
    server?.httpServer.closeAllConnections?.();
    if (server?.httpServer?.listening) {
      await new Promise((resolve) => server.httpServer.close(resolve));
    }
  } catch {
    // ignore
  }
}

console.log(`\n端到端验收：${passed} 项通过，${failures.length} 项失败`);
if (failures.length > 0) {
  for (const f of failures) console.error(` - ${f.name}: ${f.error?.message ?? f.error}`);
  process.exit(1);
}
