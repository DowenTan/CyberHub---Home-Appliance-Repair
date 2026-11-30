import { createElement, useEffect, useRef, useState } from 'react'
import { Linking, Platform, Text, UIManager, View } from '../appearance/primitives'
import { Button, Field, Message, ui } from '../shared/ui'
import { useAppearance } from '../appearance/AppearanceProvider'
import { newId } from './types'
import { coordinatePatch, Coordinates, LocationPatch, parseMapMessage, requestLocation, validCoordinates } from './location'
import { locationMapHtml } from './locationMapHtml'
import { geoapifyMapHtml } from './geoapifyMapHtml'
import { reverseAddress, searchAddresses, type GeocodedAddress } from './geoapify'

type Props = { value: { latitude: string; longitude: string }; disabled?: boolean; onChange: (patch: LocationPatch) => void; onBusyChange?: (busy: boolean) => void }
export default function LocationPicker({ value, disabled = false, onChange, onBusyChange }: Props) {
  const { t } = useAppearance()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [map, setMap] = useState<{ token: string; html: string } | null>(null)
  const [preview, setPreview] = useState<Coordinates | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GeocodedAddress[] | null>(null)
  const mapKey = process.env.EXPO_PUBLIC_GEOAPIFY_MAP_KEY?.trim()
  const android = Platform.OS === 'android'
  const addressLookup = android && process.env.EXPO_PUBLIC_ADDRESS_LOOKUP_ENABLED === 'true'
  const vector = android && !!mapKey
  const frame = useRef<HTMLIFrameElement | null>(null)
  const request = useRef<AbortController | null>(null)
  const busyCallback = useRef(onBusyChange)
  busyCallback.current = onBusyChange
  useEffect(() => () => { request.current?.abort(); busyCallback.current?.(false) }, [])
  useEffect(() => {
    if (!map || Platform.OS !== 'web') return
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== 'null' || typeof event.data !== 'string') return
      const pin = parseMapMessage(event.data, map.token)
      if (pin) setPreview(pin)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [map])
  async function locate() {
    if (disabled || request.current) return
    const controller = new AbortController()
    request.current = controller; setBusy(true); busyCallback.current?.(true); setError(''); setMessage('')
    try {
      const patch = await requestLocation(controller.signal, !addressLookup)
      if (addressLookup) {
        const pin = { latitude: Number(patch.latitude), longitude: Number(patch.longitude) }
        if (controller.signal.aborted) return
        if (map) { showMap(pin); return }
        await applyPin(pin, controller.signal)
        return
      }
      if (!controller.signal.aborted && request.current === controller) { onChange(patch); setMessage('Location added. Review the pin and address before saving. Existing address text is kept.') }
    } catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Unable to get location. Enter coordinates manually.') }
    finally { if (!controller.signal.aborted && request.current === controller) { request.current = null; setBusy(false); busyCallback.current?.(!!map) } }
  }
  function cancelGPS() { request.current?.abort(); request.current = null; setBusy(false); busyCallback.current?.(false); setMessage('Location request cancelled.') }
  function showMap(existing: Coordinates | null) {
    const token = newId()
    const center = existing || { latitude: 3.139, longitude: 101.6869 }
    const html = vector && mapKey ? geoapifyMapHtml(center, token, mapKey, t) : locationMapHtml(center, token, t)
    setPreview(existing); setError(''); setMap({ token, html })
    busyCallback.current?.(true)
  }
  function openMap() {
    const latitude = Number(value.latitude), longitude = Number(value.longitude)
    showMap(value.latitude.trim() && value.longitude.trim() && validCoordinates(latitude, longitude) ? { latitude, longitude } : null)
  }
  async function applyPin(pin: Coordinates, signal: AbortSignal) {
    const patch = coordinatePatch(pin)
    try {
      const lookup = new AbortController()
      const abort = () => lookup.abort()
      const timer = setTimeout(abort, 8000)
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) abort()
      const address = await reverseAddress(pin, lookup.signal).finally(() => {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
      })
      if (signal.aborted) return
      if (address) {
        const { street, city, state, postcode, country } = address
        Object.assign(patch, { street, city, state, postcode, country, replaceAddress: true })
      }
      setMessage(address ? 'Review and adjust the address before saving.' : 'Pin selected. Enter the address details manually.')
    } catch {
      if (signal.aborted) return
      setMessage('Pin selected. Address lookup is unavailable. Enter the address manually.')
    }
    if (!signal.aborted) onChange(patch)
  }
  async function mapRequest(action: (signal: AbortSignal) => Promise<void>, keepMap: boolean) {
    if (disabled || request.current) return
    const controller = new AbortController()
    request.current = controller; setBusy(true); setError('')
    const timer = setTimeout(() => controller.abort(), 12000)
    try { await action(controller.signal) }
    catch (cause) { if (request.current === controller) setError(cause instanceof Error ? cause.message : 'Address lookup failed.') }
    finally {
      clearTimeout(timer)
      if (request.current === controller) {
        if (controller.signal.aborted) setError('Address lookup timed out. Try again or enter the address manually.')
        request.current = null; setBusy(false); busyCallback.current?.(keepMap || controller.signal.aborted)
      }
    }
  }
  function closeMap() { setMap(null); setPreview(null); setResults(null); busyCallback.current?.(false) }
  async function acceptPin() {
    if (!preview) return
    if (!addressLookup) { onChange(coordinatePatch(preview)); setMessage('Map pin added. Review your address before saving.'); closeMap(); return }
    await mapRequest(async signal => {
      await applyPin(preview, signal)
      if (!signal.aborted) closeMap()
    }, false)
  }
  const canMap = Platform.OS === 'web' || !!UIManager.getViewManagerConfig('RNCWebView')
  let mapView = null
  if (map && canMap) {
    if (Platform.OS === 'web') mapView = createElement('iframe', { ref: frame, title: t('Choose address map pin'), srcDoc: map.html, sandbox: 'allow-scripts', style: { width: '100%', height: 440, border: 0, borderRadius: 14 } })
    else { const WebView = require('react-native-webview').WebView; mapView = <WebView key={map.token} source={{ html: map.html, baseUrl: 'about:blank' }} style={{ height: vector ? 360 : 440, backgroundColor: '#111E33' }} originWhitelist={['about:blank']} onShouldStartLoadWithRequest={(navigation: { url: string }) => navigation.url === 'about:blank'} javaScriptEnabled domStorageEnabled={vector} allowFileAccess={false} setSupportMultipleWindows={false} allowsInlineMediaPlayback={false} onMessage={(event: { nativeEvent: { data: string; url: string } }) => { if (event.nativeEvent.url !== 'about:blank') return; const pin = parseMapMessage(event.nativeEvent.data, map.token); if (pin) setPreview(pin) }} onError={() => setError('Map unavailable. Cancel and enter coordinates manually.')} /> }
  }
  return <View style={{ marginTop: 16 }}>
    <Text style={ui.body}>Use GPS to fill coordinates and available address details, or choose a map pin. Please check the result.</Text>
    <Button title="Use my current location" secondary disabled={disabled || (!!map && !android)} busy={busy} onPress={() => { void locate() }} />
    {busy && !map && <Button title="Cancel location request" secondary onPress={cancelGPS} />}
    <Text style={[ui.body, { marginTop: 12 }]}><Text>The map shares the viewed area with </Text><Text>{vector ? 'Geoapify' : 'OpenStreetMap'}</Text>. {addressLookup && 'Address searches and selected pins are sent to Geoapify.'}</Text>
    {!map && <Button title="Open map to choose a pin" secondary disabled={disabled || busy || !canMap} onPress={openMap} />}
    {!canMap && <Text style={ui.body}>Map unavailable in this app version. You can enter coordinates manually.</Text>}
    {map && <View style={{ marginTop: 12 }}>
      {addressLookup && <>
        <Field label="Search address" value={query} maxLength={160} editable={!busy} onChangeText={text => { setQuery(text); setResults(null) }} returnKeyType="search" />
        <Button title="Search" secondary disabled={busy || query.trim().length < 3} onPress={() => void mapRequest(async signal => {
          const found = await searchAddresses(query.trim(), signal)
          if (!signal.aborted) setResults(found)
        }, true)} />
        {results?.length === 0 && <Message text="No addresses found. Try a different search or choose a pin." />}
        {results?.map((item, index) => <Button key={index} translateCopy={false} title={item.label} secondary disabled={busy} onPress={() => { showMap(item); setResults(null) }} />)}
      </>}
      {mapView}
      {vector && <Text style={ui.body}><Text accessibilityRole="link" onPress={() => void Linking.openURL('https://www.geoapify.com/').catch(() => {})}>© Geoapify</Text> · <Text accessibilityRole="link" onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => {})}>© OpenStreetMap contributors</Text></Text>}
      <Text style={ui.body}>{preview ? t('Preview: {latitude}, {longitude}', { latitude: preview.latitude.toFixed(6), longitude: preview.longitude.toFixed(6) }) : 'Move the map to choose a pin.'}</Text>
      <Button title={addressLookup ? 'Use this pin and fill address' : 'Use this pin'} disabled={!preview || disabled || busy} onPress={() => void acceptPin()} />
      <Button title="Cancel map" secondary disabled={busy} onPress={closeMap} />
    </View>}
    <Message text={error} error /><Message text={message} />
  </View>
}
