import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { supabase } from '../config/supabase.js';
import { send } from '../lib/camel.js';
import { AppError, asyncHandler, badRequest, notFound } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParamSchema, imageDeleteSchema } from '../schemas/index.js';

export const roomImagesRouter = Router();

const BUCKET = 'room-images';
const MAX_FILES = 10; // per request AND per room
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB each
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: MAX_FILES },
  fileFilter: (_req, file, cb) =>
    ALLOWED_MIME.has(file.mimetype)
      ? cb(null, true)
      : cb(new AppError(400, `${file.originalname}: only JPEG, PNG or WebP images are allowed`)),
});

/** The browser-supplied mimetype can be faked, so also check the real file signature. */
export function sniffImageType(buf: Buffer): { ext: 'jpg' | 'png' | 'webp'; mime: string } | null {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return { ext: 'png', mime: 'image/png' };
  if (buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP')
    return { ext: 'webp', mime: 'image/webp' };
  return null;
}

// POST /api/rooms/:id/images — multipart field "images" (1..10 files)
roomImagesRouter.post(
  '/:id/images',
  requireAuth,
  requireRole('admin'),
  validate(idParamSchema, 'params'),
  upload.array('images', MAX_FILES),
  asyncHandler(async (req, res) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (!files.length) throw badRequest('Attach at least one image (form field "images")');

    const { data: room } = await supabase.from('rooms').select('id, images').eq('id', req.params.id).maybeSingle();
    if (!room) throw notFound('Room not found');
    if (room.images.length + files.length > MAX_FILES) {
      throw badRequest(`A room can have at most ${MAX_FILES} images (it already has ${room.images.length})`);
    }

    // Validate every file before uploading any, so a bad file never causes a partial upload
    const checked = files.map((f) => {
      const type = sniffImageType(f.buffer);
      if (!type) throw badRequest(`${f.originalname} is not a valid JPEG, PNG or WebP image`);
      return { file: f, type };
    });

    const urls: string[] = [];
    for (const { file, type } of checked) {
      const path = `${room.id}/${randomUUID()}.${type.ext}`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, file.buffer, {
        contentType: type.mime,
        cacheControl: '31536000',
      });
      if (error) throw new AppError(500, `Upload failed: ${error.message}`);
      urls.push(supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl);
    }

    const { data, error } = await supabase
      .from('rooms')
      .update({ images: [...room.images, ...urls] })
      .eq('id', room.id)
      .select('*')
      .single();
    if (error) throw new AppError(500, error.message);
    send(res, data, 201);
  }),
);

// DELETE /api/rooms/:id/images  body: { url }
roomImagesRouter.delete(
  '/:id/images',
  requireAuth,
  requireRole('admin'),
  validate(idParamSchema, 'params'),
  validate(imageDeleteSchema),
  asyncHandler(async (req, res) => {
    const { url } = req.body as { url: string };
    const { data: room } = await supabase.from('rooms').select('id, images').eq('id', req.params.id).maybeSingle();
    if (!room) throw notFound('Room not found');
    if (!room.images.includes(url)) throw notFound('Image not found on this room');

    const path = url.split(`/${BUCKET}/`)[1];
    if (path) await supabase.storage.from(BUCKET).remove([decodeURIComponent(path)]);

    const { data, error } = await supabase
      .from('rooms')
      .update({ images: room.images.filter((i: string) => i !== url) })
      .eq('id', room.id)
      .select('*')
      .single();
    if (error) throw new AppError(500, error.message);
    send(res, data);
  }),
);
