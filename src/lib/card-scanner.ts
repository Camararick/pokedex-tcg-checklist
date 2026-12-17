import type Tesseract from "tesseract.js";
import { POKEDEX, POKEDEX_BY_ID, type PokemonEntry } from "@/data/pokedex";
import {
  recognizeCardWithFreeGemini,
  type GeminiCardExtraction,
} from "@/lib/gemini-card-vision";
import {
  isNativeMlKitAvailable,
  runNativeMlKitOcr,
  type NativeOcrLine,
} from "@/lib/native-ocr";
import {
  fetchTcgCardByNumberAndTotal,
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

export type ScanOcrEngine = "mlkit" | "tesseract" | "gemini-free";

export interface ParsedCardScan {
  topText: string;
  bottomText: string;
  fullText: string;
  bottom: ParsedBottomMeta;
  variantHints: string[];
  candidates: PokemonScanCandidate[];
  imageSize?: string;
  ocrEngine?: ScanOcrEngine;
  ocrEngineLabel?: string;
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

export type RoiPreprocessMode =
  | "contrast"
  | "inverted"
  | "adaptive"
  | "yellow-outline"
  | "dark-ink"
  | "white-ink";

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

const EXACT_SPECIES_WORDS = new Set<string>();
for (const item of INDEXED_POKEDEX) {
  for (const w of [...item.tokensPt, ...item.tokensEn]) {
    EXACT_SPECIES_WORDS.add(w);
  }
}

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
  "SEU",
  "SUA",
  "DOS",
  "DAS",
  "COM",
  "QUE",
  "NAO",
  "UMA",
  "UNS",
  "SEM",
  "SER",
  "TER",
  "VAI",
  "FOI",
  "SAO",
  "THE",
  "AND",
  "FOR",
  "ARE",
  "YOU",
  "NOT",
  "ALL",
  "WHO",
]);

// Códigos oficiais que também são palavras comuns em prosa (ex.: "por" em PT)
const CASE_SENSITIVE_AMBIGUOUS_CODES = new Set([
  "POR",
  "PAR",
  "CRE",
  "BUS",
  "PRE",
  "CRI",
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
  "ext",
  "gx",
  "v",
  "vmax",
  "vstar",
  "vastro",
  "vuniao",
  "vunion",
  "mega",
  "m",
  "tera",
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
  "regra",
  "forma",
  "megaevoluida",
  "evolution",
]);

const PROMO_PREFIX_TO_SET_CODE: Array<[RegExp, string]> = [
  [/^SWSH\d{1,3}$/i, "SWSHP"],
  [/^SM\d{1,3}$/i, "SMP"],
  [/^XY\d{1,3}$/i, "XYP"],
  [/^BW\d{1,3}$/i, "BWP"],
  [/^HGSS\d{1,3}$/i, "HGSSP"],
  [/^DP\d{1,3}$/i, "DPP"],
];

const THREE_LETTER_SET_CODES = Array.from(KNOWN_SET_CODES).filter(
  (c) => /^[A-Z0-9]{3}$/.test(c),
);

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

function tryRecoverFuzzySetCode(
  rawTokensOrig: string[],
  hasCollectorFraction: boolean,
): string | undefined {
  const matches = new Set<string>();

  for (const orig of rawTokensOrig) {
    const cleanOrig = orig.replace(/[^A-Za-z0-9]/g, "");
    const tok = cleanOrig.toUpperCase();
    if (tok.length !== 3) continue;
    if (NOISE_SET_TOKENS.has(tok) || CASE_SENSITIVE_AMBIGUOUS_CODES.has(tok)) continue;

    // Quando o token veio todo em minúsculas na prosa ("seu", "que"), ignora no fallback
    if (cleanOrig === cleanOrig.toLowerCase() && /[a-z]{3}/.test(cleanOrig)) continue;

    const letterVariants = new Set<string>([
      tok,
      tok.replace(/0/g, "O").replace(/1/g, "I").replace(/6/g, "G").replace(/8/g, "B"),
    ]);

    for (const variant of letterVariants) {
      if (KNOWN_SET_CODES.has(variant)) {
        matches.add(variant);
        continue;
      }
      if (!hasCollectorFraction) continue;
      for (const known of THREE_LETTER_SET_CODES) {
        if (CASE_SENSITIVE_AMBIGUOUS_CODES.has(known)) continue;
        if (levenshteinDistance(variant, known) === 1) {
          matches.add(known);
        }
      }
    }
  }

  return matches.size === 1 ? Array.from(matches)[0] : undefined;
}

/**
 * Interpreta o texto do rodapé (sigla da coleção, número/total, promo e idioma).
 */
