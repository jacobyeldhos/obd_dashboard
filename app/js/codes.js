// Plain-language meanings for the standard (shared by all makes) petrol fault codes.
// Each group: urgency, what it means for the driver, what to do, and related symptoms.

const GROUPS = {
  misfire: {
    level: 'soon', symptoms: ['idle', 'power', 'jerk', 'mileage', 'start'],
    meaning: 'One or more cylinders are not burning fuel properly. Driving on with a misfire can destroy the catalytic converter, which is expensive.',
    action: 'If the engine light is flashing, stop driving. Otherwise drive gently to a mechanic. Ask them to check spark plugs and ignition coils first, then injectors.',
  },
  lean: {
    level: 'soon', symptoms: ['idle', 'power', 'jerk', 'mileage', 'stall'],
    meaning: 'The engine is getting too much air or too little fuel.',
    action: 'Ask for a check for air leaks in the intake hoses (a smoke test finds them), then a dirty air flow sensor, then fuel pressure.',
  },
  rich: {
    level: 'soon', symptoms: ['mileage', 'smell', 'idle'],
    meaning: 'The engine is getting too much fuel or too little air. This wastes petrol and can damage the catalytic converter.',
    action: 'Ask for a check of the air filter, a leaking injector, fuel pressure and the oxygen sensor.',
  },
  airflow: {
    level: 'soon', symptoms: ['power', 'mileage', 'idle', 'jerk', 'stall'],
    meaning: 'The sensor that measures air going into the engine gives a doubtful reading, so the computer has to guess the fuel.',
    action: 'Check the air filter and the sensor plug first. Cleaning the sensor with the proper spray often helps before you buy a new one.',
  },
  temperature: {
    level: 'watch', symptoms: ['start', 'mileage', 'hot'],
    meaning: 'A temperature sensor gives a doubtful reading, or the engine is not warming up as it should.',
    action: 'Watch the temperature gauge. Ask for a check of the thermostat, the coolant level, and the sensor and its wiring.',
  },
  overheating: {
    level: 'stop', symptoms: ['hot'],
    meaning: 'The computer recorded the engine getting too hot. Overheating can ruin an engine within minutes.',
    action: 'Stop and let it cool for at least 30 minutes. Never open the coolant cap while hot. Have the coolant, fan, thermostat and water pump checked before driving again.',
  },
  throttle: {
    level: 'soon', symptoms: ['power', 'stall', 'jerk', 'idle'],
    meaning: 'The accelerator pedal or the electronic air valve gives a doubtful signal. The car may limit its power to protect itself.',
    action: 'Drive gently. Ask for the throttle body to be cleaned and its plug and the pedal sensor to be checked.',
  },
  oxygen: {
    level: 'watch', symptoms: ['mileage', 'idle', 'smell'],
    meaning: 'A sensor in the exhaust that helps set the fuel is slow or not working. The car usually still drives, but uses more fuel.',
    action: 'Not urgent. Ask for its wiring and the exhaust to be checked for leaks before replacing the sensor.',
  },
  injector: {
    level: 'soon', symptoms: ['idle', 'power', 'start', 'jerk'],
    meaning: 'There is a fault with a fuel injector or its wiring, so a cylinder may not get the right fuel.',
    action: 'Ask for the injector plug and wiring to be tested before the injector is replaced.',
  },
  fuelSupply: {
    level: 'soon', symptoms: ['start', 'power', 'stall', 'jerk'],
    meaning: 'Fuel pressure or the fuel pump circuit is not as expected.',
    action: 'Ask for a fuel pressure test, then a check of the pump relay and filter. The car could stall, so avoid long trips.',
  },
  ignition: {
    level: 'soon', symptoms: ['idle', 'power', 'start', 'jerk'],
    meaning: 'There is a fault with an ignition coil or its wiring, so a cylinder may not fire.',
    action: 'Ask for the coil to be swapped with another cylinder to confirm the fault before buying a new one.',
  },
  knock: {
    level: 'watch', symptoms: ['power', 'mileage'],
    meaning: 'The sensor that listens for harmful knocking in the engine is not giving a proper signal. The computer plays safe, which can cost power and mileage.',
    action: 'Ask for the plug and wiring of the knock sensor to be checked first, and that the sensor is bolted on tightly. Use good fuel. If you hear a metallic rattle when you accelerate, ease off and have it checked soon.',
  },
  position: {
    level: 'soon', symptoms: ['start', 'stall', 'jerk'],
    meaning: 'A sensor that tells the computer where the engine is in its cycle has a fault. It can cause sudden stalling or no start.',
    action: 'Have it checked soon and avoid fast roads until then. Start with the sensor plug and wiring.',
  },
  camTiming: {
    level: 'soon', symptoms: ['power', 'idle', 'mileage', 'start'],
    meaning: 'The system that adjusts valve timing is not reaching the position the computer asked for.',
    action: 'Check the engine oil level today, as low or old oil is a common cause. Then ask for the timing control valve to be checked.',
  },
  egr: {
    level: 'watch', symptoms: ['idle', 'power'],
    meaning: 'The valve that feeds a little exhaust back into the engine is stuck or blocked.',
    action: 'Not urgent. Ask for the valve to be cleaned before it is replaced.',
  },
  catalyst: {
    level: 'watch', symptoms: ['mileage', 'power', 'smell'],
    meaning: 'The catalytic converter does not seem to be cleaning the exhaust well enough. The car usually still drives, but may fail an emissions test.',
    action: 'Do not rush to replace it, as it is expensive. Ask for exhaust leaks, misfires and the oxygen sensors to be ruled out first.',
  },
  vapour: {
    level: 'watch', symptoms: ['smell', 'start'],
    meaning: 'The system that keeps petrol vapour from escaping has a leak or a sticking valve. It does not harm the engine.',
    action: 'Tighten the fuel cap until it clicks and drive for a few days. If the code stays, have the vapour hoses and purge valve checked.',
  },
  fan: {
    level: 'soon', symptoms: ['hot'],
    meaning: 'The engine cooling fan has an electrical fault. The engine may overheat in slow traffic.',
    action: 'Watch the temperature gauge, avoid heavy traffic, and have the fan, its fuse and its relay checked soon.',
  },
  speed: {
    level: 'soon', symptoms: ['speedo', 'idle', 'stall'],
    meaning: 'The engine computer is not getting a proper road speed signal. This often goes together with a dead speedometer.',
    action: 'Ask for the plug on the speed sensor, usually on the gearbox, to be checked first. A loose, dirty or damaged plug is a cheap fix. Then check the wiring, the sensor and the speedometer itself. Until it is fixed, judge your speed with care.',
  },
  idle: {
    level: 'watch', symptoms: ['idle', 'stall', 'mileage'],
    meaning: 'The engine cannot hold the resting speed the computer wants.',
    action: 'Ask for the throttle body to be cleaned and for a check for air leaks.',
  },
  oil: {
    level: 'stop', symptoms: [],
    meaning: 'The oil pressure signal is wrong. If pressure really is low, the engine can be ruined within minutes.',
    action: 'Switch off and check the oil level now. If a red oil light is on, do not drive: have the car towed.',
  },
  electrical: {
    level: 'soon', symptoms: ['battery', 'start'],
    meaning: 'The electrical supply voltage is outside its normal range.',
    action: 'Ask for a battery and alternator test, and for the battery terminals to be cleaned and tightened.',
  },
  computer: {
    level: 'soon', symptoms: ['start', 'stall', 'power'],
    meaning: 'The engine computer reports an internal problem or lost settings. A weak battery is a frequent cause.',
    action: 'Have the battery and its connections tested first. Get a second opinion before paying for a new computer.',
  },
  gearbox: {
    level: 'soon', symptoms: ['jerk', 'power'],
    meaning: 'The gearbox control has reported a fault.',
    action: 'Drive gently. Ask for the gearbox fluid level and condition to be checked first.',
  },
  network: {
    level: 'soon', symptoms: ['start', 'battery'],
    meaning: 'Two of the car\'s computers have trouble talking to each other.',
    action: 'Check the battery first, since low voltage often causes this. Then have the wiring and fuses checked.',
  },
};

