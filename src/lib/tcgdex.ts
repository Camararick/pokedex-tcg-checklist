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
  setCode?: string;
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
  dexId?: number[] | null;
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

export interface DirectCardLookupResult {
  summary: TcgDexCardSummary;
  detail: TcgDexCardDetail;
  dexIds: number[];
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
  abbreviation?: string;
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
const missingDexIdCache = new Map<"pt" | "en", Promise<RawTcgDexCard[]>>();
const dynamicSetAbbrCache = new Map<string, Promise<string | undefined>>();
let setsCatalogPromise: Promise<Record<string, SetMeta>> | null = null;

const STOP_WORDS = new Set(["do", "da", "de", "dos", "das", "the", "of"]);

export const OFFICIAL_SET_ABBREVIATIONS: Record<string, string> = {
  // Mega Evolution & 30th
  me01: "MEG",
  me02: "PFL",
  "me02.5": "ASC",
  me03: "POR",
  me04: "CRI",
  me05: "PBL",
  me06: "DLR",
  mep: "MEP",
  "30th": "30C",
  "30th-c": "30C",
  // Scarlet & Violet
  sv01: "SVI",
  sv02: "PAL",
  sv03: "OBF",
  "sv03.5": "MEW",
  sv04: "PAR",
  "sv04.5": "PAF",
  sv05: "TEF",
  sv06: "TWM",
  "sv06.5": "SFA",
  sv07: "SCR",
  sv08: "SSP",
  "sv08.5": "PRE",
  sv09: "JTG",
  sv10: "DRI",
  "sv10.5b": "BLK",
  "sv10.5w": "WHT",
  svp: "SVP",
  // Sword & Shield & Promos
  swsh1: "SSH",
  swsh2: "RCL",
  swsh3: "DAA",
  "swsh3.5": "CPA",
  swsh4: "VIV",
  "swsh4.5": "SHF",
  swsh5: "BST",
  swsh6: "CRE",
  swsh7: "EVS",
  swsh8: "FST",
  swsh9: "BRS",
  swsh10: "ASR",
  "swsh10.5": "PGO",
  swsh11: "LOR",
  swsh12: "SIT",
  "swsh12.5": "CRZ",
  cel25: "CEL",
  swshp: "SWSHP",
  smp: "SMP",
  xyp: "XYP",
  bwp: "BWP",
};

export const EXTRA_SET_ABBREVIATIONS: Record<string, string> = {
  // Sun & Moon
  sm1: "SUM",
  sm2: "GRI",
  sm3: "BUS",
  "sm3.5": "SLG",
  sm4: "CIN",
  sm5: "UPR",
  sm6: "FLI",
  sm7: "CES",
  "sm7.5": "DRM",
  sm8: "LOT",
  sm9: "TEU",
  det1: "DET",
  sm10: "UNB",
  sm11: "UNM",
  sm115: "HIF",
  sma: "HIF",
  sm12: "CEC",
  // XY
  xy1: "XY",
  xy2: "FLF",
  xy3: "FFI",
  xy4: "PHF",
  xy5: "PRC",
  dc1: "DCR",
  xy6: "ROS",
  xy7: "AOR",
  xy8: "BKT",
  xy9: "BKP",
  g1: "GEN",
  xy10: "FCO",
  xy11: "STS",
  xy12: "EVO",
  // Black & White
  bw1: "BLW",
  bw2: "EPO",
  bw3: "NVI",
  bw4: "NXD",
  bw5: "DEX",
  bw6: "DRX",
  bw7: "BCR",
  bw8: "PLS",
  bw9: "PLF",
  bw10: "PLB",
  bw11: "LTR",
  // Classic & earlier promos
  base1: "BS",
  base2: "JU",
  base3: "FO",
  base5: "TR",
  basep: "BASEP",
  np: "NP",
  dpp: "DPP",
  hgssp: "HGSSP",
  // Subsets (Trainer Gallery / Galarian Gallery / Shiny Vault)
  "swsh4.5sv": "SHF",
  swsh9tg: "BRS",
  swsh10tg: "ASR",
  swsh11tg: "LOR",
  swsh12tg: "SIT",
  "swsh12.5gg": "CRZ",
};

const ALL_SET_ABBREVIATIONS: Record<string, string> = {
  ...OFFICIAL_SET_ABBREVIATIONS,
  ...EXTRA_SET_ABBREVIATIONS,
};

const CODE_TO_SET_IDS: Record<string, string[]> = {};
for (const [setId, abbr] of Object.entries(ALL_SET_ABBREVIATIONS)) {
  const code = abbr.toUpperCase();
  if (!CODE_TO_SET_IDS[code]) CODE_TO_SET_IDS[code] = [];
  if (!CODE_TO_SET_IDS[code].includes(setId)) {
    CODE_TO_SET_IDS[code].push(setId);
  }
}

export const KNOWN_SET_CODES: ReadonlySet<string> = new Set([
  ...Object.keys(CODE_TO_SET_IDS),
  "PROMO",
]);

export function resolveSetIdsByCode(code: string): string[] {
  const norm = code.trim().toUpperCase();
  return [...(CODE_TO_SET_IDS[norm] ?? [])];
}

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

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Confirma com fronteira de palavra se o nome de uma carta Pokémon pertence à espécie alvo,
 * evitando falsos positivos (ex.: Mew vs Mewtwo, Onix vs Steelix, Porygon vs Porygon-Z).
 */
export function matchesPokemonSpeciesName(
  cardName: string,
  pokemon: Pick<PokemonEntry, "name" | "nameEn">,
): boolean {
  const cNorm = normalizeCardSearch(cardName);
  const targets = [pokemon.name];
  if (pokemon.nameEn && pokemon.nameEn !== pokemon.name) {
    targets.push(pokemon.nameEn);
  }

  for (const rawTarget of targets) {
    if (!rawTarget) continue;
    if (rawTarget.includes("♀") || rawTarget.includes("♂")) {
      if (cardName.toLowerCase().includes(rawTarget.toLowerCase())) {
        return true;
      }
      continue;
    }

    const t = normalizeCardSearch(rawTarget);
    if (!t) continue;
    const escaped = escapeRegExp(t);
    const pattern = new RegExp(
      `(?:^|[\\s/]|(?:^|\\s)m(?:ega)?-)${escaped}(?:$|[\\s/.,!?()\\[\\]]|-(?:ex|gx|v|vmax|vstar|vunion|v-astro|v-uniao|break|star|prism|lv|tag|delta|δ)\\b)`,
    );
    if (pattern.test(cNorm)) {
      return true;
    }
  }

  return false;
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
          abbreviation: OFFICIAL_SET_ABBREVIATIONS[s.id],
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
          if (!existing.abbreviation && OFFICIAL_SET_ABBREVIATIONS[s.id]) {
            existing.abbreviation = OFFICIAL_SET_ABBREVIATIONS[s.id];
          }
          if (!existing.officialCount) {
            existing.officialCount = s.cardCount?.official || s.cardCount?.total;
          }
          if (!existing.serie && ptSerie) {
            existing.serie = ptSerie;
          }
        } else {
          catalog[s.id] = {
            namePt: s.name,
            abbreviation: OFFICIAL_SET_ABBREVIATIONS[s.id],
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
  const setCode = setMeta?.abbreviation ?? ALL_SET_ABBREVIATIONS[setId];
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
      setCode ?? "",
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
    setCode,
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

interface FetchPokemonCardsResult {
  cards: RawTcgDexCard[];
  missingDexSetIds: string[];
}

async function loadCardsWithoutDexId(lang: "pt" | "en"): Promise<RawTcgDexCard[]> {
  const existing = missingDexIdCache.get(lang);
  if (existing) return existing;

  const category = lang === "pt" ? "Pokémon" : "Pokemon";
  const promise = (async (): Promise<RawTcgDexCard[]> => {
    try {
      const url = `https://api.tcgdex.net/v2/${lang}/cards?dexId=null:&category=${encodeURIComponent(category)}`;
      const res = await fetch(url);
      if (!res.ok) {
        missingDexIdCache.delete(lang);
        return [];
      }
      const raw = (await res.json()) as Array<{
        id?: string;
        localId?: string;
        name?: string;
        image?: string;
      }>;
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((c): c is RawTcgDexCard => Boolean(c && c.id && c.name))
        .map((c) => ({
          id: c.id,
          localId: c.localId ?? "",
          name: c.name,
          image: c.image,
        }));
    } catch {
      missingDexIdCache.delete(lang);
      return [];
    }
  })();

  missingDexIdCache.set(lang, promise);
  return promise;
}

async function fetchSetAbbreviation(setId: string): Promise<string | undefined> {
  const cached = dynamicSetAbbrCache.get(setId);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const res = await fetch(
        `https://api.tcgdex.net/v2/pt/sets/${encodeURIComponent(setId)}`,
      );
      if (!res.ok) return undefined;
      const data = (await res.json()) as {
        abbreviation?: { official?: string };
      };
      return data?.abbreviation?.official;
    } catch {
      return undefined;
    }
  })();

