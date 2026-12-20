import './style.css';
import { SoundEngine } from './audio';
import {
  DAYS,
  DISHES,
  GRADE_COPY,
  TREMOR_LEVELS,
  createCampaignConfig,
  createDailyConfig,
  tremorModeFor,
  tremorCopy,
} from './game/config';
import { Renderer } from './game/renderer';
import { hashString, localDateKey, dateLabel } from './game/rng';
import { comboMultiplier } from './game/scoring';
import { GameSession, type GameEvent } from './game/session';
import {
  applyRunResult,
  clearSave,
  completedIndices,
  defaultSave,
  isDayUnlocked,
  loadSave,
  persistSave,
  recommendedDayIndex,
  type ApplyResultOutcome,
} from './game/storage';
import type {
  DayDef,
  Grade,
  RunResult,
  SaveData,
  SessionConfig,
  TremorMode,
} from './game/types';
import { createShareCard, drawResultTrace, type ShareCardData } from './share';
import {
  fetchDailyLeaderboard,
  isValidClassCode,
  leaderboardErrorMessage,
  loadProfile,
  makeDefaultNickname,
  normalizeClassCode,
  normalizeNickname,
  saveProfile,
  submitDailyScore,
  type LeaderboardRow,
  type PlayerProfile,
} from './leaderboard';
import { SUPPORT_CONFIG, safeSupportUrl, supportEnabled } from './support';

// ---------------------------------------------------------------------------
// DOM 快捷引用
// ---------------------------------------------------------------------------

function $id<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`找不到界面元素 #${id}`);
  return el as T;
}

const app = $id<HTMLDivElement>('app');
const stage = $id<HTMLElement>('stage');
const canvas = $id<HTMLCanvasElement>('game-canvas');
const hud = $id<HTMLElement>('hud');
const hudWeekday = $id<HTMLSpanElement>('hud-weekday');
const hudTitle = $id<HTMLSpanElement>('hud-title');
const hudScore = $id<HTMLElement>('hud-score');
const hudScoreLabel = $id<HTMLSpanElement>('hud-score-label');
const hudPips = $id<HTMLDivElement>('hud-pips');
const comboMult = $id<HTMLSpanElement>('combo-mult');
const comboChip = $id<HTMLDivElement>('combo-chip');
const pauseBtn = $id<HTMLButtonElement>('pause-btn');
const hintBar = $id<HTMLDivElement>('hint-bar');
const hintText = $id<HTMLSpanElement>('hint-text');

const screenMenu = $id<HTMLElement>('screen-menu');
const screenBriefing = $id<HTMLElement>('screen-briefing');
const screenPause = $id<HTMLElement>('screen-pause');
const screenResult = $id<HTMLElement>('screen-result');
const screenEnding = $id<HTMLElement>('screen-ending');

const menuSound = $id<HTMLButtonElement>('menu-sound');
const menuBoard = $id<HTMLButtonElement>('menu-board');
const menuSupport = $id<HTMLButtonElement>('menu-support');
const menuSettings = $id<HTMLButtonElement>('menu-settings');
const startBtn = $id<HTMLButtonElement>('start-btn');
const startLabel = $id<HTMLSpanElement>('start-label');
const startSub = $id<HTMLSpanElement>('start-sub');
const dayStrip = $id<HTMLDivElement>('day-strip');
const weekProgress = $id<HTMLSpanElement>('week-progress');
const dailyBtn = $id<HTMLButtonElement>('daily-btn');
const dailyDate = $id<HTMLSpanElement>('daily-date');
const helpBtn = $id<HTMLButtonElement>('help-btn');

const briefingCard = screenBriefing.querySelector<HTMLElement>('.briefing-card');
const briefingBadge = $id<HTMLSpanElement>('briefing-badge');
const briefingWeekday = $id<HTMLSpanElement>('briefing-weekday');
const briefingTitle = $id<HTMLHeadingElement>('briefing-title');
const briefingBlurb = $id<HTMLParagraphElement>('briefing-blurb');
const briefingCount = $id<HTMLElement>('briefing-count');
const briefingDish = $id<HTMLSpanElement>('briefing-dish');
const briefingTremor = $id<HTMLElement>('briefing-tremor');
const briefingDishDot = $id<HTMLDivElement>('briefing-dish-dot');
const briefingTip = $id<HTMLParagraphElement>('briefing-tip');
const briefingStart = $id<HTMLButtonElement>('briefing-start');
const briefingBack = $id<HTMLButtonElement>('briefing-back');

const pauseSub = $id<HTMLParagraphElement>('pause-sub');
const pauseResume = $id<HTMLButtonElement>('pause-resume');
const pauseRestart = $id<HTMLButtonElement>('pause-restart');
const pauseSettings = $id<HTMLButtonElement>('pause-settings');
const pauseHome = $id<HTMLButtonElement>('pause-home');

const resultMode = $id<HTMLSpanElement>('result-mode');
const resultKicker = $id<HTMLParagraphElement>('result-kicker');
const gradeStamp = $id<HTMLDivElement>('grade-stamp');
const gradeLetter = $id<HTMLSpanElement>('grade-letter');
const resultScore = $id<HTMLElement>('result-score');
const resultCopy = $id<HTMLHeadingElement>('result-copy');
const resultNote = $id<HTMLParagraphElement>('result-note');
const resultRecord = $id<HTMLSpanElement>('result-record');
const statSatisfaction = $id<HTMLElement>('stat-satisfaction');
const statError = $id<HTMLElement>('stat-error');
const statCombo = $id<HTMLElement>('stat-combo');
const statSavings = $id<HTMLElement>('stat-savings');
const tremorIndexEl = $id<HTMLElement>('tremor-index');
const tremorCopyEl = $id<HTMLElement>('tremor-copy');
const tremorFill = $id<HTMLElement>('tremor-fill');
const tremorKnob = screenResult.querySelector<HTMLElement>('.tremor-meter span');
const highlightCard = $id<HTMLDivElement>('highlight-card');
const highlightBadge = $id<HTMLSpanElement>('highlight-badge');
const highlightTitle = $id<HTMLElement>('highlight-title');
const traceCanvas = $id<HTMLCanvasElement>('trace-canvas');
const highlightNote = $id<HTMLParagraphElement>('highlight-note');
const resultPrimary = $id<HTMLButtonElement>('result-primary');
const resultPrimaryLabel = $id<HTMLSpanElement>('result-primary-label');
const resultRetry = $id<HTMLButtonElement>('result-retry');
const resultShare = $id<HTMLButtonElement>('result-share');
const resultHome = $id<HTMLButtonElement>('result-home');
const resultBoard = $id<HTMLDivElement>('result-board');
const resultBoardTitle = $id<HTMLSpanElement>('result-board-title');
const resultBoardOpen = $id<HTMLButtonElement>('result-board-open');
const lbNickname = $id<HTMLInputElement>('lb-nickname');
const lbClass = $id<HTMLInputElement>('lb-class');
const lbSubmit = $id<HTMLButtonElement>('lb-submit');
const lbFeedback = $id<HTMLParagraphElement>('lb-feedback');

const endingServed = $id<HTMLElement>('ending-served');
const endingShifts = $id<HTMLElement>('ending-shifts');
const endingBest = $id<HTMLElement>('ending-best');
const endingAgain = $id<HTMLButtonElement>('ending-again');
const endingHome = $id<HTMLButtonElement>('ending-home');

const toast = $id<HTMLDivElement>('toast');
const modalRoot = $id<HTMLDivElement>('modal-root');

// ---------------------------------------------------------------------------
// 状态
// ---------------------------------------------------------------------------

type UiScreen = 'menu' | 'briefing' | 'playing' | 'paused' | 'result' | 'ending';
type StartSource = { mode: 'campaign'; dayIndex: number } | { mode: 'daily'; dateKey: string; label: string };

const FIXED_STEP = 1 / 60;
const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

let save: SaveData = loadSave();
const audio = new SoundEngine(save.settings.sound);
const renderer = new Renderer(canvas, {
  reducedMotion: save.settings.reducedMotion || prefersReduced,
});

