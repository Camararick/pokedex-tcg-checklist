import { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  ExternalLink,
  GitBranch,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  getEvolutionFamilyIds,
  getEvolutionStages,
  hasEvolutionLine,
} from "@/data/evolutions";
import {
  GENERATION_MAP,
  POKEDEX_BY_ID,
  POKEMON_TYPES,
  formatDexNumber,
  getPokemonArtworkUrl,
  getPokemonSpriteFallbackUrl,
  type PokemonEntry,
} from "@/data/pokedex";
import { getPokemonBinderSlot, type BinderLayoutSettings } from "@/lib/binder-layout";
import type { CardDetails } from "@/lib/local-store";
import { CARD_LANGUAGES, CARD_RARITIES } from "@/lib/tcg-options";
import {
  fetchTcgCardDetail,
  getLigaPokemonSearchUrl,
  getPokemonOfficialTcgSearchUrl,
  getTcgCardImageFallbackUrl,
  getTcgCardImageUrl,
  mapTcgDexRarity,
  searchTcgCardsForPokemon,
  type TcgDexCardSummary,
} from "@/lib/tcgdex";

interface CardDetailsModalProps {
  pokemon: PokemonEntry | null;
  details?: CardDetails;
  collected: Record<string, CardDetails>;
  binderLayout: BinderLayoutSettings;
  onClose: () => void;
  onSave: (pokemonId: number, details: CardDetails, markCollected: boolean) => void;
  onSelectPokemon: (pokemon: PokemonEntry) => void;
  onFilterFamily: (pokemon: PokemonEntry) => void;
}

