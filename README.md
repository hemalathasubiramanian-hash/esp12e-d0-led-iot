# ESP-12E D0 LED IoT Control Panel

Control an LED connected to **pin D0 (`GPIO16`)** on an **ESP-12E / NodeMCU (ESP8266)** from a modern webpage hosted on **GitHub Pages** — either **from anywhere over the Internet (Cloud MQTT)** or **directly over Local Wi-Fi (HTTP)**.

Supports **both** LED setups with a live polarity switch:
- **Built-in onboard LED** on NodeMCU ESP-12E `D0 (GPIO16)` (**Active-LOW**)
- **External LED** wired `D0 (GPIO16) → 220Ω–330Ω resistor → LED (+) / LED (−) → GND` (**Active-HIGH**)

## Live Links

- **Live Web Control Panel (GitHub Pages):** https://hemalathasubiramanian-hash.github.io/esp12e-d0-led-iot/
- **GitHub Repository:** https://github.com/hemalathasubiramanian-hash/esp12e-d0-led-iot

---

## Project Structure

```text
esp12e-d0-led-iot/
├── index.html                         # IoT Web Control Dashboard (GitHub Pages)
├── style.css                          # Responsive dark UI styles
├── app.js                             # Cloud MQTT (WSS) + Local HTTP client logic
├── .nojekyll                          # Disables Jekyll processing on GitHub Pages
├── .gitignore                         # Blocks config.h / credentials / build outputs
├── esp12e_d0_led_iot/
│   ├── esp12e_d0_led_iot.ino          # ESP-12E Arduino firmware (MQTT + Local HTTP)
│   └── config.h.example               # Template for Wi-Fi & MQTT settings
└── README.md
```

---

## 1. Wiring Diagram (`D0` = `GPIO16`)

### Option A — Built-in Onboard LED (NodeMCU ESP-12E)
No external components needed. The onboard blue LED near the ESP-12E module is wired to **D0 (`GPIO16`)** using **Active-LOW** logic:
- `digitalWrite(16, LOW)` → **LED ON**
- `digitalWrite(16, HIGH)` → **LED OFF**

### Option B — External LED on `D0 (GPIO16)`
Wire the LED with a current-limiting resistor (**220Ω–330Ω**) using **Active-HIGH** logic:

```text
ESP-12E D0 (GPIO16) ──[ 220Ω–330Ω Resistor ]──▶│ (LED Anode + / Long leg)
                                                LED
ESP-12E GND         ────────────────────────────┤ (LED Cathode − / Short leg)
```

> **Note:** Set `#define LED_ACTIVE_LOW true` for the built-in LED or `false` for an external LED in `config.h`. You can also switch polarity live from the webpage at any time!

---

## 2. Upload Firmware to ESP-12E (Arduino IDE)

1. **Install the ESP8266 board package** in Arduino IDE:
   - Open **File → Preferences**
   - Add to *Additional Boards Manager URLs*:
     ```text
     https://arduino.esp8266.com/stable/package_esp8266com_index.json
     ```
   - Open **Tools → Board → Boards Manager**, search **`esp8266`**, and install it.
