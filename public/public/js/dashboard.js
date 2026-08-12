// ============================================================
// SCADA NANO v2.0 - DASHBOARD INDUSTRIAL
// ============================================================

// ===== CONFIGURACIÓN =====
const CORRECT_PASSWORD = "Nano01";

// ===== LOGIN =====
function login() {
    const password = document.getElementById('password-input').value;
    if (password === CORRECT_PASSWORD) {
        document.getElementById('login-screen').style.display = 'none';
        document.getElementById('dashboard').style.display = 'block';
        loadConfigs();
        connectMQTT();
        addEvent('Dashboard iniciado correctamente', 'info');
    } else {
        document.getElementById('login-error').style.display = 'block';
        document.getElementById('password-input').value = '';
        document.getElementById('password-input').focus();
        setTimeout(() => {
            document.getElementById('login-error').style.display = 'none';
        }, 3000);
    }
}

function logout() {
    if (confirm('¿Confirmar cierre de sesión?')) {
        if (client) client.end();
        for (let inst in beepIntervals) stopBeep(inst);
        if (espStatus.checkInterval) {
            clearInterval(espStatus.checkInterval);
        }
        document.getElementById('dashboard').style.display = 'none';
        document.getElementById('login-screen').style.display = 'flex';
        document.getElementById('password-input').value = '';
        eventLog = [];
    }
}

// ===== MQTT =====
const broker = "wss://430b579b966d4e73a269ce0c803564a7.s1.eu.hivemq.cloud:8884/mqtt";
const options = {
    clientId: 'Dashboard_' + Math.random().toString(16).substr(2, 8),
    username: 'Telemetria-Nano',
    password: 'Telemetria01',
    clean: true,
    reconnectPeriod: 5000
};

// ===== VARIABLES GLOBALES =====
let client;
let bomba1State = false;
let bomba2State = false;
let servoAngle = 0;
let startTime = Date.now();
let eventLog = [];
const MAX_EVENTS = 30;
let audioContext;
let beepIntervals = {};

let alarmStates = {
    nivel: { high: false, low: false, acknowledged: false },
    presion: { high: false, low: false, acknowledged: false }
};

let alarmConfigs = {
    nivel: { high: 80, low: 20, alarmEnabled: true, beepEnabled: true },
    presion: { high: 80, low: 20, alarmEnabled: true, beepEnabled: true }
};

// ===== ESP32 STATUS =====
let espStatus = {
    online: false,
    lastHeartbeat: 0,
    heartbeatTimeout: 30000,
    checkInterval: null,
    statusReceived: false
};

// ===== TIMESTAMPS =====
function getDateTimeString() {
    const now = new Date();
    const h = String(now.getHours()).padStart(2, '0');
    const m = String(now.getMinutes()).padStart(2, '0');
    const s = String(now.getSeconds()).padStart(2, '0');
    const d = now.getDate();
    const mes = now.getMonth() + 1;
    const a = String(now.getFullYear()).slice(-2);
    return h + ':' + m + ':' + s + ' ' + d + '/' + mes + '/' + a;
}

function updateTimestamp(id) {
    const el = document.getElementById(id + '-timestamp');
    if (el) el.textContent = getDateTimeString();
}

// ===== ESP32 STATUS =====
function updateESPStatus(status) {
    const indicator = document.getElementById('esp-indicator');
    const statusText = document.getElementById('esp-status');

    if (indicator) {
        indicator.className = 'esp-indicator ' + status;
    }

    if (statusText) {
        statusText.className = status;
        if (status === 'online') {
            statusText.textContent = 'ESP32: Online ✓';
            espStatus.online = true;
            espStatus.statusReceived = true;
        } else if (status === 'offline') {
            statusText.textContent = 'ESP32: Offline ✗';
            espStatus.online = false;
        } else {
            statusText.textContent = 'ESP32: Esperando...';
            espStatus.online = false;
        }
    }
}

