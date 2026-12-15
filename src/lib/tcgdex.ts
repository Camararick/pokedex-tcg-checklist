import type { PokemonEntry } from "@/data/pokedex";

export type TcgPickerMode = "all" | "pt" | "en";

export interface TcgDexCardSummary {
  id: string;
  localId: string;
  name: string;
  nameEn?: string;
  image?: string;
  fallbackImages: string[];
  lang: "pt" | "en";
  hasPtImage: boolean;
  isPromo: boolean;
  hasKnownScan: boolean;
  setId: string;
  setName: string;
  setNameEn?: string;
  serie?: string;
  officialCount?: number;
  displayNumber: string;
  searchText: string;
}

export interface TcgDexCardDetail {
  id: string;
  localId: string;
  name: string;
  image?: string;
  rarity?: string;
  set?: {
    id: string;
    name: string;
  };
  variants?: {
    firstEdition?: boolean;
    holo?: boolean;
    normal?: boolean;
    reverse?: boolean;
  };
}

export interface RawTcgDexCard {
  id: string;
  localId: string;
  name: string;
  image?: string;
}

export interface SetMeta {
  namePt?: string;
  nameEn?: string;
  officialCount?: number;
  serie?: string;
  orderIndex: number;
}

export interface TcgCardSearchResult {
  cards: TcgDexCardSummary[];
  totalPtImages: number;
  totalEnOnlyImages: number;
}

interface RawSetApiEntry {
  id?: string;
  name?: string;
  logo?: string;
  symbol?: string;
  cardCount?: {
    total?: number;
    official?: number;
  };
}

const searchCache = new Map<string, TcgCardSearchResult>();
const detailCache = new Map<string, TcgDexCardDetail>();
let setsCatalogPromise: Promise<Record<string, SetMeta>> | null = null;

const STOP_WORDS = new Set(["do", "da", "de", "dos", "das", "the", "of"]);

const PROMO_SET_IDS = new Set([
  "svp",
  "mep",
  "swshp",
  "smp",
  "xyp",
  "bwp",
  "hgssp",
  "dpp",
  "basep",
  "np",
  "fut2020",
  "miscp",
]);

const OFFICIAL_POKEMON_SET_CODES: Record<string, string> = {
  svp: "SVP",
  smp: "SMP",
  swshp: "SWSHP",
  xyp: "XYP",
  bwp: "BWP",
  "sm3.5": "SM35",
};

export function normalizeCardSearch(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’'`]/g, "")
    .toLowerCase()
    .trim();
}

export function extractSetId(cardId: string, localId: string): string {
  if (localId && cardId.endsWith(`-${localId}`)) {
    return cardId.slice(0, -(localId.length + 1));
  }
  const idx = cardId.lastIndexOf("-");
  return idx > 0 ? cardId.slice(0, idx) : cardId;
}

export function formatCardDisplayNumber(localId: string, officialCount?: number): string {
  const cleanLocal = localId.trim();
  if (/^\d+$/.test(cleanLocal) && officialCount && officialCount > 0) {
    return `${cleanLocal}/${officialCount}`;
  }
  return cleanLocal;
}

export function inferSerieFromSetId(setId: string): string | undefined {
  const s = setId.toLowerCase();
  if (/^(a\d|b\d|p-a)/.test(s)) return "tcgp";
  if (s === "svp" || s.startsWith("sv")) return "sv";
  if (s === "mep" || s.startsWith("me")) return "me";
  if (s === "swshp" || s.startsWith("swsh") || s.startsWith("cel25")) return "swsh";
  if (s === "smp" || s.startsWith("sm")) return "sm";
  if (s === "xyp" || s.startsWith("xy")) return "xy";
  if (s === "bwp" || s.startsWith("bw")) return "bw";
  if (s === "hgssp" || s.startsWith("hgss")) return "hgss";
  if (s === "dpp" || s.startsWith("dp")) return "dp";
  if (s === "basep" || s.startsWith("base")) return "base";
  return undefined;
}

function extractSerieFromAssetUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const match = url.match(/assets\.tcgdex\.net\/[^/]+\/([^/]+)\//i);
  return match?.[1];
}

export function isTcgPocketCard(params: {
  setId: string;
  image?: string;
  serie?: string;
}): boolean {
  const { setId, image, serie } = params;
  return Boolean(
    image?.includes("/tcgp/") || serie === "tcgp" || /^(A\d|B\d|P-A)/.test(setId),
  );
}

export function isPhysicalTcgCard(card: {
  id?: string;
  setId?: string;
  localId?: string;
  image?: string;
  serie?: string;
}): boolean {
  const setId = card.setId ?? (card.id ? extractSetId(card.id, card.localId ?? "") : "");
  return !isTcgPocketCard({ setId, image: card.image, serie: card.serie });
}

export function isPromoSet(setId: string, setName?: string): boolean {
  return (
    PROMO_SET_IDS.has(setId.toLowerCase()) ||
    (setName ?? "").toLowerCase().includes("promo")
  );
}

export function getTcgCardImageUrl(imageBase: string, quality: "low" | "high" = "low"): string {
  const clean = imageBase.trim().replace(/\/+$/, "");
  if (clean.includes("assets.tcgdex.net") && /\/(low|high)\.(webp|png)$/i.test(clean)) {
    return clean.replace(/\/(low|high)\.(webp|png)$/i, `/${quality}.webp`);
  }
  if (/\.(webp|png|jpg|jpeg)$/i.test(clean)) return clean;
  return `${clean}/${quality}.webp`;
}

export function getTcgCardImageFallbackUrl(
  imageBase: string,
  quality: "low" | "high" = "low",
): string {
  const clean = imageBase.trim().replace(/\/+$/, "");
  if (clean.includes("assets.tcgdex.net")) {
    const base = clean.replace(/\/(low|high)\.(webp|png)$/i, "").replace(/\.(webp|png|jpg|jpeg)$/i, "");
    return `${base}/${quality}.png`;
  }
  if (/\.(webp|png|jpg|jpeg)$/i.test(clean)) return clean;
  return `${clean}/${quality}.png`;
}

export function buildCardImageCandidates(params: {
  image?: string;
  setId: string;
  localId: string;
  serie?: string;
  preferPt: boolean;
  quality: "low" | "high";
}): string[] {
  const { image, setId, localId, serie, preferPt, quality } = params;
  const candidates: string[] = [];

  if (image) {
    candidates.push(getTcgCardImageUrl(image, quality));
    if (image.includes("assets.tcgdex.net") || !/\.(webp|png|jpg|jpeg)$/i.test(image)) {
      candidates.push(getTcgCardImageFallbackUrl(image, quality));
    }
    if (image.includes("assets.tcgdex.net/pt/")) {
      const enBase = image.replace("assets.tcgdex.net/pt/", "assets.tcgdex.net/en/");
      candidates.push(getTcgCardImageUrl(enBase, quality));
    }
  }

  const shouldAddPromoFallbacks =
    !image ||
    image.includes("assets.pokemon.com") ||
    PROMO_SET_IDS.has(setId.toLowerCase());

  if (shouldAddPromoFallbacks) {
    const officialCode = OFFICIAL_POKEMON_SET_CODES[setId.toLowerCase()];
    const numClean = /^\d+$/.test(localId) ? localId.replace(/^0+(?=\d)/, "") : localId;

    if (officialCode) {
      if (setId.toLowerCase() === "svp") {
        if (preferPt) {
          candidates.push(
            `https://assets.pokemon.com/static-assets/content-assets/cms2-pt-br/img/cards/web/SVP/SVP_PT-BR_${numClean}.png`,
          );
        }
        candidates.push(
          `https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/SVP/SVP_EN_${numClean}.png`,
        );
      } else {
        candidates.push(
          `https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/${officialCode}/${officialCode}_EN_${numClean}.png`,
        );
      }
    }

    const resolvedSerie = serie ?? inferSerieFromSetId(setId);
    if (resolvedSerie && resolvedSerie !== "tcgp") {
      candidates.push(
        `https://assets.tcgdex.net/en/${resolvedSerie}/${setId}/${localId}/${quality}.webp`,
      );
    }
  }

  return Array.from(new Set(candidates));
}

