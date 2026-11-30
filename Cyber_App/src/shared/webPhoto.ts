import { newId } from '../addresses/types'
import type { SelectedPhoto } from './selectPhoto'

// Decode orientation, resize and re-encode locally before creating upload bytes.
export async function prepareWebPhoto(file: File, ownerId: string): Promise<SelectedPhoto> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPG, PNG or WebP photo.')
  if (!file.size || file.size > 25 * 1024 * 1024) throw new Error('Choose a source photo smaller than 25 MB for processing.')
  let bitmap: ImageBitmap | undefined
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 80_000_000) throw new Error('Image dimensions are too large.')
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image processing is unavailable.')
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Image processing failed.')), 'image/jpeg', 0.8))
    if (blob.type !== 'image/jpeg' || !blob.size || blob.size > 5242880) throw new Error('Processed photo exceeds 5 MB.')
    const bytes = await blob.arrayBuffer()
    return { uri: URL.createObjectURL(blob), bytes, type: 'image/jpeg', path: `${ownerId}/${newId()}.jpeg` }
  } catch { throw new Error('Could not prepare this photo within 5 MB. Try a smaller JPG, PNG or WebP photo.') }
  finally { bitmap?.close() }
}
