import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import {
  BarChart3,
  BookOpen,
  Database,
  Home,
  MessageSquareText,
  Pencil,
  Trophy,
  WifiOff,
  CheckCircle2,
  Download,
  LogIn,
} from 'lucide-react';
import type {
  AuthUserSummary,
  CloudSyncState,
  HanziDataset,
  LeaderboardProfile,
  QuizCompleteSummary,
  ReviewQuality,
  SentenceDataset,
  StrokeCacheStatus,
  UserSettings,
  UserStore,
} from './types/hanzi';
import {
  getStrokeCacheStatus,
  loadHanziDataset,
  loadSentenceDataset,
  warmStrokeCache,
} from './services/charDataCache';
import {
  applyQuizResultToStore,
  applyReviewToStore,
  applySentenceAnswerToStore,
  createEmptyStore,
  createInitialCharProgress,
  loadUserStore,
  mergeUserStores,
  saveUserStore,
} from './services/storage';
import {
  captureInviteClassCodeFromUrl,
  fetchMyProfile,
  getInitialAuthSession,
  isSupabaseConfigured,
  loadCachedProfile,
  mapAuthUser,
  pullCloudUserStore,
  signInWithGoogle,
  signOutGoogle,
  subscribeAuthChanges,
  syncProgressToCloud,
  updateProfileSettings,
} from './services/supabase';
import { HomeMenuView } from './components/HomeMenuView';
import { StudyView, type HskFilter, type StudyQueueFilter } from './components/StudyView';
import { SentenceQuizView } from './components/SentenceQuizView';
import { CatalogView } from './components/CatalogView';
import { RankingView } from './components/RankingView';
import { StatsView } from './components/StatsView';
import { BackupView } from './components/BackupView';