export function getLigaPokemonSearchUrl(pokemon: PokemonEntry): string {
  const query = pokemon.nameEn ?? pokemon.name;
  return `https://www.ligapokemon.com.br/?view=cards/search&card=${encodeURIComponent(query)}`;
}

export function getPokemonOfficialTcgSearchUrl(pokemon: PokemonEntry): string {
  return `https://www.pokemon.com/br/pokemon-estampas-ilustradas/cartas-de-pokemon?cardName=${encodeURIComponent(pokemon.name)}`;
}

/**
 * Mapeia raridades retornadas pela TCGdex (em PT ou EN) para as opções padronizadas do app.
 */
export function mapTcgDexRarity(rawRarity?: string): string {
  if (!rawRarity) return "";
  const norm = rawRarity
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (norm.includes("especial") || norm.includes("special illustration")) return "SIR";
  if (norm.includes("ilustracao") || norm.includes("illustration")) return "IR";
  if (norm.includes("hiper") || norm.includes("hyper")) return "Hiper Rara";
  if (norm.includes("ultra")) return "Ultra Rara";
  if (norm.includes("dupla") || norm.includes("double")) return "Dupla Rara";
  if (norm.includes("secreta") || norm.includes("secret")) return "Secreta";
  if (norm.includes("brilhante") || norm.includes("shiny")) return "Brilhante";
  if (norm.includes("radiant") || norm.includes("radiante") || norm.includes("ace")) {
    return "Radiante / Incrível";
  }
  if (norm.includes("promo")) return "Promo";
  if (norm.includes("holo")) return "Holo Rara";
  if (norm.includes("incomum") || norm.includes("uncommon")) return "Incomum";
  if (norm.includes("comum") || norm.includes("common")) return "Comum";
  if (norm.includes("rara") || norm.includes("rare")) return "Rara";
  return "";
}

async function fetchSets(lang: "pt" | "en"): Promise<RawSetApiEntry[]> {
  const res = await fetch(`https://api.tcgdex.net/v2/${lang}/sets`);
  if (!res.ok) throw new Error(`TCGdex /${lang}/sets retornou HTTP ${res.status}`);
  const data = (await res.json()) as RawSetApiEntry[];
  return Array.isArray(data) ? data : [];
}

async function loadSetsCatalog(): Promise<Record<string, SetMeta>> {
  if (setsCatalogPromise) return setsCatalogPromise;

  setsCatalogPromise = (async () => {
    const [ptRes, enRes] = await Promise.allSettled([fetchSets("pt"), fetchSets("en")]);
    if (ptRes.status === "rejected" && enRes.status === "rejected") {
      setsCatalogPromise = null;
      return {};
    }

    const catalog: Record<string, SetMeta> = {};

    if (enRes.status === "fulfilled") {
      enRes.value.forEach((s, idx) => {
        if (!s?.id) return;
        const serie =
          extractSerieFromAssetUrl(s.symbol) ??
          extractSerieFromAssetUrl(s.logo) ??
          inferSerieFromSetId(s.id);
        catalog[s.id] = {
          nameEn: s.name,
          officialCount: s.cardCount?.official || s.cardCount?.total,
          serie,
          orderIndex: idx,
        };
      });
    }

    if (ptRes.status === "fulfilled") {
      ptRes.value.forEach((s, idx) => {
        if (!s?.id) return;
        const ptSerie =
          extractSerieFromAssetUrl(s.symbol) ??
          extractSerieFromAssetUrl(s.logo) ??
          inferSerieFromSetId(s.id);
        const existing = catalog[s.id];
        if (existing) {
          existing.namePt = s.name;
          if (!existing.officialCount) {
            existing.officialCount = s.cardCount?.official || s.cardCount?.total;
          }
          if (!existing.serie && ptSerie) {
            existing.serie = ptSerie;
          }
        } else {
          catalog[s.id] = {
            namePt: s.name,
            officialCount: s.cardCount?.official || s.cardCount?.total,
            serie: ptSerie,
            orderIndex: idx,
          };
        }
      });
    }

    return catalog;
  })();

  return setsCatalogPromise;
}

