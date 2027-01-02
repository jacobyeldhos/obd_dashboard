// Exports scans, and reads drives recorded by phone apps: Torque (one column per reading) and
// Car Scanner (one line per reading). Location columns are never kept.

import { SIGNALS } from './signals.js';

const MATCHERS = [
  ['rpm', /engine rpm|^rpm|revolutions/i],
  ['speed', /speed \(obd\)|vehicle speed|^speed(?!.*gps)/i],
  ['coolant', /coolant temp/i],
  ['voltage', /voltage \((control module|obd adapter)\)|control module voltage|module voltage|adapter voltage/i],
  ['stft', /(short term|stft).*(bank ?1|%|$)/i],
  ['ltft', /(long term|ltft).*(bank ?1|%|$)/i],
  ['load', /^(calculated )?engine load(?!.*abs)|calculated engine load/i],
  ['throttle', /throttle position(?!.*(manifold|relative|commanded))/i],
  ['map', /intake manifold (absolute )?pressure/i],
  ['maf', /mass air ?flow|maf air flow/i],
  ['timing', /timing advance/i],
  ['intakeTemp', /intake air temp/i],
  ['fuelLevel', /fuel level/i],
  ['runTime', /run time since engine start|time since engine start/i],
];
const title = ({ name, unit }) => (unit ? `${name} (${unit})` : name);
const OWN_TITLES = new Map(Object.entries(SIGNALS).map(([key, signal]) => [title(signal), key]));
const matchSignal = (name) => OWN_TITLES.get(name.trim()) ?? (/bank ?2/i.test(name) ? undefined : MATCHERS.find(([, test]) => test.test(name.trim()))?.[0]);

const toMetric = (key, value, unit) => {
  if (/°?F$/.test(unit)) return (value - 32) / 1.8;
  if (/mph/i.test(unit)) return value * 1.609344;
  if (key === 'map' && /psi/i.test(unit)) return value * 6.894757;
  if (key === 'map' && /inhg/i.test(unit)) return value * 3.386389;
  if (key === 'map' && /^bar$/i.test(unit)) return value * 100;
  return value;
};

function splitLine(line, separator) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted;
    } else if (c === separator && !quoted) { cells.push(cell.trim()); cell = ''; } else cell += c;
  }
  return [...cells, cell.trim()];
}

const toNumber = (text) => (text && /\d/.test(text) ? Number(text.replace(',', '.')) : NaN);
const toTime = (text = '') => Date.parse(text.replace(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})/, '$1 $2 $3'));

function parseWide(lines, separator, header) {
  const columns = [];
  header.forEach((title, index) => {
    const unit = title.match(/\(([^()]*)\)\s*$/)?.[1] ?? '';
    const key = matchSignal(title);
    if (key && !columns.some((c) => c.key === key)) columns.push({ key, index, unit });
  });
  const timeIndex = [/^device time/i, /^time$|timestamp/i, /time/i]
    .map((test) => header.findIndex((title) => test.test(title) && !matchSignal(title))).find((i) => i >= 0) ?? -1;
  const rows = [];
  lines.forEach((line, n) => {
    const cells = splitLine(line, separator);
    const row = {};
    for (const { key, index, unit } of columns) {
      const value = toNumber(cells[index]);
      if (Number.isFinite(value)) row[key] = toMetric(key, value, unit);
    }
    if (!Object.keys(row).length) return;
    const time = toTime(cells[timeIndex]);
    row.t = Number.isFinite(time) ? time : n * 1000;
    rows.push(row);
  });
  return rows;
}

function parseLong(lines, separator, header) {
  const at = (name) => header.findIndex((title) => title.toUpperCase() === name);
  const [time, pid, value, units] = ['SECONDS', 'PID', 'VALUE', 'UNITS'].map(at);
  const rows = [];
  let current = {};
  let bucket = null;
  for (const line of lines) {
    const cells = splitLine(line, separator);
    const key = matchSignal(cells[pid] ?? '');
    const number = toNumber(cells[value]);
    const seconds = toNumber(cells[time]);
    if (!key || !Number.isFinite(number) || !Number.isFinite(seconds)) continue;
    const second = Math.floor(seconds);
    if (bucket !== null && second !== bucket) rows.push({ ...current, t: bucket * 1000 });
    bucket = second;
    current = { ...current, [key]: toMetric(key, number, cells[units] ?? '') };
  }
  if (bucket !== null) rows.push({ ...current, t: bucket * 1000 });
  return rows;
}

export function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) throw new Error('This file is empty.');
  const separator = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const header = splitLine(lines[0], separator);
  const isLong = ['SECONDS', 'PID', 'VALUE'].every((name) => header.some((title) => title.toUpperCase() === name));
  // Torque repeats its header line each time a new trip starts in the same file.
  const body = lines.slice(1).filter((line) => line !== lines[0]);
  const rows = (isLong ? parseLong : parseWide)(body, separator, header);
  if (!rows.length) throw new Error('No readings recognised. Export a CSV log from Torque or Car Scanner, in English.');
  return rows;
}

// Every reading of a scan, one line per moment. Opens in a spreadsheet and can be imported again.
export function toCsv(rows) {
  const keys = Object.keys(SIGNALS).filter((key) => rows.some((row) => row[key] !== undefined));
  const lines = rows.map((row) => [new Date(row.t).toISOString(), ((row.t - rows[0].t) / 1000).toFixed(1),
    ...keys.map((key) => (row[key] === undefined ? '' : Number(row[key].toFixed(3))))].join(','));
  const header = ['Date and time', 'Seconds', ...keys.map((key) => title(SIGNALS[key]))];
  return `\uFEFF${[header.map((text) => `"${text}"`).join(','), ...lines].join('\r\n')}\r\n`;
}
