import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Scene,
  WebGLRenderer,
} from 'three';
import { createAudioEngine } from './audio-engine.js';

const THEME_KEY = 'aj_table_theme';
const CARD_THEME_KEY = 'aj_card_theme';

const AURORA_STOPS = [
  {
    core: '#134a39',
    mid: '#0b2d24',
    edge: '#050a10',
    glowA: '#10b981',
    glowB: '#fbbf24',
    accent: '#34d399',
    btnBg: '#059669',
    btnHover: '#10b981',
    pillBg: '#34d399',
    suits: ['#34d399', '#fb7185', '#fbbf24', '#6ee7b7'],
  },
  {
    core: '#14335c',
    mid: '#0b1c38',
    edge: '#050812',
    glowA: '#38bdf8',
    glowB: '#818cf8',
    accent: '#38bdf8',
    btnBg: '#0284c7',
    btnHover: '#0ea5e9',
    pillBg: '#38bdf8',
    suits: ['#38bdf8', '#f472b6', '#a5b4fc', '#67e8f9'],
  },
  {
    core: '#2f1b4e',
    mid: '#1a0f30',
    edge: '#07050f',
    glowA: '#a78bfa',
    glowB: '#f472b6',
    accent: '#c084fc',
    btnBg: '#7c3aed',
    btnHover: '#8b5cf6',
    pillBg: '#c084fc',
    suits: ['#c084fc', '#fb7185', '#f9a8d4', '#93c5fd'],
  },
  {
    core: '#4c1724',
    mid: '#290b14',
    edge: '#0b0508',
    glowA: '#f43f5e',
    glowB: '#fbbf24',
    accent: '#fb7185',
    btnBg: '#e11d48',
    btnHover: '#f43f5e',
    pillBg: '#fb7185',
    suits: ['#fda4af', '#fb7185', '#fbbf24', '#fdba74'],
  },
  {
    core: '#252a36',
    mid: '#131720',
    edge: '#06070a',
    glowA: '#fbbf24',
    glowB: '#34d399',
    accent: '#fbbf24',
    btnBg: '#b45309',
    btnHover: '#d97706',
    pillBg: '#fbbf24',
    suits: ['#fde68a', '#fca5a5', '#fbbf24', '#6ee7b7'],
  },
];

const THEMES = [
  { id: 'aurora', name: 'Aurora Flow', swatch: 'linear-gradient(135deg, #10b981, #38bdf8 50%, #c084fc)', palette: null },
  { id: 'emerald', name: 'Emerald Casino', swatch: 'linear-gradient(135deg, #144334, #34d399)', palette: AURORA_STOPS[0] },
  { id: 'midnight', name: 'Midnight Velvet', swatch: 'linear-gradient(135deg, #132c52, #38bdf8)', palette: AURORA_STOPS[1] },
  { id: 'crimson', name: 'Crimson Club', swatch: 'linear-gradient(135deg, #4a1622, #fbbf24)', palette: AURORA_STOPS[3] },
  { id: 'obsidian', name: 'Obsidian Gold', swatch: 'linear-gradient(135deg, #1d222c, #fbbf24)', palette: AURORA_STOPS[4] },
];

let currentTheme = localStorage.getItem(THEME_KEY) || 'aurora';
if (!THEMES.some((t) => t.id === currentTheme)) currentTheme = 'aurora';

let currentCardTheme = localStorage.getItem(CARD_THEME_KEY) === 'dark' ? 'dark' : 'light';

let appliedCreatorSyncKey = null;

