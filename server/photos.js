// Photos are stored in the R2 bucket bound as PHOTOS when there is one,
// otherwise in the D1 table photo_data (keys starting "d1:"). Either way they
// are only served through /api/photos/:id after the ownership check.

// D1 allows about 2 MB per row. The phone shrinks photos to ~0.2-0.5 MB first.
export const MAX_PHOTO_BYTES = 1900000;

// Checks the file's first bytes, not just the Content-Type the browser sent.
export function imageType(bytes) {
  const b = new Uint8Array(bytes.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

export async function putPhoto(env, ticketId, bytes, type) {
  const rand = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type];
  const name = `t/${ticketId}/${rand}.${ext}`;
  if (env.PHOTOS) {
    await env.PHOTOS.put(name, bytes, { httpMetadata: { contentType: type } });
    return name;
  }
  await env.DB.prepare('INSERT INTO photo_data(key,data) VALUES(?,?)').bind('d1:' + name, bytes).run();
  return 'd1:' + name;
}

export async function getPhoto(env, key) {
  if (key.startsWith('d1:')) {
    const r = await env.DB.prepare('SELECT data FROM photo_data WHERE key=?').bind(key).first();
    return r ? new Uint8Array(r.data) : null;
  }
  const obj = env.PHOTOS && await env.PHOTOS.get(key);
  return obj ? obj.body : null;
}

export async function deletePhotos(env, keys) {
  const d1 = keys.filter(k => k.startsWith('d1:')), r2 = keys.filter(k => !k.startsWith('d1:'));
  if (d1.length) await env.DB.batch(d1.map(k => env.DB.prepare('DELETE FROM photo_data WHERE key=?').bind(k)));
  if (r2.length && env.PHOTOS) await env.PHOTOS.delete(r2);
}