export function CardDetailsModal({
  pokemon,
  details,
  collected,
  binderLayout,
  onClose,
  onSave,
  onSelectPokemon,
  onFilterFamily,
}: CardDetailsModalProps) {
  const [language, setLanguage] = useState("");
  const [rarity, setRarity] = useState("");
  const [reverseHolo, setReverseHolo] = useState(false);
  const [firstEdition, setFirstEdition] = useState(false);
  const [wantUpgrade, setWantUpgrade] = useState(false);
  const [forTrade, setForTrade] = useState(false);
  const [setName, setSetName] = useState("");
  const [notes, setNotes] = useState("");

  // Carta real TCGdex
  const [cardId, setCardId] = useState<string | undefined>(undefined);
  const [cardName, setCardName] = useState<string | undefined>(undefined);
  const [cardImage, setCardImage] = useState<string | undefined>(undefined);
  const [cardLang, setCardLang] = useState<"pt" | "en">("pt");

  const [showPicker, setShowPicker] = useState(false);
  const [pickerLang, setPickerLang] = useState<"pt" | "en">("pt");
  const [pickerFilter, setPickerFilter] = useState("");
  const [loadingCards, setLoadingCards] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [tcgCards, setTcgCards] = useState<TcgDexCardSummary[]>([]);
  const [pickerLangUsed, setPickerLangUsed] = useState<"pt" | "en">("pt");

  useEffect(() => {
    if (!pokemon) return;
    setLanguage(details?.language ?? "");
    setRarity(details?.rarity ?? "");
    setReverseHolo(Boolean(details?.reverseHolo));
    setFirstEdition(Boolean(details?.firstEdition));
    setWantUpgrade(Boolean(details?.wantUpgrade));
    setForTrade(Boolean(details?.forTrade));
    setSetName(details?.setName ?? "");
    setNotes(details?.notes ?? "");
    setCardId(details?.cardId);
    setCardName(details?.cardName);
    setCardImage(details?.cardImage);
    setCardLang(details?.cardLang ?? "pt");
    setShowPicker(false);
    setPickerFilter("");
    setPickerError(null);
    setTcgCards([]);
  }, [pokemon, details]);

  async function loadTcgDexCards(targetLang: "pt" | "en") {
    if (!pokemon) return;
    setLoadingCards(true);
    setPickerError(null);
    try {
      const res = await searchTcgCardsForPokemon(pokemon, targetLang);
      setTcgCards(res.cards);
      setPickerLangUsed(res.langUsed);
      if (res.cards.length === 0) {
        setPickerError("Nenhuma carta com imagem encontrada na TCGdex para este Pokémon.");
      }
    } catch {
      setPickerError(
        "Não foi possível consultar a TCGdex agora (verifique sua conexão com a internet).",
      );
    } finally {
      setLoadingCards(false);
    }
  }

  function openCardPicker() {
    const next = !showPicker;
    setShowPicker(next);
    if (next && tcgCards.length === 0) {
      void loadTcgDexCards(pickerLang);
    }
  }

  async function handleSelectTcgCard(card: TcgDexCardSummary) {
    setCardId(card.id);
    setCardName(card.name);
    setCardImage(card.image);
    setCardLang(card.lang);
    if (!language) {
      setLanguage(card.lang === "pt" ? "pt-BR" : "en");
    }
    setShowPicker(false);

    // Busca detalhes completos em segundo plano para preencher Set e Raridade automaticamente
    const detail = await fetchTcgCardDetail(card.id, card.lang);
    if (detail) {
      if (detail.set?.name) {
        const formattedSet = detail.localId
          ? `${detail.set.name} (${detail.localId})`
          : detail.set.name;
        setSetName(formattedSet);
      }
      const mapped = mapTcgDexRarity(detail.rarity);
      if (mapped) setRarity(mapped);
    }
  }

  if (!pokemon) return null;

  const isCollected = Boolean(details);
  const region = GENERATION_MAP[pokemon.gen]?.region ?? "";
  const slotPos = getPokemonBinderSlot(pokemon.id, binderLayout);
  const showEvolutionLine = hasEvolutionLine(pokemon.id);
  const evoStages = showEvolutionLine ? getEvolutionStages(pokemon.id) : [];
  const evoFamilyIds = showEvolutionLine ? getEvolutionFamilyIds(pokemon.id) : [];
  const evoCollectedCount = evoFamilyIds.filter((id) => Boolean(collected[String(id)])).length;

  const filteredPickerCards = pickerFilter.trim()
    ? tcgCards.filter((c) => {
        const q = pickerFilter.toLowerCase();
        return (
          c.name.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q) ||
          c.localId.toLowerCase().includes(q)
        );
      })
    : tcgCards;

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
        wantUpgrade: wantUpgrade || undefined,
        forTrade: forTrade || undefined,
        setName: setName.trim() || undefined,
        notes: notes.trim() || undefined,
        cardId,
        cardName,
        cardImage,
        cardLang: cardImage ? cardLang : undefined,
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
      <div className="modal-card modal-lg">
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <div className="poke-art-box" style={{ width: 68, height: 68 }}>
              <img
                src={getPokemonArtworkUrl(pokemon.id)}
                alt={pokemon.name}
                style={{ width: 60, height: 60, objectFit: "contain" }}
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
              <div className="slot-hint-inline">{slotPos.fullLabel}</div>
            </div>
          </div>

          <button type="button" className="modal-close" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        {showEvolutionLine && (
          <div className="evo-strip" aria-label="Linha evolutiva">
            <div className="evo-strip-head">
              <span className="evo-strip-title">
                <GitBranch size={13} /> Linha evolutiva{" "}
                <strong>
                  ({evoCollectedCount}/{evoFamilyIds.length})
                </strong>
              </span>
              <button
                type="button"
                id="btn-modal-filter-family"
                className="btn btn-ghost btn-sm"
                onClick={() => onFilterFamily(pokemon)}
              >
                Filtrar na lista
              </button>
            </div>

            <div className="evo-stages">
              {evoStages.map((stageIds, stageIdx) => (
                <div key={stageIdx} className="evo-stage-row">
                  {stageIdx > 0 && (
                    <ChevronRight size={14} className="evo-arrow" aria-hidden="true" />
                  )}
                  <div className="evo-stage-group">
                    {stageIds.map((id) => {
                      const entry = POKEDEX_BY_ID[id];
                      if (!entry) return null;
                      const isEntryCollected = Boolean(collected[String(id)]);
                      const isCurrent = id === pokemon.id;
                      const slotShort = getPokemonBinderSlot(id, binderLayout).shortLabel;
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`evo-chip ${isEntryCollected ? "collected" : ""} ${isCurrent ? "current" : ""}`}
                          aria-current={isCurrent ? "true" : undefined}
                          title={`${formatDexNumber(id)} ${entry.name} · ${slotShort}`}
                          onClick={() => {
                            if (!isCurrent) onSelectPokemon(entry);
                          }}
                        >
                          <div className="evo-chip-art-wrap">
                            <img
                              src={getPokemonArtworkUrl(id)}
                              alt={entry.name}
                              className="evo-chip-art"
                              loading="lazy"
                              onError={(e) => {
                                const img = e.currentTarget as HTMLImageElement;
                                const fallback = getPokemonSpriteFallbackUrl(id);
                                if (img.src !== fallback) img.src = fallback;
                              }}
                            />
                            {isEntryCollected && (
                              <span className="evo-check-dot" aria-hidden="true">
                                <Check size={9} strokeWidth={3} />
                              </span>
                            )}
                          </div>
                          <span className="evo-chip-name">{entry.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Atalhos rápidos externos (LigaPokémon & Pokémon.com BR) */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
          <a
            href={getLigaPokemonSearchUrl(pokemon)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm"
            style={{ textDecoration: "none" }}
          >
            <ExternalLink size={13} /> Ver na LigaPokémon
          </a>
          <a
            href={getPokemonOfficialTcgSearchUrl(pokemon)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm"
            style={{ textDecoration: "none" }}
          >
            <ExternalLink size={13} /> Cartas Pokémon.com BR
          </a>
          <button type="button" className="btn btn-sm" onClick={openCardPicker}>
            <ImageIcon size={13} />
            {cardImage ? "Trocar carta real (TCGdex)" : "Escolher carta real (pt-BR)"}
          </button>
        </div>

        {/* Preview da carta real selecionada */}
        {cardImage && (
          <div className="selected-tcg-banner">
            <img
              src={getTcgCardImageUrl(cardImage, "low")}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = getTcgCardImageFallbackUrl(
                  cardImage,
                  "low",
                );
              }}
              alt={cardName ?? pokemon.name}
              className="selected-tcg-thumb"
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: "0.86rem" }}>
                {cardName ?? pokemon.name}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                Carta TCG selecionada {cardId ? `· ${cardId}` : ""}
              </div>
              <div style={{ display: "flex", gap: "0.4rem", marginTop: "0.4rem" }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setShowPicker(true);
                    if (tcgCards.length === 0) void loadTcgDexCards(pickerLang);
                  }}
                >
                  Trocar
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setCardId(undefined);
                    setCardName(undefined);
                    setCardImage(undefined);
                  }}
                >
                  Remover foto da carta
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Seletor de cartas reais via TCGdex */}
        {showPicker && (
          <div className="modal-section" style={{ background: "var(--bg)" }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.45rem",
              }}
            >
              <strong style={{ fontSize: "0.82rem" }}>
                Cartas reais ({pickerLangUsed === "pt" ? "Português BR" : "Inglês — fallback"})
              </strong>
              <div className="segmented">
                <button
                  type="button"
                  className={pickerLang === "pt" ? "active" : ""}
                  onClick={() => {
                    setPickerLang("pt");
                    void loadTcgDexCards("pt");
                  }}
                >
                  🇧🇷 PT-BR
                </button>
                <button
                  type="button"
                  className={pickerLang === "en" ? "active" : ""}
                  onClick={() => {
                    setPickerLang("en");
                    void loadTcgDexCards("en");
                  }}
                >
                  🇺🇸 EN
                </button>
              </div>
            </div>

            <div className="search-wrap" style={{ minWidth: 0 }}>
              <Search size={14} className="search-icon" />
              <input
                type="text"
                className="search-input"
                style={{ minHeight: 34, fontSize: "0.82rem" }}
                placeholder="Filtrar por nome ou código da coleção (ex.: sv03.5, ex)..."
                value={pickerFilter}
                onChange={(e) => setPickerFilter(e.target.value)}
              />
            </div>

            {loadingCards ? (
              <div
                style={{
                  padding: "1.25rem",
                  textAlign: "center",
                  fontSize: "0.82rem",
                  color: "var(--text-muted)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "0.45rem",
                }}
              >
                <RefreshCw size={15} className="spin" /> Buscando cartas na TCGdex...
              </div>
            ) : pickerError ? (
              <div className="alert-box alert-error">{pickerError}</div>
            ) : (
              <div className="tcg-picker-grid">
                {filteredPickerCards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    className={`tcg-picker-item ${cardId === card.id ? "selected" : ""}`}
                    onClick={() => void handleSelectTcgCard(card)}
                  >
                    {card.image && (
                      <img
                        src={getTcgCardImageUrl(card.image, "low")}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = getTcgCardImageFallbackUrl(
                            card.image!,
                            "low",
                          );
                        }}
                        alt={card.name}
                        loading="lazy"
                      />
                    )}
                    <span className="tcg-picker-caption" title={`${card.name} (${card.id})`}>
                      {card.name}
                    </span>
                    <span className="tcg-picker-sub">{card.id}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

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

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={wantUpgrade}
                onChange={(e) => setWantUpgrade(e.target.checked)}
              />
              <Star size={14} color="#d97706" fill={wantUpgrade ? "#d97706" : "none"} />
              Quero upgrade (arte/raridade)
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={forTrade}
                onChange={(e) => setForTrade(e.target.checked)}
              />
              <ArrowLeftRight size={14} color="#2563eb" />
              Repetida para troca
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
