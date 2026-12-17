import type Tesseract from "tesseract.js";
import { POKEDEX, POKEDEX_BY_ID, type PokemonEntry } from "@/data/pokedex";
import {
  fetchTcgCardBySetAndNumber,
  fetchTcgCardDetail,
  formatSelectedSetName,
  KNOWN_SET_CODES,
  mapTcgDexRarity,
  matchesPokemonSpeciesName,
  normalizeCardSearch,
  searchTcgCardsForPokemon,
  type DirectCardLookupResult,
  type TcgDexCardDetail,
  type TcgDexCardSummary,
} from "@/lib/tcgdex";

export interface ParsedBottomMeta {
  setCode?: string;
  collectorNumber?: string;
  totalInSet?: string;
  promoCode?: string;
  detectedLanguage?: "pt-BR" | "en";
  isPromo: boolean;
  rawText: string;
}

export interface PokemonScanCandidate {
  pokemon: PokemonEntry;
  score: number;
  matchedBy: string;
}

export interface ParsedCardScan {
  topText: string;
  bottomText: string;
  fullText: string;
  bottom: ParsedBottomMeta;
  variantHints: string[];
  candidates: PokemonScanCandidate[];
  imageSize?: string;
}

export interface RankedScanCard {
  card: TcgDexCardSummary;
  score: number;
  exactSetAndNumber: boolean;
  reasons: string[];
}

export interface ScanIdentificationResult {
  parsed: ParsedCardScan;
  selectedPokemon: PokemonEntry | null;
  rankedCards: RankedScanCard[];
  topCardDetail: TcgDexCardDetail | null;
  topCardRarity: string;
  topCardSetName: string;
  tcgdexError: boolean;
}

export interface CoverCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface IndexedPokemonName {
  pokemon: PokemonEntry;
  normPt: string;
  normEn: string;
  tokensPt: string[];
  tokensEn: string[];
}

const INDEXED_POKEDEX: IndexedPokemonName[] = POKEDEX.map((pokemon) => {
  const normPt = normalizeNameForMatch(pokemon.name);
  const normEn = normalizeNameForMatch(pokemon.nameEn ?? pokemon.name);
  return {
    pokemon,
    normPt,
    normEn,
    tokensPt: normPt.split(/\s+/).filter(Boolean),
    tokensEn: normEn.split(/\s+/).filter(Boolean),
  };
});

const NOISE_SET_TOKENS = new Set([
  "PT",
  "EN",
  "ES",
  "FR",
  "DE",
  "IT",
  "JP",
  "HP",
  "PS",
  "PV",
  "EX",
  "GX",
  "V",
  "LV",
]);

const HEADER_STOP_TOKENS = new Set([
  "basico",
  "basica",
  "basic",
  "estagio",
  "estaglo",
  "stage",
  "pokemon",
  "poke",
  "ps",
  "hp",
  "pv",
  "ex",
  "gx",
  "v",
  "vmax",
  "vstar",
  "vastro",
  "vuniao",
  "vunion",
  "mega",
  "m",
  "da",
  "do",
  "de",
  "dos",
  "das",
  "the",
  "of",
  "equipe",
  "rocket",
  "team",
  "ash",
  "cynthia",
  "cintia",
  "radiante",
  "radiant",
  "alola",
  "alolan",
  "galar",
  "galarian",
  "hisui",
  "hisuian",
  "paldea",
  "paldean",
  "evolui",
  "evolves",
  "from",
  "lv",
  "lvx",
  "delta",
  "tag",
  "ilus",
  "illus",
]);

const PROMO_PREFIX_TO_SET_CODE: Array<[RegExp, string]> = [
  [/^SWSH\d{1,3}$/i, "SWSHP"],
  [/^SM\d{1,3}$/i, "SMP"],
  [/^XY\d{1,3}$/i, "XYP"],
  [/^BW\d{1,3}$/i, "BWP"],
  [/^HGSS\d{1,3}$/i, "HGSSP"],
  [/^DP\d{1,3}$/i, "DPP"],
];

