const http = require("http");
const fs = require("fs");
const path = require("path");
const { performance } = require("perf_hooks");
const { WebSocketServer, WebSocket } = require("ws");
const engine = require("./aj-engine");

const PORT = 3001;
const DATA_DIR = "/opt/aj-server";
const DATA_FILE = path.join(DATA_DIR, "aj-data.json");
const ROOM_TTL_MS = 3 * 60 * 60 * 1000;
const HOST_GRACE_MS = 30 * 1000;
const MAX_HISTORY = 20;
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function genId() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 3) | 8).toString(16);
  });
}

function genCode() {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = "";
    for (let i = 0; i < 6; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(code)) return code;
  }
  return "AJ" + String(Date.now()).slice(-4);
}

const rooms = new Map(); // code -> { room, doc, aiTimer, hostGraceTimer, aiCounter, updatedAt, sockets: Map<ws, playerId> }
const idToCode = new Map();
let history = [];
let saveTimer = null;

// Resource & telemetry counters for Admin Dashboard
let totalGamesStarted = 0;
let totalMovesProcessed = 0;
let totalBotDecisions = 0;
let totalBotCpuMs = 0;
let sampledCpuPercent = 0;
let sampledLoopLagMs = 0;
let prevCpu = process.cpuUsage();
let prevCpuTime = performance.now();
let lastTickTime = performance.now();

setInterval(() => {
  const now = performance.now();
  const lag = Math.max(0, now - lastTickTime - 2500);
  sampledLoopLagMs = Math.round(lag * 10) / 10;
  lastTickTime = now;

  const usage = process.cpuUsage(prevCpu);
  const elapsedUs = Math.max(1, (now - prevCpuTime) * 1000);
  const pct = ((usage.user + usage.system) / elapsedUs) * 100;
  sampledCpuPercent = Math.round(Math.min(200, Math.max(0, pct)) * 10) / 10;
  prevCpu = process.cpuUsage();
  prevCpuTime = now;
}, 2500);

function loadState() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    const now = Date.now();
    if (Array.isArray(raw.rooms)) {
      for (const item of raw.rooms) {
        if (!item || !item.room || !item.room.code) continue;
        if (now - (item.updatedAt || 0) > ROOM_TTL_MS) continue;
        const code = String(item.room.code).trim().toUpperCase();
        // Reset online flags until WebSocket reconnects
        const cleanPlayers = (item.room.players || []).map((p) =>
          engine.isAiId(p.id) ? p : { ...p, isConnected: false }
        );
        const room = { ...item.room, code, players: cleanPlayers };
        rooms.set(code, {
          room,
          doc: item.doc || null,
          aiTimer: null,
          hostGraceTimer: null,
          aiCounter: item.aiCounter || 1,
          updatedAt: item.updatedAt || now,
          sockets: new Map(),
        });
        if (room.id) idToCode.set(String(room.id), code);
      }
    }
    if (Array.isArray(raw.history)) history = raw.history.slice(0, MAX_HISTORY);
    if (raw.stats) {
      totalGamesStarted = raw.stats.totalGamesStarted || 0;
      totalMovesProcessed = raw.stats.totalMovesProcessed || 0;
      totalBotDecisions = raw.stats.totalBotDecisions || 0;
      totalBotCpuMs = raw.stats.totalBotCpuMs || 0;
    }
  } catch (err) {
    console.error("Failed loading aj-data:", err.message);
  }
}

function flushSync() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const serializedRooms = Array.from(rooms.values()).map((e) => ({
      room: e.room,
      doc: e.doc,
      aiCounter: e.aiCounter,
      updatedAt: e.updatedAt,
    }));
    const payload = JSON.stringify({
      rooms: serializedRooms,
      history,
      stats: { totalGamesStarted, totalMovesProcessed, totalBotDecisions, totalBotCpuMs },
    });
    const tmp = DATA_FILE + ".tmp";
    fs.writeFileSync(tmp, payload);
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    console.error("Failed saving aj-data:", err.message);
  }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flushSync();
  }, 400);
}

