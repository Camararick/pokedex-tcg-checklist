import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ArrowLeftRight,
  ArrowUp,
  BookMarked,
  BookOpen,
  Camera,
  CheckCheck,
  Cloud,
  Download,
  Filter,
  GitBranch,
  HardDriveDownload,
  Image as ImageIcon,
  LayoutGrid,
  LayoutList,
  MessageCircle,
  Moon,
  Package,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Square,
  Star,
  Sun,
  Trash2,
  Upload,
  WifiOff,
  Wrench,
  X,
} from "lucide-react";
import { BackupDialog } from "@/components/BackupDialog";
import { BinderPageView } from "@/components/BinderPageView";
import { BindersModal } from "@/components/BindersModal";
import { CardDetailsModal } from "@/components/CardDetailsModal";
import { CardScannerModal } from "@/components/CardScannerModal";
import { PokemonCard } from "@/components/PokemonCard";
import { SetRecommenderView } from "@/components/SetRecommenderView";
import { ShareProgressModal } from "@/components/ShareProgressModal";
import { WhatsAppListModal } from "@/components/WhatsAppListModal";
import {
  EVOLUTION_CHAINS,
  expandIdsWithEvolutionFamilies,
  getEvolutionChainIndex,
} from "@/data/evolutions";
import {
  GENERATIONS,
  POKEDEX,
  POKEDEX_BY_ID,
  POKEMON_TYPES,
  POKEMON_TYPE_KEYS,
  type PokemonEntry,
  type PokemonTypeKey,
} from "@/data/pokedex";
import {
  loadBinderLayoutSettings,
  saveBinderLayoutSettings,
  type BinderLayoutSettings,
} from "@/lib/binder-layout";
import { downloadTextFile, exportBinderToCsv, parseCsvToCollected } from "@/lib/csv-tools";
import { dataISOEmBrasilia } from "@/lib/data-format";
import { usePokedexStore } from "@/lib/local-store";
import { precachePokemonImages } from "@/lib/pwa-offline";
import {
  TCG_ENERGIES,
  TCG_ENERGY_KEYS,
  getPokemonTcgEnergies,
  type TcgEnergyKey,
} from "@/lib/tcg-energy";
import { CARD_LANGUAGES, CARD_RARITIES } from "@/lib/tcg-options";

type StatusFilter = "all" | "collected" | "missing" | "upgrade" | "trade";
type SortMode = "id-asc" | "id-desc" | "name-asc" | "name-desc";
type ViewMode = "cards" | "grid" | "binder" | "recommender";
type DisplayArtMode = "pokedex" | "tcg";
type TriFilter = "any" | "yes" | "no";
type TypeFilterSystem = "tcg" | "game";

