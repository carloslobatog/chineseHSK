import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import HanziWriter, { type StrokeData } from 'hanzi-writer';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lightbulb,
  Pause,
  Pencil,
  Play,
  Repeat,
  RotateCcw,
  SkipForward,
  Sparkles,
  Layers,
  ArrowUpRight,
} from 'lucide-react';
import type { HanziEntry, QuizCompleteSummary } from '../types/hanzi';
import { offlineCharDataLoader, getLocalCharStrokeData } from '../services/charDataCache';

export type CanvasMode = 'animate' | 'quiz';

type StrokeStatus = 'pending' | 'active' | 'clean' | 'corrected';

interface HanziCanvasProps {
  entry: HanziEntry;
  mode: CanvasMode;
  onModeChange: (mode: CanvasMode) => void;
  showOutlineInQuiz: boolean;
  onToggleOutlineInQuiz: () => void;
  highlightRadical: boolean;
  onToggleHighlightRadical: () => void;
  animationSpeed: number;
  onAnimationSpeedChange: (speed: number) => void;
  availableChars?: Set<string>;
  onSelectComponentChar?: (char: string) => void;
  onQuizComplete?: (summary: QuizCompleteSummary) => void;
}

const STROKE_COLOR = '#1D1B18';
const RADICAL_COLOR = '#C23B2B';
const OUTLINE_COLOR = '#DDD5C7';
const HIGHLIGHT_COLOR = '#2D7A5E';
const DRAWING_COLOR = '#1D1B18';

