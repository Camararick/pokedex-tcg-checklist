import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Search,
  Star,
} from "lucide-react";
import {
  POKEDEX,
  formatDexNumber,
  getPokemonArtworkUrl,
  getPokemonSpriteFallbackUrl,
  type PokemonEntry,
} from "@/data/pokedex";
import {
  getColsPerPage,
  getPokemonBinderSlot,
  getSlotsPerPage,
  type BinderLayoutSettings,
  type CustomBinderPosition,
} from "@/lib/binder-layout";
import type { CardDetails } from "@/lib/local-store";
import {
  getLigaPokemonSearchUrl,
  getTcgCardImageFallbackUrl,
  getTcgCardImageUrl,
} from "@/lib/tcgdex";

interface BinderPageViewProps {
  collected: Record<string, CardDetails>;
  customPositions?: Record<string, CustomBinderPosition>;
  settings: BinderLayoutSettings;
  displayArt: "pokedex" | "tcg";
  genFilter: number;
  onUpdateSettings: (partial: Partial<BinderLayoutSettings>) => void;
  onToggle: (pokemonId: number) => void;
  onEditDetails: (pokemon: PokemonEntry) => void;
}

const GEN_START_IDS: Record<number, number> = {
  1: 1,
  2: 152,
  3: 252,
  4: 387,
  5: 494,
  6: 650,
  7: 722,
  8: 810,
  9: 906,
};

function BinderPocket({
  pokemon,
  details,
  customPosition,
  settings,
  slotNumber,
  displayArt,
  onToggle,
  onEditDetails,
}: {
  pokemon: PokemonEntry | null;
  details?: CardDetails;
  customPosition?: CustomBinderPosition;
  settings: BinderLayoutSettings;
  slotNumber: number;
  displayArt: "pokedex" | "tcg";
  onToggle: (id: number) => void;
  onEditDetails: (pokemon: PokemonEntry) => void;
}) {
  const [fallbackLevel, setFallbackLevel] = useState(0);

  useEffect(() => {
    setFallbackLevel(0);
  }, [pokemon?.id, details?.cardImage, displayArt]);

  if (!pokemon) {
    return (
      <div className="binder-pocket empty-pad" aria-hidden="true">
        <span className="pocket-slot-num">#{slotNumber}</span>
        <span className="pocket-empty-label">Espaço livre</span>
      </div>
    );
  }

  const isCollected = Boolean(details);
  const useTcgCard = displayArt === "tcg" && Boolean(details?.cardImage);
  const customSlot = customPosition
    ? getPokemonBinderSlot(pokemon.id, settings, customPosition)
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
    <div
      className={`binder-pocket ${isCollected ? "collected" : "missing"} ${useTcgCard ? "has-tcg-art" : ""}`}
      role="button"
      aria-label={`Abrir configurações de ${pokemon.name}`}
      tabIndex={0}
      onClick={() => onEditDetails(pokemon)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onEditDetails(pokemon);
        }
      }}
    >
      <div className="pocket-top">
        <span className="pocket-slot-num">#{slotNumber}</span>
        <span className="pocket-dex">{formatDexNumber(pokemon.id)}</span>
        <div className="pocket-top-actions">
          {!isCollected && (
            <a
              href={getLigaPokemonSearchUrl(pokemon)}
              target="_blank"
              rel="noopener noreferrer"
              className="pocket-mini-btn"
              title={`Buscar ${pokemon.name} na LigaPokémon`}
              aria-label={`Ver ${pokemon.name} na LigaPokémon`}
              onClick={(e) => e.stopPropagation()}
            >
              <ExternalLink size={12} />
            </a>
          )}
        </div>
      </div>

      <div className="pocket-art-wrap">
        {customSlot?.isCustom && (
          <span className="pocket-custom-loc" title={customSlot.fullLabel}>
            {customSlot.shortLabel}
          </span>
        )}
        <img
          src={imgSrc}
          alt={pokemon.name}
          loading="lazy"
          decoding="async"
          className={useTcgCard ? "pocket-tcg-img" : "pocket-art-img"}
          onError={() => setFallbackLevel((v) => Math.min(v + 1, 2))}
        />
        {(details?.wantUpgrade || details?.forTrade) && (
          <div className="pocket-flags">
            {details.wantUpgrade && (
              <span className="pocket-flag upgrade" title="Buscando upgrade">
                <Star size={10} fill="currentColor" />
              </span>
            )}
            {details.forTrade && (
              <span className="pocket-flag trade" title="Disponível para troca">
                <ArrowLeftRight size={10} />
              </span>
            )}
          </div>
        )}
        <button
          type="button"
          className={`pocket-check-badge ${isCollected ? "checked" : ""}`}
          role="checkbox"
          aria-checked={isCollected}
          title={
            isCollected
              ? `Remover ${pokemon.name} da coleção`
              : `Adicionar ${pokemon.name} à coleção`
          }
          aria-label={
            isCollected
              ? `Remover ${pokemon.name} da coleção`
              : `Adicionar ${pokemon.name} à coleção`
          }
          onClick={(e) => {
            e.stopPropagation();
            onToggle(pokemon.id);
          }}
        >
          <Check size={12} strokeWidth={3} />
        </button>
      </div>

      <div className="pocket-footer">
        <div className="pocket-name" title={pokemon.name}>
          {pokemon.name}
        </div>
      </div>
    </div>
  );
}

