const GEMINI_API_STORAGE_KEY = "pokedex_tcg_gemini_api_key_v1";

/**
 * Modelos exclusivamente do nível gratuito do Google AI Studio (sem cartão de crédito).
 * Nunca inclui modelos pagos-only (Pro / Carbon / Argon).
 */
export const GEMINI_FREE_VISION_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-3.6-flash",
] as const;

export interface GeminiCardExtraction {
  basePokemonName?: string;
  cardTitle?: string;
  setCode?: string;
  collectorNumber?: string;
  totalInSet?: string;
  promoCode?: string;
  language?: "pt-BR" | "en";
  isPromo?: boolean;
  variantHints: string[];
}

export function getStoredGeminiApiKey(): string {
  try {
    if (typeof window === "undefined" || !window.localStorage) return "";
    return window.localStorage.getItem(GEMINI_API_STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function setStoredGeminiApiKey(key: string): void {
  const clean = key.trim();
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    if (!clean) {
      window.localStorage.removeItem(GEMINI_API_STORAGE_KEY);
    } else {
      window.localStorage.setItem(GEMINI_API_STORAGE_KEY, clean);
    }
  } catch {
    // ignore storage restriction
  }
}

export function clearStoredGeminiApiKey(): void {
  setStoredGeminiApiKey("");
}

function cleanOptionalField(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || /^(null|none|unknown|n\/a|nao informado|-|—)$/i.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

export function parseGeminiCardResponse(rawText: string): GeminiCardExtraction | null {
  if (!rawText || typeof rawText !== "string") return null;

  let text = rawText.trim();
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    text = fenceMatch[1].trim();
  }

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }

  const basePokemonName = cleanOptionalField(
    parsed.basePokemonName ?? parsed.pokemonName ?? parsed.species,
  );
  const cardTitle = cleanOptionalField(parsed.cardTitle ?? parsed.title ?? parsed.name);

  let setCode = cleanOptionalField(parsed.setCode ?? parsed.set)?.toUpperCase();
  if (setCode) {
    setCode = setCode.replace(/[^A-Z0-9]/g, "");
    if (setCode.length < 2 || setCode.length > 6) {
      setCode = undefined;
    }
  }

  let collectorNumber = cleanOptionalField(
    parsed.collectorNumber ?? parsed.number ?? parsed.cardNumber,
  )?.toUpperCase();
  let totalInSet = cleanOptionalField(parsed.totalInSet ?? parsed.total)?.toUpperCase();

  // Caso o modelo retorne "130/167" no campo collectorNumber
  if (collectorNumber && collectorNumber.includes("/") && !totalInSet) {
    const [left, right] = collectorNumber.split("/");
    collectorNumber = left?.trim() || undefined;
    totalInSet = right?.trim() || undefined;
  }

  let promoCode = cleanOptionalField(parsed.promoCode)?.toUpperCase();
  if (!promoCode && collectorNumber && /^(SWSH|SM|XY|BW|HGSS|DP)\d{1,3}$/i.test(collectorNumber)) {
    promoCode = collectorNumber;
  }

  const rawLang = cleanOptionalField(parsed.language ?? parsed.lang)?.toLowerCase();
  let language: "pt-BR" | "en" | undefined;
  if (rawLang) {
    if (rawLang === "pt" || rawLang === "pt-br" || rawLang.includes("port")) {
      language = "pt-BR";
    } else if (rawLang === "en" || rawLang.includes("eng") || rawLang.includes("ing")) {
      language = "en";
    }
  }

  const isPromo = Boolean(
    parsed.isPromo === true ||
      promoCode ||
      (setCode && /^(SVP|MEP|SMP|SWSHP|XYP|BWP|PROMO)$/.test(setCode)),
  );

  const hints = new Set<string>();
  const hintSource = `${cardTitle ?? ""} ${basePokemonName ?? ""}`.toLowerCase();
  if (parsed.isEx === true || /\bex\b|-ex\b/.test(hintSource)) hints.add("ex");
  if (parsed.isMega === true || /\bmega\b|\bm\s+[a-z]/.test(hintSource)) hints.add("mega");
  if (/\bgx\b|-gx\b/.test(hintSource)) hints.add("gx");
  if (/\bvmax\b/.test(hintSource)) hints.add("vmax");
  if (/\bvstar\b|\bv-astro\b/.test(hintSource)) hints.add("vstar");
  if (hintSource.includes("rocket")) hints.add("rocket");
  if (hintSource.includes("ash") || hintSource.includes("satoshi")) hints.add("ash");
  if (hintSource.includes("cynthia") || hintSource.includes("cintia")) hints.add("cynthia");

  if (!basePokemonName && !cardTitle && !setCode && !collectorNumber) {
    return null;
  }

  return {
    ...(basePokemonName ? { basePokemonName } : {}),
    ...(cardTitle ? { cardTitle } : {}),
    ...(setCode ? { setCode } : {}),
    ...(collectorNumber ? { collectorNumber } : {}),
    ...(totalInSet ? { totalInSet } : {}),
    ...(promoCode ? { promoCode } : {}),
    ...(language ? { language } : {}),
    ...(isPromo ? { isPromo: true } : {}),
    variantHints: Array.from(hints),
  };
}

function encodeCanvasAsJpegBase64(canvas: HTMLCanvasElement, maxDim = 960): string {
  const scale =
    Math.max(canvas.width, canvas.height) > maxDim
      ? maxDim / Math.max(canvas.width, canvas.height)
      : 1;
  const w = Math.max(1, Math.round(canvas.width * scale));
  const h = Math.max(1, Math.round(canvas.height * scale));
  const tmp = document.createElement("canvas");
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(canvas, 0, 0, w, h);
  }
  const dataUrl = tmp.toDataURL("image/jpeg", 0.82);
  return dataUrl.split(",")[1] ?? "";
}

