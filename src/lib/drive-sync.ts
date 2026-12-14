import { Capacitor, CapacitorHttp } from "@capacitor/core";

export interface DriveSyncConfig {
  url: string;
  token: string;
  autoSync: boolean;
  lastSyncAt: string | null;
  pendingSync: boolean;
  deviceInitialized: boolean;
  lastRemoteUpdatedAt: string | null;
}

export interface DriveBackupInfo {
  id: string;
  name: string;
  updatedAt: string;
  size?: number;
}

export type SyncStatus = "disabled" | "idle" | "syncing" | "synced" | "pending" | "error";

const SYNC_CONFIG_KEY = "pokedex-tcg-drive-sync-v1";

const ENV_SCRIPT_URL = (import.meta.env?.VITE_DRIVE_SYNC_URL as string | undefined)?.trim() ?? "";

export function getDefaultSyncUrl(): string {
  return ENV_SCRIPT_URL;
}

export function loadSyncConfig(): DriveSyncConfig {
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_KEY);
    if (!raw) {
      return {
        url: ENV_SCRIPT_URL,
        token: "",
        autoSync: true,
        lastSyncAt: null,
        pendingSync: false,
        deviceInitialized: false,
        lastRemoteUpdatedAt: null,
      };
    }
    const parsed = JSON.parse(raw) as Partial<DriveSyncConfig>;
    const lastSyncAt = typeof parsed.lastSyncAt === "string" ? parsed.lastSyncAt : null;
    const deviceInitialized =
      typeof parsed.deviceInitialized === "boolean"
        ? parsed.deviceInitialized
        : Boolean(lastSyncAt);
    return {
      url: typeof parsed.url === "string" && parsed.url.trim() ? parsed.url : ENV_SCRIPT_URL,
      token: typeof parsed.token === "string" ? parsed.token : "",
      autoSync: parsed.autoSync !== false,
      lastSyncAt,
      pendingSync: Boolean(parsed.pendingSync),
      deviceInitialized,
      lastRemoteUpdatedAt:
        typeof parsed.lastRemoteUpdatedAt === "string" ? parsed.lastRemoteUpdatedAt : lastSyncAt,
    };
  } catch {
    return {
      url: ENV_SCRIPT_URL,
      token: "",
      autoSync: true,
      lastSyncAt: null,
      pendingSync: false,
      deviceInitialized: false,
      lastRemoteUpdatedAt: null,
    };
  }
}

export function saveSyncConfig(config: DriveSyncConfig) {
  try {
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
  } catch (e) {
    console.error("Falha ao salvar configuração de sincronização:", e);
  }
}

export function isSyncConfigured(config: DriveSyncConfig): boolean {
  return config.url.trim().startsWith("https://") && config.token.trim().length > 0;
}

function getHeaderCaseInsensitive(
  headers: Record<string, string> | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

function parseJsonResponse<T>(raw: unknown): T {
  if (raw && typeof raw === "object") {
    return raw as T;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("<") || trimmed.toLowerCase().includes("<!doctype html")) {
      throw new Error(
        'O Google retornou uma página HTML em vez de JSON. Verifique se a implantação do Apps Script está com "Quem pode acessar: Qualquer pessoa" e se a URL termina em /exec.',
      );
    }
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      throw new Error("Resposta inválida do Google Apps Script.");
    }
  }
  throw new Error("Resposta vazia do Google Apps Script.");
}

function formatHttpError(status: number, acao: string): Error {
  if (status === 401 || status === 403) {
    return new Error(
      `Erro HTTP ${status} ao ${acao}. No Google Apps Script, confira se a implantação está como "Executar como: Eu" e "Quem pode acessar: Qualquer pessoa" (não "Qualquer pessoa com uma Conta do Google") e se a URL termina em /exec.`,
    );
  }
  return new Error(`Erro HTTP ${status} ao ${acao}.`);
}

async function nativeOrFetchGet(endpointUrl: string, acao: string): Promise<unknown> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({
      url: endpointUrl,
      connectTimeout: 20_000,
      readTimeout: 20_000,
    });
    if (res.status < 200 || res.status >= 300) {
      throw formatHttpError(res.status, acao);
    }
    return res.data;
  }

  const res = await fetch(endpointUrl, {
    method: "GET",
    redirect: "follow",
  });
  if (!res.ok) {
    throw formatHttpError(res.status, acao);
  }
  return await res.text();
}

/**
 * Envia o JSON para o Google Apps Script.
 * No Android (Capacitor), usa CapacitorHttp nativo com disableRedirects no POST
 * e segue o 302 manualmente via GET (como o Google Apps Script exige).
 */