setInterval(() => {
  const now = Date.now();
  let removed = 0;
  for (const [code, entry] of rooms.entries()) {
    if (now - (entry.updatedAt || 0) > ROOM_TTL_MS) {
      cleanupRoomTimers(entry);
      rooms.delete(code);
      if (entry.room && entry.room.id) idToCode.delete(String(entry.room.id));
      removed++;
    }
  }
  if (removed > 0) scheduleSave();
}, 5 * 60 * 1000);

function cleanupRoomTimers(entry) {
  if (!entry) return;
  if (entry.aiTimer) {
    clearTimeout(entry.aiTimer);
    entry.aiTimer = null;
  }
  if (entry.hostGraceTimer) {
    clearTimeout(entry.hostGraceTimer);
    entry.hostGraceTimer = null;
  }
}

function sendWs(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(obj));
    } catch {}
  }
}

function broadcastRoom(entry, obj) {
  if (!entry) return;
  const raw = JSON.stringify(obj);
  for (const ws of entry.sockets.keys()) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(raw);
      } catch {}
    }
  }
}

function broadcastState(entry, extra = {}) {
  broadcastRoom(entry, { type: "state", room: entry.room, doc: entry.doc, ...extra });
}

function hasAnyConnectedHuman(entry) {
  return entry.room.players.some((p) => !engine.isAiId(p.id) && p.isConnected);
}

function recordHistoryIfOver(entry) {
  if (!entry || !entry.room || !entry.doc) return;
  const histEntry = engine.buildMatchHistoryEntry(entry.room, entry.doc);
  if (!histEntry) return;
  if (!history.some((x) => x.id === histEntry.id)) {
    history = [histEntry, ...history].slice(0, MAX_HISTORY);
    scheduleSave();
    broadcastRoom(entry, { type: "history_sync", history: history.slice(0, 10) });
  }
}

function executeAiTurn(entry, turnId) {
  if (!entry || !entry.doc || entry.room.phase !== "playing") return false;
  if (engine.getActiveTurnPlayerId(entry.doc) !== turnId) return false;
  const t0 = performance.now();
  try {
    if (entry.doc.gameSpecific.phase === "bidding") {
      const bid = engine.computeAiBid(entry.doc, turnId);
      entry.doc = engine.applyBid(entry.doc, turnId, bid);
    } else {
      const card = engine.computeAiCard(entry.doc, turnId);
      if (!card) return false;
      entry.doc = engine.applyPlayCard(entry.doc, turnId, card);
    }
    totalBotDecisions++;
    totalBotCpuMs += performance.now() - t0;
    totalMovesProcessed++;
    entry.updatedAt = Date.now();
    recordHistoryIfOver(entry);
    scheduleSave();
    broadcastState(entry);
    scheduleBotTurn(entry);
    return true;
  } catch (err) {
    console.error("Bot turn error in room", entry.room.code, err.message);
    return false;
  }
}

function scheduleBotTurn(entry) {
  if (!entry) return;
  if (entry.aiTimer) {
    clearTimeout(entry.aiTimer);
    entry.aiTimer = null;
  }
  if (!entry.doc || entry.room.phase !== "playing") return;
  if (!hasAnyConnectedHuman(entry)) return;
  if (engine.isRoundComplete(entry.doc)) return;

  const turnId = engine.getActiveTurnPlayerId(entry.doc);
  if (!turnId) return;
  const turnPlayer = entry.room.players.find((p) => p.id === turnId);
  if (!turnPlayer) return;
  const shouldBotPlay = engine.isAiId(turnId) || (turnPlayer.isAiControlled && !turnPlayer.isConnected);
  if (!shouldBotPlay) return;

  const rs = entry.doc.gameSpecific;
  const n = entry.doc.playerIds.length;
  const isPostTrick = rs.phase === "playing" && entry.doc.moves.length > 0 && entry.doc.moves.length % n === 0;
  const delay = rs.phase === "bidding" ? 420 : isPostTrick ? 1350 : 350;

  entry.aiTimer = setTimeout(() => {
    entry.aiTimer = null;
    if (!hasAnyConnectedHuman(entry)) return;
    executeAiTurn(entry, turnId);
  }, delay);
}

