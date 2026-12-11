import type { HanziEntry, UserStore, XpMetrics } from '../types/hanzi';
import { computeStreaks, getLocalDateKey, getMasteryLevel } from './storage';

const RANK_TIERS = [
  { minXp: 0, title: 'Principiante' },
  { minXp: 250, title: 'Aprendiz del Trazo' },
  { minXp: 800, title: 'Escriba HSK 1' },
  { minXp: 1800, title: 'Calígrafo' },
  { minXp: 3500, title: 'Erudito HSK 2' },
  { minXp: 6500, title: 'Maestro Hanzi' },
  { minXp: 11000, title: 'Gran Maestro' },
];

/**
 * Devuelve la fecha del lunes de la semana actual en formato local `YYYY-MM-DD`.
 * Se usa para reiniciar de forma justa el ranking semanal cada lunes.
 */
export function getCurrentWeekKey(now = new Date()): string {
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  const day = d.getDay(); // 0=Domingo, 1=Lunes, ..., 6=Sábado
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  return getLocalDateKey(d);
}

export function getRankTier(totalXp: number): XpMetrics['tier'] {
  let idx = 0;
  for (let i = 0; i < RANK_TIERS.length; i += 1) {
    if (totalXp >= RANK_TIERS[i].minXp) {
      idx = i;
    }
  }
  const current = RANK_TIERS[idx];
  const next = RANK_TIERS[idx + 1] ?? null;

  if (!next) {
    return {
      title: current.title,
      nextTitle: null,
      nextThreshold: null,
      progressPct: 100,
    };
  }

  const span = next.minXp - current.minXp;
  const gained = totalXp - current.minXp;
  const progressPct = Math.max(0, Math.min(100, Math.round((gained / span) * 100)));

  return {
    title: current.title,
    nextTitle: next.title,
    nextThreshold: next.minXp,
    progressPct,
  };
}

/**
 * Calcula los XP combinados y todas las métricas para el ranking de clase:
 *   - +10 XP por cada repaso SM-2
 *   - +25 XP por cada Quiz completado
 *   - Bonus de precisión en quizzes: +12 XP/quiz si precisión >= 90 %, +6 XP/quiz si >= 75 %
 *   - +30 XP por Hanzi dominado y +10 XP por Hanzi en consolidación
 *   - +15 XP por cada día de racha diaria actual
 */
export function computeLeaderboardMetrics(items: HanziEntry[], store: UserStore): XpMetrics {
  const hskMap = new Map(items.map((i) => [i.char, i.hskLevel]));

  let masteredCount = 0;
  let reviewingCount = 0;
  let hsk1Mastered = 0;
  let hsk2Mastered = 0;
  let practicedCount = 0;
  let totalReviews = 0;
  let totalQuizzes = 0;
  let totalStrokes = 0;
  let totalMistakes = 0;

  for (const [char, p] of Object.entries(store.progressByChar)) {
    if (!hskMap.has(char)) continue;
    if (p.reviews > 0 || p.quizAttempts > 0) practicedCount += 1;

    totalReviews += p.reviews;
    totalQuizzes += p.quizAttempts;
    totalStrokes += p.totalStrokesDrawn;
    totalMistakes += p.totalMistakes;

    const mastery = getMasteryLevel(p);
    if (mastery === 'mastered') {
      masteredCount += 1;
      if (hskMap.get(char) === 1) hsk1Mastered += 1;
      else hsk2Mastered += 1;
    } else if (mastery === 'reviewing') {
      reviewingCount += 1;
    }
  }

  const quizAccuracy =
    totalStrokes > 0 ? Math.round((totalStrokes / (totalStrokes + totalMistakes)) * 100) : 0;

  const { currentStreak, bestStreak } = computeStreaks(store.dailyActivity);

  let sentencesAttempted = 0;
  let sentencesCorrect = 0;
  for (const sp of Object.values(store.sentenceProgressById ?? {})) {
    sentencesAttempted += sp.attempts;
    sentencesCorrect += sp.correct;
  }

  const reviewsXp = totalReviews * 10;
  const quizzesXp = totalQuizzes * 25;
  const accuracyBonusXp =
    totalQuizzes === 0
      ? 0
      : quizAccuracy >= 90
        ? totalQuizzes * 12
        : quizAccuracy >= 75
          ? totalQuizzes * 6
          : 0;
  const masteryXp = masteredCount * 30 + reviewingCount * 10;
  const streakXp = currentStreak * 15;
  const sentencesXp = sentencesCorrect * 15;

  const totalXp = reviewsXp + quizzesXp + accuracyBonusXp + masteryXp + streakXp + sentencesXp;

  // XP de la semana actual (desde el lunes local hasta hoy)
  const weekKey = getCurrentWeekKey();
  let weeklyXp = 0;
  for (const day of Object.values(store.dailyActivity)) {
    if (day.date < weekKey) continue;
    const dayAttempts = day.strokesDrawn + day.mistakes;
    const dayAcc = dayAttempts > 0 ? day.strokesDrawn / dayAttempts : 0;
    const dayAccuracyBonus =
      day.quizzesCompleted === 0
        ? 0
        : dayAcc >= 0.9
          ? day.quizzesCompleted * 12
          : dayAcc >= 0.75
            ? day.quizzesCompleted * 6
            : 0;
    weeklyXp +=
      day.reviews * 10 +
      day.quizzesCompleted * 25 +
      dayAccuracyBonus +
      (day.sentenceCorrect ?? 0) * 15;
  }

  return {
    totalXp,
    weeklyXp,
    weekKey,
    masteredCount,
    reviewingCount,
    hsk1Mastered,
    hsk2Mastered,
    practicedCount,
    quizAccuracy,
    currentStreak,
    bestStreak,
    totalReviews,
    totalQuizzes,
    sentencesAttempted,
    sentencesCorrect,
    breakdown: {
      reviewsXp,
      quizzesXp,
      accuracyBonusXp,
      masteryXp,
      streakXp,
      sentencesXp,
    },
    tier: getRankTier(totalXp),
  };
}
