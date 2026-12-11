import { useMemo } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  Flame,
  MessageSquareText,
  Pencil,
  Target,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import type { HanziEntry, UserStore } from '../types/hanzi';
import {
  computeStreaks,
  getLocalDateKey,
  getMasteryLevel,
} from '../services/storage';
import { computeLeaderboardMetrics } from '../services/xp';
import { getToneColorClass } from '../utils/pinyin';

interface StatsViewProps {
  items: HanziEntry[];
  sentenceTotal: number;
  store: UserStore;
  onPracticeChar: (char: string) => void;
  onPracticeHardQueue: () => void;
  onOpenCatalog: () => void;
  onOpenRanking: () => void;
  onOpenSentences: () => void;
}

interface LevelBreakdown {
  total: number;
  mastered: number;
  reviewing: number;
  learning: number;
  unseen: number;
}

function buildLevelBreakdown(items: HanziEntry[], store: UserStore): LevelBreakdown {
  const result: LevelBreakdown = {
    total: items.length,
    mastered: 0,
    reviewing: 0,
    learning: 0,
    unseen: 0,
  };

  for (const item of items) {
    const level = getMasteryLevel(store.progressByChar[item.char]);
    if (level === 'mastered') result.mastered += 1;
    else if (level === 'reviewing') result.reviewing += 1;
    else if (level === 'learning') result.learning += 1;
    else result.unseen += 1;
  }

  return result;
}

const WEEKDAY_SHORT = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];

