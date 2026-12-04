import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config.js';
import { randomToken } from './crypto.js';
import { badRequest } from './errors.js';

/** Storage driver interface: swap LocalStorage for an S3-compatible driver in production. */
export interface StorageDriver {
  put(key: string, data: Buffer, contentType: string): Promise<string>; // returns public URL
  remove(url: string): Promise<void>;
}

class LocalStorage implements StorageDriver {
  async put(key: string, data: Buffer): Promise<string> {
    const file = path.join(config.uploadDir, key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
    return `/uploads/${key}`;
  }
  async remove(url: string) {
    if (!url.startsWith('/uploads/')) return;
    const rel = url.slice('/uploads/'.length);
    if (rel.includes('..')) return;
    await fs.rm(path.join(config.uploadDir, rel), { force: true });
  }
}

export const storage: StorageDriver = new LocalStorage();

export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

const SHAPES = {
  avatar: { width: 256, height: 256 },
  cover: { width: 1500, height: 500 },
} as const;

/**
 * Validate and re-encode an uploaded image. The original bytes are never stored or served:
 * sharp decodes the content (rejecting anything that is not a real raster image), strips metadata
 * (EXIF/GPS) and writes a fresh WebP.
 */
export async function processImage(buf: Buffer, kind: keyof typeof SHAPES): Promise<Buffer> {
  if (buf.length > MAX_UPLOAD_BYTES) throw badRequest('La imagen supera 3 MB');
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await sharp(buf, { limitInputPixels: 4096 * 4096 }).metadata();
  } catch {
    throw badRequest('El archivo no es una imagen válida');
  }
  if (!meta.format || !['jpeg', 'png', 'webp', 'gif', 'avif'].includes(meta.format)) throw badRequest('Formato no permitido (usa JPG, PNG, WebP, GIF o AVIF)');
  const s = SHAPES[kind];
  return sharp(buf, { limitInputPixels: 4096 * 4096, animated: false })
    .rotate()
    .resize(s.width, s.height, { fit: 'cover', position: 'attention' })
    .webp({ quality: 82 })
    .toBuffer();
}

export async function storeImage(buf: Buffer, kind: 'avatar' | 'cover', folder: string) {
  const out = await processImage(buf, kind);
  const key = `${folder}/${kind}-${Date.now()}-${randomToken(8)}.webp`;
  const url = await storage.put(key, out, 'image/webp');
  return { url, bytes: out.length };
}
