// Upload de imagens (logos, fotos de atletas, fotos do cardápio), salvas no disco do servidor.
// Só aceita PNG, JPEG e WEBP conferindo o conteúdo do arquivo (não apenas a extensão).
// SVG é recusado de propósito: pode carregar scripts.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import multer from 'multer';
import { env } from '../config/env.js';
import { badRequest } from './http.js';

export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

export const uploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
}).single('file');

function detectImage(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}

export const uploadRoot = () => path.resolve(env.uploadDir);

const CONTENT_TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/**
 * Salva a imagem da arena e devolve a URL pública.
 * - Com BLOB_READ_WRITE_TOKEN (Vercel): grava no Vercel Blob e devolve a URL https do arquivo.
 * - Sem ele (servidor próprio / desenvolvimento): grava no disco e devolve /uploads/<arena>/<arquivo>.
 */
export async function saveImage(file, folder) {
  if (!file) throw badRequest('Envie um arquivo de imagem no campo "file".');
  const ext = detectImage(file.buffer);
  if (!ext) throw badRequest('Formato não aceito. Envie uma imagem PNG, JPG ou WEBP.');
  const safeFolder = String(folder).replace(/[^a-z0-9_-]/gi, '');
  const name = `${randomUUID()}.${ext}`;

  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const { put } = await import('@vercel/blob');
    const blob = await put(`uploads/${safeFolder}/${name}`, file.buffer, {
      access: 'public',
      contentType: CONTENT_TYPES[ext],
      addRandomSuffix: false,
      cacheControlMaxAge: 60 * 60 * 24 * 30,
    });
    return blob.url;
  }

  const dir = path.join(uploadRoot(), safeFolder);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), file.buffer);
  return `${env.publicUrl}/uploads/${safeFolder}/${name}`;
}

// Converte o erro de tamanho do multer em mensagem clara
export function handleUpload(req, res, next) {
  uploadSingle(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return next(badRequest('A imagem precisa ter no máximo 3 MB.'));
    if (err) return next(badRequest('Não foi possível ler o arquivo enviado.'));
    next();
  });
}
