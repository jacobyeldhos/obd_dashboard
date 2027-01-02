import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyse, headline, mechanicSummary, timeline } from '../app/js/analysis.js';
import { explainCode } from '../app/js/codes.js';
import { parseCsv, toCsv } from '../app/js/csv.js';
import { DEMO_CARS, DemoTransport } from '../app/js/demo.js';
import { Elm } from '../app/js/elm.js';

async function checkup(car) {
  const transport = new DemoTransport(car, { delay: 0 });
  const elm = new Elm(transport);
  await elm.start();
  const rows = [];
  for (const [phase, count] of [['off', 5], ['idle', 30], ['hold', 20]]) {
    transport.setPhase(phase);
    for (let i = 0; i < count; i++) rows.push(await elm.readRow());
    if (phase === 'off') rows.vehicle = await elm.readVehicle();
  }
  return { rows, vehicle: rows.vehicle, createdAt: 0 };
}
const ids = (result) => result.problems.map((p) => p.id);
const idle = (extra, count = 20) => Array.from({ length: count }, (_, i) => ({
  t: i * 1000, rpm: 800, speed: 0, coolant: 90, voltage: 14, stft: 0, ltft: 0, map: 33, fuelSystem: 2, ...extra,
}));

test('each simulated car gets the right verdict', async () => {
  assert.equal((await checkup('healthy').then(analyse)).level, 'ok');
  const leak = analyse(await checkup('vacuum'));
  assert.equal(leak.level, 'soon');
  assert.ok(ids(leak).includes('code-P0171'));
  assert.match(leak.problems.find((p) => p.id === 'fuel').title, /leaking/);
  const charging = analyse(await checkup('charging'));
  assert.deepEqual(ids(charging), ['charging', 'battery']);
  const hot = analyse(await checkup('hot'));
  assert.equal(headline(hot), 'Do not drive until this is checked');
  assert.equal(Object.keys(DEMO_CARS).length, 5);
});

async function drive(car, symptoms) {
  const transport = new DemoTransport(car, { delay: 0 });
  const elm = new Elm(transport);
  await elm.start();
  transport.setPhase('drive');
  const rows = [];
  for (let i = 0; i < 30; i++) rows.push(await elm.readRow());
  return { kind: 'drive', rows, vehicle: await elm.readVehicle(), symptoms, createdAt: 0 };
}

test('a drive tells a dead speed signal from a dead speedometer', async () => {
  const find = (scan) => analyse(scan).findings.find((f) => f.id === 'speed');
  assert.match(find(await drive('speedo', ['speedo'])).title, /does not see any road speed/);
  assert.match(find(await drive('healthy', ['speedo'])).title, /speedometer itself/);
  assert.equal(find(await drive('healthy', [])).level, 'ok');
  const parked = await checkup('speedo');
  assert.equal(find({ ...parked, kind: 'checkup' }), undefined);
  assert.equal(find({ ...parked, kind: 'drive' }), undefined, 'revving while parked is not a drive');
});

test('timeline uses what the car remembers and doubts distance when speed is missing', async () => {
  const history = timeline(await checkup('speedo'), { serviceDate: '2026-12-20' });
  assert.match(JSON.stringify(history.facts), /6 hours of engine running/);
  assert.match(history.warning, /distances may be too low/);
  assert.equal(history.facts.at(-1)[0], 'Your last service');
  assert.equal(timeline(await checkup('healthy')), null);
  const bare = { light: true, count: 1, monitors: [] };
  assert.equal(timeline({ vehicle: { status: bare, stored: { codes: ['P0500'] } } }).known, false);
});

test('a cold engine is not judged on fuel or engine speed', () => {
  const result = analyse({ rows: idle({ coolant: 40, ltft: 25, rpm: 1400 }), vehicle: null });
  assert.deepEqual(result.problems, []);
  assert.match(result.skipped.join(), /not warm/);
});

test('fuel corrections are ignored while the oxygen sensors are not in control', () => {
  assert.deepEqual(ids(analyse({ rows: idle({ ltft: 25, fuelSystem: 4 }), vehicle: null })), []);
  assert.deepEqual(ids(analyse({ rows: idle({ ltft: 25 }), vehicle: null })), ['fuel']);
});

