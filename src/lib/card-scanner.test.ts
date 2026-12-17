import { describe, expect, it } from "vitest";
import { POKEDEX_BY_ID } from "@/data/pokedex";
import {
  computeCoverCropRect,
  matchPokemonFromOcrText,
  parseBottomCardMetadata,
  rankTcgCardsForScan,
} from "@/lib/card-scanner";
import { buildTcgCardSummary, type SetMeta } from "@/lib/tcgdex";

describe("card-scanner (OCR metadata, matching, ranking & crop)", () => {
  describe("parseBottomCardMetadata", () => {
    it("extrai coleção, número, total e idioma pt-BR de cartas modernas", () => {
      const parsed = parseBottomCardMetadata("I DLR PT 025/103 ©2025 Pokémon", "BÁSICO Mantine PS 110");
      expect(parsed).toMatchObject({
        setCode: "DLR",
        collectorNumber: "025",
        totalInSet: "103",
        detectedLanguage: "pt-BR",
        isPromo: false,
      });
    });

    it("extrai coleção, número e idioma EN de cartas internacionais", () => {
      const parsed = parseBottomCardMetadata("G SVI EN 001/198 Illus. OKACHEKE", "BASIC Pineco HP 60");
      expect(parsed).toMatchObject({
        setCode: "SVI",
        collectorNumber: "001",
        totalInSet: "198",
        detectedLanguage: "en",
        isPromo: false,
      });
    });

    it("corrige confusões comuns de OCR em frações numéricas (O->0, I/|->1)", () => {
      const parsed = parseBottomCardMetadata("I DLR PT O25/1O3");
      expect(parsed).toMatchObject({
        setCode: "DLR",
        collectorNumber: "025",
        totalInSet: "103",
      });

      const classic = parseBottomCardMetadata("| O58/1O2");
      expect(classic.collectorNumber).toBe("058");
      expect(classic.totalInSet).toBe("102");
    });

    it("reconhece promos SVP sem barra e promos com prefixo (SM108, SWSH039)", () => {
      const svp = parseBottomCardMetadata("H SVP PT 205 ©2025 Pokémon");
      expect(svp).toMatchObject({
        setCode: "SVP",
        collectorNumber: "205",
        detectedLanguage: "pt-BR",
        isPromo: true,
      });

      const sm = parseBottomCardMetadata("SM108 PROMO ©2018 Pokémon");
      expect(sm).toMatchObject({
        promoCode: "SM108",
        setCode: "SMP",
        collectorNumber: "SM108",
        isPromo: true,
      });

      const swsh = parseBottomCardMetadata("SWSH039 Black Star Promo");
      expect(swsh).toMatchObject({
        promoCode: "SWSH039",
        setCode: "SWSHP",
        collectorNumber: "SWSH039",
        isPromo: true,
      });
    });

    it("reconhece subcoleções Trainer Gallery (TG) e números clássicos", () => {
      const tg = parseBottomCardMetadata("F BRS EN TG05/TG30");
      expect(tg).toMatchObject({
        setCode: "BRS",
        collectorNumber: "TG05",
        totalInSet: "TG30",
        detectedLanguage: "en",
      });

      const cel = parseBottomCardMetadata("005/025");
      expect(cel.collectorNumber).toBe("005");
      expect(cel.totalInSet).toBe("025");
    });

    it("detecta idioma pt-BR vs EN pelo cabeçalho mesmo sem sigla PT/EN no rodapé", () => {
      expect(parseBottomCardMetadata("58/102", "BÁSICO Pikachu PS 60").detectedLanguage).toBe("pt-BR");
      expect(parseBottomCardMetadata("58/102", "BASIC Pikachu HP 60").detectedLanguage).toBe("en");
    });
  });

  describe("matchPokemonFromOcrText", () => {
    it("respeita fronteira de palavra para não confundir Mewtwo com Mew nem Steelix com Onix", () => {
      const mewtwoHits = matchPokemonFromOcrText("Mewtwo ex da Equipe Rocket PS 280");
      expect(mewtwoHits[0]?.pokemon.id).toBe(150);
      expect(mewtwoHits.some((c) => c.pokemon.id === 151)).toBe(false);

      const steelixHits = matchPokemonFromOcrText("ESTÁGIO 1 Steelix PS 180");
      expect(steelixHits[0]?.pokemon.id).toBe(208);
      expect(steelixHits.some((c) => c.pokemon.id === 95)).toBe(false);
    });

    it("encontra nomes em pt-BR compostos e com hífen", () => {
      const greatTusk = matchPokemonFromOcrText("BÁSICO Presa Grande ex PS 250");
      expect(greatTusk[0]?.pokemon.id).toBe(984);

      const porygonZ = matchPokemonFromOcrText("ESTÁGIO 2 Porygon-Z PS 150");
      expect(porygonZ[0]?.pokemon.id).toBe(474);
      expect(porygonZ.some((c) => c.pokemon.id === 137)).toBe(false);
    });

    it("corrige pequenos erros de OCR (Plkachu, Charlzard, Mantlne)", () => {
      expect(matchPokemonFromOcrText("BÁSICO Plkachu PS 60")[0]?.pokemon.id).toBe(25);
      expect(matchPokemonFromOcrText("ESTÁGIO 2 Charlzard PS 180")[0]?.pokemon.id).toBe(6);
      expect(matchPokemonFromOcrText("BÁSICO Mantlne PS 110")[0]?.pokemon.id).toBe(226);
    });

    it("retorna Nidoran♀ e Nidoran♂ quando símbolo de gênero falta no OCR", () => {
      const hits = matchPokemonFromOcrText("BÁSICO Nidoran PS 60");
      const ids = hits.map((h) => h.pokemon.id);
      expect(ids).toContain(29);
      expect(ids).toContain(32);
    });

    it("retorna vazio para texto genérico sem nome de Pokémon", () => {
      expect(matchPokemonFromOcrText("BASICO PS 70")).toEqual([]);
    });
  });

  describe("rankTcgCardsForScan", () => {
    const dlrMeta: SetMeta = {
      namePt: "Reinado Delta",
      nameEn: "Delta Reign",
      abbreviation: "DLR",
      officialCount: 103,
      serie: "me",
      orderIndex: 90,
    };

    const baseMeta: SetMeta = {
      namePt: "Coleção Básica",
      nameEn: "Base Set",
      officialCount: 102,
      serie: "base",
      orderIndex: 1,
    };

    const celMeta: SetMeta = {
      namePt: "Celebrações",
      nameEn: "Celebrations",
      abbreviation: "CEL",
      officialCount: 25,
      serie: "swsh",
      orderIndex: 55,
    };

    const smpMeta: SetMeta = {
      namePt: "Promos Sol e Lua",
      nameEn: "SM Black Star Promos",
      abbreviation: "SMP",
      serie: "sm",
      orderIndex: 35,
    };

    const svpMeta: SetMeta = {
      namePt: "Promos Escarlate e Violeta",
      nameEn: "SVP Black Star Promos",
      abbreviation: "SVP",
      serie: "sv",
      orderIndex: 75,
    };

    it("coloca Mantine DLR 025/103 em primeiro lugar", () => {
      const cards = [
        buildTcgCardSummary({
          id: "sv01-045",
          localId: "045",
          name: "Mantine",
          lang: "pt",
          hasPtImage: true,
          setMeta: { namePt: "Escarlate e Violeta", abbreviation: "SVI", officialCount: 198, orderIndex: 60 },
        }),
        buildTcgCardSummary({
          id: "me06-025",
          localId: "025",
          name: "Mantine",
          lang: "pt",
          hasPtImage: true,
          setMeta: dlrMeta,
        }),
      ];

      const ranked = rankTcgCardsForScan(cards, {
        topText: "BÁSICO Mantine PS 110",
        bottomText: "I DLR PT 025/103",
        fullText: "",
        bottom: parseBottomCardMetadata("I DLR PT 025/103", "BÁSICO Mantine PS 110"),
        variantHints: [],
        candidates: [{ pokemon: POKEDEX_BY_ID[226], score: 130, matchedBy: "topo" }],
      });

      expect(ranked[0].card.id).toBe("me06-025");
      expect(ranked[0].exactSetAndNumber).toBe(true);
    });

    it("desempata Pikachu 58/102 vs 005/025 e SM108 corretamente", () => {
      const pikachuCards = [
        buildTcgCardSummary({
          id: "cel25-5",
          localId: "005",
          name: "Pikachu",
          lang: "pt",
          hasPtImage: true,
          setMeta: celMeta,
        }),
        buildTcgCardSummary({
          id: "base1-58",
          localId: "58",
          name: "Pikachu",
          lang: "en",
          hasPtImage: false,
          setMeta: baseMeta,
        }),
        buildTcgCardSummary({
          id: "smp-SM108",
          localId: "SM108",
          name: "Pikachu do Ash",
          nameEn: "Ash's Pikachu",
          lang: "pt",
          hasPtImage: true,
          setMeta: smpMeta,
        }),
      ];

      const rank58 = rankTcgCardsForScan(pikachuCards, {
        topText: "BASIC Pikachu HP 40",
        bottomText: "58/102",
        fullText: "",
        bottom: parseBottomCardMetadata("58/102", "BASIC Pikachu HP 40"),
        variantHints: [],
        candidates: [],
      });
      expect(rank58[0].card.id).toBe("base1-58");

      const rankSm108 = rankTcgCardsForScan(pikachuCards, {
        topText: "Pikachu do Ash",
        bottomText: "SM108",
        fullText: "",
        bottom: parseBottomCardMetadata("SM108", "Pikachu do Ash"),
        variantHints: ["ash"],
        candidates: [],
      });
      expect(rankSm108[0].card.id).toBe("smp-SM108");
      expect(rankSm108[0].exactSetAndNumber).toBe(true);
    });

    it("coloca Mewtwo SVP 205 em primeiro lugar nas promos", () => {
      const mewtwoCards = [
        buildTcgCardSummary({
          id: "sv03.5-150",
          localId: "150",
          name: "Mewtwo",
          lang: "pt",
          hasPtImage: true,
          setMeta: { namePt: "151", abbreviation: "MEW", officialCount: 165, orderIndex: 62 },
        }),
        buildTcgCardSummary({
          id: "svp-205",
          localId: "205",
          name: "Mewtwo ex da Equipe Rocket",
          lang: "pt",
          hasPtImage: true,
          setMeta: svpMeta,
        }),
      ];

      const ranked = rankTcgCardsForScan(mewtwoCards, {
        topText: "Mewtwo ex da Equipe Rocket",
        bottomText: "H SVP PT 205",
        fullText: "",
        bottom: parseBottomCardMetadata("H SVP PT 205", "Mewtwo ex da Equipe Rocket"),
        variantHints: ["ex", "rocket"],
        candidates: [],
      });
      expect(ranked[0].card.id).toBe("svp-205");
      expect(ranked[0].exactSetAndNumber).toBe(true);
    });
  });

  describe("computeCoverCropRect", () => {
    it("mapeia corretamente vídeo paisagem em viewport retrato (object-fit: cover)", () => {
      const crop = computeCoverCropRect(
        1920,
        1080,
        { left: 0, top: 0, width: 400, height: 600 },
        { left: 40, top: 50, width: 320, height: 448 },
      );
      expect(crop.x).toBe(672);
      expect(crop.y).toBe(90);
      expect(crop.width).toBe(576);
      expect(crop.height).toBe(806);
    });

    it("mapeia corretamente vídeo retrato em viewport paisagem mantendo limites", () => {
      const crop = computeCoverCropRect(
        1080,
        1920,
        { left: 100, top: 50, width: 800, height: 500 },
        { left: 340, top: 70, width: 320, height: 448 },
      );
      expect(crop.x).toBeGreaterThanOrEqual(0);
      expect(crop.y).toBeGreaterThanOrEqual(0);
      expect(crop.x + crop.width).toBeLessThanOrEqual(1080);
      expect(crop.y + crop.height).toBeLessThanOrEqual(1920);
    });
  });
});
