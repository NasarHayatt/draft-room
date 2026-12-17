'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync('web/app.js', 'utf8').replace(/\nmain\(\);\s*$/, '\n');
const context = vm.createContext({ console });
vm.runInContext(source, context);

function setGames(games, since = '') {
  context.fixtureGames = games;
  context.fixtureSince = since;
  vm.runInContext("GAMES = fixtureGames; S.since = fixtureSince; M = { teams: { us: { name: 'Us' }, them: { name: 'Them' } } };", context);
}

function game(n, date, picks, bans = []) {
  return {
    n, date, teams: { us: true, them: true }, side: { us: 'blue', them: 'red' }, won: { us: 1, them: 0 },
    actions: [
      ...picks.map(([player, champ]) => ({ team: 'them', type: 'pick', player, champ })),
      ...bans.map((champ) => ({ team: 'us', type: 'ban', champ }))
    ]
  };
}

test('runway uses player appearances, comfort bans and the date window', () => {
  setGames([
    game(1, '2026-01-01', [['A', 'Old']], ['Old']),
    game(1, '2026-02-01', [['A', 'Alpha']], ['Beta']),
    game(2, '2026-02-02', [['A', 'Alpha']], ['Beta']),
    game(1, '2026-02-03', [['A', 'Beta']]),
    game(2, '2026-02-04', [['A', 'Beta']])
  ], '2026-02-01');
  const row = vm.runInContext("plannerRunway('them')[0]", context);
  assert.equal(row.games, 4);
  assert.equal(row.comfort, 2);
  assert.equal(row.bans, 2);
  assert.equal(row.outGame, 2);
});

test('forecast locks projected picks globally and uses the matching game bucket', () => {
  setGames([
    game(1, '2026-02-01', [['A', 'Alpha'], ['B', 'Shared']]),
    game(1, '2026-02-02', [['A', 'Alpha'], ['B', 'Shared']]),
    game(2, '2026-02-03', [['A', 'Alpha'], ['B', 'Beta']]),
    game(2, '2026-02-04', [['A', 'Gamma'], ['B', 'Beta']]),
    game(3, '2026-02-05', [['A', 'Gamma'], ['B', 'Delta']]),
    game(4, '2026-02-06', [['A', 'Epsilon'], ['B', 'Zeta']])
  ]);
  const result = vm.runInContext("plannerForecast('them', 5)", context);
  assert.equal(result.forecasts[1].A.champ, 'Alpha');
  assert.equal(result.forecasts[2].A.champ, 'Gamma');
  assert.equal(result.forecasts[2].B.champ, 'Beta');
  assert.equal(result.forecasts[2].A.count, 1);
  assert.equal(result.forecasts[2].A.games, 2);
  assert.ok(result.burned[3].has('Alpha'));
  assert.ok(result.burned[3].has('Gamma'));
  assert.ok(result.burned[4].has('Delta'));
  assert.ok(!result.burned[2].has('Beta'));
});

test('empty samples have no forecasts or runway and never divide by zero', () => {
  setGames([]);
  assert.equal(vm.runInContext("plannerRunway('them').length", context), 0);
  const result = vm.runInContext("plannerForecast('them', 3)", context);
  assert.equal(result.burned[3].size, 0);
});

test('only players seen in the last five team games are included', () => {
  setGames([
    game(1, '2026-02-01', [['Former', 'Old']]),
    ...Array.from({ length: 5 }, (_, i) => game(1, `2026-02-0${i + 2}`, [['Current', 'Alpha']]))
  ]);
  assert.equal(vm.runInContext("plannerRunway('them').length", context), 1);
  assert.equal(vm.runInContext("plannerRunway('them')[0].player", context), 'Current');
});

