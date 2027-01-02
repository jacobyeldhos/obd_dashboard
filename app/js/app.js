import { analyse, headline, isRunning, judge, LEVELS, mechanicSummary, SYMPTOMS, timeline } from './analysis.js';
import { lineChart } from './chart.js';
import { parseCsv, toCsv } from './csv.js';
import { DEMO_CARS, DemoTransport } from './demo.js';
import { h } from './dom.js';
import { Elm } from './elm.js';
import { SIGNALS, withUnit } from './signals.js';
import * as store from './store.js';
import { BleTransport, BridgeTransport, WebSerialTransport } from './transports.js';

const TABS = { checkup: 'Check-up', live: 'Live', history: 'History', car: 'My car' };
const KINDS = { checkup: 'Check-up', drive: 'Recorded drive', import: 'Imported file' };
const LIVE_WINDOW = 120000;
const SECONDS = { idle: 30, hold: 15 };

const state = {
  tab: 'checkup',
  link: null, // { elm, transport, name, demo }
  connecting: false,
  message: null,
  bridges: [],
  latest: {},
  recent: [],
  symptoms: new Set(store.loadSymptoms().filter((id) => id in SYMPTOMS)),
  checkup: null, // { step, rows, vehicle, measuring, until }
  drive: null, // the scan being recorded
  open: null, // the scan on screen
  openFrom: null,
  scans: [],
  profile: store.loadProfile(),
};

// The backup Bluetooth link needs serve.py, so it only exists when the page comes from this computer.
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
const view = document.getElementById('view');
const button = (label, onclick, kind = '', props = {}) => h('button', { type: 'button', class: kind, onclick, ...props }, label);
const pill = (level, text = LEVELS[level].label) => h('span', { class: `pill ${level}` },
  h('span', { class: 'mark', 'aria-hidden': 'true' }, LEVELS[level].icon), text);
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const day = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const fileDate = (ms) => {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString();
  return `${d.slice(0, 10)}-${d.slice(11, 16).replace(':', '')}`;
};
const download = (content, name, type) => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
const notify = (text, tone = 'error') => { state.message = text && { text, tone }; render(); };

/* ---------- connection ---------- */

async function connect(name, makeTransport, demo = false) {
  if (state.connecting) return;
  state.connecting = true;
  notify(null);
  let transport;
  try {
    transport = await makeTransport();
    const elm = new Elm(transport);
    await elm.start();
    if (demo !== Boolean(state.checkup?.demo)) state.checkup = null;
    state.link = { elm, transport, name, demo };
    state.recent = [];
    state.latest = {};
    poll(state.link);
  } catch (error) {
    await transport?.close().catch(() => {});
    // Closing the browser's device list is a choice, not a fault.
    if (error.name !== 'NotFoundError') state.message = { text: error.message, tone: 'error' };
  } finally {
    state.connecting = false;
    render();
  }
}

async function disconnect(message) {
  const { link } = state;
  if (!link) return;
  state.link = null;
  if (state.checkup) state.checkup.measuring = null;
  await finishDrive();
  state.message = message ? { text: message, tone: 'error' } : null;
  render();
  await link.elm.close().catch(() => {});
}

// One loop reads the car for every screen, so screens never compete for the scanner.
async function poll(link) {
  let pass = 0;
  let unanswered = 0;
  while (state.link === link) {
    try {
      if (link.busy) { await new Promise((resolve) => setTimeout(resolve, 100)); continue; }
      const row = await link.elm.readRow(state.latest, pass++);
      if (state.link !== link) return;
      unanswered = row.rpm === undefined ? unanswered + 1 : 0;
      link.quiet = unanswered >= 4;
      state.latest = row;
      state.recent.push(row);
      while (row.t - state.recent[0].t > LIVE_WINDOW) state.recent.shift();
      if (state.checkup?.measuring) state.checkup.rows.push(row);
      if (state.drive) {
        state.drive.rows.push(row);
        // Saved as it goes, so a flat laptop battery does not lose the drive.
        if (!link.demo && state.drive.rows.length % 40 === 0) await store.saveScan(state.drive);
      }
      refresh();
    } catch (error) {
      if (state.link === link) await disconnect(error.message);
      return;
    }
  }
}

