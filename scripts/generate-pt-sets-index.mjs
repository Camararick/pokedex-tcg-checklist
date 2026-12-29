import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const TARBALL_URL = "https://codeload.github.com/tcgdex/cards-database/tar.gz/refs/heads/master";
const OUTPUT_PATH = path.join(ROOT, "src", "data", "pt-sets-index.json");

const EXCLUDED_SET_IDS = new Set([
  "smp",
  "swshp",
  "svp",
  "mep",
  "xyp",
  "bwp",
  "dpp",
  "hgssp",
  "basep",
  "np",
  "fut2020",
  "miscp",
  "sve",
  "mee",
  "xy0",
]);

const SUBSET_PARENT_MAP = {
  sma: "sm115",
  "swsh4.5sv": "swsh4.5",
  cel25cc: "cel25",
  swsh9tg: "swsh9",
  swsh10tg: "swsh10",
  swsh11tg: "swsh11",
  swsh12tg: "swsh12",
  "swsh12.5gg": "swsh12.5",
  "30th-c": "30th",
};

const EXCLUDED_NAME_RE = /promo|mcdonald|trainer kit|my first battle|\bpop\s/i;

const ALLOWED_ERAS = new Set(["me", "sv", "swsh", "sm", "xy", "bw", "hgss", "dp", "ex", "base"]);

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getPropertyKeyName(prop) {
  if (!prop.name) return null;
  if (ts.isIdentifier(prop.name)) return prop.name.text;
  if (ts.isStringLiteral(prop.name) || ts.isNoSubstitutionTemplateLiteral(prop.name)) {
    return prop.name.text;
  }
  return null;
}

function unwrapExpression(expr) {
  let cur = expr;
  while (
    cur &&
    (ts.isParenthesizedExpression(cur) ||
      ts.isAsExpression(cur) ||
      ts.isSatisfiesExpression?.(cur) ||
      ts.isNonNullExpression(cur))
  ) {
    cur = cur.expression;
  }
  return cur;
}

function getExportedObjectLiteral(sourceText, fileName) {
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const constObjects = new Map();
  let defaultExpr = null;

  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          const unwrapped = unwrapExpression(decl.initializer);
          if (unwrapped && ts.isObjectLiteralExpression(unwrapped)) {
            constObjects.set(decl.name.text, unwrapped);
          }
        }
      }
    } else if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
      defaultExpr = unwrapExpression(stmt.expression);
    }
  }

  if (!defaultExpr) return null;
  if (ts.isObjectLiteralExpression(defaultExpr)) return defaultExpr;
  if (ts.isIdentifier(defaultExpr)) return constObjects.get(defaultExpr.text) ?? null;
  return null;
}

function getProp(obj, key) {
  if (!obj) return undefined;
  for (const prop of obj.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    if (getPropertyKeyName(prop) === key) {
      return unwrapExpression(prop.initializer);
    }
  }
  return undefined;
}

function getStringValue(expr) {
  const u = unwrapExpression(expr);
  if (!u) return undefined;
  if (ts.isStringLiteral(u) || ts.isNoSubstitutionTemplateLiteral(u)) {
    return u.text;
  }
  return undefined;
}

function getNumberArray(expr) {
  const u = unwrapExpression(expr);
  if (!u || !ts.isArrayLiteralExpression(u)) return [];
  const nums = [];
  for (const el of u.elements) {
    const item = unwrapExpression(el);
    if (item && ts.isNumericLiteral(item)) {
      const n = Number(item.text);
      if (Number.isInteger(n) && n >= 1 && n <= 1025) {
        nums.push(n);
      }
    }
  }
  return nums;
}

function getLocalizedString(obj, key, lang) {
  const sub = getProp(obj, key);
  if (!sub) return undefined;
  if (ts.isObjectLiteralExpression(sub)) {
    return getStringValue(getProp(sub, lang));
  }
  return getStringValue(sub);
}

