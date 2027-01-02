// Talks to an ELM327-compatible scanner. The transport only has to provide
// send(command, timeoutMs) -> raw reply text, and close().
import { SIGNALS } from './signals.js';

// The dashboard only ever reads. Services that erase codes (04) or command parts (08) are refused.
const READ_ONLY = /^(AT(Z|E0|L0|S0|H0|AT1|SP0|DPN|RV|I)|(01|02|09)[0-9A-F]{2,4}|03|07|0A)$/;

const ERRORS = [
  ['UNABLETOCONNECT', 'no-connection'],
  ['BUSINIT:ERROR', 'no-connection'],
  ['BUSINIT:...ERROR', 'no-connection'],
  ['NODATA', 'no-data'],
  ['CANERROR', 'bus-error'],
  ['BUSERROR', 'bus-error'],
  ['BUSBUSY', 'bus-error'],
  ['FBERROR', 'bus-error'],
  ['DATAERROR', 'bus-error'],
  ['BUFFERFULL', 'bus-error'],
  ['STOPPED', 'bus-error'],
];

// Turns raw scanner text into complete hex messages, joining split CAN messages.
export function parseReply(raw, command = '') {
  const lines = raw.replace(/[\0>]/g, '').toUpperCase().split(/[\r\n]+/)
    .map((line) => line.replace(/\s/g, '')
      .replace(/^SEARCHING\.*/, '')
      .replace(/^BUSINIT:\.*OK/, ''))
    .filter((line) => line && line !== command);

  const messages = [];
  const split = [];
  const lengths = [];
  let error = null;
  for (const line of lines) {
    const known = ERRORS.find(([text]) => line.includes(text));
    if (known) { error = known[1]; continue; }
    if (line === '?') { error = 'unknown-command'; continue; }
    const part = line.match(/^([0-9A-F]):([0-9A-F]*)$/);
    if (part) {
      const index = parseInt(part[1], 16);
      if (index === 0 && !split.some((s) => s.next === 0 && s.count > 0)) {
        split.push({ next: 1, count: 1, hex: part[2], length: lengths.shift() });
      } else {
        const owner = split.find((s) => s.next === index);
        if (owner) { owner.hex += part[2]; owner.next = (index + 1) % 16; owner.count += 1; }
      }
    } else if (/^[0-9A-F]{3}$/.test(line)) {
      lengths.push(parseInt(line, 16));
    } else if (/^([0-9A-F]{2})+$/.test(line)) {
      messages.push(line);
    }
  }
  for (const s of split) {
    // A message with missing pieces is dropped: a partial one could show wrong codes.
    if (s.length && s.hex.length < s.length * 2) { error ??= 'bus-error'; continue; }
    messages.push(s.length ? s.hex.slice(0, s.length * 2) : s.hex);
  }
  return { messages, error: messages.length ? null : error };
}

const toBytes = (hex) => (hex.match(/../g) ?? []).map((h) => parseInt(h, 16));

export function decodeCode(a, b) {
  const letter = 'PCBU'[a >> 6];
  return letter + ((a >> 4) & 3) + (a & 15).toString(16).toUpperCase()
    + b.toString(16).toUpperCase().padStart(2, '0');
}

// CAN replies carry a count byte before the codes; older protocols do not.
export function decodeCodes(messages, replyId, isCan) {
  const codes = new Set();
  for (const message of messages.filter((m) => m.startsWith(replyId))) {
    let bytes = toBytes(message).slice(1);
    if (isCan) bytes = bytes.slice(1, 1 + bytes[0] * 2);
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      if (bytes[i] || bytes[i + 1]) codes.add(decodeCode(bytes[i], bytes[i + 1]));
    }
  }
  return [...codes];
}

const MONITORS = ['Catalytic converter', 'Heated catalyst', 'Fuel vapour system', 'Secondary air system',
  'Particulate filter or A/C', 'Oxygen sensor', 'Oxygen sensor heater', 'EGR or valve timing'];
const ALWAYS_ON = ['Misfire', 'Fuel system', 'Components'];

export function decodeStatus([a, b, c, d]) {
  const monitors = [];
  ALWAYS_ON.forEach((name, i) => {
    if (b & (1 << i)) monitors.push({ name, ready: !(b & (16 << i)) });
  });
  const spark = !(b & 8);
  if (spark) {
    MONITORS.forEach((name, i) => {
      if (c & (1 << i)) monitors.push({ name, ready: !(d & (1 << i)) });
    });
  }
  return { light: Boolean(a & 128), count: a & 127, spark, monitors };
}

export class ScannerError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

export class Elm {
  constructor(transport) {
    this.transport = transport;
    this.supported = new Set();
    this.queue = Promise.resolve();
  }

  // Commands run strictly one at a time; the scanner drops anything sent early.
  // The limit is generous because cheap scanners pause while the engine is being started.
  command(text, timeout = 12000) {
    if (!READ_ONLY.test(text)) return Promise.reject(new Error(`Refused non-read command: ${text}`));
    const run = this.queue.then(() => this.transport.send(text, timeout));
    this.queue = run.catch(() => {});
    return run;
  }

  async query(text, timeout) {
    return parseReply(await this.command(text, timeout), text);
  }