const TITLES = {
  P0010: ['camTiming', 'Valve timing control fault (bank 1)'], P0011: ['camTiming', 'Valve timing too far advanced (bank 1)'],
  P0012: ['camTiming', 'Valve timing too far delayed (bank 1)'], P0014: ['camTiming', 'Exhaust valve timing too far advanced'],
  P0016: ['camTiming', 'Crankshaft and camshaft are out of step'], P0030: ['oxygen', 'Front oxygen sensor heater fault'],
  P0036: ['oxygen', 'Rear oxygen sensor heater fault'],
  P0087: ['fuelSupply', 'Fuel pressure too low'], P0088: ['fuelSupply', 'Fuel pressure too high'],
  P0100: ['airflow', 'Air flow sensor fault'], P0101: ['airflow', 'Air flow reading does not make sense'],
  P0102: ['airflow', 'Air flow signal too low'], P0103: ['airflow', 'Air flow signal too high'],
  P0105: ['airflow', 'Manifold pressure sensor fault'], P0106: ['airflow', 'Manifold pressure does not make sense'],
  P0107: ['airflow', 'Manifold pressure signal too low'], P0108: ['airflow', 'Manifold pressure signal too high'],
  P0110: ['temperature', 'Intake air temperature sensor fault'], P0112: ['temperature', 'Intake air temperature signal too low'],
  P0113: ['temperature', 'Intake air temperature signal too high'], P0115: ['temperature', 'Coolant temperature sensor fault'],
  P0116: ['temperature', 'Coolant temperature does not make sense'], P0117: ['temperature', 'Coolant temperature signal too low'],
  P0118: ['temperature', 'Coolant temperature signal too high'], P0120: ['throttle', 'Throttle position sensor fault'],
  P0121: ['throttle', 'Throttle position does not make sense'], P0122: ['throttle', 'Throttle position signal too low'],
  P0123: ['throttle', 'Throttle position signal too high'], P0125: ['temperature', 'Engine takes too long to warm up'],
  P0128: ['temperature', 'Engine stays too cool (thermostat)'], P0130: ['oxygen', 'Front oxygen sensor fault'],
  P0131: ['oxygen', 'Front oxygen sensor voltage too low'], P0132: ['oxygen', 'Front oxygen sensor voltage too high'],
  P0133: ['oxygen', 'Front oxygen sensor is slow'], P0134: ['oxygen', 'Front oxygen sensor shows no activity'],
  P0135: ['oxygen', 'Front oxygen sensor heater fault'], P0136: ['oxygen', 'Rear oxygen sensor fault'],
  P0137: ['oxygen', 'Rear oxygen sensor voltage too low'], P0138: ['oxygen', 'Rear oxygen sensor voltage too high'],
  P0139: ['oxygen', 'Rear oxygen sensor is slow'], P0140: ['oxygen', 'Rear oxygen sensor shows no activity'],
  P0141: ['oxygen', 'Rear oxygen sensor heater fault'], P0171: ['lean', 'Too much air or too little fuel (bank 1)'],
  P0172: ['rich', 'Too much fuel or too little air (bank 1)'], P0174: ['lean', 'Too much air or too little fuel (bank 2)'],
  P0175: ['rich', 'Too much fuel or too little air (bank 2)'], P0217: ['overheating', 'Engine overheated'],
  P0219: ['throttle', 'Engine was revved past its limit'], P0220: ['throttle', 'Pedal or throttle sensor B fault'],
  P0221: ['throttle', 'Pedal or throttle sensor B does not make sense'], P0222: ['throttle', 'Pedal or throttle sensor B signal too low'],
  P0223: ['throttle', 'Pedal or throttle sensor B signal too high'], P0230: ['fuelSupply', 'Fuel pump circuit fault'],
  P0261: ['injector', 'Cylinder 1 injector signal too low'], P0264: ['injector', 'Cylinder 2 injector signal too low'],
  P0267: ['injector', 'Cylinder 3 injector signal too low'], P0270: ['injector', 'Cylinder 4 injector signal too low'],
  P0300: ['misfire', 'Misfire in several cylinders'], P0325: ['knock', 'Knock sensor fault'],
  P0327: ['knock', 'Knock sensor signal too low'], P0328: ['knock', 'Knock sensor signal too high'],
  P0335: ['position', 'Crankshaft position sensor fault'], P0336: ['position', 'Crankshaft position does not make sense'],
  P0340: ['position', 'Camshaft position sensor fault'], P0341: ['position', 'Camshaft position does not make sense'],
  P0400: ['egr', 'Exhaust gas recirculation flow fault'], P0401: ['egr', 'Too little exhaust gas recirculation'],
  P0402: ['egr', 'Too much exhaust gas recirculation'], P0403: ['egr', 'Exhaust gas recirculation circuit fault'],
  P0420: ['catalyst', 'Catalytic converter working poorly (bank 1)'], P0430: ['catalyst', 'Catalytic converter working poorly (bank 2)'],
  P0440: ['vapour', 'Fuel vapour system fault'], P0441: ['vapour', 'Fuel vapour purge flow is wrong'],
  P0442: ['vapour', 'Small fuel vapour leak'], P0443: ['vapour', 'Fuel vapour purge valve circuit fault'],
  P0446: ['vapour', 'Fuel vapour vent fault'], P0455: ['vapour', 'Large fuel vapour leak, often a loose fuel cap'],
  P0456: ['vapour', 'Very small fuel vapour leak'], P0480: ['fan', 'Cooling fan 1 circuit fault'],
  P0481: ['fan', 'Cooling fan 2 circuit fault'], P0500: ['speed', 'Road speed sensor fault'],
  P0501: ['speed', 'Road speed does not make sense'], P0505: ['idle', 'Idle control fault'],
  P0506: ['idle', 'Engine rests too slowly'], P0507: ['idle', 'Engine rests too fast'],
  P0520: ['oil', 'Oil pressure sensor fault'], P0521: ['oil', 'Oil pressure does not make sense'],
  P0522: ['oil', 'Oil pressure signal too low'], P0523: ['oil', 'Oil pressure signal too high'],
  P0524: ['oil', 'Oil pressure too low'], P0560: ['electrical', 'System voltage fault'],
  P0562: ['electrical', 'System voltage too low'], P0563: ['electrical', 'System voltage too high'],
  P0601: ['computer', 'Engine computer memory error'], P0602: ['computer', 'Engine computer not programmed correctly'],
  P0603: ['computer', 'Engine computer lost its saved settings'], P0605: ['computer', 'Engine computer internal error'],
  P0606: ['computer', 'Engine computer processor fault'], P0627: ['fuelSupply', 'Fuel pump control circuit fault'],
  P0700: ['gearbox', 'The gearbox has stored its own fault code'], P2096: ['lean', 'Too much air after the catalyst'],
  P2097: ['rich', 'Too much fuel after the catalyst'], P2135: ['throttle', 'Throttle sensors disagree'],
  P2138: ['throttle', 'Accelerator pedal sensors disagree'], P2187: ['lean', 'Too much air while resting (bank 1)'],
  P2188: ['rich', 'Too much fuel while resting (bank 1)'],
};