const GEMINI_CARD_PROMPT = `Você é um especialista em cartas de Pokémon TCG. Analise esta foto de carta (mesmo que seja holográfica, brilhante, Full Art, Tera ou com reflexo) usando TANTO a arte/ilustração do Pokémon quanto qualquer texto ou número visível.

Regras importantes:
1. Em "basePokemonName", coloque APENAS o nome base da espécie na Pokédex Nacional em português ou inglês, SEM "Mega", "M", "ex", "EX", "GX", "V", "VMAX", "VSTAR", "Radiante", "da Equipe Rocket", etc. Exemplos: "Dragapult ex" -> "Dragapult"; "Mega Venusaur ex" -> "Venusaur"; "M Charizard-EX" -> "Charizard"; "Mewtwo ex da Equipe Rocket" -> "Mewtwo"; "Presa Grande ex" -> "Presa Grande".
2. Em "cardTitle", coloque o título completo impresso no topo da carta (ex.: "Dragapult ex", "Mega Venusaur ex").
3. Se conseguir ler no rodapé, preencha "setCode" (sigla de 2-5 letras como TWM, MEG, DLR, SVI, SVP, MEP, PRE, SSP), "collectorNumber" (ex.: "130", "003", "SM108"), "totalInSet" (ex.: "167", "132"), "promoCode" e "language" ("pt-BR" ou "en"). Caso algum campo esteja ilegível pelo brilho, use null.

Responda SOMENTE com JSON válido neste formato:
{"basePokemonName": string|null, "cardTitle": string|null, "setCode": string|null, "collectorNumber": string|null, "totalInSet": string|null, "promoCode": string|null, "language": "pt-BR"|"en"|null, "isPromo": boolean, "isMega": boolean, "isEx": boolean}`;

interface GeminiCallOutcome {
  ok: boolean;
  status: number;
  text?: string;
  errorMessage?: string;
}

async function callGeminiModel(
  model: string,
  apiKey: string,
  jpegBase64: string,
  signal: AbortSignal,
): Promise<GeminiCallOutcome> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(endpoint, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: GEMINI_CARD_PROMPT },
            {
              inline_data: {
                mime_type: "image/jpeg",
                data: jpegBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 256,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!res.ok) {
    let errMsg = "";
    try {
      const errBody = (await res.json()) as { error?: { message?: string } };
      errMsg = errBody?.error?.message ?? "";
    } catch {
      // ignore non-json error
    }
    return { ok: false, status: res.status, errorMessage: errMsg };
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };
  const replyText =
    data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("\n")
      .trim() ?? "";

  return { ok: true, status: 200, text: replyText };
}

