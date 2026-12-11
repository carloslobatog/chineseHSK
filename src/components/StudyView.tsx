import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Shuffle,
  Star,
  Volume2,
  BookMarked,
  CheckCircle2,
} from 'lucide-react';
import type {
  CharProgress,
  HanziEntry,
  QuizCompleteSummary,
  ReviewQuality,
  UserSettings,
  UserStore,
} from '../types/hanzi';
import {
  getMasteryLevel,
  isDueForReview,
  previewNextInterval,
} from '../services/storage';
import { getToneColorClass, getToneLabelEs, isSpeechAvailable, speakChinese } from '../utils/pinyin';
import { HanziCanvas, type CanvasMode } from './HanziCanvas';
import { MnemonicEditor } from './MnemonicEditor';

export type StudyQueueFilter = 'due' | 'new' | 'hard' | 'favorites' | 'all';
export type HskFilter = 'all' | '1' | '2';

interface StudyViewProps {
  items: HanziEntry[];
  store: UserStore;
  selectedChar: string | null;
  onSelectChar: (char: string) => void;
  hskFilter: HskFilter;
  onHskFilterChange: (filter: HskFilter) => void;
  queueFilter: StudyQueueFilter;
  onQueueFilterChange: (filter: StudyQueueFilter) => void;
  onRecordReview: (char: string, quality: ReviewQuality) => void;
  onRecordQuiz: (summary: QuizCompleteSummary) => void;
  onSaveMnemonic: (char: string, text: string) => void;
  onToggleFavorite: (char: string) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onBackToMenu: () => void;
  onOpenCatalog: () => void;
}

const MASTERY_LABELS: Record<ReturnType<typeof getMasteryLevel>, string> = {
  new: 'Nuevo',
  learning: 'Aprendiendo',
  reviewing: 'Consolidando',
  mastered: 'Dominado',
};

