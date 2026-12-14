export interface SelectOption {
  value: string;
  label: string;
}

export const CARD_LANGUAGES: SelectOption[] = [
  { value: "", label: "Não especificado" },
  { value: "pt-BR", label: "🇧🇷 Português (BR)" },
  { value: "en", label: "🇺🇸 Inglês" },
  { value: "ja", label: "🇯🇵 Japonês" },
  { value: "es", label: "🇪🇸 Espanhol" },
  { value: "fr", label: "🇫🇷 Francês" },
  { value: "de", label: "🇩🇪 Alemão" },
  { value: "it", label: "🇮🇹 Italiano" },
  { value: "ko", label: "🇰🇷 Coreano" },
  { value: "zh-CN", label: "🇨🇳 Chinês (Simp.)" },
  { value: "zh-TW", label: "🇹🇼 Chinês (Trad.)" },
  { value: "other", label: "🌐 Outro" },
];

export const CARD_RARITIES: SelectOption[] = [
  { value: "", label: "Não especificada" },
  { value: "Comum", label: "Comum (●)" },
  { value: "Incomum", label: "Incomum (◆)" },
  { value: "Rara", label: "Rara (★)" },
  { value: "Holo Rara", label: "Holo Rara" },
  { value: "Dupla Rara", label: "Dupla Rara (★★ / ex)" },
  { value: "Ultra Rara", label: "Ultra Rara (Full Art)" },
  { value: "IR", label: "Ilustração Rara (IR / AR)" },
  { value: "SIR", label: "Ilustração Rara Especial (SIR / SAR)" },
  { value: "Hiper Rara", label: "Hiper Rara (Dourada)" },
  { value: "Secreta", label: "Secreta Rara" },
  { value: "Brilhante", label: "Brilhante / Shiny" },
  { value: "Promo", label: "Promo" },
  { value: "EX / GX / V", label: "EX / GX / V / VMAX / VSTAR" },
  { value: "Radiante / Incrível", label: "Radiante / Incrível / ACE" },
];

export const LANGUAGE_LABELS: Record<string, string> = Object.fromEntries(
  CARD_LANGUAGES.filter((l) => l.value).map((l) => [l.value, l.label]),
);
