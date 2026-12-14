import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  BookMarked,
  CheckCheck,
  Cloud,
  Download,
  Filter,
  LayoutGrid,
  LayoutList,
  Moon,
  Printer,
  RefreshCw,
  Search,
  Share2,
  Square,
  Sun,
  Trash2,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import { BackupDialog } from "@/components/BackupDialog";
import { BindersModal } from "@/components/BindersModal";
import { CardDetailsModal } from "@/components/CardDetailsModal";
import { PokemonCard } from "@/components/PokemonCard";
import { ShareProgressModal } from "@/components/ShareProgressModal";
import {
  GENERATIONS,
  POKEDEX,
  POKEMON_TYPES,
  POKEMON_TYPE_KEYS,
  type PokemonEntry,
  type PokemonTypeKey,
} from "@/data/pokedex";
import { downloadTextFile, exportBinderToCsv, parseCsvToCollected } from "@/lib/csv-tools";
import { dataISOEmBrasilia } from "@/lib/data-format";
import { usePokedexStore } from "@/lib/local-store";
import { CARD_LANGUAGES, CARD_RARITIES } from "@/lib/tcg-options";

type StatusFilter = "all" | "collected" | "missing";
type SortMode = "id-asc" | "id-desc" | "name-asc" | "name-desc";
type ViewMode = "cards" | "grid";
type TriFilter = "any" | "yes" | "no";

const THEME_KEY = "pokedex-tcg-theme-v1";
const VIEW_KEY = "pokedex-tcg-view-v1";
const PAGE_CHUNK = 120;

