(() => {
  'use strict';

  const STORAGE_KEY = 'esp12e_d0_led_iot_settings_v1';
  const MAX_LOGS = 60;

  const DEFAULT_SETTINGS = {
    mode: 'mqtt', // 'mqtt' | 'http'
    brokerPreset: 'wss://broker.emqx.io:8084/mqtt',
    customBroker: '',
    deviceId: 'hemalatha-d0-led-01',
    espIp: 'http://192.168.1.50',
    polarity: 'LOW', // 'LOW' (built-in) | 'HIGH' (external)
    blinkMs: 500,
  };

  const state = {
    settings: loadSettings(),
    mqttClient: null,
    brokerConnected: false,
    deviceOnline: null, // null = unknown, true = online, false = offline
    ledOn: null,
    blinking: false,
    lastSeen: null,
    telemetry: {
      ip: '—',
      rssi: null,
      uptime: null,
      polarity: null,
    },
    httpPollTimer: null,
  };

  // DOM refs
  const el = {
    brokerPill: document.getElementById('brokerPill'),
    brokerPillText: document.getElementById('brokerPillText'),
    devicePill: document.getElementById('devicePill'),
    devicePillText: document.getElementById('devicePillText'),
    ledStage: document.getElementById('ledStage'),
    ledBulbBtn: document.getElementById('ledBulbBtn'),
    ledStateText: document.getElementById('ledStateText'),
    ledStateMeta: document.getElementById('ledStateMeta'),
    btnOn: document.getElementById('btnOn'),
    btnOff: document.getElementById('btnOff'),
    btnToggle: document.getElementById('btnToggle'),
    blinkToggle: document.getElementById('blinkToggle'),
    blinkSlider: document.getElementById('blinkSlider'),
    blinkValue: document.getElementById('blinkValue'),
    btnApplyBlink: document.getElementById('btnApplyBlink'),
    polLowBtn: document.getElementById('polLowBtn'),
    polHighBtn: document.getElementById('polHighBtn'),
    wireBuiltinBtn: document.getElementById('wireBuiltinBtn'),
    wireExternalBtn: document.getElementById('wireExternalBtn'),
    svgBuiltin: document.getElementById('svgBuiltin'),
    svgExternal: document.getElementById('svgExternal'),
    wiringNotes: document.getElementById('wiringNotes'),
    modeMqttBtn: document.getElementById('modeMqttBtn'),
    modeHttpBtn: document.getElementById('modeHttpBtn'),
    mqttPanel: document.getElementById('mqttPanel'),
    httpPanel: document.getElementById('httpPanel'),
    brokerSelect: document.getElementById('brokerSelect'),
    customBrokerWrap: document.getElementById('customBrokerWrap'),
    customBrokerInput: document.getElementById('customBrokerInput'),
    deviceIdInput: document.getElementById('deviceIdInput'),
    topicPreview: document.getElementById('topicPreview'),
    btnConnect: document.getElementById('btnConnect'),
    btnRefreshStatus: document.getElementById('btnRefreshStatus'),
    btnCopyShare: document.getElementById('btnCopyShare'),
    mixedContentNotice: document.getElementById('mixedContentNotice'),
    espIpInput: document.getElementById('espIpInput'),
    btnHttpSync: document.getElementById('btnHttpSync'),
    openEspLink: document.getElementById('openEspLink'),
    lastSeenBadge: document.getElementById('lastSeenBadge'),
    metricIp: document.getElementById('metricIp'),
    metricRssi: document.getElementById('metricRssi'),
    metricUptime: document.getElementById('metricUptime'),
    metricPolarity: document.getElementById('metricPolarity'),
    logList: document.getElementById('logList'),
    btnClearLog: document.getElementById('btnClearLog'),
    toast: document.getElementById('toast'),
  };

  let toastTimer = null;

  function loadSettings() {
    let saved = {};
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch {
      saved = {};
    }

    const params = new URLSearchParams(window.location.search);
    const merged = { ...DEFAULT_SETTINGS, ...saved };

    if (params.get('device')) {
      merged.deviceId = sanitizeDeviceId(params.get('device'));
    }
    if (params.get('broker')) {
      const b = params.get('broker').trim();
      if (b === 'wss://broker.emqx.io:8084/mqtt' || b === 'wss://broker.hivemq.com:8884/mqtt') {
        merged.brokerPreset = b;
      } else if (b.startsWith('wss://') || b.startsWith('ws://')) {
        merged.brokerPreset = 'custom';
        merged.customBroker = b;
      }
    }
    if (params.get('mode') === 'http' || params.get('mode') === 'mqtt') {
      merged.mode = params.get('mode');
    }
    if (params.get('ip')) {
      merged.espIp = normalizeHttpUrl(params.get('ip'));
    }

    return merged;
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings));
    } catch {
      // Ignore storage errors (e.g., private browsing quota)
    }
  }

  function sanitizeDeviceId(raw) {
    const cleaned = String(raw || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    return cleaned || DEFAULT_SETTINGS.deviceId;
  }

  function normalizeHttpUrl(raw) {
    let val = String(raw || '').trim();
    if (!val) return '';
    if (!/^https?:\/\//i.test(val)) {
      val = `http://${val}`;
    }
    return val.replace(/\/+$/, '');
  }

  function getActiveBrokerUrl() {
    if (state.settings.brokerPreset === 'custom') {
      return state.settings.customBroker.trim();
    }
    return state.settings.brokerPreset;
  }

  function getTopics() {
    const base = `esp12e/${sanitizeDeviceId(state.settings.deviceId)}`;
    return {
      base,
      cmd: `${base}/cmd`,
      state: `${base}/state`,
      lwt: `${base}/lwt`,
    };
  }

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2300);
  }

  function addLog(tag, message) {
    const empty = el.logList.querySelector('.log-empty');
    if (empty) empty.remove();

    const now = new Date();
    const ts = now.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });

    const row = document.createElement('div');
    row.className = 'log-entry';

    const timeSpan = document.createElement('span');
    timeSpan.className = 'log-time';
    timeSpan.textContent = ts;

    const tagSpan = document.createElement('span');
    tagSpan.className = `log-tag ${tag.toLowerCase()}`;
    tagSpan.textContent = tag.toUpperCase();

    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;

    row.append(timeSpan, tagSpan, msgSpan);
    el.logList.prepend(row);

    while (el.logList.children.length > MAX_LOGS) {
      el.logList.lastElementChild.remove();
    }
  }

  function formatUptime(sec) {
    if (typeof sec !== 'number' || Number.isNaN(sec)) return '—';
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  function setPill(pillEl, textEl, statusClass, text) {
    pillEl.classList.remove('is-online', 'is-connecting', 'is-offline');
    if (statusClass) pillEl.classList.add(statusClass);
    textEl.textContent = text;
  }

  function updateUI() {
    // Mode UI
    const isMqtt = state.settings.mode === 'mqtt';
    el.modeMqttBtn.classList.toggle('active', isMqtt);
    el.modeHttpBtn.classList.toggle('active', !isMqtt);
    el.mqttPanel.classList.toggle('hidden', !isMqtt);
    el.httpPanel.classList.toggle('hidden', isMqtt);

    // Mixed-content warning for HTTPS GitHub Pages -> HTTP ESP-12E
    const isHttpsPage = window.location.protocol === 'https:';
    const espUrl = normalizeHttpUrl(el.espIpInput.value || state.settings.espIp);
    el.mixedContentNotice.classList.toggle('hidden', !(!isMqtt && isHttpsPage && espUrl.startsWith('http://')));
    el.openEspLink.href = espUrl || '#';

    // Broker preset UI
    el.customBrokerWrap.classList.toggle('hidden', state.settings.brokerPreset !== 'custom');

    // Topic preview
    const topics = getTopics();
    el.topicPreview.textContent = '';
    const line1 = document.createTextNode(`Topic base: ${topics.base}`);
    const br = document.createElement('br');
    const line2 = document.createTextNode(`CMD: /cmd  ·  STATE: /state  ·  LWT: /lwt`);
    el.topicPreview.append(line1, br, line2);

    // Status pills
    if (isMqtt) {
      if (state.brokerConnected) {
        setPill(el.brokerPill, el.brokerPillText, 'is-online', 'Broker: Connected');
      } else {
        setPill(el.brokerPill, el.brokerPillText, 'is-connecting', 'Broker: Connecting…');
      }
    } else {
      setPill(el.brokerPill, el.brokerPillText, 'is-online', 'Mode: Local HTTP');
    }

    if (state.deviceOnline === true) {
      setPill(el.devicePill, el.devicePillText, 'is-online', 'ESP-12E: Online');
    } else if (state.deviceOnline === false) {
      setPill(el.devicePill, el.devicePillText, 'is-offline', 'ESP-12E: Offline');
    } else {
      setPill(el.devicePill, el.devicePillText, '', 'ESP-12E: Waiting');
    }

    // LED Stage
    el.ledStage.classList.toggle('is-on', state.ledOn === true);
    el.ledStage.classList.toggle('is-blinking', Boolean(state.blinking));

    if (state.ledOn === true) {
      el.ledStateText.textContent = state.blinking ? 'BLINKING · ON' : 'LED ON';
    } else if (state.ledOn === false) {
      el.ledStateText.textContent = state.blinking ? 'BLINKING · OFF' : 'LED OFF';
    } else {
      el.ledStateText.textContent = 'WAITING';
    }

    const polDesc = state.settings.polarity === 'LOW' ? 'Active-LOW (Built-in D0)' : 'Active-HIGH (External D0)';
    if (state.deviceOnline === true) {
      el.ledStateMeta.textContent = `${polDesc}${state.blinking ? ` · Blink ${state.settings.blinkMs} ms` : ''}`;
    } else if (state.deviceOnline === false) {
      el.ledStateMeta.textContent = 'ESP-12E is offline — check power, Wi-Fi, and Device ID';
    } else {
      el.ledStateMeta.textContent = `Ready · ${polDesc} · Waiting for ESP-12E heartbeat`;
    }

    // Polarity buttons
    el.polLowBtn.classList.toggle('active', state.settings.polarity === 'LOW');
    el.polHighBtn.classList.toggle('active', state.settings.polarity === 'HIGH');

    // Blink controls
    el.blinkToggle.checked = Boolean(state.blinking);
    el.blinkSlider.value = String(state.settings.blinkMs);
    el.blinkValue.textContent = `${state.settings.blinkMs} ms`;

    // Telemetry
    el.metricIp.textContent = state.telemetry.ip || '—';
    el.metricRssi.textContent = typeof state.telemetry.rssi === 'number' ? `${state.telemetry.rssi} dBm` : '—';
    el.metricUptime.textContent = formatUptime(state.telemetry.uptime);
    el.metricPolarity.textContent = state.telemetry.polarity
      ? (state.telemetry.polarity === 'LOW' ? 'LOW (Built-in)' : 'HIGH (External)')
      : '—';
    el.lastSeenBadge.textContent = state.lastSeen
      ? `Updated ${state.lastSeen.toLocaleTimeString([], { hour12: false })}`
      : 'No data';
  }

  function applyDevicePayload(data, source) {
    if (!data || typeof data !== 'object') return;
    if (typeof data.led === 'boolean') state.ledOn = data.led;
    if (typeof data.blinking === 'boolean') state.blinking = data.blinking;
    if (data.polarity === 'LOW' || data.polarity === 'HIGH') {
      state.settings.polarity = data.polarity;
      state.telemetry.polarity = data.polarity;
      setWiringView(data.polarity === 'LOW' ? 'builtin' : 'external', false);
      saveSettings();
    }
    if (typeof data.blinkMs === 'number' && data.blinkMs >= 100 && data.blinkMs <= 10000) {
      state.settings.blinkMs = Math.round(data.blinkMs);
    }
    if (typeof data.ip === 'string' && data.ip.length > 0) {
      state.telemetry.ip = data.ip;
    }
    if (typeof data.rssi === 'number') {
      state.telemetry.rssi = data.rssi;
    }
    if (typeof data.uptime === 'number') {
      state.telemetry.uptime = data.uptime;
    }
    state.deviceOnline = true;
    state.lastSeen = new Date();
    addLog('RX', `${source}: led=${state.ledOn ? 'ON' : 'OFF'} blink=${state.blinking ? 'ON' : 'OFF'} pol=${state.telemetry.polarity || state.settings.polarity}`);
    updateUI();
  }

  // MQTT Logic
  function disconnectMqtt() {
    if (state.mqttClient) {
      try {
        state.mqttClient.end(true);
      } catch {
        // ignore
      }
      state.mqttClient = null;
    }
    state.brokerConnected = false;
  }

  function connectMqtt() {
    disconnectMqtt();
    stopHttpPolling();

    if (typeof window.mqtt === 'undefined') {
      setPill(el.brokerPill, el.brokerPillText, 'is-offline', 'MQTT library failed');
      addLog('ERR', 'Could not load MQTT.js from CDN. Check internet connection.');
      return;
    }

    const brokerUrl = getActiveBrokerUrl();
    if (!brokerUrl || !(brokerUrl.startsWith('wss://') || brokerUrl.startsWith('ws://'))) {
      setPill(el.brokerPill, el.brokerPillText, 'is-offline', 'Invalid Broker URL');
      addLog('ERR', `Invalid broker URL "${brokerUrl}". Use wss:// or ws://.`);
      return;
    }

    const topics = getTopics();
    const clientId = `web-esp12e-${Math.random().toString(16).slice(2, 10)}`;

    setPill(el.brokerPill, el.brokerPillText, 'is-connecting', 'Broker: Connecting…');
    addLog('SYS', `Connecting to ${brokerUrl} (ID: ${state.settings.deviceId})`);

    const client = window.mqtt.connect(brokerUrl, {
      clientId,
      clean: true,
      connectTimeout: 8000,
      reconnectPeriod: 4000,
    });

    state.mqttClient = client;

    client.on('connect', () => {
      state.brokerConnected = true;
      addLog('SYS', `Connected. Subscribing to ${topics.base}/#`);
      client.subscribe([topics.state, topics.lwt], (err) => {
        if (err) {
          addLog('ERR', `Subscribe failed: ${err.message}`);
          return;
        }
        client.publish(topics.cmd, 'STATUS', { qos: 0, retain: false });
      });
      updateUI();
    });

    client.on('reconnect', () => {
      state.brokerConnected = false;
      setPill(el.brokerPill, el.brokerPillText, 'is-connecting', 'Broker: Reconnecting…');
      updateUI();
    });

    client.on('close', () => {
      state.brokerConnected = false;
      updateUI();
    });

    client.on('error', (err) => {
      state.brokerConnected = false;
      setPill(el.brokerPill, el.brokerPillText, 'is-offline', 'Broker: Error');
      addLog('ERR', err && err.message ? err.message : 'MQTT connection error');
    });

    client.on('message', (topic, payload) => {
      const text = payload.toString().trim();
      if (topic === topics.lwt) {
        const lower = text.toLowerCase();
        state.deviceOnline = lower === 'online';
        addLog('RX', `LWT: ${text}`);
        updateUI();
        return;
      }
      if (topic === topics.state) {
        try {
          const parsed = JSON.parse(text);
          applyDevicePayload(parsed, 'STATE');
        } catch {
          addLog('RX', `STATE (raw): ${text}`);
        }
      }
    });
  }

  function sendMqttCommand(command) {
    if (!state.mqttClient || !state.brokerConnected) {
      showToast('Broker not connected yet');
      addLog('ERR', `Cannot send "${command}" — MQTT broker disconnected.`);
      return;
    }
    const topics = getTopics();
    state.mqttClient.publish(topics.cmd, command, { qos: 0, retain: false });
    addLog('TX', `${topics.cmd} → ${command}`);
  }

  // Local HTTP Logic
  function stopHttpPolling() {
    if (state.httpPollTimer) {
      clearInterval(state.httpPollTimer);
      state.httpPollTimer = null;
    }
  }

  function startHttpPolling() {
    stopHttpPolling();
    state.httpPollTimer = setInterval(() => {
      if (state.settings.mode === 'http') {
        httpRequest('/status', true);
      }
    }, 5000);
  }

  async function httpRequest(path, silent = false) {
    const baseUrl = normalizeHttpUrl(el.espIpInput.value || state.settings.espIp);
    if (!baseUrl) {
      if (!silent) showToast('Enter your ESP-12E IP address');
      return;
    }
    state.settings.espIp = baseUrl;
    saveSettings();

    const url = `${baseUrl}${path}`;
    if (!silent) addLog('TX', `GET ${url}`);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);

    try {
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      applyDevicePayload(data, 'HTTP');
    } catch (err) {
      state.deviceOnline = false;
      if (!silent) {
        addLog('ERR', `Local HTTP failed: ${err.name === 'AbortError' ? 'Timeout' : err.message}`);
        showToast('Could not reach ESP-12E local IP');
      }
      updateUI();
    } finally {
      clearTimeout(timer);
    }
  }

  function dispatchCommand(cmd, httpPath) {
    if (state.settings.mode === 'mqtt') {
      sendMqttCommand(cmd);
    } else {
      httpRequest(httpPath);
    }
  }

  // Wiring Diagram Helper
  function setWiringView(mode, showNotes = true) {
    const builtin = mode === 'builtin';
    el.wireBuiltinBtn.classList.toggle('active', builtin);
    el.wireExternalBtn.classList.toggle('active', !builtin);
    el.svgBuiltin.classList.toggle('hidden', !builtin);
    el.svgExternal.classList.toggle('hidden', builtin);

    if (showNotes || el.wiringNotes.children.length === 0) {
      el.wiringNotes.textContent = '';
      const notes = builtin
        ? [
            'On NodeMCU ESP-12E boards, the onboard LED on D0 (GPIO16) is Active-LOW.',
            'Keep polarity set to Built-in (LOW) so pressing Turn ON lights the LED.',
            'GPIO16 has no internal pull-up resistor, which is completely fine for LED output.',
          ]
        : [
            'Connect ESP-12E pin D0 (GPIO16) → 220Ω–330Ω resistor → LED long leg (Anode, +).',
            'Connect LED short leg (Cathode, −) → ESP-12E GND.',
            'Switch polarity to External (HIGH) so pressing Turn ON lights the external LED.',
          ];
      notes.forEach((txt) => {
        const li = document.createElement('li');
        li.textContent = txt;
        el.wiringNotes.appendChild(li);
      });
    }
  }

  // Event Wiring
  function bindEvents() {
    el.btnOn.addEventListener('click', () => dispatchCommand('ON', '/on'));
    el.btnOff.addEventListener('click', () => dispatchCommand('OFF', '/off'));
    el.btnToggle.addEventListener('click', () => dispatchCommand('TOGGLE', '/toggle'));
    el.ledBulbBtn.addEventListener('click', () => dispatchCommand('TOGGLE', '/toggle'));

    el.blinkToggle.addEventListener('change', () => {
      const enabled = el.blinkToggle.checked;
      const ms = Number(el.blinkSlider.value);
      if (enabled) {
        state.settings.blinkMs = ms;
        saveSettings();
        if (state.settings.mode === 'mqtt') {
          sendMqttCommand(`INTERVAL:${ms}`);
          sendMqttCommand('BLINK_ON');
        } else {
          httpRequest(`/blink?state=on&ms=${ms}`);
        }
      } else {
        dispatchCommand('BLINK_OFF', '/blink?state=off');
      }
    });

    el.blinkSlider.addEventListener('input', () => {
      el.blinkValue.textContent = `${el.blinkSlider.value} ms`;
    });

    el.btnApplyBlink.addEventListener('click', () => {
      const ms = Number(el.blinkSlider.value);
      state.settings.blinkMs = ms;
      saveSettings();
      if (state.settings.mode === 'mqtt') {
        sendMqttCommand(`INTERVAL:${ms}`);
        if (!el.blinkToggle.checked) sendMqttCommand('BLINK_ON');
      } else {
        httpRequest(`/blink?state=on&ms=${ms}`);
      }
      showToast(`Blink interval set to ${ms} ms`);
    });

    function selectPolarity(pol) {
      state.settings.polarity = pol;
      saveSettings();
      setWiringView(pol === 'LOW' ? 'builtin' : 'external');
      updateUI();
      dispatchCommand(`POLARITY:${pol}`, `/polarity?mode=${pol}`);
      showToast(`Polarity: ${pol === 'LOW' ? 'Built-in (Active-LOW)' : 'External (Active-HIGH)'}`);
    }

    el.polLowBtn.addEventListener('click', () => selectPolarity('LOW'));
    el.polHighBtn.addEventListener('click', () => selectPolarity('HIGH'));

    el.wireBuiltinBtn.addEventListener('click', () => setWiringView('builtin'));
    el.wireExternalBtn.addEventListener('click', () => setWiringView('external'));

    el.modeMqttBtn.addEventListener('click', () => {
      state.settings.mode = 'mqtt';
      state.deviceOnline = null;
      saveSettings();
      updateUI();
      connectMqtt();
    });

    el.modeHttpBtn.addEventListener('click', () => {
      state.settings.mode = 'http';
      state.deviceOnline = null;
      saveSettings();
      disconnectMqtt();
      updateUI();
      httpRequest('/status', true);
      startHttpPolling();
    });

    el.brokerSelect.addEventListener('change', () => {
      state.settings.brokerPreset = el.brokerSelect.value;
      saveSettings();
      updateUI();
    });

    el.customBrokerInput.addEventListener('input', () => {
      state.settings.customBroker = el.customBrokerInput.value.trim();
      saveSettings();
    });

    el.deviceIdInput.addEventListener('input', () => {
      state.settings.deviceId = sanitizeDeviceId(el.deviceIdInput.value);
      saveSettings();
      updateUI();
    });

    el.btnConnect.addEventListener('click', () => {
      state.settings.deviceId = sanitizeDeviceId(el.deviceIdInput.value);
      el.deviceIdInput.value = state.settings.deviceId;
      state.settings.brokerPreset = el.brokerSelect.value;
      state.settings.customBroker = el.customBrokerInput.value.trim();
      saveSettings();
      state.deviceOnline = null;
      state.ledOn = null;
      updateUI();
      connectMqtt();
      showToast('Reconnecting…');
    });

    el.btnRefreshStatus.addEventListener('click', () => {
      sendMqttCommand('STATUS');
    });

    el.btnCopyShare.addEventListener('click', async () => {
      const url = new URL(window.location.href);
      url.searchParams.set('device', sanitizeDeviceId(state.settings.deviceId));
      if (state.settings.mode === 'mqtt') {
        url.searchParams.set('mode', 'mqtt');
        url.searchParams.set('broker', getActiveBrokerUrl());
      } else {
        url.searchParams.set('mode', 'http');
        url.searchParams.set('ip', state.settings.espIp);
      }
      try {
        await navigator.clipboard.writeText(url.toString());
        showToast('Share link copied!');
      } catch {
        showToast('Copy failed — copy URL from address bar');
      }
    });

    el.espIpInput.addEventListener('input', () => {
      state.settings.espIp = normalizeHttpUrl(el.espIpInput.value);
      saveSettings();
      updateUI();
    });

    el.btnHttpSync.addEventListener('click', () => httpRequest('/status', false));

    el.btnClearLog.addEventListener('click', () => {
      el.logList.textContent = '';
      const empty = document.createElement('div');
      empty.className = 'log-empty';
      empty.textContent = 'Log cleared.';
      el.logList.appendChild(empty);
    });
  }

  function init() {
    el.brokerSelect.value = state.settings.brokerPreset;
    el.customBrokerInput.value = state.settings.customBroker;
    el.deviceIdInput.value = state.settings.deviceId;
    el.espIpInput.value = state.settings.espIp;
    el.blinkSlider.value = String(state.settings.blinkMs);
    el.blinkValue.textContent = `${state.settings.blinkMs} ms`;

    setWiringView(state.settings.polarity === 'LOW' ? 'builtin' : 'external');
    bindEvents();
    updateUI();

    if (state.settings.mode === 'mqtt') {
      connectMqtt();
    } else {
      httpRequest('/status', true);
      startHttpPolling();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
