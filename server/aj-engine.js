// Authoritative American Judgement ("oh-well") rules, scoring, and AI bots
const SUITS = ["hearts", "diamonds", "clubs", "spades"];
const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
const BOT_NAMES = ["Bot Alice", "Bot Bob", "Bot Carol", "Bot Dave", "Bot Eve", "Bot Frank", "Bot Grace", "Bot Hank"];
const DEFAULT_CUT_ORDER = ["hearts", "spades", "diamonds", "clubs"];

function isAiId(id) {
  return typeof id === "string" && id.startsWith("ai-");
}

function makeBotPlayer(idx) {
  return {
    id: `ai-${idx}`,
    displayName: BOT_NAMES[idx % BOT_NAMES.length],
    isHost: false,
    isConnected: true,
    lastSeen: Date.now(),
  };
}

function createDeck() {
  return SUITS.flatMap((suit) => RANKS.map((rank) => ({ suit, rank })));
}

function makeRng(seed) {
  let state = seed;
  return {
    next() {
      state = (state * 1664525 + 1013904223) & 4294967295;
      return (state >>> 0) / 4294967295;
    },
  };
}

function shuffleCards(deck, seed) {
  const arr = [...deck];
  const rng = seed !== undefined ? makeRng(seed) : null;
  for (let i = arr.length - 1; i > 0; i--) {
    const r = rng ? rng.next() : Math.random();
    const j = Math.floor(r * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function dealOhWell({ playerCount, cardsPerPlayer, seed }) {
  const shuffled = shuffleCards(createDeck(), seed);
  const hands = Array.from({ length: playerCount }, () => []);
  const total = playerCount * cardsPerPlayer;
  for (let i = 0; i < total; i++) {
    hands[i % playerCount].push(shuffled[i]);
  }
  const trumpCard = total < shuffled.length ? shuffled[total] : null;
  const trumpSuit = (trumpCard && trumpCard.suit) || SUITS[Math.abs(seed) % 4];
  return { hands, trumpCard, trumpSuit };
}

function totalRoundsForPlayers(playerCount) {
  return Math.floor(52 / Math.max(1, playerCount));
}

function cardsForRound(round, playerCount) {
  return Math.max(1, totalRoundsForPlayers(playerCount) - round);
}

function sanitizeCutOrder(order) {
  if (!Array.isArray(order) || order.length !== 4) return [...DEFAULT_CUT_ORDER];
  const clean = order.map((s) => (typeof s === "string" ? s.trim().toLowerCase() : ""));
  return SUITS.every((s) => clean.includes(s)) ? clean : [...DEFAULT_CUT_ORDER];
}

function initRoundState({ playerIds, dealerIndex, seed, currentRound, cutMode, cutOrder }) {
  const n = playerIds.length;
  const cpp = cardsForRound(currentRound, n);
  const cleanOrder = sanitizeCutOrder(cutOrder);
  const trumpSuit =
    cutMode === "cycle"
      ? cleanOrder[currentRound % 4]
      : dealOhWell({ playerCount: n, cardsPerPlayer: cpp, seed: seed + currentRound }).trumpSuit;
  return {
    phase: "bidding",
    trumpSuit,
    bids: [],
    currentBidder: (dealerIndex + 1) % n,
    cardsPerPlayer: cpp,
  };
}

function createInitialGameDoc({ roomId, playerIds, cutMode, cutOrder }) {
  const seed = Math.floor(Math.random() * 2147483647);
  const mode = cutMode === "cycle" ? "cycle" : "random";
  const order = sanitizeCutOrder(cutOrder);
  return {
    roomId,
    phase: "playing",
    currentRound: 0,
    seed,
    dealerIndex: 0,
    moves: [],
    playerIds: [...playerIds],
    roundScores: [],
    cutMode: mode,
    cutOrder: order,
    gameSpecific: initRoundState({
      playerIds,
      dealerIndex: 0,
      seed,
      currentRound: 0,
      cutMode: mode,
      cutOrder: order,
    }),
    lastUpdate: Date.now(),
  };
}

function cardScore(card, ledSuit, trumpSuit) {
  if (trumpSuit !== null && card.suit === trumpSuit) return 100 + card.rank;
  if (card.suit === ledSuit) return card.rank;
  return -1;
}

function resolveTrickWinner(plays, trumpSuit) {
  const ledSuit = plays[0].card.suit;
  let best = plays[0];
  let bestScore = cardScore(best.card, ledSuit, trumpSuit);
  for (let i = 1; i < plays.length; i++) {
    const s = cardScore(plays[i].card, ledSuit, trumpSuit);
    if (s > bestScore) {
      bestScore = s;
      best = plays[i];
    }
  }
  return { winnerId: best.playerId, winningCard: best.card };
}

function getTricksTaken(moves, playerIds, trumpSuit) {
  const counts = new Map();
  for (const id of playerIds) counts.set(id, 0);
  const n = playerIds.length;
  for (let i = 0; i < moves.length; i += n) {
    const trick = moves.slice(i, i + n);
    if (trick.length < n) break;
    const w = resolveTrickWinner(trick, trumpSuit).winnerId;
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return counts;
}

function getTrickLeaderIndex(doc, trumpSuit) {
  const n = doc.playerIds.length;
  const completedCount = doc.moves.length - (doc.moves.length % n);
  if (completedCount <= 0) return (doc.dealerIndex + 1) % n;
  const lastTrick = doc.moves.slice(completedCount - n, completedCount);
  const winnerId = resolveTrickWinner(lastTrick, trumpSuit).winnerId;
  const idx = doc.playerIds.indexOf(winnerId);
  return idx >= 0 ? idx : (doc.dealerIndex + 1) % n;
}

function getRemainingHand(doc, playerId) {
  const rs = doc.gameSpecific;
  const cpp = rs.cardsPerPlayer || cardsForRound(doc.currentRound, doc.playerIds.length);
  const idx = doc.playerIds.indexOf(playerId);
  if (idx < 0) return [];
  const dealt = dealOhWell({
    playerCount: doc.playerIds.length,
    cardsPerPlayer: cpp,
    seed: doc.seed + doc.currentRound,
  }).hands[idx] || [];
  const played = doc.moves.filter((m) => m.playerId === playerId).map((m) => m.card);
  return dealt.filter((c) => !played.some((p) => p.suit === c.suit && p.rank === c.rank));
}

function canPlayCard(hand, card, ledSuit) {
  if (!hand.some((c) => c.suit === card.suit && c.rank === card.rank)) return false;
  if (!ledSuit || card.suit === ledSuit) return true;
  return !hand.some((c) => c.suit === ledSuit);
}

function scoreRound(bids, takenMap) {
  return bids.map((b) => {
    const won = takenMap.get(b.playerId) || 0;
    return {
      playerId: b.playerId,
      points: won === b.bid ? Math.max(1, b.bid) * 10 : 0,
    };
  });
}

function isRoundComplete(doc) {
  const rs = doc.gameSpecific;
  if (!rs || rs.phase !== "playing") return false;
  return doc.moves.length >= rs.cardsPerPlayer * doc.playerIds.length;
}

function isGameOver(doc) {
  return isRoundComplete(doc) && doc.currentRound >= totalRoundsForPlayers(doc.playerIds.length) - 1;
}

function getActiveTurnPlayerId(doc) {
  const rs = doc && doc.gameSpecific;
  if (!rs) return null;
  if (rs.phase === "bidding") {
    return doc.playerIds[rs.currentBidder] || null;
  }
  if (rs.phase === "playing") {
    if (isRoundComplete(doc)) return null;
    const leaderIdx = getTrickLeaderIndex(doc, rs.trumpSuit);
    const turnIdx = (leaderIdx + (doc.moves.length % doc.playerIds.length)) % doc.playerIds.length;
    return doc.playerIds[turnIdx] || null;
  }
  return null;
}

function applyBid(doc, playerId, bid) {
  const rs = doc.gameSpecific;
  if (!rs || rs.phase !== "bidding") throw new Error("Not in bidding phase");
  if (doc.playerIds[rs.currentBidder] !== playerId) throw new Error("Not your turn to bid");
  const cpp = rs.cardsPerPlayer;
  const intBid = Number(bid);
  if (!Number.isInteger(intBid) || intBid < 0 || intBid > cpp) throw new Error("Invalid bid");
  const n = doc.playerIds.length;
  if (rs.bids.length === n - 1) {
    const sum = rs.bids.reduce((acc, b) => acc + b.bid, 0);
    if (sum + intBid === cpp) throw new Error("Hook rule: total bids cannot equal cards dealt");
  }
  const nextBids = [...rs.bids, { playerId, bid: intBid }];
  const allDone = nextBids.length === n;
  return {
    ...doc,
    gameSpecific: {
      ...rs,
      bids: nextBids,
      currentBidder: allDone ? -1 : (rs.currentBidder + 1) % n,
      phase: allDone ? "playing" : "bidding",
    },
    lastUpdate: Math.max((doc.lastUpdate || 0) + 1, Date.now()),
  };
}

function applyPlayCard(doc, playerId, card) {
  const rs = doc.gameSpecific;
  if (!rs || rs.phase !== "playing" || isRoundComplete(doc)) throw new Error("Not in playing phase");
  if (getActiveTurnPlayerId(doc) !== playerId) throw new Error("Not your turn to play");
  if (!card || !SUITS.includes(card.suit) || !RANKS.includes(card.rank)) throw new Error("Invalid card");
  const hand = getRemainingHand(doc, playerId);
  const n = doc.playerIds.length;
  const currentTrick = doc.moves.slice(doc.moves.length - (doc.moves.length % n));
  const ledSuit = currentTrick.length > 0 ? currentTrick[0].card.suit : null;
  if (!canPlayCard(hand, card, ledSuit)) throw new Error("Must follow led suit if able");
  const move = { playerId, card: { suit: card.suit, rank: card.rank }, timestamp: Date.now() };
  return {
    ...doc,
    moves: [...doc.moves, move],
    lastUpdate: Math.max((doc.lastUpdate || 0) + 1, Date.now()),
  };
}

function advanceRoundDoc(doc) {
  if (!isRoundComplete(doc) || isGameOver(doc)) throw new Error("Round is not ready to advance");
  const rs = doc.gameSpecific;
  const taken = getTricksTaken(doc.moves, doc.playerIds, rs.trumpSuit);
  const roundScore = {
    round: doc.currentRound,
    label: `Round ${doc.currentRound + 1}`,
    scores: scoreRound(rs.bids, taken),
  };
  const nextRound = doc.currentRound + 1;
  const nextDealer = (doc.dealerIndex + 1) % doc.playerIds.length;
  return {
    ...doc,
    currentRound: nextRound,
    moves: [],
    dealerIndex: nextDealer,
    roundScores: [...doc.roundScores, roundScore],
    gameSpecific: initRoundState({
      playerIds: doc.playerIds,
      dealerIndex: nextDealer,
      seed: doc.seed,
      currentRound: nextRound,
      cutMode: doc.cutMode,
      cutOrder: doc.cutOrder,
    }),
    lastUpdate: Math.max((doc.lastUpdate || 0) + 1, Date.now()),
  };
}

function buildMatchHistoryEntry(room, doc) {
  if (!room || !doc || !isGameOver(doc)) return null;
  const rs = doc.gameSpecific;
  const taken = getTricksTaken(doc.moves, doc.playerIds, rs.trumpSuit);
  const finalRound = {
    round: doc.currentRound,
    label: `Round ${doc.currentRound + 1}`,
    scores: scoreRound(rs.bids, taken),
  };
  const allRounds = [...(doc.roundScores || []), finalRound];
  const standings = (room.players || []).map((p) => {
    const total = allRounds.reduce((acc, rd) => {
      const f = (rd.scores || []).find((s) => s.playerId === p.id);
      return acc + (f ? f.points : 0);
    }, 0);
    return { id: p.id, name: p.displayName || p.id, isMe: false, total };
  }).sort((a, b) => b.total - a.total);
  return {
    id: `${room.id}:${doc.seed}`,
    code: room.code,
    gameName: "American Judgement",
    playedAt: Date.now(),
    roundsPlayed: allRounds.length,
    playerCount: standings.length,
    winnerName: (standings[0] && standings[0].name) || "",
    standings,
  };
}

// ---------- AI Bot Bid & Monte-Carlo Play ----------
function computeAiBid(doc, playerId) {
  const rs = doc.gameSpecific;
  const hand = getRemainingHand(doc, playerId);
  const cutCount = rs.trumpSuit ? hand.filter((c) => c.suit === rs.trumpSuit).length : 0;
  const highCount = hand.filter((c) => c.rank >= 12).length;
  let est = Math.max(0, Math.round((cutCount + highCount) / 2));
  const n = doc.playerIds.length;
  if (rs.bids.length === n - 1) {
    const sum = rs.bids.reduce((acc, b) => acc + b.bid, 0);
    if (sum + est === rs.cardsPerPlayer) {
      est = est > 0 ? est - 1 : est + 1;
    }
  }
  return Math.min(est, rs.cardsPerPlayer);
}

function getVoids(moves, n, playerIds) {
  const voids = new Map();
  for (const id of playerIds) voids.set(id, new Set());
  for (let i = 0; i < moves.length; i += n) {
    const slice = moves.slice(i, i + n);
    if (slice.length === 0) break;
    const led = slice[0].card.suit;
    for (let j = 1; j < slice.length; j++) {
      if (slice[j].card.suit !== led) {
        const s = voids.get(slice[j].playerId);
        if (s) s.add(led);
      }
    }
  }
  return voids;
}

function dealSimulatedHands(specs, pool) {
  const hands = new Map();
  const deck = pool.slice();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  for (const sp of specs) hands.set(sp.id, []);
  const sorted = specs.slice().sort((a, b) => b.voids.size - a.voids.size);
  const used = new Uint8Array(deck.length);
  for (const sp of sorted) {
    const h = hands.get(sp.id);
    for (let i = 0; i < deck.length && h.length < sp.needed; i++) {
      if (!used[i] && !sp.voids.has(deck[i].suit)) {
        used[i] = 1;
        h.push(deck[i]);
      }
    }
  }
  for (const sp of sorted) {
    const h = hands.get(sp.id);
    for (let i = 0; i < deck.length && h.length < sp.needed; i++) {
      if (!used[i]) {
        used[i] = 1;
        h.push(deck[i]);
      }
    }
  }
  return hands;
}

function pickRolloutCard(hand, ledSuit, bestScore, trumpSuit, wantWin) {
  if (!ledSuit) {
    if (wantWin) {
      return hand.reduce((a, b) => (cardScore(b, b.suit, trumpSuit) > cardScore(a, a.suit, trumpSuit) ? b : a));
    }
    const nonCut = trumpSuit ? hand.filter((c) => c.suit !== trumpSuit) : hand;
    const pool = nonCut.length > 0 ? nonCut : hand;
    return pool.reduce((a, b) => (b.rank < a.rank ? b : a));
  }
  const follow = hand.filter((c) => c.suit === ledSuit);
  if (follow.length > 0) {
    if (wantWin) {
      const w = follow.filter((c) => cardScore(c, ledSuit, trumpSuit) > bestScore);
      return (w.length > 0 ? w : follow).reduce((a, b) => (b.rank < a.rank ? b : a));
    }
    const lose = follow.filter((c) => cardScore(c, ledSuit, trumpSuit) < bestScore);
    return (lose.length > 0 ? lose : follow).reduce((a, b) => (b.rank > a.rank ? b : a));
  }
  if (wantWin) {
    const cuts = trumpSuit ? hand.filter((c) => c.suit === trumpSuit && cardScore(c, ledSuit, trumpSuit) > bestScore) : [];
    if (cuts.length > 0) return cuts.reduce((a, b) => (b.rank < a.rank ? b : a));
    const nonCut = trumpSuit ? hand.filter((c) => c.suit !== trumpSuit) : hand;
    return (nonCut.length > 0 ? nonCut : hand).reduce((a, b) => (b.rank < a.rank ? b : a));
  }
  const nonCut = trumpSuit ? hand.filter((c) => c.suit !== trumpSuit) : hand;
  return (nonCut.length > 0 ? nonCut : hand).reduce((a, b) => (b.rank > a.rank ? b : a));
}

function evalCandidateRollout(cand, simHands, curTrick, playerIds, trumpSuit, bidsMap, takenMap, aiId) {
  const hands = new Map();
  for (const [k, v] of simHands) hands.set(k, v.slice());
  const counts = new Map(takenMap);
  const myHand = hands.get(aiId);
  const ci = myHand.findIndex((c) => c.suit === cand.suit && c.rank === cand.rank);
  if (ci >= 0) myHand.splice(ci, 1);

  const plays = curTrick.map((m) => ({ ...m }));
  const led = plays.length > 0 ? plays[0].card.suit : cand.suit;
  let bestScore = plays.length > 0 ? cardScore(resolveTrickWinner(plays, trumpSuit).winningCard, led, trumpSuit) : -1;
  plays.push({ playerId: aiId, card: cand });
  const candScore = cardScore(cand, led, trumpSuit);
  if (candScore > bestScore) bestScore = candScore;

  const myIdx = playerIds.indexOf(aiId);
  const rem = playerIds.length - plays.length;
  for (let i = 1; i <= rem; i++) {
    const pid = playerIds[(myIdx + i) % playerIds.length];
    const pHand = hands.get(pid);
    const want = (counts.get(pid) || 0) < (bidsMap.get(pid) || 0);
    const pick = pickRolloutCard(pHand, led, bestScore, trumpSuit, want);
    pHand.splice(pHand.indexOf(pick), 1);
    plays.push({ playerId: pid, card: pick });
    const sc = cardScore(pick, led, trumpSuit);
    if (sc > bestScore) bestScore = sc;
  }

  let leaderId = resolveTrickWinner(plays, trumpSuit).winnerId;
  counts.set(leaderId, (counts.get(leaderId) || 0) + 1);

  const remTricks = (hands.get(playerIds[0]) || []).length;
  for (let t = 0; t < remTricks; t++) {
    const tPlays = [];
    const lIdx = playerIds.indexOf(leaderId);
    let tLed = null;
    let tBest = -1;
    for (let j = 0; j < playerIds.length; j++) {
      const pid = playerIds[(lIdx + j) % playerIds.length];
      const pHand = hands.get(pid);
      const want = (counts.get(pid) || 0) < (bidsMap.get(pid) || 0);
      const pick = pickRolloutCard(pHand, tLed, tBest, trumpSuit, want);
      pHand.splice(pHand.indexOf(pick), 1);
      if (j === 0) tLed = pick.suit;
      const sc = cardScore(pick, tLed, trumpSuit);
      if (sc > tBest) tBest = sc;
      tPlays.push({ playerId: pid, card: pick });
    }
    leaderId = resolveTrickWinner(tPlays, trumpSuit).winnerId;
    counts.set(leaderId, (counts.get(leaderId) || 0) + 1);
  }

  const made = counts.get(aiId) || 0;
  const bid = bidsMap.get(aiId) || 0;
  const diff = Math.abs(made - bid);
  return diff === 0 ? Math.max(1, bid) * 10 : -diff * 10;
}

function computeAiCard(doc, playerId) {
  const rs = doc.gameSpecific;
  if (!rs || rs.phase !== "playing" || isRoundComplete(doc)) return null;
  if (getActiveTurnPlayerId(doc) !== playerId) return null;
  const hand = getRemainingHand(doc, playerId);
  if (hand.length === 0) return null;
  const n = doc.playerIds.length;
  const curTrick = doc.moves.slice(doc.moves.length - (doc.moves.length % n)).map((m) => ({ playerId: m.playerId, card: m.card }));
  const led = curTrick.length > 0 ? curTrick[0].card.suit : null;
  const legal = hand.filter((c) => canPlayCard(hand, c, led));
  const cands = legal.length > 0 ? legal : hand;
  if (cands.length <= 1) return cands[0];

  const dealtAll = dealOhWell({ playerCount: n, cardsPerPlayer: rs.cardsPerPlayer, seed: doc.seed + doc.currentRound }).hands.flat();
  const playedSet = new Set(doc.moves.map((m) => `${m.card.rank}_${m.card.suit}`));
  const mySet = new Set(hand.map((c) => `${c.rank}_${c.suit}`));
  const pool = dealtAll.filter((c) => !playedSet.has(`${c.rank}_${c.suit}`) && !mySet.has(`${c.rank}_${c.suit}`));
  const voids = getVoids(doc.moves, n, doc.playerIds);
  const specs = [];
  for (const pid of doc.playerIds) {
    if (pid === playerId) continue;
    const cnt = doc.moves.filter((m) => m.playerId === pid).length;
    specs.push({ id: pid, needed: rs.cardsPerPlayer - cnt, voids: voids.get(pid) || new Set() });
  }
  const bidsMap = new Map();
  for (const b of rs.bids) bidsMap.set(b.playerId, b.bid);
  const takenMap = getTricksTaken(doc.moves, doc.playerIds, rs.trumpSuit);

  const SIMS = 40;
  const totals = new Map();
  for (const c of cands) totals.set(c, 0);
  for (let s = 0; s < SIMS; s++) {
    const simHands = dealSimulatedHands(specs, pool);
    simHands.set(playerId, hand.slice());
    for (const c of cands) {
      totals.set(c, (totals.get(c) || 0) + evalCandidateRollout(c, simHands, curTrick, doc.playerIds, rs.trumpSuit, bidsMap, takenMap, playerId));
    }
  }
  let best = cands[0];
  let bestVal = -Infinity;
  for (const c of cands) {
    const v = totals.get(c);
    if (v > bestVal) {
      bestVal = v;
      best = c;
    }
  }
  return best;
}

module.exports = {
  isAiId,
  makeBotPlayer,
  sanitizeCutOrder,
  createInitialGameDoc,
  getActiveTurnPlayerId,
  applyBid,
  applyPlayCard,
  advanceRoundDoc,
  isRoundComplete,
  isGameOver,
  buildMatchHistoryEntry,
  computeAiBid,
  computeAiCard,
};
