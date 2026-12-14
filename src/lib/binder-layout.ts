export type BinderLayoutPreset = "3x3" | "4x3";

export interface BinderLayoutSettings {
  preset: BinderLayoutPreset;
  /** 0 = contínuo (sem dividir em pastas físicas); ex.: 40 = pasta de 360 (3x3) ou 480 (4x3) bolsos */
  pagesPerBinder: number;
  /** Mostra 2 páginas lado a lado em telas largas (frente/verso de pasta aberta) */
  spreadMode: boolean;
  /** Exibe a etiqueta de página/slot nos cartões normais */
  showSlotBadge: boolean;
}

const BINDER_LAYOUT_KEY = "pokedex-tcg-binder-layout-v1";

export const DEFAULT_BINDER_LAYOUT: BinderLayoutSettings = {
  preset: "3x3",
  pagesPerBinder: 40,
  spreadMode: false,
  showSlotBadge: true,
};

export function loadBinderLayoutSettings(): BinderLayoutSettings {
  try {
    const raw = localStorage.getItem(BINDER_LAYOUT_KEY);
    if (!raw) return DEFAULT_BINDER_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<BinderLayoutSettings>;
    return {
      preset: parsed.preset === "4x3" ? "4x3" : "3x3",
      pagesPerBinder:
        typeof parsed.pagesPerBinder === "number" && parsed.pagesPerBinder >= 0
          ? Math.floor(parsed.pagesPerBinder)
          : DEFAULT_BINDER_LAYOUT.pagesPerBinder,
      spreadMode: Boolean(parsed.spreadMode),
      showSlotBadge: parsed.showSlotBadge !== false,
    };
  } catch {
    return DEFAULT_BINDER_LAYOUT;
  }
}

export function saveBinderLayoutSettings(settings: BinderLayoutSettings) {
  try {
    localStorage.setItem(BINDER_LAYOUT_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function getSlotsPerPage(preset: BinderLayoutPreset): number {
  return preset === "4x3" ? 12 : 9;
}

export function getColsPerPage(preset: BinderLayoutPreset): number {
  return preset === "4x3" ? 4 : 3;
}

export interface BinderSlotPosition {
  binderNumber: number;
  pageInBinder: number;
  globalPage: number;
  slotInPage: number;
  row: number;
  col: number;
  shortLabel: string;
  fullLabel: string;
}

/**
 * Calcula a posição física exata (Pasta, Página, Linha, Coluna e Slot)
 * de um Pokémon na ordem da Pokédex Nacional (1..1025).
 */
export function getPokemonBinderSlot(
  dexId: number,
  settings: BinderLayoutSettings,
): BinderSlotPosition {
  const safeIdx = Math.max(0, dexId - 1);
  const perPage = getSlotsPerPage(settings.preset);
  const cols = getColsPerPage(settings.preset);

  const globalPage = Math.floor(safeIdx / perPage) + 1;
  const zeroSlot = safeIdx % perPage;
  const slotInPage = zeroSlot + 1;
  const row = Math.floor(zeroSlot / cols) + 1;
  const col = (zeroSlot % cols) + 1;

  if (settings.pagesPerBinder > 0) {
    const binderNumber = Math.floor((globalPage - 1) / settings.pagesPerBinder) + 1;
    const pageInBinder = ((globalPage - 1) % settings.pagesPerBinder) + 1;
    return {
      binderNumber,
      pageInBinder,
      globalPage,
      slotInPage,
      row,
      col,
      shortLabel: `P${binderNumber} · Pág ${pageInBinder} · #${slotInPage}`,
      fullLabel: `Pasta ${binderNumber} · Pág. ${pageInBinder} · Slot ${slotInPage} (L${row} C${col})`,
    };
  }

  return {
    binderNumber: 1,
    pageInBinder: globalPage,
    globalPage,
    slotInPage,
    row,
    col,
    shortLabel: `Pág ${globalPage} · #${slotInPage}`,
    fullLabel: `Pág. ${globalPage} · Slot ${slotInPage} (L${row} C${col})`,
  };
}