async function discoverFallbackFreeModel(
  apiKey: string,
  signal: AbortSignal,
): Promise<string | null> {
  try {
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models",
      {
        headers: { "x-goog-api-key": apiKey },
        signal,
      },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    const list = Array.isArray(body.models) ? body.models : [];
    const hit = list.find((m) => {
      const name = (m.name ?? "").replace(/^models\//, "").toLowerCase();
      const methods = m.supportedGenerationMethods ?? [];
      if (!methods.includes("generateContent")) return false;
      if (/(tts|audio|image|embedding|transcribe|live)/i.test(name)) return false;
      return name.includes("flash") || name.includes("hydrogen");
    });
    return hit?.name ? hit.name.replace(/^models\//, "") : null;
  } catch {
    return null;
  }
}

export async function recognizeCardWithFreeGemini(
  canvas: HTMLCanvasElement,
  apiKey: string,
  opts?: { onProgress?: (stage: string, pct?: number) => void },
): Promise<{ extraction: GeminiCardExtraction; modelUsed: string; rawJson: string }> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error(
      "Cole sua chave gratuita do Google AI Studio para usar a IA de visão.",
    );
  }

  opts?.onProgress?.("Preparando imagem para IA gratuita...", 0.25);
  const jpegBase64 = encodeCanvasAsJpegBase64(canvas);
  if (!jpegBase64) {
    throw new Error("Não foi possível codificar a imagem para enviar à IA.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 16000);

  let sawQuotaError = false;
  let allModelNotFound = true;
  let lastErrorMsg = "";

  try {
    opts?.onProgress?.("Identificando carta na IA gratuita (Gemini)...", 0.55);

    const tried = new Set<string>();
    const attemptModel = async (model: string) => {
      if (tried.has(model)) return null;
      tried.add(model);
      const outcome = await callGeminiModel(model, cleanKey, jpegBase64, controller.signal);

      if (outcome.status === 401 || outcome.status === 403) {
        throw new Error(
          "Chave da API do Google AI Studio inválida ou sem permissão para o plano gratuito. Verifique a chave em aistudio.google.com/apikey.",
        );
      }

      if (outcome.status === 429) {
        sawQuotaError = true;
        allModelNotFound = false;
        lastErrorMsg = outcome.errorMessage ?? "HTTP 429";
        return null;
      }

      if (!outcome.ok) {
        const msgLower = (outcome.errorMessage ?? "").toLowerCase();
        const isMissingModel =
          outcome.status === 404 ||
          (outcome.status === 400 &&
            (msgLower.includes("not found") || msgLower.includes("not supported")));
        if (!isMissingModel) {
          allModelNotFound = false;
          lastErrorMsg = outcome.errorMessage || `HTTP ${outcome.status}`;
        }
        return null;
      }

      allModelNotFound = false;
      const extraction = parseGeminiCardResponse(outcome.text ?? "");
      if (!extraction) {
        lastErrorMsg = "Resposta da IA fora do formato esperado";
        return null;
      }

      return {
        extraction,
        modelUsed: model,
        rawJson: outcome.text ?? "",
      };
    };

    for (const model of GEMINI_FREE_VISION_MODELS) {
      const res = await attemptModel(model);
      if (res) return res;
    }

    if (allModelNotFound) {
      const discovered = await discoverFallbackFreeModel(cleanKey, controller.signal);
      if (discovered) {
        const res = await attemptModel(discovered);
        if (res) return res;
      }
    }

    if (sawQuotaError) {
      throw new Error(
        "Limite gratuito temporário atingido no Google AI Studio. Nenhuma cobrança foi feita — continue usando o OCR offline ou tente novamente mais tarde.",
      );
    }

    throw new Error(
      lastErrorMsg
        ? `A IA gratuita não conseguiu identificar a carta (${lastErrorMsg}).`
        : "A IA gratuita não conseguiu identificar a carta nesta foto.",
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("Sem conexão ou tempo esgotado ao consultar a IA gratuita.");
    }
    if (err instanceof TypeError) {
      throw new Error("Sem conexão com a internet para consultar a IA gratuita.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
