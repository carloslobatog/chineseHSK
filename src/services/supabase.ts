import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';
import type {
  AuthUserSummary,
  HanziEntry,
  LeaderboardFilter,
  LeaderboardProfile,
  LeaderboardScope,
  UserStore,
} from '../types/hanzi';
import { computeLeaderboardMetrics, getCurrentWeekKey } from './xp';
import { validateBackupJson } from './storage';

function normalizeSupabaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    // Elimina sufijos copiados por error como `/rest/v1` o barras finales
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

const SUPABASE_URL = normalizeSupabaseUrl(
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '',
);
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

const IS_PLACEHOLDER_CONFIG =
  SUPABASE_URL.includes('tu-proyecto.supabase.co') ||
  SUPABASE_ANON_KEY.includes('tu-clave-anon-publica');

export const isSupabaseConfigured = Boolean(
  SUPABASE_URL && SUPABASE_ANON_KEY && !IS_PLACEHOLDER_CONFIG,
);

const PENDING_CLASS_KEY = 'hanzi_pending_class_code_v1';
const CACHED_LEADERBOARD_KEY = 'hanzi_cached_leaderboard_v1';
const CACHED_PROFILE_KEY = 'hanzi_cached_profile_v1';

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!clientInstance) {
    clientInstance = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return clientInstance;
}

export function sanitizeClassCode(raw: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned || 'GENERAL';
}

export function sanitizeDisplayName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 40) || 'Estudiante';
}

/**
 * Guarda un código de clase recibido por enlace de invitación (?clase=CHINO-2026)
 * para aplicarlo automáticamente al terminar el flujo de OAuth con Google.
 */
export function captureInviteClassCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const param = url.searchParams.get('clase') ?? url.searchParams.get('class');
    if (!param) return null;
    const code = sanitizeClassCode(param);
    localStorage.setItem(PENDING_CLASS_KEY, code);

    // Limpiar el parámetro de la barra de direcciones sin recargar
    url.searchParams.delete('clase');
    url.searchParams.delete('class');
    const cleanUrl = url.pathname + (url.search ? url.search : '') + url.hash;
    window.history.replaceState({}, '', cleanUrl);
    return code;
  } catch {
    return null;
  }
}

export function getPendingInviteClassCode(): string | null {
  try {
    return localStorage.getItem(PENDING_CLASS_KEY);
  } catch {
    return null;
  }
}

export function clearPendingInviteClassCode(): void {
  try {
    localStorage.removeItem(PENDING_CLASS_KEY);
  } catch {
    // ignorar
  }
}

export function mapAuthUser(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  const meta = user.user_metadata ?? {};
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.name === 'string' && meta.name) ||
    user.email?.split('@')[0] ||
    'Estudiante';
  const avatarUrl =
    (typeof meta.avatar_url === 'string' && meta.avatar_url) ||
    (typeof meta.picture === 'string' && meta.picture) ||
    null;

  return {
    id: user.id,
    email: user.email ?? null,
    displayName: sanitizeDisplayName(rawName),
    avatarUrl,
  };
}

export async function signInWithGoogle(): Promise<{ error: string | null }> {
  const client = getSupabaseClient();
  if (!client) {
    return { error: 'Supabase no está configurado en .env.local.' };
  }

  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  return { error: error ? error.message : null };
}

export async function signOutGoogle(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
  try {
    localStorage.removeItem(CACHED_PROFILE_KEY);
  } catch {
    // ignorar
  }
}

export async function getInitialAuthSession(): Promise<Session | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session;
}

export function subscribeAuthChanges(callback: (session: Session | null) => void): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const {
    data: { subscription },
  } = client.auth.onAuthStateChange((_event, session) => {
    callback(session);
  });
  return () => subscription.unsubscribe();
}

export function loadCachedProfile(): LeaderboardProfile | null {
  try {
    const raw = localStorage.getItem(CACHED_PROFILE_KEY);
    return raw ? (JSON.parse(raw) as LeaderboardProfile) : null;
  } catch {
    return null;
  }
}

function saveCachedProfile(profile: LeaderboardProfile): void {
  try {
    localStorage.setItem(CACHED_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignorar
  }
}

export async function fetchMyProfile(userId: string): Promise<LeaderboardProfile | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data, error } = await client
    .from('leaderboard_profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data) return null;
  const profile = data as LeaderboardProfile;
  saveCachedProfile(profile);
  return profile;
}

/**
 * Descarga el progreso y mnemotecnias guardados en la nube (si existen) para fusionarlos
 * con el estado local al iniciar sesión desde otro dispositivo.
 */
export async function pullCloudUserStore(userId: string): Promise<UserStore | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data, error } = await client
    .from('user_cloud_state')
    .select('store_json')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data?.store_json) return null;
  const validation = validateBackupJson(JSON.stringify(data.store_json));
  return validation.ok && validation.store ? validation.store : null;
}

/**
 * Sube las métricas agregadas al ranking (`leaderboard_profiles`) y el progreso privado
 * (`user_cloud_state`). Respeta el apodo y el código de clase elegidos por el usuario.
 */
