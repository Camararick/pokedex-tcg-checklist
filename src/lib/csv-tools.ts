import { GENERATION_MAP, POKEDEX, POKEMON_TYPES } from "@/data/pokedex";
import type { CustomBinderPosition } from "@/lib/binder-layout";
import type { CardDetails } from "@/lib/local-store";

function csvEscape(value: string): string {
  if (/[",\n\r;]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportBinderToCsv(
  collected: Record<string, CardDetails>,
  customPositions?: Record<string, CustomBinderPosition>,
): string {
  const header = [
    "Numero",
    "Nome_ptBR",
    "Nome_Original",
    "Geracao",
    "Regiao",
    "Tipos",
    "Possui",
    "Idioma",
    "Raridade",
    "Reverse_Holo",
    "Primeira_Edicao",
    "Quero_Upgrade",
    "Para_Troca",
    "Colecao_Set",
    "Carta_TCG_ID",
    "Carta_TCG_Imagem",
    "Observacoes",
    "Pasta_Personalizada",
    "Pagina_Personalizada",
  ];
  const lines = [header.join(",")];

  for (const p of POKEDEX) {
    const details = collected[String(p.id)];
    const customPos = customPositions?.[String(p.id)];
    const has = Boolean(details);
    const genInfo = GENERATION_MAP[p.gen];
    const tipos = p.types.map((t) => POKEMON_TYPES[t].label).join(" / ");
    lines.push(
      [
        String(p.id).padStart(4, "0"),
        p.name,
        p.nameEn ?? p.name,
        `Gen ${p.gen}`,
        genInfo?.region ?? "",
        tipos,
        has ? "Sim" : "Não",
        details?.language ?? "",
        details?.rarity ?? "",
        details?.reverseHolo ? "Sim" : "",
        details?.firstEdition ? "Sim" : "",
        details?.wantUpgrade ? "Sim" : "",
        details?.forTrade ? "Sim" : "",
        details?.setName ?? "",
        details?.cardId ?? "",
        details?.cardImage ?? "",
        details?.notes ?? "",
        customPos?.binderNumber ? String(customPos.binderNumber) : "",
        customPos?.pageNumber ? String(customPos.pageNumber) : "",
      ]
        .map(csvEscape)
        .join(","),
    );
  }

  return "\uFEFF" + lines.join("\r\n");
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isTruthyCell(v: string | undefined): boolean {
  if (!v) return false;
  const norm = v.trim().toLowerCase();
  return ["sim", "yes", "true", "1", "x", "checked", "collected", "ok"].includes(norm);
}

/**
 * Importa CSV exportado por este app ou pelo pokedexchecklist.com.
 */
export function parseCsvToCollected(csvText: string): Record<string, CardDetails> {
  const clean = csvText.replace(/^\uFEFF/, "").trim();
  const rawLines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (rawLines.length < 2) {
    throw new Error("O arquivo CSV está vazio ou não possui registros.");
  }

  const delimiter = rawLines[0].includes(";") && !rawLines[0].includes(",") ? ";" : ",";
  const headers = parseCsvLine(rawLines[0], delimiter).map((h) =>
    h
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ""),
  );

  const findCol = (aliases: string[]) =>
    headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

  const colId = findCol(["numero", "number", "dex", "id", "pokedex"]);
  const colHas = findCol(["possui", "collected", "checked", "owned", "status", "tenho"]);
  const colLang = findCol(["idioma", "language", "lang"]);
  const colRarity = findCol(["raridade", "rarity"]);
  const colRev = findCol(["reverseholo", "reverse"]);
  const colFirst = findCol(["primeiraedicao", "1stedition", "firstedition", "1ed"]);
  const colUpgrade = findCol(["queroupgrade", "upgrade"]);
  const colTrade = findCol(["paratroca", "troca", "fortrade", "trade"]);
  const colSet = findCol(["colecao", "set"]);
  const colCardId = findCol(["cartatcgid", "cardid"]);
  const colCardImg = findCol(["cartatcgimagem", "cardimage"]);
  const colNotes = findCol(["observacoes", "notes", "nota"]);

  if (colId === -1) {
    throw new Error('Coluna de número da Pokédex não encontrada (ex.: "Numero" ou "Number").');
  }

  const out: Record<string, CardDetails> = {};
  const nowIso = new Date().toISOString();

  for (let i = 1; i < rawLines.length; i++) {
    const cols = parseCsvLine(rawLines[i], delimiter);
    const numMatch = (cols[colId] ?? "").match(/\d+/);
    if (!numMatch) continue;
    const id = parseInt(numMatch[0], 10);
    if (!Number.isFinite(id) || id < 1 || id > 1025) continue;

    if (colHas !== -1 && !isTruthyCell(cols[colHas])) {
      continue;
    }

    const details: CardDetails = { collectedAt: nowIso };
    if (colLang !== -1 && cols[colLang]) details.language = cols[colLang];
    if (colRarity !== -1 && cols[colRarity]) details.rarity = cols[colRarity];
    if (colRev !== -1 && isTruthyCell(cols[colRev])) details.reverseHolo = true;
    if (colFirst !== -1 && isTruthyCell(cols[colFirst])) details.firstEdition = true;
    if (colUpgrade !== -1 && isTruthyCell(cols[colUpgrade])) details.wantUpgrade = true;
    if (colTrade !== -1 && isTruthyCell(cols[colTrade])) details.forTrade = true;
    if (colSet !== -1 && cols[colSet]) details.setName = cols[colSet];
    if (colCardId !== -1 && cols[colCardId]) details.cardId = cols[colCardId];
    if (colCardImg !== -1 && cols[colCardImg]?.startsWith("https://")) {
      details.cardImage = cols[colCardImg];
    }
    if (colNotes !== -1 && cols[colNotes]) details.notes = cols[colNotes];

    out[String(id)] = details;
  }

  return out;
}

export function downloadTextFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
