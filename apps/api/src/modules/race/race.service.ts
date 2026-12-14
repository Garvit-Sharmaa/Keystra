import crypto from 'crypto';
import type { Response } from 'express';

export interface RacePlayer {
  id:            string; // opaque room-scoped public ID (never raw users.id UUID)
  username:      string;
  progress:      number; // 0..100
  wpm:           number;
  accuracy:      number;
  finished:      boolean;
  finishOrder?:  number;
  finishTimeMs?: number;
}

interface InternalRacePlayer extends RacePlayer {
  authUserId?: string; // server-only authenticated users.id if signed in
  secretToken: string; // server-only secret returned once to the joining/creating player
}

export interface RaceRoomSnapshot {
  code:            string;
  hostId:          string; // opaque host player id
  status:          'waiting' | 'countdown' | 'racing' | 'finished';
  words:           string[];
  countdownEndsAt: number | null;
  startedAt:       number | null;
  players:         RacePlayer[];
}

interface InternalRaceRoom {
  code:            string;
  hostId:          string;
  status:          'waiting' | 'countdown' | 'racing' | 'finished';
  words:           string[];
  countdownEndsAt: number | null;
  startedAt:       number | null;
  players:         InternalRacePlayer[];
  createdAt:       number;
  updatedAt:       number;
  clients:         Set<Response>;
  countdownTimer?: ReturnType<typeof setTimeout>;
}

const RACE_WORDS = [
  'the', 'quick', 'brown', 'velocity', 'signal', 'rhythm', 'keyboard', 'focus',
  'precision', 'engine', 'craft', 'steady', 'sprint', 'balance', 'clarity', 'matrix',
  'stream', 'bridge', 'horizon', 'cadence', 'pulse', 'vector', 'syntax', 'logic',
  'system', 'memory', 'cursor', 'layout', 'packet', 'render', 'module', 'pattern',
  'fluent', 'stride', 'summit', 'zenith', 'motion', 'kinetic', 'reflex', 'crystal',
  'anchor', 'cipher', 'tempo', 'voyage', 'orbit', 'spark', 'neural', 'thread',
];

const MAX_PLAYERS_PER_ROOM = 6;
const MAX_ACTIVE_ROOMS     = 200;
const ROOM_IDLE_TTL_MS     = 15 * 60 * 1000;
const ROOM_HARD_TTL_MS     = 60 * 60 * 1000;
const rooms                = new Map<string, InternalRaceRoom>();

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += alphabet[bytes[i]! % alphabet.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

function generateOpaquePlayerId(): string {
  return `racer_${crypto.randomBytes(6).toString('hex')}`;
}

function generateSecretToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

function pickRaceWords(count = 30): string[] {
  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    result.push(RACE_WORDS[Math.floor(Math.random() * RACE_WORDS.length)]!);
  }
  return result;
}

function destroyRoom(room: InternalRaceRoom) {
  if (room.countdownTimer) {
    clearTimeout(room.countdownTimer);
    room.countdownTimer = undefined;
  }
  for (const res of room.clients) {
    try {
      if (!res.writableEnded && !res.destroyed) res.end();
    } catch {
      // ignore
    }
  }
  room.clients.clear();
  rooms.delete(room.code);
}

function pruneStaleRooms() {
  const now = Date.now();
  for (const [, room] of rooms) {
    const expiredHard = now - room.createdAt > ROOM_HARD_TTL_MS;
    const expiredIdle = now - room.updatedAt > ROOM_IDLE_TTL_MS && room.clients.size === 0;
    if (expiredHard || expiredIdle) {
      destroyRoom(room);
    }
  }
}

// Background cleanup timer (.unref() so it never keeps Node/tests alive)
const pruneInterval = setInterval(pruneStaleRooms, 5 * 60 * 1000);
pruneInterval.unref?.();

export function serializeRoom(room: InternalRaceRoom): RaceRoomSnapshot {
  return {
    code:            room.code,
    hostId:          room.hostId,
    status:          room.status,
    words:           room.words,
    countdownEndsAt: room.countdownEndsAt,
    startedAt:       room.startedAt,
    players:         room.players.map((p) => ({
      id:           p.id,
      username:     p.username,
      progress:     p.progress,
      wpm:          p.wpm,
      accuracy:     p.accuracy,
      finished:     p.finished,
      finishOrder:  p.finishOrder,
      finishTimeMs: p.finishTimeMs,
    })),
  };
}

function safeWrite(room: InternalRaceRoom, res: Response, chunk: string): boolean {
  if (res.writableEnded || res.destroyed) {
    room.clients.delete(res);
    return false;
  }
  try {
    res.write(chunk);
    return true;
  } catch {
    room.clients.delete(res);
    return false;
  }
}

