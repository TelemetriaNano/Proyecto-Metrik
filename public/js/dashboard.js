// ============================================================
// SCADA NANO v2.0 - DASHBOARD INDUSTRIAL
// ============================================================

// ============================================================
// WEBSOCKET
// ============================================================
const socket = io();

let state = {};
let events = [];
let bomba1State = false;
let bomba2State = false;
let alarmActive = false;

let alarmStates = {
    nivel: { high: false, low: false, acknowledged: false },
    presion: { high: false, low: false, acknowledged: false }
};

let alarmConfigs = {
    nivel: { high: 80, low: 20, alarmEnabled: true, beepEnabled: true },
    presion: { high: 80, low: 20, alarmEnabled: true, beepEnabled: true }
};

let currentConfigInstrument = null;
let audioContext = null;
let beepInterval = null;
let startTime = Date.now();

// ============================================================
// CONEXIÓN WEBSOCKET
// ============================================================
socket.on('connect', () => {
    console.log('✅ Conectado al servidor');
    updateIndicator('server-indicator', 'online');
    document.getElementById('server-status').textContent = 'Servidor: Conectado ✓';
});

socket.on('disconnect', () => {
    updateIndicator('server-indicator', 'offline');
    document.getElementById('server-status').textContent = 'Servidor: Desconectado ✗';
});

// ============================================================
// RECIBIR DATOS
// ============================================================
socket.on('state_update', (data) => {
    console.log('📊 Estado recibido:', data.length, 'sensores');
    data.forEach(item => {
        state[item.sensor_id] = item.value;
        updateSensorUI(item.sensor_id, item.value);
    });
});

socket.on('events_update', (data) => {
    console.log('📋 Eventos recibidos:', data.length);
    events = data;
    document.getElementById('event-count').textContent = data.length || 0;
    renderEvents();
});

socket.on('sensor_update', (data) => {
    console.log('🔄 Sensor actualizado:', data.sensor_id, '=', data.value);
    state[data.sensor_id] = data.value;
    updateSensorUI(data.sensor_id, data.value);
});

socket.on('alarm_update', (data) => {
    console.log('🚨 Alarma:', data.status);
    alarmActive = data.status === 'active';
    updateAlarmUI();
});

socket.on('esp32_status', (data) => {
    console.log('📡 ESP32:', data.status);
    const isOnline = data.status === 'online';
    updateIndicator('mqtt-indicator', isOnline ? 'online' : 'offline');
    document.getElementById('mqtt-status').textContent = `MQTT: ${isOnline ? 'Conectado ✓' : 'Desconectado ✗'}`;
});

socket.on('heartbeat', (data) => {
    // No hacer nada, solo mantener conexión
});

socket.on('esp32_memory', (data) => {
    document.getElementById('memory').textContent = Math.round(parseInt(data.memory) / 1024) + ' KB';
});

socket.on('alarm_count', (data) => {
    document.getElementById('alarm-count').textContent = data.count || 0;
});

// ============================================================
// ACTUALIZAR UI
// ============================================================
function updateIndicator(id, status) {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = `indicator ${status}`;
}