export function parseBottomCardMetadata(rawText: string, topText = ""): ParsedBottomMeta {
  const cleanRaw = rawText.replace(/\s+/g, " ").trim();
  const origTokens = cleanRaw
    .replace(/[^A-Za-z0-9/.-]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const upperRaw = cleanRaw.toUpperCase();
  const rawTokens = origTokens.map((t) => t.toUpperCase());

  let setCode: string | undefined;
  let collectorNumber: string | undefined;
  let totalInSet: string | undefined;
  let promoCode: string | undefined;
  let isPromo = false;
  let gluedBadgeLang: "pt-BR" | "en" | undefined;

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

  // 2. Detectar sigla oficial exata da coleção no rodapé (ex.: DLR, SVI, SVP, MEP, BRS, TWM, MEG)
  if (!setCode) {
    for (let i = 0; i < rawTokens.length; i++) {
      const orig = origTokens[i].replace(/[^A-Za-z0-9]/g, "");
      const tok = orig.toUpperCase();
      if (!tok || NOISE_SET_TOKENS.has(tok)) continue;

      const gluedMatch = tok.match(/^([A-Z0-9]{3})(PT|EN)$/);
      if (gluedMatch && KNOWN_SET_CODES.has(gluedMatch[1])) {
        setCode = gluedMatch[1];
        gluedBadgeLang = gluedMatch[2] === "PT" ? "pt-BR" : "en";
        if (setCode === "SVP" || setCode === "MEP" || setCode === "SMP" || setCode === "XYP" || setCode === "BWP") {
          isPromo = true;
        }
        break;
      }

      if (KNOWN_SET_CODES.has(tok)) {
        // Evita falso positivo de palavras como "por" minúsculas no texto de ataque
        if (CASE_SENSITIVE_AMBIGUOUS_CODES.has(tok) && orig !== tok) {
          continue;
        }
        setCode = tok;
        if (
          tok === "SVP" ||
          tok === "MEP" ||
          tok === "SMP" ||
          tok === "SWSHP" ||
          tok === "XYP" ||
          tok === "BWP" ||
          tok === "PROMO"
        ) {
          isPromo = true;
        }
        break;
      }
    }
  }

  // 3. Detectar fração subset (ex.: TG05/TG30, GG12/GG70, SV041/SV122, RC12/RC32)
  if (!collectorNumber) {
    const subsetMatch = upperRaw.match(
      /(?:^|[\s.,])((?:TG|GG|SV|RC|SH)[0-9OQLI|S]{1,3})\s*\/\s*((?:TG|GG|SV|RC|SH)[0-9OQLI|S]{1,3})(?![0-9])/i,
    );
    if (subsetMatch) {
      collectorNumber = fixOcrPrefixDigits(subsetMatch[1]);
      totalInSet = fixOcrPrefixDigits(subsetMatch[2]);
    }
  }

  // 4. Detectar fração numérica tradicional (com tolerância a ruído OCR nas bordas, ex.: 200/167A, DEER003/132/, 130/1670 onde ★ vira 0)
  if (!collectorNumber) {
    const regexes = [
      /(?:^|[^A-Za-z0-9/])([0-9OQIL|S]{1,3})\s*\/\s*([0-9OQIL|S]{2,3})(?![0-9])/gi,
      /(\d{1,3})\s*\/\s*(\d{2,3})(?![0-9])/g,
      /(\d{1,3})\s*\/\s*([1-3]\d{2})[08*★](?![0-9])/g,
    ];
    for (let rIdx = 0; rIdx < regexes.length; rIdx++) {
      const rx = regexes[rIdx];
      for (const match of upperRaw.matchAll(rx)) {
        const leftFixed = fixOcrDigits(match[1]);
        const rightFixed = fixOcrDigits(match[2]);
        if (!/^\d{1,3}$/.test(leftFixed) || !/^\d{2,3}$/.test(rightFixed)) continue;
        // Evita falso positivo em anos 2000..2039 caso caia no terceiro padrão (ex.: 12/2020)
        if (rIdx === 2 && /^20[0-3]$/.test(rightFixed)) continue;
        const numVal = Number(leftFixed);
        const totalVal = Number(rightFixed);
        if (
          numVal >= 1 &&
          numVal <= 400 &&
          totalVal >= 10 &&
          totalVal <= 400 &&
          numVal <= totalVal + 130
        ) {
          collectorNumber = leftFixed;
          totalInSet = rightFixed;
          break;
        }
      }
      if (collectorNumber) break;
    }
  }

  // 5. Fallback para promo moderna sem barra (ex.: "H SVP PT 205 ©2025", "I MEP PT 012")
  const hasPromoIndicator = isPromo || /\b(PROMO|SVP|MEP)\b/.test(upperRaw);
  if (hasPromoIndicator) {
    isPromo = true;
  }

  if (!collectorNumber && hasPromoIndicator) {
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

  // 6. Recuperação aproximada de sigla (distância 1, ex.: TWN -> TWM, ME6 -> MEG, SV1 -> SVI)
  if (!setCode) {
    setCode = tryRecoverFuzzySetCode(origTokens, Boolean(collectorNumber && totalInSet));
    if (
      setCode === "SVP" ||
      setCode === "MEP" ||
      setCode === "SMP" ||
      setCode === "SWSHP" ||
      setCode === "XYP" ||
      setCode === "BWP"
    ) {
      isPromo = true;
    }
  }

  const detectedLanguage = detectLanguageFromTexts(cleanRaw, topText) ?? gluedBadgeLang;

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
 * Remove frases de pré-evolução ("Evolui de Drakloak", "Evolves from Ivysaur") para não confundir
 * cartas de Estágio 1 / Estágio 2 / Mega com a forma anterior impressa logo abaixo do nome.
 */
export function stripEvolutionSourceClauses(text: string): string {
  if (!text) return "";
  return text
    .replace(
      /(?:^|[\s()[\].,|/-])(?:[a-z]{0,2})?(?:evolu[i1l!]?\s*de|evolu[i1l]de|broluide|evolves\s+from)\b[!.:;\s-]*[a-z0-9'’-]+(?:\s+(?:da|do|de|of|team|equipe)\s+[a-z0-9'’-]+)?/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Limpa artefatos comuns de OCR em cartas EX/Mega sem quebrar nomes reais (ex.: Calyrex, Meganium, Yanmega).
 */
export function sanitizeOcrTitleForMatching(text: string): string {
  if (!text) return "";
  let out = text
    .replace(/[“”«»<>[\]{}|]/g, " ")
    .replace(/(^|\s)(?:&X|\(?EX[T]?)(?=\s|$|[.,;!?0-9])/gi, "$1ex")
    .replace(/([A-Za-zÀ-ÿ])(?:&X|&x|\(EX|\(ex|EX|EXT|GX)(?=[\s.,;!?0-9]|$)/g, (full, prev, offset, str) => {
      const sliceStart = Math.max(0, offset - 24);
      const wordMatch = str.slice(sliceStart, offset + full.length).match(/[A-Za-zÀ-ÿ&()]+$/);
      const cleanWord = (wordMatch?.[0] ?? "").toLowerCase().replace(/[^a-zà-ÿ]/g, "");
      if (EXACT_SPECIES_WORDS.has(cleanWord)) return full;
      const sep = full.slice(1).toUpperCase().startsWith("GX") ? " gx" : " ex";
      return `${prev}${sep}`;
    })
    .replace(/([a-zà-ÿ]{4,})ex(?=[\s.,;!?0-9]|$)/gi, (full, stem) => {
      if (EXACT_SPECIES_WORDS.has(full.toLowerCase())) return full;
      return `${stem} ex`;
    })
    .replace(/\bM(?:egal|ega)([A-ZÀ-Ý][a-zà-ÿ]{2,})/g, (full, rest) => {
      if (EXACT_SPECIES_WORDS.has(full.toLowerCase())) return full;
      return `Mega ${rest}`;
    })
    .replace(/\bM([A-ZÀ-Ý][a-zà-ÿ]{3,})/g, (full, rest) => {
      if (EXACT_SPECIES_WORDS.has(full.toLowerCase())) return full;
      return `Mega ${rest}`;
    });

  out = out.replace(/\s+/g, " ").trim();
  return out;
}

/**
 * Extrai pistas de mecânica/variante no cabeçalho para desempatar cartas com mesmo Pokémon.
 */
export function extractVariantHints(topText: string): string[] {
  const expanded = `${topText} ${sanitizeOcrTitleForMatching(topText)}`;
  const norm = normalizeNameForMatch(expanded);
  if (!norm) return [];

  const hints = new Set<string>();
  if (/\b(ex|ext)\b|&x|\(ex/i.test(expanded)) hints.add("ex");
  if (/\bgx\b/.test(norm)) hints.add("gx");
  if (/\bvmax\b/.test(norm)) hints.add("vmax");
  if (/\bvstar\b|\bv astro\b/.test(norm)) hints.add("vstar");
  if (/\bmega\b|\bmegaevolu|\bm [a-z]{3,}/.test(norm)) hints.add("mega");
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
  if (/i/.test(token)) {
    variants.add(token.replace(/i/g, "l"));
  }
  if (token.length >= 7 && token.startsWith("o")) {
    variants.add(`d${token.slice(1)}`);
  }
  return Array.from(variants);
}

function generateFuzzyNgrams(text: string): string[] {
  const expanded = `${text} ${sanitizeOcrTitleForMatching(text)}`;
  const candidates = new Set<string>();

  for (const variantText of [text, sanitizeOcrTitleForMatching(text), expanded]) {
    const norm = normalizeNameForMatch(variantText);
    const allTokens = norm.split(/\s+/).filter(Boolean);

    // 1. N-gramas padrão (tokens >= 2 chars e fora da lista de parada)
    const cleaned = allTokens.filter(
      (t) => !HEADER_STOP_TOKENS.has(t) && !/^\d+$/.test(t) && t.length >= 2,
    );
    for (let i = 0; i < cleaned.length; i++) {
      for (let len = 1; len <= 3 && i + len <= cleaned.length; len++) {
        const slice = cleaned.slice(i, i + len);
        candidates.add(slice.join(" "));
        if (slice.length === 1) {
          for (const v of buildOcrWordVariants(slice[0])) {
            candidates.add(v);
          }
        } else {
          candidates.add(
            slice.map((w) => w.replace(/0/g, "o").replace(/[1|]/g, "i")).join(" "),
          );
          candidates.add(
            slice.map((w) => w.replace(/0/g, "o").replace(/[1|]/g, "l")).join(" "),
          );
        }
      }
    }

    // 2. Junção de sílabas quebradas pelo OCR em fontes grandes/estilizadas (ex.: "D ragapu It" -> "dragapult")
    const fragTokens = allTokens.filter(
      (t) => !HEADER_STOP_TOKENS.has(t) && !/^\d+$/.test(t) && /^[a-z01|]+$/.test(t),
    );
    for (let i = 0; i < fragTokens.length; i++) {
      for (let len = 2; len <= 4 && i + len <= fragTokens.length; len++) {
        const slice = fragTokens.slice(i, i + len);
        const collapsed = slice.join("");
        if (collapsed.length >= 5 && collapsed.length <= 20) {
          candidates.add(collapsed);
          for (const v of buildOcrWordVariants(collapsed)) {
            candidates.add(v);
          }
        }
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
 * Identifica candidatos de Pokémon da Pokédex (pt-BR e EN) a partir do texto OCR,
 * mapeando cartas Mega/EX/GX/V para a espécie normal correspondente.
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

  const cleanTop = stripEvolutionSourceClauses(topText);
  const cleanExtra = stripEvolutionSourceClauses(extraText);

  const zones: Array<{ text: string; boost: number; label: string; isTop: boolean }> = [];
  if (cleanTop.trim()) {
    zones.push({ text: cleanTop, boost: 45, label: "topo", isTop: true });
    const sanitizedTop = sanitizeOcrTitleForMatching(cleanTop);
    if (sanitizedTop && sanitizedTop !== cleanTop) {
      zones.push({ text: sanitizedTop, boost: 42, label: "topo", isTop: true });
    }
  }
  if (cleanExtra.trim()) {
    zones.push({ text: cleanExtra, boost: 0, label: "carta", isTop: false });
    const sanitizedExtra = sanitizeOcrTitleForMatching(cleanExtra);
    if (sanitizedExtra && sanitizedExtra !== cleanExtra) {
      zones.push({ text: sanitizedExtra, boost: 0, label: "carta", isTop: false });
    }
  }

  // Tratamento especial para Nidoran sem símbolo ♀/♂ no OCR
  const combinedOriginal = `${cleanTop} ${cleanExtra}`;
  const combinedNorm = normalizeNameForMatch(combinedOriginal);
  if (/\bnidoran\b/.test(combinedNorm)) {
    const hasFemale = combinedOriginal.includes("♀");
    const hasMale = combinedOriginal.includes("♂");
    const nidoF = POKEDEX_BY_ID[29];
    const nidoM = POKEDEX_BY_ID[32];
    if (nidoF) {
      recordCandidate(nidoF, hasFemale ? 155 : hasMale ? 105 : 135, "exato (topo)");
    }
    if (nidoM) {
      recordCandidate(nidoM, hasMale ? 155 : hasFemale ? 105 : 134, "exato (topo)");
    }
  }

  let hasTopExactMatch = false;

  // Estágio 1: correspondência exata com fronteira de palavra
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
        const baseScore = zone.isTop ? 105 : 90;
        const score = baseScore + Math.min(35, matchLen * 2) + zone.boost;
        recordCandidate(p, score, `exato (${zone.label})`);
        if (zone.isTop) hasTopExactMatch = true;
      }
    }
  }

  // Estágio 2: se o topo não deu exato (ex.: fonte estilizada de Dragapult ex quebrada em "D ragapu It" ou "<QDragapultOA"),
  // roda busca fuzzy e contenção de token no título mesmo que extraText tenha citado outro Pokémon no corpo.
  if (!hasTopExactMatch) {
    const fuzzySource = cleanTop.trim() ? cleanTop : cleanExtra;
    const isFromTop = Boolean(cleanTop.trim());
    const ngrams = generateFuzzyNgrams(fuzzySource);

    for (const gram of ngrams) {
      const cleanTokenOnly = /^[a-z0-9]+$/.test(gram) ? gram : "";
      for (const item of INDEXED_POKEDEX) {
        const targets = item.normEn !== item.normPt ? [item.normPt, item.normEn] : [item.normPt];
        for (const target of targets) {
          // Subcadeia exata dentro de token com ruído nas bordas (ex.: "qdragapultoa" contém "dragapult")
          if (
            cleanTokenOnly &&
            target.length >= 5 &&
            !EXACT_SPECIES_WORDS.has(cleanTokenOnly) &&
            cleanTokenOnly.length > target.length &&
            cleanTokenOnly.length <= target.length + 7
          ) {
            const idx = cleanTokenOnly.indexOf(target);
            if (idx !== -1) {
              const trailing = cleanTokenOnly.length - (idx + target.length);
              if (idx <= 3 && trailing <= 4) {
                recordCandidate(
                  item.pokemon,
                  isFromTop ? 128 : 98,
                  "ocr contido",
                );
                continue;
              }
            }
          }

          const maxDist = allowedFuzzyDistance(target.length);
          if (Math.abs(gram.length - target.length) > maxDist) continue;
          if (target.length <= 4 && gram !== target) continue;

          const dist = levenshteinDistance(gram, target);
          if (dist <= maxDist) {
            const topBonus = isFromTop ? 30 : 0;
            const score =
              dist === 0
                ? 105 + topBonus
                : Math.max(55, 92 - dist * 16 + Math.min(8, target.length) + topBonus);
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

/**
 * Organiza linhas detectadas pelo Google ML Kit por regiões da carta (cabeçalho, sub-banner Mega e rodapé).
 */
export function partitionOcrLinesByCardZones(lines: NativeOcrLine[]): {
  topText: string;
  megaBannerText: string;
  bottomText: string;
  extraText: string;
} {
  const topLines: NativeOcrLine[] = [];
  const megaLines: NativeOcrLine[] = [];
  const bottomLines: NativeOcrLine[] = [];
  const extraLines: NativeOcrLine[] = [];

  for (const line of lines) {
    const text = line.text?.trim();
    if (!text) continue;
    const centerY = line.top + line.height / 2;
    const norm = normalizeNameForMatch(text);

    if (line.top >= 0.78 || centerY >= 0.84) {
      bottomLines.push(line);
      continue;
    }

    if (/^(?:evolui\s+de|evolves\s+from)\b/.test(norm)) {
      continue;
    }

    if (
      centerY <= 0.23 &&
      /\b(megaevolu|mega\s+evolution)/.test(norm) &&
      !norm.startsWith("regra")
    ) {
      megaLines.push(line);
      continue;
    }

    if (line.top <= 0.14 && centerY <= 0.16 && line.left >= 0.05 && line.left <= 0.86) {
      topLines.push(line);
      continue;
    }

    extraLines.push(line);
  }

  topLines.sort((a, b) => a.top - b.top || a.left - b.left);
  megaLines.sort((a, b) => a.top - b.top || a.left - b.left);
  // Prioriza o canto inferior esquerdo ([SET PT] 130/167) antes da caixa "Regra dos Pokémon ex"
  bottomLines.sort((a, b) => {
    const aCenterX = a.left + a.width / 2;
    const bCenterX = b.left + b.width / 2;
    const aRule = /^regra\b|^pokemon ex rule/i.test(a.text.trim()) ? 1 : 0;
    const bRule = /^regra\b|^pokemon ex rule/i.test(b.text.trim()) ? 1 : 0;
    if (aRule !== bRule) return aRule - bRule;
    const aLeft = aCenterX < 0.45 ? 0 : 1;
    const bLeft = bCenterX < 0.45 ? 0 : 1;
    if (aLeft !== bLeft) return aLeft - bLeft;
    return a.top - b.top || a.left - b.left;
  });

  return {
    topText: topLines.map((l) => l.text.trim()).join(" "),
    megaBannerText: megaLines.map((l) => l.text.trim()).join(" "),
    bottomText: bottomLines.map((l) => l.text.trim()).join(" "),
    extraText: extraLines.map((l) => l.text.trim()).join(" "),
  };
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
  const nameNorm = normalizeCardSearch([card.name, card.nameEn ?? ""].join(" "));
  if (hint === "ex") return /\bex\b|-ex\b/.test(nameNorm);
  if (hint === "gx") return /\bgx\b|-gx\b/.test(nameNorm);
  if (hint === "vmax") return /\bvmax\b/.test(card.searchText);
  if (hint === "vstar") return /\bvstar\b|\bv-astro\b/.test(card.searchText);
  if (hint === "rocket") return card.searchText.includes("rocket");
  if (hint === "ash") return card.searchText.includes("ash") || card.searchText.includes("satoshi");
  if (hint === "cynthia") {
    return card.searchText.includes("cynthia") || card.searchText.includes("cintia");
  }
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
      score += 760;
      exactSetAndNumber = true;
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

// ---------- Runtime de Canvas, ML Kit & Worker Tesseract.js ----------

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

function applyContrastAndAutoInvert(
  canvas: HTMLCanvasElement,
  allowInvert: boolean,
  forceInvert = false,
  deGlareBlend = true,
): HTMLCanvasElement {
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
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const stdLum = 0.299 * r + 0.587 * g + 0.114 * b;
    const minChan = Math.min(r, g, b);
    const lum = deGlareBlend
      ? Math.round(0.6 * stdLum + 0.4 * minChan)
      : Math.round(stdLum);
    grays[p] = lum;
    hist[lum]++;
    sum += lum;
  }

  const lowCut = Math.max(1, Math.floor(totalPixels * 0.005));
  const highCut = Math.min(totalPixels - 1, Math.ceil(totalPixels * 0.995));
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
  const shouldInvert = forceInvert || (allowInvert && meanLum < 115);
  const rawRange = maxLum - minLum;

  if (rawRange < 14) {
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

function applyAdaptiveThreshold(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;
  const w = canvas.width;
  const h = canvas.height;
  if (w < 4 || h < 4) return canvas;

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;
  const grays = new Uint8Array(total);
  let minVal = 255;
  let maxVal = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    grays[p] = lum;
    if (lum < minVal) minVal = lum;
    if (lum > maxVal) maxVal = lum;
  }

  if (maxVal - minVal < 16) return canvas;

  const stride = w + 1;
  const integral = new Int32Array(stride * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = y * w;
    const curInt = (y + 1) * stride;
    const prevInt = y * stride;
    for (let x = 0; x < w; x++) {
      rowSum += grays[rowOff + x];
      integral[curInt + x + 1] = integral[prevInt + x + 1] + rowSum;
    }
  }

  const radius = Math.max(8, Math.round(h * 0.16));
  const thresholdFactor = 0.89;

  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - radius);
    const y2 = Math.min(h - 1, y + radius);
    const topIdx = y1 * stride;
    const botIdx = (y2 + 1) * stride;
    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - radius);
      const x2 = Math.min(w - 1, x + radius);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      const boxSum =
        integral[botIdx + x2 + 1] -
        integral[topIdx + x2 + 1] -
        integral[botIdx + x1] +
        integral[topIdx + x1];
      const p = y * w + x;
      const out = grays[p] * count < boxSum * thresholdFactor ? 0 : 255;
      const i = p * 4;
      data[i] = out;
      data[i + 1] = out;
      data[i + 2] = out;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function applyYellowOutlineFilter(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const yellowScore = Math.min(r, g) - b;
    const isYellow = r > 195 && g > 175 && yellowScore > 135 && r >= g * 0.87;
    const val = isYellow ? 0 : 255;
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function applyInkThresholdFilter(
  canvas: HTMLCanvasElement,
  polarity: "dark" | "white",
): HTMLCanvasElement {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;

  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    const isText = polarity === "dark" ? lum < 95 : lum > 182;
    const val = isText ? 0 : 255;
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function padCanvasWhite(canvas: HTMLCanvasElement, pad = 18): HTMLCanvasElement {
  if (pad <= 0) return canvas;
  const out = document.createElement("canvas");
  out.width = canvas.width + pad * 2;
  out.height = canvas.height + pad * 2;
  const ctx = out.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, pad, pad);
  return out;
}

/**
 * Verifica se a faixa do título tem letras amarelas com contorno preto (típico de cartas Mega).
 */
export function detectYellowTitlePixels(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || canvas.width < 4 || canvas.height < 4) return false;
  try {
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const total = canvas.width * canvas.height;
    const step = Math.max(1, Math.floor(total / 1200));
    let sampled = 0;
    let yellowHits = 0;
    for (let p = 0; p < total; p += step) {
      const i = p * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      sampled++;
      if (r > 195 && g > 175 && Math.min(r, g) - b > 135 && r >= g * 0.87) {
        yellowHits++;
      }
    }
    if (sampled === 0) return false;
    const ratio = yellowHits / sampled;
    return ratio >= 0.008 && ratio <= 0.42;
  } catch {
    return false;
  }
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

function drawRoiRawCanvas(
  source: HTMLCanvasElement,
  roi: { x: number; y: number; w: number; h: number },
  targetHeight = 220,
): HTMLCanvasElement {
  const sx = Math.max(0, Math.round(source.width * roi.x));
  const sy = Math.max(0, Math.round(source.height * roi.y));
  const sw = Math.max(1, Math.min(source.width - sx, Math.round(source.width * roi.w)));
  const sh = Math.max(1, Math.min(source.height - sy, Math.round(source.height * roi.h)));

  const desiredH = Math.min(320, Math.max(180, targetHeight));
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
  return out;
}

function cloneCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement("canvas");
  copy.width = source.width;
  copy.height = source.height;
  const ctx = copy.getContext("2d", { willReadFrequently: true });
  if (ctx) ctx.drawImage(source, 0, 0);
  return copy;
}

function applyPreprocessMode(
  rawRoi: HTMLCanvasElement,
  mode: RoiPreprocessMode,
  pad = 0,
): HTMLCanvasElement {
  let work = cloneCanvas(rawRoi);
  if (mode === "yellow-outline") {
    work = applyYellowOutlineFilter(work);
  } else if (mode === "dark-ink") {
    work = applyInkThresholdFilter(work, "dark");
  } else if (mode === "white-ink") {
    work = applyInkThresholdFilter(work, "white");
  } else if (mode === "adaptive") {
    applyContrastAndAutoInvert(work, false, false, true);
    work = applyAdaptiveThreshold(work);
  } else if (mode === "inverted") {
    work = applyContrastAndAutoInvert(work, true, true, false);
  } else {
    work = applyContrastAndAutoInvert(work, true, false, true);
  }
  return pad > 0 ? padCanvasWhite(work, pad) : work;
}

export function preprocessRoiCanvas(
  source: HTMLCanvasElement,
  roi: { x: number; y: number; w: number; h: number },
  targetHeight = 220,
  mode: RoiPreprocessMode = "contrast",
): HTMLCanvasElement {
  const rawRoi = drawRoiRawCanvas(source, roi, targetHeight);
  return applyPreprocessMode(rawRoi, mode);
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
    applyContrastAndAutoInvert(out, false, false, true);
  }
  return out;
}

function mergeBottomMeta(a: ParsedBottomMeta, b: ParsedBottomMeta): ParsedBottomMeta {
  const setCode = a.setCode ?? b.setCode;
  const promoCode = a.promoCode ?? b.promoCode;
  const collectorNumber = a.collectorNumber ?? b.collectorNumber;
  const totalInSet = a.collectorNumber ? a.totalInSet ?? b.totalInSet : b.totalInSet ?? a.totalInSet;
  const detectedLanguage = a.detectedLanguage ?? b.detectedLanguage;
  const isPromo = a.isPromo || b.isPromo;
  const rawText = [a.rawText, b.rawText].filter(Boolean).join(" | ");
  return {
    ...(setCode ? { setCode } : {}),
    ...(collectorNumber ? { collectorNumber } : {}),
    ...(totalInSet ? { totalInSet } : {}),
    ...(promoCode ? { promoCode } : {}),
    ...(detectedLanguage ? { detectedLanguage } : {}),
    isPromo,
    rawText,
  };
}

function mergePokemonCandidates(
  primary: PokemonScanCandidate[],
  secondary: PokemonScanCandidate[],
): PokemonScanCandidate[] {
  const byId = new Map<number, PokemonScanCandidate>();
  for (const list of [primary, secondary]) {
    for (const cand of list) {
      const existing = byId.get(cand.pokemon.id);
      if (!existing || cand.score > existing.score) {
        byId.set(cand.pokemon.id, cand);
      }
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => b.score - a.score || a.pokemon.id - b.pokemon.id)
    .slice(0, 5);
}

async function recognizeWithNativeMlKit(
  sourceCanvas: HTMLCanvasElement,
  onProgress?: (stage: string, pct?: number) => void,
): Promise<ParsedCardScan | null> {
  if (!isNativeMlKitAvailable()) return null;

  const imageSize = `${sourceCanvas.width}×${sourceCanvas.height}`;
  onProgress?.("Lendo carta com ML Kit nativo offline...", 0.35);

  const mainRes = await runNativeMlKitOcr(sourceCanvas);
  if (!mainRes) return null;

  const zones = partitionOcrLinesByCardZones(mainRes.lines);
  let topText = zones.topText;
  let megaBannerText = zones.megaBannerText;
  let bottomText = zones.bottomText;
  let extraText = zones.extraText;

  let candidates = matchPokemonFromOcrText(
    `${topText} ${megaBannerText}`.trim(),
    extraText,
  );
  let bottom = parseBottomCardMetadata(
    bottomText,
    `${topText} ${megaBannerText} ${extraText}`,
  );

  // Recorte direcionado 2.5x/3x caso o título brilhante ou o rodapé pequeno falhem na imagem inteira
  if (candidates.length === 0 || (candidates[0]?.score ?? 0) < 115) {
    onProgress?.("Refinando leitura do título...", 0.55);
    const titleRaw = drawRoiRawCanvas(
      sourceCanvas,
      { x: 0.08, y: 0.015, w: 0.68, h: 0.095 },
      240,
    );
    const titleMl = await runNativeMlKitOcr(titleRaw);
    const titleLine = titleMl?.text?.trim() ?? "";
    if (titleLine) {
      topText = topText ? `${topText} | ${titleLine}` : titleLine;
      candidates = mergePokemonCandidates(
        candidates,
        matchPokemonFromOcrText(`${topText} ${megaBannerText}`.trim(), extraText),
      );
    }

    if ((candidates[0]?.score ?? 0) < 115 && detectYellowTitlePixels(titleRaw)) {
      const yellowRes = await runNativeMlKitOcr(
        applyPreprocessMode(titleRaw, "yellow-outline"),
      );
      const yellowLine = yellowRes?.text?.trim() ?? "";
      if (yellowLine) {
        topText = `${topText} | ${yellowLine}`;
        candidates = mergePokemonCandidates(
          candidates,
          matchPokemonFromOcrText(`${topText} ${megaBannerText}`.trim(), extraText),
        );
      }
    }
  }

  if (!bottom.setCode || !bottom.collectorNumber) {
    onProgress?.("Refinando leitura do rodapé...", 0.72);
    const footRaw = drawRoiRawCanvas(
      sourceCanvas,
      { x: 0.02, y: 0.89, w: 0.44, h: 0.105 },
      220,
    );
    const footMl = await runNativeMlKitOcr(footRaw);
    const footLine = footMl?.text?.trim() ?? "";
    if (footLine) {
      bottomText = bottomText ? `${footLine} | ${bottomText}` : footLine;
      bottom = mergeBottomMeta(
        bottom,
        parseBottomCardMetadata(footLine, `${topText} ${megaBannerText}`),
      );
    }
    if (!bottom.setCode || !bottom.collectorNumber) {
      const footInv = await runNativeMlKitOcr(applyPreprocessMode(footRaw, "inverted"));
      const invLine = footInv?.text?.trim() ?? "";
      if (invLine) {
        bottomText = bottomText ? `${bottomText} | ${invLine}` : invLine;
        bottom = mergeBottomMeta(
          bottom,
          parseBottomCardMetadata(invLine, `${topText} ${megaBannerText}`),
        );
      }
    }
  }

  const fullText = [topText, megaBannerText, bottomText, mainRes.text.trim()]
    .filter(Boolean)
    .join("\n");

  return {
    topText: `${topText}${megaBannerText ? ` (${megaBannerText})` : ""}`.trim(),
    bottomText,
    fullText,
    bottom,
    variantHints: extractVariantHints(`${topText} ${megaBannerText} ${extraText}`),
    candidates,
    imageSize,
    ocrEngine: "mlkit",
    ocrEngineLabel: "Google ML Kit nativo (offline)",
  };
}

export async function recognizeCardCanvas(
  sourceCanvas: HTMLCanvasElement,
  opts?: { rawFile?: Blob | File; onProgress?: (stage: string, pct?: number) => void },
): Promise<ParsedCardScan> {
  progressListener = opts?.onProgress ?? null;
  const imageSize = `${sourceCanvas.width}×${sourceCanvas.height}`;

  try {
    // No APK Android, tenta primeiro Google ML Kit nativo (muito mais rápido e preciso em brilho/EX/Mega)
    if (isNativeMlKitAvailable()) {
      const mlkitParsed = await recognizeWithNativeMlKit(sourceCanvas, opts?.onProgress);
      if (
        mlkitParsed &&
        (mlkitParsed.candidates.length > 0 ||
          mlkitParsed.bottom.collectorNumber ||
          mlkitParsed.bottom.setCode)
      ) {
        return mlkitParsed;
      }
    }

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
      // 1. Leitura multi-passagem da faixa estreita do cabeçalho (exclui círculo pré-evolução, "Evolui de..." e PS)
      opts?.onProgress?.("Lendo nome do Pokémon...", 0.22);
      const titleRaw = drawRoiRawCanvas(
        sourceCanvas,
        { x: 0.15, y: 0.02, w: 0.58, h: 0.078 },
        210,
      );

      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_LINE,
        tessedit_char_whitelist: "",
      });

      const titleAttempts: string[] = [];
      const updateFromTitleText = (text: string) => {
        if (!text) return;
        titleAttempts.push(text);
        topText = titleAttempts.join(" | ");
        candidates = mergePokemonCandidates(candidates, matchPokemonFromOcrText(text));
      };

      const passContrast = await worker.recognize(
        applyPreprocessMode(titleRaw, "contrast", 18).toDataURL("image/png"),
      );
      updateFromTitleText((passContrast.data?.text ?? "").trim());

      const isYellowHeader = detectYellowTitlePixels(titleRaw);
      let triedYellow = false;

      if ((candidates[0]?.score ?? 0) < 120 && isYellowHeader) {
        opts?.onProgress?.("Realçando letras douradas / Mega...", 0.34);
        triedYellow = true;
        const passYellow = await worker.recognize(
          applyPreprocessMode(titleRaw, "yellow-outline", 18).toDataURL("image/png"),
        );
        updateFromTitleText((passYellow.data?.text ?? "").trim());
      }

      if (candidates.length === 0) {
        opts?.onProgress?.("Aplicando filtro anti-brilho no título...", 0.42);
        const passAdaptive = await worker.recognize(
          applyPreprocessMode(titleRaw, "adaptive", 18).toDataURL("image/png"),
        );
        updateFromTitleText((passAdaptive.data?.text ?? "").trim());
      }

      if (candidates.length === 0) {
        const passInverted = await worker.recognize(
          applyPreprocessMode(titleRaw, "inverted", 18).toDataURL("image/png"),
        );
        updateFromTitleText((passInverted.data?.text ?? "").trim());
      }

      if (candidates.length === 0 && !triedYellow) {
        const passYellow = await worker.recognize(
          applyPreprocessMode(titleRaw, "yellow-outline", 18).toDataURL("image/png"),
        );
        updateFromTitleText((passYellow.data?.text ?? "").trim());
      }

      // Faixa larga de fallback para cartas clássicas/Básicas cujo nome começa mais à esquerda
      if (candidates.length === 0) {
        const wideTitleRaw = drawRoiRawCanvas(
          sourceCanvas,
          { x: 0.05, y: 0.02, w: 0.68, h: 0.085 },
          210,
        );
        const passWideContrast = await worker.recognize(
          applyPreprocessMode(wideTitleRaw, "contrast", 16).toDataURL("image/png"),
        );
        updateFromTitleText((passWideContrast.data?.text ?? "").trim());
        if (candidates.length === 0) {
          const passWideInv = await worker.recognize(
            applyPreprocessMode(wideTitleRaw, "inverted", 16).toDataURL("image/png"),
          );
          updateFromTitleText((passWideInv.data?.text ?? "").trim());
        }
      }

      // 2. Leitura do rodapé inferior esquerdo sem capturar a linha "Ilust." acima nem as estrelas de raridade
      opts?.onProgress?.("Lendo coleção e número...", 0.58);
      const bottomAttempts: string[] = [];
      const mergeBottomAttempt = (rawLine: string) => {
        const clean = rawLine.trim();
        if (!clean) return;
        bottomAttempts.push(clean);
        bottom = mergeBottomMeta(bottom, parseBottomCardMetadata(clean, topText));
      };

      const bottomStripRaw = drawRoiRawCanvas(
        sourceCanvas,
        { x: 0.03, y: 0.925, w: 0.36, h: 0.055 },
        190,
      );
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_LINE,
        tessedit_char_whitelist:
          "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/.- ",
      });

      const botStripContrast = await worker.recognize(
        applyPreprocessMode(bottomStripRaw, "contrast", 18).toDataURL("image/png"),
      );
      mergeBottomAttempt(botStripContrast.data?.text ?? "");

      // 2b. Caixa exclusiva do número (130/167, 003/132, 200/167) com separação dark-ink e white-ink
      if (!bottom.collectorNumber) {
        const numBoxRaw = drawRoiRawCanvas(
          sourceCanvas,
          { x: 0.135, y: 0.935, w: 0.165, h: 0.042 },
          180,
        );
        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_LINE,
          tessedit_char_whitelist: "0123456789/ ",
        });
        const numDark = await worker.recognize(
          applyPreprocessMode(numBoxRaw, "dark-ink", 22).toDataURL("image/png"),
        );
        mergeBottomAttempt(numDark.data?.text ?? "");

        if (!bottom.collectorNumber) {
          const numWhite = await worker.recognize(
            applyPreprocessMode(numBoxRaw, "white-ink", 22).toDataURL("image/png"),
          );
          mergeBottomAttempt(numWhite.data?.text ?? "");
        }

        if (!bottom.collectorNumber) {
          const numContrast = await worker.recognize(
            applyPreprocessMode(numBoxRaw, "contrast", 22).toDataURL("image/png"),
          );
          mergeBottomAttempt(numContrast.data?.text ?? "");
        }
      }

      // 2c. Caixa exclusiva do selo da coleção (TWM PT, MEG PT) em letras brancas sobre fundo preto
      if (!bottom.setCode) {
        const badgeBoxRaw = drawRoiRawCanvas(
          sourceCanvas,
          { x: 0.075, y: 0.932, w: 0.095, h: 0.042 },
          180,
        );
        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_LINE,
          tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ",
        });
        const badgeWhite = await worker.recognize(
          applyPreprocessMode(badgeBoxRaw, "white-ink", 22).toDataURL("image/png"),
        );
        mergeBottomAttempt(badgeWhite.data?.text ?? "");
      }

      // 2d. Fallback amplo para cartas antigas / promos com número fora da faixa padrão
      if (!bottom.collectorNumber && !bottom.setCode) {
        const wideBottomRaw = drawRoiRawCanvas(
          sourceCanvas,
          { x: 0.0, y: 0.86, w: 1.0, h: 0.135 },
          210,
        );
        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
          tessedit_char_whitelist:
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/.- ",
        });
        const botWide = await worker.recognize(
          applyPreprocessMode(wideBottomRaw, "contrast", 16).toDataURL("image/png"),
        );
        mergeBottomAttempt(botWide.data?.text ?? "");
      }

      bottomText = bottomAttempts.join(" | ");
      fullText = `${topText}\n${bottomText}`.trim();

      // Fallback para fotos não enquadradas ou títulos cobertos por brilho
      if (candidates.length === 0) {
        opts?.onProgress?.("Reanalisando foto completa...", 0.78);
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
          bottom = mergeBottomMeta(bottom, parseBottomCardMetadata(wholeText, wholeText));
          candidates = mergePokemonCandidates(
            candidates,
            matchPokemonFromOcrText(topText, wholeText),
          );
        }
      }
    }

    // Fallback direto via Blob/File quando leitura de pixels do canvas não estiver disponível
    if ((!canvasReadable || (candidates.length === 0 && !topText && !bottomText)) && opts?.rawFile) {
      opts?.onProgress?.("Analisando arquivo da carta...", 0.82);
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
        bottom = mergeBottomMeta(bottom, parseBottomCardMetadata(wholeText, wholeText));
        candidates = mergePokemonCandidates(
          candidates,
          matchPokemonFromOcrText(wholeText, wholeText),
        );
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
      ocrEngine: "tesseract",
      ocrEngineLabel: "Tesseract local (offline)",
    };
  } finally {
    progressListener = null;
  }
}

function buildParsedFromGeminiExtraction(
  extraction: GeminiCardExtraction,
  modelUsed: string,
  imageSize: string,
): ParsedCardScan {
  const topText = extraction.cardTitle ?? extraction.basePokemonName ?? "";
  const bottomParts = [
    extraction.setCode,
    extraction.promoCode ??
      (extraction.collectorNumber
        ? `${extraction.collectorNumber}${extraction.totalInSet ? `/${extraction.totalInSet}` : ""}`
        : undefined),
    extraction.language,
  ].filter(Boolean);
  const bottomText = bottomParts.join(" ");

  const bottom: ParsedBottomMeta = {
    ...(extraction.setCode ? { setCode: extraction.setCode } : {}),
    ...(extraction.collectorNumber ? { collectorNumber: extraction.collectorNumber } : {}),
    ...(extraction.totalInSet ? { totalInSet: extraction.totalInSet } : {}),
    ...(extraction.promoCode ? { promoCode: extraction.promoCode } : {}),
    ...(extraction.language ? { detectedLanguage: extraction.language } : {}),
    isPromo: Boolean(extraction.isPromo),
    rawText: bottomText,
  };

  const candidates = matchPokemonFromOcrText(
    extraction.basePokemonName ?? "",
    extraction.cardTitle ?? "",
  );

  const mergedHints = Array.from(
    new Set([
      ...extraction.variantHints,
      ...extractVariantHints(extraction.cardTitle ?? ""),
    ]),
  );

  return {
    topText,
    bottomText,
    fullText: `${topText}\n${bottomText}`.trim(),
    bottom,
    variantHints: mergedHints,
    candidates,
    imageSize,
    ocrEngine: "gemini-free",
    ocrEngineLabel: `IA Grátis (${modelUsed})`,
  };
}

export async function resolveScanWithTcgDex(
  parsed: ParsedCardScan,
  onProgress?: (stage: string, pct?: number) => void,
): Promise<ScanIdentificationResult> {
  onProgress?.("Buscando carta na TCGdex...", 0.9);
  const preferLang: "pt" | "en" = parsed.bottom.detectedLanguage === "en" ? "en" : "pt";

  let directLookup: DirectCardLookupResult | null = null;
  const directSetCode = parsed.bottom.setCode ?? "";
  const directNum = parsed.bottom.promoCode ?? parsed.bottom.collectorNumber ?? "";

  if ((directSetCode && directNum) || parsed.bottom.promoCode) {
    directLookup = await fetchTcgCardBySetAndNumber(directSetCode, directNum, preferLang).catch(
      () => null,
    );
  }

  // Fallback por número/total quando o brilho ocultou a sigla do set (ex.: 130/167 ou 003/132)
  if (!directLookup && directNum && parsed.bottom.totalInSet) {
    directLookup = await fetchTcgCardByNumberAndTotal(
      directNum,
      parsed.bottom.totalInSet,
      preferLang,
      `${parsed.topText} ${parsed.fullText}`,
    ).catch(() => null);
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
          score: 165,
          matchedBy: "coleção + número (TCGdex)",
        });
      } else if (existingIdx > 0 && candidates[0].score < 130) {
        const [item] = candidates.splice(existingIdx, 1);
        candidates.unshift({ ...item, score: 165, matchedBy: "coleção + número (TCGdex)" });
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

export async function identifyScannedCard(
  sourceCanvas: HTMLCanvasElement,
  opts?: { rawFile?: Blob | File; onProgress?: (stage: string, pct?: number) => void },
): Promise<ScanIdentificationResult> {
  const parsed = await recognizeCardCanvas(sourceCanvas, opts);
  return resolveScanWithTcgDex(parsed, opts?.onProgress);
}

export async function identifyCardWithFreeGemini(
  sourceCanvas: HTMLCanvasElement,
  apiKey: string,
  onProgress?: (stage: string, pct?: number) => void,
): Promise<ScanIdentificationResult> {
  const { extraction, modelUsed } = await recognizeCardWithFreeGemini(sourceCanvas, apiKey, {
    onProgress,
  });
  const imageSize = `${sourceCanvas.width}×${sourceCanvas.height}`;
  const parsed = buildParsedFromGeminiExtraction(extraction, modelUsed, imageSize);
  return resolveScanWithTcgDex(parsed, onProgress);
}