test('one-game samples are shown as insufficient instead of forecasting', () => {
  setGames([game(1, '2026-02-01', [['A', 'Alpha']])]);
  const result = vm.runInContext("plannerForecast('them', 3)", context);
  assert.equal(result.burned[2].size, 0);
  const elements = { '#plannerUs': { value: 'us' }, '#plannerThem': { value: 'them' }, '#plannerLength': { value: '3' }, '#planner': {} };
  context.document = { querySelector: (selector) => elements[selector] };
  vm.runInContext('renderPlanner()', context);
  assert.match(elements['#planner'].innerHTML, /Not enough games \(1 player game\)/);
  assert.match(elements['#planner'].innerHTML, /not enough games for a forecast \(player games: 1\)/);
  assert.match(elements['#planner'].innerHTML, /Not enough games in G1 \(team games: 1\)/);
});

test('rendered plans show samples, exclude forecast burns, and follow series length', () => {
  setGames([
    game(1, '2026-02-01', [['A', 'Alpha']]),
    game(1, '2026-02-02', [['A', 'Alpha']]),
    game(2, '2026-02-03', [['A', 'Alpha']]),
    game(2, '2026-02-04', [['A', 'Beta']]),
    game(3, '2026-02-05', [['A', 'Gamma']]),
    game(4, '2026-02-06', [['A', 'Gamma']])
  ]);
  const elements = { '#plannerUs': { value: 'us' }, '#plannerThem': { value: 'them' }, '#plannerLength': { value: '3' }, '#planner': {} };
  context.document = { querySelector: (selector) => elements[selector] };
  vm.runInContext('renderPlanner()', context);
  let html = elements['#planner'].innerHTML;
  assert.match(html, /G1: 2\/2 \(100%\); G2: 1\/2 \(50%\)/);
  assert.match(html, /Game 2 <span class="muted">\(2 G2 games\)<\/span><\/h4><div class="planBan"><b>Beta<\/b>/);
  assert.doesNotMatch(html, /<h4>Game 4/);
  elements['#plannerLength'].value = '5';
  vm.runInContext('renderPlanner()', context);
  html = elements['#planner'].innerHTML;
  assert.match(html, /<h4>Game 5/);
  assert.match(html, /Not enough available picks to suggest bans/);
});

test('ban plan returns three highest-share picks when enough are available', () => {
  setGames([
    game(1, '2026-02-01', [['A', 'Alpha'], ['B', 'Beta'], ['C', 'Gamma'], ['D', 'Delta']]),
    game(1, '2026-02-02', [['A', 'Alpha'], ['B', 'Beta'], ['C', 'Gamma'], ['D', 'Epsilon']])
  ]);
  const elements = { '#plannerUs': { value: 'us' }, '#plannerThem': { value: 'them' }, '#plannerLength': { value: '3' }, '#planner': {} };
  context.document = { querySelector: (selector) => elements[selector] };
  vm.runInContext('renderPlanner()', context);
  const gameOne = elements['#planner'].innerHTML.split('<h4>Game 1 <span')[1].split('<h4>Game 2')[0];
  assert.equal((gameOne.match(/class="planBan"/g) || []).length, 3);
  assert.match(gameOne, /<b>Alpha<\/b>/);
  assert.match(gameOne, /<b>Beta<\/b>/);
  assert.match(gameOne, /<b>Gamma<\/b>/);
  assert.doesNotMatch(gameOne, /<b>Delta<\/b>/);
});

