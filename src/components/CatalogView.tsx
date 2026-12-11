import { useMemo, useState } from 'react';
import {
  BookOpen,
  Pencil,
  Search,
  Star,
  Volume2,
  X,
} from 'lucide-react';
import type { HanziEntry, MasteryLevel, UserStore } from '../types/hanzi';
import { getMasteryLevel } from '../services/storage';
import { getToneColorClass, isSpeechAvailable, speakChinese, normalizeForSearch } from '../utils/pinyin';
import { MnemonicEditor } from './MnemonicEditor';

type CatalogFilter =
  | 'all'
  | 'hsk1'
  | 'hsk2'
  | 'with-mnemonic'
  | 'favorites'
  | 'new'
  | 'learning'
  | 'mastered';

interface CatalogViewProps {
  items: HanziEntry[];
  store: UserStore;
  onPracticeChar: (char: string) => void;
  onSaveMnemonic: (char: string, text: string) => void;
  onToggleFavorite: (char: string) => void;
}

const MASTERY_LABELS: Record<MasteryLevel, string> = {
  new: 'Sin ver',
  learning: 'Aprendiendo',
  reviewing: 'Consolidando',
  mastered: 'Dominado',
};

export function CatalogView({
  items,
  store,
  onPracticeChar,
  onSaveMnemonic,
  onToggleFavorite,
}: CatalogViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<CatalogFilter>('all');
  const [inspectedEntry, setInspectedEntry] = useState<HanziEntry | null>(null);

  const counts = useMemo(() => {
    let hsk1 = 0;
    let hsk2 = 0;
    let withMnemonic = 0;
    let favorites = 0;
    let mastered = 0;
    for (const item of items) {
      if (item.hskLevel === 1) hsk1 += 1;
      else hsk2 += 1;
      if (store.mnemonicsByChar[item.char]) withMnemonic += 1;
      const p = store.progressByChar[item.char];
      if (p?.favorite) favorites += 1;
      if (getMasteryLevel(p) === 'mastered') mastered += 1;
    }
    return { total: items.length, hsk1, hsk2, withMnemonic, favorites, mastered };
  }, [items, store.mnemonicsByChar, store.progressByChar]);

  const filteredItems = useMemo(() => {
    const q = normalizeForSearch(query);

    return items.filter((item) => {
      const progress = store.progressByChar[item.char];
      const mastery = getMasteryLevel(progress);
      const mnemonic = store.mnemonicsByChar[item.char] ?? '';

      if (filter === 'hsk1' && item.hskLevel !== 1) return false;
      if (filter === 'hsk2' && item.hskLevel !== 2) return false;
      if (filter === 'with-mnemonic' && !mnemonic) return false;
      if (filter === 'favorites' && !progress?.favorite) return false;
      if (filter === 'new' && mastery !== 'new') return false;
      if (filter === 'learning' && mastery !== 'learning' && mastery !== 'reviewing') return false;
      if (filter === 'mastered' && mastery !== 'mastered') return false;

      if (!q) return true;

      return (
        item.char.includes(query.trim()) ||
        item.traditional.some((t) => t.includes(query.trim())) ||
        item.radical.char === query.trim() ||
        item.pinyinPlain.includes(q) ||
        normalizeForSearch(item.pinyin).includes(q) ||
        normalizeForSearch(item.definition).includes(q) ||
        normalizeForSearch(item.radical.nameEs ?? '').includes(q) ||
        item.meanings.some((m) => normalizeForSearch(m).includes(q)) ||
        normalizeForSearch(mnemonic).includes(q)
      );
    });
  }, [items, query, filter, store.progressByChar, store.mnemonicsByChar]);

  const speechReady = isSpeechAvailable();

  return (
    <div className="catalog-view">
      <div className="catalog-header-card">
        <div className="search-input-wrap">
          <Search size={17} className="search-icon" />
          <input
            type="search"
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por Hanzi, pinyin (ej. hao), significado, radical o mnemotecnia…"
            aria-label="Buscar caracteres Hanzi"
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setQuery('')}
              aria-label="Limpiar búsqueda"
            >
              <X size={15} />
            </button>
          )}
        </div>

        <div className="filter-chips-row" role="group" aria-label="Filtros del catálogo">
          {(
            [
              { id: 'all', label: `Todos (${counts.total})` },
              { id: 'hsk1', label: `HSK 1 (${counts.hsk1})` },
              { id: 'hsk2', label: `HSK 2 (${counts.hsk2})` },
              { id: 'with-mnemonic', label: `Con mnemotecnia (${counts.withMnemonic})` },
              { id: 'favorites', label: `Favoritos (${counts.favorites})` },
              { id: 'learning', label: 'En progreso' },
              { id: 'mastered', label: `Dominados (${counts.mastered})` },
              { id: 'new', label: 'Sin ver' },
            ] as { id: CatalogFilter; label: string }[]
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`filter-chip ${filter === chip.id ? 'is-active' : ''}`}
              onClick={() => setFilter(chip.id)}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      <div className="catalog-meta-bar">
        <span>
          Mostrando <strong>{filteredItems.length}</strong> de {items.length} Hanzi
        </span>
        <span className="muted-note">Pulsa cualquier carácter para editar su mnemotecnia o practicar trazos</span>
      </div>

      {filteredItems.length === 0 ? (
        <div className="empty-state-card">
          <p>No hay caracteres que coincidan con tu búsqueda o filtro.</p>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setQuery('');
              setFilter('all');
            }}
          >
            Restablecer filtros
          </button>
        </div>
      ) : (
        <div className="hanzi-grid">
          {filteredItems.map((item) => {
            const progress = store.progressByChar[item.char];
            const mastery = getMasteryLevel(progress);
            const hasMnemonic = Boolean(store.mnemonicsByChar[item.char]);

            return (
              <button
                key={item.char}
                type="button"
                className={`hanzi-tile mastery-${mastery}`}
                onClick={() => setInspectedEntry(item)}
              >
                <div className="tile-top">
                  <span className={`hsk-mini is-hsk${item.hskLevel}`}>H{item.hskLevel}</span>
                  <div className="tile-indicators">
                    {hasMnemonic && (
                      <span className="tile-badge-icon" title="Tiene mnemotecnia propia">
                        <BookOpen size={12} />
                      </span>
                    )}
                    {progress?.favorite && (
                      <span className="tile-badge-icon is-star" title="Favorito">
                        <Star size={12} fill="currentColor" />
                      </span>
                    )}
                    <span className={`mastery-dot is-${mastery}`} title={MASTERY_LABELS[mastery]} />
                  </div>
                </div>

                <span className="tile-glyph" lang="zh-Hans">
                  {item.char}
                </span>

                <span className={`tile-pinyin ${getToneColorClass(item.tone)}`}>
                  {item.pinyin}
                </span>

                <span className="tile-def">{item.definition}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Modal rápido de inspección + edición de mnemotecnia */}
      {inspectedEntry && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Detalle de ${inspectedEntry.char}`}
          onClick={() => setInspectedEntry(null)}
        >
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-char-summary">
                <span className="modal-glyph" lang="zh-Hans">
                  {inspectedEntry.char}
                </span>
                <div>
                  <div className="hero-badges">
                    <span className={`hsk-badge is-hsk${inspectedEntry.hskLevel}`}>
                      HSK {inspectedEntry.hskLevel}
                    </span>
                    <span className="stroke-badge">{inspectedEntry.strokeCount} trazos</span>
                    <span className="meta-chip is-cinnabar">
                      Radical {inspectedEntry.radical.char}
                      {inspectedEntry.radical.nameEs ? ` · ${inspectedEntry.radical.nameEs}` : ''}
                    </span>
                  </div>
                  <div className="modal-pinyin-line">
                    <span className={`hero-pinyin ${getToneColorClass(inspectedEntry.tone)}`}>
                      {inspectedEntry.pinyin}
                    </span>
                    {speechReady && (
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => speakChinese(inspectedEntry.char)}
                        aria-label="Pronunciar"
                      >
                        <Volume2 size={16} />
                      </button>
                    )}
                    <button
                      type="button"
                      className={`icon-btn ${
                        store.progressByChar[inspectedEntry.char]?.favorite ? 'is-favorited' : ''
                      }`}
                      onClick={() => onToggleFavorite(inspectedEntry.char)}
                      aria-label="Favorito"
                    >
                      <Star
                        size={16}
                        fill={
                          store.progressByChar[inspectedEntry.char]?.favorite ? 'currentColor' : 'none'
                        }
                      />
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="icon-btn"
                onClick={() => setInspectedEntry(null)}
                aria-label="Cerrar"
              >
                <X size={18} />
              </button>
            </div>

            <p className="hero-definition">{inspectedEntry.definition}</p>

            {inspectedEntry.decomposition.ids && (
              <div className="modal-decomp-strip">
                <span>
                  Estructura: <strong>{inspectedEntry.decomposition.structureLabelEs}</strong>
                </span>
                <code>{inspectedEntry.decomposition.ids}</code>
              </div>
            )}

            <MnemonicEditor
              entry={inspectedEntry}
              value={store.mnemonicsByChar[inspectedEntry.char] ?? ''}
              onSave={onSaveMnemonic}
              compact
            />

            <div className="modal-footer-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setInspectedEntry(null)}
              >
                Cerrar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const target = inspectedEntry.char;
                  setInspectedEntry(null);
                  onPracticeChar(target);
                }}
              >
                <Pencil size={15} />
                <span>Practicar en el lienzo</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