export function StudyView({
  items,
  store,
  selectedChar,
  onSelectChar,
  hskFilter,
  onHskFilterChange,
  queueFilter,
  onQueueFilterChange,
  onRecordReview,
  onRecordQuiz,
  onSaveMnemonic,
  onToggleFavorite,
  onUpdateSettings,
  onBackToMenu,
  onOpenCatalog,
}: StudyViewProps) {
  const [canvasMode, setCanvasMode] = useState<CanvasMode>('quiz');
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [showAllReadings, setShowAllReadings] = useState(false);
  const [lastQuizResult, setLastQuizResult] = useState<QuizCompleteSummary | null>(null);
  const [reviewToast, setReviewToast] = useState<string | null>(null);

  const availableChars = useMemo(() => new Set(items.map((i) => i.char)), [items]);

  // Filtrar mazo según nivel HSK y cola de estudio
  const queueItems = useMemo(() => {
    const byHsk = items.filter((item) =>
      hskFilter === 'all' ? true : String(item.hskLevel) === hskFilter,
    );

    const now = Date.now();
    let filtered = byHsk.filter((item) => {
      const progress = store.progressByChar[item.char];
      switch (queueFilter) {
        case 'due':
          return isDueForReview(progress, now);
        case 'new':
          return !progress || progress.reviews === 0;
        case 'hard':
          return Boolean(
            progress &&
              (progress.totalMistakes >= 2 ||
                (progress.reviews > 0 && progress.easeFactor < 2.2)),
          );
        case 'favorites':
          return Boolean(progress?.favorite);
        default:
          return true;
      }
    });

    if (queueFilter === 'hard') {
      filtered = [...filtered].sort((a, b) => {
        const pa = store.progressByChar[a.char];
        const pb = store.progressByChar[b.char];
        return (pb?.totalMistakes ?? 0) - (pa?.totalMistakes ?? 0);
      });
    } else if (queueFilter === 'due') {
      // Priorizar repasos vencidos que ya se empezaron antes que nuevos puros
      filtered = [...filtered].sort((a, b) => {
        const pa = store.progressByChar[a.char];
        const pb = store.progressByChar[b.char];
        const aStarted = pa && pa.reviews > 0 ? 0 : 1;
        const bStarted = pb && pb.reviews > 0 ? 0 : 1;
        if (aStarted !== bStarted) return aStarted - bStarted;
        return a.id - b.id;
      });
    }

    if (shuffleSeed > 0) {
      const copy = [...filtered];
      let seed = shuffleSeed;
      for (let i = copy.length - 1; i > 0; i -= 1) {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        const j = seed % (i + 1);
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    }

    return filtered;
  }, [items, hskFilter, queueFilter, store.progressByChar, shuffleSeed]);

  // Determinar carácter actual
  const currentIndex = useMemo(() => {
    if (queueItems.length === 0) return -1;
    if (selectedChar) {
      const idx = queueItems.findIndex((i) => i.char === selectedChar);
      if (idx !== -1) return idx;
    }
    return 0;
  }, [queueItems, selectedChar]);

  const currentEntry: HanziEntry | null = useMemo(() => {
    if (selectedChar) {
      const exact = items.find((i) => i.char === selectedChar);
      if (exact) return exact;
    }
    return queueItems[0] ?? items[0] ?? null;
  }, [items, queueItems, selectedChar]);

  // Sincronizar cuando cambia el carácter
  useEffect(() => {
    setShowAllReadings(false);
    setLastQuizResult(null);
  }, [currentEntry?.char]);

  const currentProgress: CharProgress | undefined = currentEntry
    ? store.progressByChar[currentEntry.char]
    : undefined;
  const mastery = getMasteryLevel(currentProgress);

  const recommendedQuality: ReviewQuality | null = useMemo(() => {
    if (!lastQuizResult || !currentEntry || lastQuizResult.char !== currentEntry.char) {
      return null;
    }
    if (lastQuizResult.totalMistakes === 0) return 4;
    if (lastQuizResult.totalMistakes <= 2) return 3;
    if (lastQuizResult.totalMistakes <= 4) return 2;
    return 1;
  }, [lastQuizResult, currentEntry]);

  const goRelative = (delta: number) => {
    if (queueItems.length === 0) return;
    const baseIdx = currentIndex === -1 ? 0 : currentIndex;
    const nextIdx = (baseIdx + delta + queueItems.length) % queueItems.length;
    onSelectChar(queueItems[nextIdx].char);
  };

  const handleRate = (quality: ReviewQuality) => {
    if (!currentEntry) return;
    const nextChar =
      queueItems.length > 1
        ? queueItems[((currentIndex === -1 ? 0 : currentIndex) + 1) % queueItems.length].char
        : null;

    onRecordReview(currentEntry.char, quality);
    const labels: Record<ReviewQuality, string> = {
      1: 'Se volverá a mostrar pronto',
      2: `Programado · ${previewNextInterval(currentProgress, 2)}`,
      3: `¡Bien! · Próximo repaso en ${previewNextInterval(currentProgress, 3)}`,
      4: `¡Fácil! · Próximo repaso en ${previewNextInterval(currentProgress, 4)}`,
    };
    setReviewToast(labels[quality]);
    window.setTimeout(() => setReviewToast(null), 2200);

    if (nextChar && nextChar !== currentEntry.char) {
      onSelectChar(nextChar);
    }
  };

  const handleQuizCompleted = (summary: QuizCompleteSummary) => {
    setLastQuizResult(summary);
    onRecordQuiz(summary);
  };

  const speechReady = isSpeechAvailable();
  const isCharHidden =
    canvasMode === 'quiz' && store.settings.hideCharInQuiz && !lastQuizResult;

  if (!currentEntry) {
    return (
      <div className="empty-state-card">
        <p>No se encontraron caracteres para mostrar.</p>
      </div>
    );
  }

  return (
    <div className="study-view">
      {/* Barra compacta de filtros de sesión */}
      <div className="study-toolbar">
        <div className="toolbar-group">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBackToMenu}>
            <ArrowLeft size={15} />
            <span>Menú</span>
          </button>

          <div className="segmented-control" role="group" aria-label="Filtrar por nivel HSK">
            {(['all', '1', '2'] as HskFilter[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                className={hskFilter === lvl ? 'is-active' : ''}
                onClick={() => onHskFilterChange(lvl)}
              >
                {lvl === 'all' ? 'HSK 1–2' : `HSK ${lvl}`}
              </button>
            ))}
          </div>

          <select
            className="select-pill"
            aria-label="Cola de repaso"
            value={queueFilter}
            onChange={(e) => onQueueFilterChange(e.target.value as StudyQueueFilter)}
          >
            <option value="due">Pendientes de repaso</option>
            <option value="new">Solo nuevos</option>
            <option value="hard">Con más errores</option>
            <option value="favorites">Favoritos</option>
            <option value="all">Todos los Hanzi</option>
          </select>

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onOpenCatalog}
            title="Abrir catálogo buscable de 346 Hanzi"
          >
            <BookOpen size={14} />
            <span>Catálogo</span>
          </button>
        </div>

        <div className="toolbar-group toolbar-nav">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setShuffleSeed((s) => s + 1)}
            title="Mezclar cola de repaso"
            aria-label="Mezclar cola de repaso"
          >
            <Shuffle size={16} />
          </button>

          <span className="queue-counter">
            {queueItems.length > 0
              ? `${currentIndex >= 0 ? currentIndex + 1 : 1} / ${queueItems.length}`
              : '0 en cola'}
          </span>

          <div className="nav-pair">
            <button
              type="button"
              className="icon-btn"
              onClick={() => goRelative(-1)}
              disabled={queueItems.length <= 1}
              aria-label="Carácter anterior"
              title="Carácter anterior"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => goRelative(1)}
              disabled={queueItems.length <= 1}
              aria-label="Carácter siguiente"
              title="Carácter siguiente"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>

      {queueItems.length === 0 && (
        <div className="inline-notice">
          <span>
            No hay caracteres en esta cola ({queueFilter === 'due' ? 'todo repasado al día' : 'sin resultados'}).
            Mostrando <strong>{currentEntry.char}</strong> o cambia el filtro.
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onQueueFilterChange('all')}
          >
            Ver todos
          </button>
        </div>
      )}

      {/* Cabecera del Hanzi actual (Pinyin, significados CC-CEDICT y ejemplos HSK) */}
      <article className="hanzi-hero-card">
        <div className="hero-glyph-column">
          <div className={`hero-glyph-box ${isCharHidden ? 'is-concealed' : ''}`}>
            <span className="hero-glyph" lang="zh-Hans">
              {isCharHidden ? '？' : currentEntry.char}
            </span>
          </div>

          {canvasMode === 'quiz' && (
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() =>
                onUpdateSettings({ hideCharInQuiz: !store.settings.hideCharInQuiz })
              }
              title="Ocultar el carácter durante el quiz para practicar de memoria"
            >
              {store.settings.hideCharInQuiz ? <Eye size={13} /> : <EyeOff size={13} />}
              <span>{store.settings.hideCharInQuiz ? 'Mostrar Hanzi' : 'Modo memoria'}</span>
            </button>
          )}
        </div>

        <div className="hero-info-column">
          <div className="hero-top-row">
            <div className="hero-badges">
              <span className={`hsk-badge is-hsk${currentEntry.hskLevel}`}>
                HSK {currentEntry.hskLevel}
              </span>
              <span className={`mastery-pill is-${mastery}`}>{MASTERY_LABELS[mastery]}</span>
              <span className="stroke-badge">{currentEntry.strokeCount} trazos</span>
              {currentEntry.traditional.length > 0 && (
                <span className="trad-badge" title="Forma tradicional (CC-CEDICT)">
                  Trad. {currentEntry.traditional.join(' / ')}
                </span>
              )}
            </div>

            <div className="hero-actions">
              {speechReady && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => speakChinese(currentEntry.char)}
                  title="Escuchar pronunciación (síntesis local zh-CN)"
                  aria-label={`Pronunciar ${currentEntry.char}`}
                >
                  <Volume2 size={17} />
                </button>
              )}
              <button
                type="button"
                className={`icon-btn ${currentProgress?.favorite ? 'is-favorited' : ''}`}
                onClick={() => onToggleFavorite(currentEntry.char)}
                title={currentProgress?.favorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}
                aria-label="Marcar como favorito"
              >
                <Star size={17} fill={currentProgress?.favorite ? 'currentColor' : 'none'} />
              </button>
            </div>
          </div>

          <div className="hero-pinyin-row">
            <span
              className={`hero-pinyin ${getToneColorClass(currentEntry.tone)}`}
              title={getToneLabelEs(currentEntry.tone)}
            >
              {currentEntry.pinyin}
            </span>
            <span className="tone-caption">{getToneLabelEs(currentEntry.tone)}</span>
          </div>

          <p className="hero-definition">{currentEntry.definition}</p>

          {currentEntry.meanings.length > 0 && (
            <ul className="cedict-meanings">
              {currentEntry.meanings.slice(0, 3).map((m, idx) => (
                <li key={idx}>{m}</li>
              ))}
            </ul>
          )}

          {/* Otras lecturas de CC-CEDICT si el carácter es polifónico */}
          {currentEntry.readings.length > 1 && (
            <div className="extra-readings">
              <button
                type="button"
                className="text-link-btn"
                onClick={() => setShowAllReadings((v) => !v)}
              >
                <BookMarked size={14} />
                <span>
                  {showAllReadings
                    ? 'Ocultar otras lecturas CC-CEDICT'
                    : `+${currentEntry.readings.length - 1} lecturas más en CC-CEDICT`}
                </span>
              </button>
              {showAllReadings && (
                <div className="readings-list">
                  {currentEntry.readings.slice(1).map((r) => (
                    <div key={r.numbered} className="reading-row">
                      <span className={`reading-pinyin ${getToneColorClass(r.tone)}`}>
                        {r.pinyin}
                      </span>
                      <span className="reading-def">{r.meanings.slice(0, 2).join('; ')}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Vocabulario HSK 1–2 de ejemplo */}
          {currentEntry.examples.length > 0 && (
            <div className="examples-strip">
              <span className="examples-label">En HSK 1–2:</span>
              <div className="examples-chips">
                {currentEntry.examples.map((ex) => (
                  <button
                    key={ex.word}
                    type="button"
                    className="example-chip"
                    onClick={() => speechReady && speakChinese(ex.word)}
                    title={`${ex.word} (${ex.pinyin}) — ${ex.meaning}`}
                  >
                    <strong lang="zh-Hans">{ex.word}</strong>
                    <span className="ex-pinyin">{ex.pinyin}</span>
                    <span className="ex-meaning">{ex.meaning}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </article>

      {/* Componente principal <HanziCanvas> con animación, quiz y panel de radical/descomposición */}
      <HanziCanvas
        entry={currentEntry}
        mode={canvasMode}
        onModeChange={setCanvasMode}
        showOutlineInQuiz={store.settings.showOutlineInQuiz}
        onToggleOutlineInQuiz={() =>
          onUpdateSettings({ showOutlineInQuiz: !store.settings.showOutlineInQuiz })
        }
        highlightRadical={store.settings.highlightRadical}
        onToggleHighlightRadical={() =>
          onUpdateSettings({ highlightRadical: !store.settings.highlightRadical })
        }
        animationSpeed={store.settings.animationSpeed}
        onAnimationSpeedChange={(speed) => onUpdateSettings({ animationSpeed: speed })}
        availableChars={availableChars}
        onSelectComponentChar={(char) => onSelectChar(char)}
        onQuizComplete={handleQuizCompleted}
      />

      {/* Editor inline de mnemotecnia personal */}
      <MnemonicEditor
        entry={currentEntry}
        value={store.mnemonicsByChar[currentEntry.char] ?? ''}
        onSave={onSaveMnemonic}
      />

      {/* Barra de autoevaluación de repaso espaciado (SM-2) */}
      <section className="review-bar-card" aria-label="Registrar repaso">
        <div className="review-bar-head">
          <div>
            <h3>¿Qué tal lo recordaste?</h3>
            <p className="muted-note">
              {recommendedQuality
                ? 'Sugerencia marcada según tus errores en el quiz.'
                : 'Registra tu repaso para programar la siguiente práctica.'}
            </p>
          </div>
          {reviewToast && (
            <span className="review-toast">
              <CheckCircle2 size={15} />
              <span>{reviewToast}</span>
            </span>
          )}
        </div>

        <div className="rating-grid">
          {(
            [
              { q: 1 as ReviewQuality, label: 'Otra vez', cls: 'is-again' },
              { q: 2 as ReviewQuality, label: 'Difícil', cls: 'is-hard' },
              { q: 3 as ReviewQuality, label: 'Bien', cls: 'is-good' },
              { q: 4 as ReviewQuality, label: 'Fácil', cls: 'is-easy' },
            ] as const
          ).map((btn) => (
            <button
              key={btn.q}
              type="button"
              className={`rating-btn ${btn.cls} ${recommendedQuality === btn.q ? 'is-recommended' : ''}`}
              onClick={() => handleRate(btn.q)}
            >
              <span className="rating-label">{btn.label}</span>
              <span className="rating-interval">
                {previewNextInterval(currentProgress, btn.q)}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
