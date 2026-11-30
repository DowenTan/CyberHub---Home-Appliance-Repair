const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const ts = require('typescript')

function setup(rows) {
  const exported = {}
  const calls = []
  const client = { from(table) {
    const query = { then(resolve) { resolve(rows[table]) } }
    for (const method of ['select', 'insert', 'eq', 'order', 'limit', 'maybeSingle', 'single']) {
      query[method] = (...args) => { calls.push([table, method, ...args]); return query }
    }
    return query
  } }
  const source = fs.readFileSync(path.join(__dirname, '../src/chat/mobileChat.ts'), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  vm.runInNewContext(code, { exports: exported, require: () => ({ supabase: client }) })
  return { ...exported, calls }
}

test('customers and technicians use stable conversations across sessions', async () => {
  const chat = setup({ technician_profiles: { data: { employee_code: ' t-608 ' } } })
  assert.equal(await chat.resolveChatThread('abc', false), 'client:abc')
  assert.equal(await chat.resolveChatThread('xyz', true), 'tech:T-608')
  assert.ok(chat.calls.some(([table, method, column, id]) =>
    table === 'technician_profiles' && method === 'eq' && column === 'user_id' && id === 'xyz'))
  await assert.rejects(setup({ technician_profiles: { data: null } }).resolveChatThread('xyz', true))
})

test('history displays the newest window in chronological order and a failed write is rejected', async () => {
  const chat = setup({ chat_messages: { data: [{ id: 'new' }, { id: 'old' }] } })
  assert.equal((await chat.readChat('client:user')).map((m) => m.id).join(','), 'old,new')
  assert.ok(chat.calls.some(([, method, column, thread]) => method === 'eq' && column === 'thread_id' && thread === 'client:user'))
  const rejected = setup({ chat_messages: { error: { message: 'Access denied' } } })
  await assert.rejects(rejected.writeChat('client:user', 'user', false, 'Mira', 'Test'))
  const body = rejected.calls.find(([, method]) => method === 'insert')[2]
  assert.equal(body.sender_id, 'user')
  assert.equal(body.thread_id, 'client:user')
  assert.equal(body.sender_role, 'customer')
})

test('mobile chat roles follow verified profiles and database roles before trusted app claims', () => {
  const out = {}
  const source = fs.readFileSync(path.join(__dirname, '../src/auth/accountRole.ts'), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  vm.runInNewContext(code, { exports: out })
  assert.equal(out.accountRole([], 'T-001', 'admin'), 'technician')
  assert.equal(out.accountRole([{ role: 'customer' }], '', 'technician'), 'user')
  assert.equal(out.accountRole([{ role: 'super_admin' }], '', undefined), 'admin')
  assert.equal(out.accountRole([], '', 'technician'), 'technician')
  assert.equal(out.accountRole([], '', undefined), 'user')
})
