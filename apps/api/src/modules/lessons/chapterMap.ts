
import {
  ACADEMY_CURRICULUM_TEMPLATES,
  DifficultyModifiers,
  type ChapterType,
  type Difficulty,
} from '@keystra/shared';

export type ApiChapterType = ChapterType;
export type ApiDifficulty  = Difficulty;

export interface ApiChapterMeta {
  type:            ApiChapterType;
  lessonConfigId:  string;
  /** Base WPM threshold before difficulty scaling. undefined = no WPM gate */
  basePassingWpm?: number;
}

/**
 * Derived directly from @keystra/shared ACADEMY_CURRICULUM_TEMPLATES — single source of truth.
 */
export const CHAPTER_MAP = new Map<string, ApiChapterMeta>(
  ACADEMY_CURRICULUM_TEMPLATES.flatMap(({ chapters }) =>
    chapters.map((ch) => [
      ch.id,
      {
        type:           ch.type,
        lessonConfigId: ch.lessonConfigId,
        basePassingWpm: ch.basePassingWpm,
      },
    ]),
  ),
);

export const DIFFICULTY_MODIFIERS = DifficultyModifiers;
