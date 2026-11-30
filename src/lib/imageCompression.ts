export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/bmp',
] as const;

export const ACCEPT_IMAGE_ATTR =
  '.jpg,.jpeg,.png,.webp,.avif,.gif,.bmp,image/jpeg,image/png,image/webp,image/avif,image/gif,image/bmp';

export const MAX_UPLOAD_FILE_BYTES = 15 * 1024 * 1024; // 15 MB raw upload cap
export const MAX_DATA_URL_LENGTH = 300_000; // Matches firestore.rules <= 300000 verbatim
export const TARGET_DATA_URL_LENGTH = 210_000; // ~155 KB binary target for fast rendering

export type CompressionPreset = 'balanced' | 'high' | 'compact';
export type CompressionFormat = 'auto' | 'jpeg';

export interface CompressionOptions {
  preset?: CompressionPreset;
  format?: CompressionFormat;
  maxWidth?: number;
  maxHeight?: number;
}

export interface CompressedImageResult {
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  savingsPct: number;
  width: number;
  height: number;
  outputMime: 'image/webp' | 'image/jpeg';
  dataUrlLength: number;
}

const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp|avif|gif|bmp)$/i;

export function isAllowedUploadMime(mime: string, fileName = ''): boolean {
  const normalized = mime.trim().toLowerCase();
  if (normalized === 'image/svg+xml' || /\.svg$/i.test(fileName.trim())) {
    return false;
  }
  if ((ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(normalized)) {
    return true;
  }
  if (!normalized && ALLOWED_EXTENSIONS.test(fileName.trim())) {
    return true;
  }
  return false;
}

export function calculateTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  const safeMaxW = Math.max(160, Math.round(maxWidth));
  const safeMaxH = Math.max(160, Math.round(maxHeight));

  if (safeW <= safeMaxW && safeH <= safeMaxH) {
    return { width: safeW, height: safeH };
  }

  const ratio = Math.min(safeMaxW / safeW, safeMaxH / safeH);
  return {
    width: Math.max(1, Math.round(safeW * ratio)),
    height: Math.max(1, Math.round(safeH * ratio)),
  };
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1);
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function getPresetConfig(
  preset: CompressionPreset,
  overrideMaxW?: number,
  overrideMaxH?: number
): { maxWidth: number; maxHeight: number; startQuality: number; targetLen: number } {
  if (preset === 'high') {
    return {
      maxWidth: overrideMaxW ?? 1440,
      maxHeight: overrideMaxH ?? 1080,
      startQuality: 0.86,
      targetLen: 260_000,
    };
  }
  if (preset === 'compact') {
    return {
      maxWidth: overrideMaxW ?? 960,
      maxHeight: overrideMaxH ?? 720,
      startQuality: 0.68,
      targetLen: 140_000,
    };
  }
  return {
    maxWidth: overrideMaxW ?? 1280,
    maxHeight: overrideMaxH ?? 900,
    startQuality: 0.78,
    targetLen: TARGET_DATA_URL_LENGTH,
  };
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode image. Please upload a valid JPG, PNG, or WebP photo.'));
    };
    img.src = objectUrl;
  });
}

function encodeCanvas(
  canvas: HTMLCanvasElement,
  preferredFormat: CompressionFormat,
  quality: number
): { dataUrl: string; outputMime: 'image/webp' | 'image/jpeg' } {
  if (preferredFormat === 'auto') {
    const webp = canvas.toDataURL('image/webp', quality);
    if (webp.startsWith('data:image/webp;base64,')) {
      return { dataUrl: webp, outputMime: 'image/webp' };
    }
  }
  return {
    dataUrl: canvas.toDataURL('image/jpeg', quality),
    outputMime: 'image/jpeg',
  };
}

export async function compressSiteAssetImage(
  file: File,
  options: CompressionOptions = {}
): Promise<CompressedImageResult> {
  if (!isAllowedUploadMime(file.type, file.name)) {
    throw new Error('Unsupported file type. Please upload JPG, JPEG, PNG, WebP, AVIF, or GIF.');
  }
  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    throw new Error(
      `Image is too large (${formatFileSize(file.size)}). Maximum allowed upload size is 15 MB.`
    );
  }

  const preset = options.preset ?? 'balanced';
  const format = options.format ?? 'auto';
  const cfg = getPresetConfig(preset, options.maxWidth, options.maxHeight);

  const img = await loadImageFromFile(file);
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) {
    throw new Error('Uploaded image has invalid dimensions.');
  }

  let { width, height } = calculateTargetDimensions(naturalW, naturalH, cfg.maxWidth, cfg.maxHeight);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Your browser does not support canvas image compression.');
  }

  let bestResult: { dataUrl: string; outputMime: 'image/webp' | 'image/jpeg' } | null = null;

  for (let scalePass = 0; scalePass < 4; scalePass++) {
    canvas.width = width;
    canvas.height = height;
    // Fill with cream-white backdrop so transparent PNGs flatten cleanly for JPEG/WebP
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    let quality = cfg.startQuality;
    while (quality >= 0.42) {
      const encoded = encodeCanvas(canvas, format, Number(quality.toFixed(2)));
      bestResult = encoded;
      if (encoded.dataUrl.length <= cfg.targetLen) {
        const compressedBytes = estimateDataUrlBytes(encoded.dataUrl);
        const savingsPct =
          file.size > 0
            ? Math.max(0, Math.round(((file.size - compressedBytes) / file.size) * 100))
            : 0;
        return {
          dataUrl: encoded.dataUrl,
          originalBytes: file.size,
          compressedBytes,
          savingsPct,
          width,
          height,
          outputMime: encoded.outputMime,
          dataUrlLength: encoded.dataUrl.length,
        };
      }
      quality -= 0.08;
    }

    if (bestResult && bestResult.dataUrl.length <= MAX_DATA_URL_LENGTH) {
      break;
    }

    // Scale down by 20% and retry to guarantee fast Firestore-safe rendering size
    width = Math.max(320, Math.round(width * 0.8));
    height = Math.max(240, Math.round(height * 0.8));
  }

  if (!bestResult || bestResult.dataUrl.length > MAX_DATA_URL_LENGTH) {
    throw new Error(
      'Image could not be compressed small enough for fast web rendering. Try selecting Compact preset or a smaller photo.'
    );
  }

  const compressedBytes = estimateDataUrlBytes(bestResult.dataUrl);
  const savingsPct =
    file.size > 0
      ? Math.max(0, Math.round(((file.size - compressedBytes) / file.size) * 100))
      : 0;

  return {
    dataUrl: bestResult.dataUrl,
    originalBytes: file.size,
    compressedBytes,
    savingsPct,
    width,
    height,
    outputMime: bestResult.outputMime,
    dataUrlLength: bestResult.dataUrl.length,
  };
}
