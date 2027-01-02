// A simulated car that answers with the same raw text a real scanner would.

const PIDS = ['01', '03', '04', '05', '06', '07', '0B', '0C', '0D', '0E', '0F', '11', '14', '15', '1F', '20',
  '21', '2F', '30', '31', '40', '42', '4D', '4E'];

export const DEMO_CARS = {
  healthy: { name: 'Healthy car', trimIdle: 1.5, trimHold: 1, volts: 14.1, rest: 12.6, coolant: 90, map: 33, wobble: 8 },
  vacuum: {
    name: 'Air leak, warning light on', trimIdle: 19, trimHold: 5, volts: 14.1, rest: 12.5, coolant: 91, map: 47,
    wobble: 75, stored: ['0171'], pending: ['0300'], light: true,
  },
  charging: { name: 'Weak alternator', trimIdle: 2, trimHold: 2, volts: 12.3, rest: 11.9, coolant: 89, map: 34, wobble: 15 },
  speedo: {
    name: 'Speedometer dead, warning light on', trimIdle: 2, trimHold: 1, volts: 14.1, rest: 12.5, coolant: 90, map: 34, wobble: 10,
    stored: ['0500'], light: true, noSpeed: true,
  },
  hot: {
    name: 'Overheating', trimIdle: 1, trimHold: 1, volts: 14, rest: 12.6, coolant: 113, map: 34, wobble: 12,
    stored: ['0217'], light: true,
  },
};

const hex = (n, bytes = 1) => Math.max(0, Math.round(n)).toString(16).toUpperCase().padStart(bytes * 2, '0');

const bitmap = (base) => {
  let bits = 0n;
  for (const pid of PIDS) {
    const offset = parseInt(pid, 16) - base;
    if (offset >= 1 && offset <= 32) bits |= 1n << BigInt(32 - offset);
  }
  return bits.toString(16).toUpperCase().padStart(8, '0');
};

export class DemoTransport {
  constructor(car = 'healthy', { delay = 12 } = {}) {
    this.car = DEMO_CARS[car];
    this.delay = delay;
    this.phase = 'off';
    this.tick = 0;
  }

  // The check-up tells the simulated driver what to do: 'off', 'idle', 'hold' or 'drive'.
  setPhase(phase) { this.phase = phase; }

  async send(command) {
    await new Promise((resolve) => setTimeout(resolve, this.delay));
    return `${this.#answer(command)}\r\r>`;
  }

  async close() {}

  #answer(command) {
    if (command === 'ATZ') return '\r\rELM327 v1.5';
    if (command === 'ATDPN') return 'A6';
    if (command === 'ATRV') return `${this.#volts().toFixed(1)}V`;
    if (command.startsWith('AT')) return 'OK';
    const { stored = [], pending = [] } = this.car;
    if (command === '03') return `43${hex(stored.length)}${stored.join('')}`;
    if (command === '07') return `47${hex(pending.length)}${pending.join('')}`;
    if (command === '0A') return 'NO DATA';
    if (command === '0902') return '014\r0:4902014D4444\r1:454D4F43415230\r2:30303030303031';
    if (command === '0100') return `SEARCHING...\r4100${bitmap(0)}`;
    if (command === '0120') return `4120${bitmap(0x20)}`;
    if (command === '0140') return `4140${bitmap(0x40)}`;
    if (command === '020200') return stored.length ? `420200${stored[0]}` : 'NO DATA';
    const service = command.slice(0, 2);
    const pid = command.slice(2, 4);
    if (service === '01' && !PIDS.includes(pid)) return 'NO DATA';
    const data = this.#data(pid, service === '02' ? 'idle' : this.phase);
    return data == null ? 'NO DATA' : `4${service[1]}${pid}${service === '02' ? '00' : ''}${data}`;
  }

  #volts() { return this.phase === 'off' ? this.car.rest : this.car.volts; }

  #data(pid, phase) {
    const { car } = this;
    const t = this.tick++ / 14;
    const on = phase !== 'off';
    const drive = phase === 'drive';
    const hold = phase === 'hold' || drive;
    const wave = Math.sin(t * 1.7) * 0.6 + Math.sin(t * 4.1) * 0.4;
    switch (pid) {
      case '01': return `${hex((car.light ? 128 : 0) + (car.stored?.length ?? 0))}07E500`;
      case '03': return on ? '0200' : '0100';
      case '04': return hex((on ? (drive ? 58 : hold ? 24 : 21) + wave * 2 : 0) * 2.55);
      case '05': return hex(car.coolant + 40 + wave * 0.8);
      case '06': return hex((100 + (on ? wave * 3 : 0)) * 1.28);
      case '07': return hex((100 + (hold ? car.trimHold : car.trimIdle)) * 1.28);
      case '0B': return hex(on ? (drive ? 62 : hold ? 29 : car.map) + wave : 97);
      case '0C': return hex((on ? (hold ? 2500 + wave * 40 : 780 + wave * car.wobble * 1.6) : 0) * 4, 2);
      case '0D': return hex(drive && !car.noSpeed ? 46 + wave * 6 : 0);
      case '0E': return hex((on ? (hold ? 30 : 11) + wave * 2 : 0) * 2 + 128);
      case '0F': return hex(38 + 40);
      case '11': return hex((hold ? 20 : 14) * 2.55);
      case '14': return `${hex((on ? 0.45 + Math.sign(wave) * 0.33 + wave * 0.05 : 0.45) * 200)}80`;
      case '15': return `${hex((0.66 + wave * 0.03) * 200)}FF`;
      case '1F': return hex(on ? 900 + t : 0, 2);
      case '21': return hex(car.light ? 182 : 0, 2);
      case '2F': return hex(54 * 2.55);
      case '30': return hex(car.light ? 9 : 120);
      case '31': return hex(car.light ? 190 : 4210, 2);
      case '42': return hex((this.#volts() + wave * 0.04) * 1000, 2);
      case '4D': return hex(car.light ? 340 : 0, 2);
      case '4E': return hex(car.light ? 355 : 9000, 2);
      default: return null;
    }
  }
}
