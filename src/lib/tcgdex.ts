import type { PokemonEntry } from "@/data/pokedex";

export interface TcgDexCardSummary {
  id: string;
  localId: string;
  name: string;
  image?: string;
  lang: "pt" | "en";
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

const searchCache = new Map<string, TcgDexCardSummary[]>();
const detailCache = new Map<string, TcgDexCardDetail>();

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

function cleanQueryName(name: string): string {
  return name.replace(/[♀♂]/g, "").replace(/[’']/g, "'").trim();
}

async function fetchCardsFromLang(
  queryName: string,
  lang: "pt" | "en",
): Promise<TcgDexCardSummary[]> {
  const url = `https://api.tcgdex.net/v2/${lang}/cards?name=${encodeURIComponent(queryName)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`TCGdex retornou HTTP ${res.status}`);
  }
  const raw = (await res.json()) as Array<{
    id?: string;
    localId?: string;
    name?: string;
    image?: string;
  }>;
  if (!Array.isArray(raw)) return [];

  // Mantém cartas com imagem e ordena das mais recentes para as mais antigas
  const withImage = raw
    .filter((c): c is { id: string; localId: string; name: string; image: string } =>
      Boolean(c && c.id && c.name && c.image),
    )
    .map((c) => ({
      id: c.id,
      localId: c.localId ?? "",
      name: c.name,
      image: c.image,
      lang,
    }));

  // Prioriza cartas cujo nome começa exatamente com o Pokémon (evita Treinadores que só citam o nome)
  const lowerQuery = queryName.toLowerCase();
  withImage.reverse();
  withImage.sort((a, b) => {
    const aStarts = a.name.toLowerCase().startsWith(lowerQuery) ? 0 : 1;
    const bStarts = b.name.toLowerCase().startsWith(lowerQuery) ? 0 : 1;
    return aStarts - bStarts;
  });

  return withImage.slice(0, 60);
}

/**
 * Busca cartas reais de um Pokémon na TCGdex (em pt-BR por padrão, com fallback para inglês).
 */
export async function searchTcgCardsForPokemon(
  pokemon: PokemonEntry,
  preferredLang: "pt" | "en" = "pt",
): Promise<{ cards: TcgDexCardSummary[]; langUsed: "pt" | "en" }> {
  const cacheKey = `${pokemon.id}:${preferredLang}`;
  const cached = searchCache.get(cacheKey);
  if (cached) {
    return { cards: cached, langUsed: cached[0]?.lang ?? preferredLang };
  }

  const primaryQuery = cleanQueryName(
    preferredLang === "pt" ? pokemon.name : (pokemon.nameEn ?? pokemon.name),
  );
  let cards = await fetchCardsFromLang(primaryQuery, preferredLang);
  let langUsed: "pt" | "en" = preferredLang;

  // Fallback automático para inglês caso ainda não haja cartas indexadas em pt-BR
  if (cards.length === 0 && preferredLang === "pt") {
    const enQuery = cleanQueryName(pokemon.nameEn ?? pokemon.name);
    cards = await fetchCardsFromLang(enQuery, "en");
    if (cards.length > 0) langUsed = "en";
  }

  searchCache.set(cacheKey, cards);
  return { cards, langUsed };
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
