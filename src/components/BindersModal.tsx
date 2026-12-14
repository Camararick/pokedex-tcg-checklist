import { useState } from "react";
import { BookMarked, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { usePokedexStore } from "@/lib/local-store";

interface BindersModalProps {
  open: boolean;
  onClose: () => void;
}

export function BindersModal({ open, onClose }: BindersModalProps) {
  const {
    data,
    activeBinder,
    setActiveBinder,
    createBinder,
    renameBinder,
    deleteBinder,
  } = usePokedexStore();

  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  if (!open) return null;

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    createBinder(trimmed);
    setNewName("");
  }

  function handleSaveRename(id: string) {
    if (editValue.trim()) {
      renameBinder(id, editValue.trim());
    }
    setEditingId(null);
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="binders-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2 id="binders-modal-title" className="modal-title">
              <BookMarked size={19} color="var(--primary)" /> Gerenciar Fichários
            </h2>
            <p className="modal-desc">
              Crie fichários separados (ex.: Coleção Principal, Holos, Cartas PT-BR, Trocas). Todos
              sincronizam juntos no Google Drive.
            </p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <ul className="backup-list" style={{ maxHeight: 260 }}>
          {data.binders.map((b) => {
            const count = Object.keys(b.collected).length;
            const isActive = b.id === activeBinder.id;
            const isEditing = editingId === b.id;

            return (
              <li key={b.id} className="backup-item">
                {isEditing ? (
                  <div style={{ display: "flex", gap: "0.4rem", flex: 1 }}>
                    <input
                      type="text"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSaveRename(b.id);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      autoFocus
                      style={{
                        flex: 1,
                        border: "1px solid var(--primary)",
                        borderRadius: 6,
                        padding: "0.3rem 0.5rem",
                        background: "var(--bg)",
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleSaveRename(b.id)}
                    >
                      <Check size={14} />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      style={{
                        flex: 1,
                        textAlign: "left",
                        background: "transparent",
                        border: "none",
                        padding: 0,
                      }}
                      onClick={() => {
                        setActiveBinder(b.id);
                        onClose();
                      }}
                    >
                      <div className="backup-title">
                        {b.name} {isActive ? "• Ativo" : ""}
                      </div>
                      <div className="backup-sub">
                        {count} / 1.025 Pokémon ({((count / 1025) * 100).toFixed(1)}%)
                      </div>
                    </button>

                    <div style={{ display: "flex", gap: "0.25rem", flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="Renomear"
                        onClick={() => {
                          setEditingId(b.id);
                          setEditValue(b.name);
                        }}
                      >
                        <Pencil size={13} />
                      </button>
                      {data.binders.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          title="Excluir fichário"
                          onClick={() => {
                            if (
                              confirm(
                                `Excluir o fichário "${b.name}" (${count} Pokémon)? Um snapshot local será salvo antes.`,
                              )
                            ) {
                              deleteBinder(b.id);
                            }
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>

        <form onSubmit={handleCreate} style={{ display: "flex", gap: "0.45rem" }}>
          <input
            type="text"
            placeholder="Nome do novo fichário..."
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            style={{
              flex: 1,
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-sm)",
              padding: "0.45rem 0.7rem",
              background: "var(--bg)",
              minHeight: 38,
            }}
          />
          <button type="submit" className="btn btn-primary" disabled={!newName.trim()}>
            <Plus size={16} /> Criar
          </button>
        </form>
      </div>
    </div>
  );
}
