import type { CharacterJson } from 'hanzi-writer';
import type {
  CharStrokeData,
  HanziDataset,
  SentenceDataset,
  StrokeCacheStatus,
  StrokesBundle,
} from '../types/hanzi';

/**
 * Caché local multicapa para HanziWriter (`charDataLoader`) y datasets HSK 1–2:
 *   1. Memoria RAM (Map<char, CharStrokeData>) -> acceso < 0.1 ms
 *   2. IndexedDB persistente (`hanzi-hsk-offline-v1`) -> sobrevive reinicios y modo avión
 *   3. Bundles locales precacheados por el Service Worker (`/data/*.json`)
 *
 * Nunca realiza llamadas a CDNs externos (como jsDelivr): uso 100 % sin red.
 */

const DB_NAME = 'hanzi-hsk-offline-v1';
const DB_VERSION = 1;
const STROKES_STORE = 'strokes';
const META_STORE = 'meta';

const STROKES_URL = '/data/hanzi-strokes.json';
const DATASET_URL = '/data/hsk-hanzi.json';
const SENTENCES_URL = '/data/hsk-sentences.json';

const memoryStrokeCache = new Map<string, CharStrokeData>();
let inflightWarmPromise: Promise<StrokeCacheStatus> | null = null;
let dbPromise: Promise<IDBDatabase> | null = null;

function openOfflineDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible en este navegador'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STROKES_STORE)) {
        db.createObjectStore(STROKES_STORE);
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('No se pudo abrir IndexedDB'));
    };
  });

  return dbPromise;
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  try {
    const db = await openOfflineDB();
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}

async function idbPut<T>(storeName: string, key: string, value: T): Promise<void> {
  try {
    const db = await openOfflineDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Continuar con caché en memoria si IndexedDB está bloqueado (p. ej. modo privado estricto)
  }
}

async function idbCount(storeName: string): Promise<number> {
  try {
    const db = await openOfflineDB();
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return 0;
  }
}

async function idbSaveAllStrokes(
  chars: Record<string, CharStrokeData>,
  generatedAt: string,
): Promise<void> {
  try {
    const db = await openOfflineDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STROKES_STORE, META_STORE], 'readwrite');
      const strokesStore = tx.objectStore(STROKES_STORE);
      const metaStore = tx.objectStore(META_STORE);

      for (const [char, data] of Object.entries(chars)) {
        strokesStore.put(data, char);
      }

      metaStore.put(
        {
          count: Object.keys(chars).length,
          generatedAt,
          syncedAt: new Date().toISOString(),
        },
        'strokesMeta',
      );

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback silencioso a memoria RAM si IndexedDB falla
  }
}

async function idbHydrateMemory(): Promise<number> {
  try {
    const db = await openOfflineDB();
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STROKES_STORE, 'readonly');
      const store = tx.objectStore(STROKES_STORE);
      const cursorReq = store.openCursor();
      let loaded = 0;

      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          memoryStrokeCache.set(String(cursor.key), cursor.value as CharStrokeData);
          loaded += 1;
          cursor.continue();
        } else {
          resolve(loaded);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  } catch {
    return 0;
  }
}

/**
 * Carga el dataset principal HSK 1–2 (metadatos) con respaldo persistente en IndexedDB.
 */
export async function loadHanziDataset(): Promise<HanziDataset> {
  try {
    const response = await fetch(DATASET_URL, { cache: 'default' });
    if (response.ok) {
      const dataset = (await response.json()) as HanziDataset;
      void idbPut(META_STORE, 'hskDataset', dataset);
      return dataset;
    }
  } catch {
    // Si falla fetch (sin SW aún o sin red), intentar desde IndexedDB
  }

  const cached = await idbGet<HanziDataset>(META_STORE, 'hskDataset');
  if (cached) {
    return cached;
  }

  throw new Error('No se pudo cargar el dataset local de HSK 1–2.');
}

/**
 * Carga el banco de frases HSK 1–2 para el juego de 4 opciones con respaldo en IndexedDB.
 */
export async function loadSentenceDataset(): Promise<SentenceDataset> {
  try {
    const response = await fetch(SENTENCES_URL, { cache: 'default' });
    if (response.ok) {
      const dataset = (await response.json()) as SentenceDataset;
      void idbPut(META_STORE, 'hskSentences', dataset);
      return dataset;
    }
  } catch {
    // Fallback a IndexedDB si falla la red
  }

  const cached = await idbGet<SentenceDataset>(META_STORE, 'hskSentences');
  if (cached) {
    return cached;
  }

  throw new Error('No se pudo cargar el banco local de frases HSK 1–2.');
}