async function readVehicle() {
  const { link } = state;
  link.busy = true;
  try { return await link.elm.readVehicle(); } finally { link.busy = false; }
}

const newScan = (kind, rows, vehicle, extra = {}) => ({
  id: crypto.randomUUID(), kind, createdAt: Date.now(), rows, vehicle,
  symptoms: [...state.symptoms], odometer: state.profile.odometer ?? '', demo: Boolean(state.link?.demo), ...extra,
});

async function keep(scan) {
  if (scan.demo) return;
  await store.saveScan(scan);
  state.scans = await store.listScans();
}

/* ---------- check-up ---------- */

function startCheckup() {
  state.checkup = { step: 'codes', rows: [], vehicle: null, measuring: null, demo: state.link.demo };
  state.link.transport.setPhase?.('off');
  state.open = null;
  render();
}

async function checkupCodes() {
  const { checkup } = state;
  checkup.measuring = { label: 'Reading fault codes…' };
  render();
  try {
    checkup.vehicle = await readVehicle();
    // A few more seconds so the battery can be measured with the engine off.
    await new Promise((resolve) => setTimeout(resolve, state.link?.demo ? 1000 : 5000));
  } catch (error) { await disconnect(error.message); return; }
  if (!state.link || state.checkup !== checkup) return;
  checkup.measuring = null;
  goToStep('idle');
}

function goToStep(step) {
  state.checkup.step = step;
  state.link?.transport.setPhase?.(step);
  render();
}

async function checkupMeasure(step) {
  const { checkup, link } = state;
  const length = (link.demo ? 5 : SECONDS[step]) * 1000;
  checkup.measuring = { label: step === 'idle' ? 'Measuring at rest…' : 'Measuring. Keep holding…', start: Date.now(), length };
  render();
  await new Promise((resolve) => setTimeout(resolve, length));
  if (state.link !== link || state.checkup !== checkup) return;
  checkup.measuring = null;
  if (step === 'idle') goToStep('hold'); else await finishCheckup();
}

async function finishCheckup() {
  const { rows, vehicle } = state.checkup;
  const scan = newScan('checkup', rows, vehicle);
  state.checkup = null;
  state.link?.transport.setPhase?.('idle');
  await keep(scan);
  openScan(scan, 'checkup');
}

const STEPS = {
  codes: {
    title: 'Key on, engine off',
    text: 'Turn the key to ON so the dashboard lights come on, but do not start the engine. This reads stored faults and the battery.',
  },
  idle: {
    title: 'Start the engine and let it warm up',
    text: 'Handbrake on, gear in neutral or Park, A/C and lights off. Wait for the coolant to pass 75 °C, about 5 to 15 minutes. Do this outdoors, never in a closed garage. Do not touch the accelerator while measuring.',
  },
  hold: {
    title: 'Hold the engine at about 2,500 rpm',
    text: 'Still parked, press the accelerator gently until the engine speed below shows about 2,500. Hold it steady, then press the button. This helps to tell an air leak from a fuel problem.',
  },
};

function checkupStep() {
  const { checkup, link } = state;
  const { step, measuring } = checkup;
  const names = Object.keys(STEPS);
  const live = h('div', { class: 'readouts', id: 'readouts' });
  const actions = h('div', { class: 'actions' });
  if (!link) {
    actions.append(h('p', {}, 'The scanner is disconnected. Connect again below to carry on from this step.'));
  } else if (measuring) {
    actions.append(h('p', { class: 'measuring', role: 'status' }, measuring.label), h('progress', { id: 'progress', max: 1, 'aria-label': 'Progress' }));
  } else if (step === 'codes') {
    actions.append(button('Read fault codes', checkupCodes, 'primary'));
  } else if (step === 'idle') {
    actions.append(button(`Measure for ${SECONDS.idle} seconds`, () => checkupMeasure('idle'), 'primary', { id: 'measure' }),
      button('Finish without the engine', finishCheckup));
  } else {
    actions.append(button(`Measure for ${SECONDS.hold} seconds`, () => checkupMeasure('hold'), 'primary', { id: 'measure' }),
      button('Skip this step', finishCheckup));
  }
  queueMicrotask(refresh);
  return h('section', { class: 'card step' },
    h('p', { class: 'muted' }, `Step ${names.indexOf(step) + 1} of ${names.length}`),
    h('h2', {}, STEPS[step].title), h('p', { class: 'lead' }, STEPS[step].text),
    link && live, actions, h('p', { class: 'hint', id: 'hint', role: 'status' }),
    !measuring && button('Cancel check-up', () => { state.checkup = null; render(); }, 'quiet'));
}