type TabId = 'home' | 'study' | 'sentences' | 'catalog' | 'ranking' | 'stats' | 'backup';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [dataset, setDataset] = useState<HanziDataset | null>(null);
  const [sentenceDataset, setSentenceDataset] = useState<SentenceDataset | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [store, setStore] = useState<UserStore>(() => loadUserStore());
  const [selectedChar, setSelectedChar] = useState<string | null>(null);
  const [hskFilter, setHskFilter] = useState<HskFilter>(() => store.settings.defaultHskFilter);
  const [sentenceLevelFilter, setSentenceLevelFilter] = useState<HskFilter>('all');
  const [queueFilter, setQueueFilter] = useState<StudyQueueFilter>('due');

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [swReady, setSwReady] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  // Estado de autenticación Google (Supabase) y sincronización offline-first
  const [authUser, setAuthUser] = useState<AuthUserSummary | null>(null);
  const [myProfile, setMyProfile] = useState<LeaderboardProfile | null>(() => loadCachedProfile());
  const [syncState, setSyncState] = useState<CloudSyncState>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const hydratedCloudUserRef = useRef<string | null>(null);
  const storeRef = useRef(store);
  storeRef.current = store;

  const [cacheStatus, setCacheStatus] = useState<StrokeCacheStatus>({
    ready: false,
    cachedCount: 0,
    expectedCount: 0,
    source: 'empty',
    lastSyncedAt: null,
  });

  const availableHanziSet = useMemo(
    () => new Set((dataset?.items ?? []).map((i) => i.char)),
    [dataset],
  );

  const showFloatingToast = useCallback((text: string) => {
    setToastMessage(text);
    window.setTimeout(() => {
      setToastMessage((cur) => (cur === text ? null : cur));
    }, 3600);
  }, []);

  // Guardar estado local en localStorage ante cualquier cambio
  useEffect(() => {
    saveUserStore(store);
  }, [store]);

  // Capturar código de clase si el usuario abrió un enlace de invitación (?clase=CHINO-2026)
  useEffect(() => {
    const invitedClass = captureInviteClassCodeFromUrl();
    if (invitedClass) {
      setActiveTab('ranking');
      showFloatingToast(`Invitación a la clase ${invitedClass} detectada.`);
    }
  }, [showFloatingToast]);

  // Registrar Service Worker de vite-plugin-pwa y escuchar eventos offline / instalación
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    let swRefreshing = false;
    const hadController =
      'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);

    const handleControllerChange = () => {
      if (!hadController || swRefreshing) return;
      swRefreshing = true;
      window.location.reload();
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
      navigator.serviceWorker.ready
        .then(() => setSwReady(true))
        .catch(() => {});
    }

    registerSW({
      immediate: true,
      onOfflineReady() {
        setSwReady(true);
        showFloatingToast('Aplicación, frases y trazos HSK 1–2 listos sin conexión.');
      },
    });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
    };
  }, [showFloatingToast]);

  // Escuchar sesión de Google OAuth en Supabase
  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let active = true;
    getInitialAuthSession()
      .then((session) => {
        if (!active) return;
        setAuthUser(mapAuthUser(session?.user ?? null));
      })
      .catch(() => {});

    const unsubscribe = subscribeAuthChanges((session) => {
      const mapped = mapAuthUser(session?.user ?? null);
      setAuthUser(mapped);
      if (!mapped) {
        hydratedCloudUserRef.current = null;
        setMyProfile(null);
        setSyncState('idle');
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Cargar datasets HSK 1–2 (hanzi + frases) e hidratar la caché local de trazos
  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        const [hanziData, sentencesData, initialCache] = await Promise.all([
          loadHanziDataset(),
          loadSentenceDataset(),
          warmStrokeCache(false),
        ]);
        if (!active) return;
        setDataset(hanziData);
        setSentenceDataset(sentencesData);
        setCacheStatus(initialCache);
      } catch (err) {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : 'No se pudieron cargar los datos locales de HSK 1–2.',
        );
        const fallbackStatus = await getStrokeCacheStatus();
        if (active) setCacheStatus(fallbackStatus);
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  // Fusión inicial desde la nube al iniciar sesión con Google
  useEffect(() => {
    if (!authUser || !dataset || !isOnline) return;
    if (hydratedCloudUserRef.current === authUser.id) return;

    let cancelled = false;
    hydratedCloudUserRef.current = authUser.id;

    async function hydrateAndSync() {
      if (!authUser || !dataset) return;
      setSyncState('syncing');

      const [existingProfile, cloudStore] = await Promise.all([
        fetchMyProfile(authUser.id),
        pullCloudUserStore(authUser.id),
      ]);
      if (cancelled) return;

      if (existingProfile) {
        setMyProfile(existingProfile);
      }

      let effectiveStore = storeRef.current;
      if (cloudStore) {
        effectiveStore = mergeUserStores(storeRef.current, cloudStore);
        setStore(effectiveStore);
      }

      const { profile, error } = await syncProgressToCloud(authUser, dataset.items, effectiveStore);
      if (cancelled) return;
      if (profile) setMyProfile(profile);
      if (error) {
        setSyncState('error');
      } else {
        setSyncState('synced');
        setLastSyncedAt(new Date().toISOString());
      }
    }

    void hydrateAndSync();
    return () => {
      cancelled = true;
    };
  }, [authUser, dataset, isOnline]);

  // Auto-sincronización con debounce cuando cambia el progreso local (offline-first)
  useEffect(() => {
    if (!authUser || !dataset) return;
    if (hydratedCloudUserRef.current !== authUser.id) return;

    if (!isOnline) {
      setSyncState('pending');
      return;
    }

    const timer = window.setTimeout(async () => {
      setSyncState('syncing');
      const { profile, error } = await syncProgressToCloud(authUser, dataset.items, store);
      if (profile) setMyProfile(profile);
      if (error) {
        setSyncState('error');
      } else {
        setSyncState('synced');
        setLastSyncedAt(new Date().toISOString());
      }
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [store, authUser, dataset, isOnline]);

  const handleSignInGoogle = useCallback(async () => {
    const { error } = await signInWithGoogle();
    if (error) {
      showFloatingToast(`No se pudo iniciar sesión: ${error}`);
    }
  }, [showFloatingToast]);

  const handleSignOut = useCallback(async () => {
    await signOutGoogle();
    setAuthUser(null);
    setMyProfile(null);
    setSyncState('idle');
    showFloatingToast('Sesión cerrada. Tu progreso local sigue guardado en este dispositivo.');
  }, [showFloatingToast]);

  const handleSyncNow = useCallback(async () => {
    if (!authUser || !dataset) return;
    if (!isOnline) {
      setSyncState('pending');
      return;
    }
    setSyncState('syncing');
    const { profile, error } = await syncProgressToCloud(authUser, dataset.items, storeRef.current);
    if (profile) setMyProfile(profile);
    if (error) {
      setSyncState('error');
    } else {
      setSyncState('synced');
      setLastSyncedAt(new Date().toISOString());
    }
  }, [authUser, dataset, isOnline]);

  const handleSaveProfileMeta = useCallback(
    async (displayName: string, classCode: string): Promise<string | null> => {
      if (!authUser || !dataset) return 'No hay sesión activa.';
      setSyncState('syncing');
      const { profile, error } = await updateProfileSettings(
        authUser,
        dataset.items,
        storeRef.current,
        displayName,
        classCode,
      );
      if (profile) setMyProfile(profile);
      if (error) {
        setSyncState('error');
        return error;
      }
      setSyncState('synced');
      setLastSyncedAt(new Date().toISOString());
      return null;
    },
    [authUser, dataset],
  );

  const handleRecordReview = useCallback((char: string, quality: ReviewQuality) => {
    setStore((prev) => applyReviewToStore(prev, char, quality));
  }, []);

  const handleRecordQuiz = useCallback((summary: QuizCompleteSummary) => {
    setStore((prev) => applyQuizResultToStore(prev, summary));
  }, []);

  const handleRecordSentenceAnswer = useCallback((sentenceId: number, isCorrect: boolean) => {
    setStore((prev) => applySentenceAnswerToStore(prev, sentenceId, isCorrect));
  }, []);

  const handleSaveMnemonic = useCallback((char: string, text: string) => {
    setStore((prev) => {
      const nextMnemonics = { ...prev.mnemonicsByChar };
      const trimmed = text.trim();
      if (trimmed) {
        nextMnemonics[char] = trimmed;
      } else {
        delete nextMnemonics[char];
      }
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        mnemonicsByChar: nextMnemonics,
      };
    });
  }, []);

  const handleToggleFavorite = useCallback((char: string) => {
    setStore((prev) => {
      const existing = prev.progressByChar[char] ?? createInitialCharProgress(char);
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        progressByChar: {
          ...prev.progressByChar,
          [char]: {
            ...existing,
            favorite: !existing.favorite,
          },
        },
      };
    });
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<UserSettings>) => {
    setStore((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      settings: {
        ...prev.settings,
        ...patch,
      },
    }));
  }, []);

  const handleHskFilterChange = useCallback(
    (filter: HskFilter) => {
      setHskFilter(filter);
      handleUpdateSettings({ defaultHskFilter: filter });
    },
    [handleUpdateSettings],
  );

  const handleStartHanziFromMenu = useCallback(
    (level?: HskFilter) => {
      if (level) {
        handleHskFilterChange(level);
      }
      setActiveTab('study');
    },
    [handleHskFilterChange],
  );

  const handleStartSentencesFromMenu = useCallback((level?: HskFilter) => {
    if (level) {
      setSentenceLevelFilter(level);
    }
    setActiveTab('sentences');
  }, []);

  const handlePracticeChar = useCallback((char: string) => {
    setSelectedChar(char);
    setActiveTab('study');
  }, []);

  const handlePracticeHardQueue = useCallback(() => {
    setHskFilter('all');
    setQueueFilter('hard');
    setSelectedChar(null);
    setActiveTab('study');
  }, []);

  const handleRefreshStrokeCache = useCallback(async () => {
    const status = await warmStrokeCache(true);
    setCacheStatus(status);
  }, []);

  const handleImportStore = useCallback((incoming: UserStore, mode: 'merge' | 'replace') => {
    setStore((prev) => (mode === 'merge' ? mergeUserStores(prev, incoming) : incoming));
  }, []);

  const handleResetStore = useCallback(() => {
    setStore(createEmptyStore());
    setSelectedChar(null);
  }, []);

  const handleInstallPwa = useCallback(async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    setDeferredInstallPrompt(null);
  }, [deferredInstallPrompt]);

  const desktopNavItems: { id: TabId; label: string; icon: typeof Pencil }[] = [
    { id: 'home', label: 'Inicio', icon: Home },
    { id: 'study', label: 'Hanzi', icon: Pencil },
    { id: 'sentences', label: 'Frases', icon: MessageSquareText },
    { id: 'catalog', label: 'Catálogo', icon: BookOpen },
    { id: 'ranking', label: 'Ranking', icon: Trophy },
    { id: 'stats', label: 'Stats', icon: BarChart3 },
    { id: 'backup', label: 'Datos', icon: Database },
  ];

  const mobileNavItems: { id: TabId; label: string; icon: typeof Pencil }[] = [
    { id: 'home', label: 'Inicio', icon: Home },
    { id: 'study', label: 'Hanzi', icon: Pencil },
    { id: 'sentences', label: 'Frases', icon: MessageSquareText },
    { id: 'ranking', label: 'Ranking', icon: Trophy },
    { id: 'stats', label: 'Stats', icon: BarChart3 },
  ];

  const firstDisplayName = (myProfile?.display_name ?? authUser?.displayName ?? '').split(' ')[0];

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-inner">
          <button
            type="button"
            className="brand-lockup-btn"
            onClick={() => setActiveTab('home')}
            title="Volver al menú de entrada"
          >
            <span className="brand-seal" aria-hidden="true">
              汉
            </span>
            <div className="brand-copy">
              <h1 className="brand-title">Hanzi HSK 1–2</h1>
              <p className="brand-subtitle">Hanzi · Frases · Ranking</p>
            </div>
          </button>

          <nav className="desktop-nav" aria-label="Navegación principal">
            {desktopNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-btn ${activeTab === item.id ? 'is-active' : ''}`}
                  onClick={() => setActiveTab(item.id)}
                  aria-current={activeTab === item.id ? 'page' : undefined}
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="header-status-group">
            {deferredInstallPrompt && (
              <button
                type="button"
                className="install-pill"
                onClick={handleInstallPwa}
                title="Instalar como aplicación offline"
              >
                <Download size={14} />
                <span className="hide-xs">Instalar</span>
              </button>
            )}

            <button
              type="button"
              className={`connectivity-pill ${!isOnline ? 'is-offline' : cacheStatus.ready ? 'is-ready' : ''}`}
              onClick={() => setActiveTab('backup')}
              title="Ver estado de caché offline y copia de seguridad"
            >
              {!isOnline ? (
                <>
                  <WifiOff size={13} />
                  <span className="hide-xs">Sin red</span>
                </>
              ) : cacheStatus.ready ? (
                <>
                  <CheckCircle2 size={13} />
                  <span className="hide-xs">Offline OK</span>
                </>
              ) : (
                <span className="hide-xs">Caché…</span>
              )}
            </button>

            <button
              type="button"
              className={`auth-header-pill ${authUser ? 'is-logged-in' : ''}`}
              onClick={() => setActiveTab('ranking')}
              title={
                authUser
                  ? `Cuenta Google: ${authUser.displayName}`
                  : 'Iniciar sesión con Google para el ranking'
              }
            >
              {authUser ? (
                <>
                  {authUser.avatarUrl ? (
                    <img
                      src={authUser.avatarUrl}
                      alt={authUser.displayName}
                      className="header-avatar"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="header-avatar-fallback">{firstDisplayName[0] ?? '汉'}</span>
                  )}
                  <span className="hide-xs">{firstDisplayName}</span>
                </>
              ) : (
                <>
                  <LogIn size={14} />
                  <span>Entrar</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {toastMessage && (
        <div className="floating-toast" role="status">
          <CheckCircle2 size={16} />
          <span>{toastMessage}</span>
        </div>
      )}

      <main className="app-main">
        {loadError ? (
          <div className="empty-state-card is-error">
            <h2>Error al cargar los datos</h2>
            <p>{loadError}</p>
          </div>
        ) : !dataset || !sentenceDataset ? (
          <div className="loading-card">
            <div className="loading-seal" aria-hidden="true">
              汉
            </div>
            <p>Cargando Hanzi, frases HSK 1–2 y caché local de trazos…</p>
          </div>
        ) : (
          <>
            {activeTab === 'home' && (
              <HomeMenuView
                hanziItems={dataset.items}
                sentenceItems={sentenceDataset.items}
                store={store}
                authUser={authUser}
                myProfile={myProfile}
                onStartHanzi={handleStartHanziFromMenu}
                onStartSentences={handleStartSentencesFromMenu}
                onOpenCatalog={() => setActiveTab('catalog')}
                onOpenRanking={() => setActiveTab('ranking')}
                onOpenStats={() => setActiveTab('stats')}
                onOpenBackup={() => setActiveTab('backup')}
              />
            )}

            {activeTab === 'study' && (
              <StudyView
                items={dataset.items}
                store={store}
                selectedChar={selectedChar}
                onSelectChar={setSelectedChar}
                hskFilter={hskFilter}
                onHskFilterChange={handleHskFilterChange}
                queueFilter={queueFilter}
                onQueueFilterChange={setQueueFilter}
                onRecordReview={handleRecordReview}
                onRecordQuiz={handleRecordQuiz}
                onSaveMnemonic={handleSaveMnemonic}
                onToggleFavorite={handleToggleFavorite}
                onUpdateSettings={handleUpdateSettings}
                onBackToMenu={() => setActiveTab('home')}
                onOpenCatalog={() => setActiveTab('catalog')}
              />
            )}

            {activeTab === 'sentences' && (
              <SentenceQuizView
                sentences={sentenceDataset.items}
                availableHanzi={availableHanziSet}
                store={store}
                levelFilter={sentenceLevelFilter}
                onLevelFilterChange={setSentenceLevelFilter}
                onRecordAnswer={handleRecordSentenceAnswer}
                onUpdateSettings={handleUpdateSettings}
                onPracticeHanziChar={handlePracticeChar}
                onBackToMenu={() => setActiveTab('home')}
                onOpenRanking={() => setActiveTab('ranking')}
              />
            )}

            {activeTab === 'catalog' && (
              <CatalogView
                items={dataset.items}
                store={store}
                onPracticeChar={handlePracticeChar}
                onSaveMnemonic={handleSaveMnemonic}
                onToggleFavorite={handleToggleFavorite}
              />
            )}

            {activeTab === 'ranking' && (
              <RankingView
                items={dataset.items}
                store={store}
                authUser={authUser}
                myProfile={myProfile}
                syncState={syncState}
                lastSyncedAt={lastSyncedAt}
                isOnline={isOnline}
                onSignInGoogle={handleSignInGoogle}
                onSignOut={handleSignOut}
                onSyncNow={handleSyncNow}
                onSaveProfileMeta={handleSaveProfileMeta}
              />
            )}

            {activeTab === 'stats' && (
              <StatsView
                items={dataset.items}
                sentenceTotal={sentenceDataset.items.length}
                store={store}
                onPracticeChar={handlePracticeChar}
                onPracticeHardQueue={handlePracticeHardQueue}
                onOpenCatalog={() => setActiveTab('catalog')}
                onOpenRanking={() => setActiveTab('ranking')}
                onOpenSentences={() => setActiveTab('sentences')}
              />
            )}

            {activeTab === 'backup' && (
              <BackupView
                store={store}
                datasetMeta={{
                  ...dataset.stats,
                  generatedAt: dataset.generatedAt,
                }}
                cacheStatus={cacheStatus}
                isOnline={isOnline}
                swReady={swReady}
                canInstallPwa={Boolean(deferredInstallPrompt)}
                authUser={authUser}
                myProfile={myProfile}
                syncState={syncState}
                onOpenRanking={() => setActiveTab('ranking')}
                onSignOut={handleSignOut}
                onInstallPwa={handleInstallPwa}
                onRefreshStrokeCache={handleRefreshStrokeCache}
                onImportStore={handleImportStore}
                onResetStore={handleResetStore}
              />
            )}
          </>
        )}
      </main>

      {/* Barra de navegación inferior para móvil (PWA standalone) */}
      <nav className="mobile-bottom-nav" aria-label="Navegación móvil">
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          const isCurrent =
            activeTab === item.id ||
            (item.id === 'study' && activeTab === 'catalog');
          return (
            <button
              key={item.id}
              type="button"
              className={`mobile-nav-btn ${isCurrent ? 'is-active' : ''}`}
              onClick={() => setActiveTab(item.id)}
              aria-current={isCurrent ? 'page' : undefined}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default App;
