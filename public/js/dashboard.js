// ============================================================
// SCADA NANO v2.0 - Dashboard JavaScript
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
// RECIBIR DATOS DEL SERVIDOR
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
    if (data.length > 0) {
        document.querySelector('#last-event span').textContent = data[0].message || '--';
    }
    renderEvents();
});

// ============================================================
// ACTUALIZACIONES EN TIEMPO REAL
// ============================================================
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

socket.on('esp32_ip', (data) => {
    console.log('📡 IP ESP32:', data.ip);
    // Puedes mostrar la IP en algún lugar si quieres
});

socket.on('heartbeat', (data) => {
    const time = new Date(data.timestamp);
    document.getElementById('last-heartbeat').textContent = `💓 ${time.toLocaleTimeString()}`;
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
    switch(sensorId) {
        case 'nivel':
            document.getElementById('nivel-value').textContent = value + '%';
            document.getElementById('nivel-timestamp').textContent = new Date().toLocaleTimeString();
            break;
        case 'presion':
            document.getElementById('presion-value').textContent = value + '%';
            document.getElementById('presion-timestamp').textContent = new Date().toLocaleTimeString();
            break;
        case 'puerta':
            const puertaText = value === '1' ? 'ABIERTA' : 'CERRADA';
            document.getElementById('puerta-value').textContent = puertaText;
            document.getElementById('puerta-value').className = 'card-value ' + (value === '1' ? 'status-alarm' : 'status-normal');
            document.getElementById('puerta-timestamp').textContent = new Date().toLocaleTimeString();
            break;
        case 'sensor_nivel':
            const nivelText = value === '1' ? 'ALTO' : 'BAJO';
            document.getElementById('sensor-nivel-value').textContent = nivelText;
            document.getElementById('sensor-nivel-value').className = 'card-value ' + (value === '1' ? 'status-normal' : 'status-warning');
            document.getElementById('sensor-nivel-timestamp').textContent = new Date().toLocaleTimeString();
            break;
        case 'bomba1':
            bomba1State = value === '1';
            const btn1 = document.getElementById('bomba1-btn');
            btn1.className = `btn ${bomba1State ? 'on' : 'off'}`;
            document.getElementById('bomba1-text').textContent = bomba1State ? 'APAGAR' : 'ENCENDER';
            document.getElementById('bomba1-timestamp').textContent = new Date().toLocaleTimeString();
            break;
        case 'bomba2':
            bomba2State = value === '1';
            const btn2 = document.getElementById('bomba2-btn');
            btn2.className = `btn ${bomba2State ? 'on' : 'off'}`;
            document.getElementById('bomba2-text').textContent = bomba2State ? 'APAGAR' : 'ENCENDER';
            document.getElementById('bomba2-timestamp').textContent = new Date().toLocaleTimeString();
            break;
        case 'valvula':
            const angle = parseInt(value) || 0;
            document.getElementById('servo-slider').value = angle;
            document.getElementById('servo-display').textContent = angle + '°';
            document.getElementById('servo-timestamp').textContent = new Date().toLocaleTimeString();
            break;
        case 'alarm_count':
            document.getElementById('alarm-count').textContent = value || 0;
            break;
    }
}

function updateAlarmUI() {
    const card = document.getElementById('card-alarm');
    const statusEl = document.getElementById('alarm-status');
    const countEl = document.getElementById('alarm-count');
    
    if (alarmActive) {
        card.classList.add('card-alarm-active');
        statusEl.innerHTML = '<span class="alarm-badge active">🚨 ALARMA ACTIVA</span>';
        // Reproducir sonido de alarma (opcional)
        // playAlarmSound();
    } else {
        card.classList.remove('card-alarm-active');
        statusEl.innerHTML = '<span class="alarm-badge inactive">✅ Sistema Normal</span>';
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
    
    // Enviar comando al servidor
    socket.emit('control', { actuator, value });
    
    // Actualizar UI inmediatamente (feedback)
    if (num === 1) {
        bomba1State = newState;
        const btn = document.getElementById('bomba1-btn');
        btn.className = `btn ${newState ? 'on' : 'off'}`;
        document.getElementById('bomba1-text').textContent = newState ? 'APAGAR' : 'ENCENDER';
        document.getElementById('bomba1-timestamp').textContent = new Date().toLocaleTimeString();
    } else {
        bomba2State = newState;
        const btn = document.getElementById('bomba2-btn');
        btn.className = `btn ${newState ? 'on' : 'off'}`;
        document.getElementById('bomba2-text').textContent = newState ? 'APAGAR' : 'ENCENDER';
        document.getElementById('bomba2-timestamp').textContent = new Date().toLocaleTimeString();
    }
}

// ===== SLIDER VÁLVULA =====
const slider = document.getElementById('servo-slider');
let sliderTimeout = null;

slider.addEventListener('input', function() {
    const value = this.value;
    document.getElementById('servo-display').textContent = value + '°';
    this.classList.add('dragging');
});

slider.addEventListener('change', function() {
    const value = parseInt(this.value);
    this.classList.remove('dragging');
    socket.emit('control', { actuator: 'valvula', value: String(value) });
    document.getElementById('servo-timestamp').textContent = new Date().toLocaleTimeString();
});

// ============================================================
// EVENTOS
// ============================================================
function openEvents() {
    document.getElementById('event-modal').classList.add('visible');
    renderEvents();
}

function closeEvents() {
    document.getElementById('event-modal').classList.remove('visible');
}

function renderEvents() {
    const container = document.getElementById('event-list');
    if (!events || events.length === 0) {
        container.innerHTML = '<div class="loading-text">No hay eventos registrados</div>';
        return;
    }
    container.innerHTML = events.map(e => {
        const type = e.type || 'info';
        return `
            <div class="event-item ${type}">
                <span class="event-timestamp">${formatDate(e.timestamp)}</span>
                <span class="event-message">${e.message || '--'}</span>
            </div>
        `;
    }).join('');
}

function formatDate(dateStr) {
    if (!dateStr) return '--:--:--';
    try {
        const date = new Date(dateStr);
        return date.toLocaleTimeString() + ' ' + date.toLocaleDateString();
    } catch {
        return dateStr;
    }
}

function clearEvents() {
    if (!confirm('¿Estás seguro de que quieres borrar todos los eventos?')) return;
    
    fetch('/api/events', { method: 'DELETE' })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                events = [];
                document.getElementById('event-count').textContent = '0';
                renderEvents();
                document.querySelector('#last-event span').textContent = '--';
                console.log('🗑️ Eventos eliminados');
            }
        })
        .catch(err => console.error('Error:', err));
}

