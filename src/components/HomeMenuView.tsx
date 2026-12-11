import { useMemo } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Database,
  Flame,
  MessageSquareText,
  Pencil,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type {
  AuthUserSummary,
  HanziEntry,
  LeaderboardProfile,
  SentenceEntry,
  UserStore,
} from '../types/hanzi';
import { isDueForReview } from '../services/storage';
import { computeLeaderboardMetrics } from '../services/xp';
import type { HskFilter } from './StudyView';

interface HomeMenuViewProps {
  hanziItems: HanziEntry[];
  sentenceItems: SentenceEntry[];
  store: UserStore;
  authUser: AuthUserSummary | null;
  myProfile: LeaderboardProfile | null;
  onStartHanzi: (level?: HskFilter) => void;
  onStartSentences: (level?: HskFilter) => void;
  onOpenCatalog: () => void;
  onOpenRanking: () => void;
  onOpenStats: () => void;
  onOpenBackup: () => void;
}

export function HomeMenuView({
  hanziItems,
  sentenceItems,
  store,
  authUser,
  myProfile,
  onStartHanzi,
  onStartSentences,
  onOpenCatalog,
  onOpenRanking,
  onOpenStats,
  onOpenBackup,
}: HomeMenuViewProps) {
  const metrics = useMemo(
    () => computeLeaderboardMetrics(hanziItems, store),
    [hanziItems, store],
  );

  const hanziSummary = useMemo(() => {
    const now = Date.now();
    let dueCount = 0;
    for (const item of hanziItems) {
      if (isDueForReview(store.progressByChar[item.char], now)) {
        dueCount += 1;
      }
    }
    const mnemonicsCount = Object.values(store.mnemonicsByChar).filter(
      (m) => m.trim().length > 0,
    ).length;
    return { dueCount, mnemonicsCount };
  }, [hanziItems, store.progressByChar, store.mnemonicsByChar]);

  const sentenceSummary = useMemo(() => {
    const uniqueSolved = Object.values(store.sentenceProgressById ?? {}).filter(
      (sp) => sp.correct > 0,
    ).length;
    const accuracy =
      metrics.sentencesAttempted > 0
        ? Math.round((metrics.sentencesCorrect / metrics.sentencesAttempted) * 100)
        : null;
    return {
      total: sentenceItems.length,
      uniqueSolved,
      accuracy,
    };
  }, [sentenceItems.length, store.sentenceProgressById, metrics.sentencesAttempted, metrics.sentencesCorrect]);

  const firstName = (myProfile?.display_name ?? authUser?.displayName ?? '').split(' ')[0];

  return (
    <div className="home-menu-view">
      {/* Cabecera de bienvenida y resumen personal */}
      <section className="home-welcome-card">
        <div className="home-welcome-copy">
          <span className="tier-badge">
            <Sparkles size={14} />
            <span>{metrics.tier.title}</span>
          </span>
          <h2 className="home-welcome-title">
            {firstName ? `¡Hola, ${firstName}! ¿Qué practicamos hoy?` : 'Elige tu modo de práctica HSK 1–2'}
          </h2>
          <p className="muted-note">
            Todo tu avance funciona 100 % sin conexión y suma puntos XP para el ranking de clase.
          </p>
        </div>

        <div className="home-mini-metrics">
          <div className="home-metric-pill">
            <strong>{metrics.totalXp.toLocaleString('es-ES')}</strong>
            <span>XP total</span>
          </div>
          <div className="home-metric-pill">
            <strong className="is-cinnabar">{metrics.weeklyXp.toLocaleString('es-ES')}</strong>
            <span>XP semana</span>
          </div>
          <div className="home-metric-pill">
            <strong className="is-amber">
              <Flame size={15} /> {metrics.currentStreak}d
            </strong>
            <span>Racha</span>
          </div>
        </div>
      </section>

      {/* Selector principal de modos de juego */}
      <section className="mode-cards-grid" aria-label="Modos de práctica principales">
        {/* Tarjeta 1: Repaso de Hanzi */}
        <article className="game-mode-card is-hanzi">
          <div className="mode-card-head">
            <div className="mode-glyph-emblem is-cinnabar" lang="zh-Hans" aria-hidden="true">
              字
            </div>
            <div className="mode-card-badges">
              <span className="hsk-badge is-hsk1">HSK 1–2</span>
              <span className="stroke-badge">{hanziItems.length} Hanzi</span>
            </div>
          </div>

          <div className="mode-card-body">
            <h3>Repaso de Hanzi</h3>
            <p className="mode-card-desc">
              Practica el orden de trazos en cuadrícula <em>Mi-zi-ge</em> con detección de errores,
              animación paso a paso, radicales, descomposición y tus mnemotecnias.
            </p>

            <div className="mode-card-stats">
              <span>
                <strong>{metrics.masteredCount}</strong>/{hanziItems.length} dominados
              </span>
              <span>·</span>
              <span>
                <strong>{hanziSummary.dueCount}</strong> pendientes
              </span>
              {metrics.totalQuizzes > 0 && (
                <>
                  <span>·</span>
                  <span>
                    <strong>{metrics.quizAccuracy}%</strong> precisión
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="mode-card-footer">
            <div className="mode-quick-levels" role="group" aria-label="Elegir nivel de Hanzi">
              <button type="button" className="quick-lvl-btn" onClick={() => onStartHanzi('1')}>
                HSK 1
              </button>
              <button type="button" className="quick-lvl-btn" onClick={() => onStartHanzi('2')}>
                HSK 2
              </button>
              <button type="button" className="quick-lvl-btn" onClick={() => onStartHanzi('all')}>
                Todos
              </button>
            </div>

            <button
              type="button"
              className="btn btn-primary mode-launch-btn"
              onClick={() => onStartHanzi()}
            >
              <Pencil size={16} />
              <span>Repasar Hanzi</span>
              <ArrowRight size={16} />
            </button>
          </div>
        </article>

        {/* Tarjeta 2: Juego de Completar Frases */}
        <article className="game-mode-card is-sentences">
          <div className="mode-card-head">
            <div className="mode-glyph-emblem is-jade" lang="zh-Hans" aria-hidden="true">
              句
            </div>
            <div className="mode-card-badges">
              <span className="hsk-badge is-hsk2">4 opciones</span>
              <span className="stroke-badge">{sentenceSummary.total} frases</span>
            </div>
          </div>

          <div className="mode-card-body">
            <h3>Completar Frases</h3>
            <p className="mode-card-desc">
              Elige la palabra o carácter correcto entre 4 opciones para completar oraciones reales
              de HSK 1 y HSK 2, con explicación gramatical y +15 XP por acierto.
            </p>

            <div className="sentence-teaser" aria-hidden="true">
              <span lang="zh-Hans">
                我 <mark className="teaser-blank">___</mark> 学生。
              </span>
              <small>是 · 有 · 在 · 去</small>
            </div>

            <div className="mode-card-stats">
              <span>
                <strong>{sentenceSummary.uniqueSolved}</strong>/{sentenceSummary.total} superadas
              </span>
              {sentenceSummary.accuracy !== null && (
                <>
                  <span>·</span>
                  <span>
                    <strong>{sentenceSummary.accuracy}%</strong> acierto
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="mode-card-footer">
            <div className="mode-quick-levels" role="group" aria-label="Elegir nivel de Frases">
              <button type="button" className="quick-lvl-btn" onClick={() => onStartSentences('1')}>
                HSK 1
              </button>
              <button type="button" className="quick-lvl-btn" onClick={() => onStartSentences('2')}>
                HSK 2
              </button>
              <button
                type="button"
                className="quick-lvl-btn"
                onClick={() => onStartSentences('all')}
              >
                HSK 1–2
              </button>
            </div>

            <button
              type="button"
              className="btn btn-jade mode-launch-btn"
              onClick={() => onStartSentences()}
            >
              <MessageSquareText size={16} />
              <span>Jugar a frases</span>
              <ArrowRight size={16} />
            </button>
          </div>
        </article>
      </section>

      {/* Accesos rápidos secundarios */}
      <section className="home-shortcuts-grid" aria-label="Otros apartados">
        <button type="button" className="home-shortcut-tile" onClick={onOpenCatalog}>
          <span className="shortcut-icon is-indigo">
            <BookOpen size={18} />
          </span>
          <div className="shortcut-copy">
            <strong>Catálogo y Mnemotecnias</strong>
            <span>
              {hanziItems.length} Hanzi · {hanziSummary.mnemonicsCount} notas propias
            </span>
          </div>
          <ArrowRight size={15} className="shortcut-arrow" />
        </button>

        <button type="button" className="home-shortcut-tile" onClick={onOpenRanking}>
          <span className="shortcut-icon is-amber">
            <Trophy size={18} />
          </span>
          <div className="shortcut-copy">
            <strong>Ranking de clase</strong>
            <span>
              {authUser
                ? `Sala ${myProfile?.class_code ?? 'GENERAL'} · Compite en vivo`
                : 'Entra con Google para competir'}
            </span>
          </div>
          <ArrowRight size={15} className="shortcut-arrow" />
        </button>

        <button type="button" className="home-shortcut-tile" onClick={onOpenStats}>
          <span className="shortcut-icon is-jade">
            <BarChart3 size={18} />
          </span>
          <div className="shortcut-copy">
            <strong>Estadísticas</strong>
            <span>Progreso HSK 1–2 y actividad de 14 días</span>
          </div>
          <ArrowRight size={15} className="shortcut-arrow" />
        </button>

        <button type="button" className="home-shortcut-tile" onClick={onOpenBackup}>
          <span className="shortcut-icon is-cinnabar">
            <Database size={18} />
          </span>
          <div className="shortcut-copy">
            <strong>Copia JSON y Offline</strong>
            <span>Exportar / importar y caché local</span>
          </div>
          <ArrowRight size={15} className="shortcut-arrow" />
        </button>
      </section>
    </div>
  );
}