function normalizeNameForMatch(value: string): string {
  return normalizeCardSearch(value)
    .replace(/[♀♂]/g, "")
    .replace(/[-.:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function fixOcrDigits(token: string): string {
  return token
    .replace(/[OoQq]/g, "0")
    .replace(/[Il|]/g, "1")
    .replace(/[Ss]/g, "5");
}

function fixOcrPrefixDigits(token: string): string {
  const m = token.match(/^([A-Za-z]{2,4})([0-9OoQqIl|Ss]{1,3})$/);
  if (!m) return token.toUpperCase();
  return `${m[1].toUpperCase()}${fixOcrDigits(m[2])}`;
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }

  return prev[b.length];
}

function detectLanguageFromTexts(bottomText: string, topText: string): "pt-BR" | "en" | undefined {
  const combinedUpper = `${topText} ${bottomText}`.toUpperCase();
  const bottomUpper = bottomText.toUpperCase();
  const topUpper = topText.toUpperCase();

  let ptScore = 0;
  let enScore = 0;

  if (/\bPT\b/.test(bottomUpper)) ptScore += 3;
  if (/\bEN\b/.test(bottomUpper)) enScore += 3;
  if (/\bILUS\.?/.test(bottomUpper)) ptScore += 2;
  if (/\bILLUS\.?/.test(bottomUpper)) enScore += 2;

  if (/\b(B[ÁA]SICO|EST[ÁA]GIO|EVOLUI|FRAQUEZA|RESIST[ÊE]NCIA|RECUO|PS)\b/.test(combinedUpper)) {
    ptScore += 2;
  }
  if (/\b(BASIC|STAGE|EVOLVES|WEAKNESS|RESISTANCE|RETREAT|HP)\b/.test(combinedUpper)) {
    enScore += 2;
  }
  if (/[ÁÉÍÓÚÃÕÇáéíóúãõç]/.test(topText)) ptScore += 1;
  if (/\bPOK[ÉE]MON\b/.test(topUpper) && /É/.test(topUpper)) ptScore += 1;

  if (ptScore === 0 && enScore === 0) return undefined;
  return ptScore >= enScore ? "pt-BR" : "en";
}

/**
 * Interpreta o texto do rodapé (sigla da coleção, número/total, promo e idioma).
 */
export function parseBottomCardMetadata(rawText: string, topText = ""): ParsedBottomMeta {
  const cleanRaw = rawText.replace(/\s+/g, " ").trim();
  const upperRaw = cleanRaw.toUpperCase();
  const rawTokens = upperRaw
    .replace(/[^A-Z0-9/.-]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  let setCode: string | undefined;
  let collectorNumber: string | undefined;
  let totalInSet: string | undefined;
  let promoCode: string | undefined;
  let isPromo = false;

  // 1. Detectar código promo com prefixo (ex.: SM108, SWSH039, XY124, BW50, DP01, HGSS01)
  for (const rawTok of rawTokens) {
    const cleanTok = rawTok.replace(/[.,-]+$/g, "");
    const candidateTok = fixOcrPrefixDigits(cleanTok);
    for (const [pattern, mappedSetCode] of PROMO_PREFIX_TO_SET_CODE) {
      if (pattern.test(candidateTok)) {
        promoCode = candidateTok;
        collectorNumber = candidateTok;
        setCode = mappedSetCode;
        isPromo = true;
        break;
      }
    }
    if (promoCode) break;
  }

  // 2. Detectar sigla oficial da coleção no rodapé (ex.: DLR, SVI, SVP, MEP, BRS)
  if (!setCode) {
    for (const rawTok of rawTokens) {
      const tok = rawTok.replace(/[^A-Z0-9]/g, "");
      if (!tok || NOISE_SET_TOKENS.has(tok)) continue;
      if (KNOWN_SET_CODES.has(tok)) {
        setCode = tok;
        if (tok === "SVP" || tok === "MEP" || tok === "SMP" || tok === "SWSHP" || tok === "XYP" || tok === "BWP" || tok === "PROMO") {
          isPromo = true;
        }
        break;
      }
    }
  }

  // 3. Detectar fração subset (ex.: TG05/TG30, GG12/GG70, SV041/SV122, RC12/RC32)
  if (!collectorNumber) {
    const subsetMatch = upperRaw.match(
      /(?:^|[\s.,])((?:TG|GG|SV|RC|SH)[0-9OQLI|S]{1,3})\s*\/\s*((?:TG|GG|SV|RC|SH)[0-9OQLI|S]{1,3})(?=\s|$|[.,©])/i,
    );
    if (subsetMatch) {
      collectorNumber = fixOcrPrefixDigits(subsetMatch[1]);
      totalInSet = fixOcrPrefixDigits(subsetMatch[2]);
    }
  }

  // 4. Detectar fração numérica tradicional (ex.: 025/103, 58/102, O25/1O3)
  if (!collectorNumber) {
    const slashCandidates = upperRaw.matchAll(
      /(?:^|[\s.,])([0-9OQIL|S]{1,3})\s*\/\s*([0-9OQIL|S]{2,3})(?=\s|$|[.,©])/gi,
    );
    for (const match of slashCandidates) {
      const leftFixed = fixOcrDigits(match[1]);
      const rightFixed = fixOcrDigits(match[2]);
      if (!/^\d{1,3}$/.test(leftFixed) || !/^\d{2,3}$/.test(rightFixed)) continue;
      const numVal = Number(leftFixed);
      const totalVal = Number(rightFixed);
      if (numVal >= 1 && numVal <= 400 && totalVal >= 10 && totalVal <= 400 && numVal <= totalVal + 120) {
        collectorNumber = leftFixed;
        totalInSet = rightFixed;
        break;
      }
    }
  }

  // 5. Fallback para promo moderna sem barra (ex.: "H SVP PT 205 ©2025", "I MEP PT 012")
  const hasPromoIndicator =
    isPromo || /\b(PROMO|SVP|MEP)\b/.test(upperRaw);
  if (hasPromoIndicator) {
    isPromo = true;
  }

  if (!collectorNumber && hasPromoIndicator) {
    // Remove anos de copyright (©2024 / 2025 / 1999) antes de procurar número de promo
    const withoutYears = upperRaw.replace(/©?\b(199\d|20[0-3]\d)\b/g, " ");
    const tokensNoYear = withoutYears
      .replace(/[^A-Z0-9]+/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    for (const tok of tokensNoYear) {
      const fixed = /^[0-9OoQqIl|]{1,3}$/.test(tok) ? fixOcrDigits(tok) : tok;
      if (/^\d{1,3}$/.test(fixed)) {
        const val = Number(fixed);
        if (val >= 1 && val <= 500) {
          collectorNumber = fixed;
          break;
        }
      }
    }
  }

  const detectedLanguage = detectLanguageFromTexts(cleanRaw, topText);

  return {
    ...(setCode ? { setCode } : {}),
    ...(collectorNumber ? { collectorNumber } : {}),
    ...(totalInSet ? { totalInSet } : {}),
    ...(promoCode ? { promoCode } : {}),
    ...(detectedLanguage ? { detectedLanguage } : {}),
    isPromo,
    rawText: cleanRaw,
  };
}

/**
 * Extrai pistas de mecânica/variante no cabeçalho para desempatar cartas com mesmo Pokémon.
 */
export function extractVariantHints(topText: string): string[] {
  const norm = normalizeNameForMatch(topText);
  if (!norm) return [];

  const hints = new Set<string>();
  if (/\bex\b/.test(norm)) hints.add("ex");
  if (/\bgx\b/.test(norm)) hints.add("gx");
  if (/\bvmax\b/.test(norm)) hints.add("vmax");
  if (/\bvstar\b|\bv astro\b/.test(norm)) hints.add("vstar");
  if (/\bmega\b|\bm [a-z]{3,}/.test(norm)) hints.add("mega");
  if (/\brocket\b/.test(norm)) hints.add("rocket");
  if (/\bash\b|\bsatoshi\b/.test(norm)) hints.add("ash");
  if (/\bcynthia\b|\bcintia\b/.test(norm)) hints.add("cynthia");
  if (/\bradiant\b|\bradiante\b/.test(norm)) hints.add("radiante");
  if (/\balola\b|\balolan\b/.test(norm)) hints.add("alola");
  if (/\bgalar\b|\bgalarian\b/.test(norm)) hints.add("galar");
  if (/\bhisui\b|\bhisuian\b/.test(norm)) hints.add("hisui");
  if (/\bpaldea\b|\bpaldean\b/.test(norm)) hints.add("paldea");

  return Array.from(hints);
}

function buildOcrWordVariants(token: string): string[] {
  const variants = new Set<string>([token]);
  if (/[01|]/.test(token)) {
    variants.add(token.replace(/0/g, "o").replace(/[1|]/g, "i"));
    variants.add(token.replace(/0/g, "o").replace(/[1|]/g, "l"));
  }
  return Array.from(variants);
}

function generateFuzzyNgrams(text: string): string[] {
  const norm = normalizeNameForMatch(text);
  const rawTokens = norm.split(/\s+/).filter(Boolean);
  const cleaned = rawTokens.filter(
    (t) => !HEADER_STOP_TOKENS.has(t) && !/^\d+$/.test(t) && t.length >= 2,
  );
  if (cleaned.length === 0) return [];

  const candidates = new Set<string>();
  for (let i = 0; i < cleaned.length; i++) {
    for (let len = 1; len <= 3 && i + len <= cleaned.length; len++) {
      const slice = cleaned.slice(i, i + len);
      const joined = slice.join(" ");
      candidates.add(joined);
      if (slice.length === 1) {
        for (const v of buildOcrWordVariants(slice[0])) {
          candidates.add(v);
        }
      } else {
        const repI = slice.map((w) => w.replace(/0/g, "o").replace(/[1|]/g, "i")).join(" ");
        const repL = slice.map((w) => w.replace(/0/g, "o").replace(/[1|]/g, "l")).join(" ");
        candidates.add(repI);
        candidates.add(repL);
      }
    }
  }

  return Array.from(candidates);
}

function allowedFuzzyDistance(targetLen: number): number {
  if (targetLen <= 4) return 0;
  if (targetLen <= 6) return 1;
  if (targetLen <= 11) return 2;
  return 3;
}

/**
 * Identifica candidatos de Pokémon da Pokédex (pt-BR e EN) a partir do texto OCR.
 */
export function matchPokemonFromOcrText(
  topText: string,
  extraText = "",
): PokemonScanCandidate[] {
  const byId = new Map<number, PokemonScanCandidate>();

  function recordCandidate(pokemon: PokemonEntry, score: number, matchedBy: string) {
    const existing = byId.get(pokemon.id);
    if (!existing || score > existing.score) {
      byId.set(pokemon.id, { pokemon, score, matchedBy });
    }
  }

  const zones: Array<{ text: string; boost: number; label: string }> = [];
  if (topText.trim()) zones.push({ text: topText, boost: 30, label: "topo" });
  if (extraText.trim()) zones.push({ text: extraText, boost: 0, label: "carta" });

  // Tratamento especial para Nidoran sem símbolo ♀/♂ no OCR
  const combinedOriginal = `${topText} ${extraText}`;
  const combinedNorm = normalizeNameForMatch(combinedOriginal);
  if (/\bnidoran\b/.test(combinedNorm)) {
    const hasFemale = combinedOriginal.includes("♀");
    const hasMale = combinedOriginal.includes("♂");
    const nidoF = POKEDEX_BY_ID[29];
    const nidoM = POKEDEX_BY_ID[32];
    if (nidoF) {
      recordCandidate(nidoF, hasFemale ? 140 : hasMale ? 95 : 120, "exato (topo)");
    }
    if (nidoM) {
      recordCandidate(nidoM, hasMale ? 140 : hasFemale ? 95 : 119, "exato (topo)");
    }
  }

  // Estágio 1: correspondência exata com fronteira de palavra (mais longo tem maior pontuação)
  for (const zone of zones) {
    const zoneNorm = normalizeNameForMatch(zone.text);
    for (const item of INDEXED_POKEDEX) {
      const p = item.pokemon;
      const hasHyphenOrDot =
        p.name.includes("-") ||
        p.name.includes(".") ||
        Boolean(p.nameEn && (p.nameEn.includes("-") || p.nameEn.includes(".")));
      const matchedDirect = matchesPokemonSpeciesName(zone.text, p);
      const matchedHyphenFolded =
        !matchedDirect &&
        hasHyphenOrDot &&
        matchesPokemonSpeciesName(zoneNorm, {
          name: item.normPt,
          nameEn: item.normEn,
        });
      if (matchedDirect || matchedHyphenFolded) {
        const matchLen = Math.max(item.normPt.length, item.normEn.length);
        const score = 100 + Math.min(40, matchLen * 2) + zone.boost;
        recordCandidate(p, score, `exato (${zone.label})`);
      }
    }
  }

  // Estágio 2: correspondência fuzzy apenas em tokens limpos do cabeçalho (ou texto extra se topo vazio)
  if (byId.size === 0) {
    const fuzzySource = topText.trim() ? topText : extraText;
    const ngrams = generateFuzzyNgrams(fuzzySource);

    for (const gram of ngrams) {
      for (const item of INDEXED_POKEDEX) {
        const targets = item.normEn !== item.normPt ? [item.normPt, item.normEn] : [item.normPt];
        for (const target of targets) {
          const maxDist = allowedFuzzyDistance(target.length);
          if (Math.abs(gram.length - target.length) > maxDist) continue;
          if (target.length <= 4 && gram !== target) continue;

          const dist = levenshteinDistance(gram, target);
          if (dist <= maxDist) {
            const score = dist === 0 ? 96 : Math.max(45, 84 - dist * 18 + Math.min(8, target.length));
            recordCandidate(
              item.pokemon,
              score,
              dist === 0 ? "ocr corrigido" : `aproximado (dist ${dist})`,
            );
          }
        }
      }
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => b.score - a.score || a.pokemon.id - b.pokemon.id)
    .slice(0, 5);
}

function normalizeCollectorNumberForCompare(val: string): string {
  const clean = val.trim().toUpperCase();
  if (/^\d+$/.test(clean)) {
    return clean.replace(/^0+(?=\d)/, "");
  }
  const m = clean.match(/^([A-Z]+)(\d+)$/);
  if (m) {
    return `${m[1]}${m[2].replace(/^0+(?=\d)/, "")}`;
  }
  return clean;
}

function matchesVariantHint(card: TcgDexCardSummary, hint: string): boolean {
  const nameNorm = normalizeCardSearch(
    [card.name, card.nameEn ?? ""].join(" "),
  );
  if (hint === "ex") return /\bex\b|-ex\b/.test(nameNorm);
  if (hint === "gx") return /\bgx\b|-gx\b/.test(nameNorm);
  if (hint === "vmax") return /\bvmax\b/.test(card.searchText);
  if (hint === "vstar") return /\bvstar\b|\bv-astro\b/.test(card.searchText);
  if (hint === "rocket") return card.searchText.includes("rocket");
  if (hint === "ash") return card.searchText.includes("ash") || card.searchText.includes("satoshi");
  if (hint === "cynthia") return card.searchText.includes("cynthia") || card.searchText.includes("cintia");
  if (hint === "radiante") return card.searchText.includes("radiant");
  if (hint === "mega") return /\bm\s|\bmega\b/.test(nameNorm);
  return card.searchText.includes(hint);
}

/**
 * Ranqueia as cartas da TCGdex usando sigla da coleção, número/total e dicas do título OCR.
 */
export function rankTcgCardsForScan(
  cards: TcgDexCardSummary[],
  parsed: ParsedCardScan,
): RankedScanCard[] {
  const { bottom, variantHints } = parsed;
  const querySetCode = bottom.setCode?.trim().toUpperCase();
  const queryPromo = bottom.promoCode ? normalizeCollectorNumberForCompare(bottom.promoCode) : undefined;
  const queryNum = bottom.collectorNumber
    ? normalizeCollectorNumberForCompare(bottom.collectorNumber)
    : undefined;
  const queryTotal = bottom.totalInSet ? Number(bottom.totalInSet) : undefined;

  const ranked = cards.map((card): RankedScanCard => {
    let score = 0;
    let exactSetAndNumber = false;
    const reasons: string[] = [];

    const cardSetCode = card.setCode?.trim().toUpperCase();
    const cardLocalNorm = normalizeCollectorNumberForCompare(card.localId);

    const isPromoMatch = Boolean(queryPromo && cardLocalNorm === queryPromo);
    const isNumberMatch = Boolean(queryNum && cardLocalNorm === queryNum);
    const isTotalMatch = Boolean(
      queryTotal && card.officialCount && card.officialCount === queryTotal,
    );
    const isSetCodeMatch = Boolean(
      querySetCode &&
        ((cardSetCode && cardSetCode === querySetCode) ||
          (querySetCode === "PROMO" && card.isPromo)),
    );

    if (isPromoMatch) {
      score += 900;
      exactSetAndNumber = true;
      reasons.push(`Promo ${bottom.promoCode}`);
    } else if (isSetCodeMatch && isNumberMatch && isTotalMatch) {
      score += 1000;
      exactSetAndNumber = true;
      reasons.push(`Coleção ${querySetCode} + nº ${card.displayNumber}`);
    } else if (isSetCodeMatch && isNumberMatch) {
      score += 850;
      exactSetAndNumber = true;
      reasons.push(`Coleção ${querySetCode} + nº ${card.localId}`);
    } else if (isNumberMatch && isTotalMatch) {
      score += 700;
      reasons.push(`Número ${bottom.collectorNumber}/${bottom.totalInSet}`);
    } else if (isNumberMatch) {
      score += 320;
      reasons.push(`Número ${card.localId}`);
    } else if (isSetCodeMatch) {
      score += 240;
      reasons.push(`Coleção ${querySetCode}`);
    }

    for (const hint of variantHints) {
      if (matchesVariantHint(card, hint)) {
        score += 150;
        reasons.push(`Variante ${hint}`);
      }
    }

    if (bottom.isPromo && card.isPromo) {
      score += 120;
      reasons.push("Promo");
    }

    if (card.hasKnownScan) score += 40;
    if (bottom.detectedLanguage === "en") {
      if (card.lang === "en") score += 25;
    } else if (card.hasPtImage) {
      score += 25;
    }

    return { card, score, exactSetAndNumber, reasons };
  });

  return ranked.sort((a, b) => b.score - a.score);
}

/**
 * Converte a área da moldura na tela (object-fit: cover) para pixels reais do stream de vídeo.
 */
export function computeCoverCropRect(
  videoWidth: number,
  videoHeight: number,
  videoRect: RectLike,
  guideRect: RectLike,
): CoverCropRect {
  if (
    videoWidth <= 0 ||
    videoHeight <= 0 ||
    videoRect.width <= 0 ||
    videoRect.height <= 0
  ) {
    return {
      x: 0,
      y: 0,
      width: Math.max(1, videoWidth),
      height: Math.max(1, videoHeight),
    };
  }

  const scale = Math.max(
    videoRect.width / videoWidth,
    videoRect.height / videoHeight,
  );
  const renderedWidth = videoWidth * scale;
  const renderedHeight = videoHeight * scale;
  const offsetX = (videoRect.width - renderedWidth) / 2;
  const offsetY = (videoRect.height - renderedHeight) / 2;

  const contentLeft = videoRect.left + offsetX;
  const contentTop = videoRect.top + offsetY;

  const rawX = Math.round((guideRect.left - contentLeft) / scale);
  const rawY = Math.round((guideRect.top - contentTop) / scale);
  const rawW = Math.round(guideRect.width / scale);
  const rawH = Math.round(guideRect.height / scale);

  const x = Math.max(0, Math.min(videoWidth - 1, rawX));
  const y = Math.max(0, Math.min(videoHeight - 1, rawY));
  const width = Math.max(1, Math.min(videoWidth - x, rawW));
  const height = Math.max(1, Math.min(videoHeight - y, rawH));

  return { x, y, width, height };
}

// ---------- Runtime de Canvas & Worker Tesseract.js (apenas no navegador) ----------

let workerPromise: Promise<Tesseract.Worker> | null = null;
let progressListener: ((stage: string, pct?: number) => void) | null = null;

function resolveLocalOcrAssetUrl(relativePath: string): string {
  const baseHref =
    typeof window !== "undefined" && window.location?.href
      ? window.location.href
      : "http://localhost/";
  return new URL(relativePath, baseHref).href;
}

async function loadTesseractModule() {
  const mod = await import("tesseract.js");
  const resolved = (mod as unknown as { default?: typeof Tesseract }).default ?? mod;
  return resolved;
}

function supportsWasmSimd(): boolean {
  try {
    return (
      typeof WebAssembly === "object" &&
      typeof WebAssembly.validate === "function" &&
      WebAssembly.validate(
        new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]),
      )
    );
  } catch {
    return false;
  }
}

export async function warmUpOcrWorker(): Promise<Tesseract.Worker> {
  if (workerPromise) return workerPromise;

  workerPromise = (async () => {
    try {
      const tess = await loadTesseractModule();
      const oem = tess.OEM?.LSTM_ONLY ?? 1;
      const coreFile = supportsWasmSimd()
        ? "./ocr/tesseract-core-simd-lstm.wasm.js"
        : "./ocr/tesseract-core-lstm.wasm.js";
      const worker = await tess.createWorker("por", oem, {
        workerPath: resolveLocalOcrAssetUrl("./ocr/worker.min.js"),
        corePath: resolveLocalOcrAssetUrl(coreFile),
        langPath: resolveLocalOcrAssetUrl("./ocr/lang/"),
        workerBlobURL: false,
        gzip: false,
        logger: (msg) => {
          if (!progressListener) return;
          if (msg.status === "loading language traineddata" || msg.status === "loading tesseract core") {
            progressListener("Preparando motor OCR local...", msg.progress);
          } else if (msg.status === "recognizing text") {
            progressListener("Lendo texto da carta...", msg.progress);
          }
        },
      });
      return worker;
    } catch (err) {
      workerPromise = null;
      throw err;
    }
  })();

  return workerPromise;
}

export async function disposeOcrWorker(): Promise<void> {
  if (!workerPromise) return;
  const current = workerPromise;
  workerPromise = null;
  progressListener = null;
  try {
    const w = await current;
    await w.terminate();
  } catch {
    // ignore cleanup errors
  }
}

function applyContrastAndAutoInvert(canvas: HTMLCanvasElement, allowInvert: boolean): HTMLCanvasElement {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;
  const totalPixels = canvas.width * canvas.height;
  if (totalPixels === 0) return canvas;

  const grays = new Uint8Array(totalPixels);
  const hist = new Uint32Array(256);
  let sum = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    grays[p] = lum;
    hist[lum]++;
    sum += lum;
  }

  const lowCut = Math.max(1, Math.floor(totalPixels * 0.002));
  const highCut = Math.min(totalPixels - 1, Math.ceil(totalPixels * 0.998));
  let acc = 0;
  let minLum = 0;
  let maxLum = 255;

  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= lowCut) {
      minLum = b;
      break;
    }
  }
  acc = totalPixels;
  for (let b = 255; b >= 0; b--) {
    acc -= hist[b];
    if (acc <= highCut) {
      maxLum = b;
      break;
    }
  }

  const meanLum = sum / totalPixels;
  const shouldInvert = allowInvert && meanLum < 115;
  const rawRange = maxLum - minLum;

  if (rawRange < 16) {
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const val = shouldInvert ? 255 - grays[p] : grays[p];
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
      data[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    let val = Math.round(((grays[p] - minLum) / rawRange) * 255);
    if (val < 0) val = 0;
    if (val > 255) val = 255;
    if (shouldInvert) val = 255 - val;
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function hasReadableCanvasContent(canvas: HTMLCanvasElement): boolean {
  if (canvas.width < 2 || canvas.height < 2) return false;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  try {
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const totalPixels = canvas.width * canvas.height;
    const step = Math.max(1, Math.floor(totalPixels / 600));
    let minLum = 255;
    let maxLum = 0;
    let hasOpaque = false;

    for (let p = 0; p < totalPixels; p += step) {
      const idx = p * 4;
      const alpha = data[idx + 3];
      if (alpha > 0) hasOpaque = true;
      const lum = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
      if (hasOpaque && maxLum - minLum >= 6) return true;
    }

    return hasOpaque && maxLum - minLum >= 6;
  } catch {
    return false;
  }
}

export function preprocessRoiCanvas(
  source: HTMLCanvasElement,
  roi: { x: number; y: number; w: number; h: number },
  targetHeight = 220,
): HTMLCanvasElement {
  const sx = Math.max(0, Math.round(source.width * roi.x));
  const sy = Math.max(0, Math.round(source.height * roi.y));
  const sw = Math.max(1, Math.min(source.width - sx, Math.round(source.width * roi.w)));
  const sh = Math.max(1, Math.min(source.height - sy, Math.round(source.height * roi.h)));

  const desiredH = Math.min(300, Math.max(180, targetHeight));
  const scaleByH = desiredH / sh;
  const maxW = 1400;
  const destW = Math.max(1, Math.min(maxW, Math.round(sw * scaleByH)));
  const destH = Math.max(1, Math.round(sh * (destW / sw)));

  const out = document.createElement("canvas");
  out.width = destW;
  out.height = destH;
  const ctx = out.getContext("2d", { willReadFrequently: true });
  if (!ctx) return out;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, destW, destH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, destW, destH);

  return applyContrastAndAutoInvert(out, true);
}

function buildFallbackFullCanvas(source: HTMLCanvasElement, maxWidth = 960): HTMLCanvasElement {
  const scale = source.width > maxWidth ? maxWidth / source.width : 1;
  const destW = Math.max(1, Math.round(source.width * scale));
  const destH = Math.max(1, Math.round(source.height * scale));
  const out = document.createElement("canvas");
  out.width = destW;
  out.height = destH;
  const ctx = out.getContext("2d", { willReadFrequently: true });
  if (ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, destW, destH);
    ctx.drawImage(source, 0, 0, destW, destH);
    applyContrastAndAutoInvert(out, false);
  }
  return out;
}

export async function recognizeCardCanvas(
  sourceCanvas: HTMLCanvasElement,
  opts?: { rawFile?: Blob | File; onProgress?: (stage: string, pct?: number) => void },
): Promise<ParsedCardScan> {
  progressListener = opts?.onProgress ?? null;
  const imageSize = `${sourceCanvas.width}×${sourceCanvas.height}`;
  try {
    opts?.onProgress?.("Iniciando OCR local...", 0.05);
    const [tess, worker] = await Promise.all([loadTesseractModule(), warmUpOcrWorker()]);
    const PSM = tess.PSM;

    let topText = "";
    let bottomText = "";
    let bottom: ParsedBottomMeta = { isPromo: false, rawText: "" };
    let candidates: PokemonScanCandidate[] = [];
    let fullText = "";

    const canvasReadable = hasReadableCanvasContent(sourceCanvas);

    if (canvasReadable) {
      opts?.onProgress?.("Lendo nome do Pokémon...", 0.25);
      const topCanvas = preprocessRoiCanvas(sourceCanvas, {
        x: 0.03,
        y: 0.02,
        w: 0.85,
        h: 0.18,
      });
      // Sempre zera tessedit_char_whitelist para preservar acentos em pt-BR
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
        tessedit_char_whitelist: "",
      });
      const topRes = await worker.recognize(topCanvas.toDataURL("image/png"));
      topText = (topRes.data?.text ?? "").trim();

      opts?.onProgress?.("Lendo coleção e número...", 0.6);
      const bottomCanvas = preprocessRoiCanvas(sourceCanvas, {
        x: 0.0,
        y: 0.85,
        w: 1.0,
        h: 0.14,
      });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
        tessedit_char_whitelist:
          "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/.- ",
      });
      const bottomRes = await worker.recognize(bottomCanvas.toDataURL("image/png"));
      bottomText = (bottomRes.data?.text ?? "").trim();

      bottom = parseBottomCardMetadata(bottomText, topText);
      candidates = matchPokemonFromOcrText(topText, bottomText);
      fullText = `${topText}\n${bottomText}`.trim();

      // Fallback para fotos não enquadradas (ex.: galeria com mesa/bordas grandes ao redor)
      if (candidates.length === 0 && !bottom.setCode && !bottom.collectorNumber) {
        opts?.onProgress?.("Reanalisando foto completa...", 0.8);
        const fullCanvas = buildFallbackFullCanvas(sourceCanvas);
        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SPARSE_TEXT,
          tessedit_char_whitelist: "",
        });
        const fullRes = await worker.recognize(fullCanvas.toDataURL("image/png"));
        const wholeText = (fullRes.data?.text ?? "").trim();
        if (wholeText) {
          fullText = `${fullText}\n${wholeText}`.trim();
          topText = topText || wholeText;
          bottomText = bottomText || wholeText;
          bottom = parseBottomCardMetadata(wholeText, wholeText);
          candidates = matchPokemonFromOcrText(wholeText, wholeText);
        }
      }
    }

    // Fallback direto via Blob/File quando leitura de pixels do canvas não estiver disponível
    if ((!canvasReadable || (!topText && !bottomText)) && opts?.rawFile) {
      opts?.onProgress?.("Analisando arquivo da carta...", 0.78);
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        tessedit_char_whitelist: "",
      });
      const directRes = await worker.recognize(opts.rawFile);
      const wholeText = (directRes.data?.text ?? "").trim();
      if (wholeText) {
        fullText = fullText ? `${fullText}\n${wholeText}` : wholeText;
        topText = topText || wholeText;
        bottomText = bottomText || wholeText;
        bottom = parseBottomCardMetadata(wholeText, wholeText);
        candidates = matchPokemonFromOcrText(wholeText, wholeText);
      }
    }

    return {
      topText,
      bottomText,
      fullText,
      bottom,
      variantHints: extractVariantHints(`${topText} ${fullText}`),
      candidates,
      imageSize,
    };
  } finally {
    progressListener = null;
  }
}