2. **Install the MQTT library:**
   - Open **Sketch → Include Library → Manage Libraries…**
   - Search **`PubSubClient`** (by Nick O'Leary) and install it.
3. **Create your private `config.h` file:**
   - Copy `esp12e_d0_led_iot/config.h.example` to `esp12e_d0_led_iot/config.h`.
   - Update:
     ```cpp
     #define WIFI_SSID     "YOUR_WIFI_NAME"
     #define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"
     #define DEVICE_ID     "hemalatha-d0-led-01"   // Pick a unique ID!
     #define LED_ACTIVE_LOW true                   // true = built-in, false = external
     ```
   - `config.h` is listed in `.gitignore`, so your Wi-Fi password is **never** pushed to GitHub.
4. **Select board & upload:**
   - Board: **NodeMCU 1.0 (ESP-12E Module)**
   - Port: Your USB COM port (CH340 / CP2102)
   - Click **Upload**.
5. **Check Serial Monitor (`115200` baud):**
   - You will see your ESP-12E's local IP address (e.g. `http://192.168.1.42`) and `[MQTT] Connected!`.

---

## 3. Control the LED from the Webpage

### Mode 1: Cloud IoT (Recommended — Works Anywhere!)
1. Open the live webpage: https://hemalathasubiramanian-hash.github.io/esp12e-d0-led-iot/
2. Make sure **Device ID** matches `DEVICE_ID` in your `config.h` (default: `hemalatha-d0-led-01`).
3. Wait until both pills at the top show **Broker: Connected** and **ESP-12E: Online**.
4. Use **Turn ON**, **Turn OFF**, **Toggle**, **Blink Mode**, and the **Polarity** switch!

### Mode 2: Local Wi-Fi (Built-in ESP-12E Web Server)
- Open your ESP-12E's IP address printed in Serial Monitor (e.g. `http://192.168.1.42/`) directly in any browser on the same Wi-Fi network.
- You can also switch the dashboard to **Local IP** mode when opening `index.html` locally (note: browsers block HTTPS GitHub Pages from making direct HTTP calls to local `192.168.x.x` IPs).

---

## MQTT Topic & HTTP API Reference

### MQTT Topics (`esp12e/<DEVICE_ID>`)
| Topic | Direction | Description |
| --- | --- | --- |
| `esp12e/<DEVICE_ID>/cmd` | Web → ESP-12E | Commands: `ON`, `OFF`, `TOGGLE`, `BLINK_ON`, `BLINK_OFF`, `INTERVAL:<ms>`, `POLARITY:LOW`, `POLARITY:HIGH`, `STATUS` |
| `esp12e/<DEVICE_ID>/state` | ESP-12E → Web | Retained JSON status: `{"led":true,"blinking":false,"polarity":"LOW","blinkMs":500,"ip":"...","rssi":-58,"uptime":120}` |
| `esp12e/<DEVICE_ID>/lwt` | ESP-12E → Web | Last Will & Testament: `online` or `offline` |

### Local HTTP Endpoints (CORS Enabled)
| Endpoint | Description |
| --- | --- |
| `GET /` | Built-in local control webpage |
| `GET /status` | Current JSON state |
| `GET /on` | Turn LED ON |
| `GET /off` | Turn LED OFF |
| `GET /toggle` | Toggle LED |
| `GET /blink?state=on&ms=500` | Enable/disable blink mode (`state=on\|off`, optional `ms`) |
| `GET /polarity?mode=LOW` | Switch polarity (`LOW` = built-in, `HIGH` = external) |

---

## Security Note

- Public MQTT brokers (`broker.emqx.io`, `broker.hivemq.com`) are convenient for learning and hobby demos, **not** for private/critical hardware — anyone who knows your topic can send commands. Always pick a unique `DEVICE_ID` (e.g. add random characters), and for production projects switch to a private TLS broker with authentication (such as HiveMQ Cloud or your own Mosquitto instance).
- Never commit `config.h` with real Wi-Fi credentials.

---

## Troubleshooting

- **Button says ON but LED is OFF (or reversed):** Switch the **Polarity** toggle on the webpage between **Built-in (LOW)** and **External (HIGH)**.
- **ESP-12E stays "Waiting" on the webpage:** Confirm Serial Monitor shows `[WiFi] Connected!` and `[MQTT] Connected!`, and verify that `DEVICE_ID` matches identically on both sides.
- **Upload fails:** Hold the `FLASH` button if required, check the USB cable is a data cable (not charge-only), and install the CH340/CP2102 USB driver if no COM port appears.
- **Why GPIO `16` instead of `D0` in code?** On NodeMCU ESP-12E boards `D0` equals `GPIO16`. Using `16` ensures the sketch compiles even if you select *Generic ESP8266 Module*.
