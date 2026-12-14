import { useEffect, useRef } from "react";
import { Download, Share2, X } from "lucide-react";
import { GENERATIONS, POKEDEX } from "@/data/pokedex";
import { dataISOEmBrasilia } from "@/lib/data-format";
import type { BinderData } from "@/lib/local-store";

interface ShareProgressModalProps {
  open: boolean;
  binder: BinderData;
  onClose: () => void;
}

export function ShareProgressModal({ open, binder, onClose }: ShareProgressModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 960;
    const H = 680;
    canvas.width = W;
    canvas.height = H;

    // Background
    ctx.fillStyle = "#14161c";
    ctx.fillRect(0, 0, W, H);

    // Top accent bar
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, "#dc2626");
    grad.addColorStop(0.6, "#f59e0b");
    grad.addColorStop(1, "#22c55e");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, 10);

    // Title
    ctx.fillStyle = "#f4f4f6";
    ctx.font = "800 36px 'Plus Jakarta Sans', system-ui, sans-serif";
    ctx.fillText("Pokédex TCG Checklist", 48, 72);

    ctx.fillStyle = "#a1a7b3";
    ctx.font = "500 20px Inter, system-ui, sans-serif";
    ctx.fillText(`Fichário: ${binder.name}  •  Atualizado em ${dataISOEmBrasilia()}`, 48, 106);

    const total = POKEDEX.length;
    const collectedCount = Object.keys(binder.collected).length;
    const pct = (collectedCount / total) * 100;

    // Big counter on right
    ctx.textAlign = "right";
    ctx.fillStyle = "#4ade80";
    ctx.font = "800 44px 'Plus Jakarta Sans', system-ui, sans-serif";
    ctx.fillText(`${pct.toFixed(1)}%`, W - 48, 76);
    ctx.fillStyle = "#d4d4d8";
    ctx.font = "600 20px Inter, system-ui, sans-serif";
    ctx.fillText(`${collectedCount} / ${total} Pokémon`, W - 48, 108);
    ctx.textAlign = "left";

    // Overall progress bar
    const barX = 48;
    const barY = 134;
    const barW = W - 96;
    const barH = 22;
    ctx.fillStyle = "#262b36";
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 11);
    ctx.fill();

    if (collectedCount > 0) {
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(barX, barY, Math.max(22, (barW * collectedCount) / total), barH, 11);
      ctx.fill();
    }

    // Per-generation cards (3x3 grid)
    const cols = 3;
    const gap = 18;
    const cardW = (barW - gap * (cols - 1)) / cols;
    const cardH = 132;
    const startY = 188;

    GENERATIONS.forEach((gen, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = barX + col * (cardW + gap);
      const y = startY + row * (cardH + gap);

      const genTotal = gen.end - gen.start + 1;
      let genCount = 0;
      for (let id = gen.start; id <= gen.end; id++) {
        if (binder.collected[String(id)]) genCount++;
      }
      const genPct = (genCount / genTotal) * 100;

      ctx.fillStyle = "#1d212b";
      ctx.strokeStyle = genCount === genTotal ? "#22c55e" : "#2f3544";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, cardH, 14);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#a1a7b3";
      ctx.font = "700 15px Inter, system-ui, sans-serif";
      ctx.fillText(gen.label.toUpperCase(), x + 18, y + 32);

      ctx.fillStyle = "#f4f4f6";
      ctx.font = "800 22px 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillText(gen.region, x + 18, y + 60);

      ctx.fillStyle = genCount === genTotal ? "#4ade80" : "#e4e4e7";
      ctx.font = "700 17px Inter, system-ui, sans-serif";
      ctx.fillText(`${genCount}/${genTotal} (${genPct.toFixed(0)}%)`, x + 18, y + 90);

      // Mini bar
      ctx.fillStyle = "#2b3140";
      ctx.beginPath();
      ctx.roundRect(x + 18, y + 104, cardW - 36, 10, 5);
      ctx.fill();

      if (genCount > 0) {
        ctx.fillStyle = genCount === genTotal ? "#22c55e" : "#ef4444";
        ctx.beginPath();
        ctx.roundRect(x + 18, y + 104, Math.max(10, ((cardW - 36) * genCount) / genTotal), 10, 5);
        ctx.fill();
      }
    });

    // Footer
    ctx.fillStyle = "#7c8391";
    ctx.font = "500 15px Inter, system-ui, sans-serif";
    ctx.fillText("Pokédex Nacional TCG (1.025 espécies • pt-BR)", 48, H - 24);
  }, [open, binder]);

  if (!open) return null;

  function handleDownloadPng() {
    if (!canvasRef.current) return;
    const link = document.createElement("a");
    link.download = `pokedex-tcg-progresso-${dataISOEmBrasilia()}.png`;
    link.href = canvasRef.current.toDataURL("image/png");
    link.click();
  }

  async function handleNativeShare() {
    if (!canvasRef.current) return;
    const total = POKEDEX.length;
    const count = Object.keys(binder.collected).length;
    const pct = ((count / total) * 100).toFixed(1);
    const text = `Minha Pokédex TCG (${binder.name}): ${count}/${total} Pokémon (${pct}%)!`;

    if (navigator.share && canvasRef.current.toBlob) {
      canvasRef.current.toBlob(async (blob) => {
        if (!blob) return;
        const file = new File([blob], `pokedex-tcg-${dataISOEmBrasilia()}.png`, {
          type: "image/png",
        });
        try {
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ title: "Progresso Pokédex TCG", text, files: [file] });
            return;
          }
          await navigator.share({ title: "Progresso Pokédex TCG", text });
        } catch {
          // usuário cancelou compartilhamento
        }
      }, "image/png");
    } else {
      handleDownloadPng();
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-lg">
        <div className="modal-header">
          <div>
            <h2 id="share-modal-title" className="modal-title">
              <Share2 size={19} color="var(--primary)" /> Compartilhar Progresso
            </h2>
            <p className="modal-desc">
              Baixe ou compartilhe o resumo visual da sua coleção por geração.
            </p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <canvas ref={canvasRef} className="share-canvas-preview" />

        <div className="modal-footer">
          <button type="button" className="btn" onClick={handleDownloadPng}>
            <Download size={15} /> Baixar PNG
          </button>
          {"share" in navigator && (
            <button type="button" className="btn btn-primary" onClick={handleNativeShare}>
              <Share2 size={15} /> Compartilhar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
