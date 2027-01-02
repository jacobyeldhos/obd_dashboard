// Turns readings and codes into findings a beginner can act on.
// Limits are common rules of thumb for non-turbo petrol engines, not your maker's exact figures.
import { explainCode } from './codes.js';
import { withUnit } from './signals.js';

export const LEVELS = {
  stop: { rank: 4, label: 'Stop driving', icon: '✕' },
  soon: { rank: 3, label: 'Fix soon', icon: '!!' },
  watch: { rank: 2, label: 'Keep an eye on it', icon: '!' },
  info: { rank: 1, label: 'Good to know', icon: 'i' },
  ok: { rank: 0, label: 'Looks fine', icon: '✓' },
};

export const SYMPTOMS = {
  mileage: { name: 'Poor mileage', hidden: 'Low tyre pressure, dragging brakes, a clogged air filter, short trips and heavy traffic do not show up on a scanner.' },
  idle: { name: 'Shakes or runs rough at rest', hidden: 'Worn engine mounts and old spark plugs can cause this without a code.' },
  power: { name: 'Weak pickup', hidden: 'A slipping clutch, a clogged air or fuel filter, a blocked exhaust or dragging brakes may not show up on a scanner.' },
  jerk: { name: 'Jerks while driving', hidden: 'Spark plugs, plug leads, clutch wear or dirty fuel can cause this without a code.' },
  start: { name: 'Hard to start', hidden: 'A weak battery, a worn starter motor or falling fuel pressure may look fine once the engine is running.' },
  stall: { name: 'Stalls or switches off', hidden: 'A dirty throttle body, a failing fuel pump or a loose wire may only show up at the moment it happens.' },
  hot: { name: 'Runs hot', hidden: 'Check the coolant level when the engine is cold. Leaks and a fan that does not start need to be looked at directly.' },
  smell: { name: 'Petrol smell or smoke', hidden: 'A strong petrol smell can mean a leak. Do not drive, and have the fuel lines checked at once.' },
  battery: { name: 'Battery or electrical trouble', hidden: 'An old battery can show a good voltage and still fail. Workshops can do a load test in minutes.' },
  speedo: { name: 'Speedometer not working', hidden: 'To narrow it down, record a short drive on the Live screen. If the scanner sees your speed but the needle stays dead, the fault is in the speedometer or its wiring, not the sensor.' },
  noise: { name: 'Strange noise', hidden: 'A scanner cannot hear noises. Note when it happens (turning, braking, over bumps, with speed) and tell a mechanic.' },
};

const median = (values) => {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const pick = (rows, key) => rows.map((r) => r[key]).filter((v) => v !== undefined);
const spread = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * 0.9)] - sorted[Math.floor(sorted.length * 0.1)];
};
const MIN_ROWS = 5;
const DRIVEN = ['drive', 'import'];
const WARM = 75;

export const isRunning = (row) => row.rpm > 300;
const isStill = (row) => !(row.speed > 0);
const isWarm = (row) => row.coolant >= WARM;
const isResting = (row) => isRunning(row) && row.rpm < 1300 && isStill(row) && !(row.throttle > 30);
// Fuel corrections only mean something while the oxygen sensors are in control.
const sensorsInControl = (row) => row.fuelSystem === undefined || row.fuelSystem === 2;
const trims = (rows) => rows.filter(sensorsInControl)
  .filter((r) => r.ltft !== undefined && r.stft !== undefined).map((r) => r.ltft + r.stft);

export function measure(rows) {
  const running = rows.filter(isRunning);
  const off = rows.filter((r) => r.rpm !== undefined && r.rpm < 50);
  const idle = running.filter((r) => isWarm(r) && isResting(r));
  const held = running.filter((r) => isWarm(r) && isStill(r) && r.rpm >= 1800 && r.rpm <= 3200);
  const enough = (values) => (values.length >= MIN_ROWS ? values : []);
  const idleSpeeds = enough(pick(idle, 'rpm'));
  const coolant = pick(rows, 'coolant');
  return {
    restVoltage: median(pick(off, 'voltage')),
    runVoltage: median(enough(pick(running, 'voltage'))),
    maxCoolant: coolant.length ? Math.max(...coolant) : undefined,
    lastCoolant: coolant.at(-1),
    lastRunTime: pick(running, 'runTime').at(-1),
    idleRpm: median(idleSpeeds),
    idleWobble: idleSpeeds.length ? spread(idleSpeeds) : undefined,
    idleTrim: median(enough(trims(idle))),
    heldTrim: median(enough(trims(held))),
    idleMap: median(enough(pick(idle, 'map'))),
    o2Held: enough(pick(held.length >= 8 ? held : [], 'o2Up')),
    idleRows: idle.length,
    heldRows: held.length,
    runningRows: running.length,
  };
}