let ui: UiScreen = 'menu';
let session: GameSession | null = null;
let currentSource: StartSource | null = null;
let currentResult: RunResult | null = null;
let lastOutcome: ApplyResultOutcome | null = null;
let activePointerId: number | null = null;
let accumulator = 0;
let lastFrame = performance.now();
let modalReturnFocus: HTMLElement | null = null;
let toastTimer = 0;
let toastHideTimer = 0;
let scoreAnimToken = 0;
let shareBusy = false;
let lastHint = '';
let lastHintWarn = false;
let profile: PlayerProfile = loadProfile();
saveProfile(profile);
let lbSubmitting = false;
let lbSubmitToken = 0;

type BoardTab = 'today' | 'class';
interface BoardModalState {
  tab: BoardTab;
  dateKey: string;
  requestId: number;
  controller: AbortController | null;
}
let boardModal: BoardModalState | null = null;

const LB_INITIAL_FEEDBACK = '上榜会公开昵称、班级码与成绩，请勿填真实姓名；班级码和同学约同一个。';
const LB_EMPTY_FEEDBACK = '上榜会公开昵称、班级码与成绩，请勿填真实姓名。';

const SOUND_ON_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.2L12 5.2v13.6L7.2 14.5H4z"/><path d="M15.4 8.7a4.7 4.7 0 0 1 0 6.6"/><path d="M18.2 6.1a8.2 8.2 0 0 1 0 11.8"/></svg>';
const SOUND_OFF_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.2L12 5.2v13.6L7.2 14.5H4z"/><path d="m16 9.2 5.2 5.2m0-5.2L16 14.4"/></svg>';
const LOCK_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="11" width="12" height="9" rx="2"/><path d="M8.6 11V8.2a3.4 3.4 0 0 1 6.8 0V11"/></svg>';

// ---------------------------------------------------------------------------
// 基础界面工具
// ---------------------------------------------------------------------------

function show(el: HTMLElement, visible: boolean): void {
  el.hidden = !visible;
}

function setScreen(next: UiScreen): void {
  ui = next;
  stage.dataset.screen = next;
  show(screenMenu, next === 'menu');
  show(screenBriefing, next === 'briefing');
  show(screenPause, next === 'paused');
  show(screenResult, next === 'result');
  show(screenEnding, next === 'ending');
  show(hud, next === 'playing' || next === 'paused');
  show(hintBar, next === 'playing');
  if (next !== 'playing') {
    hintBar.classList.remove('warn');
  }
}

function updateStageScale(): void {
  const mobile = window.matchMedia('(max-width: 900px), (pointer: coarse)').matches;
  const pad = mobile ? 0 : 48;
  const vw = window.visualViewport?.width ?? window.innerWidth;
  const vh = window.visualViewport?.height ?? window.innerHeight;
  const scale = Math.max(0.3, Math.min((vw - pad) / 390, (vh - pad) / 844));
  document.documentElement.style.setProperty('--stage-scale', String(scale));
  document.documentElement.style.setProperty('--stage-w', `${390 * scale}px`);
  document.documentElement.style.setProperty('--stage-h', `${844 * scale}px`);
}

function showToast(message: string, duration = 2300): void {
  window.clearTimeout(toastTimer);
  window.clearTimeout(toastHideTimer);
  toast.textContent = message;
  toast.hidden = false;
  // 先强制一次 reflow，让重复出现的提示也能重新播放过渡。
  void toast.offsetWidth;
  toast.classList.add('show');
  toastTimer = window.setTimeout(() => {
    toast.classList.remove('show');
    toastHideTimer = window.setTimeout(() => {
      if (!toast.classList.contains('show')) toast.hidden = true;
    }, 220);
  }, duration);
}