function parseHashRoomAndTheme() {
  const raw = (window.location.hash || '').replace(/^#/, '');
  if (!raw) return { code: null, theme: null, cards: null };
  const params = new URLSearchParams(raw);
  const codeMatch = raw.match(/code=([A-Z0-9]{4,6})/i);
  const code = codeMatch ? codeMatch[1].toUpperCase() : null;
  const t = params.get('theme');
  const c = params.get('cards');
  return {
    code,
    theme: t && THEMES.some((item) => item.id === t) ? t : null,
    cards: c === 'dark' || c === 'light' ? c : null,
  };
}

function updateHostHashWithTheme() {
  try {
    const peer = window.__ajPeer;
    if (!peer || !peer.isHost || !peer.roomCode) return;
    const { code } = parseHashRoomAndTheme();
    const roomCode = code || peer.roomCode;
    if (!roomCode) return;
    const targetHash = `#code=${roomCode}&theme=${encodeURIComponent(currentTheme)}&cards=${encodeURIComponent(currentCardTheme)}`;
    if (window.location.hash !== targetHash && window.history && window.history.replaceState) {
      window.history.replaceState(null, '', targetHash);
    }
  } catch {}
}

function syncThemeFromHash() {
  const { code, theme, cards } = parseHashRoomAndTheme();
  if (!code) {
    appliedCreatorSyncKey = null;
    return;
  }
  if (theme) {
    currentTheme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }
  if (cards) {
    currentCardTheme = cards;
    localStorage.setItem(CARD_THEME_KEY, cards);
  }
  if (theme || cards) {
    document.documentElement.dataset.ajTheme = currentTheme;
    document.documentElement.dataset.ajCards = currentCardTheme;
    appliedCreatorSyncKey = `${code}:${currentTheme}:${currentCardTheme}`;
  }
}

syncThemeFromHash();
document.documentElement.dataset.ajTheme = currentTheme;
document.documentElement.dataset.ajCards = currentCardTheme;

function installInviteLinkThemeWrapper() {
  if (typeof navigator === 'undefined' || !navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') return;
  const origWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);
  if (origWriteText.__ajWrapped) return;
  const wrapped = function (text) {
    if (typeof text === 'string' && /#code=[A-Z0-9]{4,6}\b/i.test(text) && !/[&#]theme=/i.test(text)) {
      text = `${text}&theme=${encodeURIComponent(currentTheme)}&cards=${encodeURIComponent(currentCardTheme)}`;
    }
    return origWriteText(text);
  };
  wrapped.__ajWrapped = true;
  try {
    navigator.clipboard.writeText = wrapped;
  } catch {}
}

installInviteLinkThemeWrapper();

window.__ajGetTheme = () => ({
  ajTheme: currentTheme,
  ajCardTheme: currentCardTheme,
});

window.__ajOnCreatorTheme = (remoteTheme, remoteCards, isExplicitChange) => {
  const nextTheme = remoteTheme && THEMES.some((t) => t.id === remoteTheme) ? remoteTheme : null;
  const nextCards = remoteCards === 'dark' || remoteCards === 'light' ? remoteCards : null;
  if (!nextTheme && !nextCards) return;

  const { code } = parseHashRoomAndTheme();
  const roomCode = (window.__ajPeer && window.__ajPeer.roomCode) || code || 'room';
  const sig = `${roomCode}:${nextTheme || currentTheme}:${nextCards || currentCardTheme}`;
  if (!isExplicitChange && appliedCreatorSyncKey === sig) return;
  appliedCreatorSyncKey = sig;

  let changed = false;
  if (nextTheme && nextTheme !== currentTheme) {
    currentTheme = nextTheme;
    document.documentElement.dataset.ajTheme = nextTheme;
    localStorage.setItem(THEME_KEY, nextTheme);
    changed = true;
  }
  if (nextCards && nextCards !== currentCardTheme) {
    currentCardTheme = nextCards;
    document.documentElement.dataset.ajCards = nextCards;
    localStorage.setItem(CARD_THEME_KEY, nextCards);
    changed = true;
  }
  if (changed) {
    applyCssPalette(getInterpolatedPalette(performance.now() * 0.001));
    syncControlsState();
  }
};

const audio = createAudioEngine();

let toastTimer = null;
let forceLandscape = false;
let openMenu = null; // 'theme' | 'audio' | 'scores' | null
let hoverScoresOpen = false;
let hoverCloseTimer = null;
let sceneApi = null;

const CELEBRATED_SIGNATURES = new Set();
let lastTrickBannerText = '';
let prevPlayedCardCount = 0;
let prevBidChipCount = 0;
let prevWasMyTurn = false;
let prevWasMyBidTurn = false;

const cA = new Color();
const cB = new Color();
const cOut = new Color();
const liveSuits = [new Color(), new Color(), new Color(), new Color()];
const liveAccent = new Color('#34d399');
const liveGlowB = new Color('#fbbf24');

function lerpHex(hexA, hexB, alpha) {
  cA.set(hexA);
  cB.set(hexB);
  cOut.copy(cA).lerp(cB, alpha);
  return `#${cOut.getHexString()}`;
}

function hexToRgba(hex, alpha) {
  cA.set(hex);
  const r = Math.round(cA.r * 255);
  const g = Math.round(cA.g * 255);
  const b = Math.round(cA.b * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getInterpolatedPalette(timeSec) {
  const theme = THEMES.find((t) => t.id === currentTheme) || THEMES[0];
  if (theme.palette) {
    const p = theme.palette;
    p.suits.forEach((hex, idx) => liveSuits[idx].set(hex));
    liveAccent.set(p.accent);
    liveGlowB.set(p.glowB);
    return {
      core: p.core,
      mid: p.mid,
      edge: p.edge,
      glowA: hexToRgba(p.glowA, 0.22),
      glowB: hexToRgba(p.glowB, 0.14),
      rimBorder: hexToRgba(p.accent, 0.28),
      rimInner: hexToRgba(p.glowB, 0.15),
      accent: p.accent,
      accentTint: hexToRgba(p.accent, 0.18),
      accentDeep: hexToRgba(p.core, 0.86),
      glowBHex: p.glowB,
      btnBg: p.btnBg,
      btnHover: p.btnHover,
      pillBg: p.pillBg,
    };
  }

  const total = AURORA_STOPS.length;
  const cyclePos = ((timeSec / 8) % total + total) % total;
  const idxA = Math.floor(cyclePos);
  const idxB = (idxA + 1) % total;
  const frac = cyclePos - idxA;
  const t = frac * frac * (3 - 2 * frac);

  const a = AURORA_STOPS[idxA];
  const b = AURORA_STOPS[idxB];

  for (let i = 0; i < 4; i++) {
    cA.set(a.suits[i]);
    cB.set(b.suits[i]);
    liveSuits[i].copy(cA).lerp(cB, t);
  }
  cA.set(a.accent);
  cB.set(b.accent);
  liveAccent.copy(cA).lerp(cB, t);

  cA.set(a.glowB);
  cB.set(b.glowB);
  liveGlowB.copy(cA).lerp(cB, t);

  const glowAHex = lerpHex(a.glowA, b.glowA, t);
  const glowBHex = `#${liveGlowB.getHexString()}`;
  const accentHex = `#${liveAccent.getHexString()}`;

  return {
    core: lerpHex(a.core, b.core, t),
    mid: lerpHex(a.mid, b.mid, t),
    edge: lerpHex(a.edge, b.edge, t),
    glowA: hexToRgba(glowAHex, 0.24),
    glowB: hexToRgba(glowBHex, 0.16),
    rimBorder: hexToRgba(accentHex, 0.3),
    rimInner: hexToRgba(glowBHex, 0.16),
    accent: accentHex,
    accentTint: hexToRgba(accentHex, 0.18),
    accentDeep: hexToRgba(lerpHex(a.core, b.core, t), 0.86),
    glowBHex,
    btnBg: lerpHex(a.btnBg, b.btnBg, t),
    btnHover: lerpHex(a.btnHover, b.btnHover, t),
    pillBg: lerpHex(a.pillBg, b.pillBg, t),
  };
}

function applyCssPalette(pal) {
  const s = document.documentElement.style;
  s.setProperty('--aj-felt-core', pal.core);
  s.setProperty('--aj-felt-mid', pal.mid);
  s.setProperty('--aj-felt-edge', pal.edge);
  s.setProperty('--aj-glow-a', pal.glowA);
  s.setProperty('--aj-glow-b', pal.glowB);
  s.setProperty('--aj-rim-border', pal.rimBorder);
  s.setProperty('--aj-rim-inner', pal.rimInner);
  s.setProperty('--aj-accent', pal.accent);
  s.setProperty('--aj-accent-tint', pal.accentTint);
  s.setProperty('--aj-accent-deep', pal.accentDeep);
  s.setProperty('--aj-glow-b-hex', pal.glowBHex);
  s.setProperty('--aj-btn-bg', pal.btnBg);
  s.setProperty('--aj-btn-hover', pal.btnHover);
  s.setProperty('--aj-pill-bg', pal.pillBg);
}

function isTouchOrSmallScreen() {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    Math.min(window.innerWidth, window.innerHeight) <= 900
  );
}

function isCurrentlyLandscape() {
  return forceLandscape || window.innerWidth > window.innerHeight;
}

function isFullscreenActive() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function showToast(message) {
  let toast = document.querySelector('.aj-toast');
  if (toast) toast.remove();
  toast = document.createElement('div');
  toast.className = 'aj-toast';
  toast.setAttribute('role', 'status');

  const text = document.createElement('span');
  text.textContent = message;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Dismiss');
  closeBtn.textContent = '✕';
  closeBtn.addEventListener('click', () => toast.remove());

  toast.append(text, closeBtn);
  (document.querySelector('.felt-table-surface') || document.body).appendChild(toast);

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (toast.isConnected) toast.remove();
  }, 4500);
}

function setForceLandscape(active) {
  forceLandscape = active;
  document.documentElement.classList.toggle('aj-force-landscape', active);
  syncControlsState();
  if (sceneApi) sceneApi.resize();
}

async function toggleLandscapeOrFullscreen() {
  const onMobile = isTouchOrSmallScreen();

  if (forceLandscape) {
    setForceLandscape(false);
    try {
      if (screen.orientation && typeof screen.orientation.unlock === 'function') {
        screen.orientation.unlock();
      }
    } catch {}
    if (isFullscreenActive() && document.exitFullscreen) {
      try { await document.exitFullscreen(); } catch {}
    }
    return;
  }

  if (isFullscreenActive()) {
    try {
      if (screen.orientation && typeof screen.orientation.unlock === 'function') {
        screen.orientation.unlock();
      }
    } catch {}
    if (document.exitFullscreen) {
      try { await document.exitFullscreen(); } catch {}
    }
    syncControlsState();
    return;
  }

  const root = document.documentElement;
  if (root.requestFullscreen) {
    try { await root.requestFullscreen({ navigationUI: 'hide' }); } catch {}
  } else if (root.webkitRequestFullscreen) {
    try { root.webkitRequestFullscreen(); } catch {}
  }

  if (onMobile && window.innerWidth <= window.innerHeight) {
    let locked = false;
    try {
      if (screen.orientation && typeof screen.orientation.lock === 'function') {
        await screen.orientation.lock('landscape');
        locked = true;
      }
    } catch {
      locked = false;
    }

    setTimeout(() => {
      if (!locked && window.innerWidth < window.innerHeight) {
        setForceLandscape(true);
        showToast('Landscape view enabled — tap Portrait to return');
      } else {
        syncControlsState();
        if (sceneApi) sceneApi.resize();
      }
    }, 160);
  } else {
    syncControlsState();
  }
}

function broadcastHostThemeIfActive() {
  updateHostHashWithTheme();
  try {
    const peer = window.__ajPeer;
    if (peer && peer.isHost && peer.roomCode && typeof peer.broadcast === 'function') {
      peer.broadcast({ type: 'aj_theme' }).catch(() => {});
    }
  } catch {}
}

function applyTheme(themeId) {
  currentTheme = themeId;
  document.documentElement.dataset.ajTheme = themeId;
  localStorage.setItem(THEME_KEY, themeId);
  openMenu = null;
  applyCssPalette(getInterpolatedPalette(performance.now() * 0.001));
  syncControlsState();
  broadcastHostThemeIfActive();
}

function applyCardTheme(cardTheme) {
  currentCardTheme = cardTheme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.ajCards = currentCardTheme;
  localStorage.setItem(CARD_THEME_KEY, currentCardTheme);
  syncControlsState();
  broadcastHostThemeIfActive();
}

function createSvg(paths) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  paths.forEach((d) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  });
  return svg;
}

function getLocalPlayerName() {
  const nav = document.querySelector('.felt-table-surface > nav');
  if (!nav) return '';
  const nameBadge = nav.querySelector('button[title]:not([title="Click to view rules"]), div[title]');
  if (nameBadge) return (nameBadge.getAttribute('title') || '').trim();
  return (localStorage.getItem('cards_player_name') || '').trim();
}