function loadSetAbbreviationsFromProject() {
  const filePath = path.join(ROOT, "src", "lib", "tcgdex.ts");
  const content = fs.readFileSync(filePath, "utf8");
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const abbrs = {};

  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name)) continue;
      if (
        decl.name.text !== "OFFICIAL_SET_ABBREVIATIONS" &&
        decl.name.text !== "EXTRA_SET_ABBREVIATIONS"
      ) {
        continue;
      }
      const obj = unwrapExpression(decl.initializer);
      if (!obj || !ts.isObjectLiteralExpression(obj)) continue;
      for (const prop of obj.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        const k = getPropertyKeyName(prop);
        const v = getStringValue(prop.initializer);
        if (k && v) {
          abbrs[k] = v;
        }
      }
    }
  }
  return abbrs;
}

function loadPokedexNameLookup() {
  const filePath = path.join(ROOT, "src", "data", "pokedex.ts");
  const content = fs.readFileSync(filePath, "utf8");
  const lookup = new Map();

  // Matches RAW_POKEDEX rows: [id,"name",gen,["type",...],"nameEn"?]
  const rowRe = /\[\s*(\d+)\s*,\s*"([^"]+)"\s*,\s*\d+\s*,\s*\[[^\]]*\](?:\s*,\s*"([^"]+)")?\s*\]/g;
  let m;
  while ((m = rowRe.exec(content)) !== null) {
    const id = Number(m[1]);
    if (!Number.isInteger(id) || id < 1 || id > 1025) continue;
    const namePt = normalizeText(m[2]);
    if (namePt) lookup.set(namePt, id);
    if (m[3]) {
      const nameEn = normalizeText(m[3]);
      if (nameEn) lookup.set(nameEn, id);
    }
  }

  return lookup;
}

function resolveDexIdsByName(nameEn, namePt, lookup) {
  const candidates = [nameEn, namePt].filter(Boolean);
  for (const raw of candidates) {
    let n = normalizeText(raw);
    if (lookup.has(n)) return [lookup.get(n)];

    n = n
      .replace(/^(radiant|shining|dark|light|rocket's|team rocket's|misty's|brock's|erika's|blaine's|giovanni's|sabrina's|koga's|lt\. surge's|alolan|galarian|hisuian|paldean|origin forme|mega|m|primal|dawn wings|dusk mane|ultra|ice rider|shadow rider|bloodmoon|single strike|rapid strike|flying|surfing|armored|detective|black|white|gigantamax|hisui)\s+/gi, "")
      .replace(/\s+(ex|gx|v|vmax|vstar|lv\.?\s*x|break|prime|legend|star|δ|delta|turbo|mega|gl|fb|c|g|4|e4|sp|x|y|z)$/gi, "")
      .replace(/\s+(ex|gx|v|vmax|vstar|lv\.?\s*x|break)$/gi, "")
      .trim();

    if (lookup.has(n)) return [lookup.get(n)];
  }
  return [];
}

function normalizeRarityBucket(rarityRaw, isSubsetCard) {
  if (isSubsetCard) return 4;
  if (!rarityRaw) return null;
  const r = rarityRaw.trim().toLowerCase();

  if (r === "none" || r === "promo") return null;

  // 0: Common
  if (r === "common") return 0;

  // 1: Uncommon
  if (r === "uncommon") return 1;

  // 2: Rare / Holo Rare
  if (
    r === "rare" ||
    r === "rare holo" ||
    r === "holo rare" ||
    r === "rare holo lv.x" ||
    r === "classic collection" ||
    r === "one diamond" ||
    r === "two diamond"
  ) {
    return 2;
  }

  // 3: Double Rare / ex / V / VMAX / VSTAR / GX / EX / ACE SPEC / Radiant / Shiny
  if (
    r === "double rare" ||
    r === "holo rare v" ||
    r === "holo rare vmax" ||
    r === "holo rare vstar" ||
    r === "holo rare ex" ||
    r === "holo rare gx" ||
    r === "ace spec rare" ||
    r === "radiant rare" ||
    r === "amazing rare" ||
    r === "rare prime" ||
    r === "legend" ||
    r === "shiny rare" ||
    r === "shiny ultra rare" ||
    r === "mega attack rare" ||
    r === "break" ||
    r === "rare break" ||
    r === "rare holo star" ||
    r === "prism star"
  ) {
    return 3;
  }

  // 4: Illustration Rare / Ultra Rare / Full Art / Subset
  if (
    r === "illustration rare" ||
    r === "ultra rare" ||
    r === "full art trainer" ||
    r === "shiny rare v" ||
    r === "shiny rare vmax" ||
    r === "art rare" ||
    r === "trainer gallery rare holo" ||
    r === "rare ultra" ||
    r === "rare holo ex full art"
  ) {
    return 4;
  }

  // 5: Special Illustration Rare / Hyper Rare / Secret Rare
  if (
    r === "special illustration rare" ||
    r === "hyper rare" ||
    r === "secret rare" ||
    r === "rare secret" ||
    r === "mega hyper rare" ||
    r === "black white rare" ||
    r === "futuristic rare" ||
    r === "pikachu rare" ||
    r === "rgb rare" ||
    r === "crown" ||
    r === "rare shiny gx" ||
    r === "rare shiny" ||
    r === "shiny secret" ||
    r === "rare rainbow" ||
    r === "special art rare"
  ) {
    return 5;
  }

  return "UNKNOWN";
}

