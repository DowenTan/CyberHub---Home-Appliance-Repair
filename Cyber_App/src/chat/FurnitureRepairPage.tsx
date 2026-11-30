import { useEffect, useRef, useState } from 'react'
import { BackHandler, Image, Text } from '../appearance/primitives'
import { supabase } from '../../lib/supabase'
import { useAppearance } from '../appearance/AppearanceProvider'
import { GlassCard } from '../shared/Glass'
import { releasePhoto, selectPhoto, type PhotoSource, type SelectedPhoto } from '../shared/selectPhoto'
import { Button, Field, Message, Page, ui } from '../shared/ui'

type Diagnosis = {
  assessment: 'clear' | 'unclear' | 'not_furniture'
  furniture_type: string
  damage: string
  material: string
  severity: string
  explanation: string
}
type Result = { diagnosis: Diagnosis; estimate: { min: number; max: number; currency: 'MYR' } | null; pricing_status: string }
type MessagePair = { question: string; reply: string }

async function request(owner: string, path: 'estimate' | 'chat', body: ArrayBuffer | string, type: string, signal: AbortSignal, locale: string) {
  const configured = process.env.EXPO_PUBLIC_API_URL
  if (!configured) throw new Error('Furniture AI is not configured in this build.')
  const url = new URL(configured)
  const local = __DEV__ && url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)
  if (url.username || url.password || url.hash || url.search || (url.protocol !== 'https:' && !local)) throw new Error('Furniture AI configuration is invalid.')
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session?.access_token || data.session.user.id !== owner) throw new Error('Sign in again to use furniture AI.')
  const response = await fetch(`${configured.replace(/\/$/, '')}/ai/furniture/${path}`, {
    method: 'POST', redirect: 'error', signal, body,
    headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': type, 'Accept-Language': locale },
  })
  if (response.status === 401 || response.status === 403) throw new Error('Sign in again to use furniture AI.')
  if (response.status === 413 || response.status === 415) throw new Error('Choose a JPG, PNG or WebP photo under 5 MB.')
  if (!response.ok) throw new Error('Furniture AI is unavailable. Please try again.')
  return response.json()
}

export default function FurnitureRepairPage({ owner, onBack }: { owner: string; onBack: () => void }) {
  const { t, locale } = useAppearance()
  const [photo, setPhoto] = useState<SelectedPhoto | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [history, setHistory] = useState<MessagePair[]>([])
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const active = useRef(true)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => { active.current = true; return () => { active.current = false; controller.current?.abort() } }, [])
  useEffect(() => () => releasePhoto(photo), [photo])
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true })
    return () => listener.remove()
  }, [onBack])

  async function run(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true; setBusy(true); setError('')
    try { await action() }
    catch (cause) {
      if (active.current) setError(cause instanceof Error && cause.name !== 'AbortError' ? cause.message : 'The request timed out. Try again.')
    } finally { lock.current = false; if (active.current) setBusy(false) }
  }

  async function choose(source: PhotoSource) {
    await run(async () => {
      const next = await selectPhoto(owner, source)
      if (!next) return
      if (!active.current) { releasePhoto(next); return }
      setPhoto(next); setResult(null); setHistory([]); setQuestion('')
    })
  }

  async function send(path: 'estimate' | 'chat') {
    await run(async () => {
      const current = new AbortController()
      controller.current = current
      const timer = setTimeout(() => current.abort(), 45_000)
      try {
        if (path === 'estimate' && photo) {
          const data = await request(owner, path, photo.bytes, photo.type, current.signal, locale) as Result
          if (!active.current) return
          if (!data?.diagnosis || typeof data.diagnosis.explanation !== 'string' ||
              !['clear', 'unclear', 'not_furniture'].includes(data.diagnosis.assessment) ||
              (data.estimate && (!Number.isFinite(data.estimate.min) || !Number.isFinite(data.estimate.max) ||
                data.estimate.min < 0 || data.estimate.max < data.estimate.min || data.estimate.currency !== 'MYR'))) {
            throw new Error('The estimate could not be read. Please try again.')
          }
          setResult(data); setHistory([]); setQuestion('')
        }
        if (path === 'chat' && result && question.trim()) {
          const text = question.trim()
          const context = history.slice(-4).flatMap(item => [item.question, item.reply])
          const data = await request(owner, path, JSON.stringify({ diagnosis: result.diagnosis, question: text, history: context }), 'application/json', current.signal, locale)
          if (!active.current) return
          if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('No reply was received. Try again.')
          setHistory(previous => [...previous, { question: text, reply: data.reply }].slice(-12)); setQuestion('')
        }
      } finally { clearTimeout(timer); controller.current = null }
    })
  }

  return <Page title="Furniture repair AI" onBack={onBack} arrowBack formLayout>
    <Text style={ui.body}>Take or choose a clear photo of the damage. The photo is sent to Gemini for analysis.</Text>
    <Button title="Take photo" secondary disabled={busy} onPress={() => void choose('camera')} />
    <Button title="Choose photo" secondary disabled={busy} onPress={() => void choose('gallery')} />
    {photo && <>
      <Image source={{ uri: photo.uri }} accessibilityLabel={t('Selected furniture photo')} resizeMode="contain" style={{ width: '100%', height: 220, marginTop: 16 }} />
      <Button title="Analyze photo" disabled={busy} onPress={() => void send('estimate')} />
    </>}
    {busy && <Message text="Working…" />}
    <Message text={error} error />
    {result && <>
      <GlassCard style={ui.card}>
        <Text style={ui.title}>AI diagnosis</Text>
        {result.diagnosis.assessment === 'clear' ? <>
          <Text style={ui.body}>{t('Furniture: {type} · Material: {material}', { type: result.diagnosis.furniture_type, material: result.diagnosis.material })}</Text>
          <Text style={ui.body}>{t('Damage: {damage} · Severity: {severity}', { damage: result.diagnosis.damage, severity: result.diagnosis.severity })}</Text>
        </> : <Text style={ui.body}>{result.diagnosis.assessment === 'not_furniture' ? 'Choose a photo of the furniture you want repaired.' : 'Choose a clearer furniture photo showing the damage.'}</Text>}
        <Text style={ui.body} translateCopy={false}>{result.diagnosis.explanation}</Text>
        {result.estimate
          ? <Text style={ui.title} translateCopy={false}>{new Intl.NumberFormat(locale, { style: 'currency', currency: 'MYR' }).format(result.estimate.min)} – {new Intl.NumberFormat(locale, { style: 'currency', currency: 'MYR' }).format(result.estimate.max)}</Text>
          : <Message text={result.diagnosis.assessment !== 'clear' ? 'An estimate needs a clear diagnosis.' : result.pricing_status === 'unavailable' ? 'Pricing is temporarily unavailable.' : 'No matching price estimate is available.'} />}
        <Text style={ui.body}>Preliminary guidance only. A technician must confirm the final price.</Text>
        <Text style={ui.body}>AI consultation does not submit a repair application or create a quotation.</Text>
      </GlassCard>
      {history.map((item, index) => <GlassCard key={index} style={ui.card}>
        <Text style={ui.body}>{t('You: {question}', { question: item.question })}</Text>
        <Text style={ui.body} translateCopy={false}>CyberHub AI: {item.reply}</Text>
      </GlassCard>)}
      <Field label="Follow-up question" value={question} onChangeText={setQuestion} maxLength={1000} editable={!busy} />
      <Button title="Send question" disabled={busy || !question.trim()} onPress={() => void send('chat')} />
    </>}
  </Page>
}