function restartAnimation(el: HTMLElement, className: string): void {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

function clearPointerState(): void {
  if (activePointerId !== null) {
    try {
      if (canvas.hasPointerCapture(activePointerId)) canvas.releasePointerCapture(activePointerId);
    } catch {
      // 浏览器可能已经自动释放了捕获，忽略即可。
    }
  }
  activePointerId = null;
}

// ---------------------------------------------------------------------------
// 设置与音效按钮
// ---------------------------------------------------------------------------

function updateSoundButtons(): void {
  menuSound.innerHTML = save.settings.sound ? SOUND_ON_ICON : SOUND_OFF_ICON;
  menuSound.setAttribute('aria-label', save.settings.sound ? '音效已开启，点击关闭' : '音效已关闭，点击开启');
  menuSound.setAttribute('aria-pressed', String(save.settings.sound));
  menuSound.title = save.settings.sound ? '音效：开' : '音效：关';
  const modalSwitch = modalRoot.querySelector<HTMLButtonElement>('#set-sound');
  if (modalSwitch) modalSwitch.setAttribute('aria-pressed', String(save.settings.sound));
}

function applySettingsToUi(): void {
  const reduce = save.settings.reducedMotion || prefersReduced;
  app.classList.toggle('reduce-motion', reduce);
  renderer.setReducedMotion(reduce);
  audio.setEnabled(save.settings.sound);
  updateSoundButtons();
}

function toggleSound(): void {
  const turningOn = !save.settings.sound;
  if (turningOn) {
    save.settings.sound = true;
    audio.setEnabled(true);
    persistSave(save);
    audio.unlock();
    audio.toggle(true);
  } else {
    audio.toggle(false);
    save.settings.sound = false;
    audio.setEnabled(false);
    persistSave(save);
  }
  updateSoundButtons();
}

// ---------------------------------------------------------------------------
// 菜单
// ---------------------------------------------------------------------------

function refreshMenu(): void {
  const completed = completedIndices(save).length;
  const recIndex = recommendedDayIndex(save);
  const recDay = DAYS[recIndex];
  if (save.stats.graduated || completed >= DAYS.length) startLabel.textContent = '再战周五';
  else if (completed > 0) startLabel.textContent = '继续打饭';
  else startLabel.textContent = '开始打饭';
  startSub.textContent = `${recDay.weekday} · ${recDay.shortTitle}`;
  weekProgress.textContent = `${completed} / ${DAYS.length}`;

  dayStrip.innerHTML = DAYS.map((day) => {
    const unlocked = isDayUnlocked(save, day);
    const record = save.results[day.id];
    const isCurrent = unlocked && day.index === recIndex;
    const classes = ['day-chip'];
    if (!unlocked) classes.push('locked');
    if (record) classes.push('done', `grade-${record.grade}`);
    if (isCurrent) classes.push('current');
    const aria = !unlocked
      ? `${day.weekday} ${day.title}，尚未解锁`
      : record
        ? `${day.weekday} ${day.title}，已获得 ${record.grade} 级，最佳 ${record.score} 分`
        : `${day.weekday} ${day.title}，可以挑战`;
    const circleContent = record ? record.grade : unlocked ? String(day.index + 1) : LOCK_ICON;
    return `<button type="button" class="${classes.join(' ')}" data-day-index="${day.index}" aria-label="${aria}"${isCurrent ? ' aria-current="true"' : ''}>
      <span class="day-circle">${circleContent}</span>
      <span class="day-label">${day.weekday}</span>
    </button>`;
  }).join('');

  const today = new Date();
  const todayKey = localDateKey(today);
  dailyDate.textContent = dateLabel(today);
  dailyBtn.setAttribute(
    'aria-label',
    save.daily?.dateKey === todayKey
      ? `今日一勺 ${dateLabel(today)}，固定挑战难度，今日最佳 ${save.daily.grade} 级`
      : `今日一勺 ${dateLabel(today)}，固定挑战难度`,
  );
  updateSoundButtons();
}

// ---------------------------------------------------------------------------
// 开局 / 简报
// ---------------------------------------------------------------------------

function createConfigForSource(source: StartSource): SessionConfig {
  if (source.mode === 'campaign') {
    const day = DAYS[source.dayIndex];
    const seed = (Math.random() * 0xffffffff) >>> 0;
    return createCampaignConfig(day, seed);
  }
  const seed = hashString(`yishao-daily-${source.dateKey}`);
  return createDailyConfig(source.dateKey, source.label, seed);
}

function startCampaignDay(index: number): void {
  const day = DAYS[index];
  if (!day) return;
  if (!isDayUnlocked(save, day)) {
    audio.back();
    showToast('先完成前一天，才能解锁这个窗口～');
    return;
  }
  const source: StartSource = { mode: 'campaign', dayIndex: index };
  beginBriefing(source, createConfigForSource(source));
}

function startDaily(dateKey?: string, label?: string): void {
  const now = new Date();
  const key = dateKey ?? localDateKey(now);
  const lab = label ?? dateLabel(now);
  const source: StartSource = { mode: 'daily', dateKey: key, label: lab };
  beginBriefing(source, createConfigForSource(source));
}

function beginBriefing(source: StartSource, config: SessionConfig): void {
  closeModal();
  clearPointerState();
  if (session) session.onEvent(undefined);
  currentSource = source;
  currentResult = null;
  lastOutcome = null;
  scoreAnimToken += 1;
  let s!: GameSession;
  const tremorMode = tremorModeFor(config.mode, save.settings.tremor);
  s = new GameSession(config, {
    tremorMode,
    onEvent: (evt) => onSessionEvent(evt, s),
  });
  session = s;
  renderer.attach(s);
  fillBriefing(s);
  accumulator = 0;
  lastHint = '';
  setScreen('briefing');
  audio.unlock();
  audio.click();
}

function fillBriefing(s: GameSession): void {
  const config = s.config;
  const day = DAYS.find((d) => d.id === config.dayId);
  const firstDish = DISHES[config.orders[0]?.dishId ?? 'rice'];
  const uniqueDishes = Array.from(new Set(config.orders.map((o) => DISHES[o.dishId].shortName)));
  briefingBadge.textContent = day?.badge ?? '每日限定';
  briefingWeekday.textContent = config.mode === 'daily' ? '今日一勺' : config.weekday;
  briefingTitle.textContent = config.mode === 'daily' ? '今日一勺' : config.title;
  briefingBlurb.textContent = config.blurb;
  briefingCount.textContent = String(config.orders.length);
  briefingDish.textContent = uniqueDishes.length > 1 ? `${uniqueDishes.length} 种菜轮换` : uniqueDishes[0] ?? firstDish.name;
  briefingTremor.textContent =
    config.mode === 'daily' ? `${TREMOR_LEVELS[s.tremorMode].label}（固定）` : TREMOR_LEVELS[s.tremorMode].label;
  briefingTip.textContent = config.tip;
  if (briefingCard) {
    briefingCard.style.setProperty('--accent', config.accent);
    briefingCard.style.setProperty('--dish-color', firstDish.palette.base);
    briefingCard.style.setProperty('--dish-bit', firstDish.palette.light);
  }
  if (briefingDishDot) {
    briefingDishDot.style.setProperty('--dish-color', firstDish.palette.base);
    briefingDishDot.style.setProperty('--dish-bit', firstDish.palette.light);
  }
}

function onBriefingStart(): void {
  if (ui !== 'briefing' || !session || session.phase !== 'briefing') return;
  audio.unlock();
  lastHint = '';
  lastHintWarn = false;
  accumulator = 0;
  lastFrame = performance.now();
  session.beginPlay();
  setScreen('playing');
  refreshHud(false);
  updateHint(true);
}

// ---------------------------------------------------------------------------
// 游戏事件、HUD、提示
// ---------------------------------------------------------------------------

function onSessionEvent(evt: GameEvent, s: GameSession): void {
  renderer.handleEvent(evt, s);
  audio.handleEvent(evt);
  if (
    evt.type === 'served' &&
    evt.perfect &&
    save.settings.sound &&
    typeof navigator.vibrate === 'function'
  ) {
    // 安卓浏览器支持；不支持或用户拒绝时什么也不会发生。
    try {
      navigator.vibrate(12);
    } catch {
      // 忽略震动失败
    }
  }
  switch (evt.type) {
    case 'begin':
    case 'next':
      refreshHud(false);
      break;
    case 'served':
    case 'miss':
    case 'walkout':
      refreshHud(true);
      break;
    case 'finished':
      finishRun(evt.result);
      break;
    default:
      break;
  }
}

function refreshHud(animate: boolean): void {
  if (!session) return;
  const s = session;
  hudWeekday.textContent = s.config.weekday;
  hudTitle.textContent = s.config.title;
  hudScoreLabel.textContent = s.config.mode === 'daily' ? '今日得分' : '本日得分';
  const previousScore = hudScore.dataset.value === undefined ? -1 : Number(hudScore.dataset.value);
  hudScore.textContent = String(s.score);
  hudScore.dataset.value = String(s.score);
  if (animate && previousScore >= 0 && previousScore !== s.score) {
    restartAnimation(hudScore, 'pop');
  }
  const pips: string[] = [];
  let doneCount = 0;
  for (let i = 0; i < s.orders.length; i += 1) {
    const result = s.orderResults[i];
    let cls = 'pip';
    if (result) {
      cls += result.served ? ' done' : ' missed';
      if (result.served) doneCount += 1;
      if (animate && i === s.currentIndex) cls += ' pop';
    } else if (i === s.currentIndex) {
      cls += ' current';
    }
    pips.push(`<span class="${cls}"></span>`);
  }
  hudPips.innerHTML = pips.join('');
  hudPips.setAttribute(
    'aria-label',
    `出餐进度：已出餐 ${doneCount} / ${s.orders.length} 位，当前第 ${Math.min(s.currentIndex + 1, s.orders.length)} 位`,
  );
  if (s.combo >= 2) {
    comboChip.hidden = false;
    comboMult.textContent = `×${comboMultiplier(s.combo).toFixed(1)}`;
    if (animate && s.resolve?.kind === 'served') {
      restartAnimation(comboChip, 'combo-pop');
    }
  } else {
    comboChip.hidden = true;
  }
}

function updateHint(force = false): void {
  if (ui !== 'playing' || !session) return;
  const s = session;
  let text = '';
  let warn = false;
  if (s.resolve?.kind === 'served') {
    text = '漂亮！下一位同学马上来';
  } else if (s.resolve?.kind === 'walkout') {
    text = '同学等不及走了… 下一位稳住';
  } else if (s.resolve?.kind === 'miss') {
    text = '别慌，再来一勺，稳一点';
  } else if (s.pointerDown) {
    if (s.isScooping) {
      const target = s.order?.target ?? 100;
      text = s.weight > target * 1.16 ? '有点多啦，快拖去餐盘！' : '手停稳正在加量 · 差不多就拖向餐盘';
    } else if (s.weight > 0.25) {
      const swayDanger = s.swayOver > 0.35;
      const speedDanger = s.isDripping || s.spoon.speed > s.currentDish.safeSpeed * 1.08;
      warn = swayDanger || speedDanger;
      if (swayDanger) text = '汤汁在晃！减速，等它停稳再松手';
      else if (speedDanger) text = '拖慢点，菜要洒出来了！';
      else text = '稳住速度，拖到餐盘上方 · 停稳再松手';
    } else {
      text = s.isPointerOverPot() ? '手停稳，按住才会加量' : '把勺子移到菜盆里，再按住';
    }
  } else {
    text = s.order?.noLeave ? '按住菜盆开始舀饭 · 第一位同学不着急' : '按住菜盆舀饭 · 看准黄金区';
  }
  if (force || text !== lastHint || warn !== lastHintWarn) {
    lastHint = text;
    lastHintWarn = warn;
    hintText.textContent = text;
    hintBar.classList.toggle('warn', warn);
  }
}

// ---------------------------------------------------------------------------
// 暂停
// ---------------------------------------------------------------------------

function pauseGame(): void {
  if (ui !== 'playing' || !session) return;
  session.cancelHold();
  clearPointerState();
  if (session.phase !== 'playing') return;
  pauseSub.textContent = `${session.config.weekday} · ${session.config.title}`;
  setScreen('paused');
}

function resumeGame(): void {
  if (ui !== 'paused' || !session) return;
  accumulator = 0;
  lastFrame = performance.now();
  setScreen('playing');
  updateHint(true);
  audio.unlock();
  audio.click();
}

function restartCurrent(): void {
  if (!currentSource) return;
  if (currentSource.mode === 'campaign') {
    startCampaignDay(currentSource.dayIndex);
  } else {
    startDaily(currentSource.dateKey, currentSource.label);
  }
}

function goHome(): void {
  closeModal();
  clearPointerState();
  if (session) session.onEvent(undefined);
  scoreAnimToken += 1;
  session = null;
  currentSource = null;
  currentResult = null;
  lastOutcome = null;
  setScreen('menu');
  refreshMenu();
}

// ---------------------------------------------------------------------------
// 结算 & 毕业
// ---------------------------------------------------------------------------

function finishRun(result: RunResult): void {
  currentResult = result;
  const dateKey = result.mode === 'daily' ? result.dayId.replace(/^daily-/, '') : undefined;
  lastOutcome = applyRunResult(save, result, dateKey);
  persistSave(save);
  clearPointerState();
  setScreen('result');
  populateResult(result, lastOutcome);
}

function animateResultScore(to: number): void {
  const token = ++scoreAnimToken;
  const reduce = save.settings.reducedMotion || prefersReduced;
  if (reduce || to <= 0) {
    resultScore.textContent = String(to);
    return;
  }
  const start = performance.now();
  const duration = 720;
  resultScore.textContent = '0';
  const step = (now: number) => {
    if (token !== scoreAnimToken) return;
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - t) ** 3;
    resultScore.textContent = String(Math.round(to * eased));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function populateResult(result: RunResult, outcome: ApplyResultOutcome): void {
  const day = DAYS.find((d) => d.id === result.dayId);
  const copy = GRADE_COPY[result.grade];
  screenResult.dataset.grade = result.grade;
  resultMode.textContent = result.mode === 'daily' ? `今日一勺 · ${result.dateLabel ?? ''}` : `${result.weekday} · ${result.title}`;
  resultKicker.textContent = result.mode === 'daily' ? '今日结算' : '本日结算';
  gradeLetter.textContent = result.grade;
  gradeStamp.setAttribute('aria-label', `评级 ${result.grade}`);
  resultCopy.textContent = copy.title;
  resultNote.textContent = copy.note;
  if (outcome.improved) {
    resultRecord.hidden = false;
    resultRecord.textContent = outcome.previousGrade
      ? '刷新纪录！'
      : result.mode === 'daily'
        ? '今日战绩'
        : '首次出锅';
  } else {
    resultRecord.hidden = true;
  }
  animateResultScore(result.score);
  statSatisfaction.textContent = `${result.satisfactionRate}%`;
  statError.textContent = result.servedCount > 0 ? `${Math.round(result.avgError)}g` : '—';
  statCombo.textContent = `×${result.maxCombo}`;
  statSavings.textContent = String(result.savingsScore);
  tremorIndexEl.textContent = String(result.tremorIndex);
  tremorCopyEl.textContent = tremorCopy(result.tremorIndex);
  const reduce = save.settings.reducedMotion || prefersReduced;
  if (reduce) {
    tremorFill.style.width = `${result.tremorIndex}%`;
    if (tremorKnob) tremorKnob.style.left = `${result.tremorIndex}%`;
  } else {
    tremorFill.style.width = '0%';
    if (tremorKnob) tremorKnob.style.left = '0%';
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        tremorFill.style.width = `${result.tremorIndex}%`;
        if (tremorKnob) tremorKnob.style.left = `${result.tremorIndex}%`;
      });
    });
  }
  const hl = result.highlight;
  if (hl) {
    highlightCard.dataset.kind = hl.kind;
    highlightBadge.textContent = hl.kind === 'disaster' ? '本局名场面' : '本局高光';
    highlightTitle.textContent = hl.title;
    highlightNote.textContent = hl.note;
  } else {
    highlightCard.dataset.kind = 'none';
    highlightBadge.textContent = '本局高光';
    highlightTitle.textContent = '稳稳的一勺';
    highlightNote.textContent = '没有洒出一勺，稳定也是一种天赋。';
  }
  drawResultTrace(traceCanvas, hl);

  if (result.mode === 'daily') {
    resultBoard.hidden = false;
    resultBoardTitle.textContent = `${result.dateLabel ?? dateLabel(new Date())} · 每天一锅`;
    lbSubmitToken += 1;
    lbSubmitting = false;
    lbSubmit.disabled = false;
    lbSubmit.textContent = '上榜';
    setLbFeedback(LB_INITIAL_FEEDBACK, '');
    if (!profile.nickname) {
      profile.nickname = makeDefaultNickname();
      saveProfile(profile);
    }
    lbNickname.value = profile.nickname;
    lbClass.value = profile.classCode;
    resultPrimary.dataset.action = 'daily-again';
    resultPrimaryLabel.textContent = '再抖一勺';
    resultRetry.dataset.action = 'home';
    resultRetry.textContent = '回到主页';
    resultHome.hidden = true;
  } else {
    const idx = day?.index ?? 0;
    if (idx < DAYS.length - 1) {
      const nextDay = DAYS[idx + 1];
      resultPrimary.dataset.action = 'next-day';
      resultPrimaryLabel.textContent = `下一天 · ${nextDay.weekday}${nextDay.shortTitle}`;
    } else {
      resultPrimary.dataset.action = 'ending';
      resultPrimaryLabel.textContent = '收下毕业卡';
    }
    resultRetry.dataset.action = 'retry';
    resultRetry.textContent = '再来一次';
    resultHome.hidden = false;
    resultBoard.hidden = true;
    lbSubmitToken += 1;
    lbSubmitting = false;
  }
  screenResult.scrollTop = 0;
}

