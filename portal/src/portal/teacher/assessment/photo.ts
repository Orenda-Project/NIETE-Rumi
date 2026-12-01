/**
 * bd-ylyr8f (queue #473) — shrinking a teacher's photo on the phone before it is sent. A phone camera
 * file is 3-8 MB; a picture on a printed paper needs ~1600px at most, which as a JPEG is ~150-400 KB.
 */

const MAX_SIDE = 1600;
const QUALITY = 0.8;

/** The size to draw a w x h picture at so its longer side is at most `max` (never enlarged). */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * A JPEG no larger than 1600px on its longer side. If the browser cannot draw it (an old phone, an
 * unusual file), the file goes as it is and the server decides.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#fff'; // a see-through PNG prints on white, not black
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
    return out && out.size > 0 ? out : file;
  } catch {
    return file;
  }
}