export function explainCode(code) {
  const number = code.slice(1);
  let [group, title] = TITLES[code] ?? [];
  if (!group) {
    const last = Number(number.slice(2));
    if (/^P030[1-9]$/.test(code)) [group, title] = ['misfire', `Misfire in cylinder ${last}`];
    else if (/^P020[1-8]$/.test(code)) [group, title] = ['injector', `Cylinder ${last} injector fault`];
    else if (/^P035[1-8]$/.test(code)) [group, title] = ['ignition', `Cylinder ${last - 50} ignition coil fault`];
    else if (/^P07/.test(code)) [group, title] = ['gearbox', 'Gearbox fault'];
    else if (/^U0/.test(code)) [group, title] = ['network', 'Communication fault between car computers'];
  }
  if (group) return { code, title, known: true, ...GROUPS[group] };

  const area = { P: 'engine or gearbox', C: 'brakes, steering or suspension', B: 'body, airbags or comfort systems', U: 'communication between car computers' }[code[0]];
  const makeOnly = /^(P1|P3[0-3]|[BC][12]|U[12])/.test(code);
  return {
    code, known: false, level: 'soon', symptoms: [],
    title: makeOnly ? 'Code specific to your car\'s make' : 'Fault code without a built-in explanation',
    meaning: `This code is about the ${area}. ${makeOnly ? 'Its exact meaning depends on who made the car.' : 'This dashboard does not have a plain explanation for it.'}`,
    action: `Search for "${code}" with your car's make and model, or show the code to a mechanic.`,
  };
}