function refreshStep() {
  const live = document.getElementById('readouts');
  if (!live || !state.checkup) return;
  const { step, measuring } = state.checkup;
  const row = state.latest;
  const keys = { codes: ['voltage'], idle: ['rpm', 'coolant', 'voltage'], hold: ['rpm', 'coolant'] }[step];
  live.replaceChildren(...keys.map((key) => h('div', {}, h('span', { class: 'muted' }, SIGNALS[key].name), h('strong', {}, withUnit(key, row[key])))));
  const progress = document.getElementById('progress');
  if (progress && measuring?.start) progress.value = Math.min(1, (Date.now() - measuring.start) / measuring.length);
  const measure = document.getElementById('measure');
  const running = isRunning(row);
  if (measure) measure.disabled = !running;
  let hint = '';
  if (state.link?.quiet) hint = 'The car has stopped answering. Check that the key is ON.';
  else if (row.coolant >= 110) hint = 'The engine is overheating. Switch it off now and let it cool.';
  else if (step !== 'codes' && !running) hint = 'Waiting for the engine to start.';
  else if (step === 'idle' && row.coolant < 75) hint = 'Still warming up. You can measure now, but fuel and engine speed cannot be judged until it is warm.';
  else if (step === 'hold' && (row.rpm < 1800 || row.rpm > 3200)) hint = row.rpm < 1800 ? 'Press a little more.' : 'Ease off a little.';
  const box = document.getElementById('hint');
  if (box.textContent !== hint) box.textContent = hint;
}

const symptomPicker = () => h('fieldset', { class: 'symptoms' },
  h('legend', {}, 'Have you noticed anything? (optional)'),
  Object.entries(SYMPTOMS).map(([id, { name }]) => h('label', {},
    h('input', { type: 'checkbox', checked: state.symptoms.has(id),
      onchange: (event) => {
        if (event.target.checked) state.symptoms.add(id); else state.symptoms.delete(id);
        store.saveSymptoms([...state.symptoms]);
      } }), h('span', {}, name))));

function connectCard() {
  const linux = isLocal && /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
  const demo = h('select', { 'aria-label': 'Simulated car' }, Object.entries(DEMO_CARS).map(([id, car]) => h('option', { value: id }, car.name)));
  return h('section', { class: 'card' },
    h('h2', {}, 'Connect your scanner'),
    h('ol', { class: 'steps' },
      h('li', {}, 'Push the scanner into the OBD socket, usually under the dashboard near the steering wheel.'),
      h('li', {}, 'Turn the key to ON.'),
      h('li', {}, 'The first time only: open this device\'s Bluetooth settings and pair the scanner. It is usually called OBDII. The PIN is normally 1234 or 0000. It is normal if it then shows as not connected.'),
      h('li', {}, 'Press Connect on this page and choose the scanner from the list. Allow nearby devices if asked.')),
    h('div', { class: 'actions' },
      WebSerialTransport.available
        ? button(state.connecting ? 'Connecting…' : 'Connect', () => connect('Scanner', () => WebSerialTransport.connect()), 'primary', { disabled: state.connecting })
        : !BleTransport.available && h('p', {}, 'This browser cannot reach the scanner. Open this page in an up-to-date Chrome or Edge, on a laptop or an Android phone.')),
    state.connecting && h('p', { class: 'muted', role: 'status' }, 'This can take up to 30 seconds while the scanner works out how to talk to your car.'),
    BleTransport.available && h('details', { open: !WebSerialTransport.available }, h('summary', {}, 'Scanner not in the list? Try Low Energy'),
      h('p', {}, 'Some scanners use Bluetooth Low Energy, which needs no pairing. The list shows every device nearby, so pick the one called OBDII or similar.'),
      h('div', { class: 'actions' }, button('Connect with Low Energy', () => connect('Scanner', () => BleTransport.connect()), '', { disabled: state.connecting }))),
    linux && h('details', {}, h('summary', {}, 'Connect fails? Use this laptop\'s own Bluetooth link'),
      h('p', {}, 'Pair the scanner first, then pick it here.'),
      state.bridges.length
        ? h('div', { class: 'actions' }, state.bridges.map((d) => button(d.name, () => connect(d.name, () => BridgeTransport.connect(d.address)), '', { disabled: state.connecting })))
        : h('p', { class: 'muted' }, 'No paired Bluetooth devices found.'),
      button('Look again', findBridges, 'quiet')),
    h('div', { class: 'demo' }, h('p', {}, 'Not at the car? Practise with a simulated one.'),
      h('div', { class: 'actions' }, demo,
        button('Use simulated car', () => connect('Simulated car', async () => new DemoTransport(demo.value), true), '', { disabled: state.connecting }))));
}

