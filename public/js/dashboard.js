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

socket.on('alarm_count', (data)