function broadcast(room: InternalRaceRoom) {
  room.updatedAt = Date.now();
  const payload = `data: ${JSON.stringify(serializeRoom(room))}\n\n`;
  for (const res of Array.from(room.clients)) {
    safeWrite(room, res, payload);
  }
}

function authorizePlayer(
  room: InternalRaceRoom,
  playerId: string,
  auth?: { authUserId?: string; playerToken?: string },
): InternalRacePlayer | null {
  const player = room.players.find((p) => p.id === playerId || (auth?.authUserId && p.authUserId === auth.authUserId));
  if (!player) return null;

  // When called from HTTP router with auth context, verify either JWT userId or secret token
  if (auth !== undefined) {
    if (player.authUserId) {
      if (auth.authUserId !== player.authUserId) {
        throw Object.assign(new Error('Player authorization failed'), { statusCode: 403, code: 'FORBIDDEN' });
      }
    } else if (auth.playerToken !== player.secretToken) {
      throw Object.assign(new Error('Invalid player token'), { statusCode: 403, code: 'FORBIDDEN' });
    }
  }
  return player;
}

export function createRaceRoomWithAuth(
  host: { authUserId?: string; username: string },
  wordCount = 30,
): { room: RaceRoomSnapshot; player: { id: string; username: string; token: string } } {
  pruneStaleRooms();
  if (rooms.size >= MAX_ACTIVE_ROOMS) {
    throw Object.assign(new Error('Race server is at capacity — please try again shortly'), {
      statusCode: 503,
      code: 'CAPACITY_EXCEEDED',
    });
  }

  const code        = generateRoomCode();
  const safeCount   = Math.min(60, Math.max(15, Math.floor(wordCount)));
  const publicId    = generateOpaquePlayerId();
  const secretToken = generateSecretToken();

  const room: InternalRaceRoom = {
    code,
    hostId:          publicId,
    status:          'waiting',
    words:           pickRaceWords(safeCount),
    countdownEndsAt: null,
    startedAt:       null,
    players: [{
      id:          publicId,
      authUserId:  host.authUserId,
      secretToken,
      username:    host.username,
      progress:    0,
      wpm:         0,
      accuracy:    100,
      finished:    false,
    }],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    clients:   new Set(),
  };
  rooms.set(code, room);
  return {
    room:   serializeRoom(room),
    player: { id: publicId, username: host.username, token: secretToken },
  };
}

/** Backwards-compatible helper used by unit tests */
export function createRaceRoom(host: { id: string; username: string }, wordCount = 30): RaceRoomSnapshot {
  pruneStaleRooms();
  const code      = generateRoomCode();
  const safeCount = Math.min(60, Math.max(15, Math.floor(wordCount)));
  const room: InternalRaceRoom = {
    code,
    hostId:          host.id,
    status:          'waiting',
    words:           pickRaceWords(safeCount),
    countdownEndsAt: null,
    startedAt:       null,
    players: [{
      id:          host.id,
      secretToken: generateSecretToken(),
      username:    host.username,
      progress:    0,
      wpm:         0,
      accuracy:    100,
      finished:    false,
    }],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    clients:   new Set(),
  };
  rooms.set(code, room);
  return serializeRoom(room);
}

export function getRaceRoom(code: string): RaceRoomSnapshot | null {
  const room = rooms.get(code.toUpperCase());
  return room ? serializeRoom(room) : null;
}

export function joinRaceRoomWithAuth(
  code: string,
  player: { authUserId?: string; playerId?: string; username: string },
): { room: RaceRoomSnapshot; player: { id: string; username: string; token: string } } | null {
  const room = rooms.get(code.toUpperCase());
  if (!room) return null;

  const existing = room.players.find(
    (p) => (player.authUserId && p.authUserId === player.authUserId) || (player.playerId && p.id === player.playerId),
  );
  if (existing) {
    return {
      room:   serializeRoom(room),
      player: { id: existing.id, username: existing.username, token: existing.secretToken },
    };
  }

  if (room.status !== 'waiting' && room.status !== 'finished') {
    throw Object.assign(new Error('Race is already in progress'), { statusCode: 409, code: 'RACE_IN_PROGRESS' });
  }

  if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
    throw Object.assign(new Error('Room is full'), { statusCode: 409, code: 'ROOM_FULL' });
  }

  const publicId    = generateOpaquePlayerId();
  const secretToken = generateSecretToken();
  room.players.push({
    id:          publicId,
    authUserId:  player.authUserId,
    secretToken,
    username:    player.username,
    progress:    0,
    wpm:         0,
    accuracy:    100,
    finished:    false,
  });
  broadcast(room);

  return {
    room:   serializeRoom(room),
    player: { id: publicId, username: player.username, token: secretToken },
  };
}