function updateSensorUI(sensorId, value) {
    switch (sensorId) {
        case 'nivel': {
            const val = parseInt(value) || 0;
            document.getElementById('nivel-value').textContent = val + '%';
            updateBar('nivel', val);
            checkAlarm('nivel', val);
            break;
        }
        case 'presion': {
            const val = parseInt(value) || 0;
            document.getElementById('presion-value').textContent = val + '%';
            updateBar('presion', val);
            checkAlarm('presion', val);
            break;
        }
        case 'puerta': {
            const val = value === '1';
            const el = document.getElementById('puerta-value');
            const newText = val ? 'ABIERTA' : 'CERRADA';
            el.textContent = newText;
            el.className = 'card-value ' + (val ? 'status-alarm' : 'status-normal');
            document.getElementById('puerta-timestamp').textContent = getDateTimeString();
            break;
        }
        case 'sensor_nivel': {
            const val = value === '1';
            const el = document.getElementById('sensor-nivel-value');
            const newText = val ? 'ALTO' : 'BAJO';
            el.textContent = newText;
            el.className = 'card-value ' + (val ? 'status-normal' : 'status-warning');
            document.getElementById('sensor-nivel-timestamp').textContent = getDateTimeString();
            break;
        }
        case 'bomba1': {
            const val = value === '1';
            bomba1State = val;
            const btn = document.getElementById('bomba1-btn');
            btn.className = `btn ${val ? 'on' : 'off'}`;
            document.getElementById('bomba1-text').textContent = val ? 'APAGAR' : 'ENCENDER';
            document.getElementById('bomba1-timestamp').textContent = getDateTimeString();
            break;
        }
        case 'bomba2': {
            const val = value === '1';
            bomba2State = val;
            const btn = document.getElementById('bomba2-btn');
            btn.className = `btn ${val ? 'on' : 'off'}`;
            document.getElementById('bomba2-text').textContent = val ? 'APAGAR' : 'ENCENDER';
            document.getElementById('bomba2-timestamp').textContent = getDateTimeString();
            break;
        }
        case 'valvula': {
            const angle = parseInt(value) || 0;
            document.getElementById('servo-slider').value = angle;
            document.getElementById('servo-display').textContent = angle + '°';
            document.getElementById('servo-timestamp').textContent = getDateTimeString();
            break;
        }
        case 'alarm_count': {
            document.getElementById('alarm-count').textContent = value || 0;
            break;
        }
    }
}

// ============================================================
// BARRAS
// ============================================================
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

