import { Router } from 'express';
import { requireAuth, optionalAuth } from '../../middleware/authMiddleware';
import {
  handleGetDashboard,
  handleGetWeakKeys,
  handleGetAchievements,
  handleGetLeaderboard,
  handleGetDailyChallenge,
} from './analytics.controller';

const router = Router();

router.get('/dashboard',       requireAuth,  handleGetDashboard);
router.get('/weak-keys',       requireAuth,  handleGetWeakKeys);
router.get('/achievements',    requireAuth,  handleGetAchievements);
router.get('/leaderboard',     optionalAuth, handleGetLeaderboard);
router.get('/daily-challenge', optionalAuth, handleGetDailyChallenge);

export default router;
