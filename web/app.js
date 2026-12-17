'use strict';
const TARGET_BANS = 3; // bans a team can aim at one player per game and still ban for the rest of the draft
// Draft Room. Everything is computed in the browser from model.json so every filter is live.

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => `${Math.round(x * 100)}%`;
const sig = (z) => 1 / (1 + Math.exp(-z));

function recentSince(games) {
  const latest = games.reduce((date, g) => g.date > date ? g.date : date, '');
  if (!latest) return '';
  const date = new Date(`${latest}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 180);
  return date.toISOString().slice(0, 10);
}

let M = null;          // model.json
let GAMES = [];        // flat list of games, oldest first
let CHAMPS = [];       // every champion seen
const S = { since: '', view: 'scout' };
const B = { us: null, them: null, side: 'blue', game: 1, used: new Set(), draft: [], replay: '' };

// ---------- share links ----------
function stateToHash(state) {
  const pairs = [];
  const put = (key, value) => pairs.push(`${key}=${encodeURIComponent(value ?? '')}`);
  const list = (key, values) => pairs.push(`${key}=${values.map((value) => encodeURIComponent(value || '')).join(',')}`);
  put('view', state.view);
  if (state.view === 'scout') { put('team', state.team); put('us', state.us); }
  if (state.view === 'planner') { put('us', state.us); put('them', state.them); put('length', state.length); }
  if (state.view === 'board') {
    put('us', state.us); put('them', state.them); put('side', state.side); put('game', state.game);
    list('used', Array.from(state.used || []));
    list('draft', Array.from({ length: 20 }, (_, i) => state.draft?.[i] || ''));
    if (state.replay) put('replay', state.replay);
    if (state.search) put('search', state.search);
  }
  put('since', state.since);
  return `#${pairs.join('&')}`;
}

function hashToState(hash, model) {
  if (typeof hash !== 'string' || !hash.startsWith('#') || hash.length === 1) return {};
  const params = Object.create(null);
  const decode = (value) => decodeURIComponent(value.replace(/\+/g, ' '));
  try {
    for (const pair of hash.slice(1).split('&')) {
      const i = pair.indexOf('=');
      if (i < 1) return {};
      const key = decode(pair.slice(0, i)); const raw = pair.slice(i + 1);
      decode(raw);
      if (Object.hasOwn(params, key)) return {};
      params[key] = raw;
    }
    const get = (key) => params[key] === undefined ? undefined : decode(params[key]);
    const view = get('view');
    if (!['scout', 'board', 'planner', 'method'].includes(view)) return {};
    const state = { view };
    const team = (key) => { const id = get(key); if (id && Object.hasOwn(model?.teams || {}, id)) state[key] = id; };
    if (view === 'scout') { team('team'); team('us'); }
    if (view === 'board' || view === 'planner') { team('us'); team('them'); }
    const since = get('since');
    if (since === '' || (/^\d{4}-\d{2}-\d{2}$/.test(since || '') && !Number.isNaN(Date.parse(`${since}T00:00:00Z`)) && new Date(`${since}T00:00:00Z`).toISOString().slice(0, 10) === since)) state.since = since;
    if (view === 'planner' && ['3', '5'].includes(get('length'))) state.length = Number(get('length'));
    if (view === 'board') {
      if (['blue', 'red'].includes(get('side'))) state.side = get('side');
      if (['1', '2', '3', '4', '5'].includes(get('game'))) state.game = Number(get('game'));
      const champs = new Set(Object.keys(model?.winModel?.champForm || {}));
      for (const series of model?.series || []) for (const game of series.games || []) for (const action of game.actions || []) if (action.champ) champs.add(action.champ);
      const known = (champ) => champ && champs.has(champ) ? champ : '';
      if (params.used !== undefined) state.used = params.used.split(',').map(decode).map(known).filter(Boolean);
      if (params.draft !== undefined) {
        state.draft = params.draft.split(',').slice(0, 20).map(decode).map(known);
        while (state.draft.length && !state.draft.at(-1)) state.draft.pop();
      }
      const replay = get('replay');
      if (replay && model?.series?.some((s) => s.id === replay)) state.replay = replay;
      const search = get('search');
      if (search) state.search = search;
    }
    return state;
  } catch (e) { return {}; }
}

// ---------- data ----------
async function decryptModel(envelope, password) {
  if (envelope.v !== 1 || envelope.kdf !== 'pbkdf2-sha256' || envelope.iter !== 310000) throw new Error('Unsupported encrypted model format');
  const bytes = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  const salt = bytes(envelope.salt), iv = bytes(envelope.iv), ct = bytes(envelope.ct);
  if (salt.length !== 16 || iv.length !== 12 || ct.length < 16) throw new Error('Invalid encrypted model');
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: envelope.iter }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const compressed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text());
}

function unlockModel(envelope) {
  const main = document.querySelector('main');
  const views = Array.from(main.children, (element) => ({ element, hidden: element.hidden }));
  views.forEach(({ element }) => { element.hidden = true; });
  const panel = document.createElement('div');
  panel.className = 'unlock card';
  panel.innerHTML = `<form><p>This demo uses licensed match data. Enter the password from the testing instructions.</p>
    <label>Password <input type="password" autocomplete="off"></label>
    <button type="submit">Unlock</button><p class="unlockError" role="alert"></p></form>`;
  main.append(panel);
  const form = panel.querySelector('form'), input = panel.querySelector('input');
  const button = panel.querySelector('button'), error = panel.querySelector('.unlockError');
  input.focus();
  return new Promise((resolve) => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (button.disabled) return;
      button.disabled = true; error.textContent = '';
      try {
        const model = await decryptModel(envelope, input.value);
        input.value = '';
        panel.remove();
        views.forEach(({ element, hidden }) => { element.hidden = hidden; });
        resolve(model);
      } catch (e) {
        input.value = '';
        error.textContent = e.name === 'OperationError' ? 'Wrong password' : 'Unable to unlock this model in this browser.';
        button.disabled = false;
        input.focus();
      }
    });
  });
}