  async start() {
    await this.command('ATZ', 6000);
    for (const setup of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1', 'ATSP0']) await this.command(setup);
    // The first request makes the scanner search for the car's protocol, which can be slow.
    const first = await this.query('0100', 25000);
    const answers = first.messages.filter((m) => m.startsWith('4100'));
    if (!answers.length) {
      throw new ScannerError('no-car', 'The scanner works, but the car is not answering. Turn the key to ON '
        + '(dashboard lights lit), push the scanner fully into its socket, then connect again.');
    }
    const protocol = (await this.command('ATDPN')).replace(/[\s>]/g, '').replace(/^A(?=.)/, '');
    this.isCan = /^[6-9A-C]$/.test(protocol);
    this.#addSupported(answers, 0);
    for (let base = 0x20; base <= 0x40; base += 0x20) {
      const id = base.toString(16);
      if (!this.supported.has(id)) break;
      const reply = await this.query(`01${id}`);
      this.#addSupported(reply.messages.filter((m) => m.startsWith(`41${id}`)), base);
    }
  }

  #addSupported(messages, base) {
    for (const message of messages) {
      toBytes(message.slice(4, 12)).forEach((byte, i) => {
        for (let bit = 0; bit < 8; bit++) {
          if (byte & (128 >> bit)) {
            this.supported.add((base + i * 8 + bit + 1).toString(16).toUpperCase().padStart(2, '0'));
          }
        }
      });
    }
  }

  pidFor(key) { return SIGNALS[key].pids.find((pid) => this.supported.has(pid)); }

  available() {
    return Object.keys(SIGNALS).filter((key) => key === 'voltage' || this.pidFor(key));
  }

  async #bytes(service, pid, suffix = '') {
    const prefix = (0x40 + parseInt(service, 16)).toString(16) + pid + suffix;
    const { messages } = await this.query(service + pid + suffix);
    const hit = messages.find((m) => m.startsWith(prefix));
    return hit ? toBytes(hit.slice(prefix.length)) : null;
  }

  async read(key) {
    const pid = this.pidFor(key);
    if (!pid && key === 'voltage') {
      const volts = (await this.command('ATRV')).match(/(\d+\.\d+)/);
      return volts ? Number(volts[1]) : undefined;
    }
    if (!pid) return undefined;
    const bytes = await this.#bytes('01', pid);
    const value = bytes?.length ? SIGNALS[key].decode(bytes) : undefined;
    return Number.isFinite(value) ? value : undefined;
  }

  // Slow-moving readings are refreshed every fifth pass so the fast ones stay quick.
  async readRow(previous = {}, pass = 0) {
    const row = {};
    for (const key of this.available()) {
      const due = SIGNALS[key].fast || pass % 5 === 0;
      const value = due ? await this.read(key) : previous[key];
      if (value !== undefined) row[key] = value;
    }
    row.t = Date.now();
    return row;
  }

  // answered: false means the car did not reply, which is different from "no codes".
  async readCodes(service) {
    const reply = await this.query(service);
    const replyId = (0x40 + parseInt(service, 16)).toString(16).toUpperCase();
    const answered = reply.messages.some((m) => m.startsWith(replyId));
    return { answered, codes: decodeCodes(reply.messages, replyId, this.isCan) };
  }

  async readVehicle() {
    const status = await this.#bytes('01', '01');
    const stored = await this.readCodes('03');
    const pending = await this.readCodes('07');
    const permanent = await this.readCodes('0A');
    const number = async (pid) => {
      if (!this.supported.has(pid)) return undefined;
      const b = await this.#bytes('01', pid);
      return b?.length ? b.reduce((total, byte) => total * 256 + byte, 0) : undefined;
    };
    return {
      status: status?.length >= 4 ? decodeStatus(status) : null,
      stored, pending, permanent,
      kmWithLight: await number('21'),
      kmSinceCleared: await number('31'),
      // These do not depend on distance, so they work even when road speed is missing.
      warmupsSinceCleared: await number('30'),
      minutesWithLight: await number('4D'),
      minutesSinceCleared: await number('4E'),
      freeze: stored.codes.length ? await this.#readFreezeFrame() : null,
      vin: await this.#readVin(),
    };
  }

  // The snapshot the car saved at the moment the fault was recorded.
  async #readFreezeFrame() {
    const cause = await this.#bytes('02', '02', '00');
    if (!cause || cause.length < 2 || !(cause[0] || cause[1])) return null;
    const values = {};
    for (const key of ['rpm', 'speed', 'coolant', 'load', 'stft', 'ltft']) {
      const bytes = await this.#bytes('02', SIGNALS[key].pids[0], '00');
      if (bytes?.length) {
        const value = SIGNALS[key].decode(bytes);
        if (Number.isFinite(value)) values[key] = value;
      }
    }
    return { code: decodeCode(cause[0], cause[1]), values };
  }

  async #readVin() {
    const { messages } = await this.query('0902');
    const text = messages.filter((m) => m.startsWith('4902'))
      .flatMap((m) => toBytes(m.slice(6))).filter((b) => b >= 0x30 && b <= 0x5a)
      .map((b) => String.fromCharCode(b)).join('');
    return text.length >= 17 ? text.slice(-17) : null;
  }

  async close() { await this.transport.close(); }
}
