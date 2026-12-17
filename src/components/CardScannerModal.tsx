import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Camera,
  Check,
  ChevronDown,
  ExternalLink,
  Flashlight,
  ImagePlus,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  SunMedium,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react";
import {
  POKEDEX,
  formatDexNumber,
  getPokemonArtworkUrl,
  getPokemonSpriteFallbackUrl,
  type PokemonEntry,
} from "@/data/pokedex";
import {
  computeCoverCropRect,
  disposeOcrWorker,
  identifyCardWithFreeGemini,
  identifyScannedCard,
  rankTcgCardsForScan,
  warmUpOcrWorker,
  type PokemonScanCandidate,
  type RankedScanCard,
  type ScanIdentificationResult,
} from "@/lib/card-scanner";
import {
  clearStoredGeminiApiKey,
  getStoredGeminiApiKey,
  setStoredGeminiApiKey,
} from "@/lib/gemini-card-vision";
import { isNativeMlKitAvailable } from "@/lib/native-ocr";
import type { CardDetails } from "@/lib/local-store";
import { CARD_LANGUAGES } from "@/lib/tcg-options";
import {
  buildCardImageCandidates,
  fetchTcgCardDetail,
  formatSelectedSetName,
  getTcgCardImageFallbackUrl,
  getTcgCardImageUrl,
  mapTcgDexRarity,
  matchesTcgCardQuery,
  searchTcgCardsForPokemon,
  type TcgDexCardSummary,
} from "@/lib/tcgdex";

interface CardScannerModalProps {
  open: boolean;
  collected: Record<string, CardDetails>;
  onClose: () => void;
  onSaveCard: (pokemonId: number, details: CardDetails, markCollected: boolean) => void;
  onToast: (msg: string) => void;
}

type ScannerPhase = "camera" | "scanning" | "result";

interface ExtendedCameraCapabilities {
  torch?: boolean;
  focusMode?: string[];
  exposureCompensation?: { min?: number; max?: number; step?: number };
  zoom?: { min?: number; max?: number; step?: number };
}

interface ScannerImageProps {
  candidates: string[];
  alt: string;
  className?: string;
  fallbackPokemon?: PokemonEntry | null;
  onResolvedUrl?: (url: string) => void;
}