test('planner tab uses board defaults and responds to series and date changes', async () => {
  const g = game(1, '2026-02-01', [['A', 'Alpha']]);
  context.bootstrap = {
    games: [g],
    model: { teams: { us: { name: 'Cloud9 Kia', games: 1 }, them: { name: 'Opponent', games: 1 } }, series: [{ id: 's', games: [g] }] }
  };
  const nodes = {};
  function node(selector) {
    if (!nodes[selector]) {
      nodes[selector] = {
        value: selector === '#plannerLength' ? '3' : '', handlers: {},
        set innerHTML(html) { this.html = html; const selected = html.match(/<option value="([^"]*)" selected>/); if (selected) this.value = selected[1]; },
        get innerHTML() { return this.html; },
        addEventListener(event, callback) { this.handlers[event] = callback; }
      };
    }
    return nodes[selector];
  }
  const tabs = ['scout', 'board', 'planner', 'method'].map((view) => ({ dataset: { view }, classList: { toggle() {} }, addEventListener(event, callback) { this.click = callback; } }));
  const views = tabs.map((tab) => ({ id: `view-${tab.dataset.view}`, classList: { toggle() {} } }));
  context.document = { querySelector: node, querySelectorAll: (selector) => selector === '#tabs button' ? tabs : views };
  let printed = 0;
  context.window = { location: { hash: '' }, history: { replaceState(state, title, hash) { context.window.location.hash = hash; } }, print() { printed += 1; } };
  vm.runInContext('load = async () => { M = bootstrap.model; GAMES = bootstrap.games; };', context);
  await vm.runInContext('main()', context);
  assert.equal(node('#plannerUs').value, node('#boardUs').value);
  assert.equal(node('#plannerThem').value, node('#boardThem').value);
  assert.equal(node('#plannerUs').value, 'us');
  assert.equal(node('#plannerThem').value, 'them');
  assert.equal(node('#since').value, '2025-08-05');
  node('#printReport').handlers.click();
  assert.equal(printed, 1);
  assert.match(node('#printReportContent').innerHTML, /Opponent scouting report/);
  node('#allGames').handlers.click();
  assert.equal(node('#since').value, '');
  node('#recentGames').handlers.click();
  assert.equal(node('#since').value, '2025-08-05');
  tabs[2].click();
  assert.match(node('#planner').innerHTML, /Pool runway/);
  node('#plannerLength').value = '5';
  node('#plannerLength').handlers.change();
  assert.match(node('#planner').innerHTML, /<h4>Game 5/);
  node('#since').handlers.change({ target: { value: '2027-01-01' } });
  assert.match(node('#planner').innerHTML, /Not enough games to identify a roster/);
  assert.equal(node('#sampleNote').textContent, '0 games in window');
});

test('recent window is 180 UTC days before the latest game, including leap years', () => {
  assert.equal(vm.runInContext("recentSince([{date:'2023-01-01'}, {date:'2024-03-01'}, {date:'2023-12-01'}])", context), '2023-09-03');
  assert.equal(vm.runInContext("recentSince([{date:'2026-02-01'}])", context), '2025-08-05');
  assert.equal(vm.runInContext('recentSince([])', context), '');
});

