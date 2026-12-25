import { APIError } from 'payload'
import sharp from 'sharp'

import { heicToJpeg } from './heic'

type Upload = Parameters<typeof heicToJpeg>[0]

const VIDEO = ['video/mp4', 'video/webm', 'video/quicktime']
/** No page shows a picture wider than this, and every original counts towards GitHub's 1 GB for the website. */
const LONGEST = 3000

const refuse = (text: string) => new APIError(text, 400, null, true)

/** Looks at a new file before it enters the library: the right kind, readable, not needlessly large. */
export async function prepareUpload(file: Upload) {
  if (file.data.length < 12) throw refuse('Tệp này trống hoặc bị hỏng.')
  await heicToJpeg(file)
  // The name of the type comes from the sender and can be missing: then the bytes decide, here and in Payload.
  const video = file.data.toString('latin1', 4, 8) === 'ftyp' || file.data.readUInt32BE(0) === 0x1a45dfa3
  if (VIDEO.includes(file.mimetype) || (video && !file.mimetype.startsWith('image/'))) return
  let found
  try {
    found = await sharp(file.data).metadata()
  } catch {
    throw refuse(
      file.mimetype.startsWith('image/')
        ? // No commas: the admin would show each part as a message of its own.
          'Không đọc được ảnh này. Tệp bị hỏng hoặc không phải là ảnh.'
        : 'App chỉ nhận ảnh (JPG/PNG/WebP/GIF/HEIC) và video (MP4/WebM/MOV).',
    )
  }
  const { width = 0, height = 0, format, pages = 1 } = found
  if (Math.max(width, height) <= LONGEST || pages > 1 || !['jpeg', 'png', 'webp'].includes(format ?? '')) return
  // Turned upright first: the note about which way is up is lost with the rest of the camera's data.
  const picture = sharp(file.data).rotate().resize(LONGEST, LONGEST, { fit: 'inside' }).keepIccProfile()
  file.data = await (format === 'jpeg' ? picture.jpeg({ quality: 88 }) : format === 'png' ? picture.png() : picture.webp({ quality: 88 })).toBuffer()
  file.size = file.data.length
}
