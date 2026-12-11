export interface HanziRadical {
  char: string;
  number: number | null;
  pinyin: string | null;
  nameEs: string | null;
  radStrokesCount: number;
}

export interface HanziComponent {
  char: string;
  isRadical: boolean;
  role: 'radical' | 'semantic' | 'phonetic' | 'component';
  pinyin: string | null;
  meaning: string | null;
}

export interface HanziDecomposition {
  ids: string | null;
  structureSymbol: string | null;
  structureLabelEs: string;
  components: HanziComponent[];
}

export interface HanziEtymology {
  type: string | null;
  typeEs: string | null;
  hint: string | null;
  semantic: string | null;
  phonetic: string | null;
}

export interface HanziReading {
  pinyin: string;
  numbered: string;
  tone: number;
  meanings: string[];
}

export interface HanziExample {
  word: string;
  pinyin: string;
  meaning: string;
  hskLevel: 1 | 2;
}

export interface HanziEntry {
  id: number;
  char: string;
  hskLevel: 1 | 2;
  hsk3Level: 1 | 2 | null;
  pinyin: string;
  pinyinPlain: string;
  tone: number;
  definition: string;
  meanings: string[];
  traditional: string[];
  strokeCount: number;
  radical: HanziRadical;
  decomposition: HanziDecomposition;
  etymology: HanziEtymology | null;
  readings: HanziReading[];
  examples: HanziExample[];
}

export interface HanziDataset {
  schemaVersion: number;
  generatedAt: string;
  sources: {
    hsk: string;
    makeMeAHanzi: string;
    cedict: string;
  };
  stats: {
    total: number;
    hsk1: number;
    hsk2: number;
  };
  items: HanziEntry[];
}

export interface CharStrokeData {
  strokes: string[];
  medians: number[][][];
  radStrokes?: number[];
}

export interface StrokesBundle {
  schemaVersion: number;
  generatedAt: string;
  count: number;
  chars: Record<string, CharStrokeData>;
}

export type MasteryLevel = 'new' | 'learning' | 'reviewing' | 'mastered';

export type ReviewQuality = 1 | 2 | 3 | 4; // 1: Otra vez, 2: Difícil, 3: Bien, 4: Fácil

export interface CharProgress {
  char: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  nextReviewAt: string | null;
  lastReviewedAt: string | null;
  reviews: number;
  quizAttempts: number;
  quizPasses: number;
  totalStrokesDrawn: number;
  totalMistakes: number;
  bestMistakes: number | null;
  favorite: boolean;
}

export interface DailyActivity {
  date: string; // YYYY-MM-DD en zona local
  reviews: number;
  quizzesCompleted: number;
  strokesDrawn: number;
  mistakes: number;
  sentenceAnswered?: number;
  sentenceCorrect?: number;
}

export interface SentenceOption {
  hanzi: string;
  pinyin: string;
  meaningEs: string;
}

export interface SentenceEntry {
  id: number;
  hskLevel: 1 | 2;
  category: string;
  sentence: string;
  fullSentence: string;
  pinyin: string;
  fullPinyin: string;
  translationEs: string;
  answer: string;
  answerPinyin: string;
  answerMeaningEs: string;
  options: SentenceOption[];
  explanationEs: string;
}

export interface SentenceDataset {
  schemaVersion: number;
  generatedAt: string;
  stats: {
    total: number;
    hsk1: number;
    hsk2: number;
  };
  items: SentenceEntry[];
}

export interface SentenceProgress {
  id: number;
  attempts: number;
  correct: number;
  lastAnsweredAt: string | null;
}

export interface UserSettings {
  showOutlineInQuiz: boolean;
  highlightRadical: boolean;
  animationSpeed: number;
  defaultHskFilter: 'all' | '1' | '2';
  hideCharInQuiz: boolean;
  showSentencePinyin: boolean;
  showSentenceTranslation: boolean;
}

export interface UserStore {
  version: number;
  updatedAt: string;
  progressByChar: Record<string, CharProgress>;
  mnemonicsByChar: Record<string, string>;
  sentenceProgressById: Record<string, SentenceProgress>;
  dailyActivity: Record<string, DailyActivity>;
  settings: UserSettings;
}

export interface BackupFilePayload {
  app: 'hanzi-hsk-pwa';
  schemaVersion: number;
  exportedAt: string;
  summary: {
    practicedChars: number;
    mnemonicsCount: number;
    activityDays: number;
  };
  data: UserStore;
}

export interface QuizCompleteSummary {
  char: string;
  totalStrokes: number;
  totalMistakes: number;
  backwardsMistakes: number;
  mistakeStrokes: number[];
}

export interface StrokeCacheStatus {
  ready: boolean;
  cachedCount: number;
  expectedCount: number;
  source: 'memory' | 'idb' | 'bundle' | 'empty';
  lastSyncedAt: string | null;
}

export type LeaderboardFilter = 'weekly' | 'total' | 'mastered' | 'streak';
export type LeaderboardScope = 'class' | 'global';

export interface AuthUserSummary {
  id: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
}

export interface XpMetrics {
  totalXp: number;
  weeklyXp: number;
  weekKey: string;
  masteredCount: number;
  reviewingCount: number;
  hsk1Mastered: number;
  hsk2Mastered: number;
  practicedCount: number;
  quizAccuracy: number;
  currentStreak: number;
  bestStreak: number;
  totalReviews: number;
  totalQuizzes: number;
  sentencesAttempted: number;
  sentencesCorrect: number;
  breakdown: {
    reviewsXp: number;
    quizzesXp: number;
    accuracyBonusXp: number;
    masteryXp: number;
    streakXp: number;
    sentencesXp: number;
  };
  tier: {
    title: string;
    nextTitle: string | null;
    nextThreshold: number | null;
    progressPct: number;
  };
}

export interface LeaderboardProfile {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  class_code: string;
  total_xp: number;
  weekly_xp: number;
  week_key: string;
  mastered_count: number;
  hsk1_mastered: number;
  hsk2_mastered: number;
  practiced_count: number;
  quiz_accuracy: number;
  current_streak: number;
  best_streak: number;
  total_reviews: number;
  total_quizzes: number;
  updated_at: string;
}

export type CloudSyncState = 'idle' | 'syncing' | 'synced' | 'pending' | 'error';

