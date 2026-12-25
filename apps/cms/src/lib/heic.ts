import { execFile } from 'child_process'
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import path from 'path'
import { APIError } from 'payload'
import sharp from 'sharp'
import { promisify } from 'util'

type Upload = { data: Buffer; mimetype: string; name: string; size: number }

/** iPhone photos. Looks at the bytes, since the file may carry any name or type. */
export const isHeic = (data: Buffer) => {
  if (data.toString('latin1', 4, 8) !== 'ftyp') return false
  const brands = data.toString('latin1', 8, Math.min(data.readUInt32BE(0), 64))
  return /hei[cxms]|hev[cxms]|mif1|msf1/.test(brands) && !brands.includes('avif')
}

/**
 * Most browsers cannot show HEIC and sharp cannot read it, so macOS turns it into a JPEG here.
 * Writing it again through sharp turns the picture upright and drops the metadata (place, phone).
 */
export async function heicToJpeg(file: Upload) {
  if (!isHeic(file.data)) return
  if (process.platform !== 'darwin')
    throw new APIError('Ảnh HEIC của iPhone không hiện được trên web. Hãy lưu ảnh thành JPG rồi tải lại.', 400, null, true)
  const dir = await mkdtemp(path.join(tmpdir(), 'deedee-heic-'))
  try {
    const from = path.join(dir, 'in.heic')
    const to = path.join(dir, 'out.jpg')
    await writeFile(from, file.data)
    await promisify(execFile)('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '95', from, '--out', to], { timeout: 60_000 })
    file.data = await sharp(await readFile(to)).rotate().jpeg({ quality: 88 }).toBuffer()
  } catch {
    throw new APIError('Không đọc được ảnh HEIC này. Hãy lưu ảnh thành JPG rồi tải lại.', 400, null, true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  file.size = file.data.length
  file.mimetype = 'image/jpeg'
  file.name = `${file.name.replace(/\.[^.]*$/, '')}.jpg`
}