const THEME_KEY = "pokedex-tcg-theme-v1";
const VIEW_KEY = "pokedex-tcg-view-v1";
const ART_KEY = "pokedex-tcg-art-mode-v1";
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
    saveCustomPosition,
    resetAllCustomPositions,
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

  // Online/offline detection (Melhoria 7)
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // View mode & display art mode
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      if (
        saved === "cards" ||
        saved === "grid" ||
        saved === "binder" ||
        saved === "recommender"
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return "cards";
  });
  const [recommenderPokemonId, setRecommenderPokemonId] = useState<number | null>(null);
  const isChecklistView = viewMode === "cards" || viewMode === "grid";
  const lastBrowseViewRef = useRef<"cards" | "grid" | "binder">("cards");

  useEffect(() => {
    if (viewMode !== "recommender") {
      lastBrowseViewRef.current = viewMode;
    }
    try {
      localStorage.setItem(VIEW_KEY, viewMode);
    } catch {
      // ignore
    }
  }, [viewMode]);

  const [displayArt, setDisplayArt] = useState<DisplayArtMode>(() => {
    try {
      const saved = localStorage.getItem(ART_KEY);
      if (saved === "pokedex" || saved === "tcg") return saved;
    } catch {
      // ignore
    }
    return "pokedex";
  });

  useEffect(() => {
    try {
      localStorage.setItem(ART_KEY, displayArt);
    } catch {
      // ignore
    }
  }, [displayArt]);

  // Physical binder layout settings (Melhoria 1)
  const [binderLayout, setBinderLayout] = useState<BinderLayoutSettings>(() =>
    loadBinderLayoutSettings(),
  );

  const updateBinderLayout = useCallback((partial: Partial<BinderLayoutSettings>) => {
    setBinderLayout((prev) => {
      const next = { ...prev, ...partial };
      saveBinderLayoutSettings(next);
      return next;
    });
  }, []);

  // Filters & sorting
  const [search, setSearch] = useState("");
  const [includeEvolutions, setIncludeEvolutions] = useState(false);
  const [familyChainIdx, setFamilyChainIdx] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [genFilter, setGenFilter] = useState<number>(0); // 0 = todas
  const [sortMode, setSortMode] = useState<SortMode>("id-asc");
  const [typeSystem, setTypeSystem] = useState<TypeFilterSystem>("tcg");
  const [selectedTypes, setSelectedTypes] = useState<PokemonTypeKey[]>([]);
  const [selectedEnergies, setSelectedEnergies] = useState<TcgEnergyKey[]>([]);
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
  const [whatsAppOpen, setWhatsAppOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [editingPokemon, setEditingPokemon] = useState<PokemonEntry | null>(null);

  // Offline image precache progress
  const [precaching, setPrecaching] = useState<{ done: number; total: number } | null>(null);

  // Toast & scrolling
  const [toast, setToast] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_CHUNK);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [showSearchPanels, setShowSearchPanels] = useState(false);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const visibleCountRef = useRef(visibleCount);
  visibleCountRef.current = visibleCount;
  const savedBrowseStateRef = useRef<{ scrollY: number; visibleCount: number } | null>(null);
  const pendingRestoreRef = useRef<{ scrollY: number; visibleCount: number } | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const updateOffset = () => {
      const overlap = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffset(overlap > 80 ? Math.round(overlap) : 0);
    };
    updateOffset();
    vv.addEventListener("resize", updateOffset);
    vv.addEventListener("scroll", updateOffset);
    window.addEventListener("resize", updateOffset);
    return () => {
      vv.removeEventListener("resize", updateOffset);
      vv.removeEventListener("scroll", updateOffset);
      window.removeEventListener("resize", updateOffset);
    };
  }, []);

  const clearSavedBrowseState = useCallback(() => {
    savedBrowseStateRef.current = null;
    pendingRestoreRef.current = null;
  }, []);

  const handleSearchChange = useCallback(
    (nextVal: string) => {
      const prevTrimmed = search.trim();
      const nextTrimmed = nextVal.trim();

      if (!prevTrimmed && nextTrimmed) {
        savedBrowseStateRef.current = {
          scrollY: window.scrollY,
          visibleCount: visibleCountRef.current,
        };
        pendingRestoreRef.current = null;
        setShowSearchPanels(false);
        if (window.scrollY > 0) {
          window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
        }
      } else if (prevTrimmed && !nextTrimmed) {
        setShowSearchPanels(false);
        if (savedBrowseStateRef.current) {
          pendingRestoreRef.current = savedBrowseStateRef.current;
          savedBrowseStateRef.current = null;
        }
      }

      setSearch(nextVal);
      if (familyChainIdx !== null) setFamilyChainIdx(null);
      if (!nextTrimmed) setIncludeEvolutions(false);
    },
    [search, familyChainIdx],
  );

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Progress & tag counts
  const totalCount = POKEDEX.length;
  const { collectedCount, upgradeCount, tradeCount, tcgArtCount } = useMemo(() => {
    const entries = Object.values(activeBinder.collected);
    let upgrades = 0;
    let trades = 0;
    let tcgArts = 0;
    for (const d of entries) {
      if (d.wantUpgrade) upgrades++;
      if (d.forTrade) trades++;
      if (d.cardImage) tcgArts++;
    }
    return {
      collectedCount: entries.length,
      upgradeCount: upgrades,
      tradeCount: trades,
      tcgArtCount: tcgArts,
    };
  }, [activeBinder.collected]);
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
    selectedEnergies.length +
    (langFilter ? 1 : 0) +
    (rarityFilter ? 1 : 0) +
    (reverseFilter !== "any" ? 1 : 0) +
    (firstEdFilter !== "any" ? 1 : 0);

  const searchEvoMeta = useMemo(() => {
    const q = normalizeQuery(search.replace(/^#/, ""));
    if (q.length < 2 || familyChainIdx !== null) {
      return {
        directIds: null as Set<number> | null,
        expandedIds: null as Set<number> | null,
        extraCount: 0,
      };
    }
    const directMatches = POKEDEX.filter((p) => p.searchKey.includes(q));
    if (directMatches.length === 0 || directMatches.length > 20) {
      return {
        directIds: null as Set<number> | null,
        expandedIds: null as Set<number> | null,
        extraCount: 0,
      };
    }
    const expandedIds = expandIdsWithEvolutionFamilies(directMatches.map((p) => p.id));
    const extraCount = expandedIds.size - directMatches.length;
    return {
      directIds: new Set(directMatches.map((p) => p.id)),
      expandedIds,
      extraCount,
    };
  }, [search, familyChainIdx]);

  // Filtered & sorted list
  const filteredPokemon = useMemo(() => {
    const q = normalizeQuery(search.replace(/^#/, ""));
    const hasCardDetailFilter = Boolean(
      langFilter || rarityFilter || reverseFilter !== "any" || firstEdFilter !== "any",
    );
    const familyIdsSet =
      familyChainIdx !== null ? new Set(EVOLUTION_CHAINS[familyChainIdx]?.flat() ?? []) : null;

    const list = POKEDEX.filter((p) => {
      if (familyIdsSet !== null) {
        if (!familyIdsSet.has(p.id)) return false;
      } else {
        if (genFilter !== 0 && !(includeEvolutions && q) && p.gen !== genFilter) return false;
        if (q) {
          if (includeEvolutions && searchEvoMeta.expandedIds) {
            if (!searchEvoMeta.expandedIds.has(p.id)) return false;
          } else if (!p.searchKey.includes(q)) {
            return false;
          }
        }
      }

      const details = activeBinder.collected[String(p.id)];
      const isCollected = Boolean(details);

      if (statusFilter === "collected" && !isCollected) return false;
      if (statusFilter === "missing" && isCollected) return false;
      if (statusFilter === "upgrade" && !details?.wantUpgrade) return false;
      if (statusFilter === "trade" && !details?.forTrade) return false;

      if (selectedEnergies.length > 0) {
        const energies = getPokemonTcgEnergies(p.types);
        if (typeMode === "and") {
          if (!selectedEnergies.every((en) => energies.includes(en))) return false;
        } else {
          if (!selectedEnergies.some((en) => energies.includes(en))) return false;
        }
      }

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
    includeEvolutions,
    familyChainIdx,
    searchEvoMeta,
    genFilter,
    statusFilter,
    selectedEnergies,
    selectedTypes,
    typeMode,
    langFilter,
    rarityFilter,
    reverseFilter,
    firstEdFilter,
    sortMode,
    activeBinder.collected,
  ]);

  // Reset pagination chunk when filter criteria change (or restore saved chunk after clearing search)
  useEffect(() => {
    if (pendingRestoreRef.current && !search.trim()) {
      setVisibleCount(Math.max(PAGE_CHUNK, pendingRestoreRef.current.visibleCount));
      return;
    }
    setVisibleCount(PAGE_CHUNK);
  }, [
    search,
    includeEvolutions,
    familyChainIdx,
    genFilter,
    statusFilter,
    selectedEnergies,
    selectedTypes,
    typeMode,
    langFilter,
    rarityFilter,
    reverseFilter,
    firstEdFilter,
    sortMode,
    activeBinder.id,
  ]);

  // Restore scroll position once the previous chunk of Pokémon is rendered back into the DOM
  useLayoutEffect(() => {
    const pending = pendingRestoreRef.current;
    if (!pending || search.trim()) return;
    if (visibleCount < pending.visibleCount && visibleCount < filteredPokemon.length) {
      return;
    }
    pendingRestoreRef.current = null;
    const targetY = pending.scrollY;
    window.scrollTo({ top: targetY, behavior: "instant" as ScrollBehavior });
    const raf = requestAnimationFrame(() => {
      window.scrollTo({ top: targetY, behavior: "instant" as ScrollBehavior });
    });
    return () => cancelAnimationFrame(raf);
  }, [search, visibleCount, filteredPokemon.length]);

  // Auto-load next chunk on scroll
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || visibleCount >= filteredPokemon.length || !isChecklistView) return;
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
  }, [visibleCount, filteredPokemon.length, isChecklistView]);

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

  function toggleEnergyFilter(en: TcgEnergyKey) {
    setSelectedEnergies((prev) => {
      if (prev.includes(en)) return prev.filter((item) => item !== en);
      if (typeMode === "and" && prev.length >= 2) {
        return [prev[1], en];
      }
      return [...prev, en];
    });
  }

  function clearAllFilters() {
    clearSavedBrowseState();
    setShowSearchPanels(false);
    setSearch("");
    setIncludeEvolutions(false);
    setFamilyChainIdx(null);
    setStatusFilter("all");
    setGenFilter(0);
    setSelectedTypes([]);
    setSelectedEnergies([]);
    setLangFilter("");
    setRarityFilter("");
    setReverseFilter("any");
    setFirstEdFilter("any");
  }

  function handleFilterFamily(pokemon: PokemonEntry) {
    const idx = getEvolutionChainIndex(pokemon.id);
    if (idx === null) return;
    clearSavedBrowseState();
    setSearch("");
    setIncludeEvolutions(false);
    setGenFilter(0);
    setStatusFilter("all");
    setFamilyChainIdx(idx);
    if (!isChecklistView) setViewMode("cards");
    setEditingPokemon(null);
  }

  const handleFindInBoosters = useCallback((pokemon: PokemonEntry) => {
    setEditingPokemon(null);
    setRecommenderPokemonId(pokemon.id);
    setViewMode("recommender");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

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

  const customPositionsCount = Object.keys(activeBinder.customPositions ?? {}).length;

  function handleExportCsv() {
    const csv = exportBinderToCsv(activeBinder.collected, activeBinder.customPositions);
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
      const mesclar = confirm(
        `Encontrados ${qtd} Pokémon no CSV.\n\nClique em OK para MESCLAR com o fichário atual ("${activeBinder.name}") ou Cancelar para escolher substituir.`,
      );
      if (mesclar) {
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

  async function handlePrecacheVisible() {
    if (precaching) return;
    if (!isOnline) {
      showToast("Conecte-se à internet para baixar as imagens para uso offline.");
      return;
    }
    const targetList =
      genFilter !== 0
        ? POKEDEX.filter((p) => p.gen === genFilter)
        : filteredPokemon.length <= 200
          ? filteredPokemon
          : POKEDEX;

    if (
      targetList.length > 200 &&
      !confirm(
        `Baixar em cache offline as imagens de todos os ${targetList.length} Pokémon? (Recomendado no Wi-Fi. Você também pode filtrar por 1 geração antes para baixar mais rápido.)`,
      )
    ) {
      return;
    }

    setPrecaching({ done: 0, total: targetList.length });
    const res = await precachePokemonImages(
      targetList.map((p) => p.id),
      (done, total) => setPrecaching({ done, total }),
    );
    setPrecaching(null);
    showToast(`${res.cached} imagens salvas no cache offline!`);
  }

  function handlePrint(mode: "current" | "missing") {
    if (!isChecklistView) setViewMode("cards");
    if (mode === "missing") {
      setStatusFilter("missing");
    }
    setVisibleCount(POKEDEX.length);
    setTimeout(() => window.print(), 180);
  }

  const familyNamesLabel = useMemo(() => {
    if (familyChainIdx === null) return "";
    const ids = EVOLUTION_CHAINS[familyChainIdx]?.flat() ?? [];
    const names = ids.map((id) => POKEDEX_BY_ID[id]?.name).filter(Boolean) as string[];
    if (names.length <= 3) return names.join(" · ");
    return `${names.slice(0, 3).join(" · ")}…`;
  }, [familyChainIdx]);

  const scopeLabel = useMemo(() => {
    if (familyChainIdx !== null) return `Linha evolutiva: ${familyNamesLabel}`;
    if (genFilter !== 0) {
      const g = GENERATIONS.find((item) => item.id === genFilter);
      return g ? `${g.label} · ${g.region}` : `Gen ${genFilter}`;
    }
    if (search || activeAdvancedCount > 0) return "Filtro atual";
    return "Pokédex Nacional";
  }, [familyChainIdx, familyNamesLabel, genFilter, search, activeAdvancedCount]);

  const isSearching = isChecklistView && search.trim().length > 0;
  const compactSearchActive = isSearching && !showSearchPanels;

  const compactFilterChips = useMemo(() => {
    const chips: string[] = [];
    if (statusFilter === "collected") chips.push("Tenho");
    else if (statusFilter === "missing") chips.push("Faltando");
    else if (statusFilter === "upgrade") chips.push("Upgrade");
    else if (statusFilter === "trade") chips.push("Troca");

    if (genFilter !== 0 && !includeEvolutions) {
      const g = GENERATIONS.find((item) => item.id === genFilter);
      if (g) chips.push(g.region.split(" / ")[0]);
    }
    if (activeAdvancedCount > 0) {
      chips.push(`${activeAdvancedCount} filtro${activeAdvancedCount > 1 ? "s" : ""}`);
    }
    return chips;
  }, [statusFilter, genFilter, includeEvolutions, activeAdvancedCount]);

  const searchPanelsFilterCount =
    (statusFilter !== "all" ? 1 : 0) +
    (genFilter !== 0 && !includeEvolutions ? 1 : 0) +
    activeAdvancedCount;

  const appMainStyle: CSSProperties | undefined =
    keyboardOffset > 0 && (isSearchFocused || isSearching)
      ? ({ "--kb-offset": `${keyboardOffset}px` } as CSSProperties)
      : undefined;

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

  function handleScrollToTop() {
    clearSavedBrowseState();
    if (viewMode === "recommender") {
      setViewMode(lastBrowseViewRef.current);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <button
            type="button"
            className="brand"
            id="btn-brand-top"
            onClick={handleScrollToTop}
            title={
              viewMode === "recommender"
                ? "Voltar para a Pokédex"
                : "Voltar ao topo da página"
            }
            aria-label={
              viewMode === "recommender"
                ? "Pokédex TCG — voltar para a Pokédex"
                : "Pokédex TCG — voltar ao topo da página"
            }
          >
            <img src="./favicon.svg" alt="" className="brand-icon" />
            <span className="brand-text">
              <span className="brand-title" role="heading" aria-level={1}>
                Pokédex TCG
              </span>
              <span className="brand-subtitle">Checklist Nacional • pt-BR</span>
            </span>
          </button>

          {isChecklistView && (
            <form
              className="search-wrap header-search-wrap"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                searchInputRef.current?.blur();
              }}
            >
              <Search size={15} className="search-icon" />
              <input
                ref={searchInputRef}
                id="pokedex-search"
                type="search"
                className="search-input"
                enterKeyHint="search"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Buscar Pokémon (nome ou nº)..."
                aria-label="Buscar Pokémon por nome em pt-BR, inglês ou número"
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
                onFocus={() => setIsSearchFocused(true)}
                onBlur={() => setIsSearchFocused(false)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && search) {
                    e.preventDefault();
                    handleSearchChange("");
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
              />
              {search && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => handleSearchChange("")}
                  aria-label="Limpar busca"
                  title="Limpar busca e voltar à posição anterior"
                >
                  <X size={14} />
                </button>
              )}
            </form>
          )}

          <div className="header-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm scanner-trigger-btn"
              onClick={() => setScannerOpen(true)}
              title="Escanear carta com a câmera (OCR local gratuito)"
              id="btn-open-scanner"
            >
              <Camera size={15} />
              <span className="hide-mobile">Escanear</span>
            </button>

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
              onClick={() => setWhatsAppOpen(true)}
              title="Lista para WhatsApp e Trocas"
              aria-label="Lista para WhatsApp e Trocas"
              id="btn-whatsapp-list"
            >
              <MessageCircle size={16} />
            </button>

            <button
              type="button"
              className="btn btn-icon"
              onClick={() => setShareOpen(true)}
              title="Compartilhar progresso em imagem"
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

      {!isOnline && (
        <div className="offline-banner" role="status">
          <WifiOff size={15} />
          <span>
            Modo offline ativo — suas marcações são salvas localmente e sincronizadas no Google
            Drive ao reconectar.
          </span>
        </div>
      )}

      <main
        className={`app-main${compactSearchActive ? " is-searching-compact" : ""}${isSearchFocused || isSearching ? " has-search-kb" : ""}`}
        style={appMainStyle}
      >
        {/* Progress & Generations panel */}
        {viewMode !== "recommender" && (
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
                onChange={(e) => {
                  clearSavedBrowseState();
                  setActiveBinder(e.target.value);
                }}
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
                {collectedCount.toLocaleString("pt-BR")}{" "}
                <span>/ {totalCount.toLocaleString("pt-BR")}</span>
              </div>
              <span className="stats-pct">{collectedPct.toFixed(1).replace(".", ",")}%</span>
              <span className="stats-missing">
                Faltam {(totalCount - collectedCount).toLocaleString("pt-BR")}
              </span>
            </div>
          </div>

          <div
            className="progress-bar-track"
            role="progressbar"
            aria-valuenow={collectedCount}
            aria-valuemin={0}
            aria-valuemax={totalCount}
          >
            <div className="progress-bar-fill" style={{ width: `${collectedPct}%` }} />
          </div>

          <div className="gen-strip" role="tablist" aria-label="Filtrar por geração">
            <button
              type="button"
              role="tab"
              aria-selected={genFilter === 0}
              className={`gen-chip ${genFilter === 0 ? "active" : ""}`}
              onClick={() => {
                clearSavedBrowseState();
                setGenFilter(0);
                setFamilyChainIdx(null);
              }}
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
                  onClick={() => {
                    clearSavedBrowseState();
                    setFamilyChainIdx(null);
                    setGenFilter(genFilter === gen.id ? 0 : gen.id);
                  }}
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
        )}

        {/* Search, Filter & Tools */}
        <section className="controls-panel" aria-label="Busca e filtros">
          {isChecklistView && (
            <div className="controls-primary">
              <div className="segmented" role="group" aria-label="Filtro de posse">
                <button
                  type="button"
                  className={statusFilter === "all" ? "active" : ""}
                  onClick={() => {
                    clearSavedBrowseState();
                    setStatusFilter("all");
                  }}
                >
                  Todos
                </button>
                <button
                  type="button"
                  className={statusFilter === "collected" ? "active" : ""}
                  onClick={() => {
                    clearSavedBrowseState();
                    setStatusFilter("collected");
                  }}
                >
                  Tenho
                </button>
                <button
                  type="button"
                  className={statusFilter === "missing" ? "active" : ""}
                  onClick={() => {
                    clearSavedBrowseState();
                    setStatusFilter("missing");
                  }}
                >
                  Faltando
                </button>
                <button
                  type="button"
                  className={statusFilter === "upgrade" ? "active" : ""}
                  onClick={() => {
                    clearSavedBrowseState();
                    setStatusFilter("upgrade");
                  }}
                  title="Cartas que você já tem, mas quer dar upgrade"
                >
                  ★ Upgrade{upgradeCount > 0 ? ` (${upgradeCount})` : ""}
                </button>
                <button
                  type="button"
                  className={statusFilter === "trade" ? "active" : ""}
                  onClick={() => {
                    clearSavedBrowseState();
                    setStatusFilter("trade");
                  }}
                  title="Cartas repetidas disponíveis para troca"
                >
                  ⇄ Troca{tradeCount > 0 ? ` (${tradeCount})` : ""}
                </button>
              </div>

              <button
                type="button"
                id="btn-view-recommender"
                className="btn btn-sm rec-nav-btn"
                aria-pressed={false}
                title="Recomendador de Boosters e Coleções (pt-BR)"
                onClick={() => setViewMode("recommender")}
              >
                <Package size={15} />
                <span>Boosters pt-BR</span>
              </button>
            </div>
          )}

          <div className="controls-secondary">
            <div className="controls-group">
              {!isChecklistView && (
                <button
                  type="button"
                  id="btn-view-recommender"
                  className={`btn btn-sm rec-nav-btn ${viewMode === "recommender" ? "btn-primary" : ""}`}
                  aria-pressed={viewMode === "recommender"}
                  title={
                    viewMode === "recommender"
                      ? "Voltar para a Pokédex"
                      : "Recomendador de Boosters e Coleções (pt-BR)"
                  }
                  onClick={() =>
                    setViewMode(
                      viewMode === "recommender" ? lastBrowseViewRef.current : "recommender",
                    )
                  }
                >
                  <Package size={15} />
                  <span>Boosters pt-BR</span>
                </button>
              )}

              {isChecklistView && (
                <>
                  <select
                    aria-label="Ordenar Pokémon"
                    className="select-input"
                    value={sortMode}
                    onChange={(e) => {
                      clearSavedBrowseState();
                      setSortMode(e.target.value as SortMode);
                    }}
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
                    id="btn-toggle-filters"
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
                </>
              )}

              <button
                type="button"
                className={`btn btn-sm ${showTools ? "btn-primary" : ""}`}
                onClick={() => setShowTools((v) => !v)}
              >
                <Wrench size={14} /> Ações & CSV
              </button>

              {viewMode !== "recommender" && (
                <button
                  type="button"
                  className={`btn btn-sm ${displayArt === "tcg" ? "btn-primary" : ""}`}
                  onClick={() => setDisplayArt((m) => (m === "pokedex" ? "tcg" : "pokedex"))}
                  title="Alternar entre arte oficial da Pokédex e foto da carta real escolhida na TCGdex"
                  id="btn-toggle-art"
                >
                  <ImageIcon size={14} />
                  {displayArt === "tcg" ? "Carta Real" : "Arte Pokédex"}
                  {tcgArtCount > 0 && displayArt === "pokedex" ? ` (${tcgArtCount})` : ""}
                </button>
              )}
            </div>

            <div className="segmented" role="group" aria-label="Modo de exibição">
              <button
                type="button"
                className={viewMode === "cards" ? "active" : ""}
                onClick={() => setViewMode("cards")}
                title="Cartões com foto ao lado"
                id="btn-view-cards"
              >
                <LayoutList size={15} />
              </button>
              <button
                type="button"
                className={viewMode === "grid" ? "active" : ""}
                onClick={() => setViewMode("grid")}
                title="Grade compacta"
                id="btn-view-grid"
              >
                <LayoutGrid size={15} />
              </button>
              <button
                type="button"
                className={viewMode === "binder" ? "active" : ""}
                onClick={() => setViewMode("binder")}
                title="Modo Pasta Física (3×3 ou 4×3)"
                id="btn-view-binder"
                style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
              >
                <BookOpen size={15} />
                <span className="hide-mobile">Pasta</span>
              </button>
            </div>
          </div>

          {showFilters && isChecklistView && (
            <div className="advanced-panel">
              <div>
                <div className="filter-section-head">
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                    <span className="filter-label">Filtrar por</span>
                    <div className="segmented">
                      <button
                        type="button"
                        className={typeSystem === "tcg" ? "active" : ""}
                        onClick={() => setTypeSystem("tcg")}
                      >
                        Energia TCG (10)
                      </button>
                      <button
                        type="button"
                        className={typeSystem === "game" ? "active" : ""}
                        onClick={() => setTypeSystem("game")}
                      >
                        Tipos dos Jogos (18)
                      </button>
                    </div>
                  </div>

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
                        setSelectedEnergies((prev) => prev.slice(0, 2));
                      }}
                    >
                      Todos (E • máx. 2)
                    </button>
                  </div>
                </div>

                {typeSystem === "tcg" ? (
                  <>
                    <div className="types-grid">
                      {TCG_ENERGY_KEYS.map((key) => {
                        const meta = TCG_ENERGIES[key];
                        const active = selectedEnergies.includes(key);
                        return (
                          <button
                            key={key}
                            type="button"
                            className={`type-filter-chip ${active ? "active" : ""}`}
                            title={`Energia ${meta.label} (${meta.hint})`}
                            style={
                              active
                                ? { backgroundColor: meta.bg, color: meta.fg }
                                : undefined
                            }
                            onClick={() => toggleEnergyFilter(key)}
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
                    <p className="energy-hint">
                      Agrupamento oficial do Pokémon TCG atual (ex.: Água inclui Gelo; Luta inclui
                      Terrestre e Pedra; Psíquico inclui Fantasma e Fada; Sombrio inclui Venenoso).
                    </p>
                  </>
                ) : (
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
                )}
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
                        setSelectedEnergies([]);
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
              {isChecklistView && (
                <>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleBulkVisible(true)}
                  >
                    <CheckCheck size={14} /> Marcar exibidos ({filteredPokemon.length})
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleBulkVisible(false)}
                  >
                    <Square size={14} /> Desmarcar exibidos
                  </button>
                </>
              )}
              <button type="button" className="btn btn-sm" onClick={() => setWhatsAppOpen(true)}>
                <MessageCircle size={14} /> Lista WhatsApp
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
                className="btn btn-sm"
                disabled={Boolean(precaching)}
                onClick={() => void handlePrecacheVisible()}
                title="Baixar imagens em cache para usar sem internet em lojas e eventos"
              >
                {precaching ? (
                  <RefreshCw size={14} className="spin" />
                ) : (
                  <HardDriveDownload size={14} />
                )}
                {precaching
                  ? `Cache ${precaching.done}/${precaching.total}`
                  : "Salvar imagens offline"}
              </button>
              <label className="checkbox-row" style={{ fontSize: "0.78rem", marginLeft: "0.25rem" }}>
                <input
                  type="checkbox"
                  checked={binderLayout.showSlotBadge}
                  onChange={(e) => updateBinderLayout({ showSlotBadge: e.target.checked })}
                />
                Mostrar nº da pasta/página nos cartões
              </label>
              {customPositionsCount > 0 && (
                <button
                  type="button"
                  id="btn-reset-all-locations"
                  className="btn btn-sm"
                  onClick={() => {
                    if (
                      confirm(
                        `Redefinir ${customPositionsCount} posição(ões) personalizada(s) do fichário "${activeBinder.name}" para o padrão automático? Um snapshot local será salvo antes.`,
                      )
                    ) {
                      resetAllCustomPositions();
                      showToast("Posições redefinidas para o padrão!");
                    }
                  }}
                >
                  <RotateCcw size={14} /> Redefinir pastas/páginas ({customPositionsCount})
                </button>
              )}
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

        {/* Main Content: Recommender OR Physical Binder View OR Cards / Compact Grid */}
        {viewMode === "recommender" ? (
          <SetRecommenderView
            collected={activeBinder.collected}
            binderName={activeBinder.name}
            initialPokemonId={recommenderPokemonId}
            onConsumeInitialPokemon={() => setRecommenderPokemonId(null)}
            onOpenPokemonDetails={setEditingPokemon}
          />
        ) : viewMode === "binder" ? (
          <BinderPageView
            collected={activeBinder.collected}
            customPositions={activeBinder.customPositions}
            settings={binderLayout}
            displayArt={displayArt}
            genFilter={genFilter}
            onUpdateSettings={updateBinderLayout}
            onToggle={togglePokemon}
            onEditDetails={setEditingPokemon}
          />
        ) : (
          <>
            <div className="results-meta">
              <div className="results-meta-summary">
                <span>
                  Exibindo <strong>{filteredPokemon.length.toLocaleString("pt-BR")}</strong> Pokémon
                  {!compactSearchActive &&
                    (familyChainIdx !== null
                      ? ` • Linha evolutiva: ${familyNamesLabel}`
                      : genFilter !== 0 &&
                          !(includeEvolutions && normalizeQuery(search.replace(/^#/, "")))
                        ? ` • ${GENERATIONS.find((g) => g.id === genFilter)?.region}`
                        : "")}
                  {!compactSearchActive && statusFilter === "upgrade" ? " • Buscando Upgrade" : ""}
                  {!compactSearchActive && statusFilter === "trade"
                    ? " • Repetidas para Troca"
                    : ""}
                </span>
                {compactSearchActive &&
                  compactFilterChips.map((chip) => (
                    <span key={chip} className="results-filter-pill">
                      {chip}
                    </span>
                  ))}
              </div>
              <div className="results-meta-actions">
                {isSearching && (
                  <button
                    type="button"
                    id="btn-toggle-search-panels"
                    className={`btn btn-sm ${showSearchPanels ? "btn-primary" : ""}`}
                    aria-expanded={showSearchPanels}
                    onClick={() => setShowSearchPanels((v) => !v)}
                  >
                    <Filter size={13} />
                    {showSearchPanels ? "Ocultar filtros" : "Filtros"}
                    {!showSearchPanels && searchPanelsFilterCount > 0 && (
                      <span className="filter-badge">{searchPanelsFilterCount}</span>
                    )}
                  </button>
                )}
                {searchEvoMeta.extraCount > 0 && familyChainIdx === null && (
                  <button
                    type="button"
                    id="btn-toggle-evolutions"
                    className={`btn btn-sm ${includeEvolutions ? "btn-primary" : ""}`}
                    onClick={() => {
                      if (!includeEvolutions) {
                        setIncludeEvolutions(true);
                        if (genFilter !== 0) setGenFilter(0);
                      } else {
                        setIncludeEvolutions(false);
                      }
                    }}
                  >
                    <GitBranch size={13} />
                    {includeEvolutions
                      ? `Linha evolutiva incluída (+${searchEvoMeta.extraCount})`
                      : `+ Ver linha evolutiva (+${searchEvoMeta.extraCount})`}
                  </button>
                )}
                {(search ||
                  familyChainIdx !== null ||
                  statusFilter !== "all" ||
                  genFilter !== 0 ||
                  activeAdvancedCount > 0) && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={clearAllFilters}>
                    Limpar<span className="hide-mobile"> filtros</span>
                  </button>
                )}
              </div>
            </div>

            {filteredPokemon.length === 0 ? (
              <div className="empty-state">
                {statusFilter === "upgrade" ? (
                  <Star size={34} />
                ) : statusFilter === "trade" ? (
                  <ArrowLeftRight size={34} />
                ) : (
                  <Search size={34} />
                )}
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
                      displayArt={displayArt}
                      binderLayout={binderLayout}
                      customPosition={activeBinder.customPositions?.[String(pokemon.id)]}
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
                        setVisibleCount((prev) =>
                          Math.min(prev + PAGE_CHUNK, filteredPokemon.length),
                        )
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
        collected={activeBinder.collected}
        customPositions={activeBinder.customPositions}
        binderLayout={binderLayout}
        onClose={() => setEditingPokemon(null)}
        onSave={saveCardDetails}
        onSaveCustomPosition={saveCustomPosition}
        onSelectPokemon={setEditingPokemon}
        onFilterFamily={handleFilterFamily}
        onFindInBoosters={handleFindInBoosters}
      />

      <BindersModal open={bindersOpen} onClose={() => setBindersOpen(false)} />
      <BackupDialog open={backupOpen} onClose={() => setBackupOpen(false)} />
      <ShareProgressModal
        open={shareOpen}
        binder={activeBinder}
        onClose={() => setShareOpen(false)}
      />
      <WhatsAppListModal
        open={whatsAppOpen}
        binderName={activeBinder.name}
        scopeLabel={scopeLabel}
        scopedPokemon={filteredPokemon}
        collected={activeBinder.collected}
        onClose={() => setWhatsAppOpen(false)}
      />
      <CardScannerModal
        open={scannerOpen}
        collected={activeBinder.collected}
        onClose={() => setScannerOpen(false)}
        onSaveCard={saveCardDetails}
        onToast={showToast}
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
