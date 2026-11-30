const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/service/TechnicianJobPage.tsx'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
function render(status) {
  let index = 0;
  const values = [{ id: 'assignment', assignment_status: status, repair_requests: { id: 'repair', status: 'scheduled' } }, '', false];
  const out = {};
  vm.runInNewContext(code, { exports: out, require(name) {
    if (name === 'react') return { useState: initial => [index < values.length ? values[index++] : initial, () => {}], useEffect() {}, useCallback: fn => fn, useRef: current => ({ current }) };
    if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
    if (name.includes('AppearanceProvider')) return { useAppearance: () => ({ t: value => value, locale: 'en-US' }) };
    if (name.includes('AuthProvider')) return { useAuth: () => ({ account: { id: 'technician', role: 'technician' } }) };
    if (name.includes('QuotationPanel')) return { __esModule: true, default: 'QuotationPanel' };
    if (name.includes('repairPresentation')) return { repairLabel: value => value };
    return { Text: 'Text', Page: 'Page', GlassCard: 'GlassCard', Button: 'Button', Message: 'Message', ui: {} };
  } });
  return out.default({ id: 'repair', onBack() {} });
}
test('offered job does not mount unauthorized quotation requests or empty View text', () => {
  const children = render('offered').props.children;
  assert.equal(children.includes(''), false);
  assert.equal(children.some(child => child?.type === 'QuotationPanel'), false);
});
test('accepted job retains quotation workflow', () => {
  assert.equal(render('accepted').props.children.some(child => child?.type === 'QuotationPanel'), true);
});
