import type { Coordinates } from './location'

export function geoapifyMapHtml(initial: Coordinates, token: string, key: string, t: (text: string) => string = text => text) {
  const config = JSON.stringify({
    ...initial, token,
    locale: { 'NavigationControl.ZoomIn': t('Zoom in'), 'NavigationControl.ZoomOut': t('Zoom out'), 'NavigationControl.ResetBearing': t('Reset bearing to north') },
    style: 'https://maps.geoapify.com/v1/styles/osm-carto/style.json?apiKey=' + encodeURIComponent(key),
    copy: {
      loading: t('Loading map…'),
      label: t('Tap or drag the map to choose a pin'),
      partial: t('Some map content could not load.'),
      unavailable: t('Map unavailable. Try address search or enter coordinates manually.'),
    },
  }).replace(/</g, '\\u003c')
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'unsafe-inline' https://cdn.jsdelivr.net; worker-src blob:; child-src blob:; connect-src https://*.geoapify.com; img-src data: blob: https://*.geoapify.com">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css">
<style>body{margin:0;background:#111e33;color:#eff4fa;font:14px sans-serif}#map{height:100vh}#pin{position:absolute;left:50%;top:50%;transform:translate(-50%,-100%);color:#ff9b1b;font-size:34px;pointer-events:none;text-shadow:0 1px 4px black}#status{position:absolute;top:0;left:0;right:0;background:#111e33dc;padding:8px;pointer-events:none}#status:empty{display:none}</style>
</head><body><div id="map"></div><div id="pin" aria-hidden="true">📍</div><div id="status" role="status"></div>
<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
<script>
const cfg = ${config};
const status = document.getElementById('status');
status.textContent = cfg.copy.loading;
document.getElementById('map').setAttribute('aria-label', cfg.copy.label);
try {
  const map = new maplibregl.Map({container:'map', style:cfg.style, center:[cfg.longitude,cfg.latitude], zoom:16, attributionControl:false, locale:cfg.locale});
  map.addControl(new maplibregl.NavigationControl({showCompass:false}), 'top-right');
  function emit() {
    const pin = map.getCenter().wrap();
    window.ReactNativeWebView.postMessage(JSON.stringify({type:'pin',token:cfg.token,latitude:pin.lat,longitude:pin.lng}));
  }
  map.on('load', () => { status.textContent = ''; });
  map.on('moveend', emit);
  map.on('click', event => { map.jumpTo({center:event.lngLat}); emit(); });
  map.on('error', () => { status.textContent = cfg.copy.partial; });
} catch (_) { status.textContent = cfg.copy.unavailable; }
</script></body></html>`
}