async function load() {
  try {
    const res = await fetch('../data/model.json');
    if (!res.ok) throw new Error('Local model unavailable');
    M = await res.json();
  } catch (e) {
    let res;
    try { res = await fetch('model.enc'); } catch (error) { /* Report the usual missing-model error below. */ }
    if (!res?.ok) throw new Error('data/model.json not found. Run: python pipeline/extract_drafts.py && python pipeline/analytics.py');
    M = await unlockModel(await res.json());
  }
  for (const s of M.series) for (const g of s.games) GAMES.push({ ...g, series: s.id });
  GAMES.sort((a, b) => (a.date + a.series + a.n).localeCompare(b.date + b.series + b.n));
  CHAMPS = Object.keys(M.winModel.champForm).sort();
}

const teamName = (id) => M.teams[id]?.name || id;
const gamesOf = (id) => GAMES.filter((g) => g.teams[id] && (!S.since || g.date >= S.since));
const slotInfo = (i) => ({ side: M.order[i][0] === 'B' ? 'blue' : 'red', type: M.order[i][1] === 'b' ? 'ban' : 'pick', seq: i + 1 });

function profile(id) {
  const gs = gamesOf(id);
  const p = { id, games: gs.length, wins: 0, side: { blue: [0, 0], red: [0, 0] }, picks: {}, bans: {}, against: {}, buckets: {}, players: {}, roster: new Set() };
  const c = (o, k) => (o[k] ??= { n: 0, w: 0, p1: 0 });
  for (const g of gs) {
    const won = g.won[id];
    p.wins += won;
    p.side[g.side[id]][0] += 1; p.side[g.side[id]][1] += won;
    const bk = g.n === 1 ? 'G1' : g.n === 2 ? 'G2' : 'G3+';
    const b = (p.buckets[bk] ??= { games: 0, picks: {}, bans: {} });
    b.games += 1;
    for (const a of g.actions) {
      if (a.team !== id) { if (a.type === 'ban') c(p.against, a.champ).n += 1; continue; }
      if (a.type === 'ban') {
        const x = c(p.bans, a.champ); x.n += 1; if (a.seq <= 6) x.p1 += 1;
        b.bans[a.champ] = (b.bans[a.champ] || 0) + 1;
      } else {
        const x = c(p.picks, a.champ); x.n += 1; x.w += won; if (a.seq <= 12) x.p1 += 1;
        b.picks[a.champ] = (b.picks[a.champ] || 0) + 1;
        if (a.player) {
          const pl = (p.players[a.player] ??= { games: 0, champs: {} });
          pl.games += 1;
          const pc = (pl.champs[a.champ] ??= { n: 0, w: 0 }); pc.n += 1; pc.w += won;
        }
      }
    }
  }
  for (const g of gs.slice(-5)) for (const a of g.actions) if (a.team === id && a.player) p.roster.add(a.player);
  return p;
}
const rankBy = (o, k = 'n') => Object.entries(o).sort((a, b) => b[1][k] - a[1][k] || a[0].localeCompare(b[0]));
const topCount = (o) => Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

// ---------- scout ----------
function scoutInsights(id, us, p) {
  const n = p.games;
  const bans = rankBy(p.bans).slice(0, 12);
  const prio = rankBy(p.picks, 'p1').filter(([, v]) => v.p1).slice(0, 10);
  const players = Object.entries(p.players).filter(([pl]) => p.roster.has(pl)).sort((a, b) => b[1].games - a[1].games);
  const h2h = GAMES.filter((g) => g.teams[id] && g.teams[us] && (!S.since || g.date >= S.since));
  const h2hW = h2h.reduce((s, g) => s + g.won[us], 0);

  const ins = [];
  if (bans[0]) ins.push(`Bans <b>${esc(bans[0][0])}</b> in ${bans[0][1].n} of ${n} games (${pct(bans[0][1].n / n)}), ${bans[0][1].p1} of them in the first ban phase.<small>Plan around losing it, or make them spend a ban elsewhere.</small>`);
  if (prio[0]) ins.push(`First-phase priority: <b>${esc(prio[0][0])}</b>, taken in their first three picks ${prio[0][1].p1} times. Overall they are ${prio[0][1].w}-${prio[0][1].n - prio[0][1].w} with it.<small>A first-phase ban here takes away their most trusted early pick.</small>`);
  const g3 = p.buckets['G3+'];
  if (g3 && g3.games >= 3) {
    const newer = topCount(g3.picks).filter(([ch]) => !topCount(p.buckets.G1?.picks || {}).slice(0, 10).some(([x]) => x === ch)).slice(0, 4);
    if (newer.length) ins.push(`Deep in a Fearless series (Game 3+, ${g3.games} games) they turn to <b>${newer.map(([ch, k]) => `${esc(ch)} (${k})`).join(', ')}</b>, champions outside their Game 1 top ten.<small>Prepare for these in Games 3 to 5; they rarely show them early.</small>`);
  }
  const thin = players.filter(([, v]) => v.games >= 8).map(([pl, v]) => ({ pl, g: v.games, d: Object.values(v.champs).filter((x) => x.n >= 2).length })).sort((a, b) => a.d - b.d)[0];
  if (thin) ins.push({ warn: true, html: `Thinnest pool: <b>${esc(thin.pl)}</b> has only ${thin.d} champions with 2+ games across ${thin.g} games.<small>Under Fearless, each game they play burns part of that pool. Target bans at this player from Game 2.</small>` });
  const ag = rankBy(p.against)[0];
  if (ag) ins.push(`Other teams ban <b>${esc(ag[0])}</b> against them in ${ag[1].n} of ${n} games (${pct(ag[1].n / n)}): the league respects it.`);
  const bs = p.side.blue, rs = p.side.red;
  ins.push(`Side: ${bs[1]}-${bs[0] - bs[1]} on blue, ${rs[1]}-${rs[0] - rs[1]} on red.<small>Small samples; treat a gap under ten games as noise.</small>`);
  if (us && us !== id) ins.push(`Head to head with ${esc(teamName(us))}: ${h2h.length ? `${h2hW}-${h2h.length - h2hW} in ${h2h.length} games` : 'no games in this window'}.`);
  return ins.map((x) => typeof x === 'string' ? `<li>${x}</li>` : `<li class="warn">${x.html}</li>`).join('');
}