function getMetricsSnapshot() {
  const mem = process.memoryUsage();
  let connectedClients = 0;
  const activeRoomsList = [];
  for (const [code, entry] of rooms.entries()) {
    const wsCount = Array.from(entry.sockets.keys()).filter((s) => s.readyState === WebSocket.OPEN).length;
    connectedClients += wsCount;
    const humans = (entry.room.players || []).filter((p) => !engine.isAiId(p.id));
    const bots = (entry.room.players || []).length - humans.length;
    activeRoomsList.push({
      code,
      phase: entry.room.phase,
      round: entry.doc ? entry.doc.currentRound + 1 : 0,
      players: (entry.room.players || []).length,
      humans: humans.length,
      humansOnline: humans.filter((p) => p.isConnected).length,
      bots,
      sockets: wsCount,
      cutMode: entry.room.ajCutMode || (entry.doc && entry.doc.cutMode) || "random",
      idleSec: Math.round((Date.now() - (entry.updatedAt || Date.now())) / 1000),
    });
  }
  return {
    active: true,
    pid: process.pid,
    port: PORT,
    uptimeSeconds: Math.round(process.uptime()),
    cpuPercent: sampledCpuPercent,
    eventLoopLagMs: sampledLoopLagMs,
    rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
    heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
    heapTotalMb: Math.round((mem.heapTotal / 1024 / 1024) * 10) / 10,
    activeRooms: rooms.size,
    connectedPlayers: connectedClients,
    totalGamesStarted,
    totalMovesProcessed,
    totalBotDecisions,
    avgBotMs: totalBotDecisions > 0 ? Math.round((totalBotCpuMs / totalBotDecisions) * 100) / 100 : 0,
    historyCount: history.length,
    roomsList: activeRoomsList,
  };
}

// ---------- HTTP REST Endpoints ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

loadState();

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  const url = (req.url || "").split("?")[0];

  if (req.method === "GET" && url === "/aj-api/health") {
    return sendJson(res, 200, { ok: true, mode: "authoritative", rooms: rooms.size, history: history.length });
  }
  if (req.method === "GET" && url === "/aj-api/metrics") {
    return sendJson(res, 200, getMetricsSnapshot());
  }

  if (url === "/aj-api/history") {
    if (req.method === "GET") return sendJson(res, 200, { ok: true, history: history.slice(0, 10) });
    if (req.method === "POST") {
      try {
        const body = await readBody(req);
        const entry = body && body.entry ? body.entry : body;
        if (!entry || !entry.id || !Array.isArray(entry.standings)) {
          return sendJson(res, 400, { ok: false, error: "Invalid history entry" });
        }
        if (!history.some((x) => x.id === entry.id)) {
          history = [entry, ...history].slice(0, MAX_HISTORY);
          scheduleSave();
        }
        return sendJson(res, 200, { ok: true, history: history.slice(0, 10) });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
    }
    if (req.method === "DELETE") {
      history = [];
      scheduleSave();
      return sendJson(res, 200, { ok: true, history: [] });
    }
  }

  const byIdMatch = url.match(/^\/aj-api\/rooms\/by-id\/([^/]+)$/);
  if (byIdMatch && req.method === "GET") {
    const id = decodeURIComponent(byIdMatch[1]);
    const code = idToCode.get(id);
    const entry = code ? rooms.get(code) : null;
    if (!entry) return sendJson(res, 404, { ok: false, error: "Room not found" });
    return sendJson(res, 200, { ok: true, room: entry.room, doc: entry.doc, updatedAt: entry.updatedAt });
  }

  const roomMatch = url.match(/^\/aj-api\/rooms\/([^/]+)$/);
  if (roomMatch) {
    const rawKey = decodeURIComponent(roomMatch[1]);
    const code = rawKey.trim().toUpperCase();
    if (req.method === "GET") {
      const entry = rooms.get(code) || (idToCode.has(rawKey) ? rooms.get(idToCode.get(rawKey)) : null);
      if (!entry) return sendJson(res, 404, { ok: false, error: "Room not found" });
      return sendJson(res, 200, { ok: true, room: entry.room, doc: entry.doc, updatedAt: entry.updatedAt });
    }
    if (req.method === "DELETE") {
      const resolvedCode = rooms.has(code) ? code : idToCode.get(rawKey);
      if (resolvedCode && rooms.has(resolvedCode)) {
        const entry = rooms.get(resolvedCode);
        cleanupRoomTimers(entry);
        rooms.delete(resolvedCode);
        if (entry && entry.room && entry.room.id) idToCode.delete(String(entry.room.id));
        scheduleSave();
      }
      return sendJson(res, 200, { ok: true });
    }
  }

  return sendJson(res, 404, { ok: false, error: "Not found" });
});