test('report shares Scout insights and best-of-five plan, limits rankings and respects the window', () => {
  const games = Array.from({ length: 10 }, (_, i) => {
    const g = game(i < 6 ? 1 : i < 8 ? 2 : 3, `2026-02-${String(i + 1).padStart(2, '0')}`, [['A <tag>', `Pick${i}`]]);
    g.actions[0].seq = 7;
    g.actions.push({ team: 'them', type: 'ban', champ: `Ban${i}`, seq: 1 });
    return g;
  });
  games.unshift(game(1, '2025-01-01', [['Former', 'OldChampion']]));
  setGames(games, '2026-02-01');
  const elements = { '#scoutTeam': { value: 'them' }, '#scoutUs': { value: 'us' }, '#scout': {}, '#plannerUs': { value: 'us' }, '#plannerThem': { value: 'them' }, '#plannerLength': { value: '5' }, '#planner': {} };
  context.document = { querySelector: (selector) => elements[selector] };
  vm.runInContext('renderScout(); renderPlanner()', context);
  const report = vm.runInContext("renderReport('them', 'us')", context);
  const insights = elements['#scout'].innerHTML.match(/<ul class="insights">([\s\S]*?)<\/ul>/)[1];
  const plan = elements['#planner'].innerHTML.match(/<div class="planGames">([\s\S]*?)<\/div><\/div>\s*<\/div>/)[1];
  assert.ok(report.includes(`<ul class="insights">${insights}</ul>`));
  assert.ok(report.includes(`<div class="planGames">${plan}</div>`));
  assert.match(report, /Since 2026-02-01 \(data through 2026-02-10\) \| 10 games \| Record 0-10/);
  assert.match(report, /Best-of-5 ban plan: Us vs Them/);
  assert.match(report, /A &lt;tag&gt;<\/b> \(10 player games\).*If targeted with 3 bans every game/);
  assert.doesNotMatch(report, /OldChampion|Former|A <tag>/);
  const bans = report.split('<h3>Top 8 bans</h3>')[1].split('</table>')[0];
  const picks = report.split('<h3>Top 8 picks</h3>')[1].split('</table>')[0];
  assert.equal((bans.match(/<tr>/g) || []).length, 9);
  assert.equal((picks.match(/<tr>/g) || []).length, 9);
  assert.match(bans, /<td>Ban0<\/td><td>1<\/td><td>10%<\/td>/);
  const pools = report.split('Current roster player pools')[1].split('</div>')[0];
  assert.equal((pools.match(/Pick\d/g) || []).length, 6);
  const bucket = report.split('<h3>Game 1 (6 games)</h3>')[1].split('</div></div>')[0];
  assert.equal((bucket.match(/Pick\d/g) || []).length, 5);
  assert.match(report, /Generated by Draft Room\. Every number shows its sample size\./);
});

test('report handles no games and insufficient player samples', () => {
  setGames([]);
  let report = vm.runInContext("renderReport('them', 'us')", context);
  assert.match(report, /All games \| 0 games \| Record 0-0/);
  assert.match(report, /No games for this team in the chosen window/);
  assert.doesNotMatch(report, /NaN|Infinity/);
  setGames([game(1, '2026-02-01', [['A', 'Alpha']])]);
  report = vm.runInContext("renderReport('them', 'us')", context);
  assert.match(report, /A<\/b> \(1 player games\): Not enough games for a runway estimate/);
  assert.match(report, /Not enough games in G1 \(team games: 1\)/);
});

test('targeted runway distinguishes targets inside and beyond the series', () => {
  assert.match(vm.runInContext('targetedRunwayLine({targetedOut: 5}, 5)', context), /Game 5 \(inside this series: a ban target\)/);
  assert.doesNotMatch(vm.runInContext('targetedRunwayLine({targetedOut: 6}, 5)', context), /inside this series/);
});

test('replays filter games by window while retaining earlier picks for Fearless context', () => {
  const old = game(1, '2025-01-01', [['A', 'Old']]);
  const recent = game(2, '2026-02-01', [['A', 'New']]);
  setGames([old, recent], '2026-01-01');
  context.fixtureSeries = [{ id: 'old', games: [old] }, { id: 'mixed', games: [old, recent] }];
  const nodes = {};
  context.document = { querySelector(selector) { return nodes[selector] ||= { value: '', innerHTML: '' }; } };
  vm.runInContext("M.series = fixtureSeries; B.us = 'us'; B.replay = 'old'; B.draft = ['Old']; B.used = new Set(['Old']); fillReplays()", context);
  assert.doesNotMatch(nodes['#boardReplay'].innerHTML, /value="old"/);
  assert.match(nodes['#boardReplay'].innerHTML, /value="mixed".*2026-02-01.*\(1 games\)/);
  assert.equal(vm.runInContext('B.replay', context), '');
  assert.equal(vm.runInContext('B.draft.length + B.used.size', context), 0);
  vm.runInContext("B.game = 1; const savedRenderBoard = renderBoard; renderBoard = () => {}; replaySeries('mixed'); renderBoard = savedRenderBoard", context);
  assert.equal(vm.runInContext('B.game', context), 2);
  assert.equal(vm.runInContext('B.draft[0]', context), 'New');
  assert.equal(vm.runInContext("B.used.has('Old')", context), true);
});