function checkHeartbeat() {
    const now = Date.now();

    if (!espStatus.statusReceived && (now - startTime) > 30000) {
        updateESPStatus('offline');
        if (!document.getElementById('heartbeat-warning')) {
            addEvent('⚠️ ESP32: No se recibe heartbeat - dispositivo offline', 'alarm');
        }
        return;
    }

    if (espStatus.lastHeartbeat > 0) {
        const timeSinceLastBeat = now - espStatus.lastHeartbeat;
        if (timeSinceLastBeat > espStatus.heartbeatTimeout) {
            if (espStatus.online) {
                updateESPStatus('offline');
                addEvent('⚠️ ESP32: Timeout de heartbeat - dispositivo offline', 'alarm');
            }
        }
    }
}

// ===== FUNCIONES DE ALARMAS Y EVENTOS =====
function loadConfigs() {
    const saved = localStorage.getItem('scada_alarm_configs');
    if (saved) {
        try { alarmConfigs = JSON.parse(saved); } catch (e) {}
    }
    updateAllMarkers();
}

function saveConfigs() {
    localStorage.setItem('scada_alarm_configs', JSON.stringify(alarmConfigs));
}

let currentConfigInstrument = null;

function openConfig(instrument) {
    currentConfigInstrument = instrument;
    const config = alarmConfigs[instrument];
    document.getElementById('modal-title').textContent = 'Configuración - ' + instrument.toUpperCase();
    document.getElementById('config-high').value = config.high;
    document.getElementById('config-low').value = config.low;
    document.getElementById('config-alarm-enabled').checked = config.alarmEnabled;
    document.getElementById('config-beep-enabled').checked = config.beepEnabled;
    document.getElementById('config-modal').classList.add('visible');
}

function closeConfig() {
    document.getElementById('config-modal').classList.remove('visible');
    currentConfigInstrument = null;
}

function saveConfig() {
    if (!currentConfigInstrument) return;
    const high = parseInt(document.getElementById('config-high').value);
    const low = parseInt(document.getElementById('config-low').value);
    if (high <= low) {
        alert('⚠️ El Set Point Alto debe ser mayor que el Bajo');
        return;
    }
    alarmConfigs[currentConfigInstrument] = {
        high: high,
        low: low,
        alarmEnabled: document.getElementById('config-alarm-enabled').checked,
        beepEnabled: document.getElementById('config-beep-enabled').checked
    };
    saveConfigs();
    updateMarkers(currentConfigInstrument);
    addEvent('⚙️ Configuración guardada - ' + currentConfigInstrument.toUpperCase(), 'control');
    closeConfig();
}

function resetConfig() {
    if (!currentConfigInstrument) return;
    if (confirm('¿Restaurar configuración por defecto?')) {
        alarmConfigs[currentConfigInstrument] = { high: 80, low: 20, alarmEnabled: true, beepEnabled: true };
        saveConfigs();
        openConfig(currentConfigInstrument);
        updateMarkers(currentConfigInstrument);
        addEvent('🔄 Configuración restaurada - ' + currentConfigInstrument.toUpperCase(), 'control');
    }
}

// ===== BEEP =====
function initAudio() {
    if (!audioContext) {
        audioContext = new(window.AudioContext || window.webkitAudioContext)();
    }
}

function playBeep() {
    if (!audioContext) return;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.frequency.value = 800;
    osc.type = 'sine';
    gain.gain.setValueAtTime(0.3, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.3);
    osc.start(audioContext.currentTime);
    osc.stop(audioContext.currentTime + 0.3);
}

function startBeep(instrument) {
    if (beepIntervals[instrument]) return;
    playBeep();
    beepIntervals[instrument] = setInterval(playBeep, 10000);
}

function stopBeep(instrument) {
    if (beepIntervals[instrument]) {
        clearInterval(beepIntervals[instrument]);
        delete beepIntervals[instrument];
    }
}

