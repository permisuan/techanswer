// Photos live in the private R2 bucket bound as PHOTOS and are only served
// through /api/photos/:id after the ownership check in the router.

export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

// Checks the file's first bytes, not just the Content-Type the browser sent.
export function imageType(bytes) {
  const b = new Uint8Array(bytes.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

export async function putPhoto(bucket, ticketId, bytes, type) {
  const rand = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type];
  const key = `t/${ticketId}/${rand}.${ext}`;
  await bucket.put(key, bytes, { httpMetadata: { contentType: type } });
  return key;
}

export async function deletePhotos(bucket, keys) {
  if (keys.length) await bucket.delete(keys);
}
