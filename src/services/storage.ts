import type {
  BackupFilePayload,
  CharProgress,
  DailyActivity,
  MasteryLevel,
  QuizCompleteSummary,
  ReviewQuality,
  SentenceProgress,
  UserSettings,
  UserStore,
} from '../types/hanzi';

const STORAGE_KEY = 'hanzi_hsk_local_store_v1';

export const DEFAULT_SETTINGS: UserSettings = {
  showOutlineInQuiz: true,
  highlightRadical: true,
  animationSpeed: 1,
  defaultHskFilter: 'all',
  hideCharInQuiz: false,
  showSentencePinyin: true,
  showSentenceTranslation: true,
};

export function createEmptyStore(): UserStore {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    progressByChar: {},
    mnemonicsByChar: {},
    sentenceProgressById: {},
    dailyActivity: {},
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function getLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createInitialCharProgress(char: string): CharProgress {
  return {
    char,
    repetitions: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    nextReviewAt: null,
    lastReviewedAt: null,
    reviews: 0,
    quizAttempts: 0,
    quizPasses: 0,
    totalStrokesDrawn: 0,
    totalMistakes: 0,
    bestMistakes: null,
    favorite: false,
  };
}

export function getMasteryLevel(progress?: CharProgress): MasteryLevel {
  if (!progress || progress.reviews === 0) return 'new';
  if (progress.intervalDays >= 21 && progress.repetitions >= 3) return 'mastered';
  if (progress.intervalDays >= 7) return 'reviewing';
  return 'learning';
}

export function isDueForReview(progress?: CharProgress, now = Date.now()): boolean {
  if (!progress || !progress.nextReviewAt) return true;
  return new Date(progress.nextReviewAt).getTime() <= now;
}

/**
 * Calcula la vista previa del siguiente intervalo SM-2 para mostrar en los botones de repaso.
 */
export function previewNextInterval(progress: CharProgress | undefined, quality: ReviewQuality): string {
  const prev = progress ?? createInitialCharProgress('');
  const { intervalDays } = computeNextSm2(prev, quality);
  if (intervalDays === 0) return 'Hoy';
  if (intervalDays === 1) return '1 día';
  return `${intervalDays} días`;
}

function computeNextSm2(prev: CharProgress, quality: ReviewQuality): {
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
} {
  let repetitions = prev.repetitions;
  let intervalDays = prev.intervalDays;
  let easeFactor = prev.easeFactor || 2.5;

  if (quality === 1) {
    // Otra vez: reiniciar repeticiones
    repetitions = 0;
    intervalDays = 0;
    easeFactor = Math.max(1.3, easeFactor - 0.2);
  } else if (quality === 2) {
    // Difícil
    repetitions = Math.max(1, repetitions);
    intervalDays = intervalDays === 0 ? 1 : Math.max(1, Math.round(intervalDays * 1.2));
    easeFactor = Math.max(1.3, easeFactor - 0.15);
  } else if (quality === 3) {
    // Bien
    repetitions += 1;
    if (repetitions === 1) intervalDays = 1;
    else if (repetitions === 2) intervalDays = 4;
    else intervalDays = Math.max(2, Math.round(intervalDays * easeFactor));
  } else {
    // Fácil
    repetitions += 1;
    if (repetitions === 1) intervalDays = 3;
    else if (repetitions === 2) intervalDays = 7;
    else intervalDays = Math.max(4, Math.round(intervalDays * easeFactor * 1.25));
    easeFactor = Math.min(3.0, easeFactor + 0.12);
  }

  return {
    repetitions,
    intervalDays,
    easeFactor: Number(easeFactor.toFixed(2)),
  };
}

export function applyReviewToStore(
  store: UserStore,
  char: string,
  quality: ReviewQuality,
): UserStore {
  const now = new Date();
  const prev = store.progressByChar[char] ?? createInitialCharProgress(char);
  const { repetitions, intervalDays, easeFactor } = computeNextSm2(prev, quality);

  const nextReviewDate = new Date(now);
  if (intervalDays === 0) {
    // Repetir en la misma sesión (10 minutos después)
    nextReviewDate.setMinutes(nextReviewDate.getMinutes() + 10);
  } else {
    nextReviewDate.setDate(nextReviewDate.getDate() + intervalDays);
    nextReviewDate.setHours(4, 0, 0, 0);
  }

  const updatedProgress: CharProgress = {
    ...prev,
    repetitions,
    intervalDays,
    easeFactor,
    reviews: prev.reviews + 1,
    lastReviewedAt: now.toISOString(),
    nextReviewAt: nextReviewDate.toISOString(),
  };

  const todayKey = getLocalDateKey(now);
  const prevDay = store.dailyActivity[todayKey] ?? {
    date: todayKey,
    reviews: 0,
    quizzesCompleted: 0,
    strokesDrawn: 0,
    mistakes: 0,
  };

  return {
    ...store,
    updatedAt: now.toISOString(),
    progressByChar: {
      ...store.progressByChar,
      [char]: updatedProgress,
    },
    dailyActivity: {
      ...store.dailyActivity,
      [todayKey]: {
        ...prevDay,
        reviews: prevDay.reviews + 1,
      },
    },
  };
}

export function applyQuizResultToStore(
  store: UserStore,
  summary: QuizCompleteSummary,
): UserStore {
  const now = new Date();
  const prev = store.progressByChar[summary.char] ?? createInitialCharProgress(summary.char);
  const passedCleanly = summary.totalMistakes <= Math.max(1, Math.floor(summary.totalStrokes * 0.25));
  const bestMistakes =
    prev.bestMistakes === null
      ? summary.totalMistakes
      : Math.min(prev.bestMistakes, summary.totalMistakes);

  const updatedProgress: CharProgress = {
    ...prev,
    quizAttempts: prev.quizAttempts + 1,
    quizPasses: prev.quizPasses + (passedCleanly ? 1 : 0),
    totalStrokesDrawn: prev.totalStrokesDrawn + summary.totalStrokes,
    totalMistakes: prev.totalMistakes + summary.totalMistakes,
    bestMistakes,
    lastReviewedAt: now.toISOString(),
  };

  const todayKey = getLocalDateKey(now);
  const prevDay = store.dailyActivity[todayKey] ?? {
    date: todayKey,
    reviews: 0,
    quizzesCompleted: 0,
    strokesDrawn: 0,
    mistakes: 0,
  };

  return {
    ...store,
    updatedAt: now.toISOString(),
    progressByChar: {
      ...store.progressByChar,
      [summary.char]: updatedProgress,
    },
    dailyActivity: {
      ...store.dailyActivity,
      [todayKey]: {
        ...prevDay,
        quizzesCompleted: prevDay.quizzesCompleted + 1,
        strokesDrawn: prevDay.strokesDrawn + summary.totalStrokes,
        mistakes: prevDay.mistakes + summary.totalMistakes,
      },
    },
  };
}

export function applySentenceAnswerToStore(
  store: UserStore,
  sentenceId: number,
  isCorrect: boolean,
): UserStore {
  const now = new Date();
  const key = String(sentenceId);
  const prev = store.sentenceProgressById[key] ?? {
    id: sentenceId,
    attempts: 0,
    correct: 0,
    lastAnsweredAt: null,
  };

  const todayKey = getLocalDateKey(now);
  const prevDay = store.dailyActivity[todayKey] ?? {
    date: todayKey,
    reviews: 0,
    quizzesCompleted: 0,
    strokesDrawn: 0,
    mistakes: 0,
    sentenceAnswered: 0,
    sentenceCorrect: 0,
  };

  return {
    ...store,
    updatedAt: now.toISOString(),
    sentenceProgressById: {
      ...store.sentenceProgressById,
      [key]: {
        id: sentenceId,
        attempts: prev.attempts + 1,
        correct: prev.correct + (isCorrect ? 1 : 0),
        lastAnsweredAt: now.toISOString(),
      },
    },
    dailyActivity: {
      ...store.dailyActivity,
      [todayKey]: {
        ...prevDay,
        sentenceAnswered: (prevDay.sentenceAnswered ?? 0) + 1,
        sentenceCorrect: (prevDay.sentenceCorrect ?? 0) + (isCorrect ? 1 : 0),
      },
    },
  };
}

export function loadUserStore(): UserStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyStore();
    const parsed = JSON.parse(raw) as Partial<UserStore>;
    return normalizeUserStore(parsed);
  } catch {
    return createEmptyStore();
  }
}

