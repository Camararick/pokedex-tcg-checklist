import type { PokemonTypeKey } from "@/data/pokedex";

export type TcgEnergyKey =
  | "grass"
  | "fire"
  | "water"
  | "lightning"
  | "psychic"
  | "fighting"
  | "darkness"
  | "metal"
  | "dragon"
  | "colorless";

export interface TcgEnergyMeta {
  key: TcgEnergyKey;
  label: string;
  symbol: string;
  bg: string;
  fg: string;
  gameTypes: PokemonTypeKey[];
  hint: string;
}

/**
 * Mapeamento moderno (Escarlate e Violeta) dos 18 tipos dos jogos
 * para os 10 tipos de Energia do Pokémon TCG.
 */
export const TCG_ENERGIES: Record<TcgEnergyKey, TcgEnergyMeta> = {
  grass: {
    key: "grass",
    label: "Planta",
    symbol: "🌿",
    bg: "#2f8f46",
    fg: "#ffffff",
    gameTypes: ["grass", "bug"],
    hint: "Planta, Inseto",
  },
  fire: {
    key: "fire",
    label: "Fogo",
    symbol: "🔥",
    bg: "#d94526",
    fg: "#ffffff",
    gameTypes: ["fire"],
    hint: "Fogo",
  },
  water: {
    key: "water",
    label: "Água",
    symbol: "💧",
    bg: "#1e81d6",
    fg: "#ffffff",
    gameTypes: ["water", "ice"],
    hint: "Água, Gelo",
  },
  lightning: {
    key: "lightning",
    label: "Raios",
    symbol: "⚡",
    bg: "#eab308",
    fg: "#1a1400",
    gameTypes: ["electric"],
    hint: "Elétrico",
  },
  psychic: {
    key: "psychic",
    label: "Psíquico",
    symbol: "👁",
    bg: "#9333ea",
    fg: "#ffffff",
    gameTypes: ["psychic", "ghost", "fairy"],
    hint: "Psíquico, Fantasma, Fada",
  },
  fighting: {
    key: "fighting",
    label: "Luta",
    symbol: "✊",
    bg: "#b45309",
    fg: "#ffffff",
    gameTypes: ["fighting", "ground", "rock"],
    hint: "Lutador, Terrestre, Pedra",
  },
  darkness: {
    key: "darkness",
    label: "Sombrio",
    symbol: "🌙",
    bg: "#1e293b",
    fg: "#ffffff",
    gameTypes: ["dark", "poison"],
    hint: "Sombrio, Venenoso",
  },
  metal: {
    key: "metal",
    label: "Metal",
    symbol: "⚙",
    bg: "#64748b",
    fg: "#ffffff",
    gameTypes: ["steel"],
    hint: "Aço",
  },
  dragon: {
    key: "dragon",
    label: "Dragão",
    symbol: "🐉",
    bg: "#a16207",
    fg: "#ffffff",
    gameTypes: ["dragon"],
    hint: "Dragão",
  },
  colorless: {
    key: "colorless",
    label: "Incolor",
    symbol: "⭐",
    bg: "#e2e0d8",
    fg: "#18181b",
    gameTypes: ["normal", "flying"],
    hint: "Normal, Voador",
  },
};

export const TCG_ENERGY_KEYS: TcgEnergyKey[] = [
  "grass",
  "fire",
  "water",
  "lightning",
  "psychic",
  "fighting",
  "darkness",
  "metal",
  "dragon",
  "colorless",
];

const GAME_TYPE_TO_ENERGY: Record<PokemonTypeKey, TcgEnergyKey> = {
  grass: "grass",
  bug: "grass",
  fire: "fire",
  water: "water",
  ice: "water",
  electric: "lightning",
  psychic: "psychic",
  ghost: "psychic",
  fairy: "psychic",
  fighting: "fighting",
  ground: "fighting",
  rock: "fighting",
  dark: "darkness",
  poison: "darkness",
  steel: "metal",
  dragon: "dragon",
  normal: "colorless",
  flying: "colorless",
};

export function getPokemonTcgEnergies(gameTypes: PokemonTypeKey[]): TcgEnergyKey[] {
  const seen = new Set<TcgEnergyKey>();
  for (const t of gameTypes) {
    const energy = GAME_TYPE_TO_ENERGY[t];
    if (energy) seen.add(energy);
  }
  return Array.from(seen);
}
