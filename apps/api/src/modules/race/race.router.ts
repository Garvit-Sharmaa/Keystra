import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { optionalAuth } from '../../middleware/authMiddleware';
import { raceCreateLimiter } from '../../middleware/rateLimiter';
import {
  createRaceRoomWithAuth,
  getRaceRoom,
  joinRaceRoomWithAuth,
  startRaceRoom,
  updateRaceProgress,
  subscribeRaceRoom,
} from './race.service';

const router = Router();

const CreateRoomSchema = z.object({
  username:  z.string().trim().min(1).max(24).optional(),
  wordCount: z.number().int().min(15).max(60).optional(),
});

const JoinRoomSchema = z.object({
  username: z.string().trim().min(1).max(24).optional(),
  playerId: z.string().min(1).max(64).optional(),
});

const StartRoomSchema = z.object({
  playerId:    z.string().min(1).max(64).optional(),
  playerToken: z.string().min(1).max(128).optional(),
});

const ProgressSchema = z.object({
  playerId:    z.string().min(1).max(64).optional(),
  playerToken: z.string().min(1).max(128).optional(),
  progress:    z.number().min(0).max(100),
  wpm:         z.number().min(0).max(300),
  accuracy:    z.number().min(0).max(100),
  finished:    z.boolean().optional(),
});

router.post('/rooms', optionalAuth, raceCreateLimiter, (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = CreateRoomSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ success: false, error: { message: 'Invalid room options', code: 'VALIDATION_ERROR' } });
      return;
    }
    const username = req.user?.username ?? parsed.data.username ?? 'Host';
    const created  = createRaceRoomWithAuth(
      { authUserId: req.user?.sub, username },
      parsed.data.wordCount ?? 30,
    );
    res.status(201).json({ success: true, data: created });
  } catch (err) { next(err); }
});

router.get('/rooms/:code', optionalAuth, (req: Request, res: Response) => {
  const room = getRaceRoom(req.params.code);
  if (!room) {
    res.status(404).json({ success: false, error: { message: 'Race room not found', code: 'ROOM_NOT_FOUND' } });
    return;
  }
  res.json({ success: true, data: { room } });
});

router.post('/rooms/:code/join', optionalAuth, (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = JoinRoomSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ success: false, error: { message: 'Invalid join payload', code: 'VALIDATION_ERROR' } });
      return;
    }
    const username = req.user?.username ?? parsed.data.username ?? 'Guest';
    const joined   = joinRaceRoomWithAuth(req.params.code, {
      authUserId: req.user?.sub,
      playerId:   parsed.data.playerId,
      username,
    });
    if (!joined) {
      res.status(404).json({ success: false, error: { message: 'Race room not found', code: 'ROOM_NOT_FOUND' } });
      return;
    }
    res.json({ success: true, data: joined });
  } catch (err) { next(err); }
});

router.post('/rooms/:code/start', optionalAuth, (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = StartRoomSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ success: false, error: { message: 'Invalid start payload', code: 'VALIDATION_ERROR' } });
      return;
    }
    const room = startRaceRoom(req.params.code, parsed.data.playerId ?? '', {
      authUserId:  req.user?.sub,
      playerToken: parsed.data.playerToken,
    });
    if (!room) {
      res.status(404).json({ success: false, error: { message: 'Race room not found', code: 'ROOM_NOT_FOUND' } });
      return;
    }
    res.json({ success: true, data: { room } });
  } catch (err) { next(err); }
});

router.post('/rooms/:code/progress', optionalAuth, (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = ProgressSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ success: false, error: { message: 'Invalid progress payload', code: 'VALIDATION_ERROR' } });
      return;
    }
    const room = updateRaceProgress(
      req.params.code,
      parsed.data.playerId ?? '',
      parsed.data,
      {
        authUserId:    req.user?.sub,
        playerToken:   parsed.data.playerToken,
        requireRacing: true,
      },
    );
    if (!room) {
      res.status(404).json({ success: false, error: { message: 'Race room or player not found', code: 'ROOM_NOT_FOUND' } });
      return;
    }
    res.json({ success: true, data: { room } });
  } catch (err) { next(err); }
});

router.get('/rooms/:code/stream', (req: Request, res: Response) => {
  const code = req.params.code;
  if (!getRaceRoom(code)) {
    res.status(404).json({ success: false, error: { message: 'Race room not found', code: 'ROOM_NOT_FOUND' } });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const unsubscribe = subscribeRaceRoom(code, res);
  req.on('close', () => {
    unsubscribe?.();
  });
});

export default router;