const finding = (level, id, title, meaning, action, evidence, symptoms = []) =>
  ({ level, id, title, meaning, action, evidence, symptoms });

const round = (n, digits = 0) => n.toFixed(digits);
const signed = (n) => `${n > 0 ? '+' : ''}${round(n)}%`;

function checkCoolant(m, out) {
  if (m.maxCoolant === undefined) return;
  const evidence = `Highest coolant temperature: ${round(m.maxCoolant)} °C`;
  if (m.maxCoolant >= 110) {
    out.push(finding('stop', 'coolant', 'The engine is overheating',
      'The coolant is far hotter than it should be. Overheating can ruin an engine within minutes.',
      'Switch off and let it cool for at least 30 minutes. Never open the coolant cap while hot. Have the coolant level, fan, thermostat and water pump checked before driving.',
      evidence, ['hot', 'power']));
  } else if (m.maxCoolant >= 105) {
    out.push(finding('soon', 'coolant', 'The engine runs hotter than usual',
      'Most petrol engines settle between 80 and 105 °C. This is just above that.',
      'Check the coolant level when the engine is cold, and that the fan starts in traffic. Have it looked at before a long trip.',
      evidence, ['hot']));
  } else if (m.lastCoolant < 70 && m.lastRunTime > 1200) {
    out.push(finding('watch', 'coolant', 'The engine is not warming up fully',
      'After 20 minutes of running it should be above 75 °C. A cold engine burns more petrol and wears faster.',
      'Ask for the thermostat to be checked. It is a cheap part and often the cause.',
      `Coolant at ${round(m.lastCoolant)} °C after ${round(m.lastRunTime / 60)} minutes`, ['mileage', 'start']));
  } else if (m.runningRows && m.lastCoolant >= WARM) {
    out.push(finding('ok', 'coolant', 'Engine temperature', 'The engine warms up and stays in its normal range.', '', evidence, ['hot']));
  }
}

function checkVoltage(m, out) {
  if (m.runVoltage !== undefined) {
    const evidence = `${round(m.runVoltage, 1)} V with the engine running`;
    if (m.runVoltage > 15.1) {
      out.push(finding('soon', 'charging', 'The battery is being overcharged',
        'Voltage this high can damage the battery and electronics.',
        'Have the alternator and its voltage regulator tested soon.', evidence, ['battery']));
    } else if (m.runVoltage < 12.7) {
      out.push(finding('soon', 'charging', 'The battery is not being charged',
        'With the engine running the alternator should lift the voltage to about 13.5 to 14.7 V. It does not, so the car may be running off the battery and could stop.',
        'Have the alternator, its belt and the battery terminals tested soon. Until then avoid long trips, and keep lights and A/C use low.',
        evidence, ['battery', 'start', 'stall']));
    } else if (m.runVoltage < 13.2) {
      out.push(finding('watch', 'charging', 'Charging voltage is a little low',
        'Usually it is 13.5 to 14.7 V. Some newer cars lower it on purpose to save fuel, and these scanners can read up to 0.3 V off.',
        'Measure again with headlights on. If it stays low or starting gets slower, ask for an alternator test.', evidence, ['battery', 'start']));
    } else {
      out.push(finding('ok', 'charging', 'Battery charging', 'The alternator is charging the battery normally.', '', evidence, ['battery']));
    }
  }
  if (m.restVoltage !== undefined) {
    const evidence = `${round(m.restVoltage, 1)} V with the engine off`;
    if (m.restVoltage < 11.9) {
      out.push(finding('soon', 'battery', 'The battery is nearly flat',
        'A healthy battery shows about 12.4 to 12.7 V with the engine off. This one may fail to start the car.',
        'Charge it and ask for a load test. If it is over 4 years old it may need replacing.', evidence, ['battery', 'start']));
    } else if (m.restVoltage < 12.3) {
      out.push(finding('watch', 'battery', 'The battery is a little low',
        'About 12.4 to 12.7 V is healthy. Short trips, or having the key on for a few minutes, can also lower it.',
        'Take a longer drive and check again after the car has stood overnight.', evidence, ['battery', 'start']));
    } else {
      out.push(finding('ok', 'battery', 'Battery at rest', 'The battery holds a healthy voltage with the engine off.', '', evidence, ['battery', 'start']));
    }
  }
}