export async function pushDataToDrive(
  url: string,
  token: string,
  data: unknown,
  options?: { force?: boolean; allowEmpty?: boolean },
): Promise<{ savedAt: string }> {
  const cleanUrl = url.trim();
  const payload = JSON.stringify({
    token: token.trim(),
    data,
    force: Boolean(options?.force),
    allowEmpty: Boolean(options?.allowEmpty),
  });

  let rawResponse: unknown;

  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.post({
      url: cleanUrl,
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      data: payload,
      disableRedirects: true,
      connectTimeout: 20_000,
      readTimeout: 20_000,
    });

    if (res.status >= 300 && res.status < 400) {
      const location = getHeaderCaseInsensitive(res.headers, "location");
      if (!location) {
        throw new Error(`Redirecionamento HTTP ${res.status} sem URL de destino.`);
      }
      rawResponse = await nativeOrFetchGet(location, "enviar para o Google Drive");
    } else if (res.status < 200 || res.status >= 300) {
      throw formatHttpError(res.status, "enviar para o Google Drive");
    } else {
      rawResponse = res.data;
    }
  } else {
    const res = await fetch(cleanUrl, {
      method: "POST",
      redirect: "follow",
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: payload,
    });
    if (!res.ok) {
      throw formatHttpError(res.status, "enviar para o Google Drive");
    }
    rawResponse = await res.text();
  }

  const json = parseJsonResponse<{ ok?: boolean; error?: string; savedAt?: string }>(rawResponse);
  if (!json.ok) {
    throw new Error(json.error || "O Google Apps Script recusou a sincronização.");
  }

  return { savedAt: json.savedAt ?? new Date().toISOString() };
}

/**
 * Baixa o JSON salvo no Google Drive via Google Apps Script.
 */
export async function pullDataFromDrive(
  url: string,
  token: string,
): Promise<{ exists: boolean; data: unknown; updatedAt?: string }> {
  const endpoint = new URL(url.trim());
  endpoint.searchParams.set("token", token.trim());

  const rawResponse = await nativeOrFetchGet(endpoint.toString(), "baixar do Google Drive");

  const json = parseJsonResponse<{
    ok?: boolean;
    error?: string;
    exists?: boolean;
    data?: unknown;
    updatedAt?: string;
  }>(rawResponse);
  if (!json.ok) {
    throw new Error(json.error || "Não foi possível ler os dados no Google Drive.");
  }

  return {
    exists: Boolean(json.exists),
    data: json.data,
    updatedAt: json.updatedAt,
  };
}

/**
 * Lista backups automáticos gravados na pasta pokedex-tcg-backups/ pelo Google Apps Script.
 */
export async function listDriveBackups(url: string, token: string): Promise<DriveBackupInfo[]> {
  const endpoint = new URL(url.trim());
  endpoint.searchParams.set("token", token.trim());
  endpoint.searchParams.set("action", "listBackups");

  const rawResponse = await nativeOrFetchGet(
    endpoint.toString(),
    "listar backups do Google Drive",
  );

  const json = parseJsonResponse<{
    ok?: boolean;
    error?: string;
    backups?: DriveBackupInfo[];
  }>(rawResponse);

  if (!json.ok) {
    throw new Error(json.error || "Não foi possível listar os backups no Google Drive.");
  }
  if (!Array.isArray(json.backups)) {
    throw new Error(
      "Seu Google Apps Script não retornou a lista de backups. Atualize o código do Apps Script e publique uma nova versão.",
    );
  }
  return json.backups;
}

/**
 * Baixa um backup específico salvo na pasta pokedex-tcg-backups/ do Google Drive.
 */
export async function downloadDriveBackup(
  url: string,
  token: string,
  backupId: string,
): Promise<{ data: unknown; updatedAt?: string }> {
  const endpoint = new URL(url.trim());
  endpoint.searchParams.set("token", token.trim());
  endpoint.searchParams.set("action", "getBackup");
  endpoint.searchParams.set("id", backupId.trim());

  const rawResponse = await nativeOrFetchGet(
    endpoint.toString(),
    "baixar backup do Google Drive",
  );

  const json = parseJsonResponse<{
    ok?: boolean;
    error?: string;
    data?: unknown;
    updatedAt?: string;
  }>(rawResponse);

  if (!json.ok || !json.data) {
    throw new Error(json.error || "Não foi possível restaurar o backup do Google Drive.");
  }
  return {
    data: json.data,
    updatedAt: json.updatedAt,
  };
}