function collectLiveStandings() {
  const root = document.querySelector('.felt-table-surface');
  if (!root) return { handLabel: '', players: [] };

  const navBtn = root.querySelector('nav button[title="Click to view rules"]');
  const handLabel = navBtn ? (navBtn.textContent || '').replace(/\s+/g, ' ').replace(/ⓘ\s*Rules/i, '').trim() : '';
  const myName = getLocalPlayerName();

  const badges = [...root.querySelectorAll('[data-player-id]')];
  const players = badges.map((el, idx) => {
    const infoCol = el.children[1];
    const nameEl = (infoCol && infoCol.querySelector('span[title]')) || el.querySelector('.flex-col span[title]');
    const fullName = nameEl ? (nameEl.getAttribute('title') || nameEl.textContent || '').trim() : `Player ${idx + 1}`;
    const monoEl = el.querySelector('.font-mono > span:first-child');
    const statText = monoEl ? (monoEl.textContent || '').trim() : '';
    let bidStat = '...';
    let points = 0;

    const m = statText.match(/^(.+?)\s*\|\s*(-?\d+)\s*p/i);
    if (m) {
      bidStat = m[1].trim();
      points = parseInt(m[2], 10) || 0;
    }

    let bidState = 'bidding';
    const tb = bidStat.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (tb) {
      const taken = parseInt(tb[1], 10);
      const bid = parseInt(tb[2], 10);
      bidState = taken === bid ? 'exact' : taken < bid ? 'under' : 'over';
    }

    const isTurn = Boolean(el.querySelector('.animate-ping'));
    const isAi = el.getAttribute('data-is-ai') === 'true';
    const isMe = Boolean(myName && fullName === myName);

    return { fullName, bidStat, bidState, points, isTurn, isAi, isMe, idx };
  });

  players.sort((a, b) => (b.points !== a.points ? b.points - a.points : a.idx - b.idx));
  return { handLabel, players };
}

function renderLiveScores(panel) {
  const { handLabel, players } = collectLiveStandings();
  panel.replaceChildren();

  const header = document.createElement('div');
  header.className = 'aj-score-header';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'aj-score-title-wrap';
  const title = document.createElement('span');
  title.className = 'aj-score-title';
  title.textContent = 'Live Standings';
  titleWrap.appendChild(title);
  if (handLabel) {
    const roundBadge = document.createElement('span');
    roundBadge.className = 'aj-score-round';
    roundBadge.textContent = handLabel;
    titleWrap.appendChild(roundBadge);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'aj-score-close';
  closeBtn.setAttribute('aria-label', 'Close scoreboard');
  closeBtn.textContent = '✕';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openMenu = null;
    hoverScoresOpen = false;
    syncControlsState();
  });

  header.append(titleWrap, closeBtn);
  panel.appendChild(header);

  const list = document.createElement('div');
  list.className = 'aj-score-list';

  players.forEach((p, rankIdx) => {
    const row = document.createElement('div');
    row.className = `aj-score-row${p.isMe ? ' is-me' : ''}${p.isTurn ? ' is-turn' : ''}`;

    const left = document.createElement('div');
    left.className = 'aj-score-left';

    const rank = document.createElement('span');
    rank.className = `aj-score-rank rank-${rankIdx + 1}`;
    rank.textContent = `${rankIdx + 1}`;

    const name = document.createElement('span');
    name.className = 'aj-score-name';
    name.textContent = p.fullName;

    left.append(rank, name);

    if (p.isMe) {
      const meTag = document.createElement('span');
      meTag.className = 'aj-score-tag';
      meTag.textContent = 'You';
      left.appendChild(meTag);
    } else if (p.isAi) {
      const aiTag = document.createElement('span');
      aiTag.className = 'aj-score-tag is-ai';
      aiTag.textContent = 'AI';
      left.appendChild(aiTag);
    }

    const right = document.createElement('div');
    right.className = 'aj-score-right';

    const bidPill = document.createElement('span');
    bidPill.className = `aj-score-bid is-${p.bidState}`;
    if (p.bidState === 'under') {
      const tb = p.bidStat.match(/^(\d+)\s*\/\s*(\d+)$/);
      const leftTricks = tb ? parseInt(tb[2], 10) - parseInt(tb[1], 10) : 0;
      bidPill.textContent = `${p.bidStat} · ${leftTricks} left`;
    } else if (p.bidState === 'exact') {
      bidPill.textContent = `${p.bidStat} ✓`;
    } else if (p.bidState === 'over') {
      const tb = p.bidStat.match(/^(\d+)\s*\/\s*(\d+)$/);
      const over = tb ? parseInt(tb[1], 10) - parseInt(tb[2], 10) : 0;
      bidPill.textContent = `${p.bidStat} (+${over})`;
    } else {
      bidPill.textContent = p.bidStat;
    }
    bidPill.title = 'Tricks Made / Bid (Current Hand)';

    const pts = document.createElement('span');
    pts.className = 'aj-score-pts';
    pts.textContent = `${p.points} pts`;

    right.append(bidPill, pts);
    row.append(left, right);
    list.appendChild(row);
  });

  panel.appendChild(list);

  const footer = document.createElement('div');
  footer.className = 'aj-score-footer';
  footer.textContent = 'Exact bid = 10 × bid (0 or 1 = 10) · Miss = 0';
  panel.appendChild(footer);
}

function syncControlsState() {
  const wrap = document.querySelector('.aj-ui-controls');
  if (!wrap) return;

  const orientBtn = wrap.querySelector('[data-aj-action="landscape"]');
  if (orientBtn) {
    const mobile = isTouchOrSmallScreen();
    const active =
      forceLandscape ||
      (mobile && isCurrentlyLandscape() && isFullscreenActive()) ||
      (!mobile && isFullscreenActive());
    orientBtn.classList.toggle('is-active', active);

    const labelEl = orientBtn.querySelector('.aj-btn-label');
    if (labelEl) {
      if (mobile) {
        labelEl.textContent =
          forceLandscape || (isCurrentlyLandscape() && isFullscreenActive())
            ? 'Portrait'
            : 'Landscape';
      } else {
        labelEl.textContent = isFullscreenActive() ? 'Exit Full' : 'Fullscreen';
      }
    }
    orientBtn.title = mobile ? 'Toggle Landscape / Fullscreen Table' : 'Toggle Fullscreen Table';
  }

  const audioBtn = wrap.querySelector('[data-aj-action="audio"]');
  if (audioBtn) {
    const anyOn = audio.isMusicEnabled() || audio.isSfxEnabled();
    audioBtn.classList.toggle('is-active', anyOn);
  }

  const scoreWrap = wrap.querySelector('.aj-score-wrap');
  const scoreBtn = wrap.querySelector('[data-aj-action="scores"]');
  const scorePanel = wrap.querySelector('.aj-score-panel');
  const hasActiveGame = document.querySelectorAll('.felt-table-surface [data-player-id]').length > 0;
  if (scoreWrap) {
    scoreWrap.style.display = hasActiveGame ? 'inline-flex' : 'none';
    if (!hasActiveGame && openMenu === 'scores') {
      openMenu = null;
      hoverScoresOpen = false;
    }
  }
  const scoresVisible = hasActiveGame && (openMenu === 'scores' || hoverScoresOpen);
  if (scoreBtn) {
    scoreBtn.classList.toggle('is-active', scoresVisible);
    scoreBtn.setAttribute('aria-expanded', scoresVisible ? 'true' : 'false');
  }
  if (scorePanel) {
    scorePanel.classList.toggle('is-open', scoresVisible);
    if (scoresVisible) renderLiveScores(scorePanel);
  }

  const themeMenu = wrap.querySelector('.aj-theme-menu');
  if (themeMenu) {
    themeMenu.classList.toggle('is-open', openMenu === 'theme');
    themeMenu.querySelectorAll('.aj-theme-option[data-theme-id]').forEach((opt) => {
      opt.classList.toggle('is-selected', opt.dataset.themeId === currentTheme);
    });
    themeMenu.querySelectorAll('.aj-card-mode-btn').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.cardTheme === currentCardTheme);
    });
  }

  const audioMenu = wrap.querySelector('.aj-audio-menu');
  if (audioMenu) {
    audioMenu.classList.toggle('is-open', openMenu === 'audio');
    const mToggle = audioMenu.querySelector('[data-audio-toggle="music"]');
    const sToggle = audioMenu.querySelector('[data-audio-toggle="sfx"]');
    if (mToggle) {
      mToggle.classList.toggle('is-selected', audio.isMusicEnabled());
      mToggle.lastElementChild.textContent = audio.isMusicEnabled() ? 'ON' : 'OFF';
    }
    if (sToggle) {
      sToggle.classList.toggle('is-selected', audio.isSfxEnabled());
      sToggle.lastElementChild.textContent = audio.isSfxEnabled() ? 'ON' : 'OFF';
    }
  }

  syncNetworkStatusUi(wrap);
}

