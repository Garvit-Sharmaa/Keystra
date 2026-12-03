import crypto from 'crypto';
import type { Response } from 'express';

export interface RacePlayer {
  id:           string;
  username:     string;
  progress:     number; // 0..100
  wpm:          number;
  accuracy:     number;
  finished:     boolean;
  finishOrder?: number;
  finishTimeMs?:number;
}

export interface RaceRoomSnapshot {
  code:            string;
  hostId:          string;
  status:          'waiting' | 'countdown' | 'racing' | 'finished';
  words:           string[];
  countdownEndsAt: number | null;
  startedAt:       number | null;
  players:         RacePlayer[];
}

interface InternalRaceRoom extends RaceRoomSnapshot {
  createdAt: number;
  updatedAt: number;
  clients:   Set<Response>;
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
const ROOM_TTL_MS          = 15 * 60 * 1000;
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

function pickRaceWords(count = 30): string[] {
  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    result.push(RACE_WORDS[Math.floor(Math.random() * RACE_WORDS.length)]!);
  }
  return result;
}

function pruneStaleRooms() {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (now - room.updatedAt > ROOM_TTL_MS && room.clients.size === 0) {
      rooms.delete(code);
    }
  }
}

export function serializeRoom(room: InternalRaceRoom): RaceRoomSnapshot {
  return {
    code:            room.code,
    hostId:          room.hostId,
    status:          room.status,
    words:           room.words,
    countdownEndsAt: room.countdownEndsAt,
    startedAt:       room.startedAt,
    players:         room.players,
  };
}

function broadcast(room: InternalRaceRoom) {
  room.updatedAt = Date.now();
  const payload = `data: ${JSON.stringify(serializeRoom(room))}\n\n`;
  for (const res of room.clients) {
    try {
      res.write(payload);
    } catch {
      room.clients.delete(res);
    }
  }
}

export function createRaceRoom(host: { id: string; username: string }, wordCount = 30): RaceRoomSnapshot {
  pruneStaleRooms();
  const code = generateRoomCode();
  const safeCount = Math.min(60, Math.max(15, Math.floor(wordCount)));
  const room: InternalRaceRoom = {
    code,
    hostId:          host.id,
    status:          'waiting',
    words:           pickRaceWords(safeCount),
    countdownEndsAt: null,
    startedAt:       null,
    players: [{
      id:       host.id,
      username: host.username,
      progress: 0,
      wpm:      0,
      accuracy: 100,
      finished: false,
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

export function joinRaceRoom(code: string, player: { id: string; username: string }): RaceRoomSnapshot | null {
  const room = rooms.get(code.toUpperCase());
  if (!room) return null;

  const existing = room.players.find((p) => p.id === player.id);
  if (!existing) {
    if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
      throw Object.assign(new Error('Room is full'), { statusCode: 409, code: 'ROOM_FULL' });
    }
    room.players.push({
      id:       player.id,
      username: player.username,
      progress: 0,
      wpm:      0,
      accuracy: 100,
      finished: false,
    });
    broadcast(room);
  }
  return serializeRoom(room);
}

export function startRaceRoom(code: string, requesterId: string): RaceRoomSnapshot | null {
  const room = rooms.get(code.toUpperCase());
  if (!room) return null;
  if (room.hostId !== requesterId) {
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
      progress: 0,
      wpm:      0,
      accuracy: 100,
      finished: false,
      finishOrder:  undefined,
      finishTimeMs: undefined,
    }));
  }

  const countdownMs = 3000;
  room.status          = 'countdown';
  room.countdownEndsAt = Date.now() + countdownMs;
  room.startedAt       = null;
  broadcast(room);

  setTimeout(() => {
    const live = rooms.get(room.code);
    if (!live || live.status !== 'countdown') return;
    live.status    = 'racing';
    live.startedAt = Date.now();
    broadcast(live);
  }, countdownMs);

  return serializeRoom(room);
}

export function updateRaceProgress(
  code: string,
  playerId: string,
  update: { progress: number; wpm: number; accuracy: number; finished?: boolean },
): RaceRoomSnapshot | null {
  const room = rooms.get(code.toUpperCase());
  if (!room) return null;

  const player = room.players.find((p) => p.id === playerId);
  if (!player) return null;

  player.progress = Math.min(100, Math.max(0, Math.round(update.progress)));
  player.wpm      = Math.min(300, Math.max(0, Math.round(update.wpm)));
  player.accuracy = Math.min(100, Math.max(0, Math.round(update.accuracy)));

  if ((update.finished || player.progress >= 100) && !player.finished) {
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
  res.write(`data: ${JSON.stringify(serializeRoom(room))}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      room.clients.delete(res);
    }
  }, 15_000);

  return () => {
    clearInterval(heartbeat);
    room.clients.delete(res);
  };
}