async function findBridges() {
  state.bridges = await BridgeTransport.devices();
  render();
}

function checkupView() {
  if (state.open) return scanView(state.open);
  if (state.checkup) return [checkupStep(), !state.link && connectCard()];
  if (!state.link) return [h('p', { class: 'intro' }, 'Connect the scanner and run a check-up. You get a plain verdict, what it means, and what to tell a mechanic.'), connectCard()];
  return h('section', { class: 'card step' },
    h('h2', {}, 'Run a check-up'),
    h('p', { class: 'lead' }, 'Three short steps with the car parked. Measuring takes about 2 minutes, plus the time the engine needs to warm up.'),
    symptomPicker(), h('div', { class: 'actions' }, button('Start check-up', startCheckup, 'primary')));
}

/* ---------- results ---------- */

function openScan(scan, from) {
  state.open = scan;
  state.openFrom = from;
  state.tab = from;
  render();
  scrollTo(0, 0);
}

const findingCard = (f) => h('article', { class: 'card finding' },
  h('div', { class: 'finding-head' }, pill(f.level), f.code && h('code', {}, f.code), f.possible && h('span', { class: 'muted' }, 'not confirmed')),
  h('h3', {}, f.title), h('p', {}, f.meaning),
  f.action && h('p', {}, h('strong', {}, 'What to do: '), f.action),
  h('p', { class: 'muted' }, f.evidence));

function symptomSection(scan, findings) {
  if (!scan.symptoms?.length) return null;
  return h('section', {}, h('h2', {}, 'What you noticed'), h('div', { class: 'grid two' }, scan.symptoms.map((id) => {
    const related = findings.filter((f) => LEVELS[f.level].rank >= 2 && f.symptoms.includes(id));
    return h('article', { class: 'card' }, h('h3', {}, SYMPTOMS[id].name),
      related.length
        ? [h('p', {}, 'This scan found a possible cause:'), h('ul', {}, related.map((f) => h('li', {}, f.code ? `${f.title} (${f.code})` : f.title)))]
        : h('p', {}, 'Nothing in this scan explains it.'),
      h('p', { class: 'muted' }, SYMPTOMS[id].hidden));
  })));
}

function timelineSection(scan) {
  const history = timeline(scan, state.profile);
  if (!history) return null;
  return h('section', {}, h('h2', {}, 'When did this start?'), h('article', { class: 'card finding' },
    history.facts.length > 0 && h('dl', { class: 'facts' }, history.facts.map(([name, value]) => [h('dt', {}, name), h('dd', {}, value)])),
    history.warning && h('p', {}, history.warning),
    history.known
      ? h('p', {}, 'Compare this with how much you have driven since your last service. If the fault is older, the service did not cause it. If it began right after, the service may well have caused it.')
      : h('p', {}, 'This car does not report how long the light has been on.'),
    h('p', {}, 'A scan cannot show whether something was done on purpose. A plug left loose after a service is a common, honest mistake. Before anyone touches the car, take photos of the sensor plug and keep this result with your bill.'),
    !state.profile.serviceDate && h('p', { class: 'muted' }, 'Add your last service date under My car to include it here and in the mechanic summary.')));
}