// ---------------------------------------------------------------------------
// 今日榜 / 班级榜
// ---------------------------------------------------------------------------

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function setLbFeedback(text: string, tone: '' | 'ok' | 'err'): void {
  lbFeedback.textContent = text;
  lbFeedback.className = `lb-feedback${tone ? ` ${tone}` : ''}`;
}

function dateKeyLabel(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateLabel(new Date());
  return `${Number(match[2])}月${Number(match[3])}日`;
}

async function handleResultBoardSubmit(): Promise<void> {
  if (lbSubmitting || !currentResult || currentResult.mode !== 'daily') return;
  const result = currentResult;
  const nickname = normalizeNickname(lbNickname.value);
  if (!nickname) {
    setLbFeedback('先给自己起个 1–12 个字的昵称吧。', 'err');
    lbNickname.focus();
    return;
  }
  if (!isValidClassCode(lbClass.value)) {
    setLbFeedback('班级码要用 4–12 位字母、数字、下划线或短横线，例如 G23B。', 'err');
    lbClass.focus();
    return;
  }
  const classCode = normalizeClassCode(lbClass.value);
  profile.nickname = nickname;
  profile.classCode = classCode ?? '';
  saveProfile(profile);
  lbNickname.value = nickname;
  lbClass.value = profile.classCode;
  const dateKey = result.dayId.replace(/^daily-/, '');
  audio.unlock();
  audio.click();
  lbSubmitting = true;
  lbSubmit.disabled = true;
  lbSubmit.textContent = '上榜中…';
  setLbFeedback('正在把这一勺端上榜单…', '');
  const token = ++lbSubmitToken;
  try {
    const response = await submitDailyScore({
      dateKey,
      playerId: profile.playerId,
      nickname,
      classCode,
      score: result.score,
      grade: result.grade,
      maxCombo: result.maxCombo,
      tremorIndex: result.tremorIndex,
      perfectCount: result.perfectCount,
      servedCount: result.servedCount,
    });
    if (token !== lbSubmitToken || currentResult !== result) return;
    let message = response.improved
      ? `已上榜！今日榜第 ${response.rank} 名 / 共 ${response.total} 人`
      : `今天已上榜，保留最高分 ${response.best_score}；现在第 ${response.rank} 名 / 共 ${response.total} 人`;
    if (classCode && response.class_rank) {
      message += ` · 班级榜第 ${response.class_rank} 名 / 共 ${response.class_total} 人`;
    }
    setLbFeedback(message, 'ok');
    lbSubmit.textContent = '已上榜 ✓';
    lbSubmit.disabled = true;
    audio.toggle(true);
  } catch (error) {
    if (token !== lbSubmitToken || currentResult !== result) return;
    setLbFeedback(leaderboardErrorMessage(error), 'err');
    lbSubmit.disabled = false;
    lbSubmit.textContent = '重新上榜';
  } finally {
    if (token === lbSubmitToken) lbSubmitting = false;
  }
}

function setBoardFoot(text: string): void {
  const foot = modalRoot.querySelector<HTMLParagraphElement>('#board-foot');
  if (foot) foot.textContent = text;
}

function renderBoardLoading(list: HTMLDivElement): void {
  list.innerHTML = '';
  const loading = document.createElement('div');
  loading.className = 'board-loading';
  loading.textContent = '正在端榜…';
  list.appendChild(loading);
}

