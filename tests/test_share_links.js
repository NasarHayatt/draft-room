'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync('web/app.js', 'utf8').replace(/\nmain\(\);\s*$/, '\n');
const context = vm.createContext({});
vm.runInContext(source, context);
const { stateToHash, hashToState } = context;
const model = { teams: { us: {}, them: {} }, winModel: { champForm: { Alpha: 1, "Kai'Sa": 1, 'Miss Fortune': 1, 'A,B': 1 } } };
const plain = (value) => JSON.parse(JSON.stringify(value));

test('scout and planner links round trip their pickers and date window', () => {
  for (const state of [
    { view: 'scout', team: 'them', us: 'us', since: '2026-04-15' },
    { view: 'planner', us: 'us', them: 'them', length: 5, since: '' }
  ]) assert.deepEqual(plain(hashToState(stateToHash(state), model)), state);
});

test('board links preserve champion names, slot positions and all board pickers', () => {
  const state = { view: 'board', us: 'us', them: 'them', side: 'red', game: 3, since: '2026-04-15', used: ["Kai'Sa", 'Miss Fortune', 'A,B'], draft: ['Alpha', '', "Kai'Sa"] };
  const hash = stateToHash(state);
  assert.equal(hash.match(/(?:^|&)draft=([^&]*)/)[1].split(',').length, 20);
  assert.deepEqual(plain(hashToState(hash, model)), state);
});

test('unknown team and champion ids are ignored without moving draft slots', () => {
  const state = hashToState('#view=board&us=missing&them=them&side=blue&game=2&used=Alpha,Missing&draft=Alpha,Missing,Miss%20Fortune', model);
  assert.equal(state.us, undefined);
  assert.equal(state.them, 'them');
  assert.deepEqual(plain(state.used), ['Alpha']);
  assert.deepEqual(plain(state.draft), ['Alpha', '', 'Miss Fortune']);
});

test('champions seen only in replayed bans remain valid', () => {
  const replayModel = { ...model, series: [{ id: 's', games: [{ actions: [{ type: 'ban', champ: 'Ban Only' }] }] }] };
  const state = { view: 'board', us: 'us', them: 'them', side: 'blue', game: 1, since: '', used: [], draft: ['Ban Only'], replay: 's' };
  assert.deepEqual(plain(hashToState(stateToHash(state), replayModel)), state);
});

test('malformed hashes are ignored and invalid values fall back to defaults', () => {
  for (const hash of ['#view=board&us=%ZZ', '#view=%E0%A4%A', '#not-a-pair']) {
    assert.deepEqual(plain(hashToState(hash, model)), {});
  }
  assert.deepEqual(plain(hashToState('#view=unknown&since=2026-02-30', model)), {});
  assert.deepEqual(plain(hashToState('#view=board&side=green&game=99&since=bad', model)), { view: 'board' });
});

function browser(hash, clipboard) {
  const nodes = {};
  function node(selector) {
    if (!nodes[selector]) nodes[selector] = {
      value: { '#plannerLength': '3', '#boardSide': 'blue', '#boardGame': '1' }[selector] || '', handlers: {},
      set innerHTML(html) { this.html = html; const selected = html.match(/<option value="([^"]*)" selected>/); if (selected) this.value = selected[1]; },
      get innerHTML() { return this.html; },
      addEventListener(event, callback) { this.handlers[event] = callback; },
      append(child) { this.child = child; }
    };
    return nodes[selector];
  }
  const tabs = ['scout', 'board', 'planner', 'method'].map((view) => ({ dataset: { view }, classList: { toggle(name, on) { this.on = on; } }, addEventListener(event, callback) { this.click = callback; } }));
  const views = tabs.map((tab) => ({ id: `view-${tab.dataset.view}`, classList: { toggle(name, on) { this.on = on; } } }));
  const location = { hash, get href() { return `https://example.test/web/${this.hash}`; } };
  const replacements = [];
  const window = { location, history: { state: null, replaceState(state, title, next) { replacements.push(next); location.hash = next; } } };
  const document = {
    querySelector: node,
    querySelectorAll: (selector) => selector === '#tabs button' ? tabs : selector === '.view' ? views : [],
    createElement: () => ({ setAttribute() {}, focus() { this.focused = true; }, select() { this.selected = true; } })
  };
  const timers = [];
  const app = vm.createContext({ window, document, navigator: { clipboard }, clearTimeout() {}, setTimeout(fn, delay) { timers.push({ fn, delay }); return timers.length; } });
  vm.runInContext(source, app);
  const fixture = {
    ...model, series: [], order: Array.from({ length: 20 }, (_, i) => i % 2 ? 'Rp' : 'Bp'),
    winModel: { ...model.winModel, weights: [0, 0, 0, 0], elo: {}, comfort: {}, evaluation: { model: { accuracy: 0.5 } } }
  };
  app.fixture = fixture;
  vm.runInContext('load = async () => { M = fixture; GAMES = []; CHAMPS = Object.keys(M.winModel.champForm); };', app);
  return { app, node, tabs, views, location, replacements, timers };
}