function syncNetworkStatusUi(wrap) {
  const root = document.querySelector('.felt-table-surface');
  const netBtn = wrap.querySelector('[data-aj-action="reconnect"]');
  const mode = (root && root.getAttribute('data-network-mode')) || 'unknown';
  const peers = parseInt((root && root.getAttribute('data-peer-count')) || '0', 10) || 0;
  const inRoom = Boolean(
    (window.__ajPeer && window.__ajPeer.roomCode) || parseHashRoomAndTheme().code,
  );
  const humanSeats = root
    ? [...root.querySelectorAll('[data-player-id]')].filter((el) => el.getAttribute('data-is-ai') !== 'true')
    : [];
  const isHost = Boolean(window.__ajPeer && window.__ajPeer.isHost);
  const hasRemoteHumans = !isHost || humanSeats.length > 1 || peers > 0;

  if (netBtn) {
    netBtn.style.display = inRoom ? 'inline-flex' : 'none';
    netBtn.classList.remove('is-p2p', 'is-relay', 'is-warn', 'is-offline');
    const dotEl = netBtn.querySelector('.aj-net-dot');
    const lblEl = netBtn.querySelector('.aj-btn-label');
    if (mode === 'p2p') {
      netBtn.classList.add('is-p2p');
      netBtn.title = `Direct P2P connected (${peers} peer${peers === 1 ? '' : 's'}) · Tap to re-sync`;
      if (lblEl) lblEl.textContent = peers > 0 ? `P2P (${peers})` : 'P2P';
    } else if (mode === 'relay') {
      netBtn.classList.add('is-relay');
      netBtn.title = 'Connected via MQTT relay · Tap to reconnect P2P';
      if (lblEl) lblEl.textContent = 'Relay';
    } else if (mode === 'connecting') {
      netBtn.classList.add('is-warn');
      netBtn.title = 'Connecting to table... Tap to retry';
      if (lblEl) lblEl.textContent = 'Syncing';
    } else if (mode === 'disconnected') {
      netBtn.classList.add('is-offline');
      netBtn.title = 'Disconnected — Tap to Reconnect';
      if (lblEl) lblEl.textContent = 'Reconnect';
    } else {
      netBtn.classList.add('is-relay');
      netBtn.title = 'Tap to re-sync connection';
      if (lblEl) lblEl.textContent = 'Sync';
    }
    if (dotEl) dotEl.setAttribute('data-mode', mode);
  }

  let banner = document.querySelector('.aj-reconnect-banner');
  const showOfflineBanner = inRoom && hasRemoteHumans && mode === 'disconnected';
  if (showOfflineBanner) {
    if (!banner) {
      banner = document.createElement('button');
      banner.type = 'button';
      banner.className = 'aj-reconnect-banner';
      banner.textContent = '⚠ Connection lost — Tap to Reconnect';
      banner.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof window.__ajForceReconnect === 'function') {
          window.__ajForceReconnect();
          showToast('Reconnecting to table...');
        }
      });
      (root || document.body).appendChild(banner);
    }
  } else if (banner) {
    banner.remove();
  }
}