export function BinderPageView({
  collected,
  customPositions,
  settings,
  displayArt,
  genFilter,
  onUpdateSettings,
  onToggle,
  onEditDetails,
}: BinderPageViewProps) {
  const slotsPerPage = getSlotsPerPage(settings.preset);
  const cols = getColsPerPage(settings.preset);
  const totalPages = Math.ceil(POKEDEX.length / slotsPerPage);

  const [page, setPage] = useState(1);
  const [jumpInput, setJumpInput] = useState("1");

  // Ajusta página quando muda o layout (3x3 <-> 4x3)
  useEffect(() => {
    setPage((prev) => Math.min(Math.max(1, prev), totalPages));
  }, [totalPages]);

  // Quando o usuário clica em uma geração no topo, pula direto para a 1ª página dela!
  useEffect(() => {
    if (genFilter > 0 && GEN_START_IDS[genFilter]) {
      const target = getPokemonBinderSlot(GEN_START_IDS[genFilter], settings).globalPage;
      setPage(target);
    }
  }, [genFilter, settings.preset]);

  useEffect(() => {
    setJumpInput(String(page));
  }, [page]);

  const pagesToRender = useMemo(() => {
    if (settings.spreadMode && page < totalPages) {
      return [page, page + 1];
    }
    return [page];
  }, [page, totalPages, settings.spreadMode]);

  const step = settings.spreadMode ? 2 : 1;

  function goPrev() {
    setPage((p) => Math.max(1, p - step));
  }

  function goNext() {
    setPage((p) => Math.min(totalPages, p + step));
  }

  function jumpToFirstMissing() {
    const firstMissing = POKEDEX.find((p) => !collected[String(p.id)]);
    if (!firstMissing) return;
    const pos = getPokemonBinderSlot(firstMissing.id, settings);
    setPage(pos.globalPage);
  }

  function renderSinglePage(pageNum: number) {
    const startIdx = (pageNum - 1) * slotsPerPage;
    const items: Array<PokemonEntry | null> = [];
    let gotOnPage = 0;
    let totalOnPage = 0;

    for (let i = 0; i < slotsPerPage; i++) {
      const entry = POKEDEX[startIdx + i] ?? null;
      items.push(entry);
      if (entry) {
        totalOnPage++;
        if (collected[String(entry.id)]) gotOnPage++;
      }
    }

    const firstEntry = items[0];
    const lastEntry = [...items].reverse().find(Boolean) ?? firstEntry;
    const slotInfo = firstEntry ? getPokemonBinderSlot(firstEntry.id, settings) : null;
    const headerTitle =
      settings.pagesPerBinder > 0 && slotInfo
        ? `Pasta ${slotInfo.binderNumber} · Página ${slotInfo.pageInBinder}`
        : `Página ${pageNum}`;

    return (
      <div key={pageNum} className="binder-sheet">
        <div className="binder-sheet-header">
          <div>
            <strong>{headerTitle}</strong>
            {firstEntry && lastEntry && (
              <span className="binder-sheet-range">
                {formatDexNumber(firstEntry.id)} – {formatDexNumber(lastEntry.id)}
              </span>
            )}
          </div>
          <span className="binder-sheet-score">
            {gotOnPage}/{totalOnPage}
          </span>
        </div>

        <div
          className="binder-sheet-grid"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {items.map((poke, idx) => (
            <BinderPocket
              key={poke ? poke.id : `empty-${pageNum}-${idx}`}
              pokemon={poke}
              details={poke ? collected[String(poke.id)] : undefined}
              customPosition={poke ? customPositions?.[String(poke.id)] : undefined}
              settings={settings}
              slotNumber={idx + 1}
              displayArt={displayArt}
              onToggle={onToggle}
              onEditDetails={onEditDetails}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <section className="binder-view" aria-label="Visualização em pasta física">
      <div className="binder-toolbar">
        <div className="binder-toolbar-group">
          <div className="segmented" role="group" aria-label="Tamanho da página da pasta">
            <button
              type="button"
              className={settings.preset === "3x3" ? "active" : ""}
              onClick={() => onUpdateSettings({ preset: "3x3" })}
            >
              9 bolsos (3×3)
            </button>
            <button
              type="button"
              className={settings.preset === "4x3" ? "active" : ""}
              onClick={() => onUpdateSettings({ preset: "4x3" })}
            >
              12 bolsos (4×3)
            </button>
          </div>

          <select
            aria-label="Páginas por pasta física"
            className="select-input"
            style={{ minHeight: 36 }}
            value={settings.pagesPerBinder}
            onChange={(e) => onUpdateSettings({ pagesPerBinder: Number(e.target.value) })}
          >
            <option value={40}>
              40 págs/pasta ({settings.preset === "3x3" ? "360" : "480"} cartas)
            </option>
            <option value={20}>
              20 págs/pasta ({settings.preset === "3x3" ? "180" : "240"} cartas)
            </option>
            <option value={0}>Contínuo (sem dividir pastas)</option>
          </select>

          <button
            type="button"
            className={`btn btn-sm hide-mobile ${settings.spreadMode ? "btn-primary" : ""}`}
            onClick={() => onUpdateSettings({ spreadMode: !settings.spreadMode })}
            title="Exibir duas páginas abertas lado a lado"
          >
            <BookOpen size={14} /> 2 páginas
          </button>
        </div>

        <div className="binder-toolbar-group">
          <button
            type="button"
            className="btn btn-sm"
            onClick={jumpToFirstMissing}
            title="Pular para a primeira página com carta faltando"
          >
            <Search size={14} /> 1ª faltante
          </button>

          <div className="binder-pager">
            <button
              type="button"
              className="btn btn-sm btn-icon"
              style={{ width: 34, height: 34 }}
              disabled={page <= 1}
              onClick={goPrev}
              aria-label="Página anterior"
            >
              <ChevronLeft size={16} />
            </button>

            <form
              className="binder-page-jump"
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = parseInt(jumpInput, 10);
                if (Number.isFinite(parsed)) {
                  setPage(Math.min(Math.max(1, parsed), totalPages));
                }
              }}
            >
              <span>Pág.</span>
              <input
                type="number"
                min={1}
                max={totalPages}
                value={jumpInput}
                onChange={(e) => setJumpInput(e.target.value)}
                onBlur={() => {
                  const parsed = parseInt(jumpInput, 10);
                  if (Number.isFinite(parsed)) {
                    setPage(Math.min(Math.max(1, parsed), totalPages));
                  } else {
                    setJumpInput(String(page));
                  }
                }}
                aria-label="Número da página"
              />
              <span>/ {totalPages}</span>
            </form>

            <button
              type="button"
              className="btn btn-sm btn-icon"
              style={{ width: 34, height: 34 }}
              disabled={page >= totalPages}
              onClick={goNext}
              aria-label="Próxima página"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      <div className={`binder-spread ${pagesToRender.length === 2 ? "two-pages" : ""}`}>
        {pagesToRender.map((p) => renderSinglePage(p))}
      </div>
    </section>
  );
}
