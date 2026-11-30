import { useEffect, useState } from 'react'
import { Image, Text, View } from '../appearance/primitives'
import { supabase } from '../../lib/supabase'

// Resolve private profile photos without exposing public storage URLs.
export default function Avatar({ path, name, preview, size = 68 }: { path?: string; name: string; preview?: string; size?: number }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let active = true
    setUrl('')
    const refresh = () => { if (path) void supabase.storage.from('profile-avatars').createSignedUrl(path, 3600).then(({ data }) => { if (active) setUrl(data?.signedUrl || '') }).catch(() => {}) }
    refresh()
    const timer = setInterval(refresh, 3000000)
    return () => { active = false; clearInterval(timer) }
  }, [path])
  const uri = preview || url
  return <View style={{ width: size, height: size, borderRadius: 23, overflow: 'hidden', backgroundColor: '#FFD39920', borderWidth: 1, borderColor: '#FFD39966', alignItems: 'center', justifyContent: 'center' }}>{uri ? <Image accessibilityLabel="Profile photo" source={{ uri }} onError={() => setUrl('')} style={{ width: size, height: size }} /> : <Text style={{ color: '#FFD399', fontSize: 25, fontWeight: '600' }}>{(name || 'CyberHub member').split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}</Text>}</View>
}