export function saveUserStore(store: UserStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Evitar crash si storage está lleno o restringido
  }
}

function normalizeUserStore(raw: Partial<UserStore>): UserStore {
  const empty = createEmptyStore();

  const progressByChar: Record<string, CharProgress> = {};
  if (raw.progressByChar && typeof raw.progressByChar === 'object') {
    for (const [char, item] of Object.entries(raw.progressByChar)) {
      if (!item || typeof item !== 'object') continue;
      const base = createInitialCharProgress(char);
      progressByChar[char] = {
        ...base,
        char,
        repetitions: Number.isFinite(item.repetitions) ? Math.max(0, Number(item.repetitions)) : 0,
        intervalDays: Number.isFinite(item.intervalDays) ? Math.max(0, Number(item.intervalDays)) : 0,
        easeFactor: Number.isFinite(item.easeFactor) ? Math.max(1.3, Number(item.easeFactor)) : 2.5,
        nextReviewAt: typeof item.nextReviewAt === 'string' ? item.nextReviewAt : null,
        lastReviewedAt: typeof item.lastReviewedAt === 'string' ? item.lastReviewedAt : null,
        reviews: Number.isFinite(item.reviews) ? Math.max(0, Number(item.reviews)) : 0,
        quizAttempts: Number.isFinite(item.quizAttempts) ? Math.max(0, Number(item.quizAttempts)) : 0,
        quizPasses: Number.isFinite(item.quizPasses) ? Math.max(0, Number(item.quizPasses)) : 0,
        totalStrokesDrawn: Number.isFinite(item.totalStrokesDrawn)
          ? Math.max(0, Number(item.totalStrokesDrawn))
          : 0,
        totalMistakes: Number.isFinite(item.totalMistakes) ? Math.max(0, Number(item.totalMistakes)) : 0,
        bestMistakes:
          item.bestMistakes !== null && Number.isFinite(item.bestMistakes)
            ? Math.max(0, Number(item.bestMistakes))
            : null,
        favorite: Boolean(item.favorite),
      };
    }
  }

  const mnemonicsByChar: Record<string, string> = {};
  if (raw.mnemonicsByChar && typeof raw.mnemonicsByChar === 'object') {
    for (const [char, text] of Object.entries(raw.mnemonicsByChar)) {
      if (typeof text === 'string' && text.trim().length > 0) {
        mnemonicsByChar[char] = text.trim();
      }
    }
  }

  const sentenceProgressById: Record<string, SentenceProgress> = {};
  if (raw.sentenceProgressById && typeof raw.sentenceProgressById === 'object') {
    for (const [idKey, item] of Object.entries(raw.sentenceProgressById)) {
      if (!item || typeof item !== 'object') continue;
      const numericId = Number(item.id ?? idKey);
      if (!Number.isFinite(numericId)) continue;
      sentenceProgressById[String(numericId)] = {
        id: numericId,
        attempts: Math.max(0, Number(item.attempts) || 0),
        correct: Math.max(0, Number(item.correct) || 0),
        lastAnsweredAt: typeof item.lastAnsweredAt === 'string' ? item.lastAnsweredAt : null,
      };
    }
  }

  const dailyActivity: Record<string, DailyActivity> = {};
  if (raw.dailyActivity && typeof raw.dailyActivity === 'object') {
    for (const [dateKey, day] of Object.entries(raw.dailyActivity)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !day || typeof day !== 'object') continue;
      dailyActivity[dateKey] = {
        date: dateKey,
        reviews: Math.max(0, Number(day.reviews) || 0),
        quizzesCompleted: Math.max(0, Number(day.quizzesCompleted) || 0),
        strokesDrawn: Math.max(0, Number(day.strokesDrawn) || 0),
        mistakes: Math.max(0, Number(day.mistakes) || 0),
        sentenceAnswered: Math.max(0, Number(day.sentenceAnswered) || 0),
        sentenceCorrect: Math.max(0, Number(day.sentenceCorrect) || 0),
      };
    }
  }

  const settings: UserSettings = {
    ...DEFAULT_SETTINGS,
    ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
  };

  return {
    version: 1,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : empty.updatedAt,
    progressByChar,
    mnemonicsByChar,
    sentenceProgressById,
    dailyActivity,
    settings,
  };
}

