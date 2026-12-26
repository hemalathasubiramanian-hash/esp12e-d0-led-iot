/*
 * ESP-12E (ESP8266) D0 LED IoT Controller
 * ------------------------------------------------------------
 * Features:
 *   1. Controls LED on pin D0 (GPIO16) — works with BOTH:
 *        - Built-in NodeMCU ESP-12E LED (Active-LOW)
 *        - External LED with 220-330 Ohm resistor to GND (Active-HIGH)
 *   2. Cloud IoT control via MQTT (connects to the GitHub Pages dashboard
 *      from anywhere in the world!)
 *   3. Local Wi-Fi HTTP Web Server on port 80 (http://<ESP-IP>/)
 *      plus CORS-enabled JSON endpoints (/on, /off, /toggle, /blink,
 *      /polarity, /status).
 *   4. Non-blocking blink mode using millis() + live polarity switching.
 *
 * Setup:
 *   1. Copy "config.h.example" to "config.h" in this same folder.
 *   2. Enter your Wi-Fi name/password and a unique DEVICE_ID in config.h.
 *   3. In Arduino IDE, install "PubSubClient" by Nick O'Leary.
 *   4. Select Board: "NodeMCU 1.0 (ESP-12E Module)" and upload.
 *   5. Open Serial Monitor at 115200 baud to see the IP & MQTT status.
 *
 * Hardware note:
 *   GPIO16 corresponds to pin D0 on NodeMCU ESP-12E boards.
 *   Using numeric pin 16 works across all ESP8266 board profiles.
 */

#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <PubSubClient.h>

#if __has_include("config.h")
  #include "config.h"
#else
  #include "config.h.example"
  #warning "config.h not found! Using config.h.example defaults. Copy config.h.example to config.h and set your Wi-Fi credentials."
#endif

// Pin D0 on NodeMCU ESP-12E is GPIO16
static const uint8_t LED_PIN = 16;

// MQTT topics built from DEVICE_ID
String topicBase;
String topicCmd;
String topicState;
String topicLwt;

// Runtime LED state
bool ledIsOn = false;
bool blinkEnabled = false;
bool ledActiveLow = LED_ACTIVE_LOW;
unsigned long blinkIntervalMs = DEFAULT_BLINK_MS;
unsigned long lastBlinkTick = 0;

// Reconnect & telemetry timers
unsigned long lastMqttAttempt = 0;
unsigned long lastHeartbeat = 0;
static const unsigned long MQTT_RETRY_MS = 5000;
static const unsigned long HEARTBEAT_MS = 30000;

WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);
ESP8266WebServer server(80);

// ------------------------------------------------------------
// Hardware LED helpers
// ------------------------------------------------------------
void writeLedHardware(bool on) {
  ledIsOn = on;
  uint8_t level;
  if (ledActiveLow) {
    level = on ? LOW : HIGH;
  } else {
    level = on ? HIGH : LOW;
  }
  digitalWrite(LED_PIN, level);
}

String buildStateJson() {
  String json = "{";
  json += "\"led\":";      json += (ledIsOn ? "true" : "false");
  json += ",\"blinking\":"; json += (blinkEnabled ? "true" : "false");
  json += ",\"polarity\":\""; json += (ledActiveLow ? "LOW" : "HIGH"); json += "\"";
  json += ",\"blinkMs\":"; json += String(blinkIntervalMs);
  json += ",\"ip\":\"";    json += WiFi.localIP().toString(); json += "\"";
  json += ",\"rssi\":";    json += String(WiFi.RSSI());
  json += ",\"uptime\":";  json += String(millis() / 1000UL);
  json += "}";
  return json;
}

void publishState() {
  if (!mqttClient.connected()) return;
  String payload = buildStateJson();
  mqttClient.publish(topicState.c_str(), payload.c_str(), true);
}

// ------------------------------------------------------------
// Shared Command Processor (MQTT + HTTP)
// ------------------------------------------------------------
void applyCommand(String cmd) {
  cmd.trim();
  cmd.toUpperCase();

  if (cmd == "ON") {
    blinkEnabled = false;
    writeLedHardware(true);
    publishState();
  } else if (cmd == "OFF") {
    blinkEnabled = false;
    writeLedHardware(false);
    publishState();
  } else if (cmd == "TOGGLE") {
    blinkEnabled = false;
    writeLedHardware(!ledIsOn);
    publishState();
  } else if (cmd == "BLINK_ON") {
    blinkEnabled = true;
    lastBlinkTick = millis();
    writeLedHardware(true);
    publishState();
  } else if (cmd == "BLINK_OFF") {
    blinkEnabled = false;
    publishState();
  } else if (cmd.startsWith("INTERVAL:")) {
    long val = cmd.substring(9).toInt();
    if (val >= 100 && val <= 10000) {
      blinkIntervalMs = static_cast<unsigned long>(val);
      publishState();
    }
  } else if (cmd == "POLARITY:LOW") {
    ledActiveLow = true;
    writeLedHardware(ledIsOn); // re-apply immediately
    publishState();
  } else if (cmd == "POLARITY:HIGH") {
    ledActiveLow = false;
    writeLedHardware(ledIsOn); // re-apply immediately
    publishState();
  } else if (cmd == "STATUS") {
    publishState();
  } else {
    Serial.print("[CMD] Unknown command: ");
    Serial.println(cmd);
  }
}