function checkFuel(m, out) {
  const { idleTrim, heldTrim } = m;
  const values = [idleTrim, heldTrim].filter((v) => v !== undefined);
  if (!values.length) return;
  const evidence = [idleTrim !== undefined && `${signed(idleTrim)} at rest`, heldTrim !== undefined && `${signed(heldTrim)} at 2,500 rpm`]
    .filter(Boolean).join(', ').replace(/^/, 'Fuel correction: ');
  const worst = values.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
  const level = Math.abs(worst) >= 20 ? 'soon' : 'watch';
  const related = ['mileage', 'idle', 'power', 'jerk', 'stall'];
  if (Math.abs(worst) <= 10) {
    out.push(finding('ok', 'fuel', 'Air and fuel mixture', 'The engine gets close to the right amount of fuel without much correction.', '', evidence, related));
  } else if (worst < 0) {
    out.push(finding(level, 'fuel', 'The engine is getting too much fuel',
      'The computer has to cut fuel by more than it should. This usually means wasted petrol.',
      'Ask for a check of the air filter, a leaking injector, fuel pressure, and the fuel vapour (purge) valve.', evidence, [...related, 'smell']));
  } else if (heldTrim !== undefined && idleTrim > 10 && heldTrim < idleTrim - 7) {
    out.push(finding(level, 'fuel', 'Air is probably leaking into the engine',
      'The computer adds a lot of extra fuel at rest but much less at higher speed. That pattern is typical of a cracked hose or a leaking seal after the air filter.',
      'Ask for a smoke test of the intake, which finds such leaks quickly. Old rubber hoses are often a cheap repair.', evidence, related));
  } else if (heldTrim !== undefined && heldTrim > 10) {
    out.push(finding(level, 'fuel', 'The engine is not getting enough fuel',
      'The computer has to add extra fuel, also at higher engine speed. That points to weak fuel supply or a dirty air flow sensor.',
      'Ask for a fuel pressure test, and for the fuel filter and air flow sensor to be checked.', evidence, related));
  } else {
    out.push(finding(level, 'fuel', 'The engine needs extra fuel to run right',
      'The computer adds more fuel than it should. An air leak or weak fuel supply can cause this.',
      'Repeat the check-up with the 2,500 rpm step, which helps to tell those two apart.', evidence, related));
  }
}

function checkIdle(m, out, driven) {
  if (m.idleRpm === undefined) return;
  const evidence = `${round(m.idleRpm)} rpm at rest, varying by ${round(m.idleWobble)} rpm`;
  const related = ['idle', 'stall', 'jerk'];
  // On a drive the engine speed falls every time the car stops, so only a parked check-up can judge this.
  if (m.idleWobble > 100 && !driven) {
    out.push(finding('watch', 'idle', 'The engine speed is unsteady at rest',
      'A warm engine should hold its speed within about 50 rpm. The A/C switching on and off can also cause this.',
      'Repeat with the A/C off. If it is still unsteady, ask for spark plugs, air leaks and a dirty throttle body to be checked.', evidence, related));
  } else if (m.idleRpm > 1050) {
    out.push(finding('watch', 'idle', 'The engine rests too fast',
      'Most warm petrol engines rest between 600 and 950 rpm. Running the A/C raises this a little.',
      'Repeat with the A/C off. If it is still fast, ask for an air leak check and a throttle body clean.', evidence, [...related, 'mileage']));
  } else if (m.idleRpm < 550) {
    out.push(finding('watch', 'idle', 'The engine rests too slowly',
      'Most warm petrol engines rest between 600 and 950 rpm. Too slow can make the car shake or stall.',
      'Ask for the throttle body to be cleaned.', evidence, related));
  } else {
    out.push(finding('ok', 'idle', 'Engine speed at rest', 'The engine holds a steady, normal speed.', '', evidence, related));
  }
}

