import { describe, expect, it } from "vitest";
import { POKEDEX_BY_ID } from "@/data/pokedex";
import {
  computeCoverCropRect,
  extractVariantHints,
  matchPokemonFromOcrText,
  parseBottomCardMetadata,
  partitionOcrLinesByCardZones,
  rankTcgCardsForScan,
  sanitizeOcrTitleForMatching,
  stripEvolutionSourceClauses,
} from "@/lib/card-scanner";
import { parseGeminiCardResponse } from "@/lib/gemini-card-vision";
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

    it("lê frações em rodapés ruidosos de cartas brilhantes Full Art/SIR e recupera sigla com 1 erro", () => {
      const fa = parseBottomCardMetadata("MEME 200/167A");
      expect(fa.collectorNumber).toBe("200");
      expect(fa.totalInSet).toBe("167");

      const megaFoot = parseBottomCardMetadata("DEER003/132/");
      expect(megaFoot.collectorNumber).toBe("003");
      expect(megaFoot.totalInSet).toBe("132");

      const fuzzySet = parseBottomCardMetadata("H TWN PT 130/167");
      expect(fuzzySet.setCode).toBe("TWM");
      expect(fuzzySet.collectorNumber).toBe("130");
      expect(fuzzySet.totalInSet).toBe("167");

      const gluedSet = parseBottomCardMetadata("MEGPT 003/132");
      expect(gluedSet).toMatchObject({
        setCode: "MEG",
        collectorNumber: "003",
        totalInSet: "132",
        detectedLanguage: "pt-BR",
      });

      const starAsZero = parseBottomCardMetadata("130/1670");
      expect(starAsZero).toMatchObject({
        collectorNumber: "130",
        totalInSet: "167",
      });
    });

    it("não confunde preposição 'por' em minúsculas com a coleção POR", () => {
      const attackText = parseBottomCardMetadata("por ataques do seu oponente 70/100");
      expect(attackText.setCode).toBeUndefined();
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

  describe("matchPokemonFromOcrText (incluindo EX, Mega, Evolui de e proteção de nomes)", () => {
    it("respeita fronteira de palavra para não confundir Mewtwo com Mew nem Steelix com Onix", () => {
      const mewtwoHits = matchPokemonFromOcrText("Mewtwo ex da Equipe Rocket PS 280");
      expect(mewtwoHits[0]?.pokemon.id).toBe(150);
      expect(mewtwoHits.some((c) => c.pokemon.id === 151)).toBe(false);

      const steelixHits = matchPokemonFromOcrText("ESTÁGIO 1 Steelix PS 180");
      expect(steelixHits[0]?.pokemon.id).toBe(208);
      expect(steelixHits.some((c) => c.pokemon.id === 95)).toBe(false);
    });

    it("mapeia cartas EX e ignorando 'Evolui de...' (Dragapult ex -> Dragapult normal, sem pegar Drakloak)", () => {
      const clean = matchPokemonFromOcrText("ESTÁGIO 2 Dragapult ex PS 320\nEvolui de Drakloak");
      expect(clean[0]?.pokemon.id).toBe(887);
      expect(clean.some((c) => c.pokemon.id === 886)).toBe(false);

      const noisyTera = matchPokemonFromOcrText(
        "“ Dragapult&X Ã. 7”",
        "uBroluide Drakloak — era Cabeçada a Jato 70",
      );
      expect(noisyTera[0]?.pokemon.id).toBe(887);

      const splitTitle = matchPokemonFromOcrText("<D ragapult ex PA,");
      expect(splitTitle[0]?.pokemon.id).toBe(887);

      const gluedBorder = matchPokemonFromOcrText("sqDragapuleo ge | <QDragapultOA");
      expect(gluedBorder[0]?.pokemon.id).toBe(887);
    });

    it("mapeia cartas Mega e M-EX para o Pokémon normal da Pokédex (Mega Venusaur ex -> Venusaur)", () => {
      const megaRegular = matchPokemonFromOcrText(
        "ESTÁGIO 2 Mega Venusaur ex PS 380",
        "Evolui de Ivysaur\nA forma Megaevoluída de Venusaur",
      );
      expect(megaRegular[0]?.pokemon.id).toBe(3);
      expect(megaRegular.some((c) => c.pokemon.id === 2)).toBe(false);

      const megaYellowOcr = matchPokemonFromOcrText("MegalVenusaur (EX");
      expect(megaYellowOcr[0]?.pokemon.id).toBe(3);
      expect(extractVariantHints("MegalVenusaur (EX")).toContain("mega");
      expect(extractVariantHints("MegalVenusaur (EX")).toContain("ex");

      const mCharizard = matchPokemonFromOcrText("MCharizard-EX");
      expect(mCharizard[0]?.pokemon.id).toBe(6);
    });

    it("preserva nomes reais que contêm 'mega' ou 'ex' (Meganium, Yanmega, Calyrex)", () => {
      expect(sanitizeOcrTitleForMatching("Meganium")).toBe("Meganium");
      expect(sanitizeOcrTitleForMatching("Yanmega")).toBe("Yanmega");
      expect(sanitizeOcrTitleForMatching("Calyrex")).toBe("Calyrex");
      expect(matchPokemonFromOcrText("ESTÁGIO 2 Meganium PS 150")[0]?.pokemon.id).toBe(154);
      expect(matchPokemonFromOcrText("ESTÁGIO 1 Yanmega ex PS 280")[0]?.pokemon.id).toBe(469);
      expect(matchPokemonFromOcrText("BÁSICO Calyrex PS 110")[0]?.pokemon.id).toBe(898);
      expect(stripEvolutionSourceClauses("A forma Megaevoluída de Venusaur")).toContain("Venusaur");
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

  describe("partitionOcrLinesByCardZones (ML Kit nativo)", () => {
    it("separa título, sub-banner Mega e prioriza rodapé esquerdo acima da caixa de regra ex", () => {
      const zones = partitionOcrLinesByCardZones([
        { text: "Dragapult ex", left: 0.2, top: 0.04, width: 0.4, height: 0.05 },
        { text: "Evolui de Drakloak", left: 0.2, top: 0.10, width: 0.3, height: 0.03 },
        { text: "A forma Megaevoluída de Dragapult", left: 0.55, top: 0.14, width: 0.35, height: 0.03 },
        { text: "Regra dos Pokémon ex", left: 0.48, top: 0.88, width: 0.4, height: 0.03 },
        { text: "H TWM PT 130/167", left: 0.05, top: 0.93, width: 0.28, height: 0.03 },
      ]);

      expect(zones.topText).toBe("Dragapult ex");
      expect(zones.extraText).not.toContain("Drakloak");
      expect(zones.megaBannerText).toContain("Megaevoluída");
      expect(zones.bottomText.startsWith("H TWM PT 130/167")).toBe(true);
    });
  });

  describe("parseGeminiCardResponse (IA gratuita opcional)", () => {
    it("faz parse de JSON com markdown fence para cartas Mega/EX sem cartão", () => {
      const parsed = parseGeminiCardResponse(`\`\`\`json
{
  "basePokemonName": "Venusaur",
  "cardTitle": "Mega Venusaur ex",
  "setCode": "meg",
  "collectorNumber": "003/132",
  "promoCode": null,
  "language": "pt-BR",
  "isPromo": false,
  "isMega": true,
  "isEx": true
}
\`\`\``);
      expect(parsed).toMatchObject({
        basePokemonName: "Venusaur",
        cardTitle: "Mega Venusaur ex",
        setCode: "MEG",
        collectorNumber: "003",
        totalInSet: "132",
        language: "pt-BR",
      });
      expect(parsed?.variantHints).toContain("mega");
      expect(parsed?.variantHints).toContain("ex");
    });

    it("retorna null quando resposta não possui dados válidos", () => {
      expect(parseGeminiCardResponse("sem json")).toBeNull();
      expect(parseGeminiCardResponse("{}")).toBeNull();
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