function readingsSection(rows) {
  const keys = Object.keys(SIGNALS).filter((key) => !SIGNALS[key].hidden && rows.some((row) => row[key] !== undefined));
  if (!keys.length) return null;
  const start = rows[0].t;
  // Long drives are thinned for drawing only. The table and the export use every reading.
  const every = Math.ceil(rows.length / 400);
  const drawn = rows.flatMap((row, i) => {
    // Nothing was measured between two steps of a check-up, so the line breaks there.
    const gap = i > 0 && row.t - rows[i - 1].t > 6000;
    return [...(gap ? [{ t: row.t }] : []), ...(gap || i % every === 0 ? [row] : [])];
  });
  return h('details', { class: 'readings' }, h('summary', {}, 'All readings and charts'),
    h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Reading', 'Lowest', 'Middle', 'Highest'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, keys.map((key) => {
        const sorted = rows.map((row) => row[key]).filter((v) => v !== undefined).sort((a, b) => a - b);
        return h('tr', {}, h('th', { scope: 'row' }, SIGNALS[key].name),
          [sorted[0], sorted[sorted.length >> 1], sorted.at(-1)].map((v) => h('td', { class: 'num' }, withUnit(key, v))));
      })))),
    h('div', { class: 'grid two' }, keys.map((key) => h('article', { class: 'card' }, h('h3', {}, chartTitle(key)), h('p', { class: 'muted' }, SIGNALS[key].plain),
      lineChart({ points: drawn.map((row) => ({ x: row.t - start, y: row[key] })), ...chartOptions(key) })))));
}

const chartTitle = (key) => (SIGNALS[key].unit ? `${SIGNALS[key].name} (${SIGNALS[key].unit})` : SIGNALS[key].name);
const SPANS = { rpm: 400, coolant: 20, voltage: 2, stft: 10, ltft: 10, speed: 20, lambda: 0.2, o2Up: 0.8, o2Down: 0.8 };
const chartOptions = (key) => ({
  label: SIGNALS[key].name, format: (v) => withUnit(key, v), formatX: clock, limits: SIGNALS[key].limits, minSpan: SPANS[key] ?? 10,
});

function scanView(scan) {
  const result = analyse(scan);
  const { findings, problems, skipped, level } = result;
  const notes = findings.filter((f) => f.level === 'info');
  const fine = findings.filter((f) => f.level === 'ok');
  const copied = h('span', { role: 'status', class: 'muted' });
  const copy = async () => {
    try { await navigator.clipboard.writeText(mechanicSummary(scan, state.profile)); copied.textContent = 'Copied'; } catch { copied.textContent = 'Copying was blocked by the browser'; }
  };
  const car = [state.profile.make, state.profile.model, state.profile.year].filter(Boolean).join(' ');
  const saveReadings = () => download(toCsv(scan.rows), `car-readings-${fileDate(scan.createdAt)}.csv`, 'text/csv');
  const print = () => {
    const { title } = document;
    document.title = `car-report-${fileDate(scan.createdAt)}`;
    for (const details of view.querySelectorAll('details')) details.open = true;
    addEventListener('afterprint', () => { document.title = title; }, { once: true });
    window.print();
  };
  const back = () => { state.open = null; render(); };
  return [
    h('div', { class: 'actions' }, button(state.openFrom === 'history' ? 'Back to history' : 'Done', back), button('Copy summary for a mechanic', copy),
      scan.rows.length > 0 && button('Save all readings (CSV)', saveReadings), button('Full report with charts (PDF)', print), copied),
    scan.demo && h('p', { class: 'note' }, 'This is a simulated car. The result is not saved.'),
    (car || scan.odometer) && h('p', { class: 'print-only' }, [car, scan.odometer && `${scan.odometer} km`].filter(Boolean).join(', ')),
    h('section', { class: `verdict ${level}` },
      h('span', { class: 'mark', 'aria-hidden': 'true' }, LEVELS[level].icon),
      h('div', {}, h('h2', {}, headline(result)),
        h('p', {}, `${KINDS[scan.kind]}, ${day(scan.createdAt)}${scan.vehicle?.status ? `. Engine warning light: ${scan.vehicle.status.light ? 'on' : 'off'}.` : ''}`))),
    problems.length > 0 && h('section', {}, h('h2', {}, 'What we found'), problems.map(findingCard)),
    symptomSection(scan, findings),
    timelineSection(scan),
    notes.length > 0 && h('section', {}, h('h2', {}, 'Good to know'), notes.map(findingCard)),
    fine.length > 0 && h('section', {}, h('h2', {}, 'Looks fine'), h('ul', { class: 'card fine' }, fine.map((f) => h('li', {},
      h('span', { class: 'mark ok', 'aria-hidden': 'true' }, LEVELS.ok.icon), h('div', {}, h('strong', {}, f.title), h('p', {}, f.meaning), h('p', { class: 'muted' }, f.evidence)))))),
    skipped.length > 0 && h('p', { class: 'note' }, `Not checked: ${skipped.join('; ')}.`),
    readingsSection(scan.rows),
    h('p', { class: 'muted' }, 'A scanner cannot see brakes, tyres, leaks or worn parts. Limits here are general ones for petrol engines, so confirm with a mechanic before paying for parts.'),
  ];
}

