import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  downloadDriveBackup,
  isSyncConfigured,
  listDriveBackups,
  loadSyncConfig,
  pullDataFromDrive,
  pushDataToDrive,
  saveSyncConfig,
  type DriveBackupInfo,
  type DriveSyncConfig,
  type SyncStatus,
} from "@/lib/drive-sync";
import {
  deleteLocalBackup,
  loadLocalBackups,
  saveLocalBackupSnapshot,
  type LocalBackupEntry,
} from "@/lib/local-backups";
import {
  DEFAULT_BINDER_ID,
  DEFAULT_BINDER_NAME,
  decidirAcaoSync,
  temDadosLocais,
  validarPushManual,
} from "@/lib/sync-guard";
import type { CustomBinderPosition } from "@/lib/binder-layout";

export interface CardDetails {
  language?: string;
  rarity?: string;
  reverseHolo?: boolean;
  firstEdition?: boolean;
  setName?: string;
  notes?: string;
  collectedAt?: string;
  cardId?: string;
  cardName?: string;
  cardImage?: string;
  cardLang?: "pt" | "en";
  wantUpgrade?: boolean;
  forTrade?: boolean;
}

export interface BinderData {
  id: string;
  name: string;
  collected: Record<string, CardDetails>;
  customPositions?: Record<string, CustomBinderPosition>;
}

export interface PokedexStoreData {
  version: 1;
  updatedAt?: string;
  activeBinderId: string;
  binders: BinderData[];
}

const STORAGE_KEY = "pokedex-tcg-offline-v1";

function estadoInicial(): PokedexStoreData {
  return {
    version: 1,
    activeBinderId: DEFAULT_BINDER_ID,
    binders: [
      {
        id: DEFAULT_BINDER_ID,
        name: DEFAULT_BINDER_NAME,
        collected: {},
      },
    ],
  };
}

function gerarId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizarCardDetails(raw: unknown): CardDetails {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  const out: CardDetails = {};
  if (typeof obj.language === "string" && obj.language.trim()) out.language = obj.language.trim();
  if (typeof obj.rarity === "string" && obj.rarity.trim()) out.rarity = obj.rarity.trim();
  if (obj.reverseHolo === true) out.reverseHolo = true;
  if (obj.firstEdition === true) out.firstEdition = true;
  if (typeof obj.setName === "string" && obj.setName.trim()) out.setName = obj.setName.trim();
  if (typeof obj.notes === "string" && obj.notes.trim()) out.notes = obj.notes.trim();
  if (typeof obj.collectedAt === "string" && obj.collectedAt.trim()) {
    out.collectedAt = obj.collectedAt.trim();
  }
  if (typeof obj.cardId === "string" && obj.cardId.trim()) out.cardId = obj.cardId.trim();
  if (typeof obj.cardName === "string" && obj.cardName.trim()) out.cardName = obj.cardName.trim();
  if (typeof obj.cardImage === "string" && obj.cardImage.trim().startsWith("https://")) {
    out.cardImage = obj.cardImage.trim();
  }
  if (obj.cardLang === "pt" || obj.cardLang === "en") out.cardLang = obj.cardLang;
  if (obj.wantUpgrade === true) out.wantUpgrade = true;
  if (obj.forTrade === true) out.forTrade = true;
  return out;
}

