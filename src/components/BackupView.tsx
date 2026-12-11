import { useRef, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  HardDrive,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Trophy,
  Upload,
  Wifi,
  WifiOff,
  AlertTriangle,
} from 'lucide-react';
import type {
  AuthUserSummary,
  CloudSyncState,
  LeaderboardProfile,
  StrokeCacheStatus,
  UserStore,
} from '../types/hanzi';
import {
  buildBackupPayload,
  getLocalDateKey,
  validateBackupJson,
  type BackupValidationResult,
} from '../services/storage';

interface BackupViewProps {
  store: UserStore;
  datasetMeta: {
    total: number;
    hsk1: number;
    hsk2: number;
    generatedAt: string;
  };
  cacheStatus: StrokeCacheStatus;
  isOnline: boolean;
  swReady: boolean;
  canInstallPwa: boolean;
  authUser: AuthUserSummary | null;
  myProfile: LeaderboardProfile | null;
  syncState: CloudSyncState;
  onOpenRanking: () => void;
  onSignOut: () => Promise<void>;
  onInstallPwa: () => void;
  onRefreshStrokeCache: () => Promise<void>;
  onImportStore: (incoming: UserStore, mode: 'merge' | 'replace') => void;
  onResetStore: () => void;
}

export function BackupView({
  store,
  datasetMeta,
  cacheStatus,
  isOnline,
  swReady,
  canInstallPwa,
  authUser,
  myProfile,
  syncState,
  onOpenRanking,
  onSignOut,
  onInstallPwa,
  onRefreshStrokeCache,
  onImportStore,
  onResetStore,
}: BackupViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [pendingImport, setPendingImport] = useState<BackupValidationResult | null>(null);
  const [importFileName, setImportFileName] = useState<string>('');
  const [isRefreshingCache, setIsRefreshingCache] = useState(false);
  const [confirmResetStep, setConfirmResetStep] = useState(false);

  const backupSummary = buildBackupPayload(store).summary;

  const handleExportDownload = () => {
    const payload = buildBackupPayload(store);
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hanzi-hsk-backup-${getLocalDateKey()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setStatusMessage({
      tone: 'success',
      text: `Copia exportada (${payload.summary.practicedChars} Hanzi, ${payload.summary.mnemonicsCount} mnemotecnias).`,
    });
  };

  const handleCopyJson = async () => {
    try {
      const payload = buildBackupPayload(store);
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setStatusMessage({
        tone: 'success',
        text: 'Copia de seguridad JSON copiada al portapapeles.',
      });
    } catch {
      setStatusMessage({
        tone: 'error',
        text: 'No se pudo copiar al portapapeles. Usa el botón de descarga.',
      });
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    setStatusMessage(null);

    try {
      const text = await file.text();
      const validation = validateBackupJson(text);
      if (!validation.ok) {
        setPendingImport(null);
        setStatusMessage({
          tone: 'error',
          text: validation.error ?? 'Archivo JSON inválido.',
        });
      } else {
        setPendingImport(validation);
      }
    } catch {
      setPendingImport(null);
      setStatusMessage({
        tone: 'error',
        text: 'No se pudo leer el archivo seleccionado.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmImport = (mode: 'merge' | 'replace') => {
    if (!pendingImport?.store) return;
    onImportStore(pendingImport.store, mode);
    setStatusMessage({
      tone: 'success',
      text:
        mode === 'merge'
          ? 'Copia de seguridad fusionada correctamente con tus datos locales.'
          : 'Datos locales reemplazados con la copia de seguridad importada.',
    });
    setPendingImport(null);
    setImportFileName('');
  };

  const handleVerifyCache = async () => {
    setIsRefreshingCache(true);
    try {
      await onRefreshStrokeCache();
      setStatusMessage({
        tone: 'success',
        text: 'Caché local de trazos verificada y lista para uso 100 % sin red.',
      });
    } finally {
      setIsRefreshingCache(false);
    }
  };

  const handleReset = () => {
    if (!confirmResetStep) {
      setConfirmResetStep(true);
      return;
    }
    onResetStore();
    setConfirmResetStep(false);
    setStatusMessage({
      tone: 'success',
      text: 'Se han borrado el progreso y las mnemotecnias locales.',
    });
  };

  return (
    <div className="backup-view">
      {statusMessage && (
        <div
          className={`banner-alert is-${statusMessage.tone}`}
          role="status"
          aria-live="polite"
        >
          {statusMessage.tone === 'success' ? (
            <CheckCircle2 size={17} />
          ) : (
            <AlertTriangle size={17} />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Cuenta Google y sincronización con el ranking */}
      <section className="section-card">
        <div className="section-card-head">
          <h2>
            <Cloud size={18} />
            <span>Cuenta Google y sincronización</span>
          </h2>
          <span className={`offline-badge ${authUser ? 'is-ready' : 'is-pending'}`}>
            {authUser
              ? syncState === 'synced'
                ? 'Sincronizado'
                : syncState === 'pending'
                  ? 'Pendiente sin red'
                  : 'Conectado'
              : 'Modo solo local'}
          </span>
        </div>

        {authUser ? (
          <>
            <p className="muted-note">
              Conectado como <strong>{myProfile?.display_name ?? authUser.displayName}</strong>
              {authUser.email ? ` (${authUser.email})` : ''} · Sala de clase:{' '}
              <strong>{myProfile?.class_code ?? 'GENERAL'}</strong>. Tu progreso y mnemotecnias se
              guardan primero en local (offline) y se sincronizan automáticamente con Supabase al
              tener conexión.
            </p>
            <div className="backup-actions-row">
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenRanking}>
                <Trophy size={14} />
                <span>Abrir ranking y sala</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void onSignOut()}
              >
                <LogOut size={14} />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted-note">
              Actualmente usas la app en modo 100 % local. Si quieres competir en el ranking con tus
              compañeros de clase o sincronizar tu avance entre dispositivos, puedes iniciar sesión
              con Google desde la pestaña Ranking.
            </p>
            <div className="backup-actions-row">
              <button type="button" className="btn btn-primary btn-sm" onClick={onOpenRanking}>
                <Trophy size={14} />
                <span>Ir a Ranking / Entrar con Google</span>
              </button>
            </div>
          </>
        )}
      </section>

      {/* Copia de seguridad JSON */}
      <section className="section-card">
        <div className="section-card-head">
          <h2>
            <Database size={18} />
            <span>Copia de seguridad en JSON</span>
          </h2>
          <span className="meta-chip">Exportación local</span>
        </div>

        <p className="muted-note">
          Puedes exportar en cualquier momento (incluso sin internet) un archivo JSON con todo tu
          progreso, racha diaria, estadísticas de quiz y mnemotecnias propias.
        </p>

        <div className="backup-summary-strip">
          <div>
            <strong>{backupSummary.practicedChars}</strong>
            <span>Hanzi con progreso</span>
          </div>
          <div>
            <strong>{backupSummary.mnemonicsCount}</strong>
            <span>Mnemotecnias</span>
          </div>
          <div>
            <strong>{backupSummary.activityDays}</strong>
            <span>Días registrados</span>
          </div>
        </div>

        <div className="backup-actions-row">
          <button type="button" className="btn btn-primary" onClick={handleExportDownload}>
            <Download size={16} />
            <span>Exportar JSON</span>
          </button>

          <button type="button" className="btn btn-secondary" onClick={handleCopyJson}>
            <Copy size={15} />
            <span>Copiar JSON</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={16} />
            <span>Importar JSON</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={handleFileChange}
          />
        </div>

        {pendingImport?.ok && pendingImport.summary && (
          <div className="import-preview-box">
            <div className="import-preview-head">
              <strong>Vista previa: {importFileName}</strong>
              {pendingImport.exportedAt && (
                <span className="muted-note">
                  Fecha: {new Date(pendingImport.exportedAt).toLocaleString('es-ES')}
                </span>
              )}
            </div>
            <p className="import-preview-counts">
              Contiene <strong>{pendingImport.summary.practicedChars}</strong> Hanzi con progreso,{' '}
              <strong>{pendingImport.summary.mnemonicsCount}</strong> mnemotecnias y{' '}
              <strong>{pendingImport.summary.activityDays}</strong> días de historial.
            </p>
            <div className="import-preview-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => handleConfirmImport('merge')}
              >
                Fusionar con mis datos
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleConfirmImport('replace')}
              >
                Reemplazar todo
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setPendingImport(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Estado Offline & caché local del charDataLoader */}
      <section className="section-card">
        <div className="section-card-head">
          <h2>
            <HardDrive size={18} />
            <span>Uso 100 % sin red y caché local</span>
          </h2>
          <span className={`offline-badge ${cacheStatus.ready ? 'is-ready' : 'is-pending'}`}>
            {cacheStatus.ready ? 'Listo sin red' : 'Preparando caché'}
          </span>
        </div>

        <div className="offline-grid">
          <div className="offline-item">
            <span className="offline-item-icon">
              {isOnline ? <Wifi size={16} /> : <WifiOff size={16} />}
            </span>
            <div>
              <strong>Conexión actual</strong>
              <p className="muted-note">
                {isOnline
                  ? 'En línea (la app no requiere red para funcionar)'
                  : 'Sin conexión · Operando 100 % desde caché local'}
              </p>
            </div>
          </div>

          <div className="offline-item">
            <span className="offline-item-icon">
              <Database size={16} />
            </span>
            <div>
              <strong>Caché local de trazos (charDataLoader)</strong>
              <p className="muted-note">
                {cacheStatus.cachedCount} / {cacheStatus.expectedCount || datasetMeta.total} caracteres
                almacenados en IndexedDB y memoria · 0 peticiones a CDN externos.
              </p>
            </div>
          </div>

          <div className="offline-item">
            <span className="offline-item-icon">
              <ShieldCheck size={16} />
            </span>
            <div>
              <strong>Service Worker PWA</strong>
              <p className="muted-note">
                {swReady
                  ? 'Activo y precacheado para abrir la app sin internet.'
                  : 'Disponible en versión de producción compilada o tras recarga.'}
              </p>
            </div>
          </div>
        </div>

        <div className="backup-actions-row">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleVerifyCache}
            disabled={isRefreshingCache}
          >
            <RefreshCw size={15} className={isRefreshingCache ? 'spin' : ''} />
            <span>
              {isRefreshingCache
                ? 'Verificando caché local…'
                : 'Verificar caché offline de trazos'}
            </span>
          </button>

          {canInstallPwa && (
            <button type="button" className="btn btn-primary" onClick={onInstallPwa}>
              <Smartphone size={15} />
              <span>Instalar app (PWA)</span>
            </button>
          )}
        </div>
      </section>

      {/* Información del dataset y zona de reinicio */}
      <div className="stats-two-col">
        <section className="section-card">
          <div className="section-card-head">
            <h2>Fuentes del dataset local</h2>
          </div>
          <ul className="sources-list">
            <li>
              <strong>HSK 1 y HSK 2:</strong> {datasetMeta.total} Hanzi únicos ({datasetMeta.hsk1} en
              HSK 1 + {datasetMeta.hsk2} en HSK 2).
            </li>
            <li>
              <strong>Make Me a Hanzi:</strong> trazos SVG, medianas, radicales, descomposición IDS y
              etimología.
            </li>
            <li>
              <strong>CC-CEDICT:</strong> lecturas pinyin, tonos, formas tradicionales y significados.
            </li>
            <li>
              <strong>Privacidad:</strong> el inicio de sesión con Google es opcional para el ranking;
              tus mnemotecnias personales son privadas (RLS por usuario) y el modo offline funciona
              siempre sin conexión.
            </li>
          </ul>
        </section>

        <section className="section-card danger-zone-card">
          <div className="section-card-head">
            <h2>Reiniciar datos locales</h2>
          </div>
          <p className="muted-note">
            Borra todo el historial de repasos, estadísticas y mnemotecnias guardadas en este
            navegador. Te recomendamos exportar primero una copia en JSON.
          </p>
          <div className="backup-actions-row">
            <button
              type="button"
              className={`btn ${confirmResetStep ? 'btn-danger' : 'btn-danger-ghost'}`}
              onClick={handleReset}
            >
              <Trash2 size={15} />
              <span>
                {confirmResetStep
                  ? 'Confirmar borrado definitivo'
                  : 'Borrar progreso y mnemotecnias'}
              </span>
            </button>
            {confirmResetStep && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setConfirmResetStep(false)}
              >
                Cancelar
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
