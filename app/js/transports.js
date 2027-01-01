// Ways to reach the scanner. Each has send(command, timeoutMs) -> raw reply text, and close().
import { ScannerError } from './elm.js';

const silent = () => new ScannerError('silent', 'The scanner stopped answering. Check that it is pushed fully '
  + 'into its socket and no phone app is connected to it, then connect again.');

// Collects reply text until the scanner's ">" prompt. Subclasses supply write(bytes).
class PromptTransport {
  buffer = '';

  receive(text) {
    this.buffer += text;
    if (this.buffer.includes('>')) this.wake?.();
  }

  lose() {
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
    try { await this.write(new TextEncoder().encode(`${command}\r`)); } catch { throw silent(); }
    return reply;
  }
}

// Classic Bluetooth: Chrome or Edge on Windows, Linux and Android, straight to a paired scanner.
export class WebSerialTransport extends PromptTransport {
  static get available() { return 'serial' in navigator; }

  static async connect() {
    const port = await navigator.serial.requestPort();
    try {
      await port.open({ baudRate: 38400 });
    } catch {
      throw new ScannerError('open', 'The scanner was found but would not connect. Make sure the key is ON, no other '
        + 'app is using the scanner, and it is paired with this device. Then try again.');
    }
    return new WebSerialTransport(port);
  }

  constructor(port) {
    super();
    this.port = port;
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
        this.receive(decoder.decode(value));
      }
    } catch { /* the link dropped; lose() reports it */ }
    this.lose();
  }

  write(bytes) { return this.writer.write(bytes); }

  async close() {
    await this.reader.cancel().catch(() => {});
    this.reader.releaseLock();
    this.writer.releaseLock();
    await this.port.close().catch(() => {});
  }
}

// Bluetooth Low Energy has no standard for scanners. These are the services such scanners commonly use.
const BLE_SERVICES = [
  0xfff0, 0xffe0, 0x18f0,
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
];

const within = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); })])
    .finally(() => clearTimeout(timer));
};

export class BleTransport extends PromptTransport {
  static get available() { return 'bluetooth' in navigator; }

  static async connect() {
    return BleTransport.open(await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES }));
  }

  static async open(device, { probeMs = 2500, connectMs = 15000 } = {}) {
    const transport = new BleTransport(device);
    try {
      const server = await transport.#link(connectMs);
      const services = await within(server.getPrimaryServices(), connectMs).catch(() => []);
      for (const service of services) {
        if (await transport.#attach(service, probeMs)) return transport;
      }
    } catch (error) {
      await transport.close();
      throw error;
    }
    await transport.close();
    throw new ScannerError('ble', 'That device connected but did not answer like a scanner. Check that you picked the '
      + 'scanner, usually called OBDII. If you did, pair it in Bluetooth settings and use the normal Connect button.');
  }

  constructor(device) {
    super();
    this.device = device;
    this.onDrop = () => this.lose();
    this.onData = (event) => this.receive(new TextDecoder('latin1').decode(event.target.value));
  }

  // The first attempt often fails on Android even when the scanner is fine.
  async #link(connectMs) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const server = await within(this.device.gatt.connect(), connectMs);
        this.device.addEventListener('gattserverdisconnected', this.onDrop);
        return server;
      } catch { this.device.gatt.disconnect(); }
    }
    throw new ScannerError('open', 'The scanner was found but would not connect. Make sure the key is ON and no other '
      + 'phone, laptop or app is using the scanner. Then try again.');
  }

  // Some scanners offer channels that lead nowhere, so a pair is kept only if it answers.
  async #attach(service, probeMs) {
    const all = await service.getCharacteristics().catch(() => []);
    const listeners = all.filter(({ properties: p }) => p.notify || p.indicate);
    const writers = all.filter(({ properties: p }) => p.write || p.writeWithoutResponse);
    for (const listener of listeners) {
      try { await listener.startNotifications(); } catch { continue; }
      listener.addEventListener('characteristicvaluechanged', this.onData);
      // A separate channel for writing is the usual layout, so those are tried first.
      for (const writer of [...writers.filter((w) => w !== listener), ...writers.filter((w) => w === listener)]) {
        this.writer = writer;
        try {
          await this.send('ATI', probeMs);
          return true;
        } catch { if (this.lost) throw silent(); }
      }
      listener.removeEventListener('characteristicvaluechanged', this.onData);
      await listener.stopNotifications().catch(() => {});
    }
    return false;
  }

  write(bytes) {
    return this.writer.properties.write ? this.writer.writeValueWithResponse(bytes) : this.writer.writeValueWithoutResponse(bytes);
  }

  async close() {
    this.device.removeEventListener('gattserverdisconnected', this.onDrop);
    this.lose();
    this.device.gatt.disconnect();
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
