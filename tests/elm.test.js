import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DemoTransport } from '../app/js/demo.js';
import { decodeCodes, decodeStatus, Elm, parseReply } from '../app/js/elm.js';

const scripted = (answers) => {
  const sent = [];
  return { sent, send: async (command) => { sent.push(command); return `${answers[command] ?? (command.startsWith('AT') ? 'OK' : 'NO DATA')}\r\r>`; }, close: async () => {} };
};

test('plain replies, with echo, spaces and search text', () => {
  assert.deepEqual(parseReply('010C\r41 0C 1A F8 \r\r>', '010C').messages, ['410C1AF8']);
  assert.deepEqual(parseReply('SEARCHING...\r4100BE3EB811\r\r>').messages, ['4100BE3EB811']);
  assert.deepEqual(parseReply('SEARCHING...4100BE3EB811\r\r>').messages, ['4100BE3EB811']);
  assert.deepEqual(parseReply('BUS INIT: ...OK\r4100BE3EB811\r\r>').messages, ['4100BE3EB811']);
});

test('errors are told apart from data', () => {
  assert.equal(parseReply('NO DATA\r\r>').error, 'no-data');
  assert.equal(parseReply('SEARCHING...\rUNABLE TO CONNECT\r\r>').error, 'no-connection');
  assert.equal(parseReply('BUS INIT: ...ERROR\r\r>').error, 'no-connection');
  assert.equal(parseReply('?\r\r>').error, 'unknown-command');
});

test('long CAN replies are joined, also when a second computer answers too', () => {
  const raw = '4300\r00A\r0:430401710300\r1:04200113000000\r\r>';
  const { messages } = parseReply(raw);
  assert.deepEqual(decodeCodes(messages, '43', true), ['P0171', 'P0300', 'P0420', 'P0113']);
});

test('a long reply with a missing piece is dropped, not half-decoded', () => {
  assert.deepEqual(parseReply('00E\r0:430601710300\r1:04200113044204\r2:55\r\r>').messages.length, 1);
  assert.deepEqual(parseReply('00E\r0:430601710300\r\r>').messages, []);
});

test('fault codes on CAN and on older protocols', () => {
  assert.deepEqual(decodeCodes(['430201710300'], '43', true), ['P0171', 'P0300']);
  assert.deepEqual(decodeCodes(['43017103000000'], '43', false), ['P0171', 'P0300']);
  assert.deepEqual(decodeCodes(['4300'], '43', true), []);
  assert.deepEqual(decodeCodes(['43000000000000'], '43', false), []);
  assert.deepEqual(decodeCodes(['4301C100'], '43', true), ['U0100']);
});

test('warning light and self-tests', () => {
  const status = decodeStatus([0x82, 0x07, 0x65, 0x04]);
  assert.equal(status.light, true);
  assert.equal(status.count, 2);
  assert.deepEqual(status.monitors.filter((m) => !m.ready).map((m) => m.name), ['Fuel vapour system']);
});

test('the simulated car connects and reads back what it simulates', async () => {
  const transport = new DemoTransport('vacuum', { delay: 0 });
  const elm = new Elm(transport);
  await elm.start();
  assert.equal(elm.isCan, true);
  transport.setPhase('idle');
  const row = await elm.readRow();
  assert.ok(Math.abs(row.coolant - 91) <= 1);
  assert.ok(Math.abs(row.ltft - 19) <= 1);
  assert.ok(Math.abs(row.voltage - 14.1) <= 0.1);
  const vehicle = await elm.readVehicle();
  assert.deepEqual(vehicle.stored.codes, ['P0171']);
  assert.deepEqual(vehicle.pending.codes, ['P0300']);
  assert.equal(vehicle.freeze.code, 'P0171');
  assert.equal(vehicle.vin, 'MDDEMOCAR00000001');
  assert.equal(vehicle.status.light, true);
});

test('older protocol: codes, vehicle number and scanner voltage', async () => {
  const elm = new Elm(scripted({
    '0100': 'BUS INIT: ...OK\r4100BE1FA810', ATDPN: 'A3', ATRV: '12.4V', '0101': '410181076504', '03': '43017100000000',
    '0902': '49020100000031\r49020241424344\r49020345464748\r4902044A4B4C4D\r4902054E303132',
  }));
  await elm.start();
  assert.equal(elm.isCan, false);
  assert.equal(await elm.read('voltage'), 12.4);
  const vehicle = await elm.readVehicle();
  assert.deepEqual(vehicle.stored, { answered: true, codes: ['P0171'] });
  assert.equal(vehicle.pending.answered, false);
  assert.equal(vehicle.vin, '1ABCDEFGHJKLMN012');
});

test('a silent car gives a clear message', async () => {
  await assert.rejects(new Elm(scripted({ '0100': 'UNABLE TO CONNECT' })).start(), /key to ON/);
});

test('commands that change the car are refused and never sent', async () => {
  const transport = scripted({});
  const elm = new Elm(transport);
  for (const command of ['04', '0800', '2E1234', 'ATPP00SV00', '03\r04']) await assert.rejects(elm.command(command), /Refused/);
  assert.deepEqual(transport.sent, []);
});
