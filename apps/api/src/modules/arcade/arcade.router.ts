import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, optionalAuth } from '../../middleware/authMiddleware';
import { arcadeSubmitLimiter } from '../../middleware/rateLimiter';
import {
  submitArcadeRun,
  getArcadeLeaderboard,
  getMyArcadeSummary,
  ALLOWED_DIFFICULTIES_BY_GAME,
  type ArcadeGameId,
} from './arcade.service';

const router = Router();
const MAX_METADATA_BYTES = 4096;

const SubmitRunSchema = z.object({
  gameId:       z.enum(['terminal-breach', 'cadence']),
  difficulty:   z.string().trim().min(1).max(24),
  score:        z.number().min(0).max(500_000),
  rank:         z.enum(['S+', 'S', 'A', 'B', 'C']).optional(),
  stageReached: z.number().int().min(1).max(10),
  completed:    z.boolean(),
  wpm:          z.number().min(0).max(300),
  accuracy:     z.number().min(0).max(100),
  maxCombo:     z.number().int().min(0).max(10_000),
  metadata:     z.record(z.unknown()).optional(),
}).superRefine((data, ctx) => {
  const allowed = ALLOWED_DIFFICULTIES_BY_GAME[data.gameId];
  if (!allowed.includes(data.difficulty.toLowerCase())) {
    ctx.addIssue({
      code:    z.ZodIssueCode.custom,
      path:    ['difficulty'],
      message: `Invalid difficulty "${data.difficulty}" for ${data.gameId}`,
    });
  }
  if (data.metadata) {
    try {
      const size = Buffer.byteLength(JSON.stringify(data.metadata), 'utf8');
      if (size > MAX_METADATA_BYTES) {
        ctx.addIssue({
          code:    z.ZodIssueCode.custom,
          path:    ['metadata'],
          message: 'Metadata payload exceeds 4KB limit',
        });
      }
    } catch {
      ctx.addIssue({
        code:    z.ZodIssueCode.custom,
        path:    ['metadata'],
        message: 'Invalid metadata payload',
      });
    }
  }
});

router.post('/runs', requireAuth, arcadeSubmitLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = SubmitRunSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: {
          message: 'Invalid arcade run payload',
          code:    'VALIDATION_ERROR',
          details: parsed.error.flatten().fieldErrors,
        },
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