function getEra(serieId) {
  if (serieId === "col") return "hgss";
  if (ALLOWED_ERAS.has(serieId)) return serieId;
  return null;
}

function getCardsPerPack(era, setId) {
  if (setId === "cel25" || setId === "det1") return 4;
  if (setId === "dv1") return 3;
  if (setId === "dc1") return 7;
  if (era === "me" || era === "sv" || era === "swsh" || era === "sm") return 6;
  if (era === "xy" || era === "bw" || era === "hgss" || era === "dp") return 5;
  if (era === "ex") return 9;
  if (era === "base") return 11;
  return 6;
}

function trimTrailingZeros(arr) {
  const copy = [...arr];
  while (copy.length > 2 && copy[copy.length - 1] === 0) {
    copy.pop();
  }
  return copy;
}

function isExcludedSet(setObj, serieId) {
  if (serieId === "tcgp") return true;
  if (EXCLUDED_SET_IDS.has(setObj.id)) return true;
  if (/^(A\d|B\d|P-A)/i.test(setObj.id)) return true;
  if (EXCLUDED_NAME_RE.test(setObj.nameEn ?? "")) return true;
  return false;
}

function parseSerieIdFromFile(serieFilePath) {
  const src = fs.readFileSync(serieFilePath, "utf8");
  const obj = getExportedObjectLiteral(src, serieFilePath);
  if (!obj) return null;
  return getStringValue(getProp(obj, "id")) ?? null;
}

function parseSetFile(setFilePath, fallbackSerieId, abbrOverrides) {
  const src = fs.readFileSync(setFilePath, "utf8");
  const obj = getExportedObjectLiteral(src, setFilePath);
  if (!obj) return null;

  const id = getStringValue(getProp(obj, "id"));
  if (!id) return null;

  const namePt = getLocalizedString(obj, "name", "pt");
  const nameEn = getLocalizedString(obj, "name", "en");
  const releaseDate = getStringValue(getProp(obj, "releaseDate")) ?? "";
  const abbrOfficial =
    getLocalizedString(obj, "abbreviations", "official") ??
    abbrOverrides[id] ??
    id.toUpperCase();

  return {
    id,
    namePt: namePt ? namePt.trim() : undefined,
    nameEn: nameEn ? nameEn.trim() : undefined,
    releaseDate,
    code: abbrOfficial.toUpperCase(),
    serieId: fallbackSerieId,
  };
}

function parseCardFile(cardFilePath) {
  const src = fs.readFileSync(cardFilePath, "utf8");
  const obj = getExportedObjectLiteral(src, cardFilePath);
  if (!obj) return null;

  const category = getStringValue(getProp(obj, "category")) ?? "";
  const rarity = getStringValue(getProp(obj, "rarity"));
  const energyType = getStringValue(getProp(obj, "energyType"));
  const dexId = getNumberArray(getProp(obj, "dexId"));
  const nameEn = getLocalizedString(obj, "name", "en");
  const namePt = getLocalizedString(obj, "name", "pt");

  return {
    category,
    rarity,
    energyType,
    dexId,
    nameEn,
    namePt,
  };
}

