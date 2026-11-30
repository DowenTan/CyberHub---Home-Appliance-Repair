import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { newId } from '../addresses/types'
export type SelectedPhoto = { uri: string; bytes: ArrayBuffer; type: string; path: string }
export type PhotoSource = 'camera' | 'gallery'
export async function selectPhoto(ownerId: string, source: PhotoSource = 'gallery'): Promise<SelectedPhoto | null> {
  if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExponentImagePicker')) throw new Error('Update your CyberHub app to choose photos. Other details can still be saved.')
  const picker = require('expo-image-picker') as typeof import('expo-image-picker')
  if (source === 'camera' && Platform.OS !== 'web') {
    let permission = await picker.getCameraPermissionsAsync()
    if (!permission.granted && permission.canAskAgain) permission = await picker.requestCameraPermissionsAsync()
    if (!permission.granted) throw new Error('Camera permission is required. Allow camera access in Settings, or choose from gallery.')
  }
  const options: import('expo-image-picker').ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [4, 3], quality: 0.75, base64: Platform.OS !== 'web', exif: false }
  let result: import('expo-image-picker').ImagePickerResult
  try { result = await (source === 'camera' ? picker.launchCameraAsync(options) : picker.launchImageLibraryAsync(options)) }
  catch { throw new Error('Could not open the photo picker. Check photo access in Settings and try again. Your details have been kept.') }
  if (result.canceled) return null
  const asset = result.assets?.[0]
  if (!asset) throw new Error('No readable photo was selected. Please try again.')
  if (Platform.OS === 'web') {
    const { prepareWebPhoto } = require('./webPhoto') as typeof import('./webPhoto')
    if (!asset.file) throw new Error('This browser could not read the photo. Please try another photo.')
    return prepareWebPhoto(asset.file, ownerId)
  }
  if (asset.base64 && asset.base64.length > Math.ceil(5242880 / 3) * 4) throw new Error('This photo is still larger than 5 MB after processing. Choose a smaller photo.')
  const bytes = asset.base64 ? Uint8Array.from(atob(asset.base64), char => char.charCodeAt(0)).buffer : null
  if (!bytes || !bytes.byteLength || bytes.byteLength > 5242880) throw new Error('Choose a readable photo smaller than 5 MB.')
  const data = new Uint8Array(bytes)
  const type = data[0] === 255 && data[1] === 216 && data[2] === 255 ? 'image/jpeg'
    : data[0] === 137 && data[1] === 80 && data[2] === 78 && data[3] === 71 ? 'image/png'
    : String.fromCharCode(...data.slice(0, 4)) === 'RIFF' && String.fromCharCode(...data.slice(8, 12)) === 'WEBP' ? 'image/webp' : ''
  if (!type) throw new Error('Choose a valid JPG, PNG or WebP photo.')
  return { uri: asset.uri, bytes, type, path: `${ownerId}/${newId()}.${type.split('/')[1]}` }
}

export function releasePhoto(photo: SelectedPhoto | null) {
  if (Platform.OS === 'web' && photo?.uri.startsWith('blob:')) URL.revokeObjectURL(photo.uri)
}
