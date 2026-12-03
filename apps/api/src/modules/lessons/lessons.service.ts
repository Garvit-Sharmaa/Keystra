/**
 * lessons.service.ts — Business logic for lesson retrieval and text generation.
 */

import { pool }                 from '../../config/database';
import { MASTER_DICTIONARY }    from '../../data/dictionary';
import {
  CURRICULUM,
  getLessonById,
} from '../../services/lesson/curriculum';
import { generateSessionPayload } from '../../services/lesson/generationEngine';
import { createError }            from '../../middleware/errorHandler';
import { listCompletedChapters }  from './chapterProgress.service';
import { isLessonConfigUnlocked, type LessonConfig } from '@keystra/shared';


export interface LessonListItem {
  id:            string;
  name:          string;
  description:   string;
  stage:         number;
  targetKeys:    string[];
  allowedCount:  number;    // length of allowedKeys — useful for progress UI
  baseDifficulty:number;
  wordCount:     number;
  locked:        boolean;
}

export interface GeneratedPayload {
  lessonId:          string;
  text:              string;
  words:             string[];
  wordCount:         number;
  targetKeysCovered: string[];
  weakKeysCovered:   string[];
  config: {
    allowedKeys:   string[];
    targetKeys:    string[];
    baseDifficulty:number;
  };
}

async function getUserWeakKeyChars(userId: string): Promise<string[]> {
  try {
    const { rows } = await pool.query<{ key_char: string }>(
      `SELECT key_char
         FROM weak_keys
        WHERE user_id = $1
          AND error_rate > 0.05        -- only keys with meaningful error rate
        ORDER BY error_rate DESC
        LIMIT 10`,
      [userId],
    );
    return rows.map((r) => r.key_char);
  } catch {
    // Non-fatal — new users have no weak key data
    return [];
  }
}

async function getCompletedChapterIds(userId: string): Promise<Set<string>> {
  try {
    const rows = await listCompletedChapters(userId);
    return new Set(rows.map((r) => r.chapterId));
  } catch {
    return new Set();
  }
}

/** Return the full generator preset list with lock status derived from chapter_progress. */
export async function listLessons(userId?: string): Promise<LessonListItem[]> {
  const completedIds = userId ? await getCompletedChapterIds(userId) : new Set<string>();

  return CURRICULUM.map((l) => ({
    id:             l.id,
    name:           l.name,
    description:    l.description ?? '',
    stage:          l.stage ?? 0,
    targetKeys:     l.targetKeys,
    allowedCount:   l.allowedKeys.length,
    baseDifficulty: l.baseDifficulty,
    wordCount:      l.wordCount ?? 25,
    locked:         !isLessonConfigUnlocked(l.id, completedIds),
  }));
}

/** Generate an adaptive practice session for a specific lesson generator preset. */
export async function generateLesson(
  lessonId: string,
  userId:   string,
): Promise<GeneratedPayload> {
  const config = getLessonById(lessonId);
  if (!config) {
    throw createError(`Lesson "${lessonId}" not found`, 404, 'LESSON_NOT_FOUND');
  }

  // Enforce lock check strictly against chapter_progress (single source of truth)
  const completedIds = await getCompletedChapterIds(userId);
  if (!isLessonConfigUnlocked(lessonId, completedIds)) {
    throw createError(`Lesson "${lessonId}" is locked for this user.`, 403, 'LESSON_LOCKED');
  }

  // Fetch user-specific weak keys for adaptive weighting
  const weakKeyChars = await getUserWeakKeyChars(userId);

  // For lesson 10 (mastery), treat ALL weak keys as target keys
  // by ensuring the weak pool is populated even when targetKeys is empty.
  const effectiveConfig: LessonConfig =
    config.targetKeys.length === 0 && weakKeyChars.length > 0
      ? { ...config, targetKeys: weakKeyChars }
      : config;

  const result = generateSessionPayload({
    config:       effectiveConfig,
    dictionary:   MASTER_DICTIONARY as string[],
    weakKeyChars,
  });

  return {
    lessonId:          result.lessonId,
    text:              result.text,
    words:             result.words,
    wordCount:         result.words.length,
    targetKeysCovered: result.targetKeysCovered,
    weakKeysCovered:   result.weakKeysCovered,
    config: {
      allowedKeys:    config.allowedKeys,
      targetKeys:     config.targetKeys,
      baseDifficulty: config.baseDifficulty,
    },
  };
}