function checkVacuum(m, out) {
  if (m.idleMap === undefined || m.idleRpm === undefined) return;
  const evidence = `${round(m.idleMap)} kPa at rest`;
  if (m.idleMap > 55) {
    out.push(finding('watch', 'vacuum', 'The engine pulls a weak vacuum',
      'At rest this is usually 25 to 45 kPa for a petrol engine without a turbo. Higher can mean an air leak, late valve timing or worn cylinders.',
      'If the engine also shakes or feels weak, ask for an air leak check and a compression test.', evidence, ['idle', 'power', 'mileage']));
  } else {
    out.push(finding('ok', 'vacuum', 'Engine vacuum', 'The engine breathes normally at rest.', '', evidence, ['idle', 'power']));
  }
}

function checkOxygen(m, out) {
  if (m.o2Held.length < 8) return;
  const low = Math.min(...m.o2Held);
  const high = Math.max(...m.o2Held);
  const evidence = `Moved between ${round(low, 2)} and ${round(high, 2)} V at 2,500 rpm`;
  if (high - low < 0.25) {
    out.push(finding('watch', 'oxygen', 'The front oxygen sensor hardly moves',
      'It should swing between about 0.1 and 0.9 V. A lazy sensor can raise fuel use. Some cars report this sensor in another way, so treat this as a hint.',
      'Ask for the sensor signal to be checked before you replace it.', evidence, ['mileage', 'smell']));
  } else {
    out.push(finding('ok', 'oxygen', 'Front oxygen sensor', 'The sensor reacts as it should.', '', evidence, ['mileage']));
  }
}

// Only a drive can show whether the computer sees road speed.
function checkSpeed(rows, symptoms, out) {
  const speeds = pick(rows, 'speed');
  if (!speeds.length) return;
  const top = Math.max(...speeds);
  // Revving while parked hardly loads the engine, so this much load means the car was really pulling.
  const pulling = rows.filter((r) => r.rpm > 1800 && r.load > 45 && r.speed !== undefined);
  if (top === 0 && pulling.length >= 8) {
    out.push(finding('soon', 'speed', 'The car\'s computer does not see any road speed',
      'The engine was clearly pulling the car, yet the speed signal stayed at zero. The problem is before the computer: the speed sensor, its plug or its wiring. On some cars a faulty speedometer can also block the signal.',
      'Ask for the plug on the speed sensor, usually on the gearbox, to be checked first.',
      `0 km/h for the whole drive, with the engine up to ${round(Math.max(...pick(rows, 'rpm')))} rpm`, ['speedo']));
  } else if (top > 10 && symptoms.includes('speedo')) {
    out.push(finding('soon', 'speed', 'The speed signal works, so the speedometer itself is the suspect',
      'The engine computer saw the car\'s speed during this drive. If the needle stayed dead, the sensor is probably fine.',
      'Ask for the instrument cluster, its plug and its fuse to be checked, before paying for a speed sensor.',
      `The computer saw up to ${round(top)} km/h`, ['speedo']));
  } else if (top > 10) {
    out.push(finding('ok', 'speed', 'Road speed signal', 'The engine computer sees how fast the car moves.', '', `Up to ${round(top)} km/h`, ['speedo']));
  }
}

function checkCodes(vehicle, out) {
  if (!vehicle) return;
  const { stored, pending, permanent, status, freeze } = vehicle;
  const seen = new Set();
  const add = (codes, kind) => {
    for (const code of codes) {
      if (seen.has(code)) continue;
      seen.add(code);
      const info = explainCode(code);
      const possible = kind !== 'stored';
      // A possible fault has been noticed once; the car has not confirmed it yet.
      const level = kind === 'pending' && info.level === 'soon' ? 'watch' : info.level;
      let evidence = { stored: 'Confirmed by the car', pending: 'Noticed by the car but not confirmed yet', permanent: 'Kept by the car until it has checked the repair itself' }[kind];
      if (freeze?.code === code) {
        const at = Object.entries(freeze.values).filter(([key]) => ['rpm', 'speed', 'coolant'].includes(key)).map(([key, v]) => withUnit(key, v));
        if (at.length) evidence += `. When it happened: ${at.join(', ')}`;
      }
      out.push({ ...finding(level, `code-${code}`, info.title, info.meaning, info.action, evidence, info.symptoms), code, possible });
    }
  };
  add(stored.codes, 'stored');
  add(pending.codes, 'pending');
  add(permanent.codes, 'permanent');

  if (status?.light && !stored.codes.length) {
    out.push(finding('soon', 'light', 'The engine light is on, but its code could not be read',
      'The car says there is a fault, but did not give the code to this scanner.',
      'Run the check-up once more. If it still shows nothing, a workshop scanner can read it.', `The car reports ${status.count} stored fault${status.count === 1 ? '' : 's'}`));
  } else if (!status && !stored.answered) {
    out.push(finding('info', 'codes', 'Fault codes could not be read',
      'The car did not answer the question, so this check-up cannot tell whether there are any codes.',
      'Run the check-up again with the key fully ON.', 'No answer from the car'));
  } else if (!seen.size) {
    out.push(finding('ok', 'codes', 'Fault codes', 'The engine computer has no stored or possible faults.', '', 'No codes found'));
  }

  const notReady = status?.monitors.filter((monitor) => !monitor.ready) ?? [];
  if (notReady.length) {
    const recent = vehicle.kmSinceCleared !== undefined ? ` Codes were last erased ${vehicle.kmSinceCleared} km ago.` : '';
    out.push(finding('info', 'monitors', 'The car has not finished testing itself',
      `Some self-tests are still waiting, so a fault could be hidden for now. This is normal after codes are erased or the battery is disconnected.${recent}`,
      'Drive normally for a few days, both in town and on open roads, then check again.',
      `Waiting: ${notReady.map((monitor) => monitor.name.toLowerCase()).join(', ')}`));
  }
}