function renderBoardEmpty(list: HTMLDivElement, title: string, message: string): void {
  list.innerHTML = '';
  const empty = document.createElement('div');
  empty.className = 'board-empty';
  const strong = document.createElement('b');
  strong.textContent = title;
  const detail = document.createElement('span');
  detail.textContent = message;
  empty.append(strong, detail);
  list.appendChild(empty);
}

function renderBoardRows(list: HTMLDivElement, rows: LeaderboardRow[], classCode: string | null): void {
  list.innerHTML = '';
  if (rows.length === 0) {
    renderBoardEmpty(
      list,
      classCode ? '这个班还没人上榜' : '今天还没人上榜',
      classCode ? '确认班级码，或先来一局今日一勺。' : '来当今天第一位打饭师傅吧！',
    );
    setBoardFoot(classCode ? `班级码 ${classCode} · 仅显示今天的成绩。` : '每天 00:00 换一锅；同一设备同一天只保留最高分。');
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const item = document.createElement('div');
    item.className = `board-row${row.is_me ? ' is-me' : ''}${row.rnk >= 1 && row.rnk <= 3 ? ` rank-${row.rnk}` : ''}`;
    const rank = document.createElement('span');
    rank.className = 'board-rank';
    rank.textContent = String(row.rnk);
    const who = document.createElement('div');
    who.className = 'board-who';
    const name = document.createElement('div');
    name.className = 'board-name';
    const nameText = document.createElement('span');
    nameText.className = 'board-name-text';
    nameText.textContent = row.nickname;
    name.appendChild(nameText);
    if (row.is_me) {
      const me = document.createElement('span');
      me.className = 'board-me-tag';
      me.textContent = '我';
      name.appendChild(me);
    }
    const meta = document.createElement('span');
    meta.className = 'board-meta';
    meta.textContent = `连击 ×${row.max_combo} · 抖勺 ${row.tremor_index} · 完美 ${row.perfect_count} 勺`;
    who.append(name, meta);
    const grade = document.createElement('span');
    grade.className = `board-grade g-${row.grade}`;
    grade.textContent = row.grade;
    grade.setAttribute('aria-label', `评级 ${row.grade}`);
    const score = document.createElement('span');
    score.className = 'board-score';
    score.textContent = String(row.score);
    item.append(rank, who, grade, score);
    fragment.appendChild(item);
  }
  list.appendChild(fragment);
  setBoardFoot(
    classCode
      ? `班级码 ${classCode} · ${rows.length} 位同学上榜 · 只统计今天`
      : `今日榜 · 显示前 ${rows.length} 位 · 每天 00:00 换一锅`,
  );
}

async function loadBoard(): Promise<void> {
  if (!boardModal) return;
  const context = boardModal;
  const list = modalRoot.querySelector<HTMLDivElement>('#board-list');
  if (!list) return;
  context.controller?.abort();
  const requestId = ++context.requestId;
  let classCode: string | null = null;
  if (context.tab === 'class') {
    const input = modalRoot.querySelector<HTMLInputElement>('#board-class-input');
    const raw = input?.value ?? '';
    if (!raw.trim()) {
      renderBoardEmpty(list, '输入班级码', '和同学约同一个班级码，就能看到你们班今天的一勺排名。');
      setBoardFoot('班级码由同学之间约定，不区分大小写。');
      return;
    }
    if (!isValidClassCode(raw.trim())) {
      input?.setAttribute('aria-invalid', 'true');
      renderBoardEmpty(list, '班级码格式不对', '用 4–12 位字母、数字、下划线或短横线，例如 G23B。');
      setBoardFoot('班级码由同学之间约定，不区分大小写。');
      return;
    }
    input?.removeAttribute('aria-invalid');
    classCode = normalizeClassCode(raw.trim());
    if (input && classCode) input.value = classCode;
    if (classCode !== profile.classCode) {
      profile.classCode = classCode ?? '';
      saveProfile(profile);
      lbClass.value = profile.classCode;
    }
  }
  renderBoardLoading(list);
  setBoardFoot('正在端榜…');
  const controller = new AbortController();
  context.controller = controller;
  try {
    const rows = await fetchDailyLeaderboard(
      { dateKey: context.dateKey, classCode, viewerId: profile.playerId, limit: 30 },
      controller.signal,
    );
    if (boardModal !== context || context.requestId !== requestId) return;
    renderBoardRows(list, rows, classCode);
  } catch (error) {
    if ((error as { name?: string } | null)?.name === 'AbortError') return;
    if (boardModal !== context || context.requestId !== requestId) return;
    renderBoardEmpty(list, '榜单没端上来', leaderboardErrorMessage(error));
    setBoardFoot('检查网络后再试一次；你的本机成绩不会丢。');
  }
}

function setBoardTab(tab: BoardTab): void {
  if (!boardModal) return;
  boardModal.tab = tab;
  modalRoot.querySelectorAll<HTMLButtonElement>('[data-board-tab]').forEach((button) => {
    button.setAttribute('aria-selected', String(button.dataset.boardTab === tab));
  });
  const classRow = modalRoot.querySelector<HTMLDivElement>('#board-class-row');
  if (classRow) classRow.hidden = tab !== 'class';
  if (tab === 'class') {
    const input = modalRoot.querySelector<HTMLInputElement>('#board-class-input');
    if (input && !input.value) input.value = profile.classCode;
  }
  void loadBoard();
}

function openBoardModal(initialTab: BoardTab = 'today', dateKeyArg?: string): void {
  if (boardModal?.controller) boardModal.controller.abort();
  const dateKey = dateKeyArg ?? localDateKey(new Date());
  const label = dateKeyLabel(dateKey);
  const savedCode = escapeHtml(profile.classCode);
  openModal(
    `<div class="modal-card board-modal">
      <button class="modal-close" type="button" data-close-modal aria-label="关闭榜单">×</button>
      <h2 class="modal-title">今日英雄榜</h2>
      <p class="board-date">${escapeHtml(label)} · 每天一锅，同一天大家舀的是同一锅饭</p>
      <div class="board-tabs" role="tablist" aria-label="榜单类型">
        <button class="board-tab" type="button" role="tab" data-board-tab="today" aria-selected="true">今日榜</button>
        <button class="board-tab" type="button" role="tab" data-board-tab="class" aria-selected="false">班级榜</button>
      </div>
      <div id="board-class-row" class="board-class-row" hidden>
        <input id="board-class-input" class="lb-input" type="text" maxlength="12" placeholder="输入班级码，如 G23B" aria-label="班级码" value="${savedCode}" autocomplete="off" autocapitalize="characters" spellcheck="false" />
        <button id="board-class-go" class="btn btn-cream" type="button">看班级榜</button>
      </div>
      <div id="board-list" class="board-list" aria-live="polite"><div class="board-loading">正在端榜…</div></div>
      <p id="board-foot" class="board-foot">昵称与成绩由本机提交，仅供娱乐；请勿填写真实姓名。</p>
      ${supportEnabled() ? '<div class="board-support-row"><button id="board-support" class="support-entry board-support-entry" type="button">喜欢这个榜？请作者喝杯豆浆 <span aria-hidden="true">→</span></button></div>' : ''}
    </div>`,
    '今日榜与班级榜',
  );
  boardModal = { tab: initialTab, dateKey, requestId: 0, controller: null };
  modalRoot.querySelectorAll<HTMLButtonElement>('[data-board-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!boardModal) return;
      audio.click();
      const tab = button.dataset.boardTab === 'class' ? 'class' : 'today';
      if (tab === boardModal.tab) {
        void loadBoard();
        return;
      }
      setBoardTab(tab);
    });
  });
  const classInput = modalRoot.querySelector<HTMLInputElement>('#board-class-input');
  classInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      audio.click();
      void loadBoard();
    }
  });
  classInput?.addEventListener('blur', () => {
    if (classInput) classInput.value = classInput.value.trim().toUpperCase();
  });
  modalRoot.querySelector<HTMLButtonElement>('#board-class-go')?.addEventListener('click', () => {
    audio.click();
    void loadBoard();
  });
  modalRoot.querySelector<HTMLButtonElement>('#board-support')?.addEventListener('click', () => {
    audio.unlock();
    audio.click();
    openSupportModal();
  });
  setBoardTab(initialTab);
}