function normalizarCustomPositions(
  raw: unknown,
): Record<string, CustomBinderPosition> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, CustomBinderPosition> = {};
  for (const [key, val] of Object.entries(raw)) {
    const num = Number(key);
    if (!Number.isInteger(num) || num < 1 || num > 1025) continue;
    if (!val || typeof val !== "object") continue;
    const obj = val as Record<string, unknown>;
    const entry: CustomBinderPosition = {};
    if (
      typeof obj.binderNumber === "number" &&
      Number.isInteger(obj.binderNumber) &&
      obj.binderNumber >= 1 &&
      obj.binderNumber <= 999
    ) {
      entry.binderNumber = obj.binderNumber;
    }
    if (
      typeof obj.pageNumber === "number" &&
      Number.isInteger(obj.pageNumber) &&
      obj.pageNumber >= 1 &&
      obj.pageNumber <= 9999
    ) {
      entry.pageNumber = obj.pageNumber;
    }
    if (entry.binderNumber !== undefined || entry.pageNumber !== undefined) {
      out[String(num)] = entry;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizarDados(raw: unknown): PokedexStoreData {
  const base = estadoInicial();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Partial<PokedexStoreData>;

  const rawBinders = Array.isArray(obj.binders) ? obj.binders : [];
  const binders: BinderData[] = [];
  const seenIds = new Set<string>();

  for (const item of rawBinders) {
    if (!item || typeof item !== "object") continue;
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : gerarId();
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const name =
      typeof item.name === "string" && item.name.trim() ? item.name.trim() : "Fichário";
    const collected: Record<string, CardDetails> = {};
    if (item.collected && typeof item.collected === "object") {
      for (const [key, val] of Object.entries(item.collected)) {
        const num = Number(key);
        if (Number.isInteger(num) && num >= 1 && num <= 1025) {
          collected[String(num)] = normalizarCardDetails(val);
        }
      }
    }
    const customPositions = normalizarCustomPositions(
      (item as Partial<BinderData>).customPositions,
    );
    binders.push({
      id,
      name,
      collected,
      ...(customPositions ? { customPositions } : {}),
    });
  }

  if (binders.length === 0) {
    binders.push(...base.binders);
  }

  const activeBinderId =
    typeof obj.activeBinderId === "string" && binders.some((b) => b.id === obj.activeBinderId)
      ? obj.activeBinderId
      : binders[0].id;

  return {
    version: 1,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : undefined,
    activeBinderId,
    binders,
  };
}

function carregarDoStorage(): PokedexStoreData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return estadoInicial();
    return normalizarDados(JSON.parse(raw));
  } catch {
    return estadoInicial();
  }
}

function lerScriptDaUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const param = params.get("script")?.trim() ?? "";
    if (param.startsWith("https://")) {
      params.delete("script");
      const query = params.toString();
      const limpa = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
      window.history.replaceState(null, "", limpa);
      return param;
    }
  } catch {
    // ignore
  }
  return "";
}

interface PokedexStoreContextValue {
  data: PokedexStoreData;
  activeBinder: BinderData;
  // Operações de cartas
  togglePokemon: (pokemonId: number) => void;
  saveCardDetails: (pokemonId: number, details: CardDetails, markCollected?: boolean) => void;
  saveCustomPosition: (pokemonId: number, position: CustomBinderPosition | null) => void;
  resetAllCustomPositions: () => void;
  setManyPokemon: (pokemonIds: number[], collected: boolean) => void;
  clearActiveBinder: () => void;
  // Fichários (Binders)
  setActiveBinder: (binderId: string) => void;
  createBinder: (name: string) => BinderData;
  renameBinder: (binderId: string, name: string) => void;
  deleteBinder: (binderId: string) => void;
  // Backup local e manual
  localBackups: LocalBackupEntry[];
  restoreLocalBackup: (backupId: string) => void;
  removeLocalBackup: (backupId: string) => void;
  exportBackup: () => string;
  importBackup: (json: string) => void;
  importCollectedMap: (map: Record<string, CardDetails>, mode: "merge" | "replace") => number;
  // Sincronização Google Drive (padrão Yawalapiti)
  syncConfig: DriveSyncConfig;
  syncStatus: SyncStatus;
  syncError: string | null;
  updateSyncConfig: (partial: Partial<Pick<DriveSyncConfig, "url" | "token" | "autoSync">>) => void;
  syncNow: (override?: { url?: string; token?: string }) => Promise<{ action: string; message: string }>;
  syncPushNow: (override?: { url?: string; token?: string; force?: boolean }) => Promise<void>;
  syncPullNow: (override?: { url?: string; token?: string }) => Promise<boolean>;
  listRemoteBackups: (override?: { url?: string; token?: string }) => Promise<DriveBackupInfo[]>;
  restoreRemoteBackup: (
    backupId: string,
    override?: { url?: string; token?: string },
  ) => Promise<void>;
}