function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tcgdex-sets-"));
  const tarballPath = path.join(tmpDir, "cards-database.tar.gz");
  const extractDir = path.join(tmpDir, "extract");
  fs.mkdirSync(extractDir, { recursive: true });

  try {
    console.log(`[sets-index] Baixando ${TARBALL_URL}...`);
    execFileSync("curl", ["-fsSL", "-o", tarballPath, TARBALL_URL], { stdio: "inherit" });

    console.log("[sets-index] Extraindo arquivos data/...");
    execFileSync(
      "tar",
      ["-xzf", tarballPath, "-C", extractDir, "--wildcards", "*/data/*"],
      { stdio: "inherit" },
    );

    const rootEntries = fs.readdirSync(extractDir);
    if (rootEntries.length === 0) {
      throw new Error("Tarball extraído vazio");
    }
    const dataDir = path.join(extractDir, rootEntries[0], "data");
    if (!fs.existsSync(dataDir)) {
      throw new Error(`Diretório data/ não encontrado em ${dataDir}`);
    }

    const abbrOverrides = loadSetAbbreviationsFromProject();
    const pokedexLookup = loadPokedexNameLookup();
    console.log(`[sets-index] Lookup Pokédex carregado (${pokedexLookup.size} nomes).`);

    // 1. Discover all series and set files first
    const allSets = new Map(); // setId -> { meta, cardsDir }
    const serieEntries = fs.readdirSync(dataDir, { withFileTypes: true });

    for (const entry of serieEntries) {
      if (!entry.isDirectory()) continue;
      const serieName = entry.name;
      const serieDir = path.join(dataDir, serieName);
      const serieTsPath = path.join(dataDir, `${serieName}.ts`);
      if (!fs.existsSync(serieTsPath)) continue;

      const serieId = parseSerieIdFromFile(serieTsPath);
      if (!serieId) continue;

      const items = fs.readdirSync(serieDir, { withFileTypes: true });
      for (const item of items) {
        if (!item.isFile() || !item.name.endsWith(".ts")) continue;
        const setBaseName = item.name.slice(0, -3);
        const setFilePath = path.join(serieDir, item.name);
        const cardsDir = path.join(serieDir, setBaseName);

        const parsed = parseSetFile(setFilePath, serieId, abbrOverrides);
        if (!parsed) continue;

        allSets.set(parsed.id, {
          meta: parsed,
          cardsDir: fs.existsSync(cardsDir) && fs.statSync(cardsDir).isDirectory() ? cardsDir : null,
        });
      }
    }

    console.log(`[sets-index] Total de sets encontrados no repositório: ${allSets.size}`);

    // 2. Determine physical pt-BR parent sets to keep
    const includedSets = new Map(); // setId -> output accumulator
    for (const [setId, info] of allSets.entries()) {
      if (setId in SUBSET_PARENT_MAP) continue;
      if (!info.meta.namePt) continue;
      if (isExcludedSet(info.meta, info.meta.serieId)) continue;

      const era = getEra(info.meta.serieId);
      if (!era) continue;

      includedSets.set(setId, {
        id: info.meta.id,
        name: info.meta.namePt,
        code: info.meta.code,
        era,
        releaseDate: info.meta.releaseDate,
        cardsPerPack: getCardsPerPack(era, info.meta.id),
        hasSubset: false,
        pool: [0, 0, 0, 0, 0, 0],
        speciesMap: new Map(), // dexId -> [c, u, r, dr, ir, sr]
        rawPokemonCards: [], // used only if standard rarities yield all-zero pool
      });
    }

    // 3. Parse cards for included sets AND their merged subsets
    const unknownRarities = new Map();

    function processSetCards(sourceSetId, targetAcc, isSubset) {
      const info = allSets.get(sourceSetId);
      if (!info || !info.cardsDir) return;
      const files = fs
        .readdirSync(info.cardsDir, { withFileTypes: true })
        .filter((f) => f.isFile() && f.name.endsWith(".ts"));

      for (const file of files) {
        const card = parseCardFile(path.join(info.cardsDir, file.name));
        if (!card) continue;

        // Ignore basic energy cards
        if (card.category === "Energy" && card.energyType === "Normal") continue;

        const isPokemon = card.category === "Pokemon";
        let dexIds = [];
        if (isPokemon) {
          if (card.dexId.length > 0) {
            dexIds = Array.from(new Set(card.dexId));
          } else {
            dexIds = resolveDexIdsByName(card.nameEn, card.namePt, pokedexLookup);
          }
          targetAcc.rawPokemonCards.push({ dexIds, rarity: card.rarity });
        }

        const bucket = normalizeRarityBucket(card.rarity, isSubset);
        if (bucket === "UNKNOWN") {
          const key = card.rarity.trim();
          unknownRarities.set(key, (unknownRarities.get(key) ?? 0) + 1);
          continue;
        }
        if (bucket === null) continue;

        targetAcc.pool[bucket] += 1;
        if (isSubset) targetAcc.hasSubset = true;

        if (isPokemon && dexIds.length > 0) {
          for (const dex of dexIds) {
            let counts = targetAcc.speciesMap.get(dex);
            if (!counts) {
              counts = [0, 0, 0, 0, 0, 0];
              targetAcc.speciesMap.set(dex, counts);
            }
            counts[bucket] += 1;
          }
        }
      }
    }

    for (const [setId, acc] of includedSets.entries()) {
      processSetCards(setId, acc, false);
    }

    for (const [subsetId, parentId] of Object.entries(SUBSET_PARENT_MAP)) {
      const parentAcc = includedSets.get(parentId);
      if (!parentAcc) continue;
      if (!allSets.has(subsetId)) continue;
      processSetCards(subsetId, parentAcc, true);
    }

    // 4. Special mini-sets with zero standard rarities fallback to R (bucket 2) for Pokémon cards
    for (const acc of includedSets.values()) {
      const totalPool = acc.pool.reduce((s, n) => s + n, 0);
      if (totalPool === 0 && acc.rawPokemonCards.length > 0) {
        for (const p of acc.rawPokemonCards) {
          if (p.dexIds.length === 0) continue;
          acc.pool[2] += 1;
          for (const dex of p.dexIds) {
            let counts = acc.speciesMap.get(dex);
            if (!counts) {
              counts = [0, 0, 0, 0, 0, 0];
              acc.speciesMap.set(dex, counts);
            }
            counts[2] += 1;
          }
        }
      }
    }

    if (unknownRarities.size > 0) {
      console.error("[sets-index] Raridades não mapeadas:");
      for (const [r, count] of [...unknownRarities.entries()].sort((a, b) => b[1] - a[1])) {
        console.error(`  - "${r}": ${count}`);
      }
    }

    const finalSets = [];
    for (const acc of includedSets.values()) {
      const totalPool = acc.pool.reduce((s, n) => s + n, 0);
      if (totalPool === 0 || acc.speciesMap.size === 0) {
        console.warn(`[sets-index] Ignorando set vazio: ${acc.id} (${acc.name})`);
        continue;
      }

      const species = [...acc.speciesMap.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([dexId, counts]) => trimTrailingZeros([dexId, ...counts]));

      const entry = {
        id: acc.id,
        name: acc.name,
        code: acc.code,
        era: acc.era,
        releaseDate: acc.releaseDate,
        cardsPerPack: acc.cardsPerPack,
        pool: acc.pool,
        species,
      };
      if (acc.hasSubset) entry.hasSubset = true;
      finalSets.push(entry);
    }

    finalSets.sort((a, b) => {
      if (a.releaseDate !== b.releaseDate) {
        return b.releaseDate.localeCompare(a.releaseDate);
      }
      return b.id.localeCompare(a.id);
    });

    const output = {
      generatedAt: new Date().toISOString().slice(0, 10),
      source: "tcgdex/cards-database",
      sets: finalSets,
    };

    const jsonStr = JSON.stringify(output);
    fs.writeFileSync(OUTPUT_PATH, jsonStr, "utf8");

    console.log(
      `[sets-index] Gerado ${OUTPUT_PATH} com ${finalSets.length} coleções (${(Buffer.byteLength(jsonStr, "utf8") / 1024).toFixed(1)} KB).`,
    );

    const checkIds = ["me06", "sv08", "swsh12.5", "sm115", "base1", "cel25", "det1"];
    for (const cid of checkIds) {
      const s = finalSets.find((item) => item.id === cid);
      if (s) {
        console.log(
          `  ✓ ${s.id} (${s.name}) [${s.code}] era=${s.era} pack=${s.cardsPerPack} subset=${Boolean(s.hasSubset)} pool=${JSON.stringify(s.pool)} species=${s.species.length}`,
        );
      } else {
        console.warn(`  ✗ ${cid} não encontrado!`);
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
