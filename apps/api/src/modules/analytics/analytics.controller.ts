import { Request, Response, NextFunction } from 'express';
import {
  getDashboardData,
  getWeakKeys,
  getUserAchievements,
  getLeaderboard,
  getDailyChallenge,
} from './analytics.service';

export async function handleGetDashboard(
  req: Request, res: Response, next: NextFunction,
): Promise<void> {
  try {
    const data = await getDashboardData(req.user!.sub);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function handleGetWeakKeys(
  req: Request, res: Response, next: NextFunction,
): Promise<void> {
  try {
    const data = await getWeakKeys(req.user!.sub);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function handleGetAchievements(
  req: Request, res: Response, next: NextFunction,
): Promise<void> {
  try {
    const data = await getUserAchievements(req.user!.sub);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function handleGetLeaderboard(
  req: Request, res: Response, next: NextFunction,
): Promise<void> {
  try {
    const period = req.query.period === 'daily' ? 'daily' : 'all';
    const metric = req.query.metric === 'xp' ? 'xp' : 'wpm';
    const data = await getLeaderboard(period, metric, req.user?.sub);
    res.json({ success: true, data: { period, metric, entries: data } });
  } catch (err) { next(err); }
}

export async function handleGetDailyChallenge(
  req: Request, res: Response, next: NextFunction,
): Promise<void> {
  try {
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const data = getDailyChallenge(date);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}