function handleResultPrimary(): void {
  if (!currentResult) return;
  audio.click();
  const action = resultPrimary.dataset.action;
  if (action === 'next-day') {
    const idx = DAYS.findIndex((d) => d.id === currentResult?.dayId);
    if (idx >= 0 && idx < DAYS.length - 1) startCampaignDay(idx + 1);
  } else if (action === 'ending') {
    showEnding();
  } else if (action === 'daily-again') {
    startDaily();
  }
}

function handleResultRetry(): void {
  audio.click();
  if (resultRetry.dataset.action === 'home') goHome();
  else restartCurrent();
}

function showEnding(): void {
  if (!save.stats.graduated) return;
  setScreen('ending');
  endingServed.textContent = String(save.stats.totalServed);
  endingShifts.textContent = String(save.stats.totalShifts);
  endingBest.textContent = save.stats.bestGrade ?? '—';
  audio.unlock();
  audio.toggle(true);
}

// ---------------------------------------------------------------------------
// Modal：设置 / 帮助 / 重置 / 分享
// ---------------------------------------------------------------------------

function openModal(innerHtml: string, label: string): void {
  if (modalRoot.hidden) {
    modalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  modalRoot.innerHTML = `<div class="modal-backdrop" data-close-modal></div>${innerHtml}`;
  modalRoot.hidden = false;
  modalRoot.setAttribute('role', 'dialog');
  modalRoot.setAttribute('aria-modal', 'true');
  modalRoot.setAttribute('aria-label', label);
  const target = modalRoot.querySelector<HTMLElement>('[data-autofocus]') ?? modalRoot.querySelector<HTMLElement>('button');
  target?.focus({ preventScroll: true });
  modalRoot.scrollTop = 0;
}

function closeModal(): void {
  if (modalRoot.hidden) return;
  if (boardModal?.controller) boardModal.controller.abort();
  boardModal = null;
  modalRoot.hidden = true;
  modalRoot.innerHTML = '';
  modalRoot.removeAttribute('role');
  modalRoot.removeAttribute('aria-modal');
  modalRoot.removeAttribute('aria-label');
  const target = modalReturnFocus;
  modalReturnFocus = null;
  if (target && document.contains(target)) target.focus({ preventScroll: true });
}

function openHelp(): void {
  const steps = [
    {
      title: '按住菜盆停稳，舀到黄金区',
      text: '手停稳时，勺里的分量会随按住的时间上涨；一开始拖动就自动停止加量。填充条上的金色区域是完美分量，稍微差一点也能拿个不错的分数。',
    },
    {
      title: '拖向餐盘，手稳、速度也要稳',
      text: '拖得越快，菜越容易洒。番茄炒蛋的汁水会滴，麻婆豆腐又滑又烫；份量宁可少一点点，也别一路洒过去。',
    },
    {
      title: '在餐盘上方松手，一勺定音',
      text: '越靠盘心落点越稳。洒到盘外会要求重舀，学生等不了太久；不过别怕，主线里没有硬性失败。',
    },
  ];
  openModal(
    `<div class="modal-card">
      <button class="modal-close" type="button" data-close-modal aria-label="关闭玩法说明">×</button>
      <h2 class="modal-title">怎么打一勺好饭？</h2>
      <p class="modal-sub">60 秒上手。手抖不负责，稳住算你的。</p>
      <div class="help-steps">
        ${steps
          .map(
            (step, i) => `<div class="help-step">
              <span class="help-step-num">${i + 1}</span>
              <div><b>${step.title}</b><p>${step.text}</p></div>
            </div>`,
          )
          .join('')}
      </div>
      <div class="help-note">
        <b>连击</b>：连续成功出餐会提高得分倍率，最高 ×2.0；让学生等走或洒掉整勺会打断连击。<br />
        <b>惜食分</b>：洒掉、滴掉的菜越少，分数越高。每一勺都来之不易。<br />
        <b>今日一勺</b>：以本地日期为种子，所有玩家同一锅订单、同一段抖动，并固定按最高难度“挑战 ×1.32”计算，每天都能和自己、和同学比一比。
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-primary btn-wide" data-close-modal style="min-height: 47px; font-size: 20px">知道了，去试试 <span aria-hidden="true">→</span></button>
      </div>
    </div>`,
    '玩法说明',
  );
}

function openSupportModal(): void {
  // 从榜单底部点进来时，先停掉榜单请求，避免旧回调写进已经被替换的弹窗。
  if (boardModal?.controller) boardModal.controller.abort();
  boardModal = null;
  const qr = SUPPORT_CONFIG.wechatQrImage.trim();
  const afdian = safeSupportUrl(SUPPORT_CONFIG.afdianUrl);
  if (!qr && !afdian) return;
  const channels: string[] = [];
  if (qr) {
    const caption = SUPPORT_CONFIG.wechatQrCaption?.trim() || '微信扫一扫 / 长按识别 · 赞赏码';
    channels.push(`<div class="tip-qr-wrap">
      <img class="tip-qr" src="${escapeHtml(qr)}" alt="${escapeHtml(caption)}" width="196" height="196" />
      <p class="tip-qr-cap">${escapeHtml(caption)}</p>
    </div>`);
  }
  if (afdian) {
    channels.push(`<a class="btn btn-yellow btn-wide tip-afdian" href="${escapeHtml(afdian)}" target="_blank" rel="noopener noreferrer">去爱发电请一杯豆浆 <span aria-hidden="true">↗</span></a>`);
  }
  openModal(
    `<div class="modal-card tip-modal">
      <button class="modal-close" type="button" data-close-modal aria-label="关闭打赏">×</button>
      <div class="tip-head">
        <span class="tip-mark" aria-hidden="true">♥</span>
        <h2 class="modal-title tip-title">请作者喝杯豆浆</h2>
      </div>
      <p class="modal-sub tip-sub">《一勺定音》免费、无广告、无内购。手可以抖，饭不能洒；如果它让你的今天轻松了一点，可以自愿请作者喝杯豆浆。</p>
      <div class="tip-rule"><span aria-hidden="true">✦</span><span><b>打赏不解锁任何内容</b>，也不会影响主线或榜单成绩。</span></div>
      ${channels.join('')}
      <p class="tip-warm">谢谢你把这五分钟，留给一勺热饭。</p>
      <p class="tip-note">请不请都没关系，能来玩就已经很开心。<br />未成年人请先征得家长同意，量力而行，不用攀比。<br />每一杯豆浆，都会变成下一道菜或下一勺汤。</p>
      <div class="modal-actions">
        <button type="button" class="btn btn-cream btn-wide tip-close" data-close-modal>先不破费，回去打饭</button>
      </div>
    </div>`,
    '请作者喝杯豆浆',
  );
}

function openSettings(): void {
  const s = save.settings;
  const supportEntry = supportEnabled()
    ? '<div class="setting-support"><button id="set-support" class="support-entry" type="button">♥ 请作者喝杯豆浆 <span aria-hidden="true">→</span></button></div>'
    : '';
  const segButtons = (['easy', 'standard', 'challenge'] as TremorMode[])
    .map(
      (mode) =>
        `<button type="button" data-tremor="${mode}" aria-pressed="${s.tremor === mode}">${TREMOR_LEVELS[mode].label}</button>`,
    )
    .join('');
  openModal(
    `<div class="modal-card">
      <button class="modal-close" type="button" data-close-modal aria-label="关闭设置">×</button>
      <h2 class="modal-title">调一调</h2>
      <p class="modal-sub">手抖是命，强度是选择。今日一勺固定挑战 ×1.32；这里的强度只作用于主线五天。</p>
      <div class="setting-list">
        <div class="setting-row">
          <div><b>音效</b><small>锅碗瓢盆，全靠 WebAudio 现场合成</small></div>
          <button id="set-sound" class="switch" type="button" aria-label="音效开关" aria-pressed="${s.sound}"></button>
        </div>
        <div class="setting-block">
          <b>手抖强度</b>
          <div class="seg" role="group" aria-label="手抖强度">${segButtons}</div>
          <small id="set-tremor-note">只作用于主线 · ${TREMOR_LEVELS[s.tremor].note}${session ? ' 修改将在下一局生效。' : ''}</small>
        </div>
        <div class="setting-row">
          <div><b>减少动效</b><small>关掉镜头晃动与一部分漂浮动画</small></div>
          <button id="set-motion" class="switch" type="button" aria-label="减少动效" aria-pressed="${s.reducedMotion}"></button>
        </div>
      </div>
      <div class="modal-actions">
        <button id="set-help" class="btn btn-cream btn-wide" type="button" style="min-height: 43px; font-family: var(--display); font-size: 18px">怎么打饭？</button>
      </div>
      ${supportEntry}
      <button id="set-reset" class="btn btn-danger-text" type="button">重置五个窗口的进度</button>
      <p class="credits">《一勺定音》v1.4.2 · 标题字体：站酷快乐体（OFL）<br />全部音效实时合成 · 无需账号 · 不上传分享卡 · 无广告</p>
    </div>`,
    '设置',
  );
  const modal = modalRoot;
  modal.querySelector<HTMLButtonElement>('#set-sound')?.addEventListener('click', () => {
    toggleSound();
  });
  modal.querySelectorAll<HTMLButtonElement>('[data-tremor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.tremor as TremorMode;
      if (!mode || !(mode in TREMOR_LEVELS)) return;
      save.settings.tremor = mode;
      persistSave(save);
      modal.querySelectorAll<HTMLButtonElement>('[data-tremor]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.tremor === mode));
      });
      const note = modal.querySelector<HTMLElement>('#set-tremor-note');
      if (note) note.textContent = `只作用于主线 · ${TREMOR_LEVELS[mode].note}${session ? ' 修改将在下一局生效。' : ''}`;
      audio.click();
    });
  });
  modal.querySelector<HTMLButtonElement>('#set-motion')?.addEventListener('click', () => {
    save.settings.reducedMotion = !save.settings.reducedMotion;
    persistSave(save);
    applySettingsToUi();
    modal.querySelector<HTMLButtonElement>('#set-motion')?.setAttribute('aria-pressed', String(save.settings.reducedMotion));
    audio.click();
  });
  modal.querySelector<HTMLButtonElement>('#set-help')?.addEventListener('click', () => {
    audio.click();
    openHelp();
  });
  modal.querySelector<HTMLButtonElement>('#set-support')?.addEventListener('click', () => {
    audio.unlock();
    audio.click();
    openSupportModal();
  });
  modal.querySelector<HTMLButtonElement>('#set-reset')?.addEventListener('click', () => {
    audio.back();
    openResetConfirm();
  });
}

