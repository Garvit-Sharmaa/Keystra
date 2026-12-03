import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, optionalAuth } from '../../middleware/authMiddleware';
import {
  submitArcadeRun,
  getArcadeLeaderboard,
  getMyArcadeSummary,
  type ArcadeGameId,
} from './arcade.service';

const router = Router();

const SubmitRunSchema = z.object({
  gameId:       z.enum(['terminal-breach', 'cadence']),
  difficulty:   z.string().trim().min(1).max(24),
  score:        z.number().min(0).max(5_000_000),
  rank:         z.enum(['S+', 'S', 'A', 'B', 'C']),
  stageReached: z.number().int().min(1).max(20),
  completed:    z.boolean(),
  wpm:          z.number().min(0).max(350),
  accuracy:     z.number().min(0).max(100),
  maxCombo:     z.number().int().min(0).max(100_000),
  metadata:     z.record(z.unknown()).optional(),
});

router.post('/runs', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = SubmitRunSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { message: 'Invalid arcade run payload', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    const result = await submitArcadeRun(req.user!.sub, parsed.data);
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.get('/leaderboard', optionalAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawGame = String(req.query.gameId ?? 'terminal-breach');
    if (rawGame !== 'terminal-breach' && rawGame !== 'cadence') {
      res.status(400).json({
        success: false,
        error: { message: 'Invalid gameId', code: 'VALIDATION_ERROR' },
      });
      return;
    }
    const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty : undefined;
    const limit      = Math.min(50, Math.max(1, Number(req.query.limit) || 25));

    const entries = await getArcadeLeaderboard(rawGame as ArcadeGameId, difficulty, limit, req.user?.sub);
    res.json({ success: true, data: { gameId: rawGame, entries } });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const summary = await getMyArcadeSummary(req.user!.sub);
    res.json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
});

export default router;
