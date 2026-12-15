/**
 * THE DÉISE: a family-card photo from a phone (Erik, Dec 14). The picture is made small in the browser first
 * (longest side 800 px, a JPEG), so a 5 MB iPhone photo goes up as about 100 KB and turns the right way up.
 */
import { api } from './api.ts';

const LONGEST = 800;

export async function uploadPortrait(file: File): Promise<string> {
  let upload: File = file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.86));
    if (blob) upload = new File([blob], 'family-card.jpg', { type: 'image/jpeg' });
  } catch {
    // A browser that cannot read it here sends it as it is; the box still checks what it is.
  }
  const row = await api.uploadMedia(upload);
  if (row.kind !== 'image') throw new Error('That is not a picture.');
  return row.id;
}

/** Where a family-card photo is shown from. */
export function portraitUrl(media: string): string {
  return `/api/media/${encodeURIComponent(media)}`;
}