/* ---------- live ---------- */

async function startDrive() {
  let vehicle;
  try { vehicle = await readVehicle(); } catch (error) { await disconnect(error.message); return; }
  if (!state.link) return;
  state.link.transport.setPhase?.('drive');
  state.drive = newScan('drive', [], vehicle);
  state.wake = await navigator.wakeLock?.request('screen').catch(() => null);
  render();
}

async function finishDrive() {
  const { drive } = state;
  if (!drive) return null;
  state.drive = null;
  state.link?.transport.setPhase?.('idle');
  state.wake?.release().catch(() => {});
  if (drive.rows.length) await keep(drive);
  return drive;
}

async function stopDrive() {
  const drive = await finishDrive();
  if (drive?.rows.length) openScan(drive, 'history'); else render();
}

function liveView() {
  if (!state.link) return [h('p', { class: 'intro' }, 'Connect the scanner to see what the car is doing right now.'), connectCard()];
  const keys = state.link.elm.available().filter((key) => !SIGNALS[key].hidden);
  const cards = h('div', { class: 'grid live', id: 'live' }, keys.map((key) => h('article', { class: 'card signal', 'data-key': key },
    h('h3', {}, SIGNALS[key].name), h('div', { class: 'value' }, h('strong', {}), h('span', { class: 'judge' })),
    h('div', { class: 'plot' }), h('p', { class: 'muted' }, SIGNALS[key].plain))));
  queueMicrotask(refresh);
  return [
    h('div', { class: 'actions' },
      state.drive ? button('Stop and see the result', stopDrive, 'primary') : button('Record a drive', startDrive, 'primary'),
      h('span', { id: 'recording', role: 'status', class: 'muted' })),
    h('p', { class: 'note' }, 'Do not read this while driving. Press Record, drive, then look at the result once parked.'),
    cards,
  ];
}

let lastDraw = 0;
function refreshLive() {
  const live = document.getElementById('live');
  if (!live) return;
  const label = document.getElementById('recording');
  if (state.drive?.rows.length) label.textContent = `Recording ${clock(Date.now() - state.drive.rows[0].t)}`;
  else label.textContent = state.link?.quiet ? 'The car has stopped answering. Check that the key is ON.' : '';
  const draw = Date.now() - lastDraw > 1000;
  if (draw) lastDraw = Date.now();
  for (const card of live.children) {
    const { key } = card.dataset;
    card.querySelector('.value strong').textContent = withUnit(key, state.latest[key]);
    const verdict = judge(key, state.latest);
    const badge = card.querySelector('.judge');
    if (badge.textContent !== (verdict ? LEVELS[verdict.level].icon + verdict.text : '')) badge.replaceChildren(...(verdict ? [pill(verdict.level, verdict.text)] : []));
    const plot = card.querySelector('.plot');
    // Leave a chart alone while someone is reading values off it.
    if ((draw || !plot.firstChild) && !plot.matches(':hover, :focus-within')) {
      const now = state.recent.at(-1)?.t ?? 0;
      plot.replaceChildren(lineChart({
        points: state.recent.map((row) => ({ x: row.t - now, y: row[key] })), ...chartOptions(key), width: 320, height: 130,
        formatX: (x) => (x > -500 ? 'now' : `${Math.round(-x / 1000)} s ago`),
      }));
    }
  }
}

