import { describe, expect, it } from "vitest";
import {
  EVOLUTION_CHAINS,
  expandIdsWithEvolutionFamilies,
  getEvolutionFamilyIds,
  getEvolutionStages,
  hasEvolutionLine,
} from "@/data/evolutions";
import { POKEDEX_BY_ID } from "@/data/pokedex";
import { getPokemonBinderSlot, type BinderLayoutSettings } from "@/lib/binder-layout";
import { getPokemonTcgEnergies } from "@/lib/tcg-energy";
import { buildWhatsAppListText } from "@/lib/whatsapp-list";

describe("binder-layout (Pasta física 3x3 e 4x3)", () => {
  it("calcula corretamente Pasta, Página, Linha e Coluna no modo 3x3 (40 páginas/pasta)", () => {
    const cfg: BinderLayoutSettings = {
      preset: "3x3",
      pagesPerBinder: 40,
      spreadMode: false,
      showSlotBadge: true,
    };

    expect(getPokemonBinderSlot(1, cfg)).toMatchObject({
      binderNumber: 1,
      pageInBinder: 1,
      globalPage: 1,
      slotInPage: 1,
      row: 1,
      col: 1,
    });

    // #0025 Pikachu: 24 / 9 = 2 -> Pág 3, slot 7 (L3 C1)
    expect(getPokemonBinderSlot(25, cfg)).toMatchObject({
      binderNumber: 1,
      pageInBinder: 3,
      globalPage: 3,
      slotInPage: 7,
      row: 3,
      col: 1,
    });

    // #0361 Snorunt: primeira carta da Pasta 2 (após 360 bolsos)
    expect(getPokemonBinderSlot(361, cfg)).toMatchObject({
      binderNumber: 2,
      pageInBinder: 1,
      globalPage: 41,
      slotInPage: 1,
      row: 1,
      col: 1,
    });
  });

  it("calcula corretamente no modo 4x3 (12 bolsos/página) contínuo", () => {
    const cfg: BinderLayoutSettings = {
      preset: "4x3",
      pagesPerBinder: 0,
      spreadMode: false,
      showSlotBadge: true,
    };

    // #0013 Weedle -> Página 2, Slot 1
    expect(getPokemonBinderSlot(13, cfg)).toMatchObject({
      globalPage: 2,
      slotInPage: 1,
      row: 1,
      col: 1,
      shortLabel: "Pág 2 · #1",
    });
  });
});

describe("tcg-energy (Energias do Pokémon TCG)", () => {
  it("mapeia tipos dos jogos para as 10 energias modernas do TCG", () => {
    // Bulbasaur (grass + poison) -> Planta + Sombrio
    expect(getPokemonTcgEnergies(["grass", "poison"])).toEqual(["grass", "darkness"]);
    // Gengar (ghost + poison) -> Psíquico + Sombrio
    expect(getPokemonTcgEnergies(["ghost", "poison"])).toEqual(["psychic", "darkness"]);
    // Pikachu (electric) -> Raios
    expect(getPokemonTcgEnergies(["electric"])).toEqual(["lightning"]);
    // Articuno (ice + flying) -> Água + Incolor
    expect(getPokemonTcgEnergies(["ice", "flying"])).toEqual(["water", "colorless"]);
    // Tyranitar (rock + dark) -> Luta + Sombrio
    expect(getPokemonTcgEnergies(["rock", "dark"])).toEqual(["fighting", "darkness"]);
  });
});

describe("whatsapp-list", () => {
  it("gera lista formatada para WhatsApp de faltantes, upgrades e trocas", () => {
    const list = [POKEDEX_BY_ID[1], POKEDEX_BY_ID[25], POKEDEX_BY_ID[984]];
    const collected = {
      "25": { rarity: "Comum", setName: "151", wantUpgrade: true },
      "984": { rarity: "Dupla Rara", forTrade: true },
    };

    const missingText = buildWhatsAppListText({
      kind: "missing",
      binderName: "Minha Pokédex",
      scopeLabel: "Filtro atual",
      pokemonList: list,
      collected,
    });
    expect(missingText).toContain("#0001 Bulbasaur");
    expect(missingText).not.toContain("Pikachu");

    const upgradeText = buildWhatsAppListText({
      kind: "upgrade",
      binderName: "Minha Pokédex",
      scopeLabel: "Filtro atual",
      pokemonList: list,
      collected,
    });
    expect(upgradeText).toContain("#0025 Pikachu");
    expect(upgradeText).toContain("Comum · 151");

    const tradeText = buildWhatsAppListText({
      kind: "trade",
      binderName: "Minha Pokédex",
      scopeLabel: "Filtro atual",
      pokemonList: list,
      collected,
    });
    expect(tradeText).toContain("#0984 Presa Grande");
    expect(tradeText).toContain("Great Tusk");
  });
});

describe("evolutions (Cadeias evolutivas)", () => {
  it("mantém integridade: todos os IDs entre 1 e 1025 sem duplicatas", () => {
    const seen = new Set<number>();
    for (const stages of EVOLUTION_CHAINS) {
      expect(stages.length).toBeGreaterThanOrEqual(1);
      for (const stage of stages) {
        for (const id of stage) {
          expect(id).toBeGreaterThanOrEqual(1);
          expect(id).toBeLessThanOrEqual(1025);
          expect(seen.has(id)).toBe(false);
          seen.add(id);
        }
      }
    }
  });

  it("retorna corretamente famílias lineares, ramificadas e entre gerações", () => {
    // Pikachu: Pichu (172) -> Pikachu (25) -> Raichu (26)
    expect(getEvolutionStages(25)).toEqual([[172], [25], [26]]);
    expect(hasEvolutionLine(25)).toBe(true);

    // Scyther (123) -> Scizor (212) / Kleavor (900)
    expect(getEvolutionStages(123)).toEqual([[123], [212, 900]]);

    // Eevee + 8 evoluções incluindo Sylveon (700)
    const eeveeFamily = getEvolutionFamilyIds(133);
    expect(eeveeFamily).toHaveLength(9);
    expect(eeveeFamily).toContain(700);

    // Applin (840) -> Flapple/Appletun/Dipplin (1011) -> Hydrapple (1019)
    expect(getEvolutionStages(840)).toEqual([[840], [841, 842, 1011], [1019]]);

    // Primeape -> Annihilape (979) e Duraludon -> Archaludon (1018)
    expect(getEvolutionStages(57)).toEqual([[56], [57], [979]]);
    expect(getEvolutionStages(884)).toEqual([[884], [1018]]);
  });

  it("identifica Pokémon sem evolução e expande conjuntos de busca", () => {
    expect(hasEvolutionLine(115)).toBe(false); // Kangaskhan
    expect(hasEvolutionLine(984)).toBe(false); // Presa Grande
    expect(getEvolutionStages(984)).toEqual([[984]]);

    const expanded = expandIdsWithEvolutionFamilies([25, 123]);
    expect(Array.from(expanded).sort((a, b) => a - b)).toEqual([25, 26, 123, 172, 212, 900]);
  });
});
