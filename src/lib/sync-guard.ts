export interface BinderSyncLike {
  id: string;
  name: string;
  collected: Record<string, unknown>;
  customPositions?: Record<string, unknown>;
}

export interface SyncDataLike {
  updatedAt?: string;
  activeBinderId: string;
  binders: BinderSyncLike[];
}

export const DEFAULT_BINDER_ID = "minha-pokedex";
export const DEFAULT_BINDER_NAME = "Minha Pokédex";

export function contarCartasTotais(data: SyncDataLike): number {
  let total = 0;
  for (const binder of data.binders) {
    if (binder && binder.collected && typeof binder.collected === "object") {
      total += Object.keys(binder.collected).length;
    }
  }
  return total;
}

export function temDadosLocais(data: SyncDataLike): boolean {
  if (contarCartasTotais(data) > 0) return true;
  if (
    data.binders.some(
      (b) =>
        b &&
        b.customPositions &&
        typeof b.customPositions === "object" &&
        Object.keys(b.customPositions).length > 0,
    )
  ) {
    return true;
  }
  if (data.binders.length !== 1) return true;
  const unico = data.binders[0];
  if (!unico || unico.id !== DEFAULT_BINDER_ID || unico.name !== DEFAULT_BINDER_NAME) {
    return true;
  }
  return false;
}

export function resumoDados(data: SyncDataLike): string {
  const totalCartas = contarCartasTotais(data);
  const qtdFicharios = data.binders.length;
  const partes: string[] = [];
  if (totalCartas > 0) {
    partes.push(`${totalCartas} ${totalCartas === 1 ? "Pokémon" : "Pokémon"}`);
  }
  if (qtdFicharios > 1) {
    partes.push(`${qtdFicharios} fichários`);
  } else if (qtdFicharios === 1 && data.binders[0]?.name) {
    partes.push(data.binders[0].name);
  }
  return partes.length > 0 ? partes.join(" · ") : "Sem cartas marcadas";
}

export function parseTimestampMs(v?: string | null): number {
  if (!v) return 0;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : 0;
}

export type SyncDecisionAction =
  | "pull"
  | "push"
  | "conflict_first_access"
  | "keep_local_remote_empty"
  | "noop";

export type SyncDecisionReason =
  | "first_access_remote_has_data"
  | "first_access_both_have_data"
  | "first_access_init_drive"
  | "both_empty"
  | "local_empty_restore_remote"
  | "remote_empty_local_has_data"
  | "remote_newer"
  | "pending_local"
  | "local_newer"
  | "already_in_sync";

export interface SyncDecision {
  action: SyncDecisionAction;
  reason: SyncDecisionReason;
}

export function decidirAcaoSync(params: {
  deviceInitialized: boolean;
  localData: SyncDataLike;
  remoteExists: boolean;
  remoteData: SyncDataLike | null;
  remoteUpdatedAt?: string | null;
  pendingSync: boolean;
}): SyncDecision {
  const {
    deviceInitialized,
    localData,
    remoteExists,
    remoteData,
    remoteUpdatedAt,
    pendingSync,
  } = params;

  const localHasData = temDadosLocais(localData);
  const remoteHasData = Boolean(remoteExists && remoteData && temDadosLocais(remoteData));
  const localTs = parseTimestampMs(localData.updatedAt);
  const remoteTs = parseTimestampMs(remoteData?.updatedAt ?? remoteUpdatedAt);

  // 1. Primeiro acesso deste aparelho/navegador à sincronização com o Drive
  if (!deviceInitialized) {
    if (remoteHasData && !localHasData) {
      return { action: "pull", reason: "first_access_remote_has_data" };
    }
    if (remoteHasData && localHasData) {
      return { action: "conflict_first_access", reason: "first_access_both_have_data" };
    }
    if (!remoteHasData && localHasData) {
      return { action: "push", reason: "first_access_init_drive" };
    }
    return { action: "noop", reason: "both_empty" };
  }

  // 2. Proteção anti-wipe pós-inicialização
  if (!localHasData && remoteHasData) {
    return { action: "pull", reason: "local_empty_restore_remote" };
  }
  if (localHasData && !remoteHasData) {
    return { action: "keep_local_remote_empty", reason: "remote_empty_local_has_data" };
  }

  // 3. Comparação normal de timestamps (deviceInitialized === true)
  if (remoteData && remoteTs > localTs) {
    return { action: "pull", reason: "remote_newer" };
  }
  if (pendingSync || (localTs > remoteTs && localTs > 0)) {
    return { action: "push", reason: pendingSync ? "pending_local" : "local_newer" };
  }

  return { action: "noop", reason: "already_in_sync" };
}

export function validarPushManual(params: {
  deviceInitialized: boolean;
  localData: SyncDataLike;
  remoteExists: boolean;
  remoteData: SyncDataLike | null;
  remoteUpdatedAt?: string | null;
  force?: boolean;
}): { allowed: true } | { allowed: false; message: string } {
  const {
    deviceInitialized,
    localData,
    remoteExists,
    remoteData,
    remoteUpdatedAt,
    force = false,
  } = params;

  const localHasData = temDadosLocais(localData);
  const remoteHasData = Boolean(remoteExists && remoteData && temDadosLocais(remoteData));

  if (!localHasData && remoteHasData) {
    return {
      allowed: false,
      message:
        "Envio bloqueado para sua segurança: este aparelho está vazio e o Google Drive já contém dados. Use 'Sincronizar agora' ou 'Baixar do Drive'.",
    };
  }

  if (!deviceInitialized && remoteHasData && !force) {
    return {
      allowed: false,
      message:
        "Primeiro acesso detectado: já existem dados salvos no Google Drive. Use 'Sincronizar agora' ou 'Baixar do Drive' antes de enviar.",
    };
  }

  const localTs = parseTimestampMs(localData.updatedAt);
  const remoteTs = parseTimestampMs(remoteData?.updatedAt ?? remoteUpdatedAt);
  if (remoteHasData && remoteTs > localTs && !force) {
    return {
      allowed: false,
      message:
        "O Google Drive possui dados mais recentes que este aparelho. Clique em 'Sincronizar agora' para atualizar antes de enviar.",
    };
  }

  return { allowed: true };
}