const PokedexStoreContext = createContext<PokedexStoreContextValue | null>(null);

export function PokedexStoreProvider({ children }: { children: ReactNode }) {
  const [data, setDataState] = useState<PokedexStoreData>(() => carregarDoStorage());
  const [localBackups, setLocalBackups] = useState<LocalBackupEntry[]>(() => loadLocalBackups());
  const [syncConfig, setSyncConfig] = useState<DriveSyncConfig>(() => {
    const cfg = loadSyncConfig();
    const fromQuery = typeof window !== "undefined" ? lerScriptDaUrl() : "";
    if (fromQuery && fromQuery !== cfg.url) {
      return { ...cfg, url: fromQuery, deviceInitialized: false };
    }
    return cfg;
  });
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => {
    const cfg = loadSyncConfig();
    if (!isSyncConfigured(cfg)) return "disabled";
    return cfg.pendingSync ? "pending" : cfg.lastSyncAt ? "synced" : "idle";
  });
  const [syncError, setSyncError] = useState<string | null>(null);

  const dataRef = useRef(data);
  dataRef.current = data;
  const syncConfigRef = useRef(syncConfig);
  syncConfigRef.current = syncConfig;
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncingRef = useRef(false);
  const lastAutoCheckRef = useRef(0);

  const criarBackupLocal = useCallback((alvo: PokedexStoreData, motivo: string) => {
    const atualizados = saveLocalBackupSnapshot(alvo, motivo);
    setLocalBackups(atualizados);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      console.error("Falha ao salvar dados locais:", e);
    }
  }, [data]);

  useEffect(() => {
    saveSyncConfig(syncConfig);
  }, [syncConfig]);

  const executarSyncCompleta = useCallback(
    async (opts: {
      forceCheck?: boolean;
      autoOnly?: boolean;
      override?: { url?: string; token?: string };
    }): Promise<{ action: string; message: string }> => {
      const cfg = syncConfigRef.current;
      const url = (opts.override?.url ?? cfg.url).trim();
      const token = (opts.override?.token ?? cfg.token).trim();

      if (opts.autoOnly && (!cfg.autoSync || !url.startsWith("https://") || !token)) {
        return { action: "noop", message: "" };
      }
      if (!url.startsWith("https://") || !token) {
        throw new Error("Configure a URL do Apps Script (https://...) e o Token secreto.");
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (opts.autoOnly) return { action: "noop", message: "" };
        throw new Error("Sem conexão com a internet no momento.");
      }
      if (syncingRef.current) {
        return { action: "noop", message: "Sincronização já está em andamento." };
      }

      const agora = Date.now();
      if (opts.autoOnly && !opts.forceCheck && agora - lastAutoCheckRef.current < 10_000) {
        return { action: "noop", message: "" };
      }
      lastAutoCheckRef.current = agora;

      syncingRef.current = true;
      setSyncStatus("syncing");
      setSyncError(null);

      try {
        const res = await pullDataFromDrive(url, token);
        const remoteNormalized = res.exists && res.data ? normalizarDados(res.data) : null;
        const remoteUpdatedAt = remoteNormalized?.updatedAt ?? res.updatedAt ?? null;
        const sameUrl = !opts.override?.url || opts.override.url.trim() === cfg.url.trim();
        const effectiveInitialized = sameUrl ? cfg.deviceInitialized : false;

        const decision = decidirAcaoSync({
          deviceInitialized: effectiveInitialized,
          localData: dataRef.current,
          remoteExists: res.exists,
          remoteData: remoteNormalized,
          remoteUpdatedAt,
          pendingSync: cfg.pendingSync,
        });

        if (decision.action === "pull" && remoteNormalized) {
          if (temDadosLocais(dataRef.current)) {
            criarBackupLocal(dataRef.current, "Antes de sincronizar do Drive");
          }
          if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
          const agoraIso = new Date().toISOString();
          const finalUpdatedAt = remoteUpdatedAt ?? agoraIso;
          setDataState({
            ...remoteNormalized,
            updatedAt: finalUpdatedAt,
          });
          setSyncConfig((prev) => ({
            ...prev,
            deviceInitialized: true,
            lastSyncAt: agoraIso,
            lastRemoteUpdatedAt: finalUpdatedAt,
            pendingSync: false,
          }));
          setSyncStatus("synced");
          return {
            action: "pull",
            message: "Dados baixados do Google Drive com sucesso!",
          };
        }

        if (decision.action === "push") {
          const { savedAt } = await pushDataToDrive(url, token, dataRef.current);
          setSyncConfig((prev) => ({
            ...prev,
            deviceInitialized: true,
            lastSyncAt: savedAt,
            lastRemoteUpdatedAt: dataRef.current.updatedAt ?? savedAt,
            pendingSync: false,
          }));
          setSyncStatus("synced");
          return {
            action: "push",
            message: "Dados enviados para o Google Drive com sucesso!",
          };
        }

        if (decision.action === "conflict_first_access") {
          const msg =
            "Primeiro acesso: já existem dados no Google Drive e também neste aparelho. Escolha 'Baixar do Drive' (recomendado) ou 'Forçar envio' nas opções avançadas.";
          setSyncStatus("error");
          setSyncError(msg);
          return { action: "conflict_first_access", message: msg };
        }

        if (decision.action === "keep_local_remote_empty") {
          const msg =
            "Aviso de segurança: o arquivo no Google Drive está vazio, mas este aparelho possui dados. Seus dados locais foram mantidos; use 'Forçar envio' somente se desejar restaurar o Drive com este aparelho.";
          setSyncStatus("error");
          setSyncError(msg);
          return { action: "keep_local_remote_empty", message: msg };
        }

        const fallbackAt = remoteUpdatedAt ?? new Date().toISOString();
        setSyncConfig((prev) => ({
          ...prev,
          deviceInitialized: true,
          lastSyncAt: prev.lastSyncAt ?? fallbackAt,
          lastRemoteUpdatedAt: remoteUpdatedAt ?? prev.lastRemoteUpdatedAt,
          pendingSync: false,
        }));
        setSyncStatus("synced");
        return {
          action: "noop",
          message: "Tudo já está sincronizado com o Google Drive.",
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao sincronizar com o Google Drive.";
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setSyncStatus(syncConfigRef.current.pendingSync ? "pending" : "idle");
        } else {
          setSyncStatus("error");
          setSyncError(msg);
        }
        if (!opts.autoOnly) throw err;
        return { action: "error", message: msg };
      } finally {
        syncingRef.current = false;
      }
    },
    [criarBackupLocal],
  );

  const executarPush = useCallback(
    async (override?: { url?: string; token?: string; force?: boolean }) => {
      const cfg = syncConfigRef.current;
      const url = (override?.url ?? cfg.url).trim();
      const token = (override?.token ?? cfg.token).trim();

      if (!url.startsWith("https://") || !token) {
        throw new Error("Configure a URL do Apps Script (https://...) e o Token secreto.");
      }

      if (syncingRef.current) return;
      syncingRef.current = true;
      setSyncStatus("syncing");
      setSyncError(null);

      let bloqueadoPorValidacao = false;
      try {
        const res = await pullDataFromDrive(url, token);
        const remoteData = res.exists && res.data ? normalizarDados(res.data) : null;
        const sameUrl = !override?.url || override.url.trim() === cfg.url.trim();
        const effectiveInitialized = sameUrl ? cfg.deviceInitialized : false;

        const check = validarPushManual({
          deviceInitialized: effectiveInitialized,
          localData: dataRef.current,
          remoteExists: res.exists,
          remoteData,
          remoteUpdatedAt: res.updatedAt,
          force: override?.force,
        });

        if (!check.allowed) {
          bloqueadoPorValidacao = true;
          setSyncConfig((prev) => ({ ...prev, pendingSync: false }));
          setSyncStatus("error");
          setSyncError(check.message);
          throw new Error(check.message);
        }

        const { savedAt } = await pushDataToDrive(url, token, dataRef.current, {
          force: override?.force,
        });
        setSyncConfig((prev) => ({
          ...prev,
          deviceInitialized: true,
          lastSyncAt: savedAt,
          lastRemoteUpdatedAt: dataRef.current.updatedAt ?? savedAt,
          pendingSync: false,
        }));
        setSyncStatus("synced");
      } catch (err) {
        if (bloqueadoPorValidacao) throw err;
        const msg = err instanceof Error ? err.message : "Erro ao sincronizar com o Google Drive.";
        setSyncConfig((prev) => ({ ...prev, pendingSync: true }));
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setSyncStatus("pending");
          setSyncError("Sem internet. Será sincronizado automaticamente ao reconectar.");
        } else {
          setSyncStatus("error");
          setSyncError(msg);
        }
        throw err;
      } finally {
        syncingRef.current = false;
      }
    },
    [],
  );

  const agendarAutoSync = useCallback(() => {
    const cfg = syncConfigRef.current;
    if (!isSyncConfigured(cfg) || !cfg.autoSync) return;

    setSyncConfig((prev) => (prev.pendingSync ? prev : { ...prev, pendingSync: true }));
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncStatus("pending");
      return;
    }

    setSyncStatus("pending");
    debounceTimerRef.current = setTimeout(() => {
      if (!syncConfigRef.current.deviceInitialized) {
        void executarSyncCompleta({ forceCheck: true, autoOnly: true }).catch(() => undefined);
      } else {
        void executarPush().catch(() => undefined);
      }
    }, 2000);
  }, [executarPush, executarSyncCompleta]);

  const mutateData = useCallback(
    (updater: (prev: PokedexStoreData) => PokedexStoreData) => {
      setDataState((prev) => ({
        ...updater(prev),
        updatedAt: new Date().toISOString(),
      }));
      agendarAutoSync();
    },
    [agendarAutoSync],
  );

  // Sincronização automática ao abrir, reconectar, voltar à aba e a cada 60s
  useEffect(() => {
    void executarSyncCompleta({ forceCheck: true, autoOnly: true });

    const onOnline = () => void executarSyncCompleta({ forceCheck: true, autoOnly: true });
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void executarSyncCompleta({ forceCheck: false, autoOnly: true });
      }
    };
    const onFocus = () => void executarSyncCompleta({ forceCheck: false, autoOnly: true });

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        void executarSyncCompleta({ forceCheck: false, autoOnly: true });
      }
    }, 60_000);

    window.addEventListener("online", onOnline);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [executarSyncCompleta]);

  const activeBinder = useMemo(() => {
    return data.binders.find((b) => b.id === data.activeBinderId) ?? data.binders[0];
  }, [data.binders, data.activeBinderId]);

  const togglePokemon = useCallback(
    (pokemonId: number) => {
      const key = String(pokemonId);
      mutateData((prev) => ({
        ...prev,
        binders: prev.binders.map((b) => {
          if (b.id !== prev.activeBinderId) return b;
          const nextCollected = { ...b.collected };
          if (nextCollected[key]) {
            delete nextCollected[key];
          } else {
            nextCollected[key] = { collectedAt: new Date().toISOString() };
          }
          return { ...b, collected: nextCollected };
        }),
      }));
    },
    [mutateData],
  );

  const saveCardDetails = useCallback(
    (pokemonId: number, details: CardDetails, markCollected = true) => {
      const key = String(pokemonId);
      const cleaned = normalizarCardDetails({
        ...details,
        collectedAt: details.collectedAt ?? new Date().toISOString(),
      });
      mutateData((prev) => ({
        ...prev,
        binders: prev.binders.map((b) => {
          if (b.id !== prev.activeBinderId) return b;
          const nextCollected = { ...b.collected };
          if (markCollected) {
            nextCollected[key] = cleaned;
          } else {
            delete nextCollected[key];
          }
          return { ...b, collected: nextCollected };
        }),
      }));
    },
    [mutateData],
  );

  const setManyPokemon = useCallback(
    (pokemonIds: number[], collected: boolean) => {
      const nowIso = new Date().toISOString();
      mutateData((prev) => ({
        ...prev,
        binders: prev.binders.map((b) => {
          if (b.id !== prev.activeBinderId) return b;
          const nextCollected = { ...b.collected };
          for (const id of pokemonIds) {
            const key = String(id);
            if (collected) {
              if (!nextCollected[key]) {
                nextCollected[key] = { collectedAt: nowIso };
              }
            } else {
              delete nextCollected[key];
            }
          }
          return { ...b, collected: nextCollected };
        }),
      }));
    },
    [mutateData],
  );

  const clearActiveBinder = useCallback(() => {
    criarBackupLocal(dataRef.current, `Antes de limpar "${activeBinder.name}"`);
    mutateData((prev) => ({
      ...prev,
      binders: prev.binders.map((b) =>
        b.id === prev.activeBinderId ? { ...b, collected: {} } : b,
      ),
    }));
  }, [criarBackupLocal, activeBinder.name, mutateData]);

  const saveCustomPosition = useCallback(
    (pokemonId: number, position: CustomBinderPosition | null) => {
      const key = String(pokemonId);
      mutateData((prev) => ({
        ...prev,
        binders: prev.binders.map((b) => {
          if (b.id !== prev.activeBinderId) return b;
          const nextPositions: Record<string, CustomBinderPosition> = {
            ...(b.customPositions ?? {}),
          };
          const normalized = normalizarCustomPositions(
            position ? { [key]: position } : undefined,
          )?.[key];
          if (normalized) {
            nextPositions[key] = normalized;
          } else {
            delete nextPositions[key];
          }
          if (Object.keys(nextPositions).length === 0) {
            const { customPositions: _removed, ...rest } = b;
            void _removed;
            return rest;
          }
          return { ...b, customPositions: nextPositions };
        }),
      }));
    },
    [mutateData],
  );

  const resetAllCustomPositions = useCallback(() => {
    criarBackupLocal(dataRef.current, `Antes de redefinir posições de "${activeBinder.name}"`);
    mutateData((prev) => ({
      ...prev,
      binders: prev.binders.map((b) => {
        if (b.id !== prev.activeBinderId) return b;
        const { customPositions: _removed, ...rest } = b;
        void _removed;
        return rest;
      }),
    }));
  }, [criarBackupLocal, activeBinder.name, mutateData]);

  const setActiveBinder = useCallback((binderId: string) => {
    setDataState((prev) => {
      if (!prev.binders.some((b) => b.id === binderId)) return prev;
      return { ...prev, activeBinderId: binderId };
    });
  }, []);

  const createBinder = useCallback(
    (name: string): BinderData => {
      const trimmed = name.trim() || `Fichário ${dataRef.current.binders.length + 1}`;
      const novo: BinderData = {
        id: gerarId(),
        name: trimmed,
        collected: {},
      };
      mutateData((prev) => ({
        ...prev,
        activeBinderId: novo.id,
        binders: [...prev.binders, novo],
      }));
      return novo;
    },
    [mutateData],
  );

  const renameBinder = useCallback(
    (binderId: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      mutateData((prev) => ({
        ...prev,
        binders: prev.binders.map((b) => (b.id === binderId ? { ...b, name: trimmed } : b)),
      }));
    },
    [mutateData],
  );

  const deleteBinder = useCallback(
    (binderId: string) => {
      if (dataRef.current.binders.length <= 1) return;
      criarBackupLocal(dataRef.current, "Antes de excluir fichário");
      mutateData((prev) => {
        const remaining = prev.binders.filter((b) => b.id !== binderId);
        if (remaining.length === 0) return prev;
        return {
          ...prev,
          activeBinderId:
            prev.activeBinderId === binderId ? remaining[0].id : prev.activeBinderId,
          binders: remaining,
        };
      });
    },
    [criarBackupLocal, mutateData],
  );

  const restoreLocalBackup = useCallback(
    (backupId: string) => {
      const found = localBackups.find((b) => b.id === backupId);
      if (!found) throw new Error("Snapshot local não encontrado.");
      criarBackupLocal(dataRef.current, "Antes de restaurar snapshot local");
      mutateData(() => normalizarDados(found.data));
    },
    [localBackups, criarBackupLocal, mutateData],
  );

  const removeLocalBackup = useCallback((backupId: string) => {
    setLocalBackups(deleteLocalBackup(backupId));
  }, []);

  const exportBackup = useCallback(() => {
    return JSON.stringify(dataRef.current, null, 2);
  }, []);

  const importBackup = useCallback(
    (json: string) => {
      const parsed = JSON.parse(json) as unknown;
      const normalized = normalizarDados(parsed);
      criarBackupLocal(dataRef.current, "Antes de importar .json");
      mutateData(() => normalized);
    },
    [criarBackupLocal, mutateData],
  );

  const importCollectedMap = useCallback(
    (map: Record<string, CardDetails>, mode: "merge" | "replace"): number => {
      const count = Object.keys(map).length;
      criarBackupLocal(dataRef.current, "Antes de importar CSV");
      mutateData((prev) => ({
        ...prev,
        binders: prev.binders.map((b) => {
          if (b.id !== prev.activeBinderId) return b;
          const nextCollected =
            mode === "replace" ? { ...map } : { ...b.collected, ...map };
          return { ...b, collected: nextCollected };
        }),
      }));
      return count;
    },
    [criarBackupLocal, mutateData],
  );

  const updateSyncConfig = useCallback(
    (partial: Partial<Pick<DriveSyncConfig, "url" | "token" | "autoSync">>) => {
      setSyncError(null);
      setSyncConfig((prev) => {
        const urlMudou =
          partial.url !== undefined &&
          prev.url.trim().length > 0 &&
          partial.url.trim() !== prev.url.trim();
        const next: DriveSyncConfig = {
          ...prev,
          ...partial,
          ...(urlMudou
            ? { deviceInitialized: false, lastSyncAt: null, lastRemoteUpdatedAt: null }
            : {}),
        };
        if (!isSyncConfigured(next)) {
          setSyncStatus("disabled");
        } else if (next.pendingSync) {
          setSyncStatus("pending");
        } else {
          setSyncStatus(next.lastSyncAt ? "synced" : "idle");
        }
        return next;
      });
    },
    [],
  );

  const syncNow = useCallback(
    (override?: { url?: string; token?: string }) =>
      executarSyncCompleta({ forceCheck: true, autoOnly: false, override }),
    [executarSyncCompleta],
  );

  const syncPullNow = useCallback(
    async (override?: { url?: string; token?: string }): Promise<boolean> => {
      const cfg = syncConfigRef.current;
      const url = (override?.url ?? cfg.url).trim();
      const token = (override?.token ?? cfg.token).trim();

      if (!url.startsWith("https://") || !token) {
        throw new Error("Configure a URL do Apps Script (https://...) e o Token secreto.");
      }

      setSyncStatus("syncing");
      setSyncError(null);
      try {
        const res = await pullDataFromDrive(url, token);
        if (!res.exists || !res.data) {
          setSyncStatus("idle");
          return false;
        }
        const remoteNormalized = normalizarDados(res.data);
        if (temDadosLocais(dataRef.current) && !temDadosLocais(remoteNormalized)) {
          const msg =
            "O arquivo encontrado no Google Drive está vazio e este aparelho possui dados. Seus dados locais foram preservados.";
          setSyncStatus("error");
          setSyncError(msg);
          throw new Error(msg);
        }

        if (temDadosLocais(dataRef.current)) {
          criarBackupLocal(dataRef.current, "Antes de baixar do Drive");
        }
        if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
        const finalUpdatedAt =
          remoteNormalized.updatedAt ?? res.updatedAt ?? new Date().toISOString();
        setDataState({
          ...remoteNormalized,
          updatedAt: finalUpdatedAt,
        });
        setSyncConfig((prev) => ({
          ...prev,
          deviceInitialized: true,
          lastSyncAt: new Date().toISOString(),
          lastRemoteUpdatedAt: finalUpdatedAt,
          pendingSync: false,
        }));
        setSyncStatus("synced");
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao baixar dados do Google Drive.";
        setSyncStatus("error");
        setSyncError(msg);
        throw err;
      }
    },
    [criarBackupLocal],
  );

  const listRemoteBackups = useCallback(
    async (override?: { url?: string; token?: string }): Promise<DriveBackupInfo[]> => {
      const cfg = syncConfigRef.current;
      const url = (override?.url ?? cfg.url).trim();
      const token = (override?.token ?? cfg.token).trim();
      if (!url.startsWith("https://") || !token) {
        throw new Error("Configure a URL do Apps Script (https://...) e o Token secreto.");
      }
      return await listDriveBackups(url, token);
    },
    [],
  );

  const restoreRemoteBackup = useCallback(
    async (backupId: string, override?: { url?: string; token?: string }) => {
      const cfg = syncConfigRef.current;
      const url = (override?.url ?? cfg.url).trim();
      const token = (override?.token ?? cfg.token).trim();
      if (!url.startsWith("https://") || !token) {
        throw new Error("Configure a URL do Apps Script (https://...) e o Token secreto.");
      }

      setSyncStatus("syncing");
      setSyncError(null);
      try {
        const res = await downloadDriveBackup(url, token, backupId);
        const restored = normalizarDados(res.data);
        if (temDadosLocais(dataRef.current)) {
          criarBackupLocal(dataRef.current, "Antes de restaurar backup do Drive");
        }
        const nowIso = new Date().toISOString();
        const nextData: PokedexStoreData = { ...restored, updatedAt: nowIso };
        setDataState(nextData);
        const { savedAt } = await pushDataToDrive(url, token, nextData, { force: true });
        setSyncConfig((prev) => ({
          ...prev,
          deviceInitialized: true,
          lastSyncAt: savedAt,
          lastRemoteUpdatedAt: nowIso,
          pendingSync: false,
        }));
        setSyncStatus("synced");
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao restaurar backup do Drive.";
        setSyncStatus("error");
        setSyncError(msg);
        throw err;
      }
    },
    [criarBackupLocal],
  );

  const value = useMemo<PokedexStoreContextValue>(
    () => ({
      data,
      activeBinder,
      togglePokemon,
      saveCardDetails,
      saveCustomPosition,
      resetAllCustomPositions,
      setManyPokemon,
      clearActiveBinder,
      setActiveBinder,
      createBinder,
      renameBinder,
      deleteBinder,
      localBackups,
      restoreLocalBackup,
      removeLocalBackup,
      exportBackup,
      importBackup,
      importCollectedMap,
      syncConfig,
      syncStatus,
      syncError,
      updateSyncConfig,
      syncNow,
      syncPushNow: executarPush,
      syncPullNow,
      listRemoteBackups,
      restoreRemoteBackup,
    }),
    [
      data,
      activeBinder,
      togglePokemon,
      saveCardDetails,
      saveCustomPosition,
      resetAllCustomPositions,
      setManyPokemon,
      clearActiveBinder,
      setActiveBinder,
      createBinder,
      renameBinder,
      deleteBinder,
      localBackups,
      restoreLocalBackup,
      removeLocalBackup,
      exportBackup,
      importBackup,
      importCollectedMap,
      syncConfig,
      syncStatus,
      syncError,
      updateSyncConfig,
      syncNow,
      executarPush,
      syncPullNow,
      listRemoteBackups,
      restoreRemoteBackup,
    ],
  );

  return <PokedexStoreContext.Provider value={value}>{children}</PokedexStoreContext.Provider>;
}

export function usePokedexStore(): PokedexStoreContextValue {
  const ctx = useContext(PokedexStoreContext);
  if (!ctx) throw new Error("usePokedexStore deve ser usado dentro de PokedexStoreProvider");
  return ctx;
}