// ===== ALARMAS =====
function checkAlarm(instrument, value) {
    const config = alarmConfigs[instrument];
    const state = alarmStates[instrument];
    if (!config || !state) return;

    if (!config.alarmEnabled) {
        if (state.high || state.low) {
            state.high = false;
            state.low = false;
            state.acknowledged = false;
            stopBeep(instrument);
            updateAlarmUI(instrument);
        }
        return;
    }

    let alarmTriggered = false;

    if (value >= config.high && !state.high) {
        state.high = true;
        state.acknowledged = false;
        alarmTriggered = true;
        addEvent('🚨 ALARMA ALTA - ' + instrument.toUpperCase() + ': ' + value + '% (>= ' + config.high + '%)', 'alarm');
    } else if (value < config.high - 2 && state.high) {
        state.high = false;
        addEvent('✓ Alarma alta normalizada - ' + instrument.toUpperCase(), 'info');
    }

    if (value <= config.low && !state.low) {
        state.low = true;
        state.acknowledged = false;
        alarmTriggered = true;
        addEvent('⚠ ALARMA BAJA - ' + instrument.toUpperCase() + ': ' + value + '% (<= ' + config.low + '%)', 'alarm');
    } else if (value > config.low + 2 && state.low) {
        state.low = false;
        addEvent('✓ Alarma baja normalizada - ' + instrument.toUpperCase(), 'info');
    }

    if (alarmTriggered && config.beepEnabled && !state.acknowledged) {
        initAudio();
        startBeep(instrument);
    }

    if (!state.high && !state.low) {
        stopBeep(instrument);
        state.acknowledged = false;
    }

    updateAlarmUI(instrument);
}

function updateAlarmUI(instrument) {
    const state = alarmStates[instrument];
    const card = document.getElementById('card-' + instrument);
    const ackBtn = document.getElementById(instrument + '-ack');
    const badgeHigh = document.getElementById(instrument + '-badge-high');
    const badgeLow = document.getElementById(instrument + '-badge-low');

    badgeHigh.style.display = state.high ? 'inline-block' : 'none';
    badgeLow.style.display = state.low ? 'inline-block' : 'none';

    if (state.high || state.low) {
        card.classList.add('alarm-active');
        if (!state.acknowledged) ackBtn.classList.add('visible');
        else ackBtn.classList.remove('visible');
    } else {
        card.classList.remove('alarm-active');
        ackBtn.classList.remove('visible');
    }
    updateSilenceAllButton();
}

function updateSilenceAllButton() {
    const btn = document.getElementById('silence-all');
    let hasAlarms = false;
    for (let inst in alarmStates) {
        if ((alarmStates[inst].high || alarmStates[inst].low) && !alarmStates[inst].acknowledged) {
            hasAlarms = true;
            break;
        }
    }
    btn.classList.toggle('visible', hasAlarms);
}

function acknowledgeAlarm(instrument) {
    const state = alarmStates[instrument];
    if (!state) return;
    state.acknowledged = true;
    stopBeep(instrument);
    updateAlarmUI(instrument);
    addEvent('✓ Alarma reconocida - ' + instrument.toUpperCase(), 'control');
}

function silenceAllAlarms() {
    for (let inst in alarmStates) {
        if (alarmStates[inst].high || alarmStates[inst].low) {
            acknowledgeAlarm(inst);
        }
    }
    addEvent('🔇 Todas las alarmas silenciadas', 'control');
}

// ===== BARRAS =====
function updateBar(instrument, value) {
    const bar = document.getElementById(instrument + '-bar');
    const config = alarmConfigs[instrument];
    if (!bar || !config) return;
    bar.style.height = value + '%';
    bar.className = (value >= config.high || value <= config.low) ? 'bar-fill yellow' : 'bar-fill green';
}

function updateMarkers(instrument) {
    const container = document.getElementById(instrument + '-markers');
    const config = alarmConfigs[instrument];
    if (!container || !config) return;
    container.innerHTML = '';
    const h = document.createElement('div');
    h.className = 'marker high';
    h.style.bottom = config.high + '%';
    h.setAttribute('data-value', 'H: ' + config.high + '%');
    container.appendChild(h);
    const l = document.createElement('div');
    l.className = 'marker low';
    l.style.bottom = config.low + '%';
    l.setAttribute('data-value', 'L: ' + config.low + '%');
    container.appendChild(l);
}

function updateAllMarkers() {
    updateMarkers('nivel');
    updateMarkers('presion');
}

