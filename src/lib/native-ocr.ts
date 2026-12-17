import { Capacitor, registerPlugin } from "@capacitor/core";

export interface NativeOcrLine {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
  confidence?: number;
}

export interface NativeOcrResult {
  text: string;
  imageWidth: number;
  imageHeight: number;
  lines: NativeOcrLine[];
}

interface NativeCardOcrPluginInterface {
  isAvailable(): Promise<{ available: boolean; engine: string }>;
  recognizeBase64(options: { base64: string }): Promise<NativeOcrResult>;
}

const NativeCardOcr = registerPlugin<NativeCardOcrPluginInterface>("NativeCardOcr");

export function isNativeMlKitAvailable(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === "android" &&
      Capacitor.isPluginAvailable("NativeCardOcr")
    );
  } catch {
    return false;
  }
}

export async function runNativeMlKitOcr(
  canvas: HTMLCanvasElement,
): Promise<NativeOcrResult | null> {
  if (!isNativeMlKitAvailable()) return null;
  try {
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    const result = await NativeCardOcr.recognizeBase64({ base64: dataUrl });
    if (!result || !Array.isArray(result.lines)) return null;
    return result;
  } catch {
    return null;
  }
}
