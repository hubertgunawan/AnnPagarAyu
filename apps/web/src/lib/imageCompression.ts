export interface CompressedPhoto {
  blob: Blob;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode selected image'));
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

export async function compressAttendancePhoto(
  file: File,
  maxDimension = 1280,
  quality = 0.75
): Promise<CompressedPhoto> {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(sourceUrl);
    const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        blob: file,
        file,
        previewUrl: URL.createObjectURL(file),
        width: img.naturalWidth,
        height: img.naturalHeight,
      };
    }

    ctx.drawImage(img, 0, 0, width, height);
    const compressedBlob = await canvasToBlob(canvas, 'image/jpeg', quality);
    if (!compressedBlob) {
      return {
        blob: file,
        file,
        previewUrl: URL.createObjectURL(file),
        width: img.naturalWidth,
        height: img.naturalHeight,
      };
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'guest-photo';
    const compressedFile = new File([compressedBlob], `${baseName}.jpg`, {
      type: 'image/jpeg',
    });

    return {
      blob: compressedBlob,
      file: compressedFile,
      previewUrl: URL.createObjectURL(compressedBlob),
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

export async function captureVideoFrameAsPhoto(
  video: HTMLVideoElement,
  maxDimension = 1280,
  quality = 0.75
): Promise<CompressedPhoto> {
  const naturalWidth = video.videoWidth;
  const naturalHeight = video.videoHeight;
  if (naturalWidth <= 0 || naturalHeight <= 0) {
    throw new Error('Camera feed is not ready yet. Please wait a moment and try again.');
  }

  const scale = Math.min(1, maxDimension / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not capture frame from camera');
  }

  ctx.drawImage(video, 0, 0, width, height);
  const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
  if (!blob) {
    throw new Error('Could not encode captured photo');
  }

  const file = new File([blob], `guest-photo-${Date.now()}.jpg`, {
    type: 'image/jpeg',
  });

  return {
    blob,
    file,
    previewUrl: URL.createObjectURL(blob),
    width,
    height,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