export function analyse({ rows, vehicle, kind, symptoms = [] }) {
  const metrics = measure(rows);
  const findings = [];
  checkCodes(vehicle, findings);
  checkCoolant(metrics, findings);
  checkVoltage(metrics, findings);
  checkFuel(metrics, findings);
  checkIdle(metrics, findings, DRIVEN.includes(kind));
  if (DRIVEN.includes(kind)) checkSpeed(rows, symptoms, findings);
  checkVacuum(metrics, findings);
  checkOxygen(metrics, findings);
  findings.sort((a, b) => LEVELS[b.level].rank - LEVELS[a.level].rank);

  const problems = findings.filter((f) => LEVELS[f.level].rank >= 2);
  const level = problems[0]?.level ?? (findings.some((f) => f.level === 'ok') ? 'ok' : 'info');
  const skipped = [];
  if (!vehicle) skipped.push('fault codes (not part of an imported file)');
  if (!metrics.runningRows) skipped.push('everything that needs the engine running');
  else if (!metrics.idleRows) skipped.push('fuel, engine speed and vacuum at rest (the engine was not warm and at rest for long enough)');
  if (metrics.runningRows && metrics.heldRows < MIN_ROWS) skipped.push('fuel at 2,500 rpm');
  return { level, findings, problems, metrics, skipped };
}

export function headline({ level, problems }) {
  const urgent = problems.filter((f) => f.level === level).length;
  const count = urgent === 1 ? '1 thing' : `${urgent} things`;
  return {
    stop: 'Do not drive until this is checked',
    soon: `Get ${count} looked at soon`,
    watch: `No urgent problem, but ${count} to watch`,
    info: 'Not enough information for a verdict',
    ok: 'No problems found',
  }[level];
}

