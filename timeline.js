// SPDX-License-Identifier: AGPL-3.0-or-later
const START = '2026-11-01';
const DAYS_PER_SECOND = 1;
// Shown in turn, spread evenly over the days before the first incident.
const QUIET = ["It's quiet...", 'Nothing to see here...', 'Still quiet...', 'Did you hear something?', 'Too quiet...'];
const DAY = 86400000;
const $ = id => document.getElementById(id);

// Dates are handled as UTC midnights so daylight saving can't shift a day.
const dayNumber = iso => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(START + 'T00:00:00Z')) / DAY);
const dateAt = day => new Date(Date.parse(START + 'T00:00:00Z') + day * DAY);
const format = (day, options = { day: 'numeric', month: 'long', year: 'numeric' }) =>
  dateAt(day).toLocaleDateString('en-NZ', { ...options, timeZone: 'UTC' });
const todayInNZ = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date());

function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!text.endsWith('\n')) text += '\n';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') {
      row.push(cell.trim()); cell = '';
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += c;
  }
  const [head, ...body] = rows;
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] || ''])));
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function get(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Couldn't load ${path}`);
  return response;
}

async function loadEvents() {
  const rows = parseCSV(await (await get('events.csv')).text());
  const events = rows.filter(e => {
    const ok = /^\d{4}-\d\d-\d\d$/.test(e.date) && dayNumber(e.date) >= 0 && /^[a-z0-9-]+$/.test(e.id);
    if (!ok) console.warn('Skipped a row in events.csv, check its date and id:', e);
    return ok;
  });
  await Promise.all(events.map(async e => {
    e.day = dayNumber(e.date);
    try { e.info = await (await get(`events/${e.id}/info.json`)).json(); }
    catch (error) { console.warn(error); e.info = {}; }
  }));
  return events.sort((a, b) => a.day - b.day);
}

function buildCard(e) {
  const { info } = e;
  const li = el('li');
  li.tabIndex = -1;
  const time = el('time', format(e.day));
  time.dateTime = e.date;
  li.append(time, el('h2', e.title));
  if (info.summary) li.append(el('p', info.summary));
  if (info.affected) li.append(el('p', `Affected: ${info.affected.join(', ')}.`));
  li.append(el('p', `AI's role: ${info.ai_role || 'not established'}`, 'meta'));
  if (!info.checked) li.append(el('p', "Not yet checked against the organisation's own statement.", 'meta'));
  const links = el('p', '', 'meta');
  for (const source of info.sources || []) {
    if (!/^https?:\/\//.test(source.url)) continue;
    const a = el('a', source.title || source.url);
    a.href = source.url;
    links.append(a);
  }
  if (links.childElementCount) li.append(links);
  if (info.screenshot) {
    const img = el('img');
    img.src = `events/${e.id}/${encodeURIComponent(info.screenshot)}`;
    img.alt = info.screenshot_alt || `Screenshot for: ${e.title}`;
    li.append(img);
  }
  return li;
}

let audio;
// Browsers only allow sound after a click, so Play calls this first.
function wakeAudio() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!audio && Context) audio = new Context();
  if (audio && audio.state === 'suspended') audio.resume();
}

function ping(delay) {
  if (!audio) return;
  const at = audio.currentTime + delay;
  const tone = audio.createOscillator(), volume = audio.createGain();
  tone.type = 'sine';
  tone.frequency.setValueAtTime(1320, at);
  tone.frequency.exponentialRampToValueAtTime(880, at + 0.5);
  volume.gain.setValueAtTime(0.0001, at);
  volume.gain.exponentialRampToValueAtTime(0.2, at + 0.01);
  volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
  tone.connect(volume).connect(audio.destination);
  tone.start(at);
  tone.stop(at + 0.65);
}

// When each of the four lanes is next free, so names queue instead of overlapping.
let lanes = [0, 0, 0, 0];

function flyPast(names, delay) {
  const seconds = names.length > 4 ? 1.4 : 2.4;
  const now = performance.now() / 1000;
  names.forEach((name, i) => {
    const lane = lanes.indexOf(Math.min(...lanes));
    const at = Math.max(now + delay + i * 0.15, lanes[lane]);
    lanes[lane] = at + seconds * 0.8;
    const flyer = el('p', name);
    flyer.style.setProperty('--lane', lane);
    flyer.style.setProperty('--letters', name.length);
    flyer.style.animationDuration = `${seconds}s`;
    flyer.style.animationDelay = `${at - now}s`;
    flyer.onanimationend = () => flyer.remove();
    $('flyover').append(flyer);
  });
}