/**
 * Construye el JSON de copia de seguridad listo para exportar.
 */
export function buildBackupPayload(store: UserStore): BackupFilePayload {
  const practicedChars = Object.values(store.progressByChar).filter(
    (p) => p.reviews > 0 || p.quizAttempts > 0 || p.favorite,
  ).length;
  const mnemonicsCount = Object.values(store.mnemonicsByChar).filter((m) => m.trim().length > 0).length;
  const activityDays = Object.values(store.dailyActivity).filter(
    (d) => d.reviews > 0 || d.quizzesCompleted > 0 || (d.sentenceAnswered ?? 0) > 0,
  ).length;

  return {
    app: 'hanzi-hsk-pwa',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    summary: {
      practicedChars,
      mnemonicsCount,
      activityDays,
    },
    data: store,
  };
}

export interface BackupValidationResult {
  ok: boolean;
  error?: string;
  store?: UserStore;
  exportedAt?: string;
  summary?: {
    practicedChars: number;
    mnemonicsCount: number;
    activityDays: number;
  };
}

/**
 * Valida un archivo JSON de copia de seguridad antes de importarlo.
 */
export function validateBackupJson(jsonText: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'El archivo no contiene un JSON válido.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Estructura de copia de seguridad no reconocida.' };
  }

  const obj = parsed as Record<string, unknown>;

  // Aceptar formato envuelto { app, schemaVersion, data } o UserStore directo
  const rawStore =
    obj.app === 'hanzi-hsk-pwa' && obj.data && typeof obj.data === 'object'
      ? (obj.data as Partial<UserStore>)
      : 'progressByChar' in obj || 'mnemonicsByChar' in obj
        ? (obj as Partial<UserStore>)
        : null;

  if (!rawStore) {
    return {
      ok: false,
      error: 'El JSON no corresponde a una copia de seguridad de Hanzi HSK 1–2.',
    };
  }

  const normalized = normalizeUserStore(rawStore);
  const practicedChars = Object.values(normalized.progressByChar).filter(
    (p) => p.reviews > 0 || p.quizAttempts > 0 || p.favorite,
  ).length;
  const mnemonicsCount = Object.keys(normalized.mnemonicsByChar).length;
  const activityDays = Object.keys(normalized.dailyActivity).length;

  return {
    ok: true,
    store: normalized,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : normalized.updatedAt,
    summary: {
      practicedChars,
      mnemonicsCount,
      activityDays,
    },
  };
}

