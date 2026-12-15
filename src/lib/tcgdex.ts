import type { PokemonEntry } from "@/data/pokedex";

export type TcgPickerMode = "all" | "pt" | "en";

export interface TcgDexCardSummary {
  id: string;
  localId: string;
  name: string;
  nameEn?: string;
  image?: string;
  lang: "pt" | "en";
  hasPtImage: boolean;
  setId: string;
  setName: string;
  setNameEn?: string;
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
  cardCount?: {
    total?: number;
    official?: number;
  };
}

const searchCache = new Map<string, TcgCardSearchResult>();
const detailCache = new Map<string, TcgDexCardDetail>();
let setsCatalogPromise: Promise<Record<string, SetMeta>> | null = null;

const STOP_WORDS = new Set(["do", "da", "de", "dos", "das", "the", "of"]);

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

export function isPhysicalTcgCard(card: { image?: string }): boolean {
  return Boolean(card.image && !card.image.includes("/tcgp/"));
}

export function getTcgCardImageUrl(imageBase: string, quality: "low" | "high" = "low"): string {
  const clean = imageBase.trim().replace(/\/+$/, "");
  if (/\.(webp|png|jpg|jpeg)$/i.test(clean)) return clean;
  return `${clean}/${quality}.webp`;
}

export function getTcgCardImageFallbackUrl(
  imageBase: string,
  quality: "low" | "high" = "low",
): string {
  const clean = imageBase.trim().replace(/\/+$/, "").replace(/\.(webp|png|jpg|jpeg)$/i, "");
  return `${clean}/${quality}.png`;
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
        catalog[s.id] = {
          nameEn: s.name,
          officialCount: s.cardCount?.official || s.cardCount?.total,
          orderIndex: idx,
        };
      });
    }

    if (ptRes.status === "fulfilled") {
      ptRes.value.forEach((s, idx) => {
        if (!s?.id) return;
        const existing = catalog[s.id];
        if (existing) {
          existing.namePt = s.name;
          if (!existing.officialCount) {
            existing.officialCount = s.cardCount?.official || s.cardCount?.total;
          }
        } else {
          catalog[s.id] = {
            namePt: s.name,
            officialCount: s.cardCount?.official || s.cardCount?.total,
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
  setMeta?: SetMeta;
}): TcgDexCardSummary {
  const { id, localId, name, nameEn, image, lang, hasPtImage, setMeta } = params;
  const setId = extractSetId(id, localId);
  const setName = setMeta?.namePt ?? setMeta?.nameEn ?? setId;
  const setNameEn = setMeta?.nameEn;
  const officialCount = setMeta?.officialCount;
  const displayNumber = formatCardDisplayNumber(localId, officialCount);

  const isDigits = /^\d+$/.test(localId);
  const strippedLocal = isDigits ? localId.replace(/^0+(?=\d)/, "") : localId;
  const pad3Local = isDigits ? strippedLocal.padStart(3, "0") : localId;

  const extraNums: string[] = [localId, strippedLocal, pad3Local, displayNumber];
  if (isDigits && officialCount && officialCount > 0) {
    extraNums.push(`${strippedLocal}/${officialCount}`);
    extraNums.push(`${pad3Local}/${String(officialCount).padStart(3, "0")}`);
  }

  const searchText = normalizeCardSearch(
    [name, nameEn ?? "", id, setId, setName, setNameEn ?? "", ...extraNums].join(" "),
  );

  return {
    id,
    localId,
    name,
    nameEn,
    image,
    lang,
    hasPtImage,
    setId,
    setName,
    setNameEn,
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

/**
 * Busca todas as cartas físicas de um Pokémon na TCGdex (por dexId),
 * mesclando PT-BR + EN por padrão para incluir coleções clássicas e promos sem scan PT.
 */
export async function searchTcgCardsForPokemon(
  pokemon: PokemonEntry,
  mode: TcgPickerMode = "all",
): Promise<TcgCardSearchResult> {
  const cacheKey = `${pokemon.id}:${mode}`;
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const setsPromise = loadSetsCatalog();
  let mergedCards: TcgDexCardSummary[] = [];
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
    const ptById = new Map(ptList.map((c) => [c.id, c]));
    const enById = new Map(enList.map((c) => [c.id, c]));
    const allIds = new Set<string>([...ptById.keys(), ...enById.keys()]);

    for (const id of allIds) {
      const ptCard = ptById.get(id);
      const enCard = enById.get(id);

      const ptHasImg = Boolean(ptCard && isPhysicalTcgCard(ptCard));
      const enHasImg = Boolean(enCard && isPhysicalTcgCard(enCard));

      if (!ptHasImg && !enHasImg) continue;

      const localId = ptCard?.localId || enCard?.localId || "";
      const setId = extractSetId(id, localId);
      const setMeta = setsCatalog[setId];

      if (ptHasImg && ptCard) {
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
            setMeta,
          }),
        );
      } else if (enHasImg && enCard) {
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
            setMeta,
          }),
        );
      }
    }

    mergedCards.sort((a, b) => {
      const orderA = setsCatalog[a.setId]?.orderIndex ?? -1;
      const orderB = setsCatalog[b.setId]?.orderIndex ?? -1;
      if (orderB !== orderA) return orderB - orderA;
      return a.localId.localeCompare(b.localId, undefined, { numeric: true });
    });
  } else {
    const [rawList, setsCatalog] = await Promise.all([
      fetchRawCardsByDexId(pokemon, mode),
      setsPromise,
    ]);

    mergedCards = rawList.filter(isPhysicalTcgCard).map((c) => {
      const setId = extractSetId(c.id, c.localId);
      const isPt = mode === "pt";
      if (isPt) totalPtImages++;
      else totalEnOnlyImages++;

      return buildTcgCardSummary({
        id: c.id,
        localId: c.localId,
        name: c.name,
        image: c.image,
        lang: mode,
        hasPtImage: isPt,
        setMeta: setsCatalog[setId],
      });
    });

    mergedCards.sort((a, b) => {
      const orderA = setsCatalog[a.setId]?.orderIndex ?? -1;
      const orderB = setsCatalog[b.setId]?.orderIndex ?? -1;
      if (orderB !== orderA) return orderB - orderA;
      return a.localId.localeCompare(b.localId, undefined, { numeric: true });
    });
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