export async function identifyScannedCard(
  sourceCanvas: HTMLCanvasElement,
  opts?: { rawFile?: Blob | File; onProgress?: (stage: string, pct?: number) => void },
): Promise<ScanIdentificationResult> {
  const parsed = await recognizeCardCanvas(sourceCanvas, opts);

  opts?.onProgress?.("Buscando carta na TCGdex...", 0.9);
  const preferLang: "pt" | "en" = parsed.bottom.detectedLanguage === "en" ? "en" : "pt";

  let directLookup: DirectCardLookupResult | null = null;
  const directSetCode = parsed.bottom.setCode ?? "";
  const directNum = parsed.bottom.promoCode ?? parsed.bottom.collectorNumber ?? "";

  if ((directSetCode && directNum) || parsed.bottom.promoCode) {
    directLookup = await fetchTcgCardBySetAndNumber(directSetCode, directNum, preferLang).catch(
      () => null,
    );
  }

  let candidates = [...parsed.candidates];
  if (directLookup) {
    const directDexId = directLookup.dexIds.find((id) => Boolean(POKEDEX_BY_ID[id]));
    let directPokemon = directDexId ? POKEDEX_BY_ID[directDexId] : undefined;
    if (!directPokemon) {
      const fromDetailName = matchPokemonFromOcrText(directLookup.detail.name);
      directPokemon = fromDetailName[0]?.pokemon;
    }

    if (directPokemon) {
      const existingIdx = candidates.findIndex((c) => c.pokemon.id === directPokemon!.id);
      if (existingIdx === -1) {
        candidates.unshift({
          pokemon: directPokemon,
          score: 155,
          matchedBy: "coleção + número (TCGdex)",
        });
      } else if (existingIdx > 0 && candidates[0].score < 120) {
        const [item] = candidates.splice(existingIdx, 1);
        candidates.unshift({ ...item, score: 155, matchedBy: "coleção + número (TCGdex)" });
      }
      candidates = candidates.slice(0, 5);
    }
  }

  const finalParsed: ParsedCardScan = {
    ...parsed,
    candidates,
  };

  const selectedPokemon = candidates[0]?.pokemon ?? null;
  let rankedCards: RankedScanCard[] = [];
  let tcgdexError = false;

  if (selectedPokemon) {
    try {
      const searchResult = await searchTcgCardsForPokemon(selectedPokemon, "all");
      const allCards = [...searchResult.cards];
      if (
        directLookup &&
        matchesPokemonSpeciesName(directLookup.summary.name, selectedPokemon) &&
        !allCards.some((c) => c.id === directLookup!.summary.id)
      ) {
        allCards.unshift(directLookup.summary);
      }
      rankedCards = rankTcgCardsForScan(allCards, finalParsed);

      if (directLookup) {
        const directIdx = rankedCards.findIndex((r) => r.card.id === directLookup!.summary.id);
        if (directIdx > 0) {
          const [item] = rankedCards.splice(directIdx, 1);
          rankedCards.unshift({
            ...item,
            score: Math.max(item.score, 1050),
            exactSetAndNumber: true,
          });
        }
      }
    } catch {
      tcgdexError = true;
      if (directLookup && matchesPokemonSpeciesName(directLookup.summary.name, selectedPokemon)) {
        rankedCards = [
          {
            card: directLookup.summary,
            score: 1050,
            exactSetAndNumber: true,
            reasons: ["Busca direta na TCGdex"],
          },
        ];
      }
    }
  }

  const topRanked = rankedCards[0]?.card ?? null;
  let topCardDetail: TcgDexCardDetail | null = null;
  let topCardRarity = "";
  let topCardSetName = "";

  if (topRanked) {
    topCardSetName = formatSelectedSetName(
      topRanked.setName,
      topRanked.displayNumber,
      topRanked.setCode,
    );
    topCardDetail =
      directLookup && directLookup.summary.id === topRanked.id
        ? directLookup.detail
        : await fetchTcgCardDetail(topRanked.id, topRanked.lang).catch(() => null);

    if (topCardDetail) {
      if (
        topCardDetail.set?.name &&
        (topRanked.lang === "pt" || topRanked.setName === topRanked.setId)
      ) {
        topCardSetName = formatSelectedSetName(
          topCardDetail.set.name,
          topRanked.displayNumber,
          topRanked.setCode,
        );
      }
      topCardRarity = mapTcgDexRarity(topCardDetail.rarity);
    }
  }

  return {
    parsed: finalParsed,
    selectedPokemon,
    rankedCards,
    topCardDetail,
    topCardRarity,
    topCardSetName,
    tcgdexError,
  };
}
