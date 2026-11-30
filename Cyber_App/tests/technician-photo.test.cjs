const { test } = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript')
const compile = name => ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/', name), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
function api({ statuses = [200], network = false, expired = false, foreign = false, timeout = false } = {}) {
  const out = {}, calls = []; let refreshes = 0, timer
  const session = { user: { id: foreign ? 'other' : 'customer' }, access_token: 'mock' }
  class Reader { readAsDataURL() { this.result = 'data:image/jpeg;base64,bW9jaw=='; this.onload(); this.onloadend() } abort() {} }
  vm.runInNewContext(compile('service/repairApi.ts'), {
    exports: out, URL, AbortController, FileReader: Reader, __DEV__: false,
    setTimeout(fn) { timer = fn; return 1 }, clearTimeout() {}, process: { env: { EXPO_PUBLIC_API_URL: 'https://mock.invalid' } },
    require: () => ({ supabase: { auth: {
      getSession: async () => ({ data: { session } }),
      refreshSession: async () => { refreshes++; return { data: { session: expired ? null : session }, error: expired ? Error('expired') : null } },
    } } }),
    fetch: async (url, options) => {
      calls.push({ url, options }); if (network) throw Error('private backend error')
      if (timeout) timer()
      const status = statuses[Math.min(calls.length - 1, statuses.length - 1)]
      return { status, ok: status === 200, headers: { get: () => 'image/jpeg' }, blob: async () => ({ size: 4 }) }
    },
  })
  return { load: () => out.getTechnicianPhoto('customer', 'repair'), calls, refreshes: () => refreshes, timeout: () => timer() }
}
test('photo success uses existing repair auth client, no-store and no credentials in URL', async () => {
  const a = api(); assert.match(await a.load(), /^data:image\/jpeg;base64,/)
  assert.equal(a.calls[0].options.cache, 'no-store'); assert.equal(a.calls[0].options.redirect, 'error')
  assert.equal(a.calls[0].url, 'https://mock.invalid/repairs/repair/technician-photo')
})
for (const status of [403, 404, 503]) test(`photo ${status} has no automatic retries`, async () => {
  const a = api({ statuses: [status] }); await assert.rejects(a.load()); assert.equal(a.calls.length, 1)
})
test('network failure does not retry', async () => { const a = api({ network: true }); await assert.rejects(a.load()); assert.equal(a.calls.length, 1) })
test('401 refreshes once through Supabase session handling', async () => { const a = api({ statuses: [401, 200] }); await a.load(); assert.equal(a.refreshes(), 1); assert.equal(a.calls.length, 2) })
test('expired session fails closed without another request', async () => { const a = api({ statuses: [401], expired: true }); await assert.rejects(a.load()); assert.equal(a.calls.length, 1) })
test('repeated 401 cannot loop', async () => { const a = api({ statuses: [401] }); await assert.rejects(a.load()); assert.equal(a.calls.length, 2); assert.equal(a.refreshes(), 1) })
test('different owner cannot request photo', async () => { const a = api({ foreign: true }); await assert.rejects(a.load()); assert.equal(a.calls.length, 0) })
test('timeout aborts and never publishes a photo', async () => { const a = api({ timeout: true }); await assert.rejects(a.load()); assert.equal(a.calls.length, 1) })

function card() {
  const out = {}, states = [], refs = [], effects = [], requests = []; let cursor = 0, rc = 0, ec = 0
  let auth = { account: { id: 'customer' }, session: { user: { id: 'customer' } } }
  const jsx = (type, props) => ({ type, props })
  vm.runInNewContext(compile('service/TechnicianPhoto.tsx'), { exports: out, require(n) {
    if (n === 'react') return {
      useState(v) { const i = cursor++; if (!(i in states)) states[i] = v; return [states[i], v => { states[i] = typeof v === 'function' ? v(states[i]) : v }] },
      useRef(v) { return refs[rc++] ||= { current: v } },
      useEffect(fn, deps) { const i = ec++; if (!effects[i] || deps.some((v, j) => v !== effects[i].deps[j])) { effects[i]?.cleanup?.(); effects[i] = { deps, cleanup: fn() } } },
    }
    if (n === 'react/jsx-runtime') return { jsx, jsxs: jsx }
    if (n.endsWith('/primitives')) return { Image: 'Image', View: 'View' }
    if (n.endsWith('/AppearanceProvider')) return { useAppearance: () => ({ t: s => s }) }
    if (n.endsWith('/AuthProvider')) return { useAuth: () => auth }
    if (n.endsWith('/Avatar')) return { __esModule: true, default: 'Avatar' }
    if (n.endsWith('/ui')) return { Button: 'Button' }
    if (n === './repairApi') return { getTechnicianPhoto: () => new Promise((resolve, reject) => requests.push({ resolve, reject })) }
    throw Error(n)
  } })
  const render = () => { cursor = rc = ec = 0; return out.default({ repairId: 'repair' }) }
  const find = type => { const nodes = n => !n || typeof n !== 'object' ? [] : [n, ...[n.props?.children].flat(Infinity).flatMap(nodes)]; return nodes(render()).find(n => n.type === type) }
  return { render, find, requests, logout() { auth = { account: null, session: null } }, switchUser() { auth = { account: { id: 'other' }, session: { user: { id: 'other' } } } } }
}
const flush = () => new Promise(resolve => setImmediate(resolve))
test('photo copy exists explicitly in all five locale catalogs', () => {
  const out = {}
  vm.runInNewContext(compile('appearance/translations.ts'), { exports: out, Intl, require: () => ({ terms: '', privacy: '' }) })
  for (const locale of ['en-US', 'en-GB', 'ms', 'zh-CN', 'zh-TW']) {
    for (const key of ['Technician photo', 'Loading technician photo…', 'Retry photo']) assert.ok(out.translationCatalogs[locale][key])
  }
})
test('card displays photo; image decoding error falls back without auto retry', async () => {
  const c = card(); c.render(); c.requests[0].resolve('data:image/jpeg;base64,mock'); await flush()
  assert.ok(c.find('Image')); c.find('Image').props.onError(); assert.ok(c.find('Avatar')); assert.equal(c.requests.length, 1)
})
test('all rejected proxy responses show placeholder and manual retry only', async () => {
  for (const error of ['404 missing', '403 unrelated technician', '401 expired', 'timeout', 'network private path']) {
    const c = card(); c.render(); c.requests[0].reject(Error(error)); await flush()
    assert.ok(c.find('Avatar')); assert.ok(!JSON.stringify(c.render()).includes(error)); assert.equal(c.requests.length, 1)
    c.find('Button').props.onPress(); c.render(); assert.equal(c.requests.length, 2)
  }
})
test('logout and switched user cannot display late or previous photo', async () => {
  const c = card(); c.render(); c.logout(); assert.equal(c.render(), null)
  c.requests[0].resolve('private old photo'); await flush(); assert.equal(c.render(), null)
  c.switchUser(); c.render(); assert.equal(c.find('Image'), undefined)
})
