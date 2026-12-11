import { useEffect, useState } from 'react';
import { BookOpen, Check, Edit3, Sparkles, Trash2, X } from 'lucide-react';
import type { HanziEntry } from '../types/hanzi';

interface MnemonicEditorProps {
  entry: HanziEntry;
  value: string;
  onSave: (char: string, text: string) => void;
  compact?: boolean;
  startEditing?: boolean;
}

export function MnemonicEditor({
  entry,
  value,
  onSave,
  compact = false,
  startEditing = false,
}: MnemonicEditorProps) {
  const [isEditing, setIsEditing] = useState(startEditing);
  const [draft, setDraft] = useState(value);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    setDraft(value);
    setIsEditing(startEditing);
    setJustSaved(false);
  }, [entry.char, value, startEditing]);

  const handleSave = () => {
    const trimmed = draft.trim();
    onSave(entry.char, trimmed);
    setIsEditing(false);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1800);
  };

  const handleDelete = () => {
    setDraft('');
    onSave(entry.char, '');
    setIsEditing(false);
  };

  const handleUseEtymologyDraft = () => {
    const parts = entry.decomposition.components
      .map((c) => `${c.char}${c.meaning ? ` (${c.meaning})` : ''}`)
      .join(' + ');
    const hint = entry.etymology?.hint;
    const suggestion = hint
      ? `${hint}${parts ? ` · Partes: ${parts}` : ''}`
      : parts
        ? `Componentes: ${parts}`
        : `${entry.char} (${entry.pinyin}): ${entry.definition}`;
    setDraft((prev) => (prev.trim() ? `${prev.trim()}\n${suggestion}` : suggestion));
  };

  return (
    <div className={`mnemonic-card ${compact ? 'is-compact' : ''}`}>
      <div className="mnemonic-header">
        <div className="mnemonic-title-group">
          <BookOpen size={16} />
          <h3>Mnemotecnia propia</h3>
          {justSaved && (
            <span className="saved-pill">
              <Check size={13} /> Guardada
            </span>
          )}
        </div>

        {!isEditing ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setIsEditing(true)}
          >
            <Edit3 size={14} />
            <span>{value ? 'Editar' : 'Añadir'}</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setDraft(value);
              setIsEditing(false);
            }}
          >
            <X size={14} />
            <span>Cancelar</span>
          </button>
        )}
      </div>

      {isEditing ? (
        <div className="mnemonic-editor-body">
          <textarea
            className="mnemonic-textarea"
            rows={compact ? 3 : 4}
            maxLength={500}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Escribe tu historia o truco para recordar ${entry.char} (${entry.pinyin})…`}
            autoFocus
          />

          <div className="mnemonic-editor-footer">
            <div className="mnemonic-helper-actions">
              {(entry.etymology?.hint || entry.decomposition.components.length > 0) && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleUseEtymologyDraft}
                  title="Insertar pista basada en la etimología y descomposición"
                >
                  <Sparkles size={14} />
                  <span>Usar pista de radicales</span>
                </button>
              )}
              <span className="char-counter">{draft.length}/500</span>
            </div>

            <div className="mnemonic-save-actions">
              {value && (
                <button
                  type="button"
                  className="btn btn-danger-ghost btn-sm"
                  onClick={handleDelete}
                  title="Borrar mnemotecnia"
                >
                  <Trash2 size={14} />
                </button>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={handleSave}>
                <Check size={14} />
                <span>Guardar</span>
              </button>
            </div>
          </div>
        </div>
      ) : value ? (
        <p className="mnemonic-text">{value}</p>
      ) : (
        <button
          type="button"
          className="mnemonic-empty-trigger"
          onClick={() => setIsEditing(true)}
        >
          Sin mnemotecnia aún para <strong>{entry.char}</strong>. Pulsa aquí para escribir tu regla
          memotécnica personal (se guarda 100 % en tu dispositivo).
        </button>
      )}
    </div>
  );
}