// ---------- Authoritative WebSocket Server (/aj-ws) ----------
const wss = new WebSocketServer({ server, path: "/aj-ws" });

function detachSocket(ws, isExplicitLeave = false) {
  const code = ws._ajRoomCode;
  const pid = ws._ajPlayerId;
  if (!code || !pid) return;
  const entry = rooms.get(code);
  ws._ajRoomCode = null;
  ws._ajPlayerId = null;
  if (!entry) return;
  entry.sockets.delete(ws);

  // Check if player still has another active socket open
  const stillOpen = Array.from(entry.sockets.values()).includes(pid);
  if (stillOpen) return;

  const pIdx = entry.room.players.findIndex((p) => p.id === pid);
  if (pIdx < 0) return;
  const player = entry.room.players[pIdx];

  if (isExplicitLeave) {
    if (entry.room.phase === "lobby") {
      entry.room.players = entry.room.players.filter((p) => p.id !== pid);
      entry.room.playerIds = entry.room.players.map((p) => p.id);
      if (entry.room.hostId === pid) {
        const nextHuman = entry.room.players.find((p) => !engine.isAiId(p.id));
        if (nextHuman) {
          entry.room.hostId = nextHuman.id;
          nextHuman.isHost = true;
        }
      }
    } else {
      entry.room.players[pIdx] = { ...player, isConnected: false };
    }
    if (!hasAnyConnectedHuman(entry) && (entry.room.phase === "lobby" || entry.room.phase === "gameOver")) {
      cleanupRoomTimers(entry);
      rooms.delete(code);
      if (entry.room.id) idToCode.delete(String(entry.room.id));
      scheduleSave();
      return;
    }
    // Check if zero humans exist or no humans remain connected AND explicit leave in-game with no other connected humans
    if (entry.room.players.every((p) => engine.isAiId(p.id) || !p.isConnected)) {
      cleanupRoomTimers(entry);
      rooms.delete(code);
      if (entry.room.id) idToCode.delete(String(entry.room.id));
      scheduleSave();
      return;
    }
    if (entry.room.hostId === pid) {
      const nextHuman = entry.room.players.find((p) => !engine.isAiId(p.id) && p.isConnected);
      if (nextHuman) {
        entry.room.hostId = nextHuman.id;
        entry.room.players = entry.room.players.map((p) => ({ ...p, isHost: p.id === nextHuman.id }));
        entry.room.tempHostId = undefined;
        entry.room.hostDisconnectedAt = undefined;
      }
    }
    entry.updatedAt = Date.now();
    scheduleSave();
    broadcastState(entry, { notice: { playerId: pid, playerName: player.displayName, type: "left" } });
    return;
  }

  // Accidental disconnect / browser refresh: mark disconnected, DO NOT delete room
  entry.room.players[pIdx] = { ...player, isConnected: false, lastSeen: Date.now() };
  if (entry.room.hostId === pid && !entry.room.tempHostId) {
    const nextHuman = entry.room.players.find((p) => p.id !== pid && !engine.isAiId(p.id) && p.isConnected);
    if (nextHuman) {
      entry.room.tempHostId = nextHuman.id;
      entry.room.hostDisconnectedAt = Date.now();
      entry.hostGraceTimer = setTimeout(() => {
        entry.hostGraceTimer = null;
        const cur = rooms.get(code);
        if (!cur || cur.room.hostId !== pid || !cur.room.tempHostId) return;
        const thId = cur.room.tempHostId;
        cur.room.hostId = thId;
        cur.room.tempHostId = undefined;
        cur.room.hostDisconnectedAt = undefined;
        cur.room.players = cur.room.players.map((p) => ({ ...p, isHost: p.id === thId }));
        cur.updatedAt = Date.now();
        scheduleSave();
        broadcastState(cur, { notice: { playerId: thId, playerName: nextHuman.displayName, type: "reconnected" } });
      }, HOST_GRACE_MS);
    }
  }
  entry.updatedAt = Date.now();
  scheduleSave();
  broadcastState(entry, { notice: { playerId: pid, playerName: player.displayName, type: "disconnected" } });
  scheduleBotTurn(entry);
}

