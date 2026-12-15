import { describe, expect, it } from "vitest";
import {
  EVOLUTION_CHAINS,
  expandIdsWithEvolutionFamilies,
  getEvolutionFamilyIds,
  getEvolutionStages,
  hasEvolutionLine,
} from "@/data/evolutions";
import { POKEDEX_BY_ID } from "@/data/pokedex";
import {
  getPokemonBinderSlot,
  normalizeCustomBinderPosition,
  type BinderLayoutSettings,
} from "@/lib/binder-layout";
import { getPokemonTcgEnergies } from "@/lib/tcg-energy";
import {
  buildCardImageCandidates,
  buildTcgCardSummary,
  isPhysicalTcgCard,
  isTcgPocketCard,
  matchesPokemonSpeciesName,
  matchesTcgCardQuery,
} from "@/lib/tcgdex";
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
      isCustom: false,
    });

    // #0025 Pikachu: 24 / 9 = 2 -> Pág 3, slot 7 (L3 C1)
    expect(getPokemonBinderSlot(25, cfg)).toMatchObject({
      binderNumber: 1,
      pageInBinder: 3,
      globalPage: 3,
      slotInPage: 7,
      row: 3,
      col: 1,
      isCustom: false,
    });

    // #0361 Snorunt: primeira carta da Pasta 2 (após 360 bolsos)
    expect(getPokemonBinderSlot(361, cfg)).toMatchObject({
      binderNumber: 2,
      pageInBinder: 1,
      globalPage: 41,
      slotInPage: 1,
      row: 1,
      col: 1,
      isCustom: false,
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
      isCustom: false,
      shortLabel: "Pág 2 · #1",
    });
  });

  it("permite sobrescrever Pasta e Página por carta e normaliza retorno ao padrão", () => {
    const cfg: BinderLayoutSettings = {
      preset: "3x3",
      pagesPerBinder: 40,
      spreadMode: false,
      showSlotBadge: true,
    };
    const continuousCfg: BinderLayoutSettings = {
      preset: "4x3",
      pagesPerBinder: 0,
      spreadMode: false,
      showSlotBadge: true,
    };

    // Override de Pasta + Página
    expect(
      getPokemonBinderSlot(1, cfg, { binderNumber: 3, pageNumber: 12 }),
    ).toMatchObject({
      binderNumber: 3,
      pageInBinder: 12,
      globalPage: 92,
      isCustom: true,
      shortLabel: "P3 · Pág 12",
      fullLabel: "Pasta 3 · Pág. 12 (personalizado)",
    });

    // Override apenas da Pasta (mantém página padrão 3 de Pikachu #0025)
    expect(getPokemonBinderSlot(25, cfg, { binderNumber: 4 })).toMatchObject({
      binderNumber: 4,
      pageInBinder: 3,
      isCustom: true,
      shortLabel: "P4 · Pág 3",
    });

    // Override apenas da Página (mantém pasta padrão 2 de Snorunt #0361)
    expect(getPokemonBinderSlot(361, cfg, { pageNumber: 15 })).toMatchObject({
      binderNumber: 2,
      pageInBinder: 15,
      isCustom: true,
      shortLabel: "P2 · Pág 15",
    });

    // Igual ao padrão -> não fica personalizado
    expect(
      getPokemonBinderSlot(1, cfg, { binderNumber: 1, pageNumber: 1 }),
    ).toMatchObject({
      isCustom: false,
      shortLabel: "P1 · Pág 1 · #1",
    });

    // Modo contínuo com página customizada (sem pasta explícita)
    expect(
      getPokemonBinderSlot(13, continuousCfg, { pageNumber: 9 }),
    ).toMatchObject({
      pageInBinder: 9,
      isCustom: true,
      shortLabel: "Pág 9",
      fullLabel: "Pág. 9 (personalizado)",
    });

    // Normalização: inválidos, iguais ao padrão vs personalizados
    const defaultBulba = getPokemonBinderSlot(1, cfg);
    expect(
      normalizeCustomBinderPosition({ binderNumber: 0, pageNumber: -2 }, defaultBulba, cfg),
    ).toBeNull();
    expect(
      normalizeCustomBinderPosition({ binderNumber: 1, pageNumber: 1 }, defaultBulba, cfg),
    ).toBeNull();
    expect(
      normalizeCustomBinderPosition({ binderNumber: 1, pageNumber: 8 }, defaultBulba, cfg),
    ).toEqual({ pageNumber: 8 });
    expect(
      normalizeCustomBinderPosition({ binderNumber: 3, pageNumber: 12 }, defaultBulba, cfg),
    ).toEqual({ binderNumber: 3, pageNumber: 12 });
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

describe("tcgdex card matching & number formatting", () => {
  const baseSetPikachu = buildTcgCardSummary({
    id: "base1-58",
    localId: "58",
    name: "Pikachu",
    image: "https://assets.tcgdex.net/en/base/base1/58",
    lang: "en",
    hasPtImage: false,
    setMeta: { namePt: "Coleção Básica", nameEn: "Base Set", officialCount: 102, orderIndex: 1 },
  });

  const celebrationsPikachu = buildTcgCardSummary({
    id: "cel25-5",
    localId: "5",
    name: "Pikachu",
    nameEn: "Pikachu",
    image: "https://assets.tcgdex.net/pt/swsh/cel25/5",
    lang: "pt",
    hasPtImage: true,
    setMeta: { namePt: "Celebrações", nameEn: "Celebrations", officialCount: 25, orderIndex: 165 },
  });

  const ashPikachu = buildTcgCardSummary({
    id: "smp-SM108",
    localId: "SM108",
    name: "Ash's Pikachu",
    image: "https://assets.tcgdex.net/en/sm/smp/SM108",
    lang: "en",
    hasPtImage: false,
    setMeta: {
      namePt: "Sol e Lua Promos",
      nameEn: "SM Black Star Promos",
      officialCount: 248,
      orderIndex: 130,
    },
  });

  const rocketMewtwoPromo = buildTcgCardSummary({
    id: "svp-205",
    localId: "205",
    name: "Mewtwo ex da Equipe Rocket",
    nameEn: "Team Rocket's Mewtwo ex",
    image: undefined,
    lang: "pt",
    hasPtImage: false,
    setMeta: {
      namePt: "SVP Black Star Promos",
      nameEn: "SVP Black Star Promos",
      officialCount: 225,
      orderIndex: 205,
    },
  });

  it("formata corretamente displayNumber e exclui cartas do TCG Pocket preservando promos", () => {
    expect(baseSetPikachu.displayNumber).toBe("58/102");
    expect(celebrationsPikachu.displayNumber).toBe("5/25");
    expect(ashPikachu.displayNumber).toBe("SM108");
    expect(rocketMewtwoPromo.displayNumber).toBe("205/225");

    expect(isTcgPocketCard({ setId: "A1", image: "https://assets.tcgdex.net/en/tcgp/A1/094" })).toBe(true);
    expect(isTcgPocketCard({ setId: "A2b" })).toBe(true);
    expect(isTcgPocketCard({ setId: "svp" })).toBe(false);

    expect(
      isPhysicalTcgCard({
        id: "base1-58",
        setId: "base1",
        localId: "58",
        image: "https://assets.tcgdex.net/en/base/base1/58",
      }),
    ).toBe(true);
    expect(
      isPhysicalTcgCard({
        id: "A1-094",
        setId: "A1",
        localId: "094",
        image: "https://assets.tcgdex.net/en/tcgp/A1/094",
      }),
    ).toBe(false);
    expect(
      isPhysicalTcgCard({
        id: "svp-205",
        setId: "svp",
        localId: "205",
        image: undefined,
      }),
    ).toBe(true);
    expect(
      isPhysicalTcgCard({
        id: "A1-094",
        setId: "A1",
        localId: "094",
        image: undefined,
      }),
    ).toBe(false);
  });

  it("encontra Pikachu 58/102 (Coleção Básica), 005/025 (Celebrações) e Ash SM108", () => {
    for (const q of ["58/102", "pikachu 58/102", "058/102", "colecao basica", "base set"]) {
      expect(matchesTcgCardQuery(baseSetPikachu, q)).toBe(true);
    }
    expect(matchesTcgCardQuery(celebrationsPikachu, "58/102")).toBe(false);

    for (const q of ["005/025", "5/25", "005", "pikachu 005/025", "celebracoes"]) {
      expect(matchesTcgCardQuery(celebrationsPikachu, q)).toBe(true);
    }
    expect(matchesTcgCardQuery(baseSetPikachu, "005/025")).toBe(false);

    for (const q of ["SM108", "pikachu do ash sm108", "pikachu do ash", "ash"]) {
      expect(matchesTcgCardQuery(ashPikachu, q)).toBe(true);
    }
  });

  it("encontra promos sem campo image na API (Mewtwo ex da Equipe Rocket svp-205) e gera candidatos de imagem", () => {
    expect(rocketMewtwoPromo.isPromo).toBe(true);
    expect(rocketMewtwoPromo.hasKnownScan).toBe(true);

    for (const q of [
      "mewtwo ex da equipe rocket 205 promo",
      "rocket 205",
      "promo 205",
      "205",
    ]) {
      expect(matchesTcgCardQuery(rocketMewtwoPromo, q)).toBe(true);
    }

    const candidates = buildCardImageCandidates({
      image: undefined,
      setId: "svp",
      localId: "205",
      serie: "sv",
      preferPt: true,
      quality: "low",
    });
    expect(candidates).toContain("https://assets.tcgdex.net/en/sv/svp/205/low.webp");
    expect(candidates).toContain(
      "https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/SVP/SVP_EN_205.png",
    );

    const thumbCandidatesWithSyntheticPrimary = buildCardImageCandidates({
      image: rocketMewtwoPromo.image,
      setId: rocketMewtwoPromo.setId,
      localId: rocketMewtwoPromo.localId,
      serie: rocketMewtwoPromo.serie,
      preferPt: true,
      quality: "low",
    });
    expect(thumbCandidatesWithSyntheticPrimary).toContain(
      "https://assets.pokemon.com/static-assets/content-assets/cms2/img/cards/web/SVP/SVP_EN_205.png",
    );
    expect(thumbCandidatesWithSyntheticPrimary).toContain(
      "https://assets.tcgdex.net/en/sv/svp/205/low.webp",
    );
  });

  it("identifica espécies por nome com fronteira exata (incluindo variantes e sem falsos positivos)", () => {
    expect(matchesPokemonSpeciesName("Mantine", { name: "Mantine" })).toBe(true);
    expect(matchesPokemonSpeciesName("Steelix", { name: "Steelix" })).toBe(true);
    expect(matchesPokemonSpeciesName("Mega Rayquaza ex", { name: "Rayquaza" })).toBe(true);
    expect(matchesPokemonSpeciesName("Rotom Calor ex", { name: "Rotom" })).toBe(true);
    expect(matchesPokemonSpeciesName("Heat Rotom ex", { name: "Rotom" })).toBe(true);
    expect(
      matchesPokemonSpeciesName("Presa Grande ex", {
        name: "Presa Grande",
        nameEn: "Great Tusk",
      }),
    ).toBe(true);
    expect(
      matchesPokemonSpeciesName("Great Tusk ex", {
        name: "Presa Grande",
        nameEn: "Great Tusk",
      }),
    ).toBe(true);
    expect(matchesPokemonSpeciesName("M-Mewtwo EX", { name: "Mewtwo" })).toBe(true);
    expect(matchesPokemonSpeciesName("Mew-EX", { name: "Mew" })).toBe(true);
    expect(matchesPokemonSpeciesName("Jangmo-o", { name: "Jangmo-o" })).toBe(true);
    expect(matchesPokemonSpeciesName("Ho-Oh ex", { name: "Ho-Oh" })).toBe(true);
    expect(matchesPokemonSpeciesName("Mr. Mime", { name: "Mr. Mime" })).toBe(true);
    expect(matchesPokemonSpeciesName("Nidoran♀", { name: "Nidoran♀" })).toBe(true);
    expect(matchesPokemonSpeciesName("Nidoran♂", { name: "Nidoran♂" })).toBe(true);
    expect(matchesPokemonSpeciesName("Pikachu & Zekrom-GX", { name: "Pikachu" })).toBe(true);
    expect(matchesPokemonSpeciesName("Pikachu & Zekrom-GX", { name: "Zekrom" })).toBe(true);

    // Casos negativos (não pode confundir prefixos ou evoluções)
    expect(matchesPokemonSpeciesName("Mewtwo", { name: "Mew" })).toBe(false);
    expect(matchesPokemonSpeciesName("Mewtwo ex da Equipe Rocket", { name: "Mew" })).toBe(false);
    expect(matchesPokemonSpeciesName("M-Mewtwo EX", { name: "Mew" })).toBe(false);
    expect(matchesPokemonSpeciesName("Porygon2", { name: "Porygon" })).toBe(false);
    expect(matchesPokemonSpeciesName("Porygon-Z", { name: "Porygon" })).toBe(false);
    expect(matchesPokemonSpeciesName("Steelix", { name: "Onix" })).toBe(false);
    expect(matchesPokemonSpeciesName("Mantyke", { name: "Mantine" })).toBe(false);
    expect(matchesPokemonSpeciesName("Mime Jr.", { name: "Mr. Mime" })).toBe(false);
  });

  it("expõe sigla DLR (Reinado Delta me06) para Mantine 025/103 e Steelix 052/103", () => {
    const mantineDlr = buildTcgCardSummary({
      id: "me06-025",
      localId: "025",
      name: "Mantine",
      nameEn: "Mantine",
      image: "https://assets.tcgdex.net/pt/me/me06/025",
      lang: "pt",
      hasPtImage: true,
      setMeta: {
        namePt: "Reinado Delta",
        nameEn: "Delta Reign",
        abbreviation: "DLR",
        officialCount: 103,
        orderIndex: 220,
      },
    });

    const steelixDlr = buildTcgCardSummary({
      id: "me06-052",
      localId: "052",
      name: "Steelix",
      nameEn: "Steelix",
      image: "https://assets.tcgdex.net/pt/me/me06/052",
      lang: "pt",
      hasPtImage: true,
      setMeta: {
        namePt: "Reinado Delta",
        nameEn: "Delta Reign",
        abbreviation: "DLR",
        officialCount: 103,
        orderIndex: 220,
      },
    });

    expect(mantineDlr.setCode).toBe("DLR");
    expect(mantineDlr.displayNumber).toBe("025/103");
    for (const q of ["DLR", "dlr 025", "dlr 025/103", "25/103", "reinado delta", "delta reign"]) {
      expect(matchesTcgCardQuery(mantineDlr, q)).toBe(true);
    }

    expect(steelixDlr.setCode).toBe("DLR");
    expect(steelixDlr.displayNumber).toBe("052/103");
    for (const q of ["DLR", "dlr 52", "052/103", "reinado delta"]) {
      expect(matchesTcgCardQuery(steelixDlr, q)).toBe(true);
    }
  });
});