function openResetConfirm(): void {
  openModal(
    `<div class="modal-card modal-card-narrow">
      <h2 class="modal-title modal-title-center">要重新开始吗？</h2>
      <p class="modal-sub">会清空五个窗口的评级、今日战绩和累计出餐数，音效与手感设置会保留。这一勺可没有撤回键。</p>
      <div class="modal-actions">
        <button id="reset-yes" type="button" class="btn btn-primary btn-wide" style="min-height: 46px; font-size: 19px">确定重置</button>
        <button type="button" class="btn btn-cream btn-wide" data-close-modal style="min-height: 43px; font-family: var(--display); font-size: 17px">先不重置</button>
      </div>
    </div>`,
    '确认重置',
  );
  modalRoot.querySelector<HTMLButtonElement>('#reset-yes')?.addEventListener('click', () => {
    const settings = { ...save.settings };
    save = defaultSave(settings);
    clearSave();
    persistSave(save);
    closeModal();
    goHome();
    showToast('进度已重置，新的一周开始啦');
  });
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 例如不是 HTTPS，或浏览器拒绝了剪贴板权限，继续走兜底方案。
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.top = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function openShareModal(result: RunResult, card: ShareCardData): void {
  const nativeAvailable = typeof navigator.share === 'function';
  openModal(
    `<div class="modal-card share-modal">
      <button class="modal-close" type="button" data-close-modal aria-label="关闭分享">×</button>
      <h2 class="modal-title">战绩出炉！</h2>
      <p class="modal-sub">长按保存，或点下面的按钮。战绩卡自带二维码、网址和班级码，发到班群让同学直接来挑战。</p>
      <div class="share-preview">
        <img id="share-preview-img" src="${card.dataUrl}" alt="《一勺定音》${result.weekday} ${result.title}的 ${result.grade} 级战绩卡" draggable="false" />
      </div>
      <p class="share-tip">图片只在这台设备上生成，不会上传到任何地方。</p>
      <div class="modal-actions-row">
        <button id="share-download" type="button" class="btn btn-primary" style="font-size: 14px">下载图片</button>
        <button id="share-copy" type="button" class="btn btn-cream">复制文案</button>
      </div>
      ${nativeAvailable ? '<button id="share-native" type="button" class="btn btn-yellow btn-wide" style="margin-top: 8px; min-height: 43px; font-family: var(--body); font-size: 14px">用系统分享 <span aria-hidden="true">↗</span></button>' : ''}
    </div>`,
    '分享战绩',
  );
  modalRoot.querySelector<HTMLButtonElement>('#share-download')?.addEventListener('click', () => {
    audio.click();
    try {
      const link = document.createElement('a');
      link.href = card.dataUrl;
      link.download = card.filename;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      showToast('已开始下载。没反应的话，长按预览图也能保存。');
    } catch {
      showToast('下载没有成功，长按预览图保存也可以～');
    }
  });
  modalRoot.querySelector<HTMLButtonElement>('#share-copy')?.addEventListener('click', async () => {
    const ok = await copyToClipboard(card.text);
    showToast(ok ? '战绩文案已复制，去班群炫耀吧！' : '复制没有成功，可以手动截图分享～');
    audio.click();
  });
  modalRoot.querySelector<HTMLButtonElement>('#share-native')?.addEventListener('click', async () => {
    audio.click();
    try {
      const file = new File([card.blob], card.filename, { type: 'image/png' });
      const withFiles = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
      if (withFiles) await navigator.share({ files: [file], title: '一勺定音', text: card.text });
      else await navigator.share({ title: '一勺定音', text: card.text });
    } catch (err) {
      if ((err as { name?: string } | null)?.name !== 'AbortError') {
        showToast('系统分享没有成功，下载图片或复制文案也可以。');
      }
    }
  });
  // 在图片生成完成后，把预览滚到顶部，别让手机默认聚焦底部按钮。
  modalRoot.scrollTop = 0;
}

async function handleShareClick(): Promise<void> {
  if (shareBusy || !currentResult) return;
  const result = currentResult;
  shareBusy = true;
  audio.click();
  const original = resultShare.innerHTML;
  resultShare.disabled = true;
  resultShare.textContent = '正在生成…';
  try {
    const card = await createShareCard(result, { classCode: profile.classCode });
    if (currentResult !== result) return;
    openShareModal(result, card);
  } catch (error) {
    console.error(error);
    showToast('分享图生成失败了，直接截图也可以～');
  } finally {
    shareBusy = false;
    resultShare.disabled = false;
    resultShare.innerHTML = original;
  }
}

// ---------------------------------------------------------------------------
// 指针输入：Canvas 上只有一根“勺子”
// ---------------------------------------------------------------------------

function canvasPoint(event: PointerEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 390;
  const y = ((event.clientY - rect.top) / Math.max(1, rect.height)) * 844;
  return { x: Math.max(0, Math.min(390, x)), y: Math.max(0, Math.min(844, y)) };
}

function onCanvasPointerDown(event: PointerEvent): void {
  if (ui !== 'playing' || !session || session.phase !== 'playing') return;
  if (activePointerId !== null) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (session.resolve) return;
  event.preventDefault();
  audio.unlock();
  const p = canvasPoint(event);
  activePointerId = event.pointerId;
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // 某些浏览器 / 合成事件不支持 pointer capture，不影响普通鼠标和触摸。
  }
  session.pointerDownAt(p.x, p.y, (event.pointerType as 'mouse' | 'touch' | 'pen') || 'mouse', event.pointerId);
}

function onCanvasPointerMove(event: PointerEvent): void {
  if (!session) return;
  if (ui !== 'playing') return;
  if (activePointerId !== null && event.pointerId !== activePointerId) return;
  if (activePointerId === null && event.pointerType !== 'mouse') return;
  const p = canvasPoint(event);
  session.pointerMoveTo(p.x, p.y, event.pointerId);
}

