import { Platform, TurboModuleRegistry } from 'react-native'
import { supabase } from '../../lib/supabase'

export async function signInWithGoogle() {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim()
  if (!webClientId) throw new Error('Google sign-in is not configured for this build.')
  if (Platform.OS !== 'android' || !TurboModuleRegistry.get('RNGoogleSignin')) {
    throw new Error('Google sign-in requires a compatible Android build.')
  }

  const { GoogleSignin, isSuccessResponse } = await import('@react-native-google-signin/google-signin')
  GoogleSignin.configure({ webClientId })
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true })
  if (GoogleSignin.hasPreviousSignIn()) await GoogleSignin.signOut()

  const result = await GoogleSignin.signIn()
  if (!isSuccessResponse(result)) return
  if (!result.data.idToken) throw new Error('Google did not return an identity token.')
  const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: result.data.idToken })
  if (error) throw new Error('CyberHub could not verify your Google sign-in.')
}