wss.on("connection", (ws) => {
  ws._isAlive = true;
  ws.on("pong", () => {
    ws._isAlive = true;
  });

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== "string") return;

    if (msg.type === "ping") {
      return sendWs(ws, { type: "pong", timestamp: msg.timestamp });
    }

    if (msg.type === "create_room") {
      detachSocket(ws, false);
      const pid = String(msg.playerId || "").trim();
      const name = String(msg.displayName || "Host").trim().slice(0, 20) || "Host";
      if (!pid) return sendWs(ws, { type: "error", message: "Missing playerId" });

      const code = msg.code && /^[A-Z0-9]{4,8}$/.test(String(msg.code).toUpperCase()) && !rooms.has(String(msg.code).toUpperCase())
        ? String(msg.code).toUpperCase()
        : genCode();
      const id = genId();
      const room = {
        id,
        code,
        gameDefinitionId: msg.gameDefinitionId || "oh-well",
        hostId: pid,
        maxPlayers: Math.min(9, Math.max(3, Number(msg.maxPlayers) || 9)),
        players: [{ id: pid, displayName: name, isHost: true, isConnected: true, lastSeen: Date.now() }],
        playerIds: [pid],
        phase: "lobby",
        createdAt: Date.now(),
        ajTheme: msg.ajTheme || null,
        ajCardTheme: msg.ajCardTheme || null,
        ajCutMode: msg.ajCutMode === "cycle" ? "cycle" : "random",
        ajCutOrder: engine.sanitizeCutOrder(msg.ajCutOrder),
      };
      const entry = {
        room,
        doc: null,
        aiTimer: null,
        hostGraceTimer: null,
        aiCounter: 1,
        updatedAt: Date.now(),
        sockets: new Map([[ws, pid]]),
      };
      rooms.set(code, entry);
      idToCode.set(id, code);
      ws._ajRoomCode = code;
      ws._ajPlayerId = pid;
      scheduleSave();
      sendWs(ws, { type: "joined", room: entry.room, doc: null, playerId: pid });
      return;
    }

    if (msg.type === "join_room") {
      const code = String(msg.code || "").trim().toUpperCase();
      let pid = String(msg.playerId || "").trim();
      const name = String(msg.displayName || "Player").trim().slice(0, 20) || "Player";
      const entry = rooms.get(code);
      if (!entry) {
        return sendWs(ws, { type: "join_denied", code, reason: `Table ${code} not found or already closed.` });
      }
      detachSocket(ws, false);

      let idx = entry.room.players.findIndex((p) => p.id === pid);
      let reclaimedFrom = null;
      if (idx < 0) {
        // Check name reclaim cleanly
        const byNameIdx = entry.room.players.findIndex(
          (p) => !engine.isAiId(p.id) && p.displayName.trim().toLowerCase() === name.toLowerCase()
        );
        if (byNameIdx >= 0) {
          const existingP = entry.room.players[byNameIdx];
          const hasOpenSock = Array.from(entry.sockets.entries()).some(([s, id]) => id === existingP.id && s.readyState === WebSocket.OPEN);
          if (!existingP.isConnected || !hasOpenSock) {
            idx = byNameIdx;
            pid = existingP.id;
            reclaimedFrom = existingP.id;
          }
        }
      }

      if (idx < 0) {
        if (entry.room.phase !== "lobby") {
          return sendWs(ws, {
            type: "join_denied",
            code,
            reason: entry.room.phase === "gameOver" ? "This room has already closed." : "Game is already running in this room.",
          });
        }
        if (entry.room.players.length >= entry.room.maxPlayers) {
          return sendWs(ws, { type: "join_denied", code, reason: `Room is full (max ${entry.room.maxPlayers} players).` });
        }
        entry.room.players.push({
          id: pid,
          displayName: name,
          isHost: entry.room.hostId === pid,
          isConnected: true,
          lastSeen: Date.now(),
        });
        entry.room.playerIds = entry.room.players.map((p) => p.id);
      } else {
        entry.room.players[idx] = {
          ...entry.room.players[idx],
          displayName: name || entry.room.players[idx].displayName,
          isConnected: true,
          lastSeen: Date.now(),
          isAiControlled: false,
        };
      }

      if (entry.room.hostId === pid) {
        if (entry.hostGraceTimer) {
          clearTimeout(entry.hostGraceTimer);
          entry.hostGraceTimer = null;
        }
        entry.room.tempHostId = undefined;
        entry.room.hostDisconnectedAt = undefined;
      }

      entry.sockets.set(ws, pid);
      ws._ajRoomCode = code;
      ws._ajPlayerId = pid;
      entry.updatedAt = Date.now();
      scheduleSave();

      sendWs(ws, {
        type: "joined",
        room: entry.room,
        doc: entry.doc,
        playerId: pid,
        reclaimedId: reclaimedFrom,
      });
      broadcastState(entry, {
        notice: { playerId: pid, playerName: entry.room.players.find((p) => p.id === pid)?.displayName || name, type: idx >= 0 ? "reconnected" : "joined" },
      });
      scheduleBotTurn(entry);
      return;
    }

    const code = ws._ajRoomCode;
    const pid = ws._ajPlayerId;
    const entry = code ? rooms.get(code) : null;
    if (!entry || !pid) return;

    const isHostOrActing = entry.room.hostId === pid || entry.room.tempHostId === pid;

    switch (msg.type) {
      case "sync_request":
        sendWs(ws, { type: "state", room: entry.room, doc: entry.doc });
        break;

      case "update_settings":
        if (!isHostOrActing) break;
        if (msg.ajTheme) entry.room.ajTheme = msg.ajTheme;
        if (msg.ajCardTheme) entry.room.ajCardTheme = msg.ajCardTheme;
        if (entry.room.phase === "lobby") {
          if (msg.ajCutMode === "cycle" || msg.ajCutMode === "random") entry.room.ajCutMode = msg.ajCutMode;
          if (Array.isArray(msg.ajCutOrder)) entry.room.ajCutOrder = engine.sanitizeCutOrder(msg.ajCutOrder);
        }
        entry.updatedAt = Date.now();
        scheduleSave();
        broadcastState(entry);
        break;

      case "add_ai": {
        if (!isHostOrActing || entry.room.phase !== "lobby") break;
        if (entry.room.players.length >= entry.room.maxPlayers) break;
        const used = new Set(
          entry.room.players.filter((p) => engine.isAiId(p.id)).map((p) => parseInt(p.id.slice(3), 10)).filter((n) => !isNaN(n))
        );
        let idx = entry.aiCounter || 1;
        while (used.has(idx)) idx++;
        entry.aiCounter = idx + 1;
        entry.room.players = [...entry.room.players, engine.makeBotPlayer(idx)];
        entry.room.playerIds = entry.room.players.map((p) => p.id);
        entry.updatedAt = Date.now();
        scheduleSave();
        broadcastState(entry);
        break;
      }

      case "start_game": {
        if (!isHostOrActing || entry.room.phase !== "lobby") break;
        if (entry.room.players.length < 3) break;
        const cm = msg.cutMode === "cycle" || msg.cutMode === "random" ? msg.cutMode : entry.room.ajCutMode;
        const co = Array.isArray(msg.cutOrder) ? engine.sanitizeCutOrder(msg.cutOrder) : entry.room.ajCutOrder;
        entry.room.ajCutMode = cm;
        entry.room.ajCutOrder = co;
        entry.room.phase = "playing";
        entry.room.playerIds = entry.room.players.map((p) => p.id);
        entry.doc = engine.createInitialGameDoc({
          roomId: entry.room.id,
          playerIds: entry.room.playerIds,
          cutMode: cm,
          cutOrder: co,
        });
        totalGamesStarted++;
        entry.updatedAt = Date.now();
        scheduleSave();
        broadcastState(entry);
        scheduleBotTurn(entry);
        break;
      }

      case "place_bid": {
        if (!entry.doc || entry.room.phase !== "playing") break;
        try {
          entry.doc = engine.applyBid(entry.doc, pid, msg.bid);
          totalMovesProcessed++;
          entry.updatedAt = Date.now();
          scheduleSave();
          broadcastState(entry);
          scheduleBotTurn(entry);
        } catch (err) {
          sendWs(ws, { type: "error", message: err.message });
        }
        break;
      }

      case "play_card": {
        if (!entry.doc || entry.room.phase !== "playing") break;
        try {
          entry.doc = engine.applyPlayCard(entry.doc, pid, msg.card);
          totalMovesProcessed++;
          entry.updatedAt = Date.now();
          recordHistoryIfOver(entry);
          scheduleSave();
          broadcastState(entry);
          scheduleBotTurn(entry);
        } catch (err) {
          sendWs(ws, { type: "error", message: err.message });
        }
        break;
      }

      case "advance_round": {
        if (!isHostOrActing || !entry.doc) break;
        try {
          entry.doc = engine.advanceRoundDoc(entry.doc);
          entry.updatedAt = Date.now();
          scheduleSave();
          broadcastState(entry);
          scheduleBotTurn(entry);
        } catch (err) {
          sendWs(ws, { type: "error", message: err.message });
        }
        break;
      }

      case "return_to_lobby":
        if (!isHostOrActing) break;
        cleanupRoomTimers(entry);
        entry.doc = null;
        entry.room.phase = "lobby";
        entry.updatedAt = Date.now();
        scheduleSave();
        broadcastState(entry);
        break;

      case "toggle_ai": {
        if (!isHostOrActing) break;
        const tid = msg.targetPlayerId;
        const i = entry.room.players.findIndex((p) => p.id === tid);
        if (i < 0) break;
        const nextVal = !entry.room.players[i].isAiControlled;
        entry.room.players[i] = { ...entry.room.players[i], isAiControlled: nextVal };
        entry.updatedAt = Date.now();
        scheduleSave();
        broadcastState(entry);
        scheduleBotTurn(entry);
        break;
      }

      case "play_turn": {
        if (!isHostOrActing || !entry.doc || entry.room.phase !== "playing") break;
        const tid = msg.targetPlayerId;
        if (!tid) break;
        const target = entry.room.players.find((p) => p.id === tid);
        if (!target || (target.isConnected && !engine.isAiId(tid))) break;
        executeAiTurn(entry, tid);
        break;
      }

      case "leave_room":
        detachSocket(ws, true);
        break;

      case "close_room":
        if (!isHostOrActing) break;
        recordHistoryIfOver(entry);
        cleanupRoomTimers(entry);
        broadcastRoom(entry, {
          type: "room_closed",
          reason: msg.reason || "Host closed the room.",
        });
        for (const s of entry.sockets.keys()) {
          s._ajRoomCode = null;
          s._ajPlayerId = null;
        }
        entry.sockets.clear();
        rooms.delete(code);
        if (entry.room.id) idToCode.delete(String(entry.room.id));
        scheduleSave();
        break;
    }
  });

  ws.on("close", () => detachSocket(ws, false));
  ws.on("error", () => detachSocket(ws, false));
});

const pingInterval = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws._isAlive === false) {
      try {
        ws.terminate();
      } catch {}
      continue;
    }
    ws._isAlive = false;
    try {
      ws.ping();
    } catch {}
  }
}, 20000);

wss.on("close", () => clearInterval(pingInterval));

function shutdown() {
  flushSync();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

server.listen(PORT, "127.0.0.1", () => {
  console.log(`aj-server authoritative engine listening on 127.0.0.1:${PORT} (rooms=${rooms.size}, history=${history.length})`);
});
