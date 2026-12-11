import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  Crown,
  Edit3,
  Flame,
  Globe,
  HelpCircle,
  LogOut,
  RefreshCw,
  Share2,
  Sparkles,
  Trophy,
  Users,
  AlertTriangle,
} from 'lucide-react';
import type {
  AuthUserSummary,
  CloudSyncState,
  HanziEntry,
  LeaderboardFilter,
  LeaderboardProfile,
  LeaderboardScope,
  UserStore,
} from '../types/hanzi';
import { computeLeaderboardMetrics, getRankTier } from '../services/xp';
import {
  buildClassInviteUrl,
  fetchLeaderboard,
  getPendingInviteClassCode,
  isSupabaseConfigured,
  sanitizeClassCode,
} from '../services/supabase';

interface RankingViewProps {
  items: HanziEntry[];
  store: UserStore;
  authUser: AuthUserSummary | null;
  myProfile: LeaderboardProfile | null;
  syncState: CloudSyncState;
  lastSyncedAt: string | null;
  isOnline: boolean;
  onSignInGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onSaveProfileMeta: (displayName: string, classCode: string) => Promise<string | null>;
}

function GoogleLogoSvg() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.02h3.88c2.27-2.09 3.54-5.17 3.54-8.89z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3.02c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.11A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.27A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.27V6.62H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.11z"
      />
      <path
        fill="#EA4335"
        d="M12 4.78c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.11C6.23 6.89 8.88 4.78 12 4.78z"
      />
    </svg>
  );
}

function AvatarBadge({
  name,
  avatarUrl,
  size = 'md',
}: {
  name: string;
  avatarUrl: string | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || '汉';

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className={`rank-avatar size-${size}`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
      />
    );
  }

  return (
    <span className={`rank-avatar is-fallback size-${size}`} aria-hidden="true">
      {initials}
    </span>
  );
}