function onCanvasPointerUp(event: PointerEvent): void {
  if (activePointerId === null || event.pointerId !== activePointerId) return;
  if (!session) {
    activePointerId = null;
    return;
  }
  const p = canvasPoint(event);
  session.pointerMoveTo(p.x, p.y, event.pointerId);
  const id = event.pointerId;
  activePointerId = null;
  try {
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  } catch {
    // ignore
  }
  session.pointerUp(id);
}

function onCanvasPointerCancel(event: PointerEvent): void {
  if (activePointerId === null || event.pointerId !== activePointerId) return;
  const id = event.pointerId;
  activePointerId = null;
  try {
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  } catch {
    // ignore
  }
  session?.pointerCancel(id);
}

// ---------------------------------------------------------------------------
// 事件绑定
// ---------------------------------------------------------------------------

canvas.addEventListener('pointerdown', onCanvasPointerDown);
canvas.addEventListener('pointermove', onCanvasPointerMove);
canvas.addEventListener('pointerup', onCanvasPointerUp);
canvas.addEventListener('pointercancel', onCanvasPointerCancel);
canvas.addEventListener('contextmenu', (event) => event.preventDefault());

menuSound.addEventListener('click', toggleSound);
menuSupport.addEventListener('click', () => {
  audio.unlock();
  audio.click();
  openSupportModal();
});
menuBoard.addEventListener('click', () => {
  audio.unlock();
  audio.click();
  openBoardModal('today');
});
menuSettings.addEventListener('click', () => {
  audio.unlock();
  audio.click();
  openSettings();
});
startBtn.addEventListener('click', () => {
  audio.unlock();
  audio.click();
  startCampaignDay(recommendedDayIndex(save));
});
dayStrip.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('.day-chip');
  if (!target || ui !== 'menu') return;
  audio.unlock();
  const index = Number(target.dataset.dayIndex);
  if (!Number.isInteger(index) || !DAYS[index]) return;
  if (!isDayUnlocked(save, DAYS[index])) {
    audio.back();
    showToast('先完成前一天，才能解锁这个窗口～');
    return;
  }
  audio.click();
  startCampaignDay(index);
});
dailyBtn.addEventListener('click', () => {
  audio.unlock();
  audio.click();
  startDaily();
});
helpBtn.addEventListener('click', () => {
  audio.unlock();
  audio.click();
  openHelp();
});

briefingStart.addEventListener('click', onBriefingStart);
briefingBack.addEventListener('click', () => {
  audio.back();
  goHome();
});

pauseBtn.addEventListener('click', pauseGame);
pauseResume.addEventListener('click', resumeGame);
pauseRestart.addEventListener('click', () => {
  audio.click();
  restartCurrent();
});
pauseSettings.addEventListener('click', () => {
  audio.click();
  audio.unlock();
  openSettings();
});
pauseHome.addEventListener('click', () => {
  audio.back();
  goHome();
});

resultPrimary.addEventListener('click', handleResultPrimary);
resultRetry.addEventListener('click', handleResultRetry);
resultShare.addEventListener('click', () => void handleShareClick());
resultHome.addEventListener('click', () => {
  audio.back();
  goHome();
});
resultBoardOpen.addEventListener('click', () => {
  audio.click();
  const dateKey = currentResult?.mode === 'daily' ? currentResult.dayId.replace(/^daily-/, '') : undefined;
  openBoardModal('today', dateKey);
});
lbSubmit.addEventListener('click', () => void handleResultBoardSubmit());
for (const input of [lbNickname, lbClass]) {
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void handleResultBoardSubmit();
  });
  input.addEventListener('input', () => {
    if (lbSubmitting) return;
    if (lbSubmit.disabled && lbSubmit.textContent === '已上榜 ✓') {
      lbSubmit.disabled = false;
      lbSubmit.textContent = '更新上榜';
      setLbFeedback('改好昵称或班级码后，点“更新上榜”同步到榜单。', '');
    }
  });
}
lbClass.addEventListener('blur', () => {
  lbClass.value = lbClass.value.trim().toUpperCase();
});

endingAgain.addEventListener('click', () => {
  audio.click();
  startDaily();
});
endingHome.addEventListener('click', () => {
  audio.back();
  goHome();
});

modalRoot.addEventListener('click', (event) => {
  const target = event.target as HTMLElement;
  if (target.closest('[data-close-modal]')) {
    audio.back();
    closeModal();
  }
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!modalRoot.hidden) {
      closeModal();
      event.preventDefault();
      return;
    }
    if (ui === 'playing') {
      pauseGame();
      event.preventDefault();
    } else if (ui === 'paused') {
      resumeGame();
      event.preventDefault();
    } else if (ui === 'briefing') {
      goHome();
      event.preventDefault();
    }
    return;
  }
  if ((event.key === 'p' || event.key === 'P') && !event.repeat && modalRoot.hidden) {
    if (ui === 'playing') pauseGame();
    else if (ui === 'paused') resumeGame();
  }
});

function pauseIfPlaying(): void {
  if (ui === 'playing') pauseGame();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseIfPlaying();
});
window.addEventListener('blur', pauseIfPlaying);
window.addEventListener('resize', updateStageScale);
window.addEventListener('orientationchange', updateStageScale);
window.visualViewport?.addEventListener('resize', updateStageScale);
window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => {
  renderer.setReducedMotion(save.settings.reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  applySettingsToUi();
});

// ---------------------------------------------------------------------------
// 主循环
// ---------------------------------------------------------------------------

function frame(now: number): void {
  const elapsed = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (ui === 'playing' && session && session.phase === 'playing') {
    accumulator += elapsed;
    let steps = 0;
    while (accumulator >= FIXED_STEP && steps < 5 && ui === 'playing') {
      session.update(FIXED_STEP);
      renderer.update(FIXED_STEP);
      accumulator -= FIXED_STEP;
      steps += 1;
    }
    if (steps >= 5) accumulator = 0;
    if (ui === 'playing') updateHint();
  } else if (ui === 'briefing' && session) {
    renderer.update(Math.min(elapsed, 0.04));
  }

  if (session && (ui === 'briefing' || ui === 'playing' || ui === 'paused')) {
    renderer.draw(session);
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------

updateStageScale();
applySettingsToUi();
show(menuSupport, supportEnabled());
refreshMenu();
setScreen('menu');
lastFrame = performance.now();
requestAnimationFrame(frame);

// 给自动化测试和调试用的小窗口，只有带 ?test=1 时才出现。
if (new URLSearchParams(location.search).has('test')) {
  (window as unknown as { __YISHAO__?: unknown }).__YISHAO__ = {
    getState: () => ({
      ui,
      save: JSON.parse(JSON.stringify(save)) as SaveData,
          session: session
            ? {
            phase: session.phase,
            mode: session.config.mode,
            tremorMode: session.tremorMode,
            tremorAmp: session.tremorAmp,
            time: session.time,
            currentIndex: session.currentIndex,
            total: session.orders.length,
            weight: session.weight,
            score: session.score,
            combo: session.combo,
            maxCombo: session.maxCombo,
            wastedTotal: session.wastedTotal,
            scoopedTotal: session.scoopedTotal,
            resolveKind: session.resolve?.kind ?? null,
            resolveTimer: session.resolve?.timer ?? null,
            patienceLeft: session.patienceLeft,
            patienceRatio: session.patienceRatio,
            spoon: { ...session.spoon },
            swayX: session.swayX,
            swayY: session.swayY,
            swayMag: session.swayMag,
            swayOver: session.swayOver,
            swayLimit: session.swayLimit,
            pointerDown: session.pointerDown,
            pointerType: session.pointerType,
            pointerX: session.pointerX,
            pointerY: session.pointerY,
            isScooping: session.isScooping,
            isCarrying: session.isCarrying,
            isDripping: session.isDripping,
            order: session.order,
            orders: session.orders,
            result: session.result,
            lastEval: session.orderResults[session.orderResults.length - 1]?.eval ?? null,
            orderResults: session.orderResults,
          }
        : null,
      currentSource,
      currentResult,
      modalOpen: !modalRoot.hidden,
    }),
    startDay: (index: number) => startCampaignDay(index),
    startDaily: () => startDaily(),
    pause: () => pauseGame(),
    resume: () => resumeGame(),
  };
}