function refresh() {
  refreshStep();
  refreshLive();
}

/* ---------- history ---------- */

const TRENDS = [
  ['runVoltage', 'Charging voltage (V)', 1, 2, 'Falling over months can mean a tired alternator.'],
  ['restVoltage', 'Battery with engine off (V)', 1, 2, 'Falling over months means the battery is ageing.'],
  ['idleTrim', 'Fuel correction at rest (%)', 1, 20, 'Drifting away from zero is an early sign of an air leak or weak fuel supply.'],
  ['maxCoolant', 'Highest coolant temperature (°C)', 0, 20, 'Rising over time can mean low coolant or a weak fan.'],
  ['idleRpm', 'Engine speed at rest (rpm)', 0, 300, 'It should stay about the same between check-ups.'],
  ['idleMap', 'Engine vacuum at rest (kPa)', 0, 20, 'Rising over time can mean an air leak or engine wear.'],
];

const filePicker = (label, accept, onfile) => {
  const input = h('input', { type: 'file', accept, hidden: true, onchange: async () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    try { await onfile(await file.text(), file); } catch (error) { notify(error.message); }
  } });
  return [button(label, () => input.click()), input];
};

async function importCsv(text) {
  const rows = parseCsv(text);
  const start = rows[0].t;
  const scan = newScan('import', rows, null, { demo: false, symptoms: [], createdAt: start > 9e11 ? start : Date.now() });
  await keep(scan);
  state.message = null;
  openScan(scan, 'history');
}

function historyView() {
  if (state.open) return scanView(state.open);
  const bar = h('div', { class: 'actions' }, filePicker('Import a phone app log (CSV)', '.csv,text/csv', importCsv));
  if (!state.scans.length) return [bar, h('p', { class: 'empty' }, 'No saved scans yet. Run a check-up and it will appear here, so you can compare it with later ones.')];
  const results = state.scans.map((scan) => ({ scan, result: analyse(scan) }));
  const oldestFirst = [...results].reverse();
  const remove = async (scan) => {
    if (!confirm(`Delete the scan from ${day(scan.createdAt)}? This cannot be undone.`)) return;
    await store.deleteScan(scan.id);
    state.scans = await store.listScans();
    render();
  };
  const trends = TRENDS.map(([key, title, digits, minSpan, text]) => {
    const points = oldestFirst.map(({ scan, result }) => ({ x: scan.createdAt, y: result.metrics[key] })).filter((p) => p.y !== undefined);
    return points.length >= 2 && h('article', { class: 'card' }, h('h3', {}, title),
      lineChart({ points, label: title, format: (v) => v.toFixed(digits), formatX: day, minSpan, dots: true }), h('p', { class: 'muted' }, text));
  }).filter(Boolean);
  const cell = (value, digits) => h('td', { class: 'num' }, value === undefined ? '–' : value.toFixed(digits));
  return [bar,
    h('section', {}, h('h2', {}, 'Saved scans'), h('div', { class: 'scroll card' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Date', 'Type', 'Result', 'Codes', 'Charging V', 'Fuel correction %', 'Highest °C', ''].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, results.map(({ scan, result }) => h('tr', {},
        h('th', { scope: 'row' }, button(day(scan.createdAt), () => openScan(scan, 'history'), 'linkish')), h('td', {}, KINDS[scan.kind]),
        h('td', {}, pill(result.level, result.level === 'info' ? 'Not enough data' : undefined)), h('td', {}, scan.vehicle ? [...new Set([...scan.vehicle.stored.codes, ...scan.vehicle.pending.codes])].join(', ') || 'None' : '–'),
        cell(result.metrics.runVoltage, 1), cell(result.metrics.idleTrim, 1), cell(result.metrics.maxCoolant, 0),
        h('td', {}, button('Delete', () => remove(scan), 'quiet', { 'aria-label': `Delete scan from ${day(scan.createdAt)}` })))))))),
    h('section', {}, h('h2', {}, 'Changes over time'), trends.length ? h('div', { class: 'grid two' }, trends)
      : h('p', { class: 'empty' }, 'Charts appear after two check-ups. Once a month is a good rhythm.')),
  ];
}

