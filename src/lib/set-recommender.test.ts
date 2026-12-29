import { describe, expect, it } from "vitest";
import { POKEDEX } from "@/data/pokedex";
import type { CardDetails } from "@/lib/local-store";
import {
  PT_SETS,
  PT_SETS_INDEX_META,
  calcBucketHitProb,
  calcSpeciesUnitProb,
  getBrazilianPackSlots,
  rankSetsForMissingPokemon,
  rankSetsForSinglePokemon,
} from "@/lib/set-recommender";

describe("pt-sets-index & set-recommender (boosters pt-BR)", () => {
  it("contém índice estático pt-BR válido sem sets Pocket ou promos", () => {
    expect(PT_SETS_INDEX_META.totalSets).toBeGreaterThanOrEqual(85);
    expect(PT_SETS.length).toBe(PT_SETS_INDEX_META.totalSets);

    const ids = new Set(PT_SETS.map((s) => s.id));
    expect(ids.has("me06")).toBe(true); // Reinado Delta
    expect(ids.has("sv08")).toBe(true); // Fagulhas Impetuosas
    expect(ids.has("swsh12.5")).toBe(true); // Realeza Absoluta
    expect(ids.has("sm115")).toBe(true); // Destinos Ocultos
    expect(ids.has("base1")).toBe(true); // Coleção Básica

    // Excluded Pocket and promo sets
    expect(ids.has("A1")).toBe(false);
    expect(ids.has("B1a")).toBe(false);
    expect(ids.has("P-A")).toBe(false);
    expect(ids.has("svp")).toBe(false);
    expect(ids.has("swshp")).toBe(false);
    expect(ids.has("smp")).toBe(false);
    expect(ids.has("mep")).toBe(false);
    expect(ids.has("sve")).toBe(false);

    // Merged subsets flagged on parent
    expect(PT_SETS.find((s) => s.id === "swsh12.5")?.hasSubset).toBe(true);
    expect(PT_SETS.find((s) => s.id === "sm115")?.hasSubset).toBe(true);
  });

  it("evita NaN/Infinity em todas as coleções e respeita limites [0, 1]", () => {
    for (const set of PT_SETS) {
      const slots = getBrazilianPackSlots(set);
      expect(Number.isFinite(slots.revDraws)).toBe(true);
      expect(slots.revDraws).toBeGreaterThanOrEqual(0);
      for (const d of slots.draws) {
        expect(Number.isFinite(d)).toBe(true);
        expect(d).toBeGreaterThanOrEqual(0);
      }

      for (const counts of set.speciesMap.values()) {
        const pPack = calcSpeciesUnitProb(set, counts, "packs");
        const pBulk = calcSpeciesUnitProb(set, counts, "bulk");
        expect(Number.isFinite(pPack)).toBe(true);
        expect(Number.isFinite(pBulk)).toBe(true);
        expect(pPack).toBeGreaterThanOrEqual(0);
        expect(pPack).toBeLessThanOrEqual(1);
        expect(pBulk).toBeGreaterThanOrEqual(0);
        expect(pBulk).toBeLessThanOrEqual(1);
      }
    }
  });

  it("calcula probabilidade de bucket corretamente, incluindo fração de slot com pool unitário", () => {
    expect(calcBucketHitProb(100, 0, 3)).toBe(0);
    expect(calcBucketHitProb(0, 1, 3)).toBe(0);
    expect(calcBucketHitProb(5, 5, 1)).toBe(1);
    // Regression: 1 Secret Rare in a 1-card bucket with 1.5% slot chance must NOT return 100%
    expect(calcBucketHitProb(1, 1, 0.015)).toBeCloseTo(0.015, 6);
    const p1 = calcBucketHitProb(50, 1, 1);
    const p3 = calcBucketHitProb(50, 1, 3);
    expect(p1).toBeCloseTo(1 / 50, 6);
    expect(p3).toBeCloseTo(3 / 50, 6);
  });

  it("trata sets especiais sem cartas Comuns (ex.: Celebrações cel25) sem divisão por zero", () => {
    const cel = PT_SETS.find((s) => s.id === "cel25");
    expect(cel).toBeDefined();
    if (!cel) return;
    expect(cel.pool[0]).toBe(0);

    const slots = getBrazilianPackSlots(cel);
    const totalDraws = slots.draws.reduce((sum, n) => sum + n, 0);
    expect(totalDraws).toBeCloseTo(cel.cardsPerPack, 4);

    // Pikachu (#25) está em cel25
    const pikachu = cel.speciesMap.get(25);
    expect(pikachu).toBeDefined();
    if (!pikachu) return;
    const pPack = calcSpeciesUnitProb(cel, pikachu, "packs");
    const pBulk = calcSpeciesUnitProb(cel, pikachu, "bulk");
    expect(pPack).toBeGreaterThan(0);
    expect(pPack).toBeLessThanOrEqual(1);
    expect(pBulk).toBe(0);
  });

  it("cresce monotonicamente conforme aumenta a quantidade de boosters (1 < 6 < 20 < 36)", () => {
    const r1 = rankSetsForSinglePokemon(25, { buyMode: "packs", quantity: 1, era: "sv" });
    const r6 = rankSetsForSinglePokemon(25, { buyMode: "packs", quantity: 6, era: "sv" });
    const r20 = rankSetsForSinglePokemon(25, { buyMode: "packs", quantity: 20, era: "sv" });
    const r36 = rankSetsForSinglePokemon(25, { buyMode: "packs", quantity: 36, era: "sv" });

    expect(r1.length).toBeGreaterThan(0);
    const setId = r1[0].set.id;
    const p1 = r1.find((r) => r.set.id === setId)!.probInQty;
    const p6 = r6.find((r) => r.set.id === setId)!.probInQty;
    const p20 = r20.find((r) => r.set.id === setId)!.probInQty;
    const p36 = r36.find((r) => r.set.id === setId)!.probInQty;

    expect(p1).toBeLessThan(p6);
    expect(p6).toBeLessThan(p20);
    expect(p20).toBeLessThan(p36);
  });

  it("prioriza impressão Comum sobre coleção onde o Pokémon só existe como Rara/SIR", () => {
    const rankedAll = rankSetsForSinglePokemon(25, { buyMode: "packs", quantity: 6, era: "all" });
    expect(rankedAll.length).toBeGreaterThan(5);
    const crz = rankedAll.find((r) => r.set.id === "swsh12.5");
    const bw1 = rankedAll.find((r) => r.set.id === "bw1");
    expect(crz).toBeDefined();
    expect(bw1).toBeDefined();
    expect(crz!.singleUnitProb).toBeLessThan(0.15);
    expect(bw1!.singleUnitProb).toBeLessThan(0.15);

    // Within Scarlet & Violet, a Common printing outranks sv08 (where Pikachu is DR/IR/SR-only)
    const rankedSv = rankSetsForSinglePokemon(25, { buyMode: "packs", quantity: 6, era: "sv" });
    expect(rankedSv.length).toBeGreaterThan(1);
    expect(rankedSv[0].easiestBucket).toBe(0); // Comum
    const sv08 = rankedSv.find((r) => r.set.id === "sv08");
    expect(sv08).toBeDefined();
    expect(rankedSv[0].probInQty).toBeGreaterThan(sv08!.probInQty);
  });

  it("modo Bulk exclui Pokémon apenas Raros e mantém Comuns/Incomuns", () => {
    const me06 = PT_SETS.find((s) => s.id === "me06")!;
    // Find a species in me06 that only exists in R/DR/IR/SR
    const rareOnly = [...me06.speciesMap.entries()].find(
      ([, c]) => c[0] === 0 && c[1] === 0 && c[2] + c[3] + c[4] + c[5] > 0,
    );
    expect(rareOnly).toBeDefined();
    if (rareOnly) {
      const [dexId, counts] = rareOnly;
      expect(calcSpeciesUnitProb(me06, counts, "bulk")).toBe(0);
      expect(calcSpeciesUnitProb(me06, counts, "packs")).toBeGreaterThan(0);

      const bulkRank = rankSetsForSinglePokemon(dexId, {
        buyMode: "bulk",
        quantity: 250,
        era: "me",
      });
      expect(bulkRank.some((r) => r.set.id === "me06")).toBe(false);
    }
  });

  it("rankSetsForMissingPokemon responde a collectedMap, filtro de era e geração", () => {
    const emptyCollected: Record<string, CardDetails> = {};
    const allRank = rankSetsForMissingPokemon(emptyCollected, {
      buyMode: "packs",
      quantity: 20,
      era: "recent",
    });
    expect(allRank.length).toBeGreaterThan(0);
    expect(allRank.every((r) => r.set.era === "me" || r.set.era === "sv")).toBe(true);
    expect(allRank[0].expectedNew).toBeGreaterThan(0);
    expect(allRank[0].rangeLow).toBeLessThanOrEqual(Math.ceil(allRank[0].expectedNew));
    expect(allRank[0].rangeHigh).toBeGreaterThanOrEqual(Math.floor(allRank[0].expectedNew));

    // Mark everything in top set as collected
    const topSet = allRank[0].set;
    const collectedAllTop: Record<string, CardDetails> = {};
    for (const dexId of topSet.speciesMap.keys()) {
      collectedAllTop[String(dexId)] = {};
    }
    const updatedRank = rankSetsForMissingPokemon(collectedAllTop, {
      buyMode: "packs",
      quantity: 20,
      era: "recent",
    });
    expect(updatedRank.some((r) => r.set.id === topSet.id)).toBe(false);

    // Filter Gen 1 only
    const gen1Rank = rankSetsForMissingPokemon(emptyCollected, {
      buyMode: "packs",
      quantity: 20,
      era: "all",
      genFilter: 1,
    });
    expect(gen1Rank.length).toBeGreaterThan(0);
    for (const sp of gen1Rank[0].missingSpecies) {
      expect(sp.dexId).toBeGreaterThanOrEqual(1);
      expect(sp.dexId).toBeLessThanOrEqual(151);
    }

    // Complete Pokédex -> empty result
    const fullCollected: Record<string, CardDetails> = {};
    for (const p of POKEDEX) fullCollected[String(p.id)] = {};
    expect(
      rankSetsForMissingPokemon(fullCollected, { buyMode: "packs", quantity: 20, era: "all" }),
    ).toHaveLength(0);
  });
});