export function RankingView({
  items,
  store,
  authUser,
  myProfile,
  syncState,
  lastSyncedAt,
  isOnline,
  onSignInGoogle,
  onSignOut,
  onSyncNow,
  onSaveProfileMeta,
}: RankingViewProps) {
  const [filter, setFilter] = useState<LeaderboardFilter>('weekly');
  const [scope, setScope] = useState<LeaderboardScope>('class');
  const [rows, setRows] = useState<LeaderboardProfile[]>([]);
  const [loadingRows, setLoadingRows] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [showXpGuide, setShowXpGuide] = useState(false);

  // Edición de nombre y código de clase
  const [editingProfile, setEditingProfile] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [classDraft, setClassDraft] = useState('GENERAL');
  const [savingProfile, setSavingProfile] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const metrics = useMemo(() => computeLeaderboardMetrics(items, store), [items, store]);
  const pendingInviteCode = getPendingInviteClassCode();
  const activeClassCode = myProfile?.class_code ?? pendingInviteCode ?? 'GENERAL';

  useEffect(() => {
    setNameDraft(myProfile?.display_name ?? authUser?.displayName ?? '');
    setClassDraft(myProfile?.class_code ?? pendingInviteCode ?? 'GENERAL');
  }, [myProfile?.display_name, myProfile?.class_code, authUser?.displayName, pendingInviteCode]);

  const loadRanking = useCallback(async () => {
    if (!authUser || !isSupabaseConfigured) return;
    setLoadingRows(true);
    setFetchError(null);
    const res = await fetchLeaderboard(filter, scope, activeClassCode);
    setRows(res.rows);
    setFromCache(res.fromCache);
    setFetchError(res.error);
    setLoadingRows(false);
  }, [authUser, filter, scope, activeClassCode]);

  useEffect(() => {
    void loadRanking();
  }, [loadRanking, lastSyncedAt]);

  const showToast = (msg: string) => {
    setFeedbackToast(msg);
    window.setTimeout(() => setFeedbackToast(null), 2600);
  };

  const handleGoogleClick = async () => {
    setSigningIn(true);
    try {
      await onSignInGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    const err = await onSaveProfileMeta(nameDraft, classDraft);
    setSavingProfile(false);
    if (err) {
      showToast(`Error al guardar: ${err}`);
    } else {
      setEditingProfile(false);
      showToast(`Perfil actualizado · Sala ${sanitizeClassCode(classDraft)}`);
      void loadRanking();
    }
  };

  const handleShareInvite = async () => {
    const inviteUrl = buildClassInviteUrl(activeClassCode);
    const shareText = `¡Únete a mi clase de chino (${activeClassCode}) en Hanzi HSK 1–2 para competir en el ranking!`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Hanzi HSK 1–2 · Ranking de clase',
          text: shareText,
          url: inviteUrl,
        });
        return;
      } catch {
        // Si el usuario cancela o no está disponible, copiar al portapapeles
      }
    }

    try {
      await navigator.clipboard.writeText(inviteUrl);
      showToast(`Enlace de invitación copiado (sala ${activeClassCode})`);
    } catch {
      showToast(`Comparte el código de sala: ${activeClassCode}`);
    }
  };

  const handleSyncAndRefresh = async () => {
    await onSyncNow();
    await loadRanking();
    showToast('Ranking actualizado');
  };

  const myPosition = useMemo(() => {
    if (!authUser) return null;
    const idx = rows.findIndex((r) => r.user_id === authUser.id);
    return idx >= 0 ? idx + 1 : null;
  }, [rows, authUser]);

  const getPrimaryValue = (row: LeaderboardProfile): { value: string; unit: string } => {
    switch (filter) {
      case 'weekly':
        return { value: row.weekly_xp.toLocaleString('es-ES'), unit: 'XP sem.' };
      case 'mastered':
        return { value: String(row.mastered_count), unit: 'dominados' };
      case 'streak':
        return { value: `${row.current_streak}d`, unit: 'racha' };
      default:
        return { value: row.total_xp.toLocaleString('es-ES'), unit: 'XP' };
    }
  };

  // Orden del podio visual: 2.º (izq), 1.º (centro), 3.º (der)
  const podiumEntries = useMemo(() => {
    if (rows.length < 2) return [];
    const list: { rank: 1 | 2 | 3; row: LeaderboardProfile }[] = [];
    if (rows[1]) list.push({ rank: 2, row: rows[1] });
    if (rows[0]) list.push({ rank: 1, row: rows[0] });
    if (rows[2]) list.push({ rank: 3, row: rows[2] });
    return list;
  }, [rows]);

  return (
    <div className="ranking-view">
      {feedbackToast && (
        <div className="banner-alert is-success" role="status">
          <CheckCircle2 size={16} />
          <span>{feedbackToast}</span>
        </div>
      )}

      {/* Tarjeta de XP personal (siempre visible, online y offline) */}
      <section className="section-card xp-hero-card">
        <div className="xp-hero-top">
          <div className="xp-hero-left">
            <span className="tier-badge">
              <Sparkles size={14} />
              <span>{metrics.tier.title}</span>
            </span>
            <div className="xp-big-numbers">
              <div>
                <strong>{metrics.totalXp.toLocaleString('es-ES')}</strong>
                <span>XP totales</span>
              </div>
              <div className="xp-divider" />
              <div>
                <strong className="is-cinnabar">{metrics.weeklyXp.toLocaleString('es-ES')}</strong>
                <span>XP esta semana</span>
              </div>
              {myPosition !== null && (
                <>
                  <div className="xp-divider" />
                  <div>
                    <strong className="is-jade">#{myPosition}</strong>
                    <span>{scope === 'class' ? `en ${activeClassCode}` : 'Global'}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowXpGuide((v) => !v)}
          >
            <HelpCircle size={15} />
            <span>¿Cómo se suman XP?</span>
          </button>
        </div>

        {/* Barra de progreso hacia el siguiente rango */}
        <div className="tier-progress-wrap">
          <div className="tier-progress-labels">
            <span>Rango actual: <strong>{metrics.tier.title}</strong></span>
            <span>
              {metrics.tier.nextTitle && metrics.tier.nextThreshold
                ? `Siguiente: ${metrics.tier.nextTitle} (${metrics.tier.nextThreshold.toLocaleString('es-ES')} XP)`
                : '¡Rango máximo alcanzado!'}
            </span>
          </div>
          <div className="stacked-bar">
            <div className="bar-seg is-cinnabar" style={{ width: `${metrics.tier.progressPct}%` }} />
          </div>
        </div>

        {showXpGuide && (
          <div className="xp-guide-box">
            <div className="xp-guide-grid">
              <div>
                <strong>+10 XP</strong>
                <span>Por cada repaso SM-2 ({metrics.breakdown.reviewsXp} XP)</span>
              </div>
              <div>
                <strong>+25 XP</strong>
                <span>Por cada Quiz completado ({metrics.breakdown.quizzesXp} XP)</span>
              </div>
              <div>
                <strong>+6 / +12 XP</strong>
                <span>Bonus precisión ≥75 % / ≥90 % ({metrics.breakdown.accuracyBonusXp} XP)</span>
              </div>
              <div>
                <strong>+30 / +10 XP</strong>
                <span>Hanzi dominado / consolidando ({metrics.breakdown.masteryXp} XP)</span>
              </div>
              <div>
                <strong>+15 XP</strong>
                <span>Por frase completada ({metrics.breakdown.sentencesXp} XP)</span>
              </div>
              <div>
                <strong>+15 XP</strong>
                <span>Por cada día de racha activa ({metrics.breakdown.streakXp} XP)</span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Caso 1: Supabase aún no configurado en .env.local */}
      {!isSupabaseConfigured ? (
        <section className="section-card setup-guide-card">
          <div className="section-card-head">
            <h2>
              <Trophy size={18} />
              <span>Activar inicio con Google y ranking compartido</span>
            </h2>
            <span className="meta-chip is-cinnabar">Configuración pendiente</span>
          </div>

          <p className="muted-note">
            La app ya calcula tus XP localmente y tiene toda la integración con{' '}
            <strong>Supabase + Google OAuth</strong> lista. Para compartirla con tus compañeros y
            activar el ranking en vivo, sigue estos 3 pasos gratuitos:
          </p>

          <ol className="setup-steps-list">
            <li>
              Crea un proyecto gratuito en <strong>supabase.com</strong> y ejecuta el archivo{' '}
              <code>supabase/schema.sql</code> en su <em>SQL Editor</em>.
            </li>
            <li>
              En <strong>Authentication → Providers → Google</strong>, activa Google OAuth con tus
              credenciales de Google Cloud Console y añade tu URL de despliegue en{' '}
              <em>Redirect URLs</em>.
            </li>
            <li>
              Copia <code>.env.example</code> a <code>.env.local</code> (o configúralo en
              Vercel/Netlify) con <code>VITE_SUPABASE_URL</code> y{' '}
              <code>VITE_SUPABASE_ANON_KEY</code>.
            </li>
          </ol>
        </section>
      ) : !authUser ? (
        /* Caso 2: Supabase configurado pero el usuario aún no ha iniciado sesión */
        <section className="section-card auth-gate-card">
          <div className="auth-gate-icon">
            <Trophy size={28} />
          </div>
          <h2>Compite con tus compañeros de clase</h2>
          <p className="muted-note auth-gate-desc">
            Inicia sesión con tu cuenta de Google para aparecer en el ranking semanal y general,
            unirte a la sala de tu clase y sincronizar tu progreso entre móvil y ordenador.
            Seguirás pudiendo repasar 100 % sin conexión.
          </p>

          {pendingInviteCode && (
            <div className="invite-detected-pill">
              <Users size={15} />
              <span>
                Invitación detectada: al entrar te unirás a la clase{' '}
                <strong>{pendingInviteCode}</strong>
              </span>
            </div>
          )}

          <button
            type="button"
            className="btn-google-oauth"
            onClick={handleGoogleClick}
            disabled={signingIn || !isOnline}
          >
            <GoogleLogoSvg />
            <span>
              {!isOnline
                ? 'Conéctate a internet para iniciar sesión'
                : signingIn
                  ? 'Abriendo Google…'
                  : 'Continuar con Google'}
            </span>
          </button>
        </section>
      ) : (
        /* Caso 3: Usuario autenticado con Google -> Perfil de clase + Ranking en vivo */
        <>
          <section className="section-card profile-room-card">
            <div className="profile-room-top">
              <div className="profile-identity">
                <AvatarBadge
                  name={myProfile?.display_name ?? authUser.displayName}
                  avatarUrl={authUser.avatarUrl}
                  size="md"
                />
                <div>
                  <div className="profile-name-row">
                    <strong>{myProfile?.display_name ?? authUser.displayName}</strong>
                    <span className="class-code-pill">Sala: {activeClassCode}</span>
                  </div>
                  <div className="profile-sync-row">
                    {syncState === 'synced' && (
                      <span className="sync-tag is-ok">
                        <Cloud size={13} /> Sincronizado
                      </span>
                    )}
                    {syncState === 'syncing' && (
                      <span className="sync-tag">
                        <RefreshCw size={13} className="spin" /> Sincronizando…
                      </span>
                    )}
                    {(syncState === 'pending' || !isOnline) && (
                      <span className="sync-tag is-pending">
                        <CloudOff size={13} /> Pendiente (modo offline)
                      </span>
                    )}
                    {syncState === 'error' && (
                      <span className="sync-tag is-error">
                        <AlertTriangle size={13} /> Error de sincronización
                      </span>
                    )}
                    {authUser.email && <span className="muted-note">{authUser.email}</span>}
                  </div>
                </div>
              </div>

              <div className="profile-room-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleShareInvite}
                  title="Compartir enlace para que tus compañeros se unan a tu misma sala"
                >
                  <Share2 size={14} />
                  <span>Invitar clase</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setEditingProfile((v) => !v)}
                >
                  <Edit3 size={14} />
                  <span>Editar sala</span>
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={handleSyncAndRefresh}
                  disabled={!isOnline || syncState === 'syncing'}
                  title="Sincronizar mis estadísticas y refrescar ranking"
                  aria-label="Sincronizar ranking"
                >
                  <RefreshCw size={15} className={syncState === 'syncing' || loadingRows ? 'spin' : ''} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => void onSignOut()}
                  title="Cerrar sesión de Google"
                  aria-label="Cerrar sesión"
                >
                  <LogOut size={15} />
                </button>
              </div>
            </div>

            {editingProfile && (
              <div className="profile-edit-form">
                <label className="field-block">
                  <span>Nombre visible en el ranking</span>
                  <input
                    type="text"
                    maxLength={40}
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="Tu nombre o apodo"
                  />
                </label>

                <label className="field-block">
                  <span>Código de clase (compártelo con tus compañeros)</span>
                  <div className="class-input-row">
                    <input
                      type="text"
                      maxLength={24}
                      value={classDraft}
                      onChange={(e) => setClassDraft(e.target.value.toUpperCase())}
                      placeholder="Ej. CHINO-2026"
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        const code = sanitizeClassCode(classDraft);
                        void navigator.clipboard?.writeText(buildClassInviteUrl(code));
                        showToast(`Enlace copiado para ${code}`);
                      }}
                      title="Copiar enlace de esta sala"
                    >
                      <Copy size={14} />
                    </button>
                  </div>
                </label>

                <div className="profile-edit-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleSaveProfile}
                    disabled={savingProfile || !isOnline}
                  >
                    <Check size={14} />
                    <span>{savingProfile ? 'Guardando…' : 'Guardar cambios'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setEditingProfile(false)}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Controles de ámbito y criterio del ranking */}
          <section className="section-card">
            <div className="ranking-controls-bar">
              <div className="segmented-control" role="group" aria-label="Ámbito del ranking">
                <button
                  type="button"
                  className={scope === 'class' ? 'is-active' : ''}
                  onClick={() => setScope('class')}
                >
                  <Users size={14} />
                  <span>Mi clase ({activeClassCode})</span>
                </button>
                <button
                  type="button"
                  className={scope === 'global' ? 'is-active' : ''}
                  onClick={() => setScope('global')}
                >
                  <Globe size={14} />
                  <span>Global</span>
                </button>
              </div>

              <div className="filter-chips-row" role="tablist" aria-label="Ordenar ranking por">
                {(
                  [
                    { id: 'weekly', label: 'Semanal' },
                    { id: 'total', label: 'General (XP)' },
                    { id: 'mastered', label: 'Dominados' },
                    { id: 'streak', label: 'Racha' },
                  ] as { id: LeaderboardFilter; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={filter === tab.id}
                    className={`filter-chip ${filter === tab.id ? 'is-active' : ''}`}
                    onClick={() => setFilter(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {fromCache && (
              <div className="inline-notice" style={{ marginBottom: '0.85rem' }}>
                <span>Mostrando la última clasificación guardada sin conexión.</span>
              </div>
            )}

            {fetchError && (
              <div className="banner-alert is-error" style={{ marginBottom: '0.85rem' }}>
                <AlertTriangle size={16} />
                <span>{fetchError}</span>
              </div>
            )}

            {loadingRows && rows.length === 0 ? (
              <p className="muted-note" style={{ textAlign: 'center', padding: '1.5rem 0' }}>
                Cargando clasificación…
              </p>
            ) : rows.length === 0 ? (
              <div className="empty-ranking-box">
                <p className="muted-note">
                  Aún no hay compañeros en la sala <strong>{activeClassCode}</strong>. ¡Comparte tu
                  enlace de invitación para empezar a competir!
                </p>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleShareInvite}>
                  <Share2 size={14} />
                  <span>Invitar compañeros</span>
                </button>
              </div>
            ) : (
              <>
                {/* Podio Top 3 */}
                {podiumEntries.length >= 2 && (
                  <div className="podium-grid" aria-label="Podio de los tres primeros">
                    {podiumEntries.map(({ rank, row }) => {
                      const metric = getPrimaryValue(row);
                      const isMe = row.user_id === authUser.id;
                      return (
                        <article
                          key={row.user_id}
                          className={`podium-card place-${rank} ${isMe ? 'is-me' : ''}`}
                        >
                          <span className={`podium-medal place-${rank}`}>
                            {rank === 1 ? <Crown size={15} /> : `#${rank}`}
                          </span>
                          <AvatarBadge
                            name={row.display_name}
                            avatarUrl={row.avatar_url}
                            size={rank === 1 ? 'lg' : 'md'}
                          />
                          <strong className="podium-name">
                            {row.display_name}
                            {isMe ? ' (Tú)' : ''}
                          </strong>
                          <span className="podium-score">
                            {metric.value} <small>{metric.unit}</small>
                          </span>
                          <div className="podium-mini-stats">
                            <span>{row.mastered_count} dom.</span>
                            <span>·</span>
                            <span>{row.quiz_accuracy}%</span>
                            <span>·</span>
                            <span>🔥{row.current_streak}</span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}

                {/* Tabla completa */}
                <div className="leaderboard-list" role="list">
                  {rows.map((row, idx) => {
                    const pos = idx + 1;
                    const isMe = row.user_id === authUser.id;
                    const metric = getPrimaryValue(row);
                    const tier = getRankTier(row.total_xp);

                    return (
                      <div
                        key={row.user_id}
                        role="listitem"
                        className={`leaderboard-row ${isMe ? 'is-me' : ''}`}
                      >
                        <span className={`lb-pos ${pos <= 3 ? `is-top${pos}` : ''}`}>
                          #{pos}
                        </span>

                        <AvatarBadge
                          name={row.display_name}
                          avatarUrl={row.avatar_url}
                          size="sm"
                        />

                        <div className="lb-user-col">
                          <div className="lb-name-line">
                            <strong>{row.display_name}</strong>
                            {isMe && <span className="me-pill">Tú</span>}
                            {scope === 'global' && (
                              <span className="hsk-mini is-hsk2">{row.class_code}</span>
                            )}
                          </div>
                          <span className="lb-tier-sub">
                            {tier.title} · HSK1: {row.hsk1_mastered} · HSK2: {row.hsk2_mastered}
                          </span>
                        </div>

                        <div className="lb-stats-col">
                          <span className="lb-chip" title="Precisión media en Quiz">
                            <Award size={12} /> {row.quiz_accuracy}%
                          </span>
                          <span className="lb-chip" title="Racha diaria actual">
                            <Flame size={12} /> {row.current_streak}d
                          </span>
                        </div>

                        <div className="lb-score-col">
                          <strong>{metric.value}</strong>
                          <span>{metric.unit}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
