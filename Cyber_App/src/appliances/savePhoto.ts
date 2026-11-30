import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { newId } from '../addresses/types'

export async function savePhoto(getPhoto: () => Promise<Blob>): Promise<'saved' | 'cancelled'> {
  let directory = ''
  let native: typeof import('expo-file-system/legacy') | undefined
  if (Platform.OS !== 'web') {
    if (Platform.OS !== 'android') throw new Error('Photo downloads are currently available on Android and Web.')
    if (!requireOptionalNativeModule('ExponentFileSystem')) throw new Error('Update CyberHub to save photos on this device.')
    native = require('expo-file-system/legacy') as typeof import('expo-file-system/legacy')
    const permission = await native.StorageAccessFramework.requestDirectoryPermissionsAsync()
    if (!permission.granted) return 'cancelled'
    directory = permission.directoryUri
  }
  const blob = await getPhoto()
  const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[blob.type]
  if (!extension || !blob.size || blob.size > 5242880) throw new Error('Only JPG, PNG or WebP photos up to 5 MB can be saved.')
  const filename = `CyberHub-${newId()}.${extension}`
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a'); link.href = url; link.download = filename
    document.body.appendChild(link); link.click(); link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } else if (native) {
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error('Could not read this photo.')); reader.readAsDataURL(blob)
    })
    const uri = await native.StorageAccessFramework.createFileAsync(directory, filename, blob.type)
    try { await native.writeAsStringAsync(uri, base64, { encoding: native.EncodingType.Base64 }) }
    catch { throw new Error('Could not finish saving the photo. A partial file may remain in the selected folder; please retry.') }
  }
  return 'saved'
}