const engineTime = (minutes) => (minutes < 120 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`);

// What the car itself remembers about when a fault began. It can support or rule out a date, never a motive.
export function timeline({ vehicle }, { serviceDate } = {}) {
  if (!vehicle) return null;
  const { stored, status, freeze, kmWithLight, kmSinceCleared, minutesWithLight, minutesSinceCleared, warmupsSinceCleared } = vehicle;
  if (!status?.light && !stored.codes.length) return null;
  const noSpeed = stored.codes.some((code) => /^P050[0-3]$/.test(code));
  // Without road speed the distance counters stand still, so a zero there says nothing about time.
  const stuck = noSpeed && kmSinceCleared === 0;
  const since = (minutes, km, warmups) => [minutes !== undefined && `${engineTime(minutes)} of engine running`,
    warmups !== undefined && `${warmups}${warmups === 255 ? ' or more' : ''} engine warm-up${warmups === 1 ? '' : 's'}`,
    km !== undefined && !(noSpeed && km === 0) && `${km} km`].filter(Boolean).join(', or ');
  const facts = [];
  const lit = since(minutesWithLight, kmWithLight);
  if (status?.light && lit) facts.push(['Warning light has been on for', lit]);
  const cleared = since(minutesSinceCleared, kmSinceCleared, warmupsSinceCleared);
  if (cleared) facts.push(['Fault memory was last erased', `${cleared} ago`]);
  if (freeze) {
    const at = ['speed', 'rpm', 'coolant'].filter((key) => freeze.values[key] !== undefined).map((key) => withUnit(key, freeze.values[key]));
    if (at.length) facts.push([`When ${freeze.code} was recorded`, at.join(', ')]);
  }
  const service = serviceDate ? new Date(`${serviceDate}T00:00`) : null;
  if (service && !Number.isNaN(service.getTime())) facts.push(['Your last service', service.toLocaleDateString()]);
  if (stuck) facts.push(['Distance counted since then', '0 km (counter is not moving)']);
  return {
    facts,
    known: Boolean(lit && status?.light) || Boolean(cleared),
    warning: stuck
      ? 'The distance counter has stood at 0 km since the fault memory was last erased. That suggests the speed signal was already missing then and has not worked since. Erasing codes or disconnecting the battery, for example during a service, resets this memory.'
      : noSpeed && (kmWithLight || kmSinceCleared) ? 'The speed signal is faulty, so the distances may be too low. Trust the engine running time more.' : '',
  };
}

// Verdict for a single live reading, given the rest of the same moment.
export function judge(key, row) {
  const v = row[key];
  if (v === undefined) return null;
  const running = isRunning(row);
  const say = (level, text) => ({ level, text });
  switch (key) {
    case 'coolant':
      if (v >= 110) return say('stop', 'Overheating: stop safely');
      if (v >= 105) return say('soon', 'Hotter than usual');
      return v >= WARM ? say('ok', 'Normal') : say('info', 'Still warming up');
    case 'voltage':
      if (!running) return v < 11.9 ? say('soon', 'Battery nearly flat') : v < 12.3 ? say('watch', 'A little low') : say('ok', 'Battery fine');
      if (v > 15.1) return say('soon', 'Too high');
      return v < 12.7 ? say('soon', 'Not charging') : v < 13.2 ? say('watch', 'A little low') : say('ok', 'Charging');
    case 'rpm':
      if (!running) return say('info', 'Engine off');
      if (!isWarm(row) || !isResting(row)) return null;
      return v > 1050 ? say('watch', 'Fast for rest') : v < 550 ? say('watch', 'Slow for rest') : say('ok', 'Normal at rest');
    case 'ltft':
      if (!running || !isWarm(row)) return null;
      return Math.abs(v) >= 20 ? say('soon', v > 0 ? 'Adding a lot of fuel' : 'Cutting a lot of fuel')
        : Math.abs(v) > 10 ? say('watch', v > 0 ? 'Adding extra fuel' : 'Cutting fuel') : say('ok', 'Normal');
    case 'map':
      if (!isWarm(row) || !isResting(row)) return null;
      return v > 55 ? say('watch', 'Weak vacuum') : say('ok', 'Normal at rest');
    default: return null;
  }
}

export function mechanicSummary(scan, profile = {}) {
  const { findings, problems } = analyse(scan);
  const car = [profile.make, profile.model, profile.year].filter(Boolean).join(' ') || 'Petrol car';
  const lines = [`${car}${scan.odometer ? `, ${scan.odometer} km` : ''}`, `Scanned ${new Date(scan.createdAt).toLocaleString()}`, ''];
  if (scan.symptoms?.length) lines.push(`What I notice: ${scan.symptoms.map((id) => SYMPTOMS[id].name.toLowerCase()).join(', ')}`, '');
  lines.push(problems.length ? 'Found:' : 'The scan found no problems.');
  for (const f of problems) lines.push(`- ${f.code ? `${f.code}: ` : ''}${f.title} (${f.evidence})`);
  const history = timeline(scan, profile);
  if (history?.facts.length) lines.push('', 'Timing, as remembered by the car:', ...history.facts.map(([name, value]) => `- ${name}: ${value}`));
  if (history?.warning) lines.push(`- ${history.warning}`);
  const notes = findings.filter((f) => f.level === 'info');
  if (notes.length) lines.push('', 'Also:', ...notes.map((f) => `- ${f.title} (${f.evidence})`));
  const fine = findings.filter((f) => f.level === 'ok');
  if (fine.length) lines.push('', 'Measured and normal:', ...fine.map((f) => `- ${f.title}: ${f.evidence}`));
  return lines.join('\n');
}