function stopFlying() {
  $('flyover').replaceChildren();
  lanes = [0, 0, 0, 0];
}

function start(events) {
  const last = Math.max(1, dayNumber(todayInNZ()), ...events.map(e => e.day));
  const scrub = $('scrub'), play = $('play'), feed = $('feed');
  const empty = el('li', 'No incidents listed yet.', 'empty');
  let position = last, shownDay = -1, playing = false, previous = 0;

  scrub.max = last;
  const perDay = {};
  for (const e of events) {
    e.card = buildCard(e);
    const stack = perDay[e.day] = (perDay[e.day] || 0) + 1;
    e.marker = el('button', '', 'marker');
    e.marker.type = 'button';
    e.marker.title = `${format(e.day)}: ${e.title}`;
    e.marker.setAttribute('aria-label', e.marker.title);
    e.marker.style.left = `${e.day / last * 100}%`;
    e.marker.style.setProperty('--h', `${Math.min(stack * 16 - 4, 56)}px`);
    e.marker.onclick = () => {
      pause();
      stopFlying();
      e.card.scrollIntoView({ block: 'nearest' });
      e.card.focus({ preventScroll: true });
    };
    $('markers').append(e.marker);
  }
  for (let day = 0; day <= last; day++) {
    const isMonthStart = dateAt(day).getUTCDate() === 1 && day / last > 0.2 && day / last < 0.94;
    if (day && !isMonthStart) continue;
    const label = el('span', format(day, day ? { month: 'short' } : { day: 'numeric', month: 'short' }));
    label.style.left = `${day / last * 100}%`;
    $('months').append(label);
  }

  function show(at) {
    position = at;
    const day = Math.floor(at);
    scrub.style.setProperty('--p', `${day / last * 100}%`);
    if (day === shownDay) return;
    const isNew = e => playing && e.day > shownDay;
    const visible = events.filter(e => e.day <= day);
    // Incidents on the same day arrive one after another.
    events.filter(e => isNew(e) && e.day <= day).forEach((e, i) => {
      ping(i * 0.15);
      flyPast(e.info.affected || [e.info.organisation || e.title], i * 0.15);
    });
    for (const e of events) {
      e.marker.classList.toggle('hit', e.day <= day);
      if (e.day > day) { e.card.remove(); e.card.classList.remove('new'); }
    }
    empty.remove();
    for (const e of visible) {
      if (e.card.isConnected) continue;
      e.card.classList.toggle('new', isNew(e));
      const older = events.slice(0, events.indexOf(e)).reverse().find(o => o.card.isConnected);
      feed.insertBefore(e.card, older ? older.card : null);
    }
    if (!visible.length) feed.append(empty);
    shownDay = day;
    scrub.value = day;
    scrub.setAttribute('aria-valuetext', format(day));
    $('date').textContent = format(day);
    $('count').textContent = visible.length;
    $('count-label').textContent = !visible.length && events.length
      ? QUIET[Math.floor(day / events[0].day * QUIET.length)]
      : `${visible.length === 1 ? 'incident' : 'incidents'} so far`;
  }

  function pause() { playing = false; play.textContent = 'Play'; }

  function tick(now) {
    if (!playing) return;
    // Cap the step so a background tab doesn't jump ahead when you return.
    // The first frame's timestamp can be earlier than the click, so never go below zero.
    const elapsed = Math.max(0, Math.min(now - previous, 250)) / 1000;
    previous = now;
    show(Math.min(last, position + elapsed * DAYS_PER_SECOND));
    if (position >= last) pause();
    else requestAnimationFrame(tick);
  }

  play.onclick = () => {
    if (playing) { stopFlying(); return pause(); }
    stopFlying();
    wakeAudio();
    playing = true;
    play.textContent = 'Pause';
    if (position >= last) { shownDay = -1; show(0); }
    previous = performance.now();
    requestAnimationFrame(tick);
  };
  scrub.oninput = () => { pause(); stopFlying(); show(Number(scrub.value)); };

  show(last);
}

loadEvents().then(start).catch(error => {
  $('error').hidden = false;
  $('error').textContent = `${error.message}. If you opened this file directly, run a local web server instead (see the README).`;
});