function buildControls() {
  const wrap = document.createElement('div');
  wrap.className = 'aj-ui-controls';

  // Live Connection / Reconnect Button (shown when in a room)
  const netBtn = document.createElement('button');
  netBtn.type = 'button';
  netBtn.className = 'aj-btn aj-net-btn';
  netBtn.dataset.ajAction = 'reconnect';
  netBtn.style.display = 'none';
  netBtn.setAttribute('aria-label', 'Connection status and reconnect');
  const netDot = document.createElement('span');
  netDot.className = 'aj-net-dot';
  const netLabel = document.createElement('span');
  netLabel.className = 'aj-btn-label';
  netLabel.textContent = 'Sync';
  netBtn.append(netDot, netLabel);
  netBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.unlock();
    if (typeof window.__ajForceReconnect === 'function') {
      window.__ajForceReconnect();
      showToast('Reconnecting & syncing table state...');
    }
  });

  // Live Scoreboard Button (Hover on desktop/laptop, Toggle on mobile)
  const scoreWrap = document.createElement('div');
  scoreWrap.className = 'aj-score-wrap';
  scoreWrap.style.display = 'none';

  const scoreBtn = document.createElement('button');
  scoreBtn.type = 'button';
  scoreBtn.className = 'aj-btn';
  scoreBtn.dataset.ajAction = 'scores';
  scoreBtn.title = 'Hover or tap to view current scores';
  scoreBtn.setAttribute('aria-label', 'View current scores');
  scoreBtn.setAttribute('aria-expanded', 'false');
  const scoreIcon = createSvg([
    'M6 9H4.5a2.5 2.5 0 0 1 0-5H6',
    'M18 9h1.5a2.5 2.5 0 0 0 0-5H18',
    'M4 22h16',
    'M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20 7 22',
    'M14 14.66V17c0 .55-.47.98.97 1.21C16.15 18.75 17 20 17 22',
    'M18 2H6v7a6 6 0 0 0 12 0V2Z',
  ]);
  const scoreLabel = document.createElement('span');
  scoreLabel.className = 'aj-btn-label';
  scoreLabel.textContent = 'Scores';
  scoreBtn.append(scoreIcon, scoreLabel);

  const scorePanel = document.createElement('div');
  scorePanel.className = 'aj-score-panel';
  scorePanel.setAttribute('role', 'dialog');
  scorePanel.setAttribute('aria-label', 'Live Standings');
  scorePanel.addEventListener('click', (e) => e.stopPropagation());

  const supportsHover = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  scoreWrap.addEventListener('mouseenter', () => {
    if (!supportsHover()) return;
    clearTimeout(hoverCloseTimer);
    hoverScoresOpen = true;
    syncControlsState();
  });

  scoreWrap.addEventListener('mouseleave', () => {
    if (!supportsHover()) return;
    clearTimeout(hoverCloseTimer);
    hoverCloseTimer = setTimeout(() => {
      hoverScoresOpen = false;
      syncControlsState();
    }, 140);
  });

  scoreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.unlock();
    hoverScoresOpen = false;
    openMenu = openMenu === 'scores' ? null : 'scores';
    syncControlsState();
  });

  scoreWrap.append(scoreBtn, scorePanel);

  // Theme Picker Button
  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'aj-btn';
  themeBtn.title = 'Table background & card faces';
  themeBtn.setAttribute('aria-label', 'Change table theme and card faces');
  const dot = document.createElement('span');
  dot.className = 'aj-theme-dot';
  const themeLabel = document.createElement('span');
  themeLabel.className = 'aj-btn-label';
  themeLabel.textContent = 'Colors';
  themeBtn.append(dot, themeLabel);

  const themeMenu = document.createElement('div');
  themeMenu.className = 'aj-theme-menu';
  themeMenu.setAttribute('role', 'menu');

  const tableHeading = document.createElement('div');
  tableHeading.className = 'aj-menu-heading';
  tableHeading.textContent = 'Table Theme';
  themeMenu.appendChild(tableHeading);

  THEMES.forEach((theme) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'aj-theme-option';
    item.dataset.themeId = theme.id;
    const nameSpan = document.createElement('span');
    nameSpan.textContent = theme.name;
    const swatch = document.createElement('span');
    swatch.className = 'aj-swatch';
    swatch.style.background = theme.swatch;
    item.append(nameSpan, swatch);
    item.addEventListener('click', (e) => {
      e.stopPropagation();
      audio.unlock();
      applyTheme(theme.id);
    });
    themeMenu.appendChild(item);
  });

  const cardDivider = document.createElement('div');
  cardDivider.className = 'aj-menu-divider';
  themeMenu.appendChild(cardDivider);

  const cardHeading = document.createElement('div');
  cardHeading.className = 'aj-menu-heading';
  cardHeading.textContent = 'Card Faces';
  themeMenu.appendChild(cardHeading);

  const cardRow = document.createElement('div');
  cardRow.className = 'aj-card-mode-row';

  [
    { id: 'light', label: 'White', title: 'White cards · Red ♥♦ · Black ♠♣' },
    { id: 'dark', label: 'Dark', title: 'Black cards · Blue ♥♦ · Silver-White ♠♣' },
  ].forEach((mode) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'aj-card-mode-btn';
    btn.dataset.cardTheme = mode.id;
    btn.title = mode.title;

    const preview = document.createElement('span');
    preview.className = `aj-card-mini aj-card-mini-${mode.id}`;
    preview.innerHTML = '<span>♥</span><span>♠</span>';

    const txt = document.createElement('span');
    txt.textContent = mode.label;

    btn.append(preview, txt);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      audio.unlock();
      applyCardTheme(mode.id);
    });
    cardRow.appendChild(btn);
  });

  themeMenu.appendChild(cardRow);

  themeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.unlock();
    openMenu = openMenu === 'theme' ? null : 'theme';
    syncControlsState();
  });

  // Audio Controls Button + Menu
  const audioBtn = document.createElement('button');
  audioBtn.type = 'button';
  audioBtn.className = 'aj-btn';
  audioBtn.dataset.ajAction = 'audio';
  audioBtn.title = 'Music & Sound Effects';
  audioBtn.setAttribute('aria-label', 'Music and Sound Effects');
  const audioIcon = createSvg([
    'M11 5L6 9H2v6h4l5 4V5z',
    'M15.54 8.46a5 5 0 0 1 0 7.07',
    'M19.07 4.93a10 10 0 0 1 0 14.14',
  ]);
  const audioLabel = document.createElement('span');
  audioLabel.className = 'aj-btn-label';
  audioLabel.textContent = 'Audio';
  audioBtn.append(audioIcon, audioLabel);

  const audioMenu = document.createElement('div');
  audioMenu.className = 'aj-audio-menu';
  audioMenu.setAttribute('role', 'menu');

  const musicOpt = document.createElement('button');
  musicOpt.type = 'button';
  musicOpt.className = 'aj-theme-option';
  musicOpt.dataset.audioToggle = 'music';
  musicOpt.innerHTML = '<span>Relaxing Music</span><span class="aj-pill-state">ON</span>';
  musicOpt.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.unlock();
    audio.setMusicEnabled(!audio.isMusicEnabled());
    syncControlsState();
  });

  const sfxOpt = document.createElement('button');
  sfxOpt.type = 'button';
  sfxOpt.className = 'aj-theme-option';
  sfxOpt.dataset.audioToggle = 'sfx';
  sfxOpt.innerHTML = '<span>Card &amp; Win SFX</span><span class="aj-pill-state">ON</span>';
  sfxOpt.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.unlock();
    const next = !audio.isSfxEnabled();
    audio.setSfxEnabled(next);
    if (next) audio.playBid();
    syncControlsState();
  });

  audioMenu.append(musicOpt, sfxOpt);

  audioBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.unlock();
    openMenu = openMenu === 'audio' ? null : 'audio';
    syncControlsState();
  });

  // Landscape / Fullscreen Button
  const landscapeBtn = document.createElement('button');
  landscapeBtn.type = 'button';
  landscapeBtn.className = 'aj-btn';
  landscapeBtn.dataset.ajAction = 'landscape';
  landscapeBtn.setAttribute('aria-label', 'Toggle landscape or fullscreen view');
  const icon = createSvg([
    'M4 8V6a2 2 0 0 1 2-2h2M4 16v2a2 2 0 0 0 2 2h2m8-16h2a2 2 0 0 1 2 2v2m-4 12h2a2 2 0 0 0 2-2v-2',
  ]);
  const lLabel = document.createElement('span');
  lLabel.className = 'aj-btn-label';
  lLabel.textContent = isTouchOrSmallScreen() ? 'Landscape' : 'Fullscreen';
  landscapeBtn.append(icon, lLabel);
  landscapeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.unlock();
    openMenu = null;
    toggleLandscapeOrFullscreen();
  });

  wrap.append(netBtn, scoreWrap, themeBtn, audioBtn, landscapeBtn, themeMenu, audioMenu);
  return wrap;
}

function injectIntoNavbar() {
  const nav = document.querySelector('.felt-table-surface > nav');
  if (!nav) return;
  const rightGroup = nav.lastElementChild;
  if (!rightGroup || rightGroup.querySelector('.aj-ui-controls')) return;
  rightGroup.appendChild(buildControls());
  syncControlsState();
}

/* ==========================================================================
   Lobby: Replace redundant 1-item Table Selector with Meaningful Game Info
   ========================================================================== */
function enhanceLobbyCreateCard() {
  const lobbyMain = document.querySelector('.felt-table-surface > main:not(.overflow-hidden)');
  if (!lobbyMain) return;

  const gameGrid = lobbyMain.querySelector('.grid.grid-cols-2');
  if (!gameGrid || gameGrid.dataset.ajReplaced === '1') return;

  gameGrid.classList.add('aj-hidden-selector');
  gameGrid.dataset.ajReplaced = '1';

  const infoBox = document.createElement('div');
  infoBox.className = 'aj-lobby-info';

  const items = [
    { icon: '♠', label: 'Bid Scoring', value: '10 pts × bid (0 or 1 = 10, miss = 0)' },
    { icon: '↻', label: 'Round Flow', value: '⌊52 ÷ Players⌋ down to 1 card' },
    { icon: '⊘', label: 'Hook Rule', value: 'Last bid cannot equal cards' },
    { icon: '★', label: 'Cut Suit', value: 'Ace toast reveals cut suit (number hidden)' },
  ];

  items.forEach((item) => {
    const tile = document.createElement('div');
    tile.className = 'aj-info-tile';

    const head = document.createElement('div');
    head.className = 'aj-info-head';
    const ico = document.createElement('span');
    ico.className = 'aj-info-icon';
    ico.textContent = item.icon;
    const lbl = document.createElement('span');
    lbl.className = 'aj-info-label';
    lbl.textContent = item.label;
    head.append(ico, lbl);

    const val = document.createElement('div');
    val.className = 'aj-info-val';
    val.textContent = item.value;

    tile.append(head, val);
    infoBox.appendChild(tile);
  });

  gameGrid.after(infoBox);
}

/* ==========================================================================
   Three.js Ambient 3D Tabletop + Color-Synced Card Logos & Celebrations
   ========================================================================== */
