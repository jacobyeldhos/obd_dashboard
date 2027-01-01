// Ways to reach the scanner. Each has send(command, timeoutMs) -> raw reply text, and close().
import { ScannerError } from './elm.js';

const silent = () => new ScannerError('silent', 'The scanner stopped answering. Check that it is pushed fully '
  + 'into its socket and no phone app is connected to it, then connect again.');

// Chrome or Edge on Windows, Linux and Android, straight to a paired Bluetooth scanner.
export class WebSerialTransport {
  static get available() { return 'serial' in navigator; }

  static async connect({ choose = true } = {}) {
    const known = choose ? [] : await navigator.serial.getPorts();
    const port = known.length === 1 ? known[0] : await navigator.serial.requestPort();
    try {
      await port.open({ baudRate: 38400 });
    } catch {
      throw new ScannerError('open', 'The scanner was found but would not connect. Make sure the key is ON, no other '
        + 'app is using the scanner, and it is paired with this device. Then try again.');
    }
    return new WebSerialTransport(port);
  }

  constructor(port) {
    this.port = port;
    this.buffer = '';
    this.reader = port.readable.getReader();
    this.writer = port.writable.getWriter();
    this.#pump();
  }

  async #pump() {
    const decoder = new TextDecoder('latin1');
    try {
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        this.buffer += decoder.decode(value);
        if (this.buffer.includes('>')) this.wake?.();
      }
    } catch { /* the link dropped; handled below */ }
    this.lost = true;
    this.wake?.();
  }

  async send(command, timeout) {
    if (this.lost) throw silent();
    this.buffer = '';
    const reply = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.wake = null; reject(silent()); }, timeout);
      this.wake = () => {
        clearTimeout(timer);
        this.wake = null;
        if (this.buffer.includes('>')) resolve(this.buffer); else reject(silent());
      };
    });
    reply.catch(() => {});
    try { await this.writer.write(new TextEncoder().encode(`${command}\r`)); } catch { throw silent(); }
    return reply;
  }

  async close() {
    await this.reader.cancel().catch(() => {});
    this.reader.releaseLock();
    this.writer.releaseLock();
    await this.port.close().catch(() => {});
  }
}

// Linux backup: serve.py holds the Bluetooth link and passes commands through.
async function call(path, body) {
  let response;
  try {
    response = await fetch(`/api/${path}`, {
      method: 'POST', headers: { 'X-OBD': '1' }, body: JSON.stringify(body ?? {}),
    });
  } catch {
    throw new ScannerError('server', 'The dashboard program on this laptop has stopped. Start it again and reload this page.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ScannerError('bridge', data.error ?? 'The direct Bluetooth link failed.');
  return data;
}

export class BridgeTransport {
  static async devices() {
    try { return (await call('devices')).devices ?? []; } catch { return []; }
  }

  static async connect(address) {
    await call('open', { address });
    return new BridgeTransport();
  }

  async send(command, timeout) { return (await call('command', { command, timeout })).reply; }

  async close() { await call('close').catch(() => {}); }
}