export function buildTcgCardSummary(params: {
  id: string;
  localId: string;
  name: string;
  nameEn?: string;
  image?: string;
  lang: "pt" | "en";
  hasPtImage: boolean;
  preferPt?: boolean;
  setMeta?: SetMeta;
  inferredSerie?: string;
}): TcgDexCardSummary {
  const {
    id,
    localId,
    name,
    nameEn,
    image,
    lang,
    hasPtImage,
    preferPt = true,
    setMeta,
    inferredSerie,
  } = params;
  const setId = extractSetId(id, localId);
  const setName = setMeta?.namePt ?? setMeta?.nameEn ?? setId;
  const setNameEn = setMeta?.nameEn;
  const officialCount = setMeta?.officialCount;
  const displayNumber = formatCardDisplayNumber(localId, officialCount);
  const serie =
    extractSerieFromAssetUrl(image) ??
    setMeta?.serie ??
    inferredSerie ??
    inferSerieFromSetId(setId);
  const isPromo = isPromoSet(setId, setName);

  const candidates = buildCardImageCandidates({
    image,
    setId,
    localId,
    serie,
    preferPt,
    quality: "low",
  });
  const primaryImage = image ?? candidates[0];
  const fallbackImages = candidates.filter((u) => u !== primaryImage);
  const hasKnownScan =
    Boolean(image) ||
    Boolean(OFFICIAL_POKEMON_SET_CODES[setId.toLowerCase()]) ||
    setId.toLowerCase() === "mep";

  const isDigits = /^\d+$/.test(localId);
  const strippedLocal = isDigits ? localId.replace(/^0+(?=\d)/, "") : localId;
  const pad3Local = isDigits ? strippedLocal.padStart(3, "0") : localId;

  const extraNums: string[] = [localId, strippedLocal, pad3Local, displayNumber];
  if (isDigits && officialCount && officialCount > 0) {
    extraNums.push(`${strippedLocal}/${officialCount}`);
    extraNums.push(`${pad3Local}/${String(officialCount).padStart(3, "0")}`);
  }

  const searchText = normalizeCardSearch(
    [
      name,
      nameEn ?? "",
      id,
      setId,
      setName,
      setNameEn ?? "",
      isPromo ? "promo" : "",
      ...extraNums,
    ].join(" "),
  );

  return {
    id,
    localId,
    name,
    nameEn,
    image: primaryImage,
    fallbackImages,
    lang,
    hasPtImage,
    isPromo,
    hasKnownScan,
    setId,
    setName,
    setNameEn,
    serie,
    officialCount,
    displayNumber,
    searchText,
  };
}

export function matchesTcgCardQuery(card: TcgDexCardSummary, rawQuery: string): boolean {
  const norm = normalizeCardSearch(rawQuery);
  if (!norm) return true;

  const rawTokens = norm.split(/\s+/).filter(Boolean);
  const filteredTokens =
    rawTokens.length > 1 ? rawTokens.filter((t) => !STOP_WORDS.has(t)) : rawTokens;
  const tokens = filteredTokens.length > 0 ? filteredTokens : rawTokens;

  return tokens.every((token) => {
    const slashMatch = token.match(/^0*(\d+)\/0*(\d+)$/);
    if (slashMatch) {
      const qNum = Number(slashMatch[1]);
      const qTotal = Number(slashMatch[2]);
      const cardLocalIsNum = /^\d+$/.test(card.localId);
      if (cardLocalIsNum && Number(card.localId) === qNum && card.officialCount === qTotal) {
        return true;
      }
      return card.searchText.includes(`${qNum}/${qTotal}`) || card.searchText.includes(token);
    }

    if (/^\d+$/.test(token)) {
      const qNum = Number(token);
      if (/^\d+$/.test(card.localId) && Number(card.localId) === qNum) {
        return true;
      }
      return card.searchText.includes(token) || card.searchText.includes(String(qNum));
    }

    return card.searchText.includes(token);
  });
}

