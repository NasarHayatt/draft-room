'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync('web/app.js', 'utf8').replace(/\nmain\(\);\s*$/, '\n');
const password = 'a synthetic password 密碼';
const model = { series: [], winModel: { champForm: { Alpha: 1 } }, text: 'synthetic 鮪' };

function makeContext(extra = {}) {
  const context = vm.createContext({ crypto, atob, TextEncoder, DecompressionStream, Blob, Response, ...extra });
  vm.runInContext(source, context);
  return context;
}

async function fixture(secret = password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 310000 }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const compressed = new Blob([JSON.stringify(model)]).stream().pipeThrough(new CompressionStream('gzip'));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await new Response(compressed).arrayBuffer());
  const b64 = (bytes) => Buffer.from(bytes).toString('base64');
  return { v: 1, kdf: 'pbkdf2-sha256', iter: 310000, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}

function fakeDocument() {
  const input = { value: '', focus() {} };
  const button = { disabled: false };
  const error = { textContent: '' };
  const form = { addEventListener(type, fn) { this.submit = fn; } };
  const view = { hidden: false };
  const main = { children: [view], append(element) { this.unlock = element; } };
  const unlock = {
    querySelector(selector) { return { form, input, button, '.unlockError': error }[selector]; },
    remove() { main.unlock = null; }
  };
  return { document: { querySelector: () => main, createElement: () => unlock }, main, view, form, input, button, error };
}

test('decrypts the Python CLI output and rejects a wrong password and tampering', async () => {
  const dir = fs.mkdtempSync(path.join(__dirname, 'tmp-encryption-'));
  try {
    const input = path.join(dir, 'input.json');
    const output = path.join(dir, 'output.enc');
    fs.writeFileSync(input, JSON.stringify(model));
    const result = spawnSync('python', ['pipeline/encrypt_model.py', input, output, password], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!result.stdout.includes(password));
    assert.ok(!result.stdout.includes(model.text));
    const envelope = JSON.parse(fs.readFileSync(output, 'utf8'));
    const context = makeContext();
    const decoded = await context.decryptModel(envelope, password);
    assert.deepEqual(JSON.parse(JSON.stringify(decoded)), model);
    await assert.rejects(context.decryptModel(envelope, 'wrong'));
    const bytes = Buffer.from(envelope.ct, 'base64');
    bytes[0] ^= 1;
    await assert.rejects(context.decryptModel({ ...envelope, ct: bytes.toString('base64') }, password));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('prefers the local model without fetching the encrypted model', async () => {
  const calls = [];
  const context = makeContext({ fetch: async (url) => { calls.push(url); return { ok: true, json: async () => model }; } });
  await context.load();
  assert.deepEqual(calls, ['../data/model.json']);
});

test('network failure falls back to unlock, allows retry, and restores the views', async () => {
  const envelope = await fixture();
  const dom = fakeDocument();
  const calls = [];
  const context = makeContext({ document: dom.document, fetch: async (url) => {
    calls.push(url);
    if (url === '../data/model.json') throw new Error('offline');
    return { ok: true, json: async () => envelope };
  } });
  const loading = context.load();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ['../data/model.json', 'model.enc']);
  assert.equal(dom.view.hidden, true);
  dom.input.value = 'wrong';
  await dom.form.submit({ preventDefault() {} });
  assert.equal(dom.error.textContent, 'Wrong password');
  assert.equal(dom.button.disabled, false);
  dom.input.value = password;
  await dom.form.submit({ preventDefault() {} });
  await loading;
  assert.equal(dom.view.hidden, false);
  assert.equal(dom.main.unlock, null);
  assert.equal(dom.input.value, '');
  assert.equal(vm.runInContext('CHAMPS[0]', context), 'Alpha');
});

test('a missing local model unlocks an encrypted model even with an empty password', async () => {
  const envelope = await fixture('');
  const dom = fakeDocument();
  const context = makeContext({ document: dom.document, fetch: async (url) => url === '../data/model.json'
    ? { ok: false } : { ok: true, json: async () => envelope } });
  const loading = context.load();
  await new Promise((resolve) => setImmediate(resolve));
  assert.doesNotMatch(dom.main.unlock.innerHTML, /required/);
  await dom.form.submit({ preventDefault() {} });
  await loading;
  assert.equal(dom.view.hidden, false);
  assert.equal(vm.runInContext('CHAMPS[0]', context), 'Alpha');
});

test('reports the existing missing-model error when neither file is available', async () => {
  const calls = [];
  const context = makeContext({ fetch: async (url) => { calls.push(url); return { ok: false }; } });
  await assert.rejects(context.load(), /data\/model\.json not found\. Run: python pipeline\/extract_drafts\.py && python pipeline\/analytics\.py/);
  assert.deepEqual(calls, ['../data/model.json', 'model.enc']);
});

test('rejects unsupported envelope parameters', async () => {
  const envelope = await fixture();
  const context = makeContext();
  await assert.rejects(context.decryptModel({ ...envelope, iter: 1 }, password), /Unsupported/);
});