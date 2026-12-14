import { useMemo, useState } from "react";
import { Check, Copy, ExternalLink, MessageCircle, Share2, X } from "lucide-react";
import { POKEDEX, type PokemonEntry } from "@/data/pokedex";
import type { CardDetails } from "@/lib/local-store";
import { buildWhatsAppListText, type WhatsAppListKind } from "@/lib/whatsapp-list";

interface WhatsAppListModalProps {
  open: boolean;
  binderName: string;
  scopeLabel: string;
  scopedPokemon: PokemonEntry[];
  collected: Record<string, CardDetails>;
  onClose: () => void;
}

export function WhatsAppListModal({
  open,
  binderName,
  scopeLabel,
  scopedPokemon,
  collected,
  onClose,
}: WhatsAppListModalProps) {
  const [kind, setKind] = useState<WhatsAppListKind>("missing");
  const [useFullDex, setUseFullDex] = useState(false);
  const [copied, setCopied] = useState(false);

  const listText = useMemo(() => {
    return buildWhatsAppListText({
      kind,
      binderName,
      scopeLabel: useFullDex ? "Pokédex Completa" : scopeLabel,
      pokemonList: useFullDex ? POKEDEX : scopedPokemon,
      collected,
    });
  }, [kind, binderName, scopeLabel, useFullDex, scopedPokemon, collected]);

  if (!open) return null;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(listText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      // fallback manual selection
    }
  }

  async function handleNativeShare() {
    if (!navigator.share) return;
    try {
      await navigator.share({
        title: `Lista Pokémon TCG (${binderName})`,
        text: listText,
      });
    } catch {
      // cancelado pelo usuário
    }
  }

  const waUrl = `https://wa.me/?text=${encodeURIComponent(listText.slice(0, 3500))}`;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-lg">
        <div className="modal-header">
          <div>
            <h2 id="wa-modal-title" className="modal-title">
              <MessageCircle size={19} color="#16a34a" /> Lista para WhatsApp e Trocas
            </h2>
            <p className="modal-desc">
              Gere e copie sua lista formatada para enviar em grupos de troca ou lojas de TCG.
            </p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", justifyContent: "space-between", alignItems: "center" }}>
          <div className="segmented" role="tablist">
            <button
              type="button"
              className={kind === "missing" ? "active" : ""}
              onClick={() => setKind("missing")}
            >
              Faltantes
            </button>
            <button
              type="button"
              className={kind === "upgrade" ? "active" : ""}
              onClick={() => setKind("upgrade")}
            >
              ★ Upgrade
            </button>
            <button
              type="button"
              className={kind === "trade" ? "active" : ""}
              onClick={() => setKind("trade")}
            >
              ⇄ P/ Troca
            </button>
          </div>

          <label className="checkbox-row" style={{ fontSize: "0.8rem" }}>
            <input
              type="checkbox"
              checked={useFullDex}
              onChange={(e) => setUseFullDex(e.target.checked)}
            />
            Usar toda a Pokédex (1.025)
          </label>
        </div>

        <textarea
          readOnly
          rows={11}
          value={listText}
          style={{
            width: "100%",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            background: "var(--bg)",
            padding: "0.75rem",
            fontSize: "0.82rem",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            resize: "vertical",
          }}
        />

        <div className="modal-footer">
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn"
            style={{ textDecoration: "none" }}
          >
            <ExternalLink size={14} /> Abrir no WhatsApp
          </a>
          {"share" in navigator && (
            <button type="button" className="btn" onClick={handleNativeShare}>
              <Share2 size={14} /> Compartilhar
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={handleCopy}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? "Copiado!" : "Copiar texto"}
          </button>
        </div>
      </div>
    </div>
  );
}