// ===== EVENTOS =====
function addEvent(message, type) {
    const timestamp = new Date().toLocaleTimeString();
    eventLog.unshift({ timestamp, message, type: type || 'info' });
    if (eventLog.length > MAX_EVENTS) eventLog.pop();
    updateEventLogDisplay();
}

function updateEventLogDisplay() {
    const container = document.getElementById('event-log-popup');
    if (!container) return;
    if (eventLog.length === 0) {
        container.innerHTML = '<div style="text-align:center;padding:30px;opacity:0.6;">No hay eventos registrados</div>';
        return;
    }
    container.innerHTML = eventLog.map(e =>
        '<div class="event-item ' + e.type + '"><span class="event-timestamp">[' + e.timestamp + ']</span> ' + e.message + '</div>'
    ).join('');
}

function openEventLog() {
    document.getElementById('event-log-modal').classList.add('visible');
    updateEventLogDisplay();
}

function closeEventLog() {
    document.getElementById('event-log-modal').classList.remove('visible');
}

function clearEventLog() {
    if (confirm('¿Estás seguro de que quieres borrar todos los eventos?')) {
        eventLog = [];
        updateEventLogDisplay();
        addEvent('🗑️ Registro de eventos limpiado', 'info');
    }
}

// ===== TEMAS =====
function toggleTheme() {
    const body = document.body;
    const text = document.getElementById('theme-text');
    if (body.classList.contains('theme-dark')) {
        body.classList.remove('theme-dark');
        body.classList.add('theme-light');
        text.textContent = '🌙 TEMA OSCURO';
        addEvent('Tema cambiado a CLARO', 'info');
    } else {
        body.classList.remove('theme-light');
        body.classList.add('theme-dark');
        text.textContent = '☀️ TEMA CLARO';
        addEvent('Tema cambiado a OSCURO', 'info');
    }
}

// ===== CONTROLES =====
function updateBomba1UI(state) {
    bomba1State = state;
    const btn = document.getElementById('bomba1-btn');
    const text = document.getElementById('bomba1-text');
    if (state) {
        btn.className = 'btn on';
        text.textContent = 'APAGAR';
    } else {
        btn.className = 'btn off';
        text.textContent = 'ENCENDER';
    }
}

function updateBomba2UI(state) {
    bomba2State = state;
    const btn = document.getElementById('bomba2-btn');
    const text = document.getElementById('bomba2-text');
    if (state) {
        btn.className = 'btn on';
        text.textContent = 'APAGAR';
    } else {
        btn.className = 'btn off';
        text.textContent = 'ENCENDER';
    }
}

function updateServoUI(angle) {
    servoAngle = angle;
    document.getElementById('servo-slider').value = angle;
    document.getElementById('servo-display').textContent = angle + '°';
}

function toggleBomba1() {
    if (!client || !client.connected) {
        addEvent('⚠️ No hay conexión MQTT', 'alarm');
        return;
    }
    bomba1State = !bomba1State;
    client.publish('esp32/control/bomba1', bomba1State ? '1' : '0');
    updateBomba1UI(bomba1State);
    updateTimestamp('bomba1');
    addEvent('Bomba 1 ' + (bomba1State ? 'ENCENDIDA' : 'APAGADA'), 'control');
}

function toggleBomba2() {
    if (!client || !client.connected) {
        addEvent('⚠️ No hay conexión MQTT', 'alarm');
        return;
    }
    bomba2State = !bomba2State;
    client.publish('esp32/control/bomba2', bomba2State ? '1' : '0');
    updateBomba2UI(bomba2State);
    updateTimestamp('bomba2');
    addEvent('Bomba 2 ' + (bomba2State ? 'ENCENDIDA' : 'APAGADA'), 'control');
}

// ===== SLIDER =====
const slider = document.getElementById('servo-slider');
let isDragging = false;

