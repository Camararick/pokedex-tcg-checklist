import { useEffect, useState } from "react";
import { Check, Trash2, X } from "lucide-react";
import {
  GENERATION_MAP,
  POKEMON_TYPES,
  formatDexNumber,
  getPokemonArtworkUrl,
  type PokemonEntry,
} from "@/data/pokedex";
import type { CardDetails } from "@/lib/local-store";
import { CARD_LANGUAGES, CARD_RARITIES } from "@/lib/tcg-options";

interface CardDetailsModalProps {
  pokemon: PokemonEntry | null;
  details?: CardDetails;
  onClose: () => void;
  onSave: (pokemonId: number, details: CardDetails, markCollected: boolean) => void;
}

export function CardDetailsModal({
  pokemon,
  details,
  onClose,
  onSave,
}: CardDetailsModalProps) {
  const [language, setLanguage] = useState("");
  const [rarity, setRarity] = useState("");
  const [reverseHolo, setReverseHolo] = useState(false);
  const [firstEdition, setFirstEdition] = useState(false);
  const [setName, setSetName] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!pokemon) return;
    setLanguage(details?.language ?? "");
    setRarity(details?.rarity ?? "");
    setReverseHolo(Boolean(details?.reverseHolo));
    setFirstEdition(Boolean(details?.firstEdition));
    setSetName(details?.setName ?? "");
    setNotes(details?.notes ?? "");
  }, [pokemon, details]);

  if (!pokemon) return null;

  const isCollected = Boolean(details);
  const region = GENERATION_MAP[pokemon.gen]?.region ?? "";

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pokemon) return;
    onSave(
      pokemon.id,
      {
        language: language || undefined,
        rarity: rarity || undefined,
        reverseHolo: reverseHolo || undefined,
        firstEdition: firstEdition || undefined,
        setName: setName.trim() || undefined,
        notes: notes.trim() || undefined,
        collectedAt: details?.collectedAt ?? new Date().toISOString(),
      },
      true,
    );
    onClose();
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="card-details-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <div className="poke-art-box" style={{ width: 64, height: 64 }}>
              <img
                src={getPokemonArtworkUrl(pokemon.id)}
                alt={pokemon.name}
                style={{ width: 56, height: 56, objectFit: "contain" }}
              />
            </div>
            <div>
              <div className="poke-meta-row">
                <span className="poke-num">{formatDexNumber(pokemon.id)}</span>
                <span className="poke-region">
                  Gen {pokemon.gen} · {region}
                </span>
              </div>
              <h2 id="card-details-title" className="modal-title" style={{ marginTop: 2 }}>
                {pokemon.name}
              </h2>
              {pokemon.nameEn && <div className="poke-name-en">{pokemon.nameEn}</div>}
              <div className="poke-types" style={{ marginTop: 4 }}>
                {pokemon.types.map((t) => (
                  <span
                    key={t}
                    className="type-pill"
                    style={{ backgroundColor: POKEMON_TYPES[t].bg, color: POKEMON_TYPES[t].fg }}
                  >
                    {POKEMON_TYPES[t].label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <button type="button" className="modal-close" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }}>
          <div className="grid-2">
            <label className="field">
              Idioma da carta
              <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                {CARD_LANGUAGES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              Raridade
              <select value={rarity} onChange={(e) => setRarity(e.target.value)}>
                {CARD_RARITIES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid-2">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={reverseHolo}
                onChange={(e) => setReverseHolo(e.target.checked)}
              />
              Reverse Holo
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={firstEdition}
                onChange={(e) => setFirstEdition(e.target.checked)}
              />
              1ª Edição
            </label>
          </div>

          <label className="field">
            Coleção / Set (opcional)
            <input
              type="text"
              placeholder="Ex.: 151, Fenda Paradoxal, Evoluções Prismáticas..."
              value={setName}
              onChange={(e) => setSetName(e.target.value)}
            />
          </label>

          <label className="field">
            Observações (opcional)
            <textarea
              rows={2}
              placeholder="Ex.: Estado NM, Pasta 1, Full Art..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>

          <div className="modal-footer" style={{ justifyContent: "space-between" }}>
            {isCollected ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  onSave(pokemon.id, {}, false);
                  onClose();
                }}
              >
                <Trash2 size={14} /> Desmarcar carta
              </button>
            ) : (
              <span />
            )}

            <div style={{ display: "flex", gap: "0.45rem" }}>
              <button type="button" className="btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary">
                <Check size={16} /> {isCollected ? "Salvar detalhes" : "Marcar e salvar"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