export async function syncProgressToCloud(
  user: AuthUserSummary,
  items: HanziEntry[],
  store: UserStore,
  options?: { displayName?: string; classCode?: string },
): Promise<{ profile: LeaderboardProfile | null; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) {
    return { profile: null, error: 'Supabase no configurado' };
  }

  const metrics = computeLeaderboardMetrics(items, store);
  const existing = loadCachedProfile();
  const pendingInvite = getPendingInviteClassCode();

  const resolvedName = sanitizeDisplayName(
    options?.displayName ?? existing?.display_name ?? user.displayName,
  );
  const resolvedClass = sanitizeClassCode(
    options?.classCode ?? pendingInvite ?? existing?.class_code ?? 'GENERAL',
  );

  const profilePayload = {
    user_id: user.id,
    display_name: resolvedName,
    avatar_url: user.avatarUrl,
    class_code: resolvedClass,
    total_xp: metrics.totalXp,
    weekly_xp: metrics.weeklyXp,
    week_key: metrics.weekKey,
    mastered_count: metrics.masteredCount,
    hsk1_mastered: metrics.hsk1Mastered,
    hsk2_mastered: metrics.hsk2Mastered,
    practiced_count: metrics.practicedCount,
    quiz_accuracy: metrics.quizAccuracy,
    current_streak: metrics.currentStreak,
    best_streak: metrics.bestStreak,
    total_reviews: metrics.totalReviews,
    total_quizzes: metrics.totalQuizzes,
    updated_at: new Date().toISOString(),
  };

  const [profileRes, stateRes] = await Promise.all([
    client
      .from('leaderboard_profiles')
      .upsert(profilePayload, { onConflict: 'user_id' })
      .select()
      .single(),
    client.from('user_cloud_state').upsert(
      {
        user_id: user.id,
        store_json: store,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    ),
  ]);

  if (profileRes.error) {
    return { profile: null, error: profileRes.error.message };
  }
  if (stateRes.error) {
    return { profile: profileRes.data as LeaderboardProfile, error: stateRes.error.message };
  }

  if (pendingInvite) {
    clearPendingInviteClassCode();
  }

  const saved = profileRes.data as LeaderboardProfile;
  saveCachedProfile(saved);
  return { profile: saved, error: null };
}

export async function updateProfileSettings(
  user: AuthUserSummary,
  items: HanziEntry[],
  store: UserStore,
  displayName: string,
  classCode: string,
): Promise<{ profile: LeaderboardProfile | null; error: string | null }> {
  return syncProgressToCloud(user, items, store, {
    displayName: sanitizeDisplayName(displayName),
    classCode: sanitizeClassCode(classCode),
  });
}

function getEffectiveWeeklyXp(row: LeaderboardProfile, currentWeekKey: string): number {
  return row.week_key === currentWeekKey ? row.weekly_xp : 0;
}

export function sortLeaderboardRows(
  rows: LeaderboardProfile[],
  filter: LeaderboardFilter,
  currentWeekKey = getCurrentWeekKey(),
): LeaderboardProfile[] {
  return [...rows].sort((a, b) => {
    if (filter === 'weekly') {
      const diff =
        getEffectiveWeeklyXp(b, currentWeekKey) - getEffectiveWeeklyXp(a, currentWeekKey);
      if (diff !== 0) return diff;
      return b.total_xp - a.total_xp;
    }
    if (filter === 'mastered') {
      if (b.mastered_count !== a.mastered_count) return b.mastered_count - a.mastered_count;
      if (b.quiz_accuracy !== a.quiz_accuracy) return b.quiz_accuracy - a.quiz_accuracy;
      return b.total_xp - a.total_xp;
    }
    if (filter === 'streak') {
      if (b.current_streak !== a.current_streak) return b.current_streak - a.current_streak;
      if (b.best_streak !== a.best_streak) return b.best_streak - a.best_streak;
      return b.total_xp - a.total_xp;
    }
    // total
    if (b.total_xp !== a.total_xp) return b.total_xp - a.total_xp;
    return b.mastered_count - a.mastered_count;
  });
}

export interface LeaderboardFetchResult {
  rows: LeaderboardProfile[];
  fromCache: boolean;
  fetchedAt: string | null;
  error: string | null;
}

export async function fetchLeaderboard(
  filter: LeaderboardFilter,
  scope: LeaderboardScope,
  classCode: string,
): Promise<LeaderboardFetchResult> {
  const client = getSupabaseClient();
  const currentWeekKey = getCurrentWeekKey();
  const cacheKey = `${CACHED_LEADERBOARD_KEY}_${scope}_${scope === 'class' ? classCode : 'all'}`;

  if (!client) {
    return { rows: [], fromCache: false, fetchedAt: null, error: null };
  }

  try {
    let query = client.from('leaderboard_profiles').select('*').limit(100);
    if (scope === 'class') {
      query = query.eq('class_code', sanitizeClassCode(classCode));
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(error.message);
    }

    const normalized = ((data ?? []) as LeaderboardProfile[]).map((row) => ({
      ...row,
      weekly_xp: getEffectiveWeeklyXp(row, currentWeekKey),
    }));

    const sorted = sortLeaderboardRows(normalized, filter, currentWeekKey);
    const fetchedAt = new Date().toISOString();

    try {
      localStorage.setItem(cacheKey, JSON.stringify({ rows: sorted, fetchedAt }));
    } catch {
      // ignorar
    }

    return { rows: sorted, fromCache: false, fetchedAt, error: null };
  } catch (err) {
    // Fallback al último ranking guardado localmente si estamos sin conexión
    try {
      const cachedRaw = localStorage.getItem(cacheKey);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as {
          rows: LeaderboardProfile[];
          fetchedAt: string;
        };
        return {
          rows: sortLeaderboardRows(parsed.rows, filter, currentWeekKey),
          fromCache: true,
          fetchedAt: parsed.fetchedAt,
          error: null,
        };
      }
    } catch {
      // ignorar
    }

    return {
      rows: [],
      fromCache: false,
      fetchedAt: null,
      error: err instanceof Error ? err.message : 'No se pudo cargar el ranking.',
    };
  }
}

export function buildClassInviteUrl(classCode: string): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  const cleanCode = sanitizeClassCode(classCode);
  return `${base}?clase=${encodeURIComponent(cleanCode)}`;
}