function makeWhiteSuitTexture(symbol) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 58);
  grad.addColorStop(0, 'rgba(255,255,255,0.28)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.08)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = 'bold 76px Georgia, "Segoe UI Symbol", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 14;
  ctx.fillText(symbol, 64, 68);

  const tex = new CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function makeGlowDotTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function initThreeScene() {
  const container = document.querySelector('.felt-table-surface');
  if (!container || container.querySelector('.aj-three-canvas')) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) return;

  let renderer;
  try {
    renderer = new WebGLRenderer({
      alpha: true,
      antialias: !isTouchOrSmallScreen(),
      powerPreference: 'low-power',
    });
  } catch {
    return;
  }

  const canvas = renderer.domElement;
  canvas.className = 'aj-three-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.prepend(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(48, 1, 0.1, 100);
  camera.position.z = 12;

  const isMobile = isTouchOrSmallScreen();
  applyCssPalette(getInterpolatedPalette(0));

  const suitGroup = new Group();
  scene.add(suitGroup);

  const suits = ['♠', '♥', '♦', '♣'];
  const suitTextures = suits.map((s) => makeWhiteSuitTexture(s));
  const suitGeo = new PlaneGeometry(1.18, 1.18);
  const suitCount = isMobile ? 12 : 20;
  const suitMeshes = [];

  for (let i = 0; i < suitCount; i++) {
    const suitIdx = i % suits.length;
    const mat = new MeshBasicMaterial({
      map: suitTextures[suitIdx],
      color: liveSuits[suitIdx].clone(),
      transparent: true,
      opacity: isMobile ? 0.18 : 0.22,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
    });
    const mesh = new Mesh(suitGeo, mat);
    mesh.position.set(
      (Math.random() - 0.5) * 18,
      (Math.random() - 0.5) * 11,
      -2 - Math.random() * 8,
    );
    const scale = 0.58 + Math.random() * 0.78;
    mesh.scale.setScalar(scale);
    mesh.userData = {
      baseX: mesh.position.x,
      baseY: mesh.position.y,
      speed: 0.22 + Math.random() * 0.32,
      phase: Math.random() * Math.PI * 2,
      spinY: (Math.random() - 0.5) * 0.48,
      spinZ: (Math.random() - 0.5) * 0.22,
      suitIndex: suitIdx,
    };
    suitGroup.add(mesh);
    suitMeshes.push(mesh);
  }

  const dotTex = makeGlowDotTexture();
  const starCount = isMobile ? 36 : 70;
  const starPositions = new Float32Array(starCount * 3);
  const starSpeeds = new Float32Array(starCount);
  for (let i = 0; i < starCount; i++) {
    starPositions[i * 3] = (Math.random() - 0.5) * 20;
    starPositions[i * 3 + 1] = (Math.random() - 0.5) * 12;
    starPositions[i * 3 + 2] = -1 - Math.random() * 9;
    starSpeeds[i] = 0.14 + Math.random() * 0.34;
  }
  const starGeo = new BufferGeometry();
  starGeo.setAttribute('position', new Float32BufferAttribute(starPositions, 3));
  const starMat = new PointsMaterial({
    size: isMobile ? 0.18 : 0.22,
    map: dotTex,
    color: liveGlowB.clone(),
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const stars = new Points(starGeo, starMat);
  scene.add(stars);

  const confettiList = [];
  const confettiGeo = new PlaneGeometry(0.24, 0.13);

  function spawnCelebration(intensity = 'round') {
    const palette =
      intensity === 'grand'
        ? ['#fbbf24', '#fde047', '#34d399', '#38bdf8', '#fb7185', '#ffffff']
        : [
            `#${liveSuits[0].getHexString()}`,
            `#${liveSuits[1].getHexString()}`,
            `#${liveSuits[2].getHexString()}`,
            '#ffffff',
          ];

    const count =
      intensity === 'grand'
        ? isMobile
          ? 70
          : 130
        : intensity === 'trick'
          ? isMobile
            ? 18
            : 28
          : isMobile
            ? 42
            : 75;

    const originY = intensity === 'trick' ? 0.4 : -0.6;
    const spreadX = intensity === 'grand' ? 10 : 6;

    for (let i = 0; i < count; i++) {
      const mat = new MeshBasicMaterial({
        color: new Color(palette[i % palette.length]),
        transparent: true,
        opacity: 0.96,
        side: DoubleSide,
        depthWrite: false,
      });
      const mesh = new Mesh(confettiGeo, mat);
      const scale = intensity === 'trick' ? 0.65 + Math.random() * 0.5 : 0.8 + Math.random() * 1.1;
      mesh.scale.setScalar(scale);
      mesh.position.set(
        (Math.random() - 0.5) * spreadX,
        originY + (Math.random() - 0.5) * 1.6,
        2 + Math.random() * 3,
      );
      const angle = Math.random() * Math.PI * 2;
      const speed =
        intensity === 'grand'
          ? 3.2 + Math.random() * 5.2
          : intensity === 'trick'
            ? 1.8 + Math.random() * 2.4
            : 2.6 + Math.random() * 4.0;

      mesh.userData = {
        vx: Math.cos(angle) * speed * (intensity === 'grand' ? 1.1 : 0.85),
        vy: Math.abs(Math.sin(angle)) * speed + (intensity === 'trick' ? 1.4 : 2.6),
        vz: (Math.random() - 0.5) * 2.2,
        rx: (Math.random() - 0.5) * 9,
        ry: (Math.random() - 0.5) * 9,
        rz: (Math.random() - 0.5) * 9,
        life: 0,
        maxLife:
          intensity === 'grand'
            ? 3.2 + Math.random() * 1.4
            : intensity === 'trick'
              ? 1.2 + Math.random() * 0.5
              : 2.2 + Math.random() * 0.9,
      };
      scene.add(mesh);
      confettiList.push(mesh);
    }
  }

  let pointerX = 0;
  let pointerY = 0;
  if (!isMobile) {
    window.addEventListener(
      'pointermove',
      (e) => {
        pointerX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 0.6;
        pointerY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 0.4;
      },
      { passive: true },
    );
  }

  function resize() {
    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  resize();

  let rafId = null;
  let lastTime = performance.now();
  let lastCssSync = 0;

  function tick(now) {
    if (document.hidden) {
      rafId = null;
      return;
    }
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const t = now * 0.001;

    const pal = getInterpolatedPalette(t);
    if (now - lastCssSync > 50) {
      lastCssSync = now;
      applyCssPalette(pal);
    }
    starMat.color.copy(liveGlowB);

    camera.position.x += (pointerX - camera.position.x) * 0.04;
    camera.position.y += (-pointerY - camera.position.y) * 0.04;
    camera.lookAt(0, 0, 0);

    for (let i = 0; i < suitMeshes.length; i++) {
      const m = suitMeshes[i];
      const d = m.userData;
      m.material.color.copy(liveSuits[d.suitIndex]);
      m.position.y = d.baseY + Math.sin(t * d.speed + d.phase) * 0.55;
      m.position.x = d.baseX + Math.cos(t * d.speed * 0.7 + d.phase) * 0.35;
      m.rotation.y += d.spinY * dt;
      m.rotation.z += d.spinZ * dt;
    }

    const pos = starGeo.attributes.position;
    for (let i = 0; i < starCount; i++) {
      let y = pos.getY(i) + starSpeeds[i] * dt;
      if (y > 6.5) y = -6.5;
      pos.setY(i, y);
    }
    pos.needsUpdate = true;

    for (let i = confettiList.length - 1; i >= 0; i--) {
      const c = confettiList[i];
      const d = c.userData;
      d.life += dt;
      if (d.life >= d.maxLife) {
        scene.remove(c);
        c.material.dispose();
        confettiList.splice(i, 1);
        continue;
      }
      d.vy -= 5.8 * dt;
      d.vx *= 0.992;
      c.position.x += d.vx * dt;
      c.position.y += d.vy * dt;
      c.position.z += d.vz * dt;
      c.rotation.x += d.rx * dt;
      c.rotation.y += d.ry * dt;
      c.rotation.z += d.rz * dt;
      const fadeStart = d.maxLife * 0.65;
      if (d.life > fadeStart) {
        c.material.opacity = Math.max(0, 1 - (d.life - fadeStart) / (d.maxLife - fadeStart));
      }
    }

    renderer.render(scene, camera);
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (!rafId && !document.hidden) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) startLoop();
  });

  window.addEventListener('resize', resize);
  startLoop();

  sceneApi = {
    resize,
    celebrate(intensity) {
      spawnCelebration(intensity);
    },
  };
}

/* ==========================================================================
   Yet-to-Drop Indicators, Made/Left Progress, Sound Hooks & Celebrations
   ========================================================================== */
function getPlayerSeatsInfo(root) {
  const badges = [...root.querySelectorAll('[data-player-id]')];
  return badges.map((el) => {
    const orderWrap = el.querySelector('.relative');
    const spans = orderWrap ? [...orderWrap.querySelectorAll('span')] : [];
    const orderSpan = spans[spans.length - 1];
    const order = orderSpan ? parseInt((orderSpan.textContent || '').trim(), 10) : NaN;
    const isTurn = Boolean(el.querySelector('.animate-ping'));
    const infoCol = el.children[1];
    const nameRow = infoCol ? infoCol.firstElementChild : null;
    const nameEl = (infoCol && infoCol.querySelector('span[title]')) || el.querySelector('.flex-col span[title]');
    const fullName = nameEl ? (nameEl.getAttribute('title') || nameEl.textContent || '').trim() : '';
    const shortName = nameEl ? (nameEl.textContent || '').trim() : fullName;
    return { el, orderWrap, orderSpan, nameRow, order, isTurn, fullName, shortName };
  });
}

function updateLastSeatDistinction(seats, isBidding) {
  const validOrders = seats.map((s) => s.order).filter((n) => !Number.isNaN(n));
  const lastOrder = validOrders.length >= 2 ? Math.max(...validOrders) : -1;

  seats.forEach((s) => {
    const isLast = lastOrder >= 2 && s.order === lastOrder;
    s.el.classList.toggle('aj-seat-last', isLast);
    if (s.orderSpan) {
      s.orderSpan.classList.toggle('aj-order-last', isLast);
      if (isLast) {
        s.orderSpan.title = isBidding ? 'Bids LAST (Dealer · Hook Rule)' : 'Plays LAST on this trick';
      }
    }
    if (s.nameRow) {
      let badge = s.nameRow.querySelector('.aj-last-pill');
      if (isLast) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'aj-last-pill';
          s.nameRow.appendChild(badge);
        }
        badge.textContent = isBidding ? 'LAST·D' : 'LAST';
        badge.title = isBidding ? 'Dealer — Bids Last (Hook Rule)' : 'Drops Last in this trick';
      } else if (badge) {
        badge.remove();
      }
    }
  });
}