// ============================================================
// SOLICITAR ESTADO
// ============================================================
function requestState() {
    socket.emit('request_state');
    fetch('/api/request_state', { method: 'POST' })
        .then(res => res.json())
        .then(data => {
            console.log('📤 Estado solicitado:', data);
            if (data.success) {
                // Mostrar feedback
                const btn = document.querySelector('.btn-refresh');
                btn.textContent = '🔄 Solicitando...';
                setTimeout(() => {
                    btn.textContent = '🔄 Actualizar';
                }, 2000);
            }
        })
        .catch(err => console.error('Error:', err));
}

// ============================================================
// UPTIME
// ============================================================
let startTime = Date.now();
setInterval(() => {
    const uptime = Math.floor((Date.now() - startTime) / 1000);
    const h = String(Math.floor(uptime / 3600)).padStart(2, '0');
    const m = String(Math.floor((uptime % 3600) / 60)).padStart(2, '0');
    const s = String(uptime % 60).padStart(2, '0');
    document.getElementById('uptime').textContent = h + ':' + m + ':' + s;
}, 1000);

// ============================================================
// INICIO
// ============================================================
console.log('🏭 SCADA NANO v2.0 Dashboard');
console.log('🔌 Conectando al servidor...');

// Agregar estilos para estados
const style = document.createElement('style');
style.textContent = `
    .status-normal { color: #00AA00; }
    .status-warning { color: #FFD700; }
    .status-alarm { color: #DC143C; }
`;
document.head.appendChild(style);