export function HanziCanvas({
  entry,
  mode,
  onModeChange,
  showOutlineInQuiz,
  onToggleOutlineInQuiz,
  highlightRadical,
  onToggleHighlightRadical,
  animationSpeed,
  onAnimationSpeedChange,
  availableChars,
  onSelectComponentChar,
  onQuizComplete,
}: HanziCanvasProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const targetRef = useRef<HTMLDivElement | null>(null);
  const writerRef = useRef<HanziWriter | null>(null);
  const onQuizCompleteRef = useRef(onQuizComplete);
  onQuizCompleteRef.current = onQuizComplete;

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [radStrokes, setRadStrokes] = useState<number[]>([]);

  // Estado del modo animación
  const [isAnimating, setIsAnimating] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [activeStrokePreview, setActiveStrokePreview] = useState<number | null>(null);

  // Estado del modo quiz y detección de errores
  const [currentStrokeIdx, setCurrentStrokeIdx] = useState(0);
  const [strokeStatuses, setStrokeStatuses] = useState<StrokeStatus[]>([]);
  const [totalMistakes, setTotalMistakes] = useState(0);
  const [backwardsMistakes, setBackwardsMistakes] = useState(0);
  const [mistakesOnCurrentStroke, setMistakesOnCurrentStroke] = useState(0);
  const [mistakeStrokes, setMistakeStrokes] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<{
    tone: 'neutral' | 'error' | 'warning' | 'success';
    text: string;
  }>({
    tone: 'neutral',
    text: 'Dibuja el primer trazo respetando orden y dirección.',
  });
  const [quizSummary, setQuizSummary] = useState<QuizCompleteSummary | null>(null);

  // Refs mutables para los callbacks síncronos del quiz de HanziWriter
  const quizTrackerRef = useRef({
    totalMistakes: 0,
    backwardsMistakes: 0,
    mistakeStrokeSet: new Set<number>(),
    strokesCount: entry.strokeCount,
  });

  const radStrokeSet = useMemo(() => new Set(radStrokes), [radStrokes]);

  const triggerMistakeShake = useCallback(() => {
    const el = frameRef.current;
    if (!el) return;
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
    }
    el.classList.remove('shake-error');
    // Forzar reflow para reiniciar la animación CSS sin desmontar el SVG de HanziWriter
    void el.offsetWidth;
    el.classList.add('shake-error');
    shakeTimerRef.current = window.setTimeout(() => {
      el.classList.remove('shake-error');
      shakeTimerRef.current = null;
    }, 380);
  }, []);

  useEffect(() => {
    return () => {
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
      }
    };
  }, []);

  const resetQuizState = useCallback(
    (strokeCount: number) => {
      quizTrackerRef.current = {
        totalMistakes: 0,
        backwardsMistakes: 0,
        mistakeStrokeSet: new Set<number>(),
        strokesCount: strokeCount,
      };
      setCurrentStrokeIdx(0);
      setTotalMistakes(0);
      setBackwardsMistakes(0);
      setMistakesOnCurrentStroke(0);
      setMistakeStrokes([]);
      setQuizSummary(null);
      setStrokeStatuses(
        Array.from({ length: strokeCount }, (_, i) => (i === 0 ? 'active' : 'pending')),
      );
      setFeedback({
        tone: 'neutral',
        text: `Trazo 1 de ${strokeCount} · Dibuja dentro de la cuadrícula.`,
      });
    },
    [],
  );

  const startQuiz = useCallback(
    (writer: HanziWriter, strokeCount: number, charSymbol: string) => {
      resetQuizState(strokeCount);
      writer.quiz({
        showHintAfterMisses: 3,
        highlightOnComplete: true,
        leniency: 1.05,
        acceptBackwardsStrokes: false,
        onMistake: (strokeData: StrokeData) => {
          const tracker = quizTrackerRef.current;
          tracker.totalMistakes = strokeData.totalMistakes;
          tracker.mistakeStrokeSet.add(strokeData.strokeNum);
          if (strokeData.isBackwards) {
            tracker.backwardsMistakes += 1;
          }

          setTotalMistakes(strokeData.totalMistakes);
          setBackwardsMistakes(tracker.backwardsMistakes);
          setMistakesOnCurrentStroke(strokeData.mistakesOnStroke);
          setMistakeStrokes(Array.from(tracker.mistakeStrokeSet).sort((a, b) => a - b));
          triggerMistakeShake();

          const strokeNumber = strokeData.strokeNum + 1;
          if (strokeData.isBackwards) {
            setFeedback({
              tone: 'error',
              text: `Trazo ${strokeNumber} en sentido inverso · Invierte la dirección del trazo.`,
            });
          } else if (strokeData.mistakesOnStroke >= 3) {
            setFeedback({
              tone: 'warning',
              text: `Trazo ${strokeNumber} incorrecto (${strokeData.mistakesOnStroke} fallos) · Observa la pista en verde.`,
            });
          } else {
            setFeedback({
              tone: 'error',
              text: `Trazo ${strokeNumber} incorrecto · Intento ${strokeData.mistakesOnStroke}/3 antes de la pista automática.`,
            });
          }
        },
        onCorrectStroke: (strokeData: StrokeData) => {
          const nextIdx = strokeData.strokeNum + 1;
          const hadMistakes = strokeData.mistakesOnStroke > 0;
          setCurrentStrokeIdx(nextIdx);
          setMistakesOnCurrentStroke(0);

          setStrokeStatuses((prev) =>
            prev.map((st, idx) => {
              if (idx === strokeData.strokeNum) {
                return hadMistakes ? 'corrected' : 'clean';
              }
              if (idx === nextIdx) {
                return 'active';
              }
              return st;
            }),
          );

          if (strokeData.strokesRemaining > 0) {
            setFeedback({
              tone: 'success',
              text: `¡Trazo ${strokeData.strokeNum + 1} correcto! Siguiente: trazo ${nextIdx + 1} de ${strokeCount}.`,
            });
          }
        },
        onComplete: (summary) => {
          const tracker = quizTrackerRef.current;
          const finalSummary: QuizCompleteSummary = {
            char: charSymbol,
            totalStrokes: strokeCount,
            totalMistakes: summary.totalMistakes,
            backwardsMistakes: tracker.backwardsMistakes,
            mistakeStrokes: Array.from(tracker.mistakeStrokeSet).sort((a, b) => a - b),
          };
          setQuizSummary(finalSummary);
          setCurrentStrokeIdx(strokeCount);
          setFeedback({
            tone: 'success',
            text:
              summary.totalMistakes === 0
                ? `¡Perfecto! ${strokeCount}/${strokeCount} trazos sin ningún error.`
                : `¡Completado con ${summary.totalMistakes} ${summary.totalMistakes === 1 ? 'error' : 'errores'}!`,
          });
          onQuizCompleteRef.current?.(finalSummary);
        },
      });
    },
    [resetQuizState, triggerMistakeShake],
  );

  // Cargar radStrokes reales desde la caché local para la barra de trazos paso a paso
  useEffect(() => {
    let active = true;
    getLocalCharStrokeData(entry.char)
      .then((data) => {
        if (active) {
          setRadStrokes(data.radStrokes ?? []);
        }
      })
      .catch(() => {
        if (active) setRadStrokes([]);
      });
    return () => {
      active = false;
    };
  }, [entry.char]);

  // Inicializar y desmontar HanziWriter al cambiar de carácter, modo o velocidad
  useEffect(() => {
    const container = targetRef.current;
    if (!container) return;

    let cancelled = false;
    container.innerHTML = '';
    setIsLoading(true);
    setLoadError(null);
    setIsAnimating(false);
    setIsPaused(false);
    setIsLooping(false);
    setActiveStrokePreview(null);

    const canvasSize = Math.min(280, Math.max(220, container.clientWidth || 268));

    const writer = HanziWriter.create(container, entry.char, {
      width: canvasSize,
      height: canvasSize,
      padding: 18,
      renderer: 'svg',
      showCharacter: mode === 'animate',
      showOutline: mode === 'animate' ? true : showOutlineInQuiz,
      strokeColor: STROKE_COLOR,
      radicalColor: highlightRadical ? RADICAL_COLOR : null,
      outlineColor: OUTLINE_COLOR,
      drawingColor: DRAWING_COLOR,
      highlightColor: HIGHLIGHT_COLOR,
      highlightCompleteColor: HIGHLIGHT_COLOR,
      drawingWidth: 24,
      strokeAnimationSpeed: animationSpeed,
      delayBetweenStrokes: Math.max(140, Math.round(340 / animationSpeed)),
      delayBetweenLoops: 1200,
      charDataLoader: offlineCharDataLoader,
      onLoadCharDataSuccess: (data) => {
        if (cancelled) return;
        setIsLoading(false);
        setRadStrokes(data.radStrokes ?? []);
        if (mode === 'quiz') {
          startQuiz(writer, data.strokes.length, entry.char);
        }
      },
      onLoadCharDataError: () => {
        if (cancelled) return;
        setIsLoading(false);
        setLoadError('No se encontraron datos locales de trazos para este carácter.');
      },
    });

    writerRef.current = writer;

    return () => {
      cancelled = true;
      try {
        writer.cancelQuiz();
        writer.pauseAnimation();
      } catch {
        // Ignorar si ya fue limpiado
      }
      writerRef.current = null;
      container.innerHTML = '';
    };
    // highlightRadical y showOutlineInQuiz se actualizan en vivo en efectos separados para no reiniciar un quiz activo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.char, mode, animationSpeed, startQuiz]);

  // Actualizar resaltado de radical en vivo sin reiniciar el lienzo
  useEffect(() => {
    const writer = writerRef.current;
    if (!writer) return;
    void writer.updateColor('radicalColor', highlightRadical ? RADICAL_COLOR : null, {
      duration: 220,
    });
  }, [highlightRadical]);

  // Actualizar contorno en vivo en modo Quiz sin perder el progreso
  useEffect(() => {
    const writer = writerRef.current;
    if (!writer || mode !== 'quiz') return;
    if (showOutlineInQuiz) {
      void writer.showOutline({ duration: 180 });
    } else {
      void writer.hideOutline({ duration: 180 });
    }
  }, [showOutlineInQuiz, mode]);

  // Acciones de animación
  const handleAnimateAll = () => {
    const writer = writerRef.current;
    if (!writer) return;
    setIsLooping(false);
    setIsPaused(false);
    setIsAnimating(true);
    setActiveStrokePreview(null);
    void writer.animateCharacter({
      onComplete: () => {
        setIsAnimating(false);
        setIsPaused(false);
      },
    });
  };

  const handleTogglePause = () => {
    const writer = writerRef.current;
    if (!writer) return;
    if (isPaused) {
      void writer.resumeAnimation();
      setIsPaused(false);
    } else {
      void writer.pauseAnimation();
      setIsPaused(true);
    }
  };

  const handleToggleLoop = () => {
    const writer = writerRef.current;
    if (!writer) return;
    if (isLooping) {
      setIsLooping(false);
      setIsAnimating(false);
      setIsPaused(false);
      void writer.showCharacter({ duration: 150 });
    } else {
      setIsLooping(true);
      setIsAnimating(true);
      setIsPaused(false);
      setActiveStrokePreview(null);
      void writer.loopCharacterAnimation();
    }
  };

  const handleAnimateSingleStroke = (strokeIdx: number) => {
    const writer = writerRef.current;
    if (!writer) return;
    setIsLooping(false);
    setIsPaused(false);
    setIsAnimating(false);
    setActiveStrokePreview(strokeIdx);
    void writer.animateStroke(strokeIdx, {
      onComplete: () => {
        setActiveStrokePreview((current) => (current === strokeIdx ? null : current));
      },
    });
  };

  // Acciones de quiz
  const handleHintStroke = () => {
    const writer = writerRef.current;
    if (!writer || quizSummary || currentStrokeIdx >= entry.strokeCount) return;
    void writer.highlightStroke(currentStrokeIdx);
    setFeedback({
      tone: 'warning',
      text: `Pista mostrada para el trazo ${currentStrokeIdx + 1} de ${entry.strokeCount}.`,
    });
  };

  const handleSkipStroke = () => {
    const writer = writerRef.current;
    if (!writer || quizSummary || currentStrokeIdx >= entry.strokeCount) return;
    const skippedIdx = currentStrokeIdx;
    const nextIdx = skippedIdx + 1;
    quizTrackerRef.current.mistakeStrokeSet.add(skippedIdx);
    setMistakeStrokes(Array.from(quizTrackerRef.current.mistakeStrokeSet).sort((a, b) => a - b));
    setCurrentStrokeIdx(nextIdx);
    setMistakesOnCurrentStroke(0);
    setStrokeStatuses((prev) =>
      prev.map((st, idx) => {
        if (idx === skippedIdx) return 'corrected';
        if (idx === nextIdx) return 'active';
        return st;
      }),
    );
    if (nextIdx < entry.strokeCount) {
      setFeedback({
        tone: 'warning',
        text: `Trazo ${skippedIdx + 1} saltado · Siguiente: trazo ${nextIdx + 1} de ${entry.strokeCount}.`,
      });
    }
    writer.skipQuizStroke();
  };

  const handleRestartQuiz = () => {
    const writer = writerRef.current;
    if (!writer) return;
    writer.cancelQuiz();
    startQuiz(writer, entry.strokeCount, entry.char);
  };

  const quizAccuracy = useMemo(() => {
    const totalAttempts = entry.strokeCount + totalMistakes;
    if (totalAttempts <= 0) return 100;
    return Math.round((entry.strokeCount / totalAttempts) * 100);
  }, [entry.strokeCount, totalMistakes]);

  return (
    <section className="hanzi-canvas-layout" aria-label={`Lienzo interactivo para ${entry.char}`}>
      {/* Columna principal: selector de modo + lienzo Mi-zi-ge + controles */}
      <div className="canvas-stage-card">
        <div className="canvas-mode-bar" role="tablist" aria-label="Modo del lienzo">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'animate'}
            className={`mode-tab ${mode === 'animate' ? 'is-active' : ''}`}
            onClick={() => onModeChange('animate')}
          >
            <Play size={16} />
            <span>Animación</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'quiz'}
            className={`mode-tab ${mode === 'quiz' ? 'is-active' : ''}`}
            onClick={() => onModeChange('quiz')}
          >
            <Pencil size={16} />
            <span>Modo Quiz</span>
          </button>
        </div>

        {/* Barra de estado del Quiz (progreso y contador de errores) */}
        {mode === 'quiz' && (
          <div className="quiz-telemetry">
            <div className="quiz-telemetry-top">
              <span className="quiz-step-label">
                {quizSummary
                  ? `Completado (${entry.strokeCount}/${entry.strokeCount})`
                  : `Trazo ${Math.min(currentStrokeIdx + 1, entry.strokeCount)} de ${entry.strokeCount}`}
              </span>
              <span className={`quiz-mistake-pill ${totalMistakes > 0 ? 'has-errors' : 'is-clean'}`}>
                {totalMistakes === 0
                  ? '0 errores'
                  : `${totalMistakes} ${totalMistakes === 1 ? 'error' : 'errores'}`}
                {backwardsMistakes > 0 ? ` · ${backwardsMistakes} inv.` : ''}
              </span>
            </div>

            <div className="stroke-progress-track" aria-label="Progreso de trazos">
              {strokeStatuses.map((status, idx) => (
                <span
                  key={idx}
                  className={`stroke-segment is-${status} ${radStrokeSet.has(idx) ? 'is-radical' : ''}`}
                  title={`Trazo ${idx + 1}${radStrokeSet.has(idx) ? ' (radical)' : ''}`}
                />
              ))}
            </div>
          </div>
        )}

        {/* Cuadrícula caligráfica Mi-zi-ge (米字格) + SVG de HanziWriter */}
        <div
          ref={frameRef}
          className={`mizige-frame ${mode === 'quiz' ? 'is-quiz' : ''} ${
            quizSummary ? 'is-complete' : ''
          }`}
        >
          <svg
            className="mizige-grid"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <rect x="0.75" y="0.75" width="98.5" height="98.5" fill="none" stroke="currentColor" strokeWidth="1.1" />
            <line x1="50" y1="0" x2="50" y2="100" stroke="currentColor" strokeWidth="0.65" strokeDasharray="3 3" />
            <line x1="0" y1="50" x2="100" y2="50" stroke="currentColor" strokeWidth="0.65" strokeDasharray="3 3" />
            <line x1="0" y1="0" x2="100" y2="100" stroke="currentColor" strokeWidth="0.5" strokeDasharray="2.5 3.5" opacity="0.65" />
            <line x1="100" y1="0" x2="0" y2="100" stroke="currentColor" strokeWidth="0.5" strokeDasharray="2.5 3.5" opacity="0.65" />
          </svg>

          <div
            ref={targetRef}
            className="hanzi-writer-mount"
            aria-label={mode === 'quiz' ? `Área de escritura para ${entry.char}` : `Animación de trazos para ${entry.char}`}
          />

          {isLoading && (
            <div className="canvas-overlay-status">Cargando trazos locales…</div>
          )}
          {loadError && (
            <div className="canvas-overlay-status is-error">{loadError}</div>
          )}
        </div>

        {/* Feedback en tiempo real para Modo Quiz */}
        {mode === 'quiz' && (
          <div className={`quiz-feedback-banner tone-${feedback.tone}`} role="status" aria-live="polite">
            {feedback.tone === 'error' && <AlertTriangle size={16} />}
            {feedback.tone === 'warning' && <Lightbulb size={16} />}
            {feedback.tone === 'success' && <CheckCircle2 size={16} />}
            {feedback.tone === 'neutral' && <Pencil size={16} />}
            <span>{feedback.text}</span>
            {mistakesOnCurrentStroke > 0 && !quizSummary && (
              <span className="stroke-retry-badge">
                Fallo {mistakesOnCurrentStroke}/3
              </span>
            )}
          </div>
        )}

        {/* Resumen al completar el Quiz */}
        {mode === 'quiz' && quizSummary && (
          <div className="quiz-complete-summary">
            <div className="quiz-summary-metrics">
              <div>
                <strong>{quizAccuracy}%</strong>
                <span>Precisión</span>
              </div>
              <div>
                <strong>{quizSummary.totalStrokes}</strong>
                <span>Trazos</span>
              </div>
              <div>
                <strong>{quizSummary.totalMistakes}</strong>
                <span>Errores</span>
              </div>
            </div>
            {mistakeStrokes.length > 0 && (
              <p className="quiz-summary-detail">
                Trazos a repasar: {mistakeStrokes.map((s) => `#${s + 1}`).join(', ')}
              </p>
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={handleRestartQuiz}>
              <RotateCcw size={15} />
              <span>Repetir escritura</span>
            </button>
          </div>
        )}

        {/* Controles del Modo Animación */}
        {mode === 'animate' ? (
          <div className="canvas-controls-stack">
            <div className="controls-row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleAnimateAll}
                disabled={isLoading || Boolean(loadError)}
              >
                <Play size={16} />
                <span>Animar</span>
              </button>

              {isAnimating && (
                <button type="button" className="btn btn-secondary" onClick={handleTogglePause}>
                  {isPaused ? <Play size={16} /> : <Pause size={16} />}
                  <span>{isPaused ? 'Reanudar' : 'Pausar'}</span>
                </button>
              )}

              <button
                type="button"
                className={`btn btn-secondary ${isLooping ? 'is-toggled' : ''}`}
                onClick={handleToggleLoop}
                disabled={isLoading || Boolean(loadError)}
              >
                <Repeat size={16} />
                <span>Bucle</span>
              </button>

              <button
                type="button"
                className={`btn btn-ghost ${highlightRadical ? 'is-radical-on' : ''}`}
                onClick={onToggleHighlightRadical}
                title="Resaltar trazos del radical en rojo cinabrio"
              >
                <Sparkles size={15} />
                <span>Radical</span>
              </button>
            </div>

            <div className="speed-row">
              <span className="control-caption">Velocidad</span>
              <div className="segmented-mini" role="group" aria-label="Velocidad de animación">
                {[
                  { label: '0.6×', value: 0.6 },
                  { label: '1×', value: 1 },
                  { label: '1.6×', value: 1.6 },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={animationSpeed === opt.value ? 'is-active' : ''}
                    onClick={() => onAnimationSpeedChange(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Selector trazo a trazo */}
            {entry.strokeCount > 0 && (
              <div className="stroke-stepper">
                <div className="stroke-stepper-header">
                  <span className="control-caption">
                    Trazo paso a paso ({entry.strokeCount})
                  </span>
                  {radStrokes.length > 0 && (
                    <span className="radical-dot-legend">
                      <i className="radical-dot" /> Radical
                    </span>
                  )}
                </div>
                <div className="stroke-pills">
                  {Array.from({ length: entry.strokeCount }, (_, idx) => {
                    const isRad = radStrokeSet.has(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`stroke-pill ${isRad ? 'is-radical' : ''} ${
                          activeStrokePreview === idx ? 'is-playing' : ''
                        }`}
                        onClick={() => handleAnimateSingleStroke(idx)}
                        title={`Reproducir trazo ${idx + 1}${isRad ? ' (parte del radical)' : ''}`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Controles del Modo Quiz */
          <div className="canvas-controls-stack">
            <div className="controls-row">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleHintStroke}
                disabled={Boolean(quizSummary) || isLoading}
              >
                <Lightbulb size={16} />
                <span>Pista</span>
              </button>

              <button
                type="button"
                className={`btn btn-secondary ${showOutlineInQuiz ? 'is-toggled' : ''}`}
                onClick={onToggleOutlineInQuiz}
                title="Mostrar u ocultar el contorno gris para calcar"
              >
                {showOutlineInQuiz ? <Eye size={16} /> : <EyeOff size={16} />}
                <span>{showOutlineInQuiz ? 'Calcar: Sí' : 'Calcar: No'}</span>
              </button>

              <button
                type="button"
                className="btn btn-ghost"
                onClick={handleSkipStroke}
                disabled={Boolean(quizSummary) || isLoading}
                title="Saltar el trazo actual"
              >
                <SkipForward size={15} />
                <span>Saltar</span>
              </button>

              <button
                type="button"
                className="btn btn-ghost"
                onClick={handleRestartQuiz}
                disabled={isLoading}
              >
                <RotateCcw size={15} />
                <span>Reiniciar</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Panel de Radical, Descomposición y Etimología */}
      <aside className="decomposition-panel" aria-label="Radical y descomposición estructural">
        <div className="panel-section">
          <div className="panel-section-head">
            <h3 className="panel-title">
              <Layers size={16} />
              <span>Radical y estructura</span>
            </h3>
            <button
              type="button"
              className={`mini-toggle-pill ${highlightRadical ? 'is-on' : ''}`}
              onClick={onToggleHighlightRadical}
            >
              {highlightRadical ? 'Resaltado en rojo' : 'Resaltar radical'}
            </button>
          </div>

          <div className="radical-showcase">
            <div className="radical-seal" aria-label={`Radical ${entry.radical.char}`}>
              {entry.radical.char}
            </div>
            <div className="radical-meta">
              <div className="radical-meta-top">
                {entry.radical.number && (
                  <span className="meta-chip is-cinnabar">Kangxi #{entry.radical.number}</span>
                )}
                {entry.radical.pinyin && (
                  <span className="radical-pinyin">{entry.radical.pinyin}</span>
                )}
              </div>
              <p className="radical-meaning">
                {entry.radical.nameEs ?? 'Radical principal'}
              </p>
              <p className="radical-strokes-note">
                {radStrokes.length > 0
                  ? `${radStrokes.length} de ${entry.strokeCount} trazos pertenecen al radical`
                  : `${entry.strokeCount} trazos en total`}
              </p>
            </div>
          </div>
        </div>

        <div className="panel-section">
          <div className="panel-section-head">
            <h4 className="panel-subtitle">Descomposición</h4>
            <span className="ids-structure-tag">
              {entry.decomposition.structureSymbol && (
                <span className="ids-symbol">{entry.decomposition.structureSymbol}</span>
              )}
              <span>{entry.decomposition.structureLabelEs}</span>
            </span>
          </div>

          {entry.decomposition.ids && (
            <div className="ids-formula" title="Secuencia de descripción ideográfica (IDS)">
              <span className="ids-formula-label">IDS</span>
              <code>{entry.decomposition.ids}</code>
            </div>
          )}

          {entry.decomposition.components.length > 0 ? (
            <ul className="component-list">
              {entry.decomposition.components.map((comp) => {
                const canNavigate =
                  Boolean(onSelectComponentChar) &&
                  Boolean(availableChars?.has(comp.char)) &&
                  comp.char !== entry.char;

                const roleLabel =
                  comp.role === 'semantic'
                    ? 'Semántico'
                    : comp.role === 'phonetic'
                      ? 'Fonético'
                      : comp.isRadical
                        ? 'Radical'
                        : 'Parte';

                return (
                  <li key={comp.char} className={`component-item role-${comp.role}`}>
                    <span className="component-glyph">{comp.char}</span>
                    <div className="component-details">
                      <div className="component-top-line">
                        <span className={`role-badge role-${comp.role}`}>{roleLabel}</span>
                        {comp.pinyin && <span className="component-pinyin">{comp.pinyin}</span>}
                      </div>
                      {comp.meaning && <p className="component-meaning">{comp.meaning}</p>}
                    </div>
                    {canNavigate && (
                      <button
                        type="button"
                        className="component-jump-btn"
                        onClick={() => onSelectComponentChar?.(comp.char)}
                        title={`Practicar el carácter ${comp.char} (HSK 1–2)`}
                      >
                        <ArrowUpRight size={15} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted-note">
              Carácter indivisible o pictograma básico de {entry.strokeCount} trazos.
            </p>
          )}
        </div>

        {entry.etymology && (entry.etymology.hint || entry.etymology.typeEs) && (
          <div className="panel-section">
            <div className="panel-section-head">
              <h4 className="panel-subtitle">Etimología</h4>
              {entry.etymology.typeEs && (
                <span className="meta-chip">{entry.etymology.typeEs}</span>
              )}
            </div>
            {entry.etymology.hint && (
              <p className="etymology-hint">{entry.etymology.hint}</p>
            )}
            {(entry.etymology.semantic || entry.etymology.phonetic) && (
              <div className="etymology-pair">
                {entry.etymology.semantic && (
                  <span className="etym-pill is-semantic">
                    Significado: <strong>{entry.etymology.semantic}</strong>
                  </span>
                )}
                {entry.etymology.phonetic && (
                  <span className="etym-pill is-phonetic">
                    Sonido: <strong>{entry.etymology.phonetic}</strong>
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </aside>
    </section>
  );
}