function updateTurnAndYetToDrop(root) {
  const arena = root.querySelector('main.overflow-hidden > div:nth-child(2)');
  if (!arena) return;

  const seats = getPlayerSeatsInfo(root);
  const activeSeat = seats.find((s) => s.isTurn);

  const isBidding = Boolean(arena.textContent && arena.textContent.includes('Round — Bidding'));
  updateLastSeatDistinction(seats, isBidding);
  const slots = [...arena.querySelectorAll('.trick-slot')];

  if (isBidding || slots.length === 0) {
    seats.forEach((s) => {
      s.el.classList.remove('aj-seat-played', 'aj-seat-dropping', 'aj-seat-pending');
    });
    const oldBar = arena.querySelector('.aj-yet-to-drop-bar');
    if (oldBar) oldBar.remove();

    if (isBidding && activeSeat) {
      const waitP = arena.querySelector('p.animate-pulse');
      if (waitP && waitP.textContent && waitP.textContent.includes('Waiting for')) {
        waitP.textContent = `Waiting for ${activeSeat.shortName} to place a bid...`;
      }
    }

    const bidChips = arena.querySelectorAll('.rounded-full .font-mono.font-black').length;
    if (bidChips > prevBidChipCount) {
      audio.playBid();
    }
    prevBidChipCount = bidChips;

    const isMyBidTurn = Boolean(arena.textContent && arena.textContent.includes('Select your bid:'));
    if (isMyBidTurn && !prevWasMyBidTurn) {
      audio.playTurnChime();
    }
    prevWasMyBidTurn = isMyBidTurn;
    prevPlayedCardCount = 0;
    return;
  }

  prevBidChipCount = 0;
  prevWasMyBidTurn = false;

  const isGatheringOrFlying = slots.some(
    (s) => s.classList.contains('is-gathering') || s.classList.contains('is-flying'),
  );
  const playedSlots = slots.filter((s) => !s.querySelector('.trick-slot-empty'));
  const playedCount = playedSlots.length;

  if (!isGatheringOrFlying && playedCount > prevPlayedCardCount) {
    audio.playCard();
  }
  prevPlayedCardCount = isGatheringOrFlying ? 0 : playedCount;

  const isMyPlayTurn = Boolean(
    arena.textContent && arena.textContent.includes('Your Turn — Play a Card'),
  );
  if (isMyPlayTurn && !prevWasMyTurn) {
    audio.playTurnChime();
  }
  prevWasMyTurn = isMyPlayTurn;

  if (isGatheringOrFlying) {
    const oldBar = arena.querySelector('.aj-yet-to-drop-bar');
    if (oldBar) oldBar.remove();
    return;
  }

  const orderedSeats = [...seats]
    .filter((s) => !Number.isNaN(s.order))
    .sort((a, b) => a.order - b.order);

  slots.forEach((slot, idx) => {
    const emptyBox = slot.querySelector('.trick-slot-empty');
    const meta = slot.querySelector('.trick-slot-meta');
    if (!emptyBox || !meta) return;

    const expectedSeat = orderedSeats.find((s) => s.order === idx + 1);
    const isNextUp = idx === playedCount;
    const isLastSlot = idx === orderedSeats.length - 1;
    emptyBox.classList.toggle('aj-slot-next', isNextUp);
    emptyBox.classList.toggle('aj-slot-last', isLastSlot);
    meta.classList.add('aj-slot-expected-name');
    meta.classList.toggle('is-next', isNextUp);
    meta.classList.toggle('is-last', isLastSlot);

    if (expectedSeat) {
      meta.textContent = isNextUp
        ? `▸ ${expectedSeat.shortName}`
        : isLastSlot
          ? `${expectedSeat.shortName} ·L`
          : expectedSeat.shortName;
    }
  });

  const yetToDropNames = [];
  orderedSeats.forEach((s) => {
    s.el.classList.remove('aj-seat-played', 'aj-seat-dropping', 'aj-seat-pending');
    if (s.order <= playedCount) {
      s.el.classList.add('aj-seat-played');
    } else if (s.order === playedCount + 1) {
      s.el.classList.add('aj-seat-dropping');
      yetToDropNames.push({ name: s.shortName, current: true, last: s.order === orderedSeats.length });
    } else {
      s.el.classList.add('aj-seat-pending');
      yetToDropNames.push({ name: s.shortName, current: false, last: s.order === orderedSeats.length });
    }
  });

  let bar = arena.querySelector('.aj-yet-to-drop-bar');
  if (yetToDropNames.length > 0 && orderedSeats.length > 0) {
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'aj-yet-to-drop-bar';
      const trickGridWrap = arena.querySelector('[class*="gap-1 sm:gap-2"]');
      if (trickGridWrap) {
        trickGridWrap.after(bar);
      } else {
        arena.appendChild(bar);
      }
    }
    const label = document.createElement('span');
    label.className = 'aj-ytd-label';
    label.textContent = 'Yet to drop:';
    bar.replaceChildren(label);

    yetToDropNames.forEach((p, idx) => {
      const chip = document.createElement('span');
      chip.className = `aj-ytd-chip${p.current ? ' is-current' : ''}${p.last ? ' is-last' : ''}`;
      chip.textContent = p.last && !p.current ? `${p.name} (Last)` : p.name;
      bar.appendChild(chip);
      if (idx < yetToDropNames.length - 1) {
        const sep = document.createElement('span');
        sep.className = 'aj-ytd-sep';
        sep.textContent = '→';
        bar.appendChild(sep);
      }
    });
  } else if (bar) {
    bar.remove();
  }
}

function updateMyBidProgress(root) {
  const footer = root.querySelector('footer');
  if (!footer) return;
  const statsGroup = footer.lastElementChild;
  if (!statsGroup) return;

  const statVals = [...statsGroup.querySelectorAll('.rounded-full .font-bold')];
  if (statVals.length === 0) return;

  const rawStat = (statVals[0].textContent || '').trim();
  let pill = statsGroup.querySelector('.aj-my-progress');

  const tb = rawStat.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (!tb) {
    if (pill) pill.remove();
    return;
  }

  const made = parseInt(tb[1], 10);
  const bid = parseInt(tb[2], 10);
  const left = bid - made;

  if (!pill) {
    pill = document.createElement('div');
    pill.className = 'aj-my-progress';
    const firstStatBox = statVals[0].closest('.rounded-full');
    if (firstStatBox) {
      firstStatBox.after(pill);
    } else {
      statsGroup.prepend(pill);
    }
  }

  pill.classList.remove('is-need', 'is-hit', 'is-over');
  if (left > 0) {
    pill.classList.add('is-need');
    pill.textContent = `Made ${made} · ${left} left`;
    pill.title = `You have made ${made} of ${bid} tricks (${left} more needed)`;
  } else if (left === 0) {
    pill.classList.add('is-hit');
    pill.textContent = `Made ${made} · 0 left ✓`;
    pill.title = `Bid matched (${made}/${bid}) — hold here to win!`;
  } else {
    pill.classList.add('is-over');
    pill.textContent = `Made ${made} · +${Math.abs(left)} over`;
    pill.title = `Over your bid of ${bid} by ${Math.abs(left)}`;
  }
}

