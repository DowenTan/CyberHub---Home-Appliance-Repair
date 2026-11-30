const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
const entries = new Map()
const templates = []
let files = 0
const catalog = ts.createSourceFile('translations.ts', fs.readFileSync(path.join(root, 'src/appearance/translations.ts'), 'utf8'), ts.ScriptTarget.Latest, true)
const keys = new Set()
const invalid = []
let legalTranslations = []
const syntaxErrors = []
function catalogVisit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(catalog) === 'legalBodyCopy' && node.initializer && ts.isArrayLiteralExpression(node.initializer)) legalTranslations = node.initializer.elements
  if (ts.isVariableDeclaration(node) && node.name.getText(catalog) === 'copy' && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
    for (const item of node.initializer.properties) {
      const key = item.name?.text
      if (!key) continue
      if (keys.has(key)) invalid.push(`Duplicate key: ${key}`)
      keys.add(key)
      if (!ts.isArrayLiteralExpression(item.initializer) || item.initializer.elements.length !== 3 || item.initializer.elements.some(value => !ts.isStringLiteral(value) || !value.text.trim())) invalid.push(`Incomplete translation: ${key}`)
      else for (const value of item.initializer.elements) {
        const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(',')
        if (placeholders(key) !== placeholders(value.text)) invalid.push(`Placeholder mismatch: ${key}`)
      }
    }
  }
  ts.forEachChild(node, catalogVisit)
}
catalogVisit(catalog)
const legalSource = ts.createSourceFile('legalContent.ts', fs.readFileSync(path.join(root, 'src/profile/legalContent.ts'), 'utf8'), ts.ScriptTarget.Latest, true)
const legalBodies = []
function legalVisit(node) {
  if (ts.isPropertyAssignment(node) && node.name.getText(legalSource) === 'body' && ts.isStringLiteral(node.initializer)) legalBodies.push(node.initializer.text)
  ts.forEachChild(node, legalVisit)
}
legalVisit(legalSource)
if (legalBodies.length !== legalTranslations.length) invalid.push('Legal translation count mismatch')
legalBodies.forEach((body, index) => {
  keys.add(body)
  const entry = legalTranslations[index]
  if (!entry || !ts.isArrayLiteralExpression(entry) || entry.elements.length !== 3 || entry.elements.some(value => !ts.isStringLiteral(value) || !value.text.trim())) invalid.push(`Incomplete legal translation: ${index}`)
})
const technical = new Set(['POST', 'GET', 'PATCH', 'DELETE', 'RGBA', 'RIFF', 'WEBP', 'NavigationControl.ZoomIn', 'NavigationControl.ZoomOut', 'NavigationControl.ResetBearing', 'hardwareBackPress', 'Content-Type', 'Accept-Language', 'RNCWebView', 'ExpoLocation', 'textDecorationColor', 'backgroundColor', 'fontSize', 'lineHeight', 'ExponentFileSystem', 'AuthProvider is required', 'RNGoogleSignin', 'UserCancelled', 'NoCredentials', 'oneTimeCode', 'AbortError', 'reduceMotionChanged', 'RNCSafeAreaProvider', 'RNCSafeAreaView', 'RNSVGSvgViewAndroid', 'RNSVGSvgView', 'ExpoDevice', 'ExpoNotificationPermissionsModule', 'ExpoCamera', 'ExponentImagePicker', 'ExpoLocalAuthentication', 'reduceTransparencyChanged', 'xMidYMid slice', 'dimezisBlurViewSdk31Plus', 'textOpacity', 'textRise', 'emailChange'])
const invariant = new Set(['you@gmail.com', 'CH', 'Geoapify', 'OpenStreetMap', '© Geoapify', 'Bahasa Melayu', 'Samsung', 'Panasonic', 'Sony', 'Sharp', 'Toshiba', 'Daikin', 'Midea', 'Hisense', 'Haier', 'Philips', 'Khind', 'Pensonic', 'Bosch', 'Xiaomi', 'Mitsubishi Electric', 'Electrolux', 'Hitachi', 'Beko', 'CyberHub AI:', 'CyberHub', 'Google', 'A', 'US', 'UK', 'MY', 'LG', 'TV', 'GPS', 'MYR', 'RM'])
function inspect(file) {
  files++
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  syntaxErrors.push(...source.parseDiagnostics.map(item => ({ file: path.relative(root, file), message: ts.flattenDiagnosticMessageText(item.messageText, ' ') })))
  function visit(node) {
    let value
    if (ts.isJsxText(node)) value = node.text.replace(/\s+/g, ' ').trim()
    else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) value = node.text
    else if (ts.isTemplateExpression(node) && /[A-Za-z]{2}/.test(node.getText(source)) && !/Bearer |https?:|<!doctype|search\?q|reverse\?lat|password-|blank-|CyberHub-/.test(node.getText(source))) templates.push({ file: path.relative(root, file), line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: node.getText(source) })
    const uiAttribute = node.parent && ts.isJsxAttribute(node.parent) && /^(title|label|placeholder|accessibilityLabel|accessibilityHint|message|text|confirmLabel|cancelLabel)$/.test(node.parent.name.text)
    const uiText = ts.isJsxText(node) || uiAttribute
    const candidate = value && ((uiText && /[A-Za-z]/.test(value)) || /[A-Z][a-z]|^[A-Z][A-Z &·/—-]+$/.test(value))
    if (candidate && !technical.has(value) && !invariant.has(value) && (uiText || !/[\\/]|^#[\da-f]|^M\d|https?:|EXPO_|SUPABASE_|^\./i.test(value)) && !keys.has(value) && !keys.has(value.trim())) {
      const location = `${path.relative(root, file)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
      if (!entries.has(value)) entries.set(value, [])
      entries.get(value).push(location)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
}
function walk(dir) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, item.name)
    if (item.isDirectory()) walk(file)
    else if (/\.tsx?$/.test(file) && !file.endsWith('translations.ts')) inspect(file)
  }
}
walk(path.join(root, 'src'))
walk(path.join(root, 'lib'))
inspect(path.join(root, 'App.tsx'))
syntaxErrors.push(...catalog.parseDiagnostics.map(item => ({ file: 'src/appearance/translations.ts', message: ts.flattenDiagnosticMessageText(item.messageText, ' ') })))
console.log(JSON.stringify({ files, catalogKeys: keys.size, locales: ['en-US', 'en-GB', 'ms', 'zh-CN', 'zh-TW'], invalid, syntaxErrors, missingCandidates: [...entries].map(([text, locations]) => ({ text, locations })), dynamicCandidates: templates, limitations: 'Static candidate audit only. Brand names and technical identifiers are excluded explicitly. Runtime rendering, persistence, platform-native text, external content and linguistic quality are not verified.' }, null, 2))
