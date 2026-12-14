import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  History,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import appsScriptCode from "../../docs/google-apps-script.gs?raw";
import { downloadTextFile } from "@/lib/csv-tools";
import { dataISOEmBrasilia, fmtDataHora, fmtTamanhoBytes } from "@/lib/data-format";
import type { DriveBackupInfo } from "@/lib/drive-sync";
import { usePokedexStore } from "@/lib/local-store";

export function BackupDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    localBackups,
    restoreLocalBackup,
    removeLocalBackup,
    exportBackup,
    importBackup,
    syncConfig,
    syncStatus,
    syncError,
    updateSyncConfig,
    syncNow,
    syncPushNow,
    syncPullNow,
    listRemoteBackups,
    restoreRemoteBackup,
  } = usePokedexStore();

  const fileRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(syncConfig.url);
  const [token, setToken] = useState(syncConfig.token);
  const [autoSync, setAutoSync] = useState(syncConfig.autoSync);
  const [ocupado, setOcupado] = useState(false);
  const [mostrarAvancado, setMostrarAvancado] = useState(false);
  const [mostrarGuia, setMostrarGuia] = useState(false);
  const [copiouScript, setCopiouScript] = useState(false);
  const [driveBackups, setDriveBackups] = useState<DriveBackupInfo[] | null>(null);
  const [carregandoDriveBackups, setCarregandoDriveBackups] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setUrl(syncConfig.url);
      setToken(syncConfig.token);
      setAutoSync(syncConfig.autoSync);
      setMsg(null);
      setErro(null);
    }
  }, [open, syncConfig.url, syncConfig.token, syncConfig.autoSync]);

  if (!open) return null;

  function salvarConfig() {
    updateSyncConfig({ url: url.trim(), token: token.trim(), autoSync });
  }

  async function copiarCodigoAppsScript() {
    try {
      await navigator.clipboard.writeText(appsScriptCode);
      setCopiouScript(true);
      setTimeout(() => setCopiouScript(false), 2500);
    } catch {
      downloadTextFile(appsScriptCode, "google-apps-script.gs", "text/plain;charset=utf-8");
      setMsg("Código baixado como google-apps-script.gs.");
    }
  }

  async function sincronizarSeguro() {
    setMsg(null);
    setErro(null);
    salvarConfig();
    setOcupado(true);
    try {
      const res = await syncNow({ url, token });
      if (res.action === "conflict_first_access" || res.action === "keep_local_remote_empty") {
        setErro(res.message);
        setMostrarAvancado(true);
      } else {
        setMsg(res.message);
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao sincronizar com o Google Drive.");
    } finally {
      setOcupado(false);
    }
  }

  async function baixarDoDrive() {
    setMsg(null);
    setErro(null);
    salvarConfig();
    if (
      !confirm(
        "Baixar os dados do Google Drive substituirá os dados atuais deste aparelho (um snapshot local será salvo automaticamente antes). Deseja continuar?",
      )
    ) {
      return;
    }
    setOcupado(true);
    try {
      const encontrou = await syncPullNow({ url, token });
      setMsg(
        encontrou
          ? "Dados restaurados do Google Drive com sucesso!"
          : "Nenhum arquivo encontrado ainda no Google Drive.",
      );
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao baixar do Google Drive.");
    } finally {
      setOcupado(false);
    }
  }

  async function forcarEnvio() {
    setMsg(null);
    setErro(null);
    salvarConfig();
    if (!syncConfig.deviceInitialized) {
      if (
        !confirm(
          "ATENÇÃO (Primeiro acesso): forçar o envio substituirá os dados que já existem no Google Drive pelos dados deste aparelho. Tem certeza que deseja continuar?",
        )
      ) {
        return;
      }
    } else if (
      !confirm(
        "Forçar envio sobrescreverá o arquivo do Google Drive com os dados deste aparelho. Continuar?",
      )
    ) {
      return;
    }
    setOcupado(true);
    try {
      await syncPushNow({ url, token, force: true });
      setMsg("Dados enviados para o Google Drive com sucesso!");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao enviar para o Google Drive.");
    } finally {
      setOcupado(false);
    }
  }

  async function carregarBackupsDrive() {
    setMsg(null);
    setErro(null);
    salvarConfig();
    setCarregandoDriveBackups(true);
    try {
      const lista = await listRemoteBackups({ url, token });
      setDriveBackups(lista);
      if (lista.length === 0) {
        setMsg(
          "Nenhum backup automático encontrado ainda na pasta pokedex-tcg-backups do Drive.",
        );
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao buscar backups no Google Drive.");
    } finally {
      setCarregandoDriveBackups(false);
    }
  }

  async function restaurarBackupDrive(bkp: DriveBackupInfo) {
    setMsg(null);
    setErro(null);
    if (
      !confirm(
        `Restaurar o backup "${bkp.name}"? Um snapshot local dos dados atuais será salvo antes e o arquivo principal do Drive será atualizado.`,
      )
    ) {
      return;
    }
    setOcupado(true);
    try {
      await restoreRemoteBackup(bkp.id, { url, token });
      setMsg("Backup do Google Drive restaurado com sucesso!");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao restaurar backup do Drive.");
    } finally {
      setOcupado(false);
    }
  }

  function restaurarBackupLocal(id: string, motivo: string) {
    setMsg(null);
    setErro(null);
    if (
      !confirm(
        `Restaurar este snapshot local ("${motivo}")? Os dados atuais serão salvos em um novo snapshot antes da restauração.`,
      )
    ) {
      return;
    }
    try {
      restoreLocalBackup(id);
      setMsg("Snapshot local restaurado com sucesso!");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao restaurar snapshot local.");
    }
  }

  function exportarArquivo() {
    setMsg(null);
    setErro(null);
    try {
      const json = exportBackup();
      const nome = `pokedex-tcg-backup-${dataISOEmBrasilia()}.json`;
      downloadTextFile(json, nome, "application/json;charset=utf-8");
      setMsg("Backup .json exportado!");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao exportar backup.");
    }
  }

  async function importarArquivo(file: File | undefined) {
    if (!file) return;
    setMsg(null);
    setErro(null);
    try {
      const texto = await file.text();
      if (!confirm("Restaurar este backup substituirá todos os dados atuais. Continuar?")) {
        return;
      }
      importBackup(texto);
      setMsg("Backup restaurado com sucesso!");
    } catch {
      setErro("Arquivo inválido. Selecione um arquivo .json exportado por este app.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const statusLabel =
    syncStatus === "syncing"
      ? "Sincronizando..."
      : syncStatus === "synced"
        ? "Sincronizado"
        : syncStatus === "pending"
          ? "Alterações pendentes"
          : syncStatus === "error"
            ? "Atenção / Erro"
            : syncStatus === "disabled"
              ? "Não configurado"
              : "Pronto";

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-lg">
        <div className="modal-header">
          <div>
            <h2 id="backup-dialog-title" className="modal-title">
              <Cloud size={20} color="var(--primary)" /> Sincronização Google Drive e Backup
            </h2>
            <p className="modal-desc">
              Sincronize automaticamente o arquivo <code>pokedex-tcg-dados.json</code> no seu
              Google Drive (padrão App Yawalapiti: anti-wipe, proteção por timestamp e backups
              automáticos).
            </p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        {!syncConfig.deviceInitialized && (
          <div className="alert-box alert-info">
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>Primeiro acesso:</strong> ao conectar, o app vai conferir e baixar os dados já
              salvos no Google Drive automaticamente, sem apagar o Drive.
            </span>
          </div>
        )}

        <div className="modal-section">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: "0.78rem",
              color: "var(--text-muted)",
            }}
          >
            <span>
              Status: <strong style={{ color: "var(--text)" }}>{statusLabel}</strong>
            </span>
            {syncConfig.lastSyncAt && <span>{fmtDataHora(syncConfig.lastSyncAt)}</span>}
          </div>

          <label className="field">
            URL do Google Apps Script
            <input
              type="url"
              placeholder="https://script.google.com/macros/s/.../exec"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onBlur={salvarConfig}
            />
          </label>

          <label className="field">
            Token secreto
            <input
              type="password"
              placeholder="Mesmo SECRET_TOKEN definido no Apps Script"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onBlur={salvarConfig}
            />
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => {
                setAutoSync(e.target.checked);
                updateSyncConfig({
                  url: url.trim(),
                  token: token.trim(),
                  autoSync: e.target.checked,
                });
              }}
            />
            Sincronizar automaticamente ao marcar ou alterar cartas
          </label>

          <button
            type="button"
            className="btn btn-primary btn-full"
            disabled={ocupado || syncStatus === "syncing"}
            onClick={sincronizarSeguro}
          >
            <RefreshCw size={16} className={ocupado || syncStatus === "syncing" ? "spin" : ""} />
            {!syncConfig.deviceInitialized ? "Conectar e sincronizar" : "Sincronizar agora"}
          </button>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setMostrarAvancado((v) => !v)}
            >
              {mostrarAvancado ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              Opções avançadas
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setMostrarGuia((v) => !v)}
            >
              <BookOpen size={14} />
              Como configurar o Apps Script
            </button>
          </div>

          {mostrarAvancado && (
            <div className="grid-2">
              <button
                type="button"
                className="btn btn-sm"
                disabled={ocupado || syncStatus === "syncing"}
                onClick={baixarDoDrive}
              >
                <CloudDownload size={14} /> Baixar do Drive
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={ocupado || syncStatus === "syncing"}
                onClick={forcarEnvio}
              >
                <CloudUpload size={14} /> Forçar envio
              </button>
            </div>
          )}

          {mostrarGuia && (
            <div className="modal-section" style={{ background: "var(--bg)" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.5rem",
                }}
              >
                <strong style={{ fontSize: "0.82rem" }}>Passo a passo no Google Drive</strong>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={copiarCodigoAppsScript}
                >
                  {copiouScript ? <Check size={14} /> : <Copy size={14} />}
                  {copiouScript ? "Código copiado!" : "Copiar código .gs"}
                </button>
              </div>
              <ol className="code-steps">
                <li>
                  Acesse <code>script.google.com</code> e clique em <strong>Novo projeto</strong>.
                </li>
                <li>
                  Clique em <strong>Copiar código .gs</strong> acima e cole no editor, substituindo
                  o código inicial.
                </li>
                <li>
                  Altere <code>SECRET_TOKEN</code> para a sua senha secreta (e opcionalmente{" "}
                  <code>FOLDER_ID</code> para uma pasta do Drive).
                </li>
                <li>
                  Clique em <strong>Implantar → Nova implantação → App da Web</strong>. Em{" "}
                  <em>Executar como</em> deixe <strong>Eu</strong> e em <em>Quem pode acessar</em>{" "}
                  selecione <strong>Qualquer pessoa</strong>.
                </li>
                <li>
                  Copie a URL terminada em <code>/exec</code>, cole acima junto com o token e clique
                  em <strong>Conectar e sincronizar</strong>.
                </li>
              </ol>
            </div>
          )}
        </div>

        {(erro || syncError) && (
          <div className="alert-box alert-error">
            <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{erro ?? syncError}</span>
          </div>
        )}
        {msg && <div className="alert-box alert-success">{msg}</div>}

        <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
            }}
          >
            <strong
              style={{
                fontSize: "0.82rem",
                display: "flex",
                alignItems: "center",
                gap: "0.35rem",
              }}
            >
              <History size={15} color="var(--primary)" /> Backups automáticos (Recuperação)
            </strong>
            <button
              type="button"
              className="btn btn-sm"
              disabled={carregandoDriveBackups || ocupado}
              onClick={carregarBackupsDrive}
            >
              {carregandoDriveBackups ? (
                <RefreshCw size={13} className="spin" />
              ) : (
                <CloudDownload size={13} />
              )}
              Ver do Drive
            </button>
          </div>

          {driveBackups && driveBackups.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
              <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                Backups no Google Drive (<code>pokedex-tcg-backups</code>):
              </div>
              <ul className="backup-list">
                {driveBackups.map((b) => (
                  <li key={b.id} className="backup-item">
                    <div className="backup-meta">
                      <div className="backup-title">{fmtDataHora(b.updatedAt)}</div>
                      <div className="backup-sub">
                        {b.name} {b.size ? `· ${fmtTamanhoBytes(b.size)}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={ocupado}
                      onClick={() => restaurarBackupDrive(b)}
                    >
                      <RotateCcw size={12} /> Restaurar
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
            <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
              Snapshots salvos neste aparelho ({localBackups.length}/5):
            </div>
            {localBackups.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--text-muted)" }}>
                Um snapshot automático é criado sempre antes de substituir os dados locais.
              </p>
            ) : (
              <ul className="backup-list">
                {localBackups.map((b) => (
                  <li key={b.id} className="backup-item">
                    <div className="backup-meta">
                      <div className="backup-title">
                        {fmtDataHora(b.savedAt)} · {b.motivo}
                      </div>
                      <div className="backup-sub">{b.resumo}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => restaurarBackupLocal(b.id, b.motivo)}
                      >
                        <RotateCcw size={12} /> Restaurar
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => removeLocalBackup(b.id)}
                        aria-label="Excluir snapshot"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <hr className="modal-divider" />

        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          <div style={{ fontSize: "0.76rem", fontWeight: 600, color: "var(--text-muted)" }}>
            Backup manual em arquivo (.json)
          </div>
          <div className="grid-2">
            <button type="button" className="btn btn-sm" onClick={exportarArquivo}>
              <Download size={14} /> Exportar .json
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              style={{ display: "none" }}
              onChange={(e) => void importarArquivo(e.target.files?.[0])}
            />
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={14} /> Importar .json
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