/**
 * Fusiona una copia de seguridad importada con el estado actual sin perder datos existentes.
 */
export function mergeUserStores(current: UserStore, incoming: UserStore): UserStore {
  const mergedProgress: Record<string, CharProgress> = { ...current.progressByChar };
  for (const [char, inc] of Object.entries(incoming.progressByChar)) {
    const cur = mergedProgress[char];
    if (!cur) {
      mergedProgress[char] = inc;
      continue;
    }
    const curTime = cur.lastReviewedAt ? new Date(cur.lastReviewedAt).getTime() : 0;
    const incTime = inc.lastReviewedAt ? new Date(inc.lastReviewedAt).getTime() : 0;
    const newer = incTime >= curTime ? inc : cur;

    mergedProgress[char] = {
      ...newer,
      reviews: Math.max(cur.reviews, inc.reviews),
      quizAttempts: Math.max(cur.quizAttempts, inc.quizAttempts),
      quizPasses: Math.max(cur.quizPasses, inc.quizPasses),
      totalStrokesDrawn: Math.max(cur.totalStrokesDrawn, inc.totalStrokesDrawn),
      totalMistakes: Math.max(cur.totalMistakes, inc.totalMistakes),
      bestMistakes:
        cur.bestMistakes === null
          ? inc.bestMistakes
          : inc.bestMistakes === null
            ? cur.bestMistakes
            : Math.min(cur.bestMistakes, inc.bestMistakes),
      favorite: cur.favorite || inc.favorite,
    };
  }

  const mergedMnemonics: Record<string, string> = {
    ...current.mnemonicsByChar,
    ...incoming.mnemonicsByChar,
  };

  const mergedSentences: Record<string, SentenceProgress> = {
    ...current.sentenceProgressById,
  };
  for (const [idKey, inc] of Object.entries(incoming.sentenceProgressById ?? {})) {
    const cur = mergedSentences[idKey];
    if (!cur) {
      mergedSentences[idKey] = inc;
    } else {
      const curT = cur.lastAnsweredAt ? new Date(cur.lastAnsweredAt).getTime() : 0;
      const incT = inc.lastAnsweredAt ? new Date(inc.lastAnsweredAt).getTime() : 0;
      mergedSentences[idKey] = {
        id: inc.id,
        attempts: Math.max(cur.attempts, inc.attempts),
        correct: Math.max(cur.correct, inc.correct),
        lastAnsweredAt: incT >= curT ? inc.lastAnsweredAt : cur.lastAnsweredAt,
      };
    }
  }

  const mergedActivity: Record<string, DailyActivity> = { ...current.dailyActivity };
  for (const [dateKey, incDay] of Object.entries(incoming.dailyActivity)) {
    const curDay = mergedActivity[dateKey];
    if (!curDay) {
      mergedActivity[dateKey] = incDay;
    } else {
      mergedActivity[dateKey] = {
        date: dateKey,
        reviews: Math.max(curDay.reviews, incDay.reviews),
        quizzesCompleted: Math.max(curDay.quizzesCompleted, incDay.quizzesCompleted),
        strokesDrawn: Math.max(curDay.strokesDrawn, incDay.strokesDrawn),
        mistakes: Math.max(curDay.mistakes, incDay.mistakes),
        sentenceAnswered: Math.max(curDay.sentenceAnswered ?? 0, incDay.sentenceAnswered ?? 0),
        sentenceCorrect: Math.max(curDay.sentenceCorrect ?? 0, incDay.sentenceCorrect ?? 0),
      };
    }
  }

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    progressByChar: mergedProgress,
    mnemonicsByChar: mergedMnemonics,
    sentenceProgressById: mergedSentences,
    dailyActivity: mergedActivity,
    settings: { ...current.settings, ...incoming.settings },
  };
}