function getThumbPosition(sliderElement) {
    const rect = sliderElement.getBoundingClientRect();
    const thumbWidth = 28;
    const min = parseFloat(sliderElement.min) || 0;
    const max = parseFloat(sliderElement.max) || 100;
    const value = parseFloat(sliderElement.value);
    const percentage = (value - min) / (max - min);
    const thumbLeft = rect.left + percentage * (rect.width - thumbWidth);
    const thumbRight = thumbLeft + thumbWidth;
    return { left: thumbLeft, right: thumbRight, center: (thumbLeft + thumbRight) / 2 };
}

slider.addEventListener('pointerdown', function(e) {
    if (e.pointerType === 'touch') return;
    const thumb = getThumbPosition(this);
    if (e.clientX < thumb.left - 5 || e.clientX > thumb.right + 5) {
        e.preventDefault();
        return;
    }
    isDragging = true;
    this.classList.add('dragging');
    document.body.style.cursor = 'grabbing';
});

slider.addEventListener('touchstart', function(e) {
    const touch = e.touches[0];
    const thumb = getThumbPosition(this);
    const touchX = touch.clientX;
    if (touchX < thumb.left - 20 || touchX > thumb.right + 20) {
        e.preventDefault();
        return;
    }
    isDragging = true;
    this.classList.add('dragging');
});

document.addEventListener('pointerup', function() {
    if (isDragging) {
        isDragging = false;
        slider.classList.remove('dragging');
        document.body.style.cursor = '';
    }
});

document.addEventListener('touchend', function() {
    if (isDragging) {
        isDragging = false;
        slider.classList.remove('dragging');
    }
});

slider.addEventListener('pointerleave', function() {
    if (isDragging) {
        isDragging = false;
        this.classList.remove('dragging');
        document.body.style.cursor = '';
    }
});

slider.addEventListener('touchcancel', function() {
    if (isDragging) {
        isDragging = false;
        this.classList.remove('dragging');
    }
});

slider.addEventListener('input', function(e) {
    if (!isDragging) return;
    document.getElementById('servo-display').textContent = e.target.value + '°';
});

slider.addEventListener('change', function(e) {
    const angle = parseInt(e.target.value);
    servoAngle = angle;
    if (client && client.connected) {
        client.publish('esp32/control/valvula', angle.toString());
    } else {
        addEvent('⚠️ No hay conexión MQTT para enviar comando', 'alarm');
    }
    updateTimestamp('servo');
    addEvent('Válvula ajustada a ' + angle + '°', 'control');
    isDragging = false;
    this.classList.remove('dragging');
    document.body.style.cursor = '';
});

// ===== INDICADORES =====
function updateIndicator(id, status) {
    const el = document.getElementById(id);
    if (el) el.className = 'status-indicator ' + status;
}

