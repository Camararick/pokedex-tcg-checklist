import { memo, useEffect, useState } from "react";
import { ArrowLeftRight, Check, ExternalLink, Star } from "lucide-react";
import {
  GENERATION_MAP,
  POKEMON_TYPES,
  formatDexNumber,
  getPokemonArtworkUrl,
  getPokemonSpriteFallbackUrl,
  type PokemonEntry,
} from "@/data/pokedex";
import {
  getPokemonBinderSlot,
  type BinderLayoutSettings,
  type CustomBinderPosition,
} from "@/lib/binder-layout";
import type { CardDetails } from "@/lib/local-store";
import { LANGUAGE_LABELS } from "@/lib/tcg-options";
import {
  getLigaPokemonSearchUrl,
  getTcgCardImageFallbackUrl,
  getTcgCardImageUrl,
} from "@/lib/tcgdex";

interface PokemonCardProps {
  pokemon: PokemonEntry;
  details?: CardDetails;
  viewMode: "cards" | "grid";
  displayArt: "pokedex" | "tcg";
  binderLayout: BinderLayoutSettings;
  customPosition?: CustomBinderPosition;
  onToggle: (id: number) => void;
  onEditDetails: (pokemon: PokemonEntry) => void;
}

export const PokemonCard = memo(function PokemonCard({
  pokemon,
  details,
  viewMode,
  displayArt,
  binderLayout,
  customPosition,
  onToggle,
  onEditDetails,
}: PokemonCardProps) {
  const collected = Boolean(details);
  const useTcgCard = displayArt === "tcg" && Boolean(details?.cardImage);
  const [fallbackLevel, setFallbackLevel] = useState(0);

  useEffect(() => {
    setFallbackLevel(0);
  }, [pokemon.id, details?.cardImage, displayArt]);

  const hasCustomDetails = Boolean(
    details &&
      (details.language ||
        details.rarity ||
        details.reverseHolo ||
        details.firstEdition ||
        details.wantUpgrade ||
        details.forTrade ||
        details.setName ||
        details.cardImage ||
        details.notes),
  );

  const region = GENERATION_MAP[pokemon.gen]?.region ?? `Gen ${pokemon.gen}`;
  const slotPos = binderLayout.showSlotBadge
    ? getPokemonBinderSlot(pokemon.id, binderLayout, customPosition)
    : null;
  const defaultSlotPos =
    binderLayout.showSlotBadge && slotPos?.isCustom
      ? getPokemonBinderSlot(pokemon.id, binderLayout)
      : null;

  let imgSrc = getPokemonArtworkUrl(pokemon.id);
  if (useTcgCard && details?.cardImage) {
    imgSrc =
      fallbackLevel === 0
        ? getTcgCardImageUrl(details.cardImage, "low")
        : fallbackLevel === 1
          ? getTcgCardImageFallbackUrl(details.cardImage, "low")
          : getPokemonArtworkUrl(pokemon.id);
  } else if (fallbackLevel > 0) {
    imgSrc = getPokemonSpriteFallbackUrl(pokemon.id);
  }

  return (
    <article
      className={`poke-card ${collected ? "collected" : ""} ${viewMode === "grid" ? "compact" : ""}`}
      onClick={() => onEditDetails(pokemon)}
      role="button"
      aria-label={`Abrir configurações de ${pokemon.name}`}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onEditDetails(pokemon);
        }
      }}
    >
      <div className={`poke-art-box ${useTcgCard ? "tcg-card-box" : ""}`}>
        <img
          src={imgSrc}
          alt={pokemon.name}
          loading="lazy"
          decoding="async"
          className={useTcgCard ? "poke-tcg-art" : "poke-art"}
          onError={() => setFallbackLevel((v) => Math.min(v + 1, 2))}
        />
      </div>

      <div className="poke-info">
        <div className="poke-meta-row">
          <span className="poke-num">{formatDexNumber(pokemon.id)}</span>
          <span className="poke-region">{region}</span>
          {slotPos && (
            <span
              className={`poke-slot-pill ${slotPos.isCustom ? "custom" : ""}`}
              title={
                defaultSlotPos
                  ? `${slotPos.fullLabel} · Padrão: ${defaultSlotPos.shortLabel}`
                  : slotPos.fullLabel
              }
            >
              {slotPos.shortLabel}
            </span>
          )}
        </div>

        <h3 className="poke-name" title={pokemon.name}>
          {pokemon.name}
        </h3>

        {pokemon.nameEn && <div className="poke-name-en">{pokemon.nameEn}</div>}

        <div className="poke-types">
          {pokemon.types.map((t) => {
            const meta = POKEMON_TYPES[t];
            return (
              <span
                key={t}
                className="type-pill"
                style={{ backgroundColor: meta.bg, color: meta.fg }}
              >
                {meta.label}
              </span>
            );
          })}
        </div>

        {hasCustomDetails && details && (
          <div className="card-tags">
            {details.wantUpgrade && (
              <span className="card-tag upgrade" title="Quero dar upgrade nesta carta">
                <Star size={10} fill="currentColor" /> Upgrade
              </span>
            )}
            {details.forTrade && (
              <span className="card-tag trade" title="Tenho repetida para troca">
                <ArrowLeftRight size={10} /> Troca
              </span>
            )}
            {details.language && (
              <span className="card-tag">
                {LANGUAGE_LABELS[details.language]?.split(" ")[0] ?? details.language}
              </span>
            )}
            {details.rarity && <span className="card-tag">{details.rarity}</span>}
            {details.reverseHolo && <span className="card-tag holo">Reverse</span>}
            {details.firstEdition && <span className="card-tag holo">1ª Ed.</span>}
            {details.setName && <span className="card-tag">{details.setName}</span>}
          </div>
        )}
      </div>

      <div className="poke-actions">
        <button
          type="button"
          className="check-circle"
          role="checkbox"
          aria-checked={collected}
          title={
            collected
              ? `Remover ${pokemon.name} da coleção`
              : `Adicionar ${pokemon.name} à coleção`
          }
          aria-label={
            collected
              ? `Remover ${pokemon.name} da coleção`
              : `Adicionar ${pokemon.name} à coleção`
          }
          onClick={(e) => {
            e.stopPropagation();
            onToggle(pokemon.id);
          }}
        >
          <Check size={16} strokeWidth={3} />
        </button>

        {!collected && viewMode === "cards" && (
          <a
            href={getLigaPokemonSearchUrl(pokemon)}
            target="_blank"
            rel="noopener noreferrer"
            className="detail-btn"
            title={`Buscar ${pokemon.name} na LigaPokémon`}
            aria-label={`Buscar ${pokemon.name} na LigaPokémon`}
            onClick={(e) => e.stopPropagation()}
          >
            <ExternalLink size={14} />
          </a>
        )}
      </div>
    </article>
  );
});
