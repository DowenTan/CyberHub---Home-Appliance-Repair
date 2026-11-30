import { useEffect, useRef, useState } from 'react'
import { Image, View } from '../appearance/primitives'
import { useAppearance } from '../appearance/AppearanceProvider'
import { useAuth } from '../auth/AuthProvider'
import Avatar from '../profile/Avatar'
import { Button } from '../shared/ui'
import { getTechnicianPhoto } from './repairApi'

export default function TechnicianPhoto({ repairId }: { repairId: string }) {
  const { account, session } = useAuth()
  const { t } = useAppearance()
  const scope = account && session?.user.id === account.id ? `${account.id}:${repairId}` : ''
  const current = useRef(scope)
  current.current = scope
  const [attempt, setAttempt] = useState(0)
  const [photo, setPhoto] = useState({ scope: '', uri: '', loading: false })
  useEffect(() => {
    let active = true
    setPhoto({ scope, uri: '', loading: !!scope })
    if (scope && account) void getTechnicianPhoto(account.id, repairId).then(uri => {
      if (active && current.current === scope) setPhoto({ scope, uri, loading: false })
    }).catch(() => {
      if (active && current.current === scope) setPhoto({ scope, uri: '', loading: false })
    })
    return () => { active = false }
  }, [scope, attempt])
  const visible = scope && photo.scope === scope ? photo : null
  if (!scope) return null
  return <View style={{ marginTop: 16, alignItems: 'flex-start' }}>
    {visible?.uri ? <Image accessibilityLabel={t('Technician photo')} source={{ uri: visible.uri, cache: 'reload' }} style={{ width: 68, height: 68, borderRadius: 23 }} onError={() => setPhoto({ scope, uri: '', loading: false })} /> : <Avatar name="—" />}
    {!visible?.uri && <Button title={visible?.loading ? 'Loading technician photo…' : 'Retry photo'} secondary busy={!!visible?.loading} onPress={() => { if (!visible?.loading) setAttempt(value => value + 1) }} />}
  </View>
}