function normalizeQuery(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function App() {
  const {
    data,
    activeBinder,
    togglePokemon,
    saveCardDetails,
    setManyPokemon,
    clearActiveBinder,
    setActiveBinder,
    importCollectedMap,
    syncStatus,
    syncConfig,
  } = usePokedexStore();

  // Theme
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "dark" || saved === "light") return saved;
    } catch {
      // ignore
    }
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // View mode
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      if (saved === "cards" || saved === "grid") return saved;
    } catch {
      // ignore
    }
    return "cards";
  });

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, viewMode);
    } catch {
      // ignore
    }
  }, [viewMode]);

  // Filters & sorting
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [genFilter, setGenFilter] = useState<number>(0); // 0 = todas
  const [sortMode, setSortMode] = useState<SortMode>("id-asc");
  const [selectedTypes, setSelectedTypes] = useState<PokemonTypeKey[]>([]);
  const [typeMode, setTypeMode] = useState<"or" | "and">("or");
  const [langFilter, setLangFilter] = useState("");
  const [rarityFilter, setRarityFilter] = useState("");
  const [reverseFilter, setReverseFilter] = useState<TriFilter>("any");
  const [firstEdFilter, setFirstEdFilter] = useState<TriFilter>("any");

  // Panels & modals
  const [showFilters, setShowFilters] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [bindersOpen, setBindersOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [editingPokemon, setEditingPokemon] = useState<PokemonEntry | null>(null);

  // Toast & scrolling
  const [toast, setToast] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_CHUNK);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Progress counts
  const totalCount = POKEDEX.length;
  const collectedCount = useMemo(
    () => Object.keys(activeBinder.collected).length,
    [activeBinder.collected],
  );
  const collectedPct = (collectedCount / totalCount) * 100;

  const genCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const g of GENERATIONS) counts[g.id] = 0;
    for (const p of POKEDEX) {
      if (activeBinder.collected[String(p.id)]) {
        counts[p.gen] = (counts[p.gen] ?? 0) + 1;
      }
    }
    return counts;
  }, [activeBinder.collected]);

  const activeAdvancedCount =
    selectedTypes.length +
    (langFilter ? 1 : 0) +
    (rarityFilter ? 1 : 0) +
    (reverseFilter !== "any" ? 1 : 0) +
    (firstEdFilter !== "any" ? 1 : 0);

  // Filtered & sorted list
  const filteredPokemon = useMemo(() => {
    const q = normalizeQuery(search.replace(/^#/, ""));
    const hasCardDetailFilter = Boolean(
      langFilter || rarityFilter || reverseFilter !== "any" || firstEdFilter !== "any",
    );

    const list = POKEDEX.filter((p) => {
      if (genFilter !== 0 && p.gen !== genFilter) return false;

      const details = activeBinder.collected[String(p.id)];
      const isCollected = Boolean(details);

      if (statusFilter === "collected" && !isCollected) return false;
      if (statusFilter === "missing" && isCollected) return false;

      if (q && !p.searchKey.includes(q)) return false;

      if (selectedTypes.length > 0) {
        if (typeMode === "and") {
          if (!selectedTypes.every((t) => p.types.includes(t))) return false;
        } else {
          if (!selectedTypes.some((t) => p.types.includes(t))) return false;
        }
      }

      if (hasCardDetailFilter) {
        if (!details) return false;
        if (langFilter && details.language !== langFilter) return false;
        if (rarityFilter && details.rarity !== rarityFilter) return false;
        if (reverseFilter === "yes" && !details.reverseHolo) return false;
        if (reverseFilter === "no" && details.reverseHolo) return false;
        if (firstEdFilter === "yes" && !details.firstEdition) return false;
        if (firstEdFilter === "no" && details.firstEdition) return false;
      }

      return true;
    });

    const sorted = [...list];
    switch (sortMode) {
      case "id-asc":
        sorted.sort((a, b) => a.id - b.id);
        break;
      case "id-desc":
        sorted.sort((a, b) => b.id - a.id);
        break;
      case "name-asc":
        sorted.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
        break;
      case "name-desc":
        sorted.sort((a, b) => b.name.localeCompare(a.name, "pt-BR"));
        break;
    }
    return sorted;
  }, [
    search,
    genFilter,
    statusFilter,
    selectedTypes,
    typeMode,
    langFilter,
    rarityFilter,
    reverseFilter,
    firstEdFilter,
    sortMode,
    activeBinder.collected,
  ]);

  // Reset pagination chunk when filter criteria change
  useEffect(() => {
    setVisibleCount(PAGE_CHUNK);
  }, [
    search,
    genFilter,
    statusFilter,
    selectedTypes,
    typeMode,
    langFilter,
    rarityFilter,
    reverseFilter,
    firstEdFilter,
    sortMode,
    activeBinder.id,
  ]);

  // Auto-load next chunk on scroll
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || visibleCount >= filteredPokemon.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + PAGE_CHUNK, filteredPokemon.length));
        }
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, filteredPokemon.length]);

  // Expand all before browser print
  useEffect(() => {
    const onBeforePrint = () => {
      setVisibleCount(filteredPokemon.length);
    };
    window.addEventListener("beforeprint", onBeforePrint);
    return () => window.removeEventListener("beforeprint", onBeforePrint);
  }, [filteredPokemon.length]);

  // Show back-to-top button on scroll
  useEffect(() => {
    const onScroll = () => setShowBackToTop(window.scrollY > 520);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const visiblePokemon = useMemo(
    () => filteredPokemon.slice(0, visibleCount),
    [filteredPokemon, visibleCount],
  );

  function toggleTypeFilter(t: PokemonTypeKey) {
    setSelectedTypes((prev) => {
      if (prev.includes(t)) return prev.filter((item) => item !== t);
      if (typeMode === "and" && prev.length >= 2) {
        return [prev[1], t];
      }
      return [...prev, t];
    });
  }

  function clearAllFilters() {
    setSearch("");
    setStatusFilter("all");
    setGenFilter(0);
    setSelectedTypes([]);
    setLangFilter("");
    setRarityFilter("");
    setReverseFilter("any");
    setFirstEdFilter("any");
  }

  function handleBulkVisible(mark: boolean) {
    if (filteredPokemon.length === 0) return;
    const label = mark ? "marcar" : "desmarcar";
    if (
      !confirm(
        `Deseja ${label} todos os ${filteredPokemon.length} Pokémon exibidos atualmente no fichário "${activeBinder.name}"?`,
      )
    ) {
      return;
    }
    setManyPokemon(
      filteredPokemon.map((p) => p.id),
      mark,
    );
    showToast(
      mark
        ? `${filteredPokemon.length} Pokémon marcados como possuídos!`
        : `${filteredPokemon.length} Pokémon desmarcados.`,
    );
  }

  function handleExportCsv() {
    const csv = exportBinderToCsv(activeBinder.collected);
    const slug = activeBinder.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    downloadTextFile(
      csv,
      `pokedex-tcg-${slug || "colecao"}-${dataISOEmBrasilia()}.csv`,
      "text/csv;charset=utf-8",
    );
    showToast("Arquivo CSV exportado!");
  }

  async function handleImportCsv(file: File | undefined) {
    if (!file) return;
    try {
      const text = await file.text();
      const map = parseCsvToCollected(text);
      const qtd = Object.keys(map).length;
      if (qtd === 0) {
        showToast("Nenhum Pokémon marcado encontrado no CSV.");
        return;
      }
      const substituir = confirm(
        `Encontrados ${qtd} Pokémon no CSV.\n\nClique em OK para MESCLAR com o fichário atual ("${activeBinder.name}") ou Cancelar para escolher substituir.`,
      );
      if (substituir) {
        importCollectedMap(map, "merge");
        showToast(`${qtd} Pokémon importados e mesclados!`);
      } else if (
        confirm(
          `Substituir TODAS as marcações de "${activeBinder.name}" pelos ${qtd} Pokémon do CSV? (Um snapshot local será salvo antes.)`,
        )
      ) {
        importCollectedMap(map, "replace");
        showToast(`Fichário atualizado com ${qtd} Pokémon do CSV!`);
      }
    } catch (e) {
      alert(e instanceof Error ? e.message : "Não foi possível ler o arquivo CSV.");
    } finally {
      if (csvInputRef.current) csvInputRef.current.value = "";
    }
  }

  function handlePrint(mode: "current" | "missing") {
    if (mode === "missing") {
      setStatusFilter("missing");
    }
    setVisibleCount(POKEDEX.length);
    setTimeout(() => window.print(), 180);
  }

  const syncPillText =
    syncStatus === "syncing"
      ? "Sincronizando"
      : syncStatus === "synced"
        ? "Sincronizado"
        : syncStatus === "pending"
          ? "Pendente"
          : syncStatus === "error"
            ? "Erro Drive"
            : syncConfig.url
              ? "Drive"
              : "Google Drive";

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <div className="brand">
            <img src="./favicon.svg" alt="" className="brand-icon" />
            <div className="brand-text">
              <h1 className="brand-title">Pokédex TCG</h1>
              <div className="brand-subtitle">Checklist Nacional • pt-BR</div>
            </div>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="btn sync-pill"
              onClick={() => setBackupOpen(true)}
              title="Configurar e sincronizar com Google Drive"
              id="btn-drive-sync"
            >
              {syncStatus === "syncing" ? (
                <RefreshCw size={15} className="spin" />
              ) : (
                <Cloud size={15} />
              )}
              <span className={`sync-dot ${syncStatus}`} aria-hidden="true" />
              <span className="hide-mobile">{syncPillText}</span>
            </button>

            <button
              type="button"
              className="btn btn-icon"
              onClick={() => setShareOpen(true)}
              title="Compartilhar progresso"
              aria-label="Compartilhar progresso"
            >
              <Share2 size={16} />
            </button>

            <button
              type="button"
              className="btn btn-icon"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              title={theme === "dark" ? "Modo claro" : "Modo escuro"}
              aria-label={theme === "dark" ? "Ativar modo claro" : "Ativar modo escuro"}
            >
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </div>

        <div className="header-progress-rail" aria-hidden="true">
          <div className="header-progress-fill" style={{ width: `${collectedPct}%` }} />
        </div>
      </header>

      <main className="app-main">
        {/* Progress & Generations panel */}
        <section className="progress-panel" aria-label="Progresso da coleção">
          <div className="progress-top">
            <div className="binder-switcher">
              <label htmlFor="binder-select" className="sr-only">
                Fichário ativo
              </label>
              <select
                id="binder-select"
                className="binder-select"
                value={activeBinder.id}
                onChange={(e) => setActiveBinder(e.target.value)}
              >
                {data.binders.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({Object.keys(b.collected).length})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm binder-manage-btn"
                onClick={() => setBindersOpen(true)}
                title="Criar, renomear ou excluir fichários"
              >
                <BookMarked size={14} /> Fichários
              </button>
            </div>

            <div className="stats-row">
              <div className="stats-big">
                {collectedCount.toLocaleString("pt-BR")} <span>/ {totalCount.toLocaleString("pt-BR")}</span>
              </div>
              <span className="stats-pct">{collectedPct.toFixed(1).replace(".", ",")}%</span>
              <span className="stats-missing">
                Faltam {(totalCount - collectedCount).toLocaleString("pt-BR")}
              </span>
            </div>
          </div>

          <div className="progress-bar-track" role="progressbar" aria-valuenow={collectedCount} aria-valuemin={0} aria-valuemax={totalCount}>
            <div className="progress-bar-fill" style={{ width: `${collectedPct}%` }} />
          </div>

          <div className="gen-strip" role="tablist" aria-label="Filtrar por geração">
            <button
              type="button"
              role="tab"
              aria-selected={genFilter === 0}
              className={`gen-chip ${genFilter === 0 ? "active" : ""}`}
              onClick={() => setGenFilter(0)}
            >
              <div className="gen-chip-top">
                <span className="gen-chip-name">Todas</span>
                <span className="gen-chip-count">
                  {collectedCount}/{totalCount}
                </span>
              </div>
              <div className="gen-mini-bar">
                <div className="gen-mini-fill" style={{ width: `${collectedPct}%` }} />
              </div>
            </button>

            {GENERATIONS.map((gen) => {
              const totalGen = gen.end - gen.start + 1;
              const gotGen = genCounts[gen.id] ?? 0;
              const pctGen = (gotGen / totalGen) * 100;
              return (
                <button
                  key={gen.id}
                  type="button"
                  role="tab"
                  aria-selected={genFilter === gen.id}
                  className={`gen-chip ${genFilter === gen.id ? "active" : ""}`}
                  onClick={() => setGenFilter(genFilter === gen.id ? 0 : gen.id)}
                >
                  <div className="gen-chip-top">
                    <span className="gen-chip-name">{gen.region.split(" / ")[0]}</span>
                    <span className="gen-chip-count">
                      {gotGen}/{totalGen}
                    </span>
                  </div>
                  <div className="gen-mini-bar">
                    <div className="gen-mini-fill" style={{ width: `${pctGen}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Search, Filter & Tools */}
        <section className="controls-panel" aria-label="Busca e filtros">
          <div className="controls-primary">
            <div className="search-wrap">
              <Search size={16} className="search-icon" />
              <input
                id="pokedex-search"
                type="search"
                className="search-input"
                placeholder="Buscar por nome em pt-BR, inglês ou nº (ex.: Pikachu, Presa Grande, 0025)..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => setSearch("")}
                  aria-label="Limpar busca"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="segmented" role="group" aria-label="Filtro de posse">
              <button
                type="button"
                className={statusFilter === "all" ? "active" : ""}
                onClick={() => setStatusFilter("all")}
              >
                Todos
              </button>
              <button
                type="button"
                className={statusFilter === "collected" ? "active" : ""}
                onClick={() => setStatusFilter("collected")}
              >
                Tenho
              </button>
              <button
                type="button"
                className={statusFilter === "missing" ? "active" : ""}
                onClick={() => setStatusFilter("missing")}
              >
                Faltando
              </button>
            </div>
          </div>

          <div className="controls-secondary">
            <div className="controls-group">
              <select
                aria-label="Ordenar Pokémon"
                className="select-input"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
              >
                <option value="id-asc">Número (1 → 1025)</option>
                <option value="id-desc">Número (1025 → 1)</option>
                <option value="name-asc">Nome (A → Z)</option>
                <option value="name-desc">Nome (Z → A)</option>
              </select>

              <button
                type="button"
                className={`btn btn-sm ${showFilters || activeAdvancedCount > 0 ? "btn-primary" : ""}`}
                onClick={() => setShowFilters((v) => !v)}
              >
                <Filter size={14} />
                Filtros
                {activeAdvancedCount > 0 && (
                  <span
                    className="filter-badge"
                    style={{
                      background: "rgba(255,255,255,0.22)",
                      color: "#fff",
                    }}
                  >
                    {activeAdvancedCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                className={`btn btn-sm ${showTools ? "btn-primary" : ""}`}
                onClick={() => setShowTools((v) => !v)}
              >
                <Wrench size={14} /> Ações & CSV
              </button>
            </div>

            <div className="segmented" role="group" aria-label="Modo de exibição">
              <button
                type="button"
                className={viewMode === "cards" ? "active" : ""}
                onClick={() => setViewMode("cards")}
                title="Cartões com foto ao lado"
              >
                <LayoutList size={15} />
              </button>
              <button
                type="button"
                className={viewMode === "grid" ? "active" : ""}
                onClick={() => setViewMode("grid")}
                title="Grade compacta"
              >
                <LayoutGrid size={15} />
              </button>
            </div>
          </div>

          {showFilters && (
            <div className="advanced-panel">
              <div>
                <div className="filter-section-head">
                  <span className="filter-label">Filtrar por Tipo</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={typeMode === "or" ? "active" : ""}
                      onClick={() => setTypeMode("or")}
                    >
                      Qualquer (OU)
                    </button>
                    <button
                      type="button"
                      className={typeMode === "and" ? "active" : ""}
                      onClick={() => {
                        setTypeMode("and");
                        setSelectedTypes((prev) => prev.slice(0, 2));
                      }}
                    >
                      Todos (E • máx. 2)
                    </button>
                  </div>
                </div>
                <div className="types-grid">
                  {POKEMON_TYPE_KEYS.map((key) => {
                    const meta = POKEMON_TYPES[key];
                    const active = selectedTypes.includes(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`type-filter-chip ${active ? "active" : ""}`}
                        style={
                          active
                            ? { backgroundColor: meta.bg, color: meta.fg }
                            : undefined
                        }
                        onClick={() => toggleTypeFilter(key)}
                      >
                        <span
                          className="type-dot"
                          style={{ backgroundColor: active ? meta.fg : meta.bg }}
                        />
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="filter-section-head">
                  <span className="filter-label">Detalhes da Carta TCG</span>
                  {activeAdvancedCount > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setSelectedTypes([]);
                        setLangFilter("");
                        setRarityFilter("");
                        setReverseFilter("any");
                        setFirstEdFilter("any");
                      }}
                    >
                      Limpar filtros avançados
                    </button>
                  )}
                </div>

                <div className="card-detail-filters">
                  <label className="field">
                    Idioma da carta
                    <select value={langFilter} onChange={(e) => setLangFilter(e.target.value)}>
                      <option value="">Todos os idiomas</option>
                      {CARD_LANGUAGES.filter((l) => l.value).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="field">
                    Raridade
                    <select value={rarityFilter} onChange={(e) => setRarityFilter(e.target.value)}>
                      <option value="">Todas as raridades</option>
                      {CARD_RARITIES.filter((r) => r.value).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="field">
                    Reverse Holo
                    <select
                      value={reverseFilter}
                      onChange={(e) => setReverseFilter(e.target.value as TriFilter)}
                    >
                      <option value="any">Qualquer</option>
                      <option value="yes">Sim</option>
                      <option value="no">Não</option>
                    </select>
                  </label>

                  <label className="field">
                    1ª Edição
                    <select
                      value={firstEdFilter}
                      onChange={(e) => setFirstEdFilter(e.target.value as TriFilter)}
                    >
                      <option value="any">Qualquer</option>
                      <option value="yes">Sim</option>
                      <option value="no">Não</option>
                    </select>
                  </label>
                </div>
              </div>
            </div>
          )}

          {showTools && (
            <div className="tools-bar">
              <button type="button" className="btn btn-sm" onClick={() => handleBulkVisible(true)}>
                <CheckCheck size={14} /> Marcar exibidos ({filteredPokemon.length})
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleBulkVisible(false)}>
                <Square size={14} /> Desmarcar exibidos
              </button>
              <button type="button" className="btn btn-sm" onClick={handleExportCsv}>
                <Download size={14} /> Exportar CSV
              </button>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,text/csv"
                style={{ display: "none" }}
                onChange={(e) => void handleImportCsv(e.target.files?.[0])}
              />
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => csvInputRef.current?.click()}
              >
                <Upload size={14} /> Importar CSV
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handlePrint("current")}>
                <Printer size={14} /> Imprimir lista
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handlePrint("missing")}>
                <Printer size={14} /> Imprimir faltantes
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  if (collectedCount === 0) return;
                  if (
                    confirm(
                      `Desmarcar todas as ${collectedCount} cartas do fichário "${activeBinder.name}"? Um snapshot local será salvo antes.`,
                    )
                  ) {
                    clearActiveBinder();
                    showToast("Fichário limpo (snapshot local salvo).");
                  }
                }}
              >
                <Trash2 size={14} /> Limpar fichário
              </button>
            </div>
          )}
        </section>

        {/* Results info */}
        <div className="results-meta">
          <span>
            Exibindo <strong>{filteredPokemon.length.toLocaleString("pt-BR")}</strong> Pokémon
            {genFilter !== 0
              ? ` • ${GENERATIONS.find((g) => g.id === genFilter)?.region}`
              : ""}
          </span>
          {(search || statusFilter !== "all" || genFilter !== 0 || activeAdvancedCount > 0) && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearAllFilters}>
              Limpar filtros
            </button>
          )}
        </div>

        {/* Checklist Grid / Cards */}
        {filteredPokemon.length === 0 ? (
          <div className="empty-state">
            <Search size={34} />
            <h3>Nenhum Pokémon encontrado</h3>
            <p>Tente ajustar a busca ou limpar os filtros ativos.</p>
            <button type="button" className="btn btn-primary" onClick={clearAllFilters}>
              Mostrar todos os 1.025 Pokémon
            </button>
          </div>
        ) : (
          <>
            <section
              className={viewMode === "cards" ? "pokemon-list-cards" : "pokemon-grid-compact"}
              aria-label="Lista de Pokémon"
            >
              {visiblePokemon.map((pokemon) => (
                <PokemonCard
                  key={pokemon.id}
                  pokemon={pokemon}
                  details={activeBinder.collected[String(pokemon.id)]}
                  viewMode={viewMode}
                  onToggle={togglePokemon}
                  onEditDetails={setEditingPokemon}
                />
              ))}
            </section>

            {visibleCount < filteredPokemon.length && (
              <div ref={loadMoreRef} className="load-more-wrap">
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    setVisibleCount((prev) => Math.min(prev + PAGE_CHUNK, filteredPokemon.length))
                  }
                >
                  Carregar mais ({filteredPokemon.length - visibleCount} restantes)
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setVisibleCount(filteredPokemon.length)}
                >
                  Mostrar todos
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {showBackToTop && (
        <button
          type="button"
          className="fab-top"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Voltar ao topo"
          title="Voltar ao topo"
        >
          <ArrowUp size={18} />
        </button>
      )}

      <CardDetailsModal
        pokemon={editingPokemon}
        details={editingPokemon ? activeBinder.collected[String(editingPokemon.id)] : undefined}
        onClose={() => setEditingPokemon(null)}
        onSave={saveCardDetails}
      />

      <BindersModal open={bindersOpen} onClose={() => setBindersOpen(false)} />
      <BackupDialog open={backupOpen} onClose={() => setBackupOpen(false)} />
      <ShareProgressModal
        open={shareOpen}
        binder={activeBinder}
        onClose={() => setShareOpen(false)}
      />

      {toast && (
        <div className="toast-bar" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  );
}
export default App;
