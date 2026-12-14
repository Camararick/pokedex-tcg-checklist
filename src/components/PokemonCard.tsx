import { memo, useState } from "react";
import { Check, SlidersHorizontal } from "lucide-react";
import {
  GENERATION_MAP,
  POKEMON_TYPES,
  formatDexNumber,
  getPokemonArtworkUrl,
  getPokemonSpriteFallbackUrl,
  type PokemonEntry,
} from "@/data/pokedex";
import type { CardDetails } from "@/lib/local-store";
import { LANGUAGE_LABELS } from "@/lib/tcg-options";

interface PokemonCardProps {
  pokemon: PokemonEntry;
  details?: CardDetails;
  viewMode: "cards" | "grid";
  onToggle: (id: number) => void;
  onEditDetails: (pokemon: PokemonEntry) => void;
}

export const PokemonCard = memo(function PokemonCard({
  pokemon,
  details,
  viewMode,
  onToggle,
  onEditDetails,
}: PokemonCardProps) {
  const collected = Boolean(details);
  const [imgSrc, setImgSrc] = useState(() => getPokemonArtworkUrl(pokemon.id));
  const [fallbackTried, setFallbackTried] = useState(false);

  const hasCustomDetails = Boolean(
    details &&
      (details.language ||
        details.rarity ||
        details.reverseHolo ||
        details.firstEdition ||
        details.setName ||
        details.notes),
  );

  const region = GENERATION_MAP[pokemon.gen]?.region ?? `Gen ${pokemon.gen}`;

  function handleImgError() {
    if (!fallbackTried) {
      setFallbackTried(true);
      setImgSrc(getPokemonSpriteFallbackUrl(pokemon.id));
    }
  }

  return (
    <article
      className={`poke-card ${collected ? "collected" : ""} ${viewMode === "grid" ? "compact" : ""}`}
      onClick={() => onToggle(pokemon.id)}
      role="checkbox"
      aria-checked={collected}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggle(pokemon.id);
        }
      }}
    >
      <div className="poke-art-box">
        <img
          src={imgSrc}
          alt={pokemon.name}
          loading="lazy"
          decoding="async"
          className="poke-art"
          onError={handleImgError}
        />
      </div>

      <div className="poke-info">
        <div className="poke-meta-row">
          <span className="poke-num">{formatDexNumber(pokemon.id)}</span>
          <span className="poke-region">{region}</span>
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
        <div className="check-circle" aria-hidden="true">
          <Check size={16} strokeWidth={3} />
        </div>

        <button
          type="button"
          className={`detail-btn ${hasCustomDetails ? "has-info" : ""}`}
          title="Detalhes da carta TCG"
          aria-label={`Detalhes da carta de ${pokemon.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onEditDetails(pokemon);
          }}
        >
          <SlidersHorizontal size={15} />
        </button>
      </div>
    </article>
  );
});