function detectAndCelebrateWins(root) {
  const trickBanner = root.querySelector('.trick-slot, [class*="bg-emerald-950/95"]');
  if (trickBanner) {
    const txt = (trickBanner.textContent || '').trim();
    if (/won/i.test(txt) && txt !== lastTrickBannerText) {
      lastTrickBannerText = txt;
      audio.playTrickWin();
      if (sceneApi) sceneApi.celebrate('trick');
    }
  } else {
    lastTrickBannerText = '';
  }

  const headings = root.querySelectorAll('h3, h2, [class*="font-black"]');
  for (const el of headings) {
    const text = (el.textContent || '').trim();
    if (text === 'Round Completed — Scores' || text === 'Final Hand Completed — Scores') {
      const card = el.closest('[class*="rounded-2xl"]') || el.closest('.max-w-md');
      if (!card) continue;
      card.classList.add('aj-celebrate-card', 'aj-round-score-card');

      const rows = card.querySelectorAll('[class*="rounded-xl"][class*="justify-between"]');
      if (rows.length > 0 && !card.dataset.ajWinnersMarked) {
        card.dataset.ajWinnersMarked = '1';
        rows[0].classList.add('aj-round-winner-row');
      }

      const handBadge = card.querySelector('[class*="text-emerald-300"]');
      const sig = `round:${(handBadge && handBadge.textContent) || text}:${rows.length}`;
      if (!CELEBRATED_SIGNATURES.has(sig)) {
        CELEBRATED_SIGNATURES.add(sig);
        audio.playRoundWin();
        if (sceneApi) sceneApi.celebrate('round');
      }
    }

    if (text === 'Game Over') {
      const modal = el.closest('.fixed.inset-0');
      if (!modal) continue;
      const card = modal.querySelector('[class*="rounded-xl"]');
      if (card) card.classList.add('aj-celebrate-grand');

      const sig = `gameover:${(modal.textContent || '').slice(0, 120)}`;
      if (!CELEBRATED_SIGNATURES.has(sig)) {
        CELEBRATED_SIGNATURES.add(sig);
        audio.playGameWin();
        if (sceneApi) {
          sceneApi.celebrate('grand');
          setTimeout(() => sceneApi && sceneApi.celebrate('round'), 650);
          setTimeout(() => sceneApi && sceneApi.celebrate('grand'), 1350);
        }
      }
    }
  }
}

/* ==========================================================================
   Lifecycle & Listeners
   ========================================================================== */
document.addEventListener('click', () => {
  if (openMenu || hoverScoresOpen) {
    openMenu = null;
    hoverScoresOpen = false;
    syncControlsState();
  }
});

window.addEventListener('resize', () => {
  if (forceLandscape && window.innerWidth > window.innerHeight) {
    setForceLandscape(false);
  } else {
    syncControlsState();
  }
});

document.addEventListener('fullscreenchange', syncControlsState);

window.addEventListener('hashchange', () => {
  syncThemeFromHash();
  applyCssPalette(getInterpolatedPalette(performance.now() * 0.001));
  syncControlsState();
});

const SUIT_META = {
  spades: { label: 'Spades', symbol: '♠', tone: 'dark' },
  clubs: { label: 'Clubs', symbol: '♣', tone: 'dark' },
  hearts: { label: 'Hearts', symbol: '♥', tone: 'red' },
  diamonds: { label: 'Diamonds', symbol: '♦', tone: 'red' },
};

let lastRevealedHandKey = '';
let trumpRevealTimer = null;

function removeTrumpRevealOverlay() {
  clearTimeout(trumpRevealTimer);
  const old = document.querySelector('.aj-trump-reveal-overlay');
  if (old) old.remove();
}

function showTrumpRevealOverlay(handTag, suit) {
  removeTrumpRevealOverlay();
  const root = document.querySelector('.felt-table-surface') || document.body;
  const info = suit ? SUIT_META[suit] : null;

  const overlay = document.createElement('div');
  overlay.className = 'aj-trump-reveal-overlay';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');

  const card = document.createElement('div');
  card.className = 'aj-trump-reveal-card';
  card.title = 'Tap to dismiss';
  card.addEventListener('click', (e) => {
    e.stopPropagation();
    removeTrumpRevealOverlay();
  });

  const badge = document.createElement('div');
  badge.className = 'aj-trump-reveal-badge';
  badge.textContent = `${handTag} · Cut Suit`;

  const aceCard = document.createElement('div');
  aceCard.className = `aj-trump-ace-card ${info ? `is-${info.tone}` : 'is-none'}`;
  if (info) {
    const cornerTop = document.createElement('span');
    cornerTop.className = 'aj-ace-corner is-top';
    cornerTop.textContent = `A${info.symbol}`;

    const centerSuit = document.createElement('span');
    centerSuit.className = 'aj-ace-center';
    centerSuit.textContent = info.symbol;

    const cornerBot = document.createElement('span');
    cornerBot.className = 'aj-ace-corner is-bot';
    cornerBot.textContent = `A${info.symbol}`;

    aceCard.append(cornerTop, centerSuit, cornerBot);
  } else {
    const star = document.createElement('span');
    star.className = 'aj-ace-center';
    star.textContent = '★';
    aceCard.appendChild(star);
  }

  const title = document.createElement('div');
  title.className = 'aj-trump-reveal-title';
  title.textContent = info ? `${info.label} ${info.symbol} is Cut` : 'No Cut Suit';

  const sub = document.createElement('div');
  sub.className = 'aj-trump-reveal-sub';
  sub.textContent = info
    ? `${info.label} beats all · Real cut card number hidden`
    : 'All 52 cards dealt · Highest of led suit wins';

  card.append(badge, aceCard, title, sub);
  overlay.appendChild(card);
  root.appendChild(overlay);

  audio.playTrumpReveal();

  trumpRevealTimer = setTimeout(() => {
    overlay.classList.add('is-leaving');
    setTimeout(() => {
      if (overlay.isConnected) overlay.remove();
    }, 320);
  }, 2680);
}

function checkAndShowTrumpReveal(root) {
  const activeMain = root.querySelector('main.overflow-hidden');
  const rulesBtn = root.querySelector('nav button[title="Click to view rules"]');
  if (!activeMain || !rulesBtn) {
    lastRevealedHandKey = '';
    removeTrumpRevealOverlay();
    return;
  }

  const handTag = ((rulesBtn.querySelector('span > span') || rulesBtn).textContent || '')
    .trim()
    .split(/\s+/)[0];
  if (!handTag) return;

  const navCenterText = (root.querySelector('nav > div:nth-child(2)')?.textContent || '').toLowerCase();
  const arenaText = (activeMain.querySelector('.max-w-md')?.textContent || '').toLowerCase();
  const combined = `${navCenterText} ${arenaText}`;
  const m = combined.match(/(?:cut:\s*|trump:\s*|)(hearts|diamonds|clubs|spades)/i);
  const suit = m ? m[1].toLowerCase() : null;
  const hasExplicitNoCut = combined.includes('no cut') || combined.includes('no trump');

  if (!suit && !hasExplicitNoCut) return;

  const revealKey = `${handTag}:${suit || 'none'}`;
  if (revealKey !== lastRevealedHandKey) {
    lastRevealedHandKey = revealKey;
    showTrumpRevealOverlay(handTag, suit);
  }
}

window.__ajAudioState = () => audio.getState();

let scanScheduled = false;
function scheduleDomEnhance() {
  if (scanScheduled) return;
  scanScheduled = true;
  requestAnimationFrame(() => {
    scanScheduled = false;
    updateHostHashWithTheme();
    const root = document.querySelector('.felt-table-surface');
    injectIntoNavbar();
    enhanceLobbyCreateCard();
    initThreeScene();
    if (root) {
      checkAndShowTrumpReveal(root);
      updateTurnAndYetToDrop(root);
      updateMyBidProgress(root);
      detectAndCelebrateWins(root);
    }
    syncControlsState();
  });
}

const observer = new MutationObserver(scheduleDomEnhance);

function init() {
  applyCssPalette(getInterpolatedPalette(0));
  scheduleDomEnhance();
  const app = document.getElementById('app') || document.body;
  observer.observe(app, { childList: true, subtree: true, characterData: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