function renderScout() {
  const id = $('#scoutTeam').value; const us = $('#scoutUs').value;
  const p = profile(id);
  if (!p.games) { $('#scout').innerHTML = '<p class="muted">No games for this team in the chosen window.</p>'; return; }
  const n = p.games;
  const bans = rankBy(p.bans).slice(0, 12);
  const picks = rankBy(p.picks).slice(0, 14);
  const players = Object.entries(p.players).filter(([pl]) => p.roster.has(pl)).sort((a, b) => b[1].games - a[1].games);

  const row = (ch, v, extra) => `<tr><td>${esc(ch)}</td><td>${v.n}</td><td><div class="bar"><i style="width:${Math.min(100, (v.n / n) * 100)}%"></i></div></td><td>${pct(v.n / n)}</td>${extra}</tr>`;
  const bucketCol = (k) => {
    const b = p.buckets[k];
    if (!b) return `<div><h4>${k}</h4><p class="muted">No games</p></div>`;
    return `<div><h4>${k} <span class="muted">(${b.games} games)</span></h4><div class="muted" style="font-size:12px">Picks</div>${topCount(b.picks).slice(0, 6).map(([c, k2]) => `<span class="chip">${esc(c)} <em>${k2}</em></span>`).join('')}<div class="muted" style="font-size:12px;margin-top:6px">Bans</div>${topCount(b.bans).slice(0, 6).map(([c, k2]) => `<span class="chip">${esc(c)} <em>${k2}</em></span>`).join('')}</div>`;
  };
  $('#scout').innerHTML = `
    <div class="headline"><h2>${esc(teamName(id))}</h2>
      <div class="stat"><b>${n}</b><span>games in window</span></div>
      <div class="stat"><b>${p.wins}-${n - p.wins}</b><span>record (${pct(p.wins / n)})</span></div>
      <div class="stat"><b>${gamesOf(id)[0].date} to ${gamesOf(id).at(-1).date}</b><span>dates covered</span></div></div>
    <ul class="insights">${scoutInsights(id, us, p)}</ul>
    <div class="cards">
      <div class="card"><h3>What they ban</h3><div class="sub">Count and share of their ${n} games. P1 = first ban phase.</div>
        <table><tr><th>Champion</th><th>Bans</th><th></th><th>Share</th><th>P1</th></tr>${bans.map(([c, v]) => row(c, v, `<td>${v.p1}</td>`)).join('')}</table></div>
      <div class="card"><h3>What they pick</h3><div class="sub">W-L with the pick. P1 = picked in the first three picks.</div>
        <table><tr><th>Champion</th><th>Picks</th><th></th><th>Share</th><th>W-L</th><th>P1</th></tr>${picks.map(([c, v]) => row(c, v, `<td>${v.w}-${v.n - v.w}</td><td>${v.p1}</td>`)).join('')}</table></div>
      <div class="card" style="grid-column:1/-1"><h3>How their draft shifts through a Fearless series</h3><div class="sub">Every champion picked earlier in the series is locked for both teams, so pools shrink game by game.</div>
        <div class="cols">${['G1', 'G2', 'G3+'].map(bucketCol).join('')}</div></div>
      <div class="card" style="grid-column:1/-1"><h3>Player champion pools (current roster)</h3><div class="sub">Games on each champion and wins. Depth = champions with 2+ games.</div>
        ${players.map(([pl, v]) => `<div class="player"><b>${esc(pl)}</b> <span class="muted">${v.games} games, depth ${Object.values(v.champs).filter((x) => x.n >= 2).length}</span><br>${Object.entries(v.champs).sort((a, b) => b[1].n - a[1].n).slice(0, 10).map(([c, x]) => `<span class="chip">${esc(c)} <em>${x.n} (${x.w}W)</em></span>`).join('')}</div>`).join('')}</div>
    </div>`;
}

// ---------- win model ----------
function rosterComfort(team, champ) {
  const roster = profile(team).roster;
  let best = 0;
  for (const pl of roster) best = Math.max(best, M.winModel.comfort[`${pl}|${champ}`] || 0);
  return Math.log1p(best);
}
function winProb(draft) {
  const w = M.winModel.weights;
  const blue = B.side === 'blue' ? B.us : B.them; const red = blue === B.us ? B.them : B.us;
  const elo = (t) => M.winModel.elo[t] ?? 1500;
  const form = { [blue]: 0, [red]: 0 }; const comf = { [blue]: [], [red]: [] };
  draft.forEach((ch, i) => {
    if (!ch) return;
    const s = slotInfo(i); if (s.type !== 'pick') return;
    const t = s.side === 'blue' ? blue : red;
    form[t] += (M.winModel.champForm[ch] ?? 0.5) - 0.5;
    comf[t].push(rosterComfort(t, ch));
  });
  const mean = (x) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : 0);
  const z = w[0] + w[1] * (elo(blue) - elo(red)) / 400 + w[2] * (form[blue] - form[red]) + w[3] * (mean(comf[blue]) - mean(comf[red]));
  const pBlue = sig(z);
  return B.side === 'blue' ? pBlue : 1 - pBlue;
}

// ---------- board ----------
const unavailable = (ch) => B.used.has(ch) || B.draft.includes(ch);

