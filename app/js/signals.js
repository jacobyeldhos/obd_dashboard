// Every live reading the dashboard understands: how to ask for it, decode it and explain it.
// Decoding formulas are the standard SAE J1979 (OBD-II mode 01) ones.

export const SIGNALS = {
  rpm: {
    pids: ['0C'], name: 'Engine speed', unit: 'rpm', digits: 0, fast: true,
    decode: ([a, b]) => (a * 256 + b) / 4,
    plain: 'How fast the engine is turning. A warm engine at rest should hold a steady, low speed.',
  },
  speed: {
    pids: ['0D'], name: 'Road speed', unit: 'km/h', digits: 0, fast: true,
    decode: ([a]) => a,
    plain: 'How fast the car is moving, as the engine computer sees it.',
  },
  coolant: {
    pids: ['05'], name: 'Coolant temperature', unit: '°C', digits: 0,
    decode: ([a]) => a - 40,
    limits: [{ value: 105, label: 'Getting hot' }],
    plain: 'How hot the engine is. It climbs for the first 5 to 15 minutes, then should stay level.',
  },
  voltage: {
    pids: ['42'], name: 'Battery and charging', unit: 'V', digits: 1,
    decode: ([a, b]) => (a * 256 + b) / 1000,
    limits: [{ value: 13.2, label: 'Charging from' }],
    plain: 'With the engine running this shows whether the alternator is charging the battery.',
  },
  stft: {
    pids: ['06'], name: 'Fuel correction, short term', unit: '%', digits: 1, fast: true,
    decode: ([a]) => a / 1.28 - 100,
    plain: 'The quick fuel adjustment the computer makes second by second. Jumping around zero is normal.',
  },
  ltft: {
    pids: ['07'], name: 'Fuel correction, long term', unit: '%', digits: 1,
    decode: ([a]) => a / 1.28 - 100,
    limits: [{ value: 10, label: 'High' }, { value: -10, label: 'Low' }],
    plain: 'The fuel adjustment the computer has learned. Close to zero means the mixture is right without help.',
  },
  load: {
    pids: ['04'], name: 'Engine load', unit: '%', digits: 0, fast: true,
    decode: ([a]) => a / 2.55,
    plain: 'How hard the engine is working compared with the most it can do.',
  },
  throttle: {
    pids: ['11'], name: 'Throttle opening', unit: '%', digits: 0, fast: true,
    decode: ([a]) => a / 2.55,
    plain: 'How far the air valve is open. It should follow the pedal smoothly. 10 to 20% at rest is normal.',
  },
  map: {
    pids: ['0B'], name: 'Intake manifold pressure', unit: 'kPa', digits: 0, fast: true,
    decode: ([a]) => a,
    plain: 'Pressure inside the intake. A healthy engine at rest pulls a strong vacuum, so this is low.',
  },
  maf: {
    pids: ['10'], name: 'Air flow', unit: 'g/s', digits: 1,
    decode: ([a, b]) => (a * 256 + b) / 100,
    plain: 'How much air the engine is breathing in. It rises and falls with engine speed.',
  },
  timing: {
    pids: ['0E'], name: 'Ignition timing', unit: '°', digits: 0,
    decode: ([a]) => a / 2 - 64,
    plain: 'How early each spark fires. The computer moves it all the time, so it is mostly useful to a mechanic.',
  },
  intakeTemp: {
    pids: ['0F'], name: 'Intake air temperature', unit: '°C', digits: 0,
    decode: ([a]) => a - 40,
    plain: 'Temperature of the air going into the engine. Usually a little above the outside air.',
  },
  o2Up: {
    pids: ['14'], name: 'Oxygen sensor before catalyst', unit: 'V', digits: 2, fast: true,
    decode: ([a]) => a / 200,
    plain: 'Sniffs the exhaust so the computer can adjust fuel. It should swing between about 0.1 and 0.9 V.',
  },
  o2Down: {
    pids: ['15'], name: 'Oxygen sensor after catalyst', unit: 'V', digits: 2, fast: true,
    decode: ([a]) => a / 200,
    plain: 'Checks the exhaust after it has been cleaned. A fairly steady reading is a good sign.',
  },
  lambda: {
    pids: ['24', '34'], name: 'Air-fuel ratio (lambda)', unit: '', digits: 2, fast: true,
    decode: ([a, b]) => ((a * 256 + b) * 2) / 65536,
    plain: '1.00 is the ideal mix of air and fuel. Above 1 is too much air, below 1 is too much fuel.',
  },
  fuelSystem: {
    pids: ['03'], name: 'Fuel control state', unit: '', digits: 0, hidden: true,
    decode: ([a]) => a,
    plain: 'Whether the computer is using the oxygen sensors to control fuel.',
  },
  fuelLevel: {
    pids: ['2F'], name: 'Fuel level', unit: '%', digits: 0,
    decode: ([a]) => a / 2.55,
    plain: 'How full the tank is.',
  },
  runTime: {
    pids: ['1F'], name: 'Time since engine start', unit: 's', digits: 0, hidden: true,
    decode: ([a, b]) => a * 256 + b,
    plain: 'How long the engine has been running.',
  },
};

export const formatValue = (key, value) =>
  value == null || Number.isNaN(value) ? '–' : value.toFixed(SIGNALS[key].digits);

export const withUnit = (key, value) => {
  const { unit } = SIGNALS[key];
  const gap = unit && unit !== '%' && unit !== '°' ? ' ' : '';
  return `${formatValue(key, value)}${gap}${unit}`;
};
