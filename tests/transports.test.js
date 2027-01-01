import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DemoTransport } from '../app/js/demo.js';
import { Elm } from '../app/js/elm.js';
import { BleTransport } from '../app/js/transports.js';

class Channel extends EventTarget {
  constructor(properties, onWrite) { super(); this.properties = properties; this.onWrite = onWrite; }
  async startNotifications() { this.on = true; }
  async stopNotifications() { this.on = false; }
  async writeValueWithResponse(bytes) { assert.ok(this.properties.write); await this.onWrite?.(bytes); }
  async writeValueWithoutResponse(bytes) { assert.ok(this.properties.writeWithoutResponse); await this.onWrite?.(bytes); }
  // Low Energy delivers at most 20 bytes at a time.
  push(text) {
    const bytes = new TextEncoder().encode(text);
    for (let i = 0; i < bytes.length; i += 20) {
      this.value = new DataView(bytes.slice(i, i + 20).buffer);
      if (this.on) this.dispatchEvent(new Event('characteristicvaluechanged'));
    }
  }
}

function fakeDevice(services, { failures = 0 } = {}) {
  const device = new EventTarget();
  device.attempts = 0;
  device.gatt = {
    async connect() {
      if (device.attempts++ < failures) throw new Error('GATT error 133');
      return { getPrimaryServices: async () => services.map((channels) => ({ getCharacteristics: async () => channels })) };
    },
    disconnect() { device.closed = true; },
  };
  return device;
}

function scanner(writeProperties) {
  const car = new DemoTransport('speedo', { delay: 0 });
  car.setPhase('idle');
  const notify = new Channel({ notify: true });
  const write = new Channel(writeProperties, async (bytes) => notify.push(await car.send(new TextDecoder().decode(bytes).trim())));
  return [notify, write];
}
const quick = { probeMs: 30, connectMs: 200 };

for (const properties of [{ write: true }, { writeWithoutResponse: true }]) {
  test(`Low Energy scanner reads codes (${Object.keys(properties)[0]})`, async () => {
    const elm = new Elm(await BleTransport.open(fakeDevice([scanner(properties)]), quick));
    await elm.start();
    assert.deepEqual((await elm.readCodes('03')).codes, ['P0500']);
    assert.equal((await elm.readVehicle()).vin, 'MDDEMOCAR00000001');
  });
}

test('channels that never answer are skipped, and a failed first attempt is retried', async () => {
  const dead = [new Channel({ notify: true, write: true })];
  const device = fakeDevice([dead, scanner({ write: true })], { failures: 1 });
  const transport = await BleTransport.open(device, quick);
  assert.equal(device.attempts, 2);
  assert.equal(dead[0].on, false);
  assert.match(await transport.send('ATRV', 200), /V/);
});

test('a scanner using one channel both ways works', async () => {
  const car = new DemoTransport('healthy', { delay: 0 });
  const both = new Channel({ notify: true, writeWithoutResponse: true }, async (bytes) => both.push(await car.send(new TextDecoder().decode(bytes).trim())));
  const transport = await BleTransport.open(fakeDevice([[both]]), quick);
  assert.match(await transport.send('ATRV', 200), /V/);
});

test('other Bluetooth devices are refused and released', async () => {
  const device = fakeDevice([]);
  await assert.rejects(BleTransport.open(device, quick), /did not answer like a scanner/);
  assert.equal(device.closed, true);
});

test('a scanner that cannot be reached is reported', async () => {
  await assert.rejects(BleTransport.open(fakeDevice([], { failures: 9 }), quick), /would not connect/);
});

test('a dropped Low Energy link ends the waiting command at once', async () => {
  const [notify, write] = scanner({ write: true });
  const device = fakeDevice([[notify, write]]);
  const transport = await BleTransport.open(device, quick);
  write.onWrite = null;
  const waiting = transport.send('010C', 5000);
  device.dispatchEvent(new Event('gattserverdisconnected'));
  await assert.rejects(waiting, /stopped answering/);
  await assert.rejects(transport.send('010C', 5000), /stopped answering/);
});