  dynamicSetAbbrCache.set(setId, promise);
  return promise;
}

async function ensureSetAbbreviations(
  setIds: string[],
  setsCatalog: Record<string, SetMeta>,
): Promise<void> {
  const pendingIds = Array.from(new Set(setIds)).filter(
    (sid) => !setsCatalog[sid]?.abbreviation && !ALL_SET_ABBREVIATIONS[sid],
  );
  if (pendingIds.length === 0) return;

  await Promise.all(
    pendingIds.map(async (sid) => {
      const abbr = await fetchSetAbbreviation(sid);
      if (abbr) {
        setsCatalog[sid] = {
          ...(setsCatalog[sid] ?? { orderIndex: 9999 }),
          abbreviation: abbr,
        };
      }
    }),
  );
}

async function fetchRawCardsByDexId(
  pokemon: PokemonEntry,
  lang: "pt" | "en",
): Promise<FetchPokemonCardsResult> {
  const dexUrl = `https://api.tcgdex.net/v2/${lang}/cards?dexId=eq:${pokemon.id}`;
  const [res, nullCards] = await Promise.all([
    fetch(dexUrl),
    loadCardsWithoutDexId(lang),
  ]);
  if (!res.ok) {
    throw new Error(`TCGdex retornou HTTP ${res.status}`);
  }
  const raw = (await res.json()) as Array<{
    id?: string;
    localId?: string;
    name?: string;
    image?: string;
  }>;

  const byId = new Map<string, RawTcgDexCard>();
  if (Array.isArray(raw)) {
    for (const c of raw) {
      if (c && c.id && c.name) {
        byId.set(c.id, {
          id: c.id,
          localId: c.localId ?? "",
          name: c.name,
          image: c.image,
        });
      }
    }
  }

  const missingDexSetIds: string[] = [];
  for (const nc of nullCards) {
    if (!byId.has(nc.id) && matchesPokemonSpeciesName(nc.name, pokemon)) {
      byId.set(nc.id, nc);
      missingDexSetIds.push(extractSetId(nc.id, nc.localId));
    }
  }

  if (byId.size === 0) {
    const fallbackName = cleanQueryName(
      lang === "pt" ? pokemon.name : (pokemon.nameEn ?? pokemon.name),
    );
    const nameRes = await fetch(
      `https://api.tcgdex.net/v2/${lang}/cards?name=${encodeURIComponent(fallbackName)}`,
    );
    if (nameRes.ok) {
      const fallbackRaw = (await nameRes.json()) as typeof raw;
      if (Array.isArray(fallbackRaw)) {
        for (const c of fallbackRaw) {
          if (c && c.id && c.name && matchesPokemonSpeciesName(c.name, pokemon)) {
            byId.set(c.id, {
              id: c.id,
              localId: c.localId ?? "",
              name: c.name,
              image: c.image,
            });
          }
        }
      }
    }
  }

  return {
    cards: Array.from(byId.values()),
    missingDexSetIds,
  };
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
 * Busca todas as cartas físicas de um Pokémon na TCGdex (por dexId + cartas sem dexId indexado),
 * incluindo coleções recentes como Reinado Delta (me06/DLR) e promos sem scan indexado na API.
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

    await ensureSetAbbreviations(
      [...(ptRes?.missingDexSetIds ?? []), ...(enRes?.missingDexSetIds ?? [])],
      setsCatalog,
    );

    const ptList = ptRes?.cards ?? [];
    const enList = enRes?.cards ?? [];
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
    const [fetchRes, setsCatalog] = await Promise.all([
      fetchRawCardsByDexId(pokemon, mode),
      setsPromise,
    ]);

    await ensureSetAbbreviations(fetchRes.missingDexSetIds, setsCatalog);

    const rawList = fetchRes.cards;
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

export function formatSelectedSetName(
  rawSetName: string,
  displayNumber: string,
  setCode?: string,
): string {
  if (
    setCode &&
    !rawSetName.toLowerCase().includes(setCode.toLowerCase())
  ) {
    return `${rawSetName} (${setCode} · ${displayNumber})`;
  }
  return `${rawSetName} (${displayNumber})`;
}

function buildLocalIdCandidates(rawLocalId: string): string[] {
  const clean = rawLocalId.trim().toUpperCase();
  if (!clean) return [];
  const out = new Set<string>([clean]);

  if (/^\d+$/.test(clean)) {
    const stripped = clean.replace(/^0+(?=\d)/, "");
    out.add(stripped);
    out.add(stripped.padStart(3, "0"));
    if (stripped.length === 1) out.add(stripped.padStart(2, "0"));
    return Array.from(out);
  }

  const prefixNum = clean.match(/^([A-Z]+)(\d+)$/);
  if (prefixNum) {
    const [, prefix, digits] = prefixNum;
    const stripped = digits.replace(/^0+(?=\d)/, "");
    if (prefix === "SWSH") {
      out.add(`${prefix}${stripped.padStart(3, "0")}`);
    } else if (prefix === "TG" || prefix === "GG") {
      out.add(`${prefix}${stripped.padStart(2, "0")}`);
    } else {
      out.add(`${prefix}${stripped.padStart(2, "0")}`);
      out.add(`${prefix}${stripped.padStart(3, "0")}`);
    }
    out.add(`${prefix}${stripped}`);
  }

  return Array.from(out);
}

async function buildDirectLookupResult(
  foundDetail: TcgDexCardDetail,
  foundLang: "pt" | "en",
  foundSetId: string,
  cleanLocal: string,
  setsCatalog: Record<string, SetMeta>,
): Promise<DirectCardLookupResult> {
  await ensureSetAbbreviations([foundSetId], setsCatalog);

  let enDetail: TcgDexCardDetail | null = null;
  if (foundLang === "pt" && !foundDetail.image) {
    enDetail = await fetchTcgCardDetail(foundDetail.id, "en");
  }

  const effectiveImage = foundDetail.image ?? enDetail?.image;
  const effectiveLang: "pt" | "en" = foundDetail.image
    ? foundLang
    : enDetail?.image
      ? "en"
      : foundLang;
  const hasPtImage =
    foundLang === "pt" &&
    (Boolean(foundDetail.image) || foundSetId.toLowerCase() === "svp");

  const summary = buildTcgCardSummary({
    id: foundDetail.id,
    localId: foundDetail.localId || cleanLocal,
    name: foundDetail.name,
    nameEn: enDetail?.name,
    image: effectiveImage,
    lang: effectiveLang,
    hasPtImage,
    preferPt: foundLang === "pt",
    setMeta: setsCatalog[foundSetId],
    inferredSerie: inferSerieFromSetId(foundSetId),
  });

  if (foundDetail.set?.name && (foundLang === "pt" || summary.setName === foundSetId)) {
    summary.setName = foundDetail.set.name;
  }

  const dexIds = Array.isArray(foundDetail.dexId)
    ? foundDetail.dexId.filter((n): n is number => Number.isInteger(n))
    : Array.isArray(enDetail?.dexId)
      ? enDetail.dexId.filter((n): n is number => Number.isInteger(n))
      : [];

  return {
    summary,
    detail: foundDetail,
    dexIds,
  };
}

/**
 * Busca direta de uma carta na TCGdex a partir da sigla da coleção e número impresso (OCR).
 */
export async function fetchTcgCardBySetAndNumber(
  setCode: string,
  rawLocalId: string,
  preferLang: "pt" | "en" = "pt",
): Promise<DirectCardLookupResult | null> {
  const cleanLocal = rawLocalId.trim().toUpperCase();
  if (!cleanLocal) return null;

  const setIds = resolveSetIdsByCode(setCode);
  if (/^SM\d+$/.test(cleanLocal) && !setIds.includes("smp")) setIds.push("smp");
  if (/^SWSH\d+$/.test(cleanLocal) && !setIds.includes("swshp")) setIds.push("swshp");
  if (/^XY\d+$/.test(cleanLocal) && !setIds.includes("xyp")) setIds.push("xyp");
  if (/^BW\d+$/.test(cleanLocal) && !setIds.includes("bwp")) setIds.push("bwp");
  if (/^DP\d+$/.test(cleanLocal) && !setIds.includes("dpp")) setIds.push("dpp");
  if (/^HGSS\d+$/.test(cleanLocal) && !setIds.includes("hgssp")) setIds.push("hgssp");
  if (/^GG\d+$/.test(cleanLocal) && !setIds.includes("swsh12.5gg")) setIds.push("swsh12.5gg");
  if (/^TG\d+$/.test(cleanLocal)) {
    for (const tgSet of ["swsh9tg", "swsh10tg", "swsh11tg", "swsh12tg"]) {
      if (!setIds.includes(tgSet)) setIds.push(tgSet);
    }
  }

  const candidateSetIds = Array.from(new Set(setIds));
  if (candidateSetIds.length === 0) return null;

  const localCandidates = buildLocalIdCandidates(cleanLocal);
  const langs: Array<"pt" | "en"> = preferLang === "pt" ? ["pt", "en"] : ["en", "pt"];

  let foundDetail: TcgDexCardDetail | null = null;
  let foundLang: "pt" | "en" = preferLang;
  let foundSetId = "";

  for (const lang of langs) {
    for (const lid of localCandidates) {
      const results = await Promise.all(
        candidateSetIds.map(async (sid) => ({
          sid,
          detail: await fetchTcgCardDetail(`${sid}-${lid}`, lang),
        })),
      );
      const hit = results.find(
        (r) => r.detail && !isTcgPocketCard({ setId: r.sid, image: r.detail.image }),
      );
      if (hit?.detail) {
        foundDetail = hit.detail;
        foundLang = lang;
        foundSetId = hit.sid;
        break;
      }
    }
    if (foundDetail) break;
  }

  if (!foundDetail) return null;

  const setsCatalog = await loadSetsCatalog();
  return buildDirectLookupResult(
    foundDetail,
    foundLang,
    foundSetId,
    cleanLocal,
    setsCatalog,
  );
}

/**
 * Fallback quando a sigla da coleção falha no OCR (ex.: carta muito brilhante/foil):
 * procura coleções físicas com exatamente aquele `officialCount` e casa o `localId`.
 */
export async function fetchTcgCardByNumberAndTotal(
  rawLocalId: string,
  rawTotalInSet: string,
  preferLang: "pt" | "en" = "pt",
  contextHintText = "",
): Promise<DirectCardLookupResult | null> {
  const cleanLocal = rawLocalId.trim().toUpperCase();
  const totalNum = Number(rawTotalInSet.trim());
  if (!cleanLocal || !Number.isFinite(totalNum) || totalNum < 10 || totalNum > 400) {
    return null;
  }

  const setsCatalog = await loadSetsCatalog();
  const matchingSets = Object.entries(setsCatalog)
    .filter(
      ([sid, meta]) =>
        meta.officialCount === totalNum &&
        !isTcgPocketCard({ setId: sid, serie: meta.serie }),
    )
    .sort(([, a], [, b]) => (b.orderIndex ?? -1) - (a.orderIndex ?? -1))
    .slice(0, 5);

  if (matchingSets.length === 0) return null;

  const localCandidates = buildLocalIdCandidates(cleanLocal);
  const langs: Array<"pt" | "en"> = preferLang === "pt" ? ["pt", "en"] : ["en", "pt"];
  const metaMap = new Map(matchingSets);

  const hits: Array<{
    sid: string;
    meta: SetMeta;
    lang: "pt" | "en";
    detail: TcgDexCardDetail;
  }> = [];

  for (const lang of langs) {
    const matchedSetsForLang = new Set<string>();
    for (const lid of localCandidates) {
      const pendingSids = matchingSets
        .map(([sid]) => sid)
        .filter((sid) => !matchedSetsForLang.has(sid));
      if (pendingSids.length === 0) break;

      const results = await Promise.all(
        pendingSids.map(async (sid) => ({
          sid,
          detail: await fetchTcgCardDetail(`${sid}-${lid}`, lang),
        })),
      );
      for (const r of results) {
        if (r.detail && !isTcgPocketCard({ setId: r.sid, image: r.detail.image })) {
          matchedSetsForLang.add(r.sid);
          hits.push({
            sid: r.sid,
            meta: metaMap.get(r.sid)!,
            lang,
            detail: r.detail,
          });
        }
      }
    }
    if (hits.length > 0) break;
  }

  if (hits.length === 0) return null;

  const hintNorm = normalizeCardSearch(contextHintText);
  let bestHit = hits[0];
  if (hits.length > 1) {
    let bestScore = -Infinity;
    for (const hit of hits) {
      let score = (hit.meta.orderIndex ?? 0) * 0.1;
      const serie = hit.meta.serie ?? inferSerieFromSetId(hit.sid);
      if (serie === "me" || serie === "sv" || serie === "swsh") {
        score += 50;
      }
      if (hintNorm) {
        const nameTokens = normalizeCardSearch(hit.detail.name)
          .split(/[^a-z0-9]+/)
          .filter(Boolean);
        let speciesHit = false;
        for (const tok of nameTokens) {
          if (tok.length >= 4 && hintNorm.includes(tok)) {
            speciesHit = true;
            break;
          }
        }
        if (speciesHit) score += 200;
        if (nameTokens.includes("mega") && /\bmega\b/.test(hintNorm)) score += 40;
        if (nameTokens.includes("ex") && /\bex\b/.test(hintNorm)) score += 40;
      }
      if (score > bestScore) {
        bestScore = score;
        bestHit = hit;
      }
    }
  }

  return buildDirectLookupResult(
    bestHit.detail,
    bestHit.lang,
    bestHit.sid,
    cleanLocal,
    setsCatalog,
  );
}