// ===== MQTT =====
function connectMQTT() {
    client = mqtt.connect(broker, options);

    client.on('connect', function() {
        updateIndicator('mqtt-indicator', 'connected');
        document.getElementById('mqtt-status').textContent = 'MQTT: Conectado ✓';
        addEvent('Conectado a broker MQTT', 'info');

        const opts = { qos: 1 };
        client.subscribe('esp32/system/status', opts);
        client.subscribe('esp32/system/heartbeat', opts);
        client.subscribe('esp32/sensores/#', opts);
        client.subscribe('esp32/alarmas/#', opts);
        client.subscribe('esp32/system/#', opts);
        client.subscribe('esp32/estado/bomba1', opts);
        client.subscribe('esp32/estado/bomba2', opts);
        client.subscribe('esp32/estado/valvula', opts);

        if (espStatus.checkInterval) {
            clearInterval(espStatus.checkInterval);
        }
        espStatus.checkInterval = setInterval(checkHeartbeat, 5000);

        setTimeout(function() {
            if (client && client.connected) {
                client.publish('esp32/control/request_state', '1');
                console.log('📤 Estado solicitado al ESP32');
            }
        }, 500);
    });

    client.on('message', function(topic, message) {
        const msg = message.toString();

        if (topic === 'esp32/system/status') {
            if (msg === 'online') {
                updateESPStatus('online');
                addEvent('✅ ESP32: Conectado', 'info');
            } else if (msg === 'offline') {
                updateESPStatus('offline');
                addEvent('⚠️ ESP32: Desconectado (LWT)', 'alarm');
            }
            return;
        }

        if (topic === 'esp32/system/heartbeat') {
            espStatus.lastHeartbeat = Date.now();
            if (!espStatus.online && espStatus.statusReceived) {
                updateESPStatus('online');
                addEvent('✅ ESP32: Reconectado', 'info');
            } else if (!espStatus.statusReceived) {
                updateESPStatus('online');
                espStatus.statusReceived = true;
            }
            return;
        }

        switch (topic) {
            case 'esp32/sensores/nivel': {
                const val = parseInt(msg);
                document.getElementById('nivel-value').textContent = val + '%';
                updateBar('nivel', val);
                checkAlarm('nivel', val);
                break;
            }
            case 'esp32/sensores/presion': {
                const val = parseInt(msg);
                document.getElementById('presion-value').textContent = val + '%';
                updateBar('presion', val);
                checkAlarm('presion', val);
                break;
            }
            case 'esp32/sensores/puerta': {
                const val = msg === '1';
                const el = document.getElementById('puerta-value');
                const newText = val ? 'ABIERTA' : 'CERRADA';
                el.textContent = newText;
                el.className = 'card-value ' + (val ? 'status-alarm' : 'status-normal');
                updateTimestamp('puerta');
                addEvent('🚪 Puerta: ' + newText, val ? 'alarm' : 'info');
                break;
            }
            case 'esp32/sensores/sensor_nivel': {
                const val = msg === '1';
                const el = document.getElementById('sensor-nivel-value');
                const newText = val ? 'ALTO' : 'BAJO';
                el.textContent = newText;
                el.className = 'card-value ' + (val ? 'status-normal' : 'status-warning');
                updateTimestamp('sensor-nivel');
                addEvent('📏 Sensor Nivel: ' + newText, 'info');
                break;
            }
            case 'esp32/estado/bomba1': {
                const val = msg === '1';
                updateBomba1UI(val);
                updateTimestamp('bomba1');
                break;
            }
            case 'esp32/estado/bomba2': {
                const val = msg === '1';
                updateBomba2UI(val);
                updateTimestamp('bomba2');
                break;
            }
            case 'esp32/estado/valvula': {
                const val = parseInt(msg);
                updateServoUI(val);
                updateTimestamp('servo');
                break;
            }
            case 'esp32/alarmas/conteo':
                document.getElementById('alarm-count').textContent = msg;
                break;
            case 'esp32/system/memory':
                document.getElementById('memory').textContent = Math.round(parseInt(msg) / 1024) + ' KB';
                break;
        }
    });

    client.on('error', function() {
        updateIndicator('mqtt-indicator', 'disconnected');
        document.getElementById('mqtt-status').textContent = 'MQTT: Error ✗';
        addEvent('Error de conexión MQTT', 'alarm');
        updateESPStatus('offline');
    });

    client.on('close', function() {
        updateESPStatus('offline');
    });

    client.on('reconnect', function() {
        updateIndicator('mqtt-indicator', 'connecting');
        document.getElementById('mqtt-status').textContent = 'MQTT: Reconectando...';
    });
}

// ===== UPTIME =====
setInterval(function() {
    const uptime = Math.floor((Date.now() - startTime) / 1000);
    const h = String(Math.floor(uptime / 3600)).padStart(2, '0');
    const m = String(Math.floor((uptime % 3600) / 60)).padStart(2, '0');
    const s = String(uptime % 60).padStart(2, '0');
    document.getElementById('uptime').textContent = h + ':' + m + ':' + s;
}, 1000);

// ===== LOGOUT CONTAINER - SCROLL DETECTION =====
document.addEventListener('scroll', function() {
    const container = document.getElementById('logout-container');
    const scrollY = window.scrollY;
    const windowHeight = window.innerHeight;
    const documentHeight = document.documentElement.scrollHeight;
    if (scrollY + windowHeight >= documentHeight - 50) {
        container.classList.add('visible');
    } else {
        container.classList.remove('visible');
    }
});

// ===== INICIO =====
window.onload = function() {
    document.getElementById('password-input').focus();
};