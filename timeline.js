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
  const response = await fetch(path, { cache: 'no-cache' }); // check for newer data every time
  if (!response.ok) throw new Error(`Couldn't load ${path}`);
  return response;
}

async function loadEvents() {
  const rows = parseCSV(await (await get('events.csv')).text());
  // One row per service. Services caught up in the same hack share an id, and so a card.
  const events = rows.filter(e => {
    const ok = /^\d{4}-\d\d-\d\d$/.test(e.date) && dayNumber(e.date) >= 0 && /^[a-z0-9-]+$/.test(e.id);
    if (!ok) console.warn('Skipped a row in events.csv, check its date and id:', e);
    return ok;
  });
  events.forEach(e => { e.day = dayNumber(e.date); });
  events.sort((a, b) => a.day - b.day);
  const hacks = [...new Set(events.map(e => e.id))].map(id => {
    const services = events.filter(e => e.id === id);
    return { id, services, day: services[0].day, date: services[0].date };
  });
  await Promise.all(hacks.map(async h => {
    try { h.info = await (await get(`events/${h.id}/info.json`)).json(); }
    catch (error) { console.warn(error); h.info = {}; }
    h.title = h.info.title || h.services[0].service;
    h.services.forEach(e => { e.hack = h; });
  }));
  return { events, hacks };
}

function buildCard(hack) {
  const { info } = hack;
  const li = el('li');
  li.tabIndex = -1;
  const time = el('time', format(hack.day));
  time.dateTime = hack.date;
  li.append(time, el('h2', hack.title));
  if (info.summary) li.append(el('p', info.summary));
  if (hack.services.length > 1) li.append(el('p', `Services affected: ${hack.services.map(e => e.service).join(', ')}.`));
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
    img.src = `events/${hack.id}/${encodeURIComponent(info.screenshot)}`;
    img.alt = info.screenshot_alt || `Screenshot for: ${hack.title}`;
    li.append(img);
  }
  return li;
}

let audio;
let tones = [];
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
  tones.push(tone);
  tone.start(at);
  tone.stop(at + 0.65);
}

// When each of the four lanes is next free, so names queue instead of overlapping.
let lanes = [0, 0, 0, 0];

// Each name flies past with its own ping. Busy days go faster.
function announce(names) {
  const seconds = names.length > 4 ? 1.4 : 2.4;
  const now = performance.now() / 1000;
  names.forEach((name, i) => {
    const lane = lanes.indexOf(Math.min(...lanes));
    const delay = Math.max(i * 0.15, lanes[lane] - now);
    lanes[lane] = now + delay + seconds * 0.8;
    const flyer = el('p', name);
    flyer.style.setProperty('--lane', lane);
    flyer.style.setProperty('--letters', name.length);
    flyer.style.animationDuration = `${seconds}s`;
    flyer.style.animationDelay = `${delay}s`;
    flyer.onanimationend = () => flyer.remove();
    $('flyover').append(flyer);
    ping(delay);
  });
}

function hush() {
  $('flyover').replaceChildren();
  lanes = [0, 0, 0, 0];
  tones.forEach(tone => tone.stop());
  tones = [];
}

function start({ events, hacks }) {
  const last = Math.max(1, dayNumber(todayInNZ()), ...events.map(e => e.day));
  const scrub = $('scrub'), play = $('play'), feed = $('feed');
  const empty = el('li', 'Incidents appear here as the timeline reaches them.', 'empty');
  let position = 0, shownDay = -1, playing = false, previous = 0;

  scrub.max = last;
  const perDay = {};
  for (const h of hacks) h.card = buildCard(h);
  for (const e of events) {
    const stack = perDay[e.day] = (perDay[e.day] || 0) + 1;
    e.marker = el('button', '', 'marker');
    e.marker.type = 'button';
    e.marker.title = `${format(e.day)}: ${e.service}`;
    e.marker.setAttribute('aria-label', e.marker.title);
    e.marker.style.left = `${e.day / last * 100}%`;
    e.marker.style.setProperty('--h', `${stack * 9}px`);
    e.marker.onclick = () => {
      pause();
      hush();
      e.hack.card.scrollIntoView({ block: 'nearest' });
      e.hack.card.focus({ preventScroll: true });
    };
    $('markers').append(e.marker);
  }
  $('markers').style.height = `${Math.max(1, ...Object.values(perDay)) * 9 + 12}px`;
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
    const arriving = visible.filter(isNew);
    if (arriving.length) announce(arriving.map(e => e.service));
    for (const e of events) e.marker.classList.toggle('hit', e.day <= day);
    empty.remove();
    for (const h of hacks) {
      if (h.day > day) { h.card.remove(); h.card.classList.remove('new'); }
      else if (!h.card.isConnected) {
        h.card.classList.toggle('new', isNew(h));
        feed.prepend(h.card);
      }
    }
    if (!visible.length) feed.append(empty);
    shownDay = day;
    scrub.value = day;
    scrub.setAttribute('aria-valuetext', format(day));
    $('date').textContent = format(day);
    $('count').textContent = visible.length;
    $('count-label').textContent = !visible.length && events.length
      ? QUIET[Math.floor(day / events[0].day * QUIET.length)]
      : `${visible.length === 1 ? 'service' : 'services'} affected so far`;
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
    if (playing) { hush(); return pause(); }
    hush();
    wakeAudio();
    playing = true;
    play.textContent = 'Pause';
    if (position >= last || position < 1) { shownDay = -1; show(0); }
    previous = performance.now();
    requestAnimationFrame(tick);
  };
  scrub.oninput = () => { pause(); hush(); show(Number(scrub.value)); };

  show(0);
}

loadEvents().then(start).catch(error => {
  $('error').hidden = false;
  $('error').textContent = `${error.message}. If you opened this file directly, run a local web server instead (see the README).`;
});