test('restores a board after loading and updates its hash without history entries', async () => {
  const initial = { view: 'board', us: 'us', them: 'them', side: 'red', game: 3, since: '', used: ["Kai'Sa"], draft: ['Alpha', '', 'Miss Fortune'], search: 'fortune' };
  const b = browser(stateToHash(initial));
  await vm.runInContext('main()', b.app);
  assert.equal(b.tabs[1].classList.on, true);
  assert.equal(b.views[1].classList.on, true);
  assert.deepEqual(plain(hashToState(b.location.hash, model)), initial);
  assert.equal(b.node('#boardGame').value, '3');
  assert.equal(b.node('#search').value, 'fortune');
  vm.runInContext("add('A,B')", b.app);
  assert.deepEqual(plain(hashToState(b.location.hash, model).draft), ['Alpha', 'A,B', 'Miss Fortune']);
  b.node('#undo').handlers.click();
  assert.deepEqual(plain(hashToState(b.location.hash, model).draft), ['Alpha', 'A,B']);
  b.node('#search').value = 'Kai';
  b.node('#search').handlers.input();
  assert.equal(hashToState(b.location.hash, model).search, 'Kai');
  assert.ok(b.replacements.length >= 3);
});

test('waits for the model before restoring the hash, like password unlock', async () => {
  const initial = { view: 'planner', us: 'them', them: 'us', length: 5, since: '' };
  const b = browser(stateToHash(initial));
  vm.runInContext('load = async () => { await new Promise((resolve) => { resumeLoad = resolve; }); M = fixture; GAMES = []; }; var resumeLoad;', b.app);
  const loading = vm.runInContext('main()', b.app);
  assert.equal(b.location.hash, stateToHash(initial));
  assert.equal(b.replacements.length, 0);
  b.app.resumeLoad();
  await loading;
  assert.equal(b.tabs[2].classList.on, true);
  assert.deepEqual(plain(hashToState(b.location.hash, model)), initial);
});

test('copy buttons show temporary confirmation or select a fallback URL', async () => {
  const copied = [];
  const b = browser('#view=scout&team=them&us=us&since=', { writeText: async (url) => copied.push(url) });
  await vm.runInContext('main()', b.app);
  await b.node('#copyScoutLink').handlers.click();
  assert.deepEqual(copied, [b.location.href]);
  assert.equal(b.node('#scoutLinkFeedback').textContent, 'Link copied');
  assert.equal(b.timers[0].delay, 2000);
  b.timers[0].fn();
  assert.equal(b.node('#scoutLinkFeedback').textContent, '');
  b.app.navigator.clipboard = undefined;
  await b.node('#copyBoardLink').handlers.click();
  const input = b.node('#boardLinkFeedback').child;
  assert.equal(input.value, b.location.href);
  assert.equal(input.readOnly, true);
  assert.equal(input.selected, true);
  b.app.navigator.clipboard = { writeText: async () => { throw new Error('denied'); } };
  await b.node('#copyPlannerLink').handlers.click();
  assert.equal(b.node('#plannerLinkFeedback').child.selected, true);
});