export function StatsView({
  items,
  sentenceTotal,
  store,
  onPracticeChar,
  onPracticeHardQueue,
  onOpenCatalog,
  onOpenRanking,
  onOpenSentences,
}: StatsViewProps) {
  const xpMetrics = useMemo(() => computeLeaderboardMetrics(items, store), [items, store]);

  const stats = useMemo(() => {
    const hsk1Items = items.filter((i) => i.hskLevel === 1);
    const hsk2Items = items.filter((i) => i.hskLevel === 2);
    const hsk1 = buildLevelBreakdown(hsk1Items, store);
    const hsk2 = buildLevelBreakdown(hsk2Items, store);
    const all = buildLevelBreakdown(items, store);

    let totalReviews = 0;
    let totalQuizzes = 0;
    let totalStrokes = 0;
    let totalMistakes = 0;
    let practicedChars = 0;

    for (const p of Object.values(store.progressByChar)) {
      if (p.reviews > 0 || p.quizAttempts > 0) practicedChars += 1;
      totalReviews += p.reviews;
      totalQuizzes += p.quizAttempts;
      totalStrokes += p.totalStrokesDrawn;
      totalMistakes += p.totalMistakes;
    }

    const accuracy =
      totalStrokes > 0
        ? Math.round((totalStrokes / (totalStrokes + totalMistakes)) * 100)
        : null;

    const streaks = computeStreaks(store.dailyActivity);
    const mnemonicsCount = Object.values(store.mnemonicsByChar).filter(
      (m) => m.trim().length > 0,
    ).length;

    // Últimos 14 días de actividad (repasos + quizzes + frases)
    const last14Days: {
      date: string;
      dayLabel: string;
      weekday: string;
      reviews: number;
      quizzes: number;
      sentences: number;
      total: number;
    }[] = [];

    const today = new Date();
    today.setHours(12, 0, 0, 0);
    for (let offset = 13; offset >= 0; offset -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      const key = getLocalDateKey(d);
      const activity = store.dailyActivity[key];
      const reviews = activity?.reviews ?? 0;
      const quizzes = activity?.quizzesCompleted ?? 0;
      const sentences = activity?.sentenceAnswered ?? 0;
      last14Days.push({
        date: key,
        dayLabel: `${d.getDate()}/${d.getMonth() + 1}`,
        weekday: WEEKDAY_SHORT[d.getDay()],
        reviews,
        quizzes,
        sentences,
        total: reviews + quizzes + sentences,
      });
    }

    const uniqueSentencesSolved = Object.values(store.sentenceProgressById ?? {}).filter(
      (s) => s.correct > 0,
    ).length;
    const sentenceAccuracy =
      xpMetrics.sentencesAttempted > 0
        ? Math.round((xpMetrics.sentencesCorrect / xpMetrics.sentencesAttempted) * 100)
        : null;

    // Caracteres con más errores o menor facilidad
    const itemMap = new Map(items.map((i) => [i.char, i]));
    const hardestChars = Object.values(store.progressByChar)
      .filter((p) => p.totalMistakes > 0 && itemMap.has(p.char))
      .map((p) => {
        const entry = itemMap.get(p.char)!;
        const attempts = p.totalStrokesDrawn + p.totalMistakes;
        const charAccuracy =
          attempts > 0 ? Math.round((p.totalStrokesDrawn / attempts) * 100) : 0;
        return {
          entry,
          progress: p,
          charAccuracy,
        };
      })
      .sort((a, b) => {
        if (b.progress.totalMistakes !== a.progress.totalMistakes) {
          return b.progress.totalMistakes - a.progress.totalMistakes;
        }
        return a.charAccuracy - b.charAccuracy;
      })
      .slice(0, 8);

    return {
      hsk1,
      hsk2,
      all,
      practicedChars,
      totalReviews,
      totalQuizzes,
      totalStrokes,
      totalMistakes,
      accuracy,
      streaks,
      mnemonicsCount,
      last14Days,
      hardestChars,
      uniqueSentencesSolved,
      sentenceAccuracy,
    };
  }, [items, store, xpMetrics.sentencesAttempted, xpMetrics.sentencesCorrect]);

  const maxDayTotal = Math.max(1, ...stats.last14Days.map((d) => d.total));

  const renderLevelBar = (title: string, badgeClass: string, data: LevelBreakdown) => {
    const pct = (v: number) => (data.total > 0 ? (v / data.total) * 100 : 0);
    const activeCount = data.mastered + data.reviewing + data.learning;
    const activePct = data.total > 0 ? Math.round((activeCount / data.total) * 100) : 0;

    return (
      <div className="level-progress-block">
        <div className="level-progress-head">
          <div className="level-title-row">
            <span className={`hsk-badge ${badgeClass}`}>{title}</span>
            <span className="level-fraction">
              <strong>{activeCount}</strong> / {data.total} practicados ({activePct}%)
            </span>
          </div>
          <span className="level-mastered-note">{data.mastered} dominados</span>
        </div>

        <div className="stacked-bar" role="img" aria-label={`Progreso en ${title}`}>
          <div className="bar-seg is-mastered" style={{ width: `${pct(data.mastered)}%` }} />
          <div className="bar-seg is-reviewing" style={{ width: `${pct(data.reviewing)}%` }} />
          <div className="bar-seg is-learning" style={{ width: `${pct(data.learning)}%` }} />
        </div>

        <div className="level-counts-legend">
          <span>
            <i className="legend-dot is-mastered" /> Dominados: <strong>{data.mastered}</strong>
          </span>
          <span>
            <i className="legend-dot is-reviewing" /> Consolidando: <strong>{data.reviewing}</strong>
          </span>
          <span>
            <i className="legend-dot is-learning" /> Aprendiendo: <strong>{data.learning}</strong>
          </span>
          <span>
            <i className="legend-dot is-unseen" /> Sin ver: <strong>{data.unseen}</strong>
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="stats-view">
      <section className="section-card stats-xp-banner">
        <div className="stats-xp-banner-left">
          <span className="tier-badge">
            <Trophy size={14} />
            <span>{xpMetrics.tier.title}</span>
          </span>
          <div className="stats-xp-figures">
            <strong>{xpMetrics.totalXp.toLocaleString('es-ES')} XP</strong>
            <span className="muted-note">
              · {xpMetrics.weeklyXp.toLocaleString('es-ES')} XP esta semana
            </span>
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={onOpenRanking}>
          <Trophy size={14} />
          <span>Ver ranking de clase</span>
        </button>
      </section>

      {/* KPIs principales */}
      <section className="kpi-grid" aria-label="Resumen de estadísticas">
        <article className="kpi-card">
          <div className="kpi-icon is-cinnabar">
            <TrendingUp size={18} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Hanzi practicados</span>
            <strong className="kpi-value">
              {stats.practicedChars}
              <small> / {stats.all.total}</small>
            </strong>
            <span className="kpi-sub">{stats.totalReviews} repasos · {stats.totalQuizzes} quizzes</span>
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-icon is-jade">
            <Award size={18} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Dominados</span>
            <strong className="kpi-value">{stats.all.mastered}</strong>
            <span className="kpi-sub">
              {stats.all.reviewing} consolidando · {stats.all.learning} en curso
            </span>
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-icon is-indigo">
            <Target size={18} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Precisión en Quiz</span>
            <strong className="kpi-value">
              {stats.accuracy !== null ? `${stats.accuracy}%` : '—'}
            </strong>
            <span className="kpi-sub">
              {stats.totalStrokes} trazos · {stats.totalMistakes} errores
            </span>
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-icon is-amber">
            <Flame size={18} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Racha diaria</span>
            <strong className="kpi-value">
              {stats.streaks.currentStreak}
              <small> {stats.streaks.currentStreak === 1 ? 'día' : 'días'}</small>
            </strong>
            <span className="kpi-sub">Mejor racha: {stats.streaks.bestStreak} d</span>
          </div>
        </article>
      </section>

      {/* Desglose por nivel HSK 1 y HSK 2 */}
      <section className="section-card">
        <div className="section-card-head">
          <h2>Progreso HSK 1 y HSK 2</h2>
          <span className="muted-note">Calculado según tu historial de repaso espaciado</span>
        </div>
        <div className="levels-stack">
          {renderLevelBar('HSK 1', 'is-hsk1', stats.hsk1)}
          {renderLevelBar('HSK 2', 'is-hsk2', stats.hsk2)}
        </div>
      </section>

      {/* Actividad últimos 14 días (gráfico SVG ligero y 100 % offline) */}
      <section className="section-card">
        <div className="section-card-head">
          <h2>Actividad de los últimos 14 días</h2>
          <span className="muted-note">Repasos + quizzes de trazos + frases completadas</span>
        </div>

        <div className="activity-chart-wrap">
          <svg
            className="activity-chart-svg"
            viewBox="0 0 560 150"
            role="img"
            aria-label="Gráfico de actividad diaria de los últimos 14 días"
          >
            {/* Líneas guía horizontales */}
            <line x1="12" y1="24" x2="548" y2="24" stroke="#E7E0D2" strokeDasharray="3 3" />
            <line x1="12" y1="68" x2="548" y2="68" stroke="#E7E0D2" strokeDasharray="3 3" />
            <line x1="12" y1="112" x2="548" y2="112" stroke="#D9D0BF" />

            {stats.last14Days.map((day, idx) => {
              const slotWidth = 536 / 14;
              const barWidth = 22;
              const x = 12 + idx * slotWidth + (slotWidth - barWidth) / 2;
              const maxBarHeight = 84;
              const barHeight =
                day.total > 0 ? Math.max(8, Math.round((day.total / maxDayTotal) * maxBarHeight)) : 3;
              const y = 112 - barHeight;
              const isToday = idx === stats.last14Days.length - 1;

              return (
                <g key={day.date}>
                  <title>{`${day.dayLabel}: ${day.reviews} repasos, ${day.quizzes} quizzes, ${day.sentences} frases`}</title>
                  <rect
                    x={x}
                    y={y}
                    width={barWidth}
                    height={barHeight}
                    rx={5}
                    fill={
                      day.total === 0
                        ? '#EBE4D7'
                        : isToday
                          ? '#C23B2B'
                          : '#2D7A5E'
                    }
                  />
                  {day.total > 0 && (
                    <text
                      x={x + barWidth / 2}
                      y={y - 5}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      fill="#5C564D"
                    >
                      {day.total}
                    </text>
                  )}
                  <text
                    x={x + barWidth / 2}
                    y={128}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight={isToday ? '700' : '500'}
                    fill={isToday ? '#C23B2B' : '#7A7368'}
                  >
                    {day.weekday}
                  </text>
                  <text
                    x={x + barWidth / 2}
                    y={142}
                    textAnchor="middle"
                    fontSize="9"
                    fill="#9B9387"
                  >
                    {day.dayLabel}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* Resumen del juego de Completar Frases */}
      <section className="section-card sentence-stats-card">
        <div className="section-card-head">
          <h2>
            <MessageSquareText size={17} />
            <span>Juego de Completar Frases (HSK 1–2)</span>
          </h2>
          <button type="button" className="btn btn-jade btn-sm" onClick={onOpenSentences}>
            <MessageSquareText size={14} />
            <span>Jugar ahora</span>
          </button>
        </div>

        <div className="sentence-stats-row">
          <div>
            <strong>
              {stats.uniqueSentencesSolved}
              <small> / {sentenceTotal}</small>
            </strong>
            <span>Frases superadas</span>
          </div>
          <div>
            <strong>{stats.sentenceAccuracy !== null ? `${stats.sentenceAccuracy}%` : '—'}</strong>
            <span>Tasa de acierto</span>
          </div>
          <div>
            <strong>{xpMetrics.sentencesCorrect}</strong>
            <span>Respuestas correctas</span>
          </div>
          <div>
            <strong className="is-cinnabar">+{xpMetrics.breakdown.sentencesXp} XP</strong>
            <span>XP en frases</span>
          </div>
        </div>
      </section>

      {/* Fila inferior: Hanzi con más errores + Mnemotecnias propias */}
      <div className="stats-two-col">
        <section className="section-card">
          <div className="section-card-head">
            <h2>
              <AlertCircle size={17} />
              <span>Hanzi con más errores</span>
            </h2>
            {stats.hardestChars.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onPracticeHardQueue}
              >
                Practicar difíciles
              </button>
            )}
          </div>

          {stats.hardestChars.length === 0 ? (
            <p className="muted-note">
              Todavía no hay errores registrados en el modo Quiz. Cuando practiques trazos, aquí
              aparecerán los caracteres que más necesiten refuerzo.
            </p>
          ) : (
            <ul className="hardest-list">
              {stats.hardestChars.map(({ entry, progress, charAccuracy }) => (
                <li key={entry.char} className="hardest-row">
                  <div className="hardest-char-info">
                    <span className="hardest-glyph" lang="zh-Hans">
                      {entry.char}
                    </span>
                    <div>
                      <div className="hardest-top">
                        <span className={`reading-pinyin ${getToneColorClass(entry.tone)}`}>
                          {entry.pinyin}
                        </span>
                        <span className={`hsk-mini is-hsk${entry.hskLevel}`}>
                          HSK {entry.hskLevel}
                        </span>
                      </div>
                      <span className="hardest-def">{entry.definition}</span>
                    </div>
                  </div>

                  <div className="hardest-metrics">
                    <span className="error-count-tag">
                      {progress.totalMistakes} {progress.totalMistakes === 1 ? 'error' : 'errores'}
                    </span>
                    <span className="muted-note">{charAccuracy}% prec.</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onPracticeChar(entry.char)}
                      title={`Practicar ${entry.char}`}
                    >
                      <Pencil size={14} />
                      <span>Repasar</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="section-card mnemonic-summary-card">
          <div className="section-card-head">
            <h2>
              <BookOpen size={17} />
              <span>Tus mnemotecnias</span>
            </h2>
          </div>

          <div className="mnemonic-stat-big">
            <strong>{stats.mnemonicsCount}</strong>
            <span>de {stats.all.total} Hanzi tienen nota personal</span>
          </div>

          <p className="muted-note">
            Escribir asociaciones propias a partir del radical y los componentes acelera mucho la
            memoria visual. Todas se incluyen en tu copia de seguridad JSON.
          </p>

          <button type="button" className="btn btn-secondary" onClick={onOpenCatalog}>
            <BookOpen size={15} />
            <span>Explorar y editar mnemotecnias</span>
          </button>
        </section>
      </div>
    </div>
  );
}