function ScannerCardImage({
  candidates,
  alt,
  className,
  fallbackPokemon,
  onResolvedUrl,
}: ScannerImageProps) {
  const [attempt, setAttempt] = useState(0);
  const key = candidates.join("|");

  useEffect(() => {
    setAttempt(0);
  }, [key]);

  const src = candidates[attempt];
  if (!src) {
    if (!fallbackPokemon) return null;
    return (
      <div className="tcg-picker-no-img">
        <img
          src={getPokemonArtworkUrl(fallbackPokemon.id)}
          onError={(e) => {
            const img = e.currentTarget;
            img.onerror = null;
            img.src = getPokemonSpriteFallbackUrl(fallbackPokemon.id);
          }}
          alt={fallbackPokemon.name}
        />
        <span>Sem scan</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      onLoad={() => onResolvedUrl?.(src)}
      onError={() => setAttempt((prev) => prev + 1)}
    />
  );
}

function normalizeTextQuery(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function CardScannerModal({
  open,
  collected,
  onClose,
  onSaveCard,
  onToast,
}: CardScannerModalProps) {
  const [phase, setPhase] = useState<ScannerPhase>("camera");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [antiGlareSupported, setAntiGlareSupported] = useState(false);
  const [antiGlareOn, setAntiGlareOn] = useState(false);
  const [zoomSupported, setZoomSupported] = useState(false);
  const [cameraZoom, setCameraZoom] = useState<number>(1);

  const [scanStage, setScanStage] = useState("Preparando OCR local...");
  const [scanProgress, setScanProgress] = useState(0);
  const [scanError, setScanError] = useState<string | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);

  const [scanResult, setScanResult] = useState<ScanIdentificationResult | null>(null);
  const [pokemonCandidates, setPokemonCandidates] = useState<PokemonScanCandidate[]>([]);
  const [selectedPokemon, setSelectedPokemon] = useState<PokemonEntry | null>(null);
  const [rankedCards, setRankedCards] = useState<RankedScanCard[]>([]);
  const [selectedCard, setSelectedCard] = useState<TcgDexCardSummary | null>(null);
  const [loadingPokemonCards, setLoadingPokemonCards] = useState(false);
  const [tcgdexError, setTcgdexError] = useState(false);

  const [printFilter, setPrintFilter] = useState("");
  const [manualSearch, setManualSearch] = useState("");
  const [showManualSearch, setShowManualSearch] = useState(false);

  const [geminiKey, setGeminiKey] = useState("");
  const [geminiKeyDraft, setGeminiKeyDraft] = useState("");
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [cardLanguage, setCardLanguage] = useState("");
  const [cardRarity, setCardRarity] = useState("");
  const [cardSetName, setCardSetName] = useState("");
  const [reverseHolo, setReverseHolo] = useState(false);
  const [forTrade, setForTrade] = useState(false);

  const [zoomOpen, setZoomOpen] = useState(false);
  const [sessionCount, setSessionCount] = useState(0);
  const [lastSavedLabel, setLastSavedLabel] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const guideRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const aiKeyInputRef = useRef<HTMLInputElement | null>(null);
  const lastCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const exposureRangeRef = useRef<{ min: number; max: number } | null>(null);
  const zoomMaxRef = useRef<number>(1);
  const scanReqIdRef = useRef(0);
  const switchPokemonReqRef = useRef(0);
  const resolvedUrlsRef = useRef<Record<string, string>>({});
  const openRef = useRef(open);
  openRef.current = open;

  const stopCameraStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore track stop failure
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
    setAntiGlareOn(false);
    setAntiGlareSupported(false);
    exposureRangeRef.current = null;
    setCameraZoom(1);
    setZoomSupported(false);
    zoomMaxRef.current = 1;
    setCameraStarting(false);
  }, []);

  const startCamera = useCallback(async () => {
    stopCameraStream();
    setCameraError(null);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      setCameraError(
        "Câmera ao vivo indisponível neste ambiente. Use o botão abaixo para enviar uma foto ou usar a câmera do sistema.",
      );
      return;
    }

    setCameraStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });

      if (!openRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }

      const track = stream.getVideoTracks()[0];
      const caps = track?.getCapabilities?.() as ExtendedCameraCapabilities | undefined;
      setTorchSupported(Boolean(caps?.torch));

      if (
        caps?.exposureCompensation &&
        typeof caps.exposureCompensation.min === "number" &&
        typeof caps.exposureCompensation.max === "number" &&
        caps.exposureCompensation.min < 0
      ) {
        exposureRangeRef.current = {
          min: caps.exposureCompensation.min,
          max: caps.exposureCompensation.max,
        };
        setAntiGlareSupported(true);
      }

      if (caps?.zoom && typeof caps.zoom.max === "number" && caps.zoom.max >= 1.5) {
        zoomMaxRef.current = caps.zoom.max;
        setZoomSupported(true);
      }

      if (caps?.focusMode?.includes("continuous")) {
        void track
          .applyConstraints({
            advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
          })
          .catch(() => {});
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setCameraError(
          "Permissão da câmera negada. Libere o acesso nas configurações ou selecione uma foto da galeria.",
        );
      } else {
        setCameraError(
          "Não foi possível iniciar a câmera ao vivo. Você ainda pode tirar foto pelo sistema ou escolher da galeria.",
        );
      }
    } finally {
      setCameraStarting(false);
    }
  }, [stopCameraStream]);

  // Gerencia abertura/fechamento do modal
  useEffect(() => {
    if (!open) {
      scanReqIdRef.current++;
      stopCameraStream();
      lastCanvasRef.current = null;
      setZoomOpen(false);
      void disposeOcrWorker();
      return;
    }

    const storedKey = getStoredGeminiApiKey();
    setGeminiKey(storedKey);
    setGeminiKeyDraft(storedKey);
    setShowAiSettings(false);
    setAiLoading(false);
    setAiError(null);

    setPhase("camera");
    setCameraError(null);
    setScanError(null);
    setPreviewDataUrl(null);
    setScanResult(null);
    setPokemonCandidates([]);
    setSelectedPokemon(null);
    setRankedCards([]);
    setSelectedCard(null);
    setPrintFilter("");
    setManualSearch("");
    setShowManualSearch(false);
    setSessionCount(0);
    setLastSavedLabel(null);
    setZoomOpen(false);
    resolvedUrlsRef.current = {};

    // Pré-aquece Tesseract apenas quando o motor nativo Android ML Kit não está presente
    if (!isNativeMlKitAvailable()) {
      void warmUpOcrWorker().catch(() => {});
    }
  }, [open, stopCameraStream]);

  // Ativa stream ao vivo apenas quando está na fase camera
  useEffect(() => {
    if (!open || phase !== "camera") {
      stopCameraStream();
      return;
    }
    void startCamera();
    return () => {
      stopCameraStream();
    };
  }, [open, phase, startCamera, stopCameraStream]);

  // Escape para fechar zoom ou modal
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (zoomOpen) {
        setZoomOpen(false);
      } else {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, zoomOpen, onClose]);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      onToast("Lanterna não suportada neste modo da câmera.");
    }
  }

  async function toggleAntiGlare() {
    const track = streamRef.current?.getVideoTracks()[0];
    const range = exposureRangeRef.current;
    if (!track || !antiGlareSupported || !range) return;
    const next = !antiGlareOn;
    const ev = next ? Math.max(range.min, Math.min(-1.0, range.min * 0.45)) : 0;
    try {
      await track.applyConstraints({
        advanced: [{ exposureCompensation: ev } as MediaTrackConstraintSet],
      });
      setAntiGlareOn(next);
    } catch {
      onToast("Controle anti-brilho não disponível nesta câmera.");
    }
  }

  async function toggleCameraZoom() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !zoomSupported) return;
    const nextZoom = cameraZoom > 1.1 ? 1 : Math.min(1.5, zoomMaxRef.current);
    try {
      await track.applyConstraints({
        advanced: [{ zoom: nextZoom } as MediaTrackConstraintSet],
      });
      setCameraZoom(nextZoom);
    } catch {
      onToast("Zoom nativo não suportado neste modo.");
    }
  }

  function handleSaveGeminiKey() {
    const trimmed = geminiKeyDraft.trim();
    setStoredGeminiApiKey(trimmed);
    setGeminiKey(trimmed);
    setAiError(null);
    if (trimmed) {
      setShowAiSettings(false);
      onToast("Chave gratuita salva neste aparelho!");
    } else {
      onToast("Chave removida.");
    }
  }

  function handleClearGeminiKey() {
    clearStoredGeminiApiKey();
    setGeminiKey("");
    setGeminiKeyDraft("");
    setAiError(null);
    onToast("Chave de IA removida deste aparelho.");
  }

  function applyIdentificationResult(result: ScanIdentificationResult) {
    const topCard = result.rankedCards[0]?.card ?? null;
    setScanResult(result);
    setPokemonCandidates(result.parsed.candidates);
    setSelectedPokemon(result.selectedPokemon);
    setRankedCards(result.rankedCards);
    setSelectedCard(topCard);
    setTcgdexError(result.tcgdexError);
    setPrintFilter("");
    setManualSearch("");
    setShowManualSearch(result.selectedPokemon === null);
    setCardRarity(result.topCardRarity);
    setCardSetName(result.topCardSetName);
    setCardLanguage(
      result.parsed.bottom.detectedLanguage ??
        (topCard?.lang === "pt" ? "pt-BR" : topCard?.lang === "en" ? "en" : ""),
    );
    setReverseHolo(false);
    setForTrade(false);
    setPhase("result");
  }

  function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") resolve(reader.result);
        else reject(new Error("Leitura inválida"));
      };
      reader.onerror = () => reject(new Error("Falha ao ler arquivo"));
      reader.readAsDataURL(file);
    });
  }

  async function runIdentification(
    canvas: HTMLCanvasElement,
    dataUrl: string,
    rawFile?: Blob | File,
  ) {
    const reqId = ++scanReqIdRef.current;
    lastCanvasRef.current = canvas;
    resolvedUrlsRef.current = {};
    setPreviewDataUrl(dataUrl);
    setScanError(null);
    setAiError(null);
    setAiLoading(false);
    setScanStage("Preparando motor OCR local...");
    setScanProgress(8);
    setPhase("scanning");

    try {
      const result = await identifyScannedCard(canvas, {
        rawFile,
        onProgress: (stage, pct) => {
          if (scanReqIdRef.current !== reqId) return;
          setScanStage(stage);
          if (typeof pct === "number" && Number.isFinite(pct)) {
            setScanProgress(Math.max(8, Math.min(98, Math.round(pct * 100))));
          }
        },
      });

      if (scanReqIdRef.current !== reqId || !openRef.current) return;
      applyIdentificationResult(result);
    } catch (err) {
      if (scanReqIdRef.current !== reqId || !openRef.current) return;
      const msg =
        err instanceof Error && err.message
          ? `Falha ao ler a imagem (${err.message}).`
          : "Não foi possível analisar a imagem.";
      setScanError(msg);
      setCameraError(msg);
      setPhase("camera");
    }
  }

  async function handleTryWithFreeAi() {
    if (!geminiKey) {
      setShowAiSettings(true);
      onToast("Cole sua chave gratuita do Google AI Studio (sem cartão) para ativar.");
      setTimeout(() => {
        aiKeyInputRef.current?.focus();
      }, 60);
      return;
    }
    const canvas = lastCanvasRef.current;
    if (!canvas) {
      onToast("Capture ou selecione uma imagem antes de usar a IA.");
      return;
    }

    const reqId = ++scanReqIdRef.current;
    setAiLoading(true);
    setAiError(null);

    try {
      const result = await identifyCardWithFreeGemini(canvas, geminiKey, (stage, pct) => {
        if (scanReqIdRef.current !== reqId) return;
        setScanStage(stage);
        if (typeof pct === "number" && Number.isFinite(pct)) {
          setScanProgress(Math.max(15, Math.min(98, Math.round(pct * 100))));
        }
      });

      if (scanReqIdRef.current !== reqId || !openRef.current) return;
      applyIdentificationResult(result);
      if (result.selectedPokemon) {
        onToast(
          `IA identificou ${formatDexNumber(result.selectedPokemon.id)} ${result.selectedPokemon.name}!`,
        );
      } else {
        setAiError("A IA respondeu, mas não encontrou o Pokémon na Pokédex.");
      }
    } catch (err) {
      if (scanReqIdRef.current !== reqId || !openRef.current) return;
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Não foi possível consultar a IA gratuita.";
      setAiError(msg);
    } finally {
      if (scanReqIdRef.current === reqId && openRef.current) {
        setAiLoading(false);
      }
    }
  }

  function handleCaptureFrame() {
    const video = videoRef.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) {
      onToast("Aguarde a câmera carregar antes de capturar.");
      return;
    }

    const crop = guideRef.current
      ? computeCoverCropRect(
          video.videoWidth,
          video.videoHeight,
          video.getBoundingClientRect(),
          guideRef.current.getBoundingClientRect(),
        )
      : {
          x: 0,
          y: 0,
          width: video.videoWidth,
          height: video.videoHeight,
        };

    const canvas = document.createElement("canvas");
    const maxW = 1200;
    const scale = crop.width > maxW ? maxW / crop.width : 1;
    canvas.width = Math.max(1, Math.round(crop.width * scale));
    canvas.height = Math.max(1, Math.round(crop.height * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      video,
      crop.x,
      crop.y,
      crop.width,
      crop.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );

    const preview = canvas.toDataURL("image/jpeg", 0.85);
    stopCameraStream();
    canvas.toBlob((blob) => {
      void runIdentification(canvas, preview, blob ?? undefined);
    }, "image/png");
  }

  async function handleImageFile(file: File | undefined) {
    if (!file) return;
    stopCameraStream();

    let bitmap: ImageBitmap | null = null;
    try {
      const fileDataUrl = await readFileAsDataUrl(file);
      let natW = 0;
      let natH = 0;
      let drawSource: CanvasImageSource;

      if (typeof createImageBitmap === "function") {
        try {
          bitmap = await createImageBitmap(file);
          natW = bitmap.width;
          natH = bitmap.height;
          drawSource = bitmap;
        } catch {
          bitmap = null;
        }
      }

      if (!bitmap) {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("Imagem inválida"));
          img.src = fileDataUrl;
        });
        natW = img.naturalWidth || img.width;
        natH = img.naturalHeight || img.height;
        drawSource = img;
      }

      const maxDim = 1500;
      const scale = Math.max(natW, natH) > maxDim ? maxDim / Math.max(natW, natH) : 1;

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(natW * scale));
      canvas.height = Math.max(1, Math.round(natH * scale));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas indisponível");

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(drawSource!, 0, 0, canvas.width, canvas.height);
      void runIdentification(canvas, fileDataUrl, file);
    } catch {
      onToast("Não foi possível abrir a imagem selecionada.");
      setPhase("camera");
    } finally {
      if (bitmap) {
        try {
          bitmap.close();
        } catch {
          // ignore
        }
      }
    }
  }

  async function handleSelectPrint(card: TcgDexCardSummary) {
    setSelectedCard(card);
    setCardSetName(formatSelectedSetName(card.setName, card.displayNumber, card.setCode));
    if (!cardLanguage) {
      setCardLanguage(card.lang === "pt" ? "pt-BR" : "en");
    }

    const detail = await fetchTcgCardDetail(card.id, card.lang);
    if (detail) {
      if (detail.set?.name && (card.lang === "pt" || card.setName === card.setId)) {
        setCardSetName(formatSelectedSetName(detail.set.name, card.displayNumber, card.setCode));
      }
      const mapped = mapTcgDexRarity(detail.rarity);
      if (mapped) setCardRarity(mapped);
    }
  }

  async function handleSelectPokemon(pokemon: PokemonEntry) {
    const reqId = ++switchPokemonReqRef.current;
    setSelectedPokemon(pokemon);
    setShowManualSearch(false);
    setManualSearch("");
    setPrintFilter("");
    setLoadingPokemonCards(true);
    setTcgdexError(false);

    try {
      const res = await searchTcgCardsForPokemon(pokemon, "all");
      if (switchPokemonReqRef.current !== reqId) return;

      const ranked = scanResult
        ? rankTcgCardsForScan(res.cards, scanResult.parsed)
        : res.cards.map((card) => ({
            card,
            score: 0,
            exactSetAndNumber: false,
            reasons: [],
          }));
      setRankedCards(ranked);
      const first = ranked[0]?.card ?? null;
      setSelectedCard(first);
      if (first) {
        await handleSelectPrint(first);
      } else {
        setCardSetName("");
        setCardRarity("");
      }
    } catch {
      if (switchPokemonReqRef.current !== reqId) return;
      setTcgdexError(true);
      setRankedCards([]);
      setSelectedCard(null);
      setCardSetName("");
      setCardRarity("");
    } finally {
      if (switchPokemonReqRef.current === reqId) {
        setLoadingPokemonCards(false);
      }
    }
  }

  const manualPokemonHits = useMemo(() => {
    const q = normalizeTextQuery(manualSearch);
    if (!q) return [];
    const digits = q.replace(/^#/, "");
    return POKEDEX.filter((p) => {
      if (/^\d+$/.test(digits) && String(p.id).includes(digits)) return true;
      return (
        p.searchKey.includes(q) ||
        normalizeTextQuery(p.nameEn ?? "").includes(q)
      );
    }).slice(0, 8);
  }, [manualSearch]);

  const filteredRankedCards = useMemo(() => {
    if (!printFilter.trim()) return rankedCards;
    return rankedCards.filter((r) => matchesTcgCardQuery(r.card, printFilter));
  }, [rankedCards, printFilter]);

  function resolveCardImageCandidates(
    card: TcgDexCardSummary,
    quality: "low" | "high" = "low",
  ): string[] {
    const resolved = resolvedUrlsRef.current[card.id];
    const fromCard = buildCardImageCandidates({
      image: card.image,
      setId: card.setId,
      localId: card.localId,
      serie: card.serie,
      preferPt: card.lang === "pt" || card.hasPtImage,
      quality,
    });
    const list: string[] = [];
    if (resolved) {
      list.push(quality === "high" ? getTcgCardImageUrl(resolved, "high") : resolved);
    }
    list.push(...fromCard);
    if (card.fallbackImages?.length) {
      list.push(...card.fallbackImages);
    }
    return Array.from(new Set(list.filter(Boolean)));
  }

  const existingDetails = selectedPokemon
    ? collected[String(selectedPokemon.id)]
    : undefined;

  function buildSavedDetails(): CardDetails {
    const resolvedImg = selectedCard
      ? resolvedUrlsRef.current[selectedCard.id] ??
        selectedCard.image ??
        selectedCard.fallbackImages[0]
      : undefined;

    return {
      // Preserva notas/tags do fichário se já existiam, mas substitui identidade da carta
      ...(existingDetails?.notes ? { notes: existingDetails.notes } : {}),
      ...(existingDetails?.wantUpgrade ? { wantUpgrade: true } : {}),
      ...(existingDetails?.firstEdition ? { firstEdition: true } : {}),
      ...(existingDetails?.collectedAt ? { collectedAt: existingDetails.collectedAt } : {}),
      ...(selectedCard ? { cardId: selectedCard.id, cardName: selectedCard.name, cardLang: selectedCard.lang } : {}),
      ...(resolvedImg ? { cardImage: resolvedImg } : {}),
      ...(cardSetName.trim() ? { setName: cardSetName.trim() } : {}),
      ...(cardLanguage.trim() ? { language: cardLanguage.trim() } : {}),
      ...(cardRarity.trim() ? { rarity: cardRarity.trim() } : {}),
      ...(reverseHolo ? { reverseHolo: true } : {}),
      ...(forTrade ? { forTrade: true } : {}),
    };
  }

  function handleConfirmSave(continueScanning: boolean) {
    if (!selectedPokemon) return;
    const nextDetails = buildSavedDetails();
    const isReplacing = Boolean(existingDetails);
    onSaveCard(selectedPokemon.id, nextDetails, true);

    const label = `${formatDexNumber(selectedPokemon.id)} ${selectedPokemon.name}`;
    setSessionCount((c) => c + 1);
    setLastSavedLabel(label);
    onToast(
      isReplacing
        ? `Carta de ${label} atualizada na coleção!`
        : `${label} adicionada à coleção!`,
    );

    if (continueScanning) {
      setPhase("camera");
      setScanError(null);
    } else {
      onClose();
    }
  }

  function handleMarkForTradeOnly() {
    if (!selectedPokemon || !existingDetails) return;
    onSaveCard(
      selectedPokemon.id,
      {
        ...existingDetails,
        forTrade: true,
      },
      true,
    );
    const label = `${formatDexNumber(selectedPokemon.id)} ${selectedPokemon.name}`;
    setSessionCount((c) => c + 1);
    setLastSavedLabel(`${label} (troca)`);
    onToast(`${label} marcada como disponível para troca!`);
    setPhase("camera");
  }

  if (!open) return null;

  const zoomCandidates = selectedCard
    ? resolveCardImageCandidates(selectedCard, "high")
    : existingDetails?.cardImage
      ? Array.from(
          new Set(
            [
              getTcgCardImageUrl(existingDetails.cardImage, "high"),
              existingDetails.cardImage,
              getTcgCardImageFallbackUrl(existingDetails.cardImage, "high"),
            ].filter(Boolean),
          ),
        )
      : [];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scanner-modal-title"
      onClick={onClose}
    >
      <div
        className="modal-card modal-lg scanner-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
            <h2 id="scanner-modal-title" className="modal-title" style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <Camera size={18} /> Escanear Carta
            </h2>
            {sessionCount > 0 && (
              <span className="scanner-session-pill" title={lastSavedLabel ?? undefined}>
                <Check size={12} /> {sessionCount} {sessionCount === 1 ? "adicionada" : "adicionadas"}
              </span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
            <button
              type="button"
              id="btn-scanner-ai-settings"
              className={`scanner-ai-btn ${geminiKey ? "configured" : ""}`}
              onClick={() => setShowAiSettings((v) => !v)}
              aria-expanded={showAiSettings}
              title="Configurar reforço opcional com IA gratuita do Google AI Studio (sem cartão de crédito)"
            >
              <KeyRound size={13} />
              <span>IA Grátis</span>
              {geminiKey && <span className="scanner-ai-dot" aria-hidden="true" />}
            </button>

            <button
              type="button"
              className="modal-close"
              onClick={onClose}
              aria-label="Fechar scanner"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {showAiSettings && (
          <div className="scanner-ai-panel">
            <div className="scanner-ai-panel-head">
              <strong style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                <Sparkles size={14} /> Reforço com IA Grátis (opcional · sem cartão)
              </strong>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-ghost btn-sm"
                style={{ fontSize: "0.74rem" }}
              >
                Abrir Google AI Studio <ExternalLink size={12} />
              </a>
            </div>
            <p className="scanner-ai-panel-desc">
              Todas as leituras normais usam OCR offline 100% gratuito. Se uma carta muito brilhante/Holo esconder o texto, você pode usar sua chave gratuita do Google AI Studio (sem cadastrar cartão de crédito — se atingir a cota diária, apenas volta ao OCR local). A chave fica salva somente neste aparelho e nunca vai para o Google Drive.
            </p>
            <div className="scanner-ai-key-row">
              <input
                ref={aiKeyInputRef}
                id="scanner-gemini-key-input"
                type="password"
                className="scanner-ai-key-input"
                placeholder="Cole sua chave gratuita do Google AI Studio (AIza...)..."
                value={geminiKeyDraft}
                onChange={(e) => setGeminiKeyDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleSaveGeminiKey();
                  }
                }}
              />
              <button
                type="button"
                id="btn-scanner-save-ai-key"
                className="btn btn-primary btn-sm"
                onClick={handleSaveGeminiKey}
              >
                Salvar chave
              </button>
              {geminiKey && (
                <button
                  type="button"
                  id="btn-scanner-clear-ai-key"
                  className="btn btn-sm"
                  onClick={handleClearGeminiKey}
                  title="Remover chave salva"
                >
                  <Trash2 size={13} /> Remover
                </button>
              )}
            </div>
          </div>
        )}

        {/* Inputs ocultos de foto / galeria */}
        <input
          ref={galleryInputRef}
          id="scanner-gallery-input"
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void handleImageFile(file);
          }}
        />
        <input
          ref={nativeCameraInputRef}
          id="scanner-native-camera-input"
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void handleImageFile(file);
          }}
        />

        {phase === "camera" && (
          <div className="scanner-body">
            <p className="scanner-hint">
              Enquadre a carta na moldura. Em cartas EX, Mega ou brilhantes, incline levemente (~15°) para evitar reflexo forte no nome e no rodapé.
            </p>

            <div className="scanner-viewport">
              <video
                ref={videoRef}
                className="scanner-video"
                autoPlay
                playsInline
                muted
              />

              {!cameraError && (
                <div className="scanner-overlay" aria-hidden="true">
                  <div ref={guideRef} className="scanner-card-frame">
                    <div className="scanner-roi-band top">
                      <span>Nome do Pokémon</span>
                    </div>
                    <div className="scanner-roi-band bottom">
                      <span>Sigla · Nº/Total</span>
                    </div>
                  </div>
                </div>
              )}

              {cameraStarting && !cameraError && (
                <div className="scanner-status-overlay">
                  <Loader2 size={24} className="spin" />
                  <span>Abrindo câmera…</span>
                </div>
              )}

              {cameraError && (
                <div className="scanner-fallback-overlay">
                  <Camera size={32} />
                  <p>{cameraError}</p>
                  <div className="scanner-fallback-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => nativeCameraInputRef.current?.click()}
                    >
                      <Camera size={16} /> Abrir câmera do sistema
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => galleryInputRef.current?.click()}
                    >
                      <ImagePlus size={16} /> Escolher da galeria
                    </button>
                  </div>
                </div>
              )}

              {!cameraError && (torchSupported || antiGlareSupported || zoomSupported) && (
                <div className="scanner-camera-tools">
                  {antiGlareSupported && (
                    <button
                      type="button"
                      id="btn-scanner-antiglare"
                      className={`scanner-cam-tool-btn ${antiGlareOn ? "active" : ""}`}
                      onClick={() => void toggleAntiGlare()}
                      aria-label="Alternar modo anti-brilho (-EV)"
                      title="Reduz exposição para evitar estouro de luz em cartas brilhantes"
                    >
                      <SunMedium size={14} />
                      <span>-EV</span>
                    </button>
                  )}
                  {zoomSupported && (
                    <button
                      type="button"
                      id="btn-scanner-zoom"
                      className={`scanner-cam-tool-btn ${cameraZoom > 1.1 ? "active" : ""}`}
                      onClick={() => void toggleCameraZoom()}
                      aria-label="Alternar zoom da câmera"
                      title="Aproximar carta (1,5×)"
                    >
                      <span>{cameraZoom > 1.1 ? "1.5×" : "1×"}</span>
                    </button>
                  )}
                  {torchSupported && (
                    <button
                      type="button"
                      className={`scanner-cam-tool-btn ${torchOn ? "active" : ""}`}
                      onClick={() => void toggleTorch()}
                      aria-label={torchOn ? "Desligar lanterna" : "Ligar lanterna"}
                      title={torchOn ? "Desligar lanterna" : "Ligar lanterna"}
                    >
                      <Flashlight size={15} />
                    </button>
                  )}
                </div>
              )}
            </div>

            {scanError && (
              <div className="scanner-error-note" role="alert">
                {scanError}
              </div>
            )}

            <div className="scanner-camera-actions">
              <button
                type="button"
                id="btn-scanner-capture"
                className="btn btn-primary"
                disabled={Boolean(cameraError) || cameraStarting}
                onClick={handleCaptureFrame}
              >
                <Camera size={16} /> Capturar e Escanear
              </button>
              <button
                type="button"
                id="btn-scanner-gallery"
                className="btn"
                onClick={() => galleryInputRef.current?.click()}
              >
                <ImagePlus size={16} /> Foto da galeria
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => nativeCameraInputRef.current?.click()}
                title="Usar aplicativo de câmera nativo do celular"
              >
                Câmera nativa
              </button>
            </div>
          </div>
        )}

        {phase === "scanning" && (
          <div className="scanner-scanning-box">
            {previewDataUrl && (
              <div className="scanner-scan-thumb-wrap">
                <img
                  src={previewDataUrl}
                  alt="Carta capturada"
                  className="scanner-scan-thumb"
                />
                <div className="scanner-scan-line" aria-hidden="true" />
              </div>
            )}
            <div className="scanner-scanning-meta">
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontWeight: 700 }}>
                <Loader2 size={17} className="spin" />
                <span>{scanStage}</span>
              </div>
              <div className="progress-bar-track" style={{ width: "min(320px, 100%)" }}>
                <div
                  className="progress-bar-fill"
                  style={{ width: `${scanProgress}%` }}
                />
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  scanReqIdRef.current++;
                  setPhase("camera");
                }}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {phase === "result" && (
          <div className="scanner-body">
            {/* Cabeçalho do Pokémon identificado */}
            <div className="scanner-pokemon-header">
              {selectedPokemon ? (
                <div className="scanner-pokemon-ident">
                  <img
                    src={getPokemonArtworkUrl(selectedPokemon.id)}
                    onError={(e) => {
                      const img = e.currentTarget;
                      img.onerror = null;
                      img.src = getPokemonSpriteFallbackUrl(selectedPokemon.id);
                    }}
                    alt={selectedPokemon.name}
                    className="scanner-pokemon-art"
                  />
                  <div className="scanner-pokemon-info">
                    <div className="scanner-pokemon-title-row">
                      <span className="dex-num">{formatDexNumber(selectedPokemon.id)}</span>
                      <strong>{selectedPokemon.name}</strong>
                      {existingDetails ? (
                        <span className="scanner-status-badge collected">
                          <Check size={12} /> Já está na pasta
                        </span>
                      ) : (
                        <span className="scanner-status-badge new">
                          <Sparkles size={12} /> Novo na pasta
                        </span>
                      )}
                    </div>
                    {scanResult?.parsed.bottom && (
                      <div className="scanner-ocr-chips">
                        {scanResult.parsed.bottom.setCode && (
                          <span className="scanner-meta-chip">
                            Set: {scanResult.parsed.bottom.setCode}
                          </span>
                        )}
                        {scanResult.parsed.bottom.collectorNumber && (
                          <span className="scanner-meta-chip">
                            Nº {scanResult.parsed.bottom.collectorNumber}
                            {scanResult.parsed.bottom.totalInSet
                              ? `/${scanResult.parsed.bottom.totalInSet}`
                              : ""}
                          </span>
                        )}
                        {scanResult.parsed.bottom.detectedLanguage && (
                          <span className="scanner-meta-chip">
                            {scanResult.parsed.bottom.detectedLanguage}
                          </span>
                        )}
                        {scanResult.parsed.ocrEngineLabel &&
                          scanResult.parsed.ocrEngine !== "tesseract" && (
                            <span className="scanner-meta-chip">
                              {scanResult.parsed.ocrEngineLabel}
                            </span>
                          )}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="scanner-not-found-box">
                  {previewDataUrl && (
                    <img
                      src={previewDataUrl}
                      alt="Carta analisada"
                      className="scanner-not-found-thumb"
                    />
                  )}
                  <div className="scanner-not-found-text">
                    <strong>Não foi possível identificar o Pokémon automaticamente.</strong>
                    <span>
                      Busque pelo nome abaixo, tire foto sem reflexo ou use o reforço com IA grátis.
                    </span>
                  </div>
                </div>
              )}

              <div className="scanner-header-actions">
                <button
                  type="button"
                  id="btn-scanner-try-ai"
                  className={`btn btn-sm ${!selectedPokemon ? "btn-primary" : "btn-ghost"}`}
                  disabled={aiLoading || loadingPokemonCards}
                  onClick={() => void handleTryWithFreeAi()}
                  title="Usa IA gratuita (Google AI Studio, sem cartão) pela foto da carta"
                >
                  {aiLoading ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <Sparkles size={14} />
                  )}
                  <span>
                    {aiLoading ? "Consultando IA…" : "Tentar com IA grátis"}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowManualSearch((v) => !v)}
                >
                  <Search size={14} /> Outro Pokémon?
                </button>
              </div>
            </div>

            {aiError && (
              <div className="scanner-error-note" role="alert">
                {aiError}
              </div>
            )}

            {/* Outros candidatos detectados pelo OCR */}
            {pokemonCandidates.length > 1 && (
              <div className="scanner-alt-candidates">
                <span className="scanner-alt-label">Talvez seja:</span>
                {pokemonCandidates.map((cand) => {
                  const active = selectedPokemon?.id === cand.pokemon.id;
                  return (
                    <button
                      key={cand.pokemon.id}
                      type="button"
                      className={`btn btn-sm ${active ? "btn-primary" : ""}`}
                      onClick={() => void handleSelectPokemon(cand.pokemon)}
                    >
                      {formatDexNumber(cand.pokemon.id)} {cand.pokemon.name}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Busca manual rápida caso OCR erre ou falte */}
            {showManualSearch && (
              <div className="scanner-manual-search">
                <div className="search-wrap">
                  <Search size={15} className="search-icon" />
                  <input
                    type="search"
                    className="search-input"
                    placeholder="Digite o nome ou nº do Pokémon (ex.: Mantine, Pikachu, 25)..."
                    value={manualSearch}
                    onChange={(e) => setManualSearch(e.target.value)}
                  />
                </div>
                {manualPokemonHits.length > 0 && (
                  <div className="scanner-manual-hits">
                    {manualPokemonHits.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void handleSelectPokemon(p)}
                      >
                        {formatDexNumber(p.id)} {p.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Aviso se já existe na pasta */}
            {selectedPokemon && existingDetails && (
              <div className="scanner-already-banner">
                {existingDetails.cardImage && (
                  <img
                    src={existingDetails.cardImage}
                    alt={existingDetails.cardName ?? selectedPokemon.name}
                    className="scanner-already-thumb"
                  />
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: "0.82rem" }}>
                    Você já marcou este Pokémon nesta pasta
                  </div>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                    {[
                      existingDetails.cardName,
                      existingDetails.setName,
                      existingDetails.language,
                      existingDetails.rarity,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "Marcado sem detalhes da carta"}
                  </div>
                </div>
                <button
                  type="button"
                  id="btn-scanner-mark-trade"
                  className="btn btn-sm"
                  onClick={handleMarkForTradeOnly}
                  title="Mantém sua carta principal e marca que você tem repetida para troca"
                >
                  <ArrowLeftRight size={14} /> Só marcar p/ troca
                </button>
              </div>
            )}

            {/* Carta selecionada + Opções rápidas */}
            {selectedPokemon && (
              <div className="scanner-result-grid">
                <div className="scanner-card-preview-col">
                  {loadingPokemonCards ? (
                    <div className="scanner-card-loading">
                      <Loader2 size={22} className="spin" />
                      <span>Buscando edições…</span>
                    </div>
                  ) : selectedCard ? (
                    <div className="scanner-card-preview">
                      <div className="scanner-preview-img-wrap">
                        <ScannerCardImage
                          candidates={resolveCardImageCandidates(selectedCard, "low")}
                          alt={selectedCard.name}
                          className="scanner-preview-img"
                          fallbackPokemon={selectedPokemon}
                          onResolvedUrl={(url) => {
                            resolvedUrlsRef.current[selectedCard.id] = url;
                          }}
                        />
                        <button
                          type="button"
                          className="tcg-zoom-btn"
                          onClick={() => setZoomOpen(true)}
                          aria-label="Ampliar carta"
                          title="Ampliar visualização da carta"
                        >
                          <ZoomIn size={14} />
                        </button>
                      </div>

                      <div className="scanner-preview-meta">
                        {rankedCards[0]?.exactSetAndNumber && selectedCard.id === rankedCards[0].card.id && (
                          <span className="scanner-match-pill exact">
                            <Check size={11} /> Carta exata
                          </span>
                        )}
                        <strong>{selectedCard.name}</strong>
                        <span>
                          {cardSetName ||
                            formatSelectedSetName(
                              selectedCard.setName,
                              selectedCard.displayNumber,
                              selectedCard.setCode,
                            )}
                        </span>
                      </div>
                    </div>
                  ) : previewDataUrl ? (
                    <div className="scanner-card-preview">
                      <img
                        src={previewDataUrl}
                        alt={selectedPokemon.name}
                        className="scanner-preview-img"
                      />
                      <div className="scanner-preview-meta">
                        <strong>{selectedPokemon.name}</strong>
                        <span>
                          {tcgdexError
                            ? "Offline — você pode salvar o Pokémon mesmo sem TCGdex"
                            : "Nenhuma edição específica selecionada"}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="scanner-options-col">
                  <div className="grid-2">
                    <label className="field">
                      Idioma
                      <select
                        value={cardLanguage}
                        onChange={(e) => setCardLanguage(e.target.value)}
                      >
                        {CARD_LANGUAGES.map((opt) => (
                          <option key={opt.value || "_none"} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field">
                      Raridade
                      <input
                        type="text"
                        placeholder="Automática ou digite…"
                        value={cardRarity}
                        onChange={(e) => setCardRarity(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="scanner-check-row">
                    <label className="checkbox-pill">
                      <input
                        type="checkbox"
                        checked={reverseHolo}
                        onChange={(e) => setReverseHolo(e.target.checked)}
                      />
                      Reverse Holo
                    </label>
                    <label className="checkbox-pill">
                      <input
                        type="checkbox"
                        checked={forTrade}
                        onChange={(e) => setForTrade(e.target.checked)}
                      />
                      Para troca
                    </label>
                  </div>

                  {rankedCards.length > 0 && (
                    <div className="scanner-prints-box">
                      <div className="scanner-prints-head">
                        <span>Outras edições ({filteredRankedCards.length})</span>
                        <input
                          type="search"
                          className="scanner-prints-filter"
                          placeholder="Filtrar nº ou sigla…"
                          value={printFilter}
                          onChange={(e) => setPrintFilter(e.target.value)}
                        />
                      </div>
                      <div className="scanner-candidates-grid">
                        {filteredRankedCards.slice(0, 12).map(({ card, exactSetAndNumber }) => {
                          const isSelected = selectedCard?.id === card.id;
                          return (
                            <button
                              key={card.id}
                              type="button"
                              className={`tcg-picker-item ${isSelected ? "selected" : ""}`}
                              onClick={() => void handleSelectPrint(card)}
                              title={`${card.name} · ${card.setName} (${card.displayNumber})`}
                            >
                              <ScannerCardImage
                                candidates={resolveCardImageCandidates(card, "low")}
                                alt={card.name}
                                fallbackPokemon={selectedPokemon}
                                onResolvedUrl={(url) => {
                                  if (!resolvedUrlsRef.current[card.id]) {
                                    resolvedUrlsRef.current[card.id] = url;
                                  }
                                }}
                              />
                              <span className="tcg-picker-caption">
                                {card.setCode ?? card.setId.toUpperCase()}
                              </span>
                              <span className="tcg-picker-num">
                                {card.displayNumber}
                                {exactSetAndNumber ? " ★" : ""}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Texto bruto do OCR (colapsável) */}
            {scanResult && (
              <details className="scanner-ocr-debug">
                <summary>
                  <span>Texto lido pelo OCR</span>
                  <ChevronDown size={14} />
                </summary>
                <div className="scanner-ocr-raw">
                  {scanResult.parsed.ocrEngineLabel && (
                    <div>
                      <strong>Motor:</strong> {scanResult.parsed.ocrEngineLabel}
                    </div>
                  )}
                  {scanResult.parsed.imageSize && (
                    <div>
                      <strong>Imagem:</strong> {scanResult.parsed.imageSize}
                    </div>
                  )}
                  <div>
                    <strong>Topo:</strong> {scanResult.parsed.topText || "—"}
                  </div>
                  <div>
                    <strong>Rodapé:</strong> {scanResult.parsed.bottomText || "—"}
                  </div>
                </div>
              </details>
            )}

            <div className="modal-footer scanner-result-footer">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setScanError(null);
                  setPhase("camera");
                }}
              >
                <RotateCcw size={15} /> Nova foto
              </button>

              <div className="scanner-save-actions">
                <button
                  type="button"
                  id="btn-scanner-add-close"
                  className="btn"
                  disabled={!selectedPokemon}
                  onClick={() => handleConfirmSave(false)}
                >
                  <Check size={16} />{" "}
                  {existingDetails ? "Substituir e fechar" : "Adicionar e fechar"}
                </button>
                <button
                  type="button"
                  id="btn-scanner-add-next"
                  className="btn btn-primary"
                  disabled={!selectedPokemon}
                  onClick={() => handleConfirmSave(true)}
                >
                  <RefreshCw size={15} />{" "}
                  {existingDetails
                    ? "Substituir e continuar"
                    : "Adicionar e escanear próxima"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {zoomOpen && zoomCandidates.length > 0 && (
        <div
          className="card-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Visualização ampliada da carta"
          onClick={(e) => {
            e.stopPropagation();
            setZoomOpen(false);
          }}
        >
          <div className="card-lightbox-panel" onClick={(e) => e.stopPropagation()}>
            <ScannerCardImage
              candidates={zoomCandidates}
              alt={selectedCard?.name ?? selectedPokemon?.name ?? "Carta"}
              className="card-lightbox-img"
              fallbackPokemon={selectedPokemon}
            />
            <div className="card-lightbox-meta">
              <div className="card-lightbox-title">
                {selectedCard?.name ?? selectedPokemon?.name}
              </div>
              {cardSetName && <div className="card-lightbox-subtitle">{cardSetName}</div>}
            </div>
            <div className="card-lightbox-actions">
              <button
                type="button"
                className="btn"
                onClick={() => setZoomOpen(false)}
              >
                <X size={16} /> Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