function cleanQueryName(name: string): string {
  return name.replace(/[♀♂]/g, "").replace(/[’']/g, "'").trim();
}

async function fetchRawCardsByDexId(
  pokemon: PokemonEntry,
  lang: "pt" | "en",
): Promise<RawTcgDexCard[]> {
  const dexUrl = `https://api.tcgdex.net/v2/${lang}/cards?dexId=eq:${pokemon.id}`;
  const res = await fetch(dexUrl);
  if (!res.ok) {
    throw new Error(`TCGdex retornou HTTP ${res.status}`);
  }
  let raw = (await res.json()) as Array<{
    id?: string;
    localId?: string;
    name?: string;
    image?: string;
  }>;

  if (!Array.isArray(raw) || raw.length === 0) {
    const fallbackName = cleanQueryName(
      lang === "pt" ? pokemon.name : (pokemon.nameEn ?? pokemon.name),
    );
    const nameRes = await fetch(
      `https://api.tcgdex.net/v2/${lang}/cards?name=${encodeURIComponent(fallbackName)}`,
    );
    if (nameRes.ok) {
      raw = (await nameRes.json()) as typeof raw;
    }
  }

  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c): c is RawTcgDexCard => Boolean(c && c.id && c.name))
    .map((c) => ({
      id: c.id,
      localId: c.localId ?? "",
      name: c.name,
      image: c.image,
    }));
}

function sortTcgCards(cards: TcgDexCardSummary[], setsCatalog: Record<string, SetMeta>) {
  cards.sort((a, b) => {
    const scanRankA = a.hasKnownScan ? 0 : 1;
    const scanRankB = b.hasKnownScan ? 0 : 1;
    if (scanRankA !== scanRankB) return scanRankA - scanRankB;

    const orderA = setsCatalog[a.setId]?.orderIndex ?? -1;
    const orderB = setsCatalog[b.setId]?.orderIndex ?? -1;
    if (orderB !== orderA) return orderB - orderA;
    return a.localId.localeCompare(b.localId, undefined, { numeric: true });
  });
}

/**
 * Busca todas as cartas físicas de um Pokémon na TCGdex (por dexId),
 * incluindo cartas promo sem scan indexado na TCGdex (com fallback oficial de CDN).
 */