test('no data never looks like a healthy car', () => {
  const unread = { answered: false, codes: [] };
  const result = analyse({ rows: [], vehicle: { status: null, stored: unread, pending: unread, permanent: unread } });
  assert.equal(result.level, 'info');
  assert.match(headline(result), /Not enough/);
});

test('light on without a readable code is reported', () => {
  const unread = { answered: false, codes: [] };
  const vehicle = { status: { light: true, count: 1, monitors: [] }, stored: unread, pending: unread, permanent: unread };
  assert.deepEqual(ids(analyse({ rows: [], vehicle })), ['light']);
});

test('codes: cylinder numbers, make-specific and unknown', () => {
  assert.equal(explainCode('P0303').title, 'Misfire in cylinder 3');
  assert.equal(explainCode('P0352').title, 'Cylinder 2 ignition coil fault');
  assert.match(explainCode('P1234').title, /make/);
  assert.equal(explainCode('C0035').known, false);
});

test('mechanic summary names codes and symptoms but not the vehicle number', async () => {
  const text = mechanicSummary({ ...(await checkup('vacuum')), symptoms: ['idle'] }, { make: 'Test', model: 'Car' });
  assert.match(text, /P0171/);
  assert.match(text, /shakes or runs rough/);
  assert.doesNotMatch(text, /MDDEMOCAR/);
});

test('Torque file, with missing values, Fahrenheit and location', () => {
  const rows = parseCsv('GPS Time, Device Time, Longitude, Latitude,GPS Speed (Meters/second),Engine RPM(rpm),Engine Coolant Temperature(°F),Speed (OBD)(km/h),Fuel Trim Bank 1 Long Term(%)\n'
    + 'x,01-Jan-2027 10:00:00.000,77.1,12.9,3,800,194,0,2.5\nx,01-Jan-2027 10:00:01.000,77.1,12.9,3,810,-,0,2.5\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[1].t - rows[0].t, 1000);
  assert.equal(Math.round(rows[0].coolant), 90);
  assert.equal(rows[1].coolant, undefined);
  assert.equal(rows[0].ltft, 2.5);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['coolant', 'ltft', 'rpm', 'speed', 't']);
});

test('Car Scanner file', () => {
  const rows = parseCsv('"SECONDS";"PID";"VALUE";"UNITS";\n"100.1";"Engine RPM";"800";"rpm";\n"100.4";"Vehicle speed";"0";"km/h";\n'
    + '"101.2";"Engine RPM";"820";"rpm";\n"101.5";"Engine coolant temperature";"88";"℃";\n');
  assert.deepEqual(rows, [{ rpm: 800, speed: 0, t: 100000 }, { rpm: 820, speed: 0, coolant: 88, t: 101000 }]);
});

test('exported readings can be imported again unchanged', async () => {
  const { rows } = await checkup('healthy');
  rows.forEach((row, i) => { row.t = 1767330000000 + i * 1000; });
  delete rows[3].coolant;
  const back = parseCsv(toCsv(rows));
  assert.equal(back.length, rows.length);
  assert.deepEqual(Object.keys(back[0]).sort(), Object.keys(rows[0]).sort());
  assert.equal(back[3].coolant, undefined);
  for (const key of Object.keys(rows[9])) assert.ok(Math.abs(back[9][key] - rows[9][key]) < 0.001, key);
});

test('a distance counter stuck at zero is explained, not shown as a distance', async () => {
  const scan = await checkup('speedo');
  const vehicle = { ...scan.vehicle, kmWithLight: 0, kmSinceCleared: 0, minutesWithLight: undefined, minutesSinceCleared: undefined, warmupsSinceCleared: undefined };
  const history = timeline({ vehicle });
  assert.equal(history.known, false);
  assert.match(history.warning, /already missing/);
  assert.ok(!history.facts.some(([name]) => /light has been on|last erased/.test(name)));
  assert.match(JSON.stringify(timeline({ vehicle: { ...vehicle, warmupsSinceCleared: 9 } }).facts), /9 engine warm-ups ago/);
});

test('a file with nothing useful is refused', () => {
  assert.throws(() => parseCsv('a,b\n1,2\n'), /No readings recognised/);
});
