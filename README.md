# Car dashboard

Reads a petrol car through an ELM327 Bluetooth scanner (such as the MR FIX "OBD Advanced" v1.5) and explains the result in plain language: what is wrong, how urgent it is, and what to tell a mechanic.

**Open it online: https://jacobyeldhos.github.io/obd_dashboard/** (Chrome or Edge on a laptop, Chrome 138 or newer on Android)

It only reads. It cannot erase fault codes or change anything in the car. Scans stay in your browser.

## Start it on a laptop

You need Python 3.9 or newer and Chrome or Edge 117 or newer. Firefox cannot reach the scanner.

- **Linux:** `python3 serve.py`
- **Windows:** double-click `start-windows.bat`

The dashboard opens at http://localhost:8327. It works without internet.

## Use it in the car

1. Push the scanner into the OBD socket, usually under the dashboard near the steering wheel. Turn the key to ON.
2. The first time, pair the scanner in the laptop's Bluetooth settings. It is usually called `OBDII`, and the PIN is normally `1234` or `0000`.
3. Press **Connect** and choose the scanner.
4. Start a **Check-up** and follow the three steps.

To practise first, choose a simulated car on the same screen.

| Screen | What it is for |
|---|---|
| Check-up | Fault codes, battery, charging, temperature, fuel mixture and a verdict |
| Check-up: "When did this start?" | How long the light has been on and when codes were last erased, to compare with your last service |
| Live | Readings as they happen, and recording a drive |
| History | Saved scans, changes over time, and import of Torque or Car Scanner CSV logs |
| My car | Car details, backup and restore |

## Use it on an Android phone

Chrome 138 or newer on Android can talk to the scanner directly, without the scanner's own app. The phone connects to the scanner, not to the car's music Bluetooth, which carries no engine data. iPhones are not supported.

Pair the scanner in the phone's Bluetooth settings, open the online link above in Chrome, and press **Connect**. You need internet to open the page.

Scans are saved separately on each device and each address. Use **My car > Save a backup** and **Restore a backup** to move them.

## If it does not connect

- Close phone apps that use the scanner. It accepts one device at a time.
- Turn the key fully to ON, or start the engine.
- On Linux, open "Scanner not in the list, or Connect fails?" under the Connect button. This uses the laptop's own Bluetooth link instead of Chrome's.
- Some cars do not support OBD-II, mostly older ones, even if the socket fits.

## Limits

The ranges are general ones for petrol engines without a turbo, not your maker's figures. Cheap scanners can read voltage up to about 0.3 V off. A scanner cannot see brakes, tyres, leaks or worn parts.

## For developers

Plain JavaScript modules in `app/`, with no build step and no dependencies. Every push to `main` is tested and published to GitHub Pages. `npm test` runs all tests (Node 18+ and Python).

- `elm.js` scanner commands and decoding, `transports.js` Bluetooth links, `demo.js` simulated car
- `signals.js` readings, `codes.js` fault code meanings, `analysis.js` limits and verdicts
- `app.js` screens, `chart.js` charts, `store.js` saved scans, `csv.js` imports