/* ---------- my car ---------- */

function carView() {
  const field = (key, label, props = {}) => h('label', { class: 'field' }, h('span', {}, label),
    h('input', { value: state.profile[key] ?? '', ...props, onchange: (event) => {
      state.profile = { ...state.profile, [key]: event.target.value.trim() };
      store.saveProfile(state.profile);
    } }));
  const backup = async () => download(await store.makeBackup(), `obd-backup-${fileDate(Date.now())}.json`, 'application/json');
  const restore = async (text) => {
    const count = await store.restoreBackup(text);
    state.scans = await store.listScans();
    state.profile = store.loadProfile();
    notify(`${count} scan${count === 1 ? '' : 's'} restored.`, 'done');
  };
  const vin = state.scans.find((scan) => scan.vehicle?.vin)?.vehicle.vin;
  return [
    h('section', { class: 'card' }, h('h2', {}, 'Car details'), h('p', { class: 'muted' }, 'Used in the summary for your mechanic. Saved as you type, on this device only.'),
      h('div', { class: 'fields' }, field('make', 'Make'), field('model', 'Model'), field('year', 'Year', { inputmode: 'numeric' }), field('odometer', 'Kilometres now', { inputmode: 'numeric' }),
        field('serviceDate', 'Last service date', { type: 'date' })),
      vin && h('p', { class: 'muted' }, `Vehicle number read from the car: ${vin}`)),
    h('section', { class: 'card' }, h('h2', {}, 'Your data'), h('p', {}, 'Scans stay in this browser and are not sent anywhere. Save a backup now and then, or use one to move scans between laptop and phone.'),
      h('div', { class: 'actions' }, button('Save a backup', backup), filePicker('Restore a backup', '.json,application/json', restore))),
    h('section', { class: 'card' }, h('h2', {}, 'Good to know'), h('ul', {},
      h('li', {}, 'Unplug the scanner when you are done. Left in for days it can drain the battery.'),
      h('li', {}, 'This dashboard only reads. It cannot erase codes or change anything in the car.'),
      h('li', {}, 'If the engine light flashes, or a red oil or temperature light comes on, stop safely. Do not wait for a scan.'),
      h('li', {}, 'Only one device can use the scanner at a time. Close phone apps before connecting the laptop.'))),
  ];
}

/* ---------- page ---------- */

function render() {
  const focused = document.activeElement?.id;
  document.getElementById('tabs').replaceChildren(...Object.entries(TABS).map(([id, name]) => button(name, () => {
    state.tab = id;
    state.open = null;
    state.message = null;
    render();
  }, '', { id: `tab-${id}`, 'aria-current': state.tab === id ? 'page' : null })));
  const { link } = state;
  document.getElementById('link').replaceChildren(...(link
    ? [h('span', { class: 'linked' }, `${link.name} connected`), button('Disconnect', () => disconnect(), 'quiet')]
    : [h('span', { class: 'muted' }, 'Not connected')]));
  const body = { checkup: checkupView, live: liveView, history: historyView, car: carView }[state.tab]();
  view.replaceChildren(...[
    state.message && h('p', { class: `message ${state.message.tone}`, role: 'alert' }, state.message.text),
    link?.demo && !state.open && h('p', { class: 'note' }, 'Simulated car: these readings are made up.'),
    body].flat(3).filter(Boolean));
  if (focused?.startsWith('tab-')) document.getElementById(focused)?.focus();
}

addEventListener('beforeunload', (event) => { if (state.drive || state.checkup?.rows.length) event.preventDefault(); });
render();
try { state.scans = await store.listScans(); } catch { state.message = { text: 'This browser is blocking storage, so scans cannot be saved. A private window can cause this.', tone: 'error' }; }
if (isLocal) state.bridges = await BridgeTransport.devices();
render();
