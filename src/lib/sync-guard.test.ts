import { describe, expect, it } from "vitest";
import {
  DEFAULT_BINDER_ID,
  DEFAULT_BINDER_NAME,
  decidirAcaoSync,
  temDadosLocais,
  validarPushManual,
  type SyncDataLike,
} from "@/lib/sync-guard";

function vazio(updatedAt?: string): SyncDataLike {
  return {
    updatedAt,
    activeBinderId: DEFAULT_BINDER_ID,
    binders: [{ id: DEFAULT_BINDER_ID, name: DEFAULT_BINDER_NAME, collected: {} }],
  };
}

function comCartas(ids: number[], updatedAt?: string): SyncDataLike {
  const collected: Record<string, { collectedAt: string }> = {};
  for (const id of ids) {
    collected[String(id)] = { collectedAt: updatedAt ?? "2026-01-01T12:00:00.000Z" };
  }
  return {
    updatedAt,
    activeBinderId: DEFAULT_BINDER_ID,
    binders: [{ id: DEFAULT_BINDER_ID, name: DEFAULT_BINDER_NAME, collected }],
  };
}

describe("sync-guard (padrão Yawalapiti)", () => {
  it("detecta corretamente dados vazios vs preenchidos", () => {
    expect(temDadosLocais(vazio())).toBe(false);
    expect(temDadosLocais(comCartas([25]))).toBe(true);
    expect(
      temDadosLocais({
        activeBinderId: DEFAULT_BINDER_ID,
        binders: [
          { id: DEFAULT_BINDER_ID, name: DEFAULT_BINDER_NAME, collected: {} },
          { id: "holos", name: "Holos", collected: {} },
        ],
      }),
    ).toBe(true);
  });

  it("primeiro acesso com aparelho vazio e Drive preenchido faz pull sem apagar o Drive", () => {
    const decision = decidirAcaoSync({
      deviceInitialized: false,
      localData: vazio("2026-06-01T15:00:00.000Z"),
      remoteExists: true,
      remoteData: comCartas([1, 4, 7], "2026-06-01T10:00:00.000Z"),
      pendingSync: false,
    });
    expect(decision).toEqual({
      action: "pull",
      reason: "first_access_remote_has_data",
    });
  });

  it("primeiro acesso com dados nos dois lados sinaliza conflito seguro", () => {
    const decision = decidirAcaoSync({
      deviceInitialized: false,
      localData: comCartas([25], "2026-06-01T15:00:00.000Z"),
      remoteExists: true,
      remoteData: comCartas([1, 4], "2026-06-01T10:00:00.000Z"),
      pendingSync: true,
    });
    expect(decision).toEqual({
      action: "conflict_first_access",
      reason: "first_access_both_have_data",
    });
  });

  it("proteção anti-wipe: local vazio restaura do Drive mesmo após inicializado", () => {
    const decision = decidirAcaoSync({
      deviceInitialized: true,
      localData: vazio("2026-06-02T12:00:00.000Z"),
      remoteExists: true,
      remoteData: comCartas([150, 151], "2026-06-01T10:00:00.000Z"),
      pendingSync: true,
    });
    expect(decision).toEqual({
      action: "pull",
      reason: "local_empty_restore_remote",
    });
  });

  it("protege dados locais quando Drive aparece vazio inesperadamente", () => {
    const decision = decidirAcaoSync({
      deviceInitialized: true,
      localData: comCartas([6], "2026-06-01T10:00:00.000Z"),
      remoteExists: true,
      remoteData: vazio("2026-06-02T12:00:00.000Z"),
      pendingSync: false,
    });
    expect(decision).toEqual({
      action: "keep_local_remote_empty",
      reason: "remote_empty_local_has_data",
    });
  });

  it("faz push quando local é mais recente e pull quando Drive é mais recente", () => {
    const pushDecision = decidirAcaoSync({
      deviceInitialized: true,
      localData: comCartas([1, 2], "2026-06-02T12:00:00.000Z"),
      remoteExists: true,
      remoteData: comCartas([1], "2026-06-01T12:00:00.000Z"),
      pendingSync: false,
    });
    expect(pushDecision.action).toBe("push");

    const pullDecision = decidirAcaoSync({
      deviceInitialized: true,
      localData: comCartas([1], "2026-06-01T12:00:00.000Z"),
      remoteExists: true,
      remoteData: comCartas([1, 2], "2026-06-02T12:00:00.000Z"),
      pendingSync: false,
    });
    expect(pullDecision.action).toBe("pull");
  });

  it("validarPushManual bloqueia envio vazio e envio mais antigo sem force", () => {
    const emptyBlock = validarPushManual({
      deviceInitialized: true,
      localData: vazio(),
      remoteExists: true,
      remoteData: comCartas([25]),
    });
    expect(emptyBlock.allowed).toBe(false);

    const olderBlock = validarPushManual({
      deviceInitialized: true,
      localData: comCartas([25], "2026-06-01T10:00:00.000Z"),
      remoteExists: true,
      remoteData: comCartas([25, 26], "2026-06-02T10:00:00.000Z"),
      force: false,
    });
    expect(olderBlock.allowed).toBe(false);

    const forcedOk = validarPushManual({
      deviceInitialized: true,
      localData: comCartas([25], "2026-06-01T10:00:00.000Z"),
      remoteExists: true,
      remoteData: comCartas([25, 26], "2026-06-02T10:00:00.000Z"),
      force: true,
    });
    expect(forcedOk.allowed).toBe(true);
  });
});
