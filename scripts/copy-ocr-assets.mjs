import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const ocrDir = path.join(rootDir, "public", "ocr");
const langDir = path.join(ocrDir, "lang");

mkdirSync(ocrDir, { recursive: true });
mkdirSync(langDir, { recursive: true });
rmSync(path.join(ocrDir, "tesseract-core-relaxedsimd-lstm.wasm.js"), { force: true });
rmSync(path.join(langDir, "por.traineddata.gz"), { force: true });

const assetsToCopy = [
  {
    src: path.join(rootDir, "node_modules/tesseract.js/dist/worker.min.js"),
    dest: path.join(ocrDir, "worker.min.js"),
  },
  {
    src: path.join(
      rootDir,
      "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
    ),
    dest: path.join(ocrDir, "tesseract-core-simd-lstm.wasm.js"),
  },
  {
    src: path.join(
      rootDir,
      "node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js",
    ),
    dest: path.join(ocrDir, "tesseract-core-lstm.wasm.js"),
  },
];

let totalBytes = 0;
for (const { src, dest } of assetsToCopy) {
  if (!existsSync(src)) {
    throw new Error(`Arquivo OCR ausente: ${src}`);
  }
  copyFileSync(src, dest);
  totalBytes += statSync(dest).size;
}

const porGzSrc = path.join(
  rootDir,
  "node_modules/@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz",
);
if (!existsSync(porGzSrc)) {
  throw new Error(`Arquivo OCR ausente: ${porGzSrc}`);
}
const porDest = path.join(langDir, "por.traineddata");
writeFileSync(porDest, gunzipSync(readFileSync(porGzSrc)));
totalBytes += statSync(porDest).size;

console.log(
  `[prepare:ocr] ${assetsToCopy.length + 1} arquivos copiados para public/ocr (${(totalBytes / 1024 / 1024).toFixed(2)} MB)`,
);