/**
 * Calcula racha actual y mejor racha histórica en días consecutivos con actividad.
 */
export function computeStreaks(dailyActivity: Record<string, DailyActivity>): {
  currentStreak: number;
  bestStreak: number;
} {
  const activeDates = Object.values(dailyActivity)
    .filter((d) => d.reviews > 0 || d.quizzesCompleted > 0 || (d.sentenceAnswered ?? 0) > 0)
    .map((d) => d.date)
    .sort();

  if (activeDates.length === 0) {
    return { currentStreak: 0, bestStreak: 0 };
  }

  const activeSet = new Set(activeDates);

  // Racha actual (cuenta desde hoy o desde ayer si hoy aún no se ha practicado)
  let currentStreak = 0;
  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);

  if (!activeSet.has(getLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (activeSet.has(getLocalDateKey(cursor))) {
    currentStreak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Mejor racha histórica
  let bestStreak = 1;
  let run = 1;
  for (let i = 1; i < activeDates.length; i += 1) {
    const prevDate = new Date(`${activeDates[i - 1]}T12:00:00`);
    const curDate = new Date(`${activeDates[i]}T12:00:00`);
    const diffDays = Math.round((curDate.getTime() - prevDate.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays === 1) {
      run += 1;
      if (run > bestStreak) bestStreak = run;
    } else {
      run = 1;
    }
  }

  return { currentStreak, bestStreak: Math.max(bestStreak, currentStreak) };
}