// ------------------------------------------------------------
// MQTT Callbacks & Connection
// ------------------------------------------------------------
void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  String msg;
  msg.reserve(length + 1);
  for (unsigned int i = 0; i < length; i++) {
    msg += static_cast<char>(payload[i]);
  }
  Serial.print("[MQTT RX] ");
  Serial.print(topic);
  Serial.print(" -> ");
  Serial.println(msg);

  if (String(topic) == topicCmd) {
    applyCommand(msg);
  }
}

bool connectMqtt() {
  String clientId = "esp12e-" + String(DEVICE_ID) + "-" + String(ESP.getChipId(), HEX);
  Serial.print("[MQTT] Connecting to ");
  Serial.print(MQTT_BROKER);
  Serial.print(":");
  Serial.print(MQTT_PORT);
  Serial.print(" as ");
  Serial.println(clientId);

  bool connected = false;
  if (strlen(MQTT_USERNAME) > 0) {
    connected = mqttClient.connect(
      clientId.c_str(),
      MQTT_USERNAME,
      MQTT_PASSWORD,
      topicLwt.c_str(),
      0,
      true,
      "offline"
    );
  } else {
    connected = mqttClient.connect(
      clientId.c_str(),
      topicLwt.c_str(),
      0,
      true,
      "offline"
    );
  }

  if (connected) {
    Serial.println("[MQTT] Connected!");
    mqttClient.publish(topicLwt.c_str(), "online", true);
    mqttClient.subscribe(topicCmd.c_str());
    publishState();
  } else {
    Serial.print("[MQTT] Failed, rc=");
    Serial.println(mqttClient.state());
  }
  return connected;
}

// ------------------------------------------------------------
// Local HTTP Web Server (Port 80)
// ------------------------------------------------------------
void addCorsHeaders() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}

void sendJsonStatus() {
  addCorsHeaders();
  server.send(200, "application/json", buildStateJson());
}