export async function searchTcgCardsForPokemon(
  pokemon: PokemonEntry,
  mode: TcgPickerMode = "all",
): Promise<TcgCardSearchResult> {
  const cacheKey = `${pokemon.id}:${mode}`;
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const setsPromise = loadSetsCatalog();
  const mergedCards: TcgDexCardSummary[] = [];
  let totalPtImages = 0;
  let totalEnOnlyImages = 0;

  if (mode === "all") {
    const [ptRes, enRes, setsCatalog] = await Promise.all([
      fetchRawCardsByDexId(pokemon, "pt").catch(() => null),
      fetchRawCardsByDexId(pokemon, "en").catch(() => null),
      setsPromise,
    ]);

    if (ptRes === null && enRes === null) {
      throw new Error("Não foi possível consultar a TCGdex.");
    }

    const ptList = ptRes ?? [];
    const enList = enRes ?? [];
    const inferredSeries: Record<string, string> = {};
    for (const c of [...ptList, ...enList]) {
      const s = extractSerieFromAssetUrl(c.image);
      if (s) {
        inferredSeries[extractSetId(c.id, c.localId)] = s;
      }
    }

    const ptById = new Map(ptList.map((c) => [c.id, c]));
    const enById = new Map(enList.map((c) => [c.id, c]));
    const allIds = new Set<string>([...ptById.keys(), ...enById.keys()]);

    for (const id of allIds) {
      const ptCard = ptById.get(id);
      const enCard = enById.get(id);
      const localId = ptCard?.localId || enCard?.localId || "";
      const setId = extractSetId(id, localId);
      const setMeta = setsCatalog[setId];
      const serie = setMeta?.serie ?? inferredSeries[setId] ?? inferSerieFromSetId(setId);

      if (
        isTcgPocketCard({ setId, image: ptCard?.image ?? enCard?.image, serie })
      ) {
        continue;
      }

      const ptHasDirectImg = Boolean(ptCard?.image);
      const enHasDirectImg = Boolean(enCard?.image);

      if (ptHasDirectImg && ptCard) {
        totalPtImages++;
        mergedCards.push(
          buildTcgCardSummary({
            id,
            localId,
            name: ptCard.name,
            nameEn: enCard?.name,
            image: ptCard.image,
            lang: "pt",
            hasPtImage: true,
            preferPt: true,
            setMeta,
            inferredSerie: serie,
          }),
        );
      } else if (enHasDirectImg && enCard) {
        totalEnOnlyImages++;
        mergedCards.push(
          buildTcgCardSummary({
            id,
            localId,
            name: ptCard?.name ?? enCard.name,
            nameEn: enCard.name,
            image: enCard.image,
            lang: "en",
            hasPtImage: false,
            preferPt: false,
            setMeta,
            inferredSerie: serie,
          }),
        );
      } else {
        // Sem campo image na TCGdex (ex.: promos SVP-205, SVP-216, MEP, SMP): usa fallback oficial
        const usePtLang = Boolean(ptCard);
        if (!usePtLang) totalEnOnlyImages++;
        mergedCards.push(
          buildTcgCardSummary({
            id,
            localId,
            name: ptCard?.name ?? enCard?.name ?? id,
            nameEn: enCard?.name,
            image: undefined,
            lang: usePtLang ? "pt" : "en",
            hasPtImage: usePtLang && setId.toLowerCase() === "svp",
            preferPt: usePtLang,
            setMeta,
            inferredSerie: serie,
          }),
        );
      }
    }

    sortTcgCards(mergedCards, setsCatalog);
  } else {
    const [rawList, setsCatalog] = await Promise.all([
      fetchRawCardsByDexId(pokemon, mode),
      setsPromise,
    ]);

    const inferredSeries: Record<string, string> = {};
    for (const c of rawList) {
      const s = extractSerieFromAssetUrl(c.image);
      if (s) {
        inferredSeries[extractSetId(c.id, c.localId)] = s;
      }
    }

    for (const c of rawList) {
      const setId = extractSetId(c.id, c.localId);
      const setMeta = setsCatalog[setId];
      const serie = setMeta?.serie ?? inferredSeries[setId] ?? inferSerieFromSetId(setId);

      if (isTcgPocketCard({ setId, image: c.image, serie })) {
        continue;
      }

      const isPt = mode === "pt";
      if (isPt) totalPtImages++;
      else totalEnOnlyImages++;

      mergedCards.push(
        buildTcgCardSummary({
          id: c.id,
          localId: c.localId,
          name: c.name,
          image: c.image,
          lang: mode,
          hasPtImage: isPt && Boolean(c.image || setId.toLowerCase() === "svp"),
          preferPt: isPt,
          setMeta,
          inferredSerie: serie,
        }),
      );
    }

    sortTcgCards(mergedCards, setsCatalog);
  }

  const result: TcgCardSearchResult = {
    cards: mergedCards,
    totalPtImages,
    totalEnOnlyImages,
  };
  searchCache.set(cacheKey, result);
  return result;
}

export async function fetchTcgCardDetail(
  cardId: string,
  lang: "pt" | "en",
): Promise<TcgDexCardDetail | null> {
  const key = `${lang}:${cardId}`;
  const cached = detailCache.get(key);
  if (cached) return cached;

  try {
    const res = await fetch(`https://api.tcgdex.net/v2/${lang}/cards/${encodeURIComponent(cardId)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as TcgDexCardDetail;
    detailCache.set(key, data);
    return data;
  } catch {
    return null;
  }
}