function threatList(team, n) {
  const p = profile(team); const g = Math.max(1, p.games);
  const deep = n >= 3 && p.buckets['G3+']?.games >= 5 ? p.buckets['G3+'] : null;
  return CHAMPS.filter((c) => !unavailable(c)).map((c) => {
    const v = p.picks[c] || { n: 0, w: 0, p1: 0 };
    const wr = (v.w + 1) / (v.n + 2);
    let score = (v.n / g) * (0.5 + wr) + 0.5 * (v.p1 / g);
    if (deep) score += 0.6 * ((deep.picks[c] || 0) / deep.games);
    const why = [];
    if (v.n) why.push(`picked in ${v.n} of ${p.games} games (${pct(v.n / g)}), won ${v.w}`);
    if (v.p1) why.push(`${v.p1} first-phase pick${v.p1 === 1 ? "" : "s"}`);
    if (deep && deep.picks[c]) why.push(`${deep.picks[c]} pick${deep.picks[c] === 1 ? "" : "s"} in Game 3+`);
    const owner = Object.entries(p.players).filter(([pl]) => p.roster.has(pl)).map(([pl, x]) => [pl, x.champs[c]?.n || 0]).sort((a, b) => b[1] - a[1])[0];
    if (owner && owner[1] >= 2) why.push(`${owner[0]} has ${owner[1]} games on it`);
    return { c, score, why };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
}
function banHabit(team) {
  const p = profile(team); const g = Math.max(1, p.games);
  return rankBy(p.bans).filter(([c]) => !unavailable(c)).map(([c, v]) => ({ c, score: v.n / g, why: [`banned in ${v.n} of ${p.games} games (${pct(v.n / g)})`] }));
}
function ourPicks() {
  const p = profile(B.us); const g = Math.max(1, p.games);
  const threat = new Map(threatList(B.them, B.game).slice(0, 15).map((x, i) => [x.c, 1 - i / 15]));
  const base = winProb(B.draft);
  return CHAMPS.filter((c) => !unavailable(c)).map((c) => {
    const v = p.picks[c] || { n: 0, w: 0 };
    const comfort = rosterComfort(B.us, c);
    const draft = B.draft.slice(); draft[nextSlot()] = c;
    const after = winProb(draft);
    const score = (v.n / g) * (0.5 + (v.w + 1) / (v.n + 2)) + 0.25 * comfort + 2 * (after - base) + 0.3 * (threat.get(c) || 0);
    const why = [];
    if (v.n) why.push(`we picked it ${v.n} times, won ${v.w}`);
    if (comfort) why.push(`roster has up to ${Math.round(Math.expm1(comfort))} games on it`);
    if (threat.has(c)) why.push('also denies one of their top picks');
    return { c, score, why, delta: after - base };
  }).sort((a, b) => b.score - a.score);
}

const nextSlot = () => { const i = B.draft.findIndex((ch) => !ch); return i < 0 ? B.draft.length : i; };

function renderBoard() {
  const next = nextSlot();
  const wp = winProb(B.draft);
  const sideTeam = (side) => (side === B.side ? B.us : B.them);
  const col = (side) => `<div class="side ${side}"><h3>${esc(teamName(sideTeam(side)))} <span class="muted">${side}</span></h3><div class="slots">${M.order.map((_, i) => i).filter((i) => slotInfo(i).side === side).map((i) => {
    const s = slotInfo(i); const ch = B.draft[i];
    let delta = '';
    if (ch && s.type === 'pick') { const d = winProb(B.draft.slice(0, i + 1)) - winProb(B.draft.slice(0, i)); delta = `<span class="delta ${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)}</span>`; }
    return `<div class="slot ${s.type} ${i === next ? 'next' : ''}"><span><span class="tag">${s.seq}. ${s.type}</span> <b>${esc(ch || '')}</b></span>${delta}</div>`;
  }).join('')}</div></div>`;
  $('#board').innerHTML = col('blue') + col('red');
  $('#winbar').innerHTML = `<div class="muted" style="font-size:12px;margin-bottom:6px">Model win chance for ${esc(teamName(B.us))} (team strength + draft so far). Numbers next to picks: change in our chance, in points.</div>
    <div class="wb"><div class="b" style="width:${(B.side === 'blue' ? wp : 1 - wp) * 100}%">${esc(teamName(sideTeam('blue')))} ${pct(B.side === 'blue' ? wp : 1 - wp)}</div><div class="r">${pct(B.side === 'blue' ? 1 - wp : wp)} ${esc(teamName(sideTeam('red')))}</div></div>
    <div class="muted" style="font-size:12px;margin-top:6px">Tested on 336 later games it never saw: right ${pct(M.winModel.evaluation.model.accuracy)} of the time. Draft choices barely move it; see "How sure are we?".</div>`;

  let advice = '';
  if (next >= 20) {
    advice = `<div class="card"><h3>Draft complete</h3><div class="sub">Final model chance for ${esc(teamName(B.us))}: ${pct(wp)}.</div></div>`;
  } else {
    const s = slotInfo(next); const ours = s.side === B.side;
    let list; let title; let sub;
    if (ours && s.type === 'ban') { list = threatList(B.them, B.game); title = `Your ban (${s.seq})`; sub = `Their most valuable champions still open, from ${profile(B.them).games} games in the window${B.game >= 3 ? ', weighted toward what they play in Game 3+' : ''}.`; }
    else if (ours) { list = ourPicks(); title = `Your pick (${s.seq})`; sub = 'Our comfort, roster experience, change in win chance, and denial value.'; }
    else if (s.type === 'ban') { list = banHabit(B.them); title = `Their ban (${s.seq}): what to expect`; sub = 'Their ban habits among champions still open.'; }
    else { list = threatList(B.them, B.game); title = `Their pick (${s.seq}): what to expect`; sub = 'Their likeliest picks still open.'; }
    advice = `<div class="card"><h3>${title}</h3><div class="sub">${sub} Click one to put it in the draft.</div>${list.slice(0, 8).map((x) => `<div class="rec" data-c="${esc(x.c)}"><b>${esc(x.c)}</b><small>${esc(x.why.join('; ') || 'little history')}</small>${x.delta !== undefined ? `<small class="${x.delta >= 0 ? 'up' : 'down'}">${x.delta >= 0 ? '+' : ''}${(x.delta * 100).toFixed(1)} pts</small>` : ''}</div>`).join('')}</div>`;
  }
  const them = profile(B.them);
  const pools = Object.entries(them.players).filter(([pl]) => them.roster.has(pl)).sort((a, b) => b[1].games - a[1].games).map(([pl, v]) => {
    const champs = Object.entries(v.champs).sort((a, b) => b[1].n - a[1].n).slice(0, 8);
    const left = champs.filter(([c]) => !unavailable(c)).length;
    return `<div class="player"><b>${esc(pl)}</b> <span class="muted">${left} of top ${champs.length} still open</span><br>${champs.map(([c, x]) => `<span class="chip ${unavailable(c) ? 'gone' : ''}">${esc(c)} <em>${x.n}</em></span>`).join('')}</div>`;
  }).join('');
  advice += `<div class="card"><h3>${esc(teamName(B.them))} pools under Fearless</h3><div class="sub">Struck through = used earlier in the series or already in this draft.</div>${pools}</div>`;
  $('#advice').innerHTML = advice;
  document.querySelectorAll('#advice .rec').forEach((el) => el.addEventListener('click', () => add(el.dataset.c)));
  $('#used').innerHTML = [...B.used].sort().map((c) => `<span class="chip" data-c="${esc(c)}" style="cursor:pointer">${esc(c)} <em>x</em></span>`).join('') || '<span class="muted">Game 1: nothing used yet.</span>';
  document.querySelectorAll('#used .chip').forEach((el) => el.addEventListener('click', () => { B.used.delete(el.dataset.c); renderBoard(); }));
  renderPool();
  syncHash();
}
function renderPool() {
  const q = $('#search').value.trim().toLowerCase();
  $('#pool').innerHTML = CHAMPS.filter((c) => !q || c.toLowerCase().includes(q)).map((c) => `<div class="tile ${B.draft.includes(c) ? 'off' : ''} ${B.used.has(c) ? 'used' : ''}" data-c="${esc(c)}">${esc(c)}<small>form ${pct(M.winModel.champForm[c] ?? 0.5)}</small></div>`).join('');
  document.querySelectorAll('#pool .tile').forEach((el) => el.addEventListener('click', (e) => {
    const c = el.dataset.c;
    if (e.shiftKey || B.used.has(c)) { B.used.has(c) ? B.used.delete(c) : B.used.add(c); renderBoard(); return; }
    add(c);
  }));
}
function add(c) {
  const next = nextSlot();
  if (unavailable(c) || next >= 20) return;
  B.draft[next] = c; renderBoard();
}

function replaySeries(id) {
  const s = M.series.find((x) => x.id === id); if (!s) return;
  const games = s.games.filter((x) => !S.since || x.date >= S.since);
  const g = games.find((x) => x.n === Number(B.game)) || games[0]; if (!g) return;
  B.game = g.n; $('#boardGame').value = String(g.n);
  B.them = Object.keys(g.teams).find((t) => t !== B.us);
  $('#boardThem').value = B.them;
  B.side = g.side[B.us]; $('#boardSide').value = B.side;
  B.used = new Set(s.games.filter((x) => x.n < g.n).flatMap((x) => x.actions.filter((a) => a.type === 'pick').map((a) => a.champ)));
  B.draft = g.actions.map((a) => a.champ);
  renderBoard();
}
function fillReplays() {
  const list = M.series.map((s) => ({ ...s, games: s.games.filter((g) => g.teams[B.us] && (!S.since || g.date >= S.since)) })).filter((s) => s.games.length).reverse();
  if (B.replay && !list.some((s) => s.id === B.replay)) { B.replay = ''; B.draft = []; B.used.clear(); }
  $('#boardReplay').innerHTML = '<option value="">(none)</option>' + list.map((s) => {
    const g = s.games[0]; const opp = Object.keys(g.teams).find((t) => t !== B.us);
    return `<option value="${esc(s.id)}">${g.date} vs ${esc(teamName(opp))} (${s.games.length} games)</option>`;
  }).join('');
  $('#boardReplay').value = B.replay;
}

// ---------- series planner ----------
const gameBucket = (n) => n === 1 ? 'G1' : n === 2 ? 'G2' : 'G3+';

function plannerRunway(id) {
  const p = profile(id); const gs = gamesOf(id);
  return Object.entries(p.players).filter(([pl]) => p.roster.has(pl)).map(([pl, v]) => {
    const comfort = new Set(Object.entries(v.champs).filter(([, x]) => x.n >= 2).map(([ch]) => ch));
    const played = gs.filter((g) => g.actions.some((a) => a.team === id && a.type === 'pick' && a.player === pl));
    const bans = played.reduce((sum, g) => sum + g.actions.filter((a) => a.team !== id && a.type === 'ban' && comfort.has(a.champ)).length, 0);
    const expectedBans = played.length ? Math.max(0, bans / played.length) : 0;
    return { player: pl, games: played.length, comfort: comfort.size, bans, expectedBans, outGame: Math.max(1, Math.floor(comfort.size - expectedBans) + 1), targetedOut: Math.max(1, Math.floor(comfort.size - TARGET_BANS) + 1) };
  }).sort((a, b) => a.outGame - b.outGame || a.player.localeCompare(b.player));
}

function plannerForecast(id, length) {
  const p = profile(id); const players = [...p.roster].filter((pl) => p.players[pl]);
  const buckets = {};
  for (const g of gamesOf(id)) {
    const bucket = (buckets[gameBucket(g.n)] ??= {});
    for (const a of g.actions) {
      if (a.team !== id || a.type !== 'pick' || !players.includes(a.player)) continue;
      const player = (bucket[a.player] ??= { games: 0, picks: {} });
      player.games += 1;
      player.picks[a.champ] = (player.picks[a.champ] || 0) + 1;
    }
  }
  const forecasts = {}; const burned = { 1: new Set() };
  for (let n = 1; n < length; n++) {
    const bucket = buckets[gameBucket(n)] || {}; const candidates = [];
    for (const pl of players) {
      const sample = bucket[pl]; if (!sample || sample.games < 2) continue;
      for (const [champ, count] of Object.entries(sample.picks)) candidates.push({ player: pl, champ, count, games: sample.games });
    }
    candidates.sort((a, b) => b.count / b.games - a.count / a.games || b.count - a.count || a.player.localeCompare(b.player) || a.champ.localeCompare(b.champ));
    const used = new Set(burned[n]); const picks = {};
    for (const c of candidates) {
      if (picks[c.player] || used.has(c.champ)) continue;
      picks[c.player] = c; used.add(c.champ);
    }
    forecasts[n] = picks; burned[n + 1] = used;
  }
  return { players, buckets, forecasts, burned };
}

function targetedRunwayLine(r, length) {
  return `If targeted with ${TARGET_BANS} bans every game: out by Game ${r.targetedOut}${r.targetedOut <= length ? ' (inside this series: a ban target)' : ''}`;
}

function plannerBanPlan(opponent, forecast, length) {
  return Array.from({ length }, (_, i) => {
    const n = i + 1; const key = gameBucket(n); const bucket = opponent.buckets[key];
    if (!bucket || bucket.games < 2) return `<div><h4>Game ${n}</h4><p class="muted">Not enough games in ${key} (team games: ${bucket?.games || 0}).</p></div>`;
    const bans = topCount(bucket.picks).filter(([ch]) => !forecast.burned[n].has(ch)).slice(0, 3);
    return `<div><h4>Game ${n} <span class="muted">(${bucket.games} ${key} games)</span></h4>${bans.length ? bans.map(([ch, count]) => `<div class="planBan"><b>${esc(ch)}</b><br><span class="muted">Picked in ${count} of ${bucket.games} ${key} games (${pct(count / bucket.games)}); not forecast burned.</span></div>`).join('') : '<p class="muted">Not enough available picks to suggest bans.</p>'}${bans.length && bans.length < 3 ? '<p class="muted">Not enough available picks for three suggestions.</p>' : ''}</div>`;
  }).join('');
}

function renderPlanner() {
  const us = $('#plannerUs').value; const them = $('#plannerThem').value;
  const length = Number($('#plannerLength').value); const opponent = profile(them);
  const forecast = plannerForecast(them, length);
  const runway = (id) => {
    const rows = plannerRunway(id);
    return `<div><h4>${esc(teamName(id))}</h4>${rows.length ? rows.map((r) => r.games < 2 ? `<div class="player"><b>${esc(r.player)}</b> Not enough games (${r.games} player game).</div>` : `<div class="player ${r.outGame <= length ? 'runwayWarn' : ''}"><b>${esc(r.player)}</b> ${r.comfort} comfort champions in ${r.games} player games; out by Game ${r.outGame} ${r.outGame <= length ? '<strong>(short runway)</strong>' : ''}<br><span class="muted">${r.bans} comfort-champion bans in ${r.games} player games = ${r.expectedBans.toFixed(2)} expected bans per game<br><span class="${r.targetedOut <= length ? 'targetHit' : 'muted'}">${targetedRunwayLine(r, length)}</span></span></div>`).join('') : '<p class="muted">Not enough games to identify a roster.</p>'}</div>`;
  };
  const burned = forecast.players.map((pl) => {
    const selections = [1, 2].map((n) => {
      const pick = forecast.forecasts[n]?.[pl]; const sample = forecast.buckets[gameBucket(n)]?.[pl];
      if (!sample || sample.games < 2) return `<div>Game ${n}: not enough games for a forecast (player games: ${sample?.games || 0}).</div>`;
      if (!pick) return `<div>Game ${n}: no available forecast (${sample.games} player games).</div>`;
      const shares = [1, 2].map((k) => {
        const b = forecast.buckets[gameBucket(k)]?.[pl]; const count = b?.picks[pick.champ] || 0;
        return b ? `G${k}: ${count}/${b.games} (${pct(count / b.games)})` : `G${k}: not enough games`;
      });
      return `<div>Game ${n}: <b>${esc(pick.champ)}</b> <span class="muted">${shares.join('; ')}</span></div>`;
    }).join('');
    return `<div class="player"><b>${esc(pl)}</b>${selections}</div>`;
  }).join('') || '<p class="muted">Not enough games to identify a roster.</p>';
  const plans = plannerBanPlan(opponent, forecast, length);
  $('#planner').innerHTML = `<p class="plannerIntro">Fearless locks every picked champion for both teams in later games; bans last only one game. For runway, a comfort champion has at least two player games in this window. We subtract the average opposing bans of that player's comfort champions per player game, assuming those bans keep hitting remaining comfort picks, then use one comfort pick per game; the first game with less than one expected pick left is the out game. Shared champions can count against more than one player. The burn forecast takes each roster player's most frequent available pick in each game bucket, breaking clashes by pick share; it only forecasts opponent picks, not ours. Games 3 and later reuse the G3+ bucket. Estimates require at least two player games for runway and player forecasts, or two team games in the bucket for ban suggestions. These are estimates, not guaranteed picks. The second runway line asks a coach's question: if we spend 3 of our 5 bans on this player every game, in which game do they run out of comfort picks?</p>
    <div class="plannerCards">
      <div class="card"><h3>Pool runway</h3><div class="sub">Current rosters from each team's last five games in the window. Short runway means the player is expected to run out during this series.</div><div class="runwayTeams">${runway(us)}${runway(them)}</div></div>
      <div class="card"><h3>What they will have burned</h3><div class="sub">Projected opponent picks by Game 3, with each champion's share of that player's games in each bucket.</div>${burned}</div>
      <div class="card"><h3>Ban plan by game</h3><div class="sub">Highest opponent pick shares in the matching bucket, excluding previously forecast opponent picks. Bans do not carry over.</div><div class="planGames">${plans}</div></div>
    </div>`;
}

// ---------- printable report ----------
function renderReport(id, us) {
  const p = profile(id); const n = p.games;
  const latest = GAMES.reduce((date, g) => g.date > date ? g.date : date, '');
  const windowLabel = `${S.since ? `Since ${esc(S.since)}` : 'All games'}${latest ? ` (data through ${esc(latest)})` : ''}`;
  const table = (title, rows) => `<div><h3>${title}</h3><table><tr><th>Champion</th><th>Count</th><th>Share of ${n} games</th></tr>${rows.length ? rows.map(([ch, v]) => `<tr><td>${esc(ch)}</td><td>${v.n}</td><td>${pct(v.n / n)}</td></tr>`).join('') : '<tr><td colspan="3">No games</td></tr>'}</table></div>`;
  const buckets = [['G1', 'Game 1'], ['G2', 'Game 2'], ['G3+', 'Game 3+']].map(([key, label]) => {
    const b = p.buckets[key];
    return `<div><h3>${label} (${b?.games || 0} games)</h3>${b ? topCount(b.picks).slice(0, 5).map(([ch, count]) => `<div>${esc(ch)}: ${count} / ${b.games}</div>`).join('') || '<div>No picks</div>' : '<div>No games</div>'}</div>`;
  }).join('');
  const players = Object.entries(p.players).filter(([pl]) => p.roster.has(pl)).sort((a, b) => b[1].games - a[1].games);
  const pools = players.map(([pl, v]) => `<div><b>${esc(pl)}</b> (${v.games} player games): ${rankBy(v.champs).slice(0, 6).map(([ch, x]) => `${esc(ch)} ${x.n}`).join(', ')}</div>`).join('') || '<p>Not enough games to identify a roster.</p>';
  const runway = plannerRunway(id).map((r) => `<div><b>${esc(r.player)}</b> (${r.games} player games): ${r.games < 2 ? 'Not enough games for a runway estimate.' : `${r.comfort} comfort champions; ${targetedRunwayLine(r, 5)}.`}</div>`).join('') || '<p>Not enough games to identify a roster.</p>';
  return `<h1>${esc(teamName(id))} scouting report</h1>
    <p>${windowLabel} | ${n} games | Record ${p.wins}-${n - p.wins}${n ? ` (${pct(p.wins / n)})` : ''}</p>
    <div class="card"><h2>Key insights</h2>${n ? `<ul class="insights">${scoutInsights(id, us, p)}</ul>` : '<p>No games for this team in the chosen window.</p>'}</div>
    <div class="card reportCols">${table('Top 8 bans', rankBy(p.bans).slice(0, 8))}${table('Top 8 picks', rankBy(p.picks).slice(0, 8))}</div>
    <div class="card"><h2>Fearless shift: top 5 picks</h2><div class="reportBuckets">${buckets}</div></div>
    <div class="card"><h2>Current roster player pools (top 6 champions, games)</h2>${pools}</div>
    <div class="card"><h2>Best-of-5 ban plan: ${esc(teamName(us))} vs ${esc(teamName(id))}</h2><p>Highest opponent pick shares in each bucket, excluding forecast opponent picks; bans do not carry over.</p><div class="planGames">${plannerBanPlan(p, plannerForecast(id, 5), 5)}</div></div>
    <div class="card"><h2>Targeted-ban runway</h2><p>Comfort champions have at least two player games in this window.</p>${runway}</div>
    <footer class="reportFooter">Generated by Draft Room. Every number shows its sample size.</footer>`;
}

// ---------- method ----------
function renderMethod() {
  const e = M.winModel.evaluation;
  const k = (t, v, s) => `<div class="card"><div class="muted" style="font-size:12px">${t}</div><b style="font-size:22px">${v}</b><div class="muted" style="font-size:12px">${s}</div></div>`;
  $('#method').innerHTML = `<div class="method">
    <h2>How sure are we?</h2>
    <p>Every number in Draft Room comes with its sample size. Below is how the win model did on games it had never seen: it was fitted on games up to ${esc(e.testFrom)} and then asked to predict the ${e.testGames} games from ${esc(e.testFrom)} to ${esc(e.testTo)}, using only information available before each game.</p>
    <div class="kpis">
      ${k('Team strength + draft', pct(e.model.accuracy), `log loss ${e.model.logLoss}, Brier ${e.model.brier}`)}
      ${k('Team strength only', pct(e.teamStrengthOnly.accuracy), `log loss ${e.teamStrengthOnly.logLoss}, Brier ${e.teamStrengthOnly.brier}`)}
      ${k('Coin flip', pct(e.coinFlip.accuracy), `log loss ${e.coinFlip.logLoss}`)}
      ${k('Blue side wins', pct(e.blueWinRate), 'in the training games')}
    </div>
    <p><b>What this means for a coach:</b> in pro play, who the teams are explains most of the result. On games it never saw, adding draft features did not measurably beat team strength alone, so the win chance should never be read as a verdict. That is why Draft Room leads with scouting evidence and Fearless pool pressure, and shows the win chance as one signal among several.</p>
    <h3>Calibration on unseen games</h3>
    <table><tr><th>Predicted range</th><th>Games</th><th>Predicted average</th><th>Actual win rate</th></tr>${e.calibration.map((c) => `<tr><td>${pct(c.from)} to ${pct(c.to)}</td><td>${c.games}</td><td>${pct(c.predicted)}</td><td>${pct(c.actual)}</td></tr>`).join('')}</table>
    <h3>Data notes</h3>
    <ul>
      <li>${M.counts.series} series and ${M.counts.validGames} games with a complete 20-step draft and a valid result. Games with missing draft events or flagged invalid by the data provider are left out.</li>
      <li>In 240 games the side label is reversed: the team marked red drafts in the blue order. Draft Room takes each team's side from the draft order itself.</li>
      <li>Every series in the data is Fearless: no champion is picked twice in a series by either team. Teams have on average ${M.fearless.G3?.avgChampsAlreadyUsed ?? '?'} champions locked by Game 3 and ${M.fearless['G4-5']?.avgChampsAlreadyUsed ?? '?'} by Games 4 and 5.</li>
    </ul></div>`;
}

// ---------- wiring ----------
function currentViewState() {
  const state = { view: S.view, since: S.since };
  if (S.view === 'scout') Object.assign(state, { team: $('#scoutTeam').value, us: $('#scoutUs').value });
  if (S.view === 'planner') Object.assign(state, { us: $('#plannerUs').value, them: $('#plannerThem').value, length: Number($('#plannerLength').value) });
  if (S.view === 'board') Object.assign(state, { us: B.us, them: B.them, side: B.side, game: B.game, used: B.used, draft: B.draft, replay: B.replay, search: $('#search').value });
  return state;
}
function syncHash() {
  const hash = stateToHash(currentViewState());
  if (window.location.hash !== hash) window.history.replaceState(window.history.state, '', hash);
}
async function copyLink(feedback) {
  clearTimeout(feedback.copyTimer);
  feedback.textContent = '';
  syncHash();
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(window.location.href);
    feedback.textContent = 'Link copied';
    feedback.copyTimer = setTimeout(() => { feedback.textContent = ''; }, 2000);
  } catch (e) {
    const input = document.createElement('input');
    input.readOnly = true; input.value = window.location.href; input.setAttribute('aria-label', 'Link to copy');
    feedback.append(input); input.focus(); input.select();
  }
}
function teamOptions(sel, selected) {
  const ids = Object.keys(M.teams).sort((a, b) => teamName(a).localeCompare(teamName(b)));
  sel.innerHTML = ids.map((id) => `<option value="${id}" ${id === selected ? 'selected' : ''}>${esc(teamName(id))} (${M.teams[id].games})</option>`).join('');
}
function refresh() {
  const n = GAMES.filter((g) => !S.since || g.date >= S.since).length;
  $('#sampleNote').textContent = `${n} games in window`;
  if (S.view === 'scout') renderScout();
  if (S.view === 'board') renderBoard();
  if (S.view === 'planner') renderPlanner();
  if (S.view === 'method') renderMethod();
  syncHash();
}

async function main() {
  try { await load(); } catch (e) { document.querySelector('main').innerHTML = `<p>${esc(e.message)}</p>`; return; }
  const recent = recentSince(GAMES);
  S.since = recent; $('#since').value = recent;
  const c9 = Object.keys(M.teams).find((id) => /cloud9/i.test(teamName(id))) || Object.keys(M.teams)[0];
  const lastOpp = GAMES.filter((g) => g.teams[c9]).at(-1);
  const opp = lastOpp ? Object.keys(lastOpp.teams).find((t) => t !== c9) : Object.keys(M.teams)[1];
  teamOptions($('#scoutTeam'), opp); teamOptions($('#scoutUs'), c9);
  teamOptions($('#boardUs'), c9); teamOptions($('#boardThem'), opp);
  teamOptions($('#plannerUs'), c9); teamOptions($('#plannerThem'), opp);
  B.us = c9; B.them = opp;
  const saved = hashToState(window.location.hash, M);
  S.view = saved.view || S.view;
  if (saved.since !== undefined) S.since = saved.since;
  $('#since').value = S.since;
  if (S.view === 'scout') {
    if (saved.team) $('#scoutTeam').value = saved.team;
    if (saved.us) $('#scoutUs').value = saved.us;
  }
  if (S.view === 'planner') {
    if (saved.us) $('#plannerUs').value = saved.us;
    if (saved.them) $('#plannerThem').value = saved.them;
    if (saved.length) $('#plannerLength').value = String(saved.length);
  }
  if (S.view === 'board') {
    if (saved.us) B.us = $('#boardUs').value = saved.us;
    if (saved.them) B.them = $('#boardThem').value = saved.them;
    if (saved.side) B.side = $('#boardSide').value = saved.side;
    if (saved.game) { B.game = saved.game; $('#boardGame').value = String(saved.game); }
    if (saved.replay) B.replay = saved.replay;
    if (saved.search) $('#search').value = saved.search;
  }
  fillReplays();
  if (S.view === 'board') {
    if (saved.used) B.used = new Set(saved.used);
    if (saved.draft) B.draft = saved.draft;
  }
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === S.view));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('on', v.id === `view-${S.view}`));
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
    S.view = b.dataset.view;
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('on', v.id === `view-${S.view}`));
    refresh();
  }));
  const setSince = (date) => {
    S.since = date; $('#since').value = date; fillReplays();
    if (B.replay) replaySeries(B.replay);
    refresh();
  };
  $('#since').addEventListener('change', (e) => setSince(e.target.value));
  $('#allGames').addEventListener('click', () => setSince(''));
  $('#recentGames').addEventListener('click', () => setSince(recent));
  $('#printReport').addEventListener('click', () => { $('#printReportContent').innerHTML = renderReport($('#scoutTeam').value, $('#scoutUs').value); window.print(); });
  [['#copyScoutLink', '#scoutLinkFeedback'], ['#copyBoardLink', '#boardLinkFeedback'], ['#copyPlannerLink', '#plannerLinkFeedback']].forEach(([button, feedback]) => {
    $(button).addEventListener('click', () => copyLink($(feedback)));
  });
  $('#scoutTeam').addEventListener('change', refresh); $('#scoutUs').addEventListener('change', refresh);
  $('#plannerUs').addEventListener('change', refresh); $('#plannerThem').addEventListener('change', refresh); $('#plannerLength').addEventListener('change', refresh);
  $('#boardUs').addEventListener('change', (e) => { B.us = e.target.value; fillReplays(); renderBoard(); });
  $('#boardThem').addEventListener('change', (e) => { B.them = e.target.value; renderBoard(); });
  $('#boardSide').addEventListener('change', (e) => { B.side = e.target.value; renderBoard(); });
  $('#boardGame').addEventListener('change', (e) => { B.game = Number(e.target.value); if (B.replay) replaySeries(B.replay); else renderBoard(); });
  $('#boardReplay').addEventListener('change', (e) => { B.replay = e.target.value; if (B.replay) replaySeries(B.replay); else { B.draft = []; B.used.clear(); renderBoard(); } });
  $('#undo').addEventListener('click', () => { B.draft.pop(); while (B.draft.length && !B.draft.at(-1)) B.draft.pop(); renderBoard(); });
  $('#reset').addEventListener('click', () => { B.draft = []; renderBoard(); });
  $('#search').addEventListener('input', () => { renderPool(); syncHash(); });
  refresh();
}
main();