/** Backwards-compatible helper used by unit tests */
export function joinRaceRoom(code: string, player: { id: string; username: string }): RaceRoomSnapshot | null {
  const room = rooms.get(code.toUpperCase());
  if (!room) return null;

  const existing = room.players.find((p) => p.id === player.id);
  if (!existing) {
    if (room.status !== 'waiting' && room.status !== 'finished') {
      throw Object.assign(new Error('Race is already in progress'), { statusCode: 409, code: 'RACE_IN_PROGRESS' });
    }
    if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
      throw Object.assign(new Error('Room is full'), { statusCode: 409, code: 'ROOM_FULL' });
    }
    room.players.push({
      id:          player.id,
      secretToken: generateSecretToken(),
      username:    player.username,
      progress:    0,
      wpm:         0,
      accuracy:    100,
      finished:    false,
    });
    broadcast(room);
  }
  return serializeRoom(room);
}

export function startRaceRoom(
  code: string,
  requesterId: string,
  auth?: { authUserId?: string; playerToken?: string },
): RaceRoomSnapshot | null {
  const room = rooms.get(code.toUpperCase());
  if (!room) return null;

  const caller = authorizePlayer(room, requesterId, auth);
  if (!caller || room.hostId !== caller.id) {
    throw Object.assign(new Error('Only the room host can start the race'), { statusCode: 403, code: 'FORBIDDEN' });
  }
  if (room.status === 'racing' || room.status === 'countdown') {
    return serializeRoom(room);
  }

  // Reset players for replay if finished
  if (room.status === 'finished') {
    room.words = pickRaceWords(room.words.length);
    room.players = room.players.map((p) => ({
      ...p,
      progress:     0,
      wpm:          0,
      accuracy:     100,
      finished:     false,
      finishOrder:  undefined,
      finishTimeMs: undefined,
    }));
  }

  const countdownMs = 3000;
  room.status          = 'countdown';
  room.countdownEndsAt = Date.now() + countdownMs;
  room.startedAt       = null;
  broadcast(room);

  if (room.countdownTimer) clearTimeout(room.countdownTimer);
  room.countdownTimer = setTimeout(() => {
    const live = rooms.get(room.code);
    if (!live || live.status !== 'countdown') return;
    live.status         = 'racing';
    live.startedAt      = Date.now();
    live.countdownTimer = undefined;
    broadcast(live);
  }, countdownMs);
  room.countdownTimer.unref?.();

  return serializeRoom(room);
}

export function updateRaceProgress(
  code: string,
  playerId: string,
  update: { progress: number; wpm: number; accuracy: number; finished?: boolean },
  auth?: { authUserId?: string; playerToken?: string; requireRacing?: boolean },
): RaceRoomSnapshot | null {
  const room = rooms.get(code.toUpperCase());
  if (!room) return null;

  if (auth?.requireRacing && room.status !== 'racing') {
    throw Object.assign(new Error('Race is not currently active'), { statusCode: 409, code: 'RACE_NOT_ACTIVE' });
  }

  const player = authorizePlayer(room, playerId, auth ? { authUserId: auth.authUserId, playerToken: auth.playerToken } : undefined);
  if (!player) return null;

  // Never regress a finished player or allow out-of-order HTTP packets to regress progress
  if (player.finished) {
    return serializeRoom(room);
  }

  const nextProgress = Math.min(100, Math.max(0, Math.round(update.progress)));
  player.progress = Math.max(player.progress, nextProgress);
  player.wpm      = Math.min(300, Math.max(0, Math.round(update.wpm)));
  player.accuracy = Math.min(100, Math.max(0, Math.round(update.accuracy)));

  if (update.finished || player.progress >= 100) {
    player.finished     = true;
    player.progress     = 100;
    const finishedCount = room.players.filter((p) => p.finished).length;
    player.finishOrder  = finishedCount;
    player.finishTimeMs = room.startedAt ? Math.max(1, Date.now() - room.startedAt) : 0;
  }

  if (room.status === 'racing' && room.players.every((p) => p.finished)) {
    room.status = 'finished';
  }

  broadcast(room);
  return serializeRoom(room);
}

export function subscribeRaceRoom(code: string, res: Response): (() => void) | null {
  const room = rooms.get(code.toUpperCase());
  if (!room) return null;

  room.clients.add(res);
  safeWrite(room, res, `data: ${JSON.stringify(serializeRoom(room))}\n\n`);

  const cleanup = () => {
    clearInterval(heartbeat);
    room.clients.delete(res);
  };

  const heartbeat = setInterval(() => {
    if (!safeWrite(room, res, ': ping\n\n')) {
      cleanup();
    }
  }, 15_000);
  heartbeat.unref?.();

  res.on('error', cleanup);

  return cleanup;
}
