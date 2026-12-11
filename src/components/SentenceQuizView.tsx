import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Languages,
  Pencil,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  SentenceEntry,
  SentenceOption,
  UserSettings,
  UserStore,
} from '../types/hanzi';
import { isSpeechAvailable, speakChinese } from '../utils/pinyin';
import type { HskFilter } from './StudyView';

type RoundLength = 10 | 20 | 'all';

interface QuestionInstance {
  entry: SentenceEntry;
  shuffledOptions: SentenceOption[];
}

interface AnsweredRecord {
  entry: SentenceEntry;
  chosen: string;
  isCorrect: boolean;
}

interface SentenceQuizViewProps {
  sentences: SentenceEntry[];
  availableHanzi: Set<string>;
  store: UserStore;
  levelFilter: HskFilter;
  onLevelFilterChange: (level: HskFilter) => void;
  onRecordAnswer: (sentenceId: number, isCorrect: boolean) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onPracticeHanziChar: (char: string) => void;
  onBackToMenu: () => void;
  onOpenRanking: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

function shuffleArray<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildRoundQuestions(
  pool: SentenceEntry[],
  store: UserStore,
  roundLength: RoundLength,
): QuestionInstance[] {
  if (pool.length === 0) return [];

  // Priorizar frases aún no acertadas o con menor tasa de acierto, mezclando cada grupo
  const unseen: SentenceEntry[] = [];
  const struggling: SentenceEntry[] = [];
  const solved: SentenceEntry[] = [];

  for (const s of pool) {
    const prog = store.sentenceProgressById?.[String(s.id)];
    if (!prog || prog.attempts === 0) {
      unseen.push(s);
    } else if (prog.correct === 0 || prog.correct / prog.attempts < 0.7) {
      struggling.push(s);
    } else {
      solved.push(s);
    }
  }

  const ordered = [
    ...shuffleArray(struggling),
    ...shuffleArray(unseen),
    ...shuffleArray(solved),
  ];

  const sliced = roundLength === 'all' ? ordered : ordered.slice(0, roundLength);

  return sliced.map((entry) => ({
    entry,
    shuffledOptions: shuffleArray(entry.options),
  }));
}

export function SentenceQuizView({
  sentences,
  availableHanzi,
  store,
  levelFilter,
  onLevelFilterChange,
  onRecordAnswer,
  onUpdateSettings,
  onPracticeHanziChar,
  onBackToMenu,
  onOpenRanking,
}: SentenceQuizViewProps) {
  const [roundLength, setRoundLength] = useState<RoundLength>(10);
  const [questions, setQuestions] = useState<QuestionInstance[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [history, setHistory] = useState<AnsweredRecord[]>([]);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [bestRoundStreak, setBestRoundStreak] = useState(0);
  const [roundFinished, setRoundFinished] = useState(false);

  const filteredPool = useMemo(
    () =>
      sentences.filter((s) =>
        levelFilter === 'all' ? true : String(s.hskLevel) === levelFilter,
      ),
    [sentences, levelFilter],
  );

  const startNewRound = useCallback(
    (customPool?: SentenceEntry[], customLen?: RoundLength) => {
      const targetPool = customPool ?? filteredPool;
      const targetLen = customLen ?? roundLength;
      const nextQuestions = buildRoundQuestions(targetPool, store, targetLen);
      setQuestions(nextQuestions);
      setCurrentIdx(0);
      setSelectedOption(null);
      setHistory([]);
      setCurrentStreak(0);
      setBestRoundStreak(0);
      setRoundFinished(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredPool, roundLength],
  );

  // Construir nueva ronda al cambiar nivel o longitud
  useEffect(() => {
    startNewRound(filteredPool, roundLength);
  }, [filteredPool, roundLength, startNewRound]);

  const activeQuestion = questions[currentIdx] ?? null;
  const hasAnswered = selectedOption !== null;
  const isCurrentCorrect = activeQuestion ? selectedOption === activeQuestion.entry.answer : false;

  const handleSelectOption = useCallback(
    (hanzi: string) => {
      if (!activeQuestion || selectedOption !== null) return;
      const isCorrect = hanzi === activeQuestion.entry.answer;
      setSelectedOption(hanzi);
      onRecordAnswer(activeQuestion.entry.id, isCorrect);
      setHistory((prev) => [...prev, { entry: activeQuestion.entry, chosen: hanzi, isCorrect }]);

      if (isCorrect) {
        setCurrentStreak((prev) => {
          const next = prev + 1;
          setBestRoundStreak((best) => Math.max(best, next));
          return next;
        });
      } else {
        setCurrentStreak(0);
      }
    },
    [activeQuestion, selectedOption, onRecordAnswer],
  );

  const handleNext = useCallback(() => {
    if (!hasAnswered) return;
    if (currentIdx + 1 >= questions.length) {
      setRoundFinished(true);
    } else {
      setCurrentIdx((i) => i + 1);
      setSelectedOption(null);
    }
  }, [hasAnswered, currentIdx, questions.length]);

  // Atajos de teclado: 1-4 para elegir opción y Enter/Espacio para avanzar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (roundFinished || !activeQuestion) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (!hasAnswered) {
        const keyMap: Record<string, number> = {
          '1': 0,
          '2': 1,
          '3': 2,
          '4': 3,
          a: 0,
          b: 1,
          c: 2,
          d: 3,
        };
        const idx = keyMap[e.key.toLowerCase()];
        if (idx !== undefined && activeQuestion.shuffledOptions[idx]) {
          e.preventDefault();
          handleSelectOption(activeQuestion.shuffledOptions[idx].hanzi);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleNext();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [roundFinished, activeQuestion, hasAnswered, handleSelectOption, handleNext]);

  const correctCount = useMemo(
    () => history.filter((h) => h.isCorrect).length,
    [history],
  );
  const missedItems = useMemo(
    () => history.filter((h) => !h.isCorrect),
    [history],
  );
  const speechReady = isSpeechAvailable();

  const practiceableChars = useMemo(() => {
    if (!activeQuestion) return [];
    const unique = Array.from(new Set(Array.from(activeQuestion.entry.answer)));
    return unique.filter((ch) => availableHanzi.has(ch));
  }, [activeQuestion, availableHanzi]);

  const renderSentenceParts = (entry: SentenceEntry) => {
    const [before, after = ''] = entry.sentence.split('___');
    return (
      <p className="sentence-prompt" lang="zh-Hans">
        <span>{before}</span>
        <span
          className={`sentence-blank ${
            hasAnswered ? (isCurrentCorrect ? 'is-correct' : 'is-wrong') : ''
          }`}
        >
          {hasAnswered ? selectedOption : '＿＿'}
        </span>
        {hasAnswered && !isCurrentCorrect && (
          <span className="sentence-correction" title="Respuesta correcta">
            {entry.answer}
          </span>
        )}
        <span>{after}</span>
      </p>
    );
  };

  return (
    <div className="sentence-quiz-view">
      {/* Barra superior de configuración de ronda */}
      <div className="study-toolbar">
        <div className="toolbar-group">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBackToMenu}>
            <ArrowLeft size={15} />
            <span>Menú</span>
          </button>

          <div className="segmented-control" role="group" aria-label="Nivel HSK de frases">
            {(['all', '1', '2'] as HskFilter[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                className={levelFilter === lvl ? 'is-active' : ''}
                onClick={() => onLevelFilterChange(lvl)}
              >
                {lvl === 'all' ? 'HSK 1–2' : `HSK ${lvl}`}
              </button>
            ))}
          </div>

          <select
            className="select-pill"
            aria-label="Número de frases por ronda"
            value={String(roundLength)}
            onChange={(e) => {
              const val = e.target.value;
              setRoundLength(val === 'all' ? 'all' : (Number(val) as 10 | 20));
            }}
          >
            <option value="10">Ronda de 10</option>
            <option value="20">Ronda de 20</option>
            <option value="all">Todas ({filteredPool.length})</option>
          </select>
        </div>

        <div className="toolbar-group toolbar-nav">
          <button
            type="button"
            className={`btn btn-secondary btn-sm ${store.settings.showSentencePinyin ? 'is-toggled' : ''}`}
            onClick={() =>
              onUpdateSettings({ showSentencePinyin: !store.settings.showSentencePinyin })
            }
            title="Mostrar u ocultar el pinyin antes de responder"
          >
            {store.settings.showSentencePinyin ? <Eye size={14} /> : <EyeOff size={14} />}
            <span>Pinyin</span>
          </button>

          <button
            type="button"
            className={`btn btn-secondary btn-sm ${store.settings.showSentenceTranslation ? 'is-toggled' : ''}`}
            onClick={() =>
              onUpdateSettings({
                showSentenceTranslation: !store.settings.showSentenceTranslation,
              })
            }
            title="Mostrar u ocultar la traducción al español"
          >
            <Languages size={14} />
            <span>ES</span>
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() => startNewRound()}
            title="Mezclar y empezar nueva ronda"
            aria-label="Nueva ronda"
          >
            <RotateCcw size={15} />
          </button>
        </div>
      </div>

      {/* Pantalla de resumen final de ronda */}
      {roundFinished ? (
        <section className="section-card sentence-summary-card">
          <div className="summary-trophy-badge">
            <Trophy size={26} />
          </div>
          <h2>¡Ronda completada!</h2>
          <p className="muted-note">
            {correctCount === questions.length
              ? '¡Pleno impecable! Has acertado todas las frases.'
              : correctCount >= Math.ceil(questions.length * 0.75)
                ? '¡Muy buen nivel! Sigue así para dominar todo HSK 1–2.'
                : 'Buen entrenamiento. Repasa las frases falladas para fijarlas.'}
          </p>

          <div className="summary-kpi-strip">
            <div>
              <strong>
                {correctCount}/{questions.length}
              </strong>
              <span>Aciertos</span>
            </div>
            <div>
              <strong>
                {questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0}%
              </strong>
              <span>Precisión</span>
            </div>
            <div>
              <strong className="is-cinnabar">+{correctCount * 15} XP</strong>
              <span>Ganados</span>
            </div>
            <div>
              <strong className="is-amber">🔥 {bestRoundStreak}</strong>
              <span>Mejor racha</span>
            </div>
          </div>

          <div className="summary-actions-row">
            {missedItems.length > 0 && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  startNewRound(
                    missedItems.map((m) => m.entry),
                    'all',
                  )
                }
              >
                <RotateCcw size={15} />
                <span>Repasar {missedItems.length} falladas</span>
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={() => startNewRound()}>
              <Sparkles size={15} />
              <span>Nueva ronda</span>
            </button>
            <button type="button" className="btn btn-ghost" onClick={onOpenRanking}>
              <Trophy size={15} />
              <span>Ver ranking</span>
            </button>
          </div>

          {missedItems.length > 0 && (
            <div className="missed-review-list">
              <h3>Frases para repasar ({missedItems.length})</h3>
              {missedItems.map(({ entry, chosen }) => (
                <div key={entry.id} className="missed-sentence-item">
                  <div className="missed-sentence-top">
                    <strong lang="zh-Hans">{entry.fullSentence}</strong>
                    <span className="missed-chosen-tag">
                      Elegiste: <span lang="zh-Hans">{chosen}</span> · Correcta:{' '}
                      <strong lang="zh-Hans">{entry.answer}</strong>
                    </span>
                  </div>
                  <p className="missed-sentence-sub">
                    {entry.fullPinyin} — {entry.translationEs}
                  </p>
                  <p className="muted-note">{entry.explanationEs}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : !activeQuestion ? (
        <div className="empty-state-card">
          <p>No hay frases disponibles para este filtro.</p>
        </div>
      ) : (
        /* Tarjeta activa del juego de 4 opciones */
        <article className="section-card sentence-stage-card">
          {/* Progreso y telemetría de la ronda */}
          <div className="sentence-stage-top">
            <div className="hero-badges">
              <span className={`hsk-badge is-hsk${activeQuestion.entry.hskLevel}`}>
                HSK {activeQuestion.entry.hskLevel}
              </span>
              <span className="meta-chip">{activeQuestion.entry.category}</span>
            </div>

            <div className="sentence-live-stats">
              {currentStreak >= 2 && (
                <span className="streak-live-pill">
                  <Flame size={13} /> {currentStreak} seguidas
                </span>
              )}
              <span className="xp-live-pill">+{correctCount * 15} XP</span>
              <span className="queue-counter">
                {currentIdx + 1} / {questions.length}
              </span>
            </div>
          </div>

          <div className="stacked-bar" aria-label="Progreso de la ronda">
            <div
              className="bar-seg is-jade"
              style={{
                width: `${Math.round(((currentIdx + (hasAnswered ? 1 : 0)) / questions.length) * 100)}%`,
              }}
            />
          </div>

          {/* Oración con hueco */}
          <div className="sentence-prompt-box">
            {renderSentenceParts(activeQuestion.entry)}

            {(store.settings.showSentencePinyin || hasAnswered) && (
              <p className="sentence-pinyin">
                {hasAnswered ? activeQuestion.entry.fullPinyin : activeQuestion.entry.pinyin}
              </p>
            )}

            {(store.settings.showSentenceTranslation || hasAnswered) && (
              <p className="sentence-translation">{activeQuestion.entry.translationEs}</p>
            )}

            {hasAnswered && speechReady && (
              <button
                type="button"
                className="btn btn-ghost btn-sm sentence-audio-btn"
                onClick={() => speakChinese(activeQuestion.entry.fullSentence)}
              >
                <Volume2 size={15} />
                <span>Escuchar frase completa</span>
              </button>
            )}
          </div>

          {/* 4 opciones */}
          <div className="sentence-options-grid" role="group" aria-label="Elige la opción correcta">
            {activeQuestion.shuffledOptions.map((opt, idx) => {
              const isCorrectOpt = opt.hanzi === activeQuestion.entry.answer;
              const isSelected = selectedOption === opt.hanzi;

              let stateClass = '';
              if (hasAnswered) {
                if (isCorrectOpt) stateClass = 'is-correct';
                else if (isSelected) stateClass = 'is-wrong';
                else stateClass = 'is-dimmed';
              }

              return (
                <button
                  key={opt.hanzi}
                  type="button"
                  disabled={hasAnswered}
                  className={`sentence-option-btn ${stateClass}`}
                  onClick={() => handleSelectOption(opt.hanzi)}
                >
                  <span className="option-letter">{OPTION_LETTERS[idx]}</span>
                  <div className="option-content">
                    <strong className="option-hanzi" lang="zh-Hans">
                      {opt.hanzi}
                    </strong>
                    {(store.settings.showSentencePinyin || hasAnswered) && (
                      <span className="option-pinyin">{opt.pinyin}</span>
                    )}
                    {hasAnswered && <span className="option-meaning">{opt.meaningEs}</span>}
                  </div>
                  {hasAnswered && isCorrectOpt && (
                    <CheckCircle2 size={18} className="option-status-icon is-ok" />
                  )}
                  {hasAnswered && isSelected && !isCorrectOpt && (
                    <XCircle size={18} className="option-status-icon is-err" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Panel de retroalimentación tras responder */}
          {hasAnswered ? (
            <div className={`sentence-feedback-box ${isCurrentCorrect ? 'is-ok' : 'is-err'}`}>
              <div className="sentence-feedback-head">
                <div className="sentence-feedback-title">
                  {isCurrentCorrect ? (
                    <>
                      <CheckCircle2 size={18} />
                      <span>¡Correcto! +15 XP</span>
                    </>
                  ) : (
                    <>
                      <XCircle size={18} />
                      <span>
                        La respuesta correcta es{' '}
                        <strong lang="zh-Hans">{activeQuestion.entry.answer}</strong> (
                        {activeQuestion.entry.answerPinyin})
                      </span>
                    </>
                  )}
                </div>

                <button type="button" className="btn btn-primary" onClick={handleNext}>
                  <span>
                    {currentIdx + 1 >= questions.length ? 'Ver resumen' : 'Siguiente frase'}
                  </span>
                  <ArrowRight size={16} />
                </button>
              </div>

              <p className="sentence-explanation">{activeQuestion.entry.explanationEs}</p>

              {practiceableChars.length > 0 && (
                <div className="practice-hanzi-links">
                  <span className="muted-note">Practicar escritura en el lienzo:</span>
                  {practiceableChars.map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={() => onPracticeHanziChar(ch)}
                    >
                      <Pencil size={12} />
                      <span lang="zh-Hans">{ch}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="keyboard-tip muted-note">
              Atajo de teclado: pulsa <kbd>1</kbd>–<kbd>4</kbd> para responder y <kbd>Enter</kbd>{' '}
              para continuar.
            </p>
          )}
        </article>
      )}
    </div>
  );
}