/**
 * Hidrata la caché local (memoria + IndexedDB) desde `/data/hanzi-strokes.json`
 * para garantizar que `charDataLoader` funcione 100 % sin red.
 */
export async function warmStrokeCache(forceReload = false): Promise<StrokeCacheStatus> {
  if (inflightWarmPromise && !forceReload) {
    return inflightWarmPromise;
  }

  const task = (async (): Promise<StrokeCacheStatus> => {
    const meta = await idbGet<{ count: number; generatedAt: string; syncedAt: string }>(
      META_STORE,
      'strokesMeta',
    );

    // Si ya está todo en memoria y no se forzó recarga
    if (!forceReload && meta && memoryStrokeCache.size >= meta.count && meta.count > 0) {
      return {
        ready: true,
        cachedCount: memoryStrokeCache.size,
        expectedCount: meta.count,
        source: 'memory',
        lastSyncedAt: meta.syncedAt,
      };
    }

    // Si IndexedDB ya tiene todos los trazos, hidratar memoria sin tocar la red
    if (!forceReload && meta && meta.count > 0) {
      const idbStored = await idbCount(STROKES_STORE);
      if (idbStored >= meta.count) {
        const hydrated = await idbHydrateMemory();
        return {
          ready: hydrated >= meta.count,
          cachedCount: hydrated,
          expectedCount: meta.count,
          source: 'idb',
          lastSyncedAt: meta.syncedAt,
        };
      }
    }

    // Leer el bundle precacheado por Workbox (/data/hanzi-strokes.json) y guardarlo en memoria + IndexedDB
    try {
      const response = await fetch(STROKES_URL, {
        cache: forceReload ? 'reload' : 'default',
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const bundle = (await response.json()) as StrokesBundle;
      for (const [char, data] of Object.entries(bundle.chars)) {
        memoryStrokeCache.set(char, data);
      }
      await idbSaveAllStrokes(bundle.chars, bundle.generatedAt);

      return {
        ready: memoryStrokeCache.size > 0,
        cachedCount: memoryStrokeCache.size,
        expectedCount: bundle.count,
        source: 'bundle',
        lastSyncedAt: new Date().toISOString(),
      };
    } catch {
      // Si el fetch falla estando offline, hidratar lo que haya en IndexedDB
      const hydrated = await idbHydrateMemory();
      return {
        ready: hydrated > 0,
        cachedCount: hydrated,
        expectedCount: meta?.count ?? hydrated,
        source: hydrated > 0 ? 'idb' : 'empty',
        lastSyncedAt: meta?.syncedAt ?? null,
      };
    }
  })();

  inflightWarmPromise = task;
  try {
    return await task;
  } finally {
    inflightWarmPromise = null;
  }
}

export async function getStrokeCacheStatus(): Promise<StrokeCacheStatus> {
  const meta = await idbGet<{ count: number; generatedAt: string; syncedAt: string }>(
    META_STORE,
    'strokesMeta',
  );
  const idbStored = await idbCount(STROKES_STORE);
  const effectiveCount = Math.max(memoryStrokeCache.size, idbStored);
  const expectedCount = meta?.count ?? effectiveCount;

  return {
    ready: effectiveCount > 0 && effectiveCount >= expectedCount,
    cachedCount: effectiveCount,
    expectedCount,
    source: memoryStrokeCache.size > 0 ? 'memory' : idbStored > 0 ? 'idb' : 'empty',
    lastSyncedAt: meta?.syncedAt ?? null,
  };
}

/**
 * Obtiene los datos de trazo de un carácter desde la caché local (RAM -> IDB -> bundle local).
 */
export async function getLocalCharStrokeData(char: string): Promise<CharStrokeData> {
  const fromMem = memoryStrokeCache.get(char);
  if (fromMem) return fromMem;

  const fromIdb = await idbGet<CharStrokeData>(STROKES_STORE, char);
  if (fromIdb) {
    memoryStrokeCache.set(char, fromIdb);
    return fromIdb;
  }

  // Asegurar que el bundle local se ha cargado e hidratado
  await warmStrokeCache();
  const afterWarm = memoryStrokeCache.get(char);
  if (afterWarm) return afterWarm;

  throw new Error(`No hay datos de trazo locales para el carácter "${char}".`);
}

/**
 * `charDataLoader` personalizado para HanziWriter.
 * Funciona 100 % offline sin recurrir nunca al CDN externo de jsDelivr.
 */
export function offlineCharDataLoader(
  char: string,
  onLoad: (data: CharacterJson) => void,
  onError: (err?: unknown) => void,
): void {
  getLocalCharStrokeData(char)
    .then((data) => {
      onLoad(data as CharacterJson);
    })
    .catch((err) => {
      onError(err);
    });
}