// ============================================================
// ALARMAS
// ============================================================
function checkAlarm(instrument, value) {
    const config = alarmConfigs[instrument];
    const state = alarmStates[instrument];
    if (!config || !state) return;

    if (!config.alarmEnabled) {
        if (state.high || state.low) {
            state.high = false;
            state.low = false;
            state.acknowledged = false;
            stopBeep();
            updateAlarmUI(instrument);
        }
        return;
    }

    if (value >= config.high) {
        if (!state.high) {
            state.high = true;
            state.acknowledged = false;
            addEvent('🚨 ALARMA ALTA - ' + instrument.toUpperCase() + ': ' + value + '% (>= ' + config.high + '%)', 'alarm');
            startBeep();
        }
        updateAlarmUI(instrument);
        return;
    }

    if (value < config.high - 2) {
        if (state.high) {
            state.high = false;
            state.acknowledged = false;
            addEvent('✓ Alarma normalizada - ' + instrument.toUpperCase() + ': ' + value + '% (< ' + (config.high - 2) + '%)', 'info');
            stopBeep();
            updateAlarmUI(instrument);
        }
        return;
    }

    if (value <= config.low) {
        if (!state.low) {
            state.low = true;
            state.acknowledged = false;
            addEvent('⚠ ALARMA BAJA - ' + instrument.toUpperCase() + ': ' + value + '% (<= ' + config.low + '%)', 'alarm');
            startBeep();
        }
        updateAlarmUI(instrument);
        return;
    }

    if (value > config.low + 2) {
        if (state.low) {
            state.low = false;
            state.acknowledged = false;
            addEvent('✓ Alarma baja normalizada - ' + instrument.toUpperCase() + ': ' + value + '% (> ' + (config.low + 2) + '%)', 'info');
            stopBeep();
            updateAlarmUI(instrument);
        }
    }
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
    stopBeep();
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

function updateAlarmStatusUI() {
    const statusEl = document.getElementById('alarm-status');
    if (alarmActive) {
        statusEl.textContent = '⚠️ ALARMA ACTIVA';
        statusEl.style.color = '#DC143C';
    } else {
        statusEl.textContent = 'Sistema Normal';
        statusEl.style.color = '#00AA00';
    }
}

// ============================================================
// BEEP
// ============================================================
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

function startBeep() {
    if (beepInterval) return;
    initAudio();
    playBeep();
    beepInterval = setInterval(playBeep, 10000);
}

function stopBeep() {
    if (beepInterval) {
        clearInterval(beepInterval);
        beepInterval = null;
    }
}

// ============================================================
// CONTROLES
// ============================================================
function toggleBomba(num) {
    const currentState = num === 1 ? bomba1State : bomba2State;
    const newState = !currentState;
    const actuator = 'bomba' + num;
    const value = newState ? '1' : '0';

    socket.emit('control', { actuator, value });

    if (num === 1) {
        bomba1State = newState;
        const btn = document.getElementById('bomba1-btn');
        btn.className = `btn ${newState ? 'on' : 'off'}`;
        document.getElementById('bomba1-text').textContent = newState ? 'APAGAR' : 'ENCENDER';
        document.getElementById('bomba1-timestamp').textContent = getDateTimeString();
        addEvent('💚 Bomba 1 ' + (newState ? 'ENCENDIDA' : 'APAGADA'), 'control');
    } else {
        bomba2State = newState;
        const btn = document.getElementById('bomba2-btn');
        btn.className = `btn ${newState ? 'on' : 'off'}`;
        document.getElementById('bomba2-text').textContent = newState ? 'APAGAR' : 'ENCENDER';
        document.getElementById('bomba2-timestamp').textContent = getDateTimeString();
        addEvent('💙 Bomba 2 ' + (newState ? 'ENCENDIDA' : 'APAGADA'), 'control');
    }
}

// ===== SLIDER =====
const slider = document.getElementById('servo-slider');
let isDragging = false;

slider.addEventListener('pointerdown', function(e) {
    isDragging = true;
    this.classList.add('dragging');
});

slider.addEventListener('pointerup', function(e) {
    if (isDragging) {
        isDragging = false;
        this.classList.remove('dragging');
        const value = parseInt(this.value);
        socket.emit('control', { actuator: 'valvula', value: String(value) });
        document.getElementById('servo-timestamp').textContent = getDateTimeString();
        addEvent('🎛️ Válvula ajustada a ' + value + '°', 'control');
    }
});

slider.addEventListener('touchstart', function(e) {
    isDragging = true;
    this.classList.add('dragging');
});

slider.addEventListener('touchend', function(e) {
    if (isDragging) {
        isDragging = false;
        this.classList.remove('dragging');
        const value = parseInt(this.value);
        socket.emit('control', { actuator: 'valvula', value: String(value) });
        document.getElementById('servo-timestamp').textContent = getDateTimeString();
        addEvent('🎛️ Válvula ajustada a ' + value + '°', 'control');
    }
});

slider.addEventListener('input', function(e) {
    document.getElementById('servo-display').textContent = e.target.value + '°';
});

// ============================================================
// EVENTOS
// ============================================================
function addEvent(message, type = 'info') {
    const timestamp = getDateTimeString();
    events.unshift({ timestamp, message, type: type || 'info' });
    if (events.length > 30) events.pop();
    renderEvents();
}

function renderEvents() {
    const container = document.getElementById('event-list');
    if (!container) return;
    if (events.length === 0) {
        container.innerHTML = '<div class="loading-text">No hay eventos registrados</div>';
        return;
    }
    container.innerHTML = events.map(e => `
        <div class="event-item ${e.type || 'info'}">
            <span class="event-timestamp">[${e.timestamp}]</span>
            ${e.message}
        </div>
    `).join('');
}

function openEvents() {
    document.getElementById('event-modal').classList.add('visible');
    renderEvents();
}

function closeEvents() {
    document.getElementById('event-modal').classList.remove('visible');
}

function clearEvents() {
    if (!confirm('¿Estás seguro de que quieres borrar todos los eventos?')) return;
    events = [];
    renderEvents();
    addEvent('🗑️ Registro de eventos limpiado', 'info');
}

// ============================================================
// CONFIGURACIÓN DE ALARMAS
// ============================================================
function openConfig(instrument) {
    currentConfigInstrument = instrument;
    const config = alarmConfigs[instrument];
    document.getElementById('modal-title').textContent = 'Configuración - ' + instrument.toUpperCase();
    document.getElementById('config-high').value = config.high;
    document.getElementById('config-low').value = config.low;
    document.getElementById('config-alarm-enabled').checked = config.alarmEnabled;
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
    updateMarkers(currentConfigInstrument);
    addEvent('⚙️ Configuración guardada - ' + currentConfigInstrument.toUpperCase(), 'control');
    closeConfig();
}

function resetConfig() {
    if (!currentConfigInstrument) return;
    if (confirm('¿Restaurar configuración por defecto?')) {
        alarmConfigs[currentConfigInstrument] = { high: 80, low: 20, alarmEnabled: true, beepEnabled: true };
        updateMarkers(currentConfigInstrument);
        openConfig(currentConfigInstrument);
        addEvent('🔄 Configuración restaurada - ' + currentConfigInstrument.toUpperCase(), 'control');
    }
}

// ============================================================
// TEMA
// ============================================================
function toggleTheme() {
    const body = document.body;
    const btn = document.querySelector('.theme-toggle');
    if (body.classList.contains('theme-dark')) {
        body.classList.remove('theme-dark');
        body.classList.add('theme-light');
        btn.textContent = '🌙 TEMA OSCURO';
        addEvent('Tema cambiado a CLARO', 'info');
    } else {
        body.classList.remove('theme-light');
        body.classList.add('theme-dark');
        btn.textContent = '☀️ TEMA CLARO';
        addEvent('Tema cambiado a OSCURO', 'info');
    }
}

// ============================================================
// SOLICITAR ESTADO
// ============================================================
function requestState() {
    socket.emit('request_state');
    fetch('/api/request_state', { method: 'POST' })
        .then(res => res.json())
        .then(data => console.log('📤 Estado solicitado:', data))
        .catch(err => console.error('Error:', err));
}

// ============================================================
// UTILIDADES
// ============================================================
function getDateTimeString() {
    const now = new Date();
    const h = String(now.getHours()).padStart(2, '0');
    const m = String(now.getMinutes()).padStart(2, '0');
    const s = String(now.getSeconds()).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const mes = String(now.getMonth() + 1).padStart(2, '0');
    const a = String(now.getFullYear()).slice(-2);
    return h + ':' + m + ':' + s + ' ' + d + '/' + mes + '/' + a;
}

// ============================================================
// UPTIME
// ============================================================
setInterval(function() {
    const uptime = Math.floor((Date.now() - startTime) / 1000);
    const h = String(Math.floor(uptime / 3600)).padStart(2, '0');
    const m = String(Math.floor((uptime % 3600) / 60)).padStart(2, '0');
    const s = String(uptime % 60).padStart(2, '0');
    document.getElementById('uptime').textContent = h + ':' + m + ':' + s;
}, 1000);

// ============================================================
// INICIO
// ============================================================
window.onload = function() {
    console.log('🏭 SCADA NANO v2.0 Dashboard Industrial');
    console.log('🔌 Conectando al servidor...');
    updateAllMarkers();
    
    // Cargar configuración guardada
    const saved = localStorage.getItem('scada_alarm_configs');
    if (saved) {
        try {
            const parsed = JSON.parse(saved);
            if (parsed.nivel) alarmConfigs.nivel = parsed.nivel;
            if (parsed.presion) alarmConfigs.presion = parsed.presion;
            updateAllMarkers();
        } catch (e) {}
    }
    
    // Guardar configuración al cambiar
    setInterval(() => {
        localStorage.setItem('scada_alarm_configs', JSON.stringify(alarmConfigs));
    }, 5000);
};
