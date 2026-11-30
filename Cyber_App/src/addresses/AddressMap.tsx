import { useAppearance } from '../appearance/AppearanceProvider'
import { createElement, useState } from 'react'
import { Linking, Platform, Text, UIManager, View } from '../appearance/primitives'
import { Button, ui } from '../shared/ui'
import { Address, formatAddress } from './types'

// Display the saved pin, or search the written address without inventing coordinates.
export default function AddressMap({ address }: { address: Address }) {
  const { t, locale } = useAppearance()
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const { latitude: lat, longitude: lng } = address
  const hasPin = lat !== null && lng !== null
  const query = hasPin ? `${lat},${lng}` : formatAddress(address)
  const embed = hasPin ? `https://www.openstreetmap.org/export/embed.html?bbox=${lng! - 0.008},${lat! - 0.005},${lng! + 0.008},${lat! + 0.005}&layer=mapnik&marker=${lat},${lng}` : ''
  const canEmbed = Platform.OS === 'web' || !!UIManager.getViewManagerConfig('RNCWebView')
  let map = null
  if (show && embed && canEmbed) {
    if (Platform.OS === 'web') map = createElement('iframe', { title: 'Saved address map', src: embed, style: { width: '100%', height: 220, border: 0 } })
    else { const WebView = require('react-native-webview').WebView; map = <WebView source={{ uri: embed }} style={{ height: 220 }} originWhitelist={['https://*']} onError={() => setError('Map could not load. Try Open in Maps.')} /> }
  }
  return <View style={{ marginTop: 16 }}><Text style={ui.body}>{hasPin ? t('Saved pin: {latitude}, {longitude}', { latitude: lat!, longitude: lng! }) : 'No map pin saved. Search this address in Maps to check its location.'}</Text>{map}{!show && hasPin && canEmbed && <Button title="Show map" secondary onPress={() => setShow(true)} />}<Button title="Open in Maps" secondary onPress={() => { void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`).catch(() => setError('Unable to open Maps.')) }} />{!!error && <Text style={ui.body}>{error}</Text>}</View>
}
