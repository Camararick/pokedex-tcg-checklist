import { formatDexNumber, type PokemonEntry } from "@/data/pokedex";
import type { CardDetails } from "@/lib/local-store";

export type WhatsAppListKind = "missing" | "upgrade" | "trade";

export function buildWhatsAppListText(params: {
  kind: WhatsAppListKind;
  binderName: string;
  scopeLabel: string;
  pokemonList: PokemonEntry[];
  collected: Record<string, CardDetails>;
}): string {
  const { kind, binderName, scopeLabel, pokemonList, collected } = params;

  const matching = pokemonList.filter((p) => {
    const d = collected[String(p.id)];
    if (kind === "missing") return !d;
    if (kind === "upgrade") return Boolean(d?.wantUpgrade);
    return Boolean(d?.forTrade);
  });

  const titles: Record<WhatsAppListKind, string> = {
    missing: `🔎 *Pokémon TCG — Faltantes (${scopeLabel})*`,
    upgrade: `⭐ *Pokémon TCG — Buscando Upgrade (${scopeLabel})*`,
    trade: `🔁 *Pokémon TCG — Repetidas para Troca (${scopeLabel})*`,
  };

  if (matching.length === 0) {
    return `${titles[kind]}\nFichário: ${binderName}\nNenhum Pokémon nesta categoria.`;
  }

  const lines: string[] = [
    titles[kind],
    `📁 Fichário: ${binderName} • Total: ${matching.length}`,
    "",
  ];

  for (const p of matching) {
    const d = collected[String(p.id)];
    const num = formatDexNumber(p.id);
    const extraParts: string[] = [];
    if (p.nameEn) extraParts.push(p.nameEn);
    if (kind !== "missing" && d) {
      if (d.rarity) extraParts.push(d.rarity);
      if (d.setName) extraParts.push(d.setName);
      if (d.reverseHolo) extraParts.push("Reverse");
    }
    const suffix = extraParts.length > 0 ? ` _(${extraParts.join(" · ")})_` : "";
    lines.push(`• ${num} ${p.name}${suffix}`);
  }

  return lines.join("\n");
}