void handleRoot() {
  const char html[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>ESP-12E D0 LED Local Control</title>
<style>
  body{font-family:system-ui,-apple-system,sans-serif;background:#0b1120;color:#e2e8f0;margin:0;padding:24px;display:flex;justify-content:center}
  .card{max-width:420px;width:100%;background:#111827;border:1px solid #1e293b;border-radius:16px;padding:24px;text-align:center}
  h1{font-size:1.25rem;margin:0 0 6px}
  p{color:#94a3b8;font-size:.88rem;margin:0 0 18px}
  .state{font-size:1.5rem;font-weight:800;margin:12px 0;color:#facc15}
  .row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:14px}
  button{padding:12px;border-radius:10px;border:1px solid #334155;background:#1e293b;color:#f8fafc;font-weight:700;cursor:pointer}
  .on{background:#ca8a04;border-color:#facc15;color:#0f172a}
  .off{background:#991b1b;border-color:#ef4444}
  .sub{margin-top:12px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap}
  small{display:block;margin-top:16px;color:#64748b;font-family:monospace}
</style>
</head>
<body>
  <div class="card">
    <h1>ESP-12E D0 LED</h1>
    <p>Local Wi-Fi Control · GPIO16</p>
    <div id="state" class="state">LOADING…</div>
    <div class="row">
      <button class="on" onclick="call('/on')">ON</button>
      <button class="off" onclick="call('/off')">OFF</button>
      <button onclick="call('/toggle')">TOGGLE</button>
    </div>
    <div class="sub">
      <button onclick="call('/blink?state=on&ms=500')">Blink ON</button>
      <button onclick="call('/blink?state=off')">Blink OFF</button>
      <button onclick="call('/polarity?mode=LOW')">Active-LOW</button>
      <button onclick="call('/polarity?mode=HIGH')">Active-HIGH</button>
    </div>
    <small id="meta"></small>
  </div>
<script>
  function render(d){
    document.getElementById('state').textContent = (d.blinking ? 'BLINKING · ' : '') + (d.led ? 'ON' : 'OFF');
    document.getElementById('meta').textContent = 'Polarity: ' + d.polarity + ' | RSSI: ' + d.rssi + ' dBm | Up: ' + d.uptime + 's';
  }
  async function call(path){
    const r = await fetch(path);
    render(await r.json());
  }
  call('/status');
  setInterval(()=>call('/status'), 4000);
</script>
</body>
</html>
)rawliteral";
  server.send_P(200, "text/html", html);
}

void setupWebServer() {
  server.on("/", HTTP_GET, handleRoot);
  server.on("/status", HTTP_GET, sendJsonStatus);

  server.on("/on", HTTP_GET, []() {
    applyCommand("ON");
    sendJsonStatus();
  });

  server.on("/off", HTTP_GET, []() {
    applyCommand("OFF");
    sendJsonStatus();
  });

  server.on("/toggle", HTTP_GET, []() {
    applyCommand("TOGGLE");
    sendJsonStatus();
  });

  server.on("/blink", HTTP_GET, []() {
    if (server.hasArg("ms")) {
      applyCommand("INTERVAL:" + server.arg("ms"));
    }
    if (server.hasArg("state")) {
      String s = server.arg("state");
      s.toLowerCase();
      applyCommand(s == "on" || s == "1" || s == "true" ? "BLINK_ON" : "BLINK_OFF");
    }
    sendJsonStatus();
  });

  server.on("/polarity", HTTP_GET, []() {
    if (server.hasArg("mode")) {
      String m = server.arg("mode");
      m.toUpperCase();
      if (m == "LOW" || m == "HIGH") {
        applyCommand("POLARITY:" + m);
      }
    }
    sendJsonStatus();
  });

  server.onNotFound([]() {
    if (server.method() == HTTP_OPTIONS) {
      addCorsHeaders();
      server.send(204);
      return;
    }
    addCorsHeaders();
    server.send(404, "application/json", "{\"error\":\"Not found\"}");
  });

  server.begin();
  Serial.println("[HTTP] Local web server started on port 80");
}

// ------------------------------------------------------------
// Wi-Fi Setup
// ------------------------------------------------------------
void connectWifi() {
  Serial.print("[WiFi] Connecting to ");
  Serial.println(WIFI_SSID);

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.persistent(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000) {
    delay(400);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("[WiFi] Connected! IP address: http://");
    Serial.println(WiFi.localIP());
    Serial.print("[WiFi] RSSI: ");
    Serial.print(WiFi.RSSI());
    Serial.println(" dBm");
  } else {
    Serial.println("[WiFi] Not connected yet. Will keep retrying in background.");
  }
}

// ------------------------------------------------------------
// Arduino setup() & loop()
// ------------------------------------------------------------
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println();
  Serial.println("=== ESP-12E D0 (GPIO16) LED IoT Controller ===");

  pinMode(LED_PIN, OUTPUT);
  writeLedHardware(false); // start OFF

  // Build MQTT topics
  topicBase  = "esp12e/" + String(DEVICE_ID);
  topicCmd   = topicBase + "/cmd";
  topicState = topicBase + "/state";
  topicLwt   = topicBase + "/lwt";

  Serial.print("[TOPIC] Command: "); Serial.println(topicCmd);
  Serial.print("[TOPIC] State:   "); Serial.println(topicState);
  Serial.print("[TOPIC] LWT:     "); Serial.println(topicLwt);
  Serial.print("[LED]   Polarity: ");
  Serial.println(ledActiveLow ? "Active-LOW (Built-in D0)" : "Active-HIGH (External D0)");

  connectWifi();
  setupWebServer();

  mqttClient.setServer(MQTT_BROKER, MQTT_PORT);
  mqttClient.setBufferSize(512);
  mqttClient.setCallback(onMqttMessage);

  if (WiFi.status() == WL_CONNECTED) {
    connectMqtt();
    lastMqttAttempt = millis();
  }
}

void loop() {
  // Always serve local HTTP requests immediately
  server.handleClient();

  unsigned long now = millis();

  // Keep MQTT connected without blocking
  if (WiFi.status() == WL_CONNECTED) {
    if (!mqttClient.connected()) {
      if (now - lastMqttAttempt >= MQTT_RETRY_MS) {
        lastMqttAttempt = now;
        connectMqtt();
      }
    } else {
      mqttClient.loop();
      if (now - lastHeartbeat >= HEARTBEAT_MS) {
        lastHeartbeat = now;
        publishState();
      }
    }
  }

  // Non-blocking LED blink logic
  if (blinkEnabled && (now - lastBlinkTick >= blinkIntervalMs)) {
    lastBlinkTick = now;
    writeLedHardware(!ledIsOn);
    // Avoid flooding public MQTT brokers on very fast blink speeds (<1s)
    if (blinkIntervalMs >= 1000) {
      publishState();
    }
  }
}
