// ============================================================
// SCADA NANO v2.0 - Servidor Central
// ============================================================

const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const mqtt = require('mqtt');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

// ============================================================
// CONFIGURACIÓN
// ============================================================
const CONFIG = {
    mqtt: {
        broker: process.env.MQTT_BROKER || 'wss://430b579b966d4e73a269ce0c803564a7.s1.eu.hivemq.cloud:8884/mqtt',
        username: process.env.MQTT_USER || 'Telemetria-Nano',
        password: process.env.MQTT_PASS || 'Telemetria01',
        clientId: 'Server_' + Math.random().toString(16).substr(2, 8)
    },
    server: {
        port: process.env.PORT || 3000
    },
    database: {
        path: process.env.DB_PATH || './database/scada_data.db'
    }
};

// ============================================================
// LOGGER
// ============================================================
const winston = require('winston');

const logger = winston.createLogger({
    level: 'info',
    format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.printf(({ timestamp, level, message }) => {
            return `[${timestamp}] ${level.toUpperCase()}: ${message}`;
        })
    ),
    transports: [
        new winston.transports.Console(),
        new winston.transports.File({ filename: 'logs/error.log', level: 'error' }),
        new winston.transports.File({ filename: 'logs/combined.log' })
    ]
});

// ============================================================
// BASE DE DATOS
// ============================================================
class Database {
    constructor() {
        const dir = path.dirname(CONFIG.database.path);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }

        this.db = new sqlite3.Database(CONFIG.database.path);
        this.initTables();
    }

    initTables() {
        this.db.run(`
            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                timestamp_iso TEXT,
                message TEXT,
                type TEXT,
                sensor_id TEXT
            )
        `);

        this.db.run(`
            CREATE TABLE IF NOT EXISTS sensor_state (
                sensor_id TEXT PRIMARY KEY,
                value TEXT,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                timestamp_iso TEXT
            )
        `);

        this.db.run(`
            CREATE TABLE IF NOT EXISTS config (
                key TEXT PRIMARY KEY,
                value TEXT,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `);

        logger.info('✅ Base de datos inicializada');
    }

    saveEvent(message, type = 'info', sensorId = null) {
        const timestamp = new Date();
        const iso = timestamp.toISOString();
        
        return new Promise((resolve, reject) => {
            this.db.run(
                `INSERT INTO events (timestamp, timestamp_iso, message, type, sensor_id) 
                 VALUES (?, ?, ?, ?, ?)`,
                [timestamp.toISOString(), iso, message, type, sensorId],
                function(err) {
                    if (err) reject(err);
                    else resolve(this.lastID);
                }
            );
        });
    }

    getEvents(limit = 30) {
        return new Promise((resolve, reject) => {
            this.db.all(
                `SELECT * FROM events ORDER BY timestamp DESC LIMIT ?`,
                [limit],
                (err, rows) => {
                    if (err) reject(err);
                    else resolve(rows);
                }
            );
        });
    }

    clearEvents() {
        return new Promise((resolve, reject) => {
            this.db.run(`DELETE FROM events`, (err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }

    saveSensorState(sensorId, value) {
        const timestamp = new Date();
        const iso = timestamp.toISOString();
        
        return new Promise((resolve, reject) => {
            this.db.run(
                `INSERT OR REPLACE INTO sensor_state (sensor_id, value, timestamp, timestamp_iso) 
                 VALUES (?, ?, ?, ?)`,
                [sensorId, value, timestamp.toISOString(), iso],
                function(err) {
                    if (err) reject(err);
                    else resolve(this.lastID);
                }
            );
        });
    }

    getAllSensorStates() {
        return new Promise((resolve, reject) => {
            this.db.all(
                `SELECT * FROM sensor_state`,
                (err, rows) => {
                    if (err) reject(err);
                    else resolve(rows);
                }
            );
        });
    }

    getSensorState(sensorId) {
        return new Promise((resolve, reject) => {
            this.db.get(
                `SELECT * FROM sensor_state WHERE sensor_id = ?`,
                [sensorId],
                (err, row) => {
                    if (err) reject(err);
                    else resolve(row);
                }
            );
        });
    }
}

// ============================================================
// CLIENTE MQTT
// ============================================================
class MQTTClient {
    constructor(db) {
        this.db = db;
        this.client = null;
        this.connected = false;
        this.broadcastFn = null;
        this.lastHeartbeat = null;
    }

    setBroadcast(fn) {
        this.broadcastFn = fn;
    }

    connect() {
        const options = {
            clientId: CONFIG.mqtt.clientId,
            username: CONFIG.mqtt.username,
            password: CONFIG.mqtt.password,
            clean: true,
            reconnectPeriod: 5000
        };

        this.client = mqtt.connect(CONFIG.mqtt.broker, options);

        this.client.on('connect', () => {
            logger.info('✅ Conectado a MQTT');
            this.connected = true;
            
            this.client.subscribe('esp32/sensores/#');
            this.client.subscribe('esp32/estado/#');
            this.client.subscribe('esp32/alarmas/#');
            this.client.subscribe('esp32/system/#');
            
            logger.info('📡 Suscripciones activas');
        });

        this.client.on('message', (topic, message) => {
            const msg = message.toString();
            this.handleMessage(topic, msg);
        });

        this.client.on('error', (err) => {
            logger.error('❌ Error MQTT:', err);
            this.connected = false;
        });

        this.client.on('close', () => {
            logger.warn('⚠️ Conexión MQTT cerrada');
            this.connected = false;
        });
    }

    handleMessage(topic, msg) {
        const parts = topic.split('/');
        const sensorType = parts[1];
        const sensorId = parts[2] || 'unknown';

        if (sensorType === 'sensores' || sensorType === 'estado') {
            this.db.saveSensorState(sensorId, msg).catch(err => {
                logger.error('Error guardando estado:', err);
            });
            
            if (sensorType === 'sensores') {
                const valueDisplay = this.formatValue(sensorId, msg);
                this.db.saveEvent(`📊 ${sensorId}: ${valueDisplay}`, 'sensor', sensorId)
                    .catch(err => logger.error('Error guardando evento:', err));
                
                if (this.broadcastFn) {
                    this.broadcastFn('sensor_update', { sensor_id: sensorId, value: msg });
                }
            }
        }

        if (sensorType === 'alarmas') {
            if (sensorId === 'estado') {
                const alarmMsg = msg === '1' ? '🚨 ALARMA ACTIVADA' : '✅ Alarma desactivada';
                this.db.saveEvent(alarmMsg, 'alarm', 'alarmas').catch(err => {
                    logger.error('Error guardando evento:', err);
                });
                
                if (this.broadcastFn) {
                    this.broadcastFn('alarm_update', { status: msg === '1' ? 'active' : 'inactive' });
                }
            }
            if (sensorId === 'conteo') {
                if (this.broadcastFn) {
                    this.broadcastFn('alarm_count', { count: parseInt(msg) || 0 });
                }
            }
        }

        if (sensorType === 'system') {
            if (sensorId === 'status') {
                const statusMsg = msg === 'online' ? '✅ ESP32 Conectado' : '⚠️ ESP32 Desconectado';
                this.db.saveEvent(statusMsg, 'system', 'esp32').catch(err => {
                    logger.error('Error guardando evento:', err);
                });
                if (this.broadcastFn) {
                    this.broadcastFn('esp32_status', { status: msg });
                }
            }
            if (sensorId === 'heartbeat') {
                this.lastHeartbeat = new Date().toISOString();
                if (this.broadcastFn) {
                    this.broadcastFn('heartbeat', { timestamp: this.lastHeartbeat });
                }
            }
            if (sensorId === 'ip') {
                if (this.broadcastFn) {
                    this.broadcastFn('esp32_ip', { ip: msg });
                }
            }
            if (sensorId === 'memory') {
                if (this.broadcastFn) {
                    this.broadcastFn('esp32_memory', { memory: msg });
                }
            }
        }
    }

    formatValue(sensorId, value) {
        switch(sensorId) {
            case 'nivel':
            case 'presion':
                return value + '%';
            case 'puerta':
                return value === '1' ? 'ABIERTA' : 'CERRADA';
            case 'sensor_nivel':
                return value === '1' ? 'ALTO' : 'BAJO';
            default:
                return value;
        }
    }

    publish(topic, message) {
        if (this.connected && this.client) {
            this.client.publish(topic, message);
            return true;
        }
        logger.warn('⚠️ MQTT no conectado');
        return false;
    }

    isConnected() {
        return this.connected;
    }
}

// ============================================================
// SERVIDOR EXPRESS / SOCKET.IO
// ============================================================
class Server {
    constructor(db, mqttClient) {
        this.db = db;
        this.mqtt = mqttClient;
        this.app = express();
        this.server = http.createServer(this.app);
        this.io = socketIo(this.server, {
            cors: {
                origin: '*',
                methods: ['GET', 'POST']
            }
        });

        this.setupMiddleware();
        this.setupRoutes();
        this.setupWebSocket();
        
        this.mqtt.setBroadcast((type, data) => {
            this.io.emit(type, data);
        });
    }

    setupMiddleware() {
        this.app.use(cors());
        this.app.use(express.json());
        this.app.use(express.static('public'));
        
        this.app.use((req, res, next) => {
            logger.info(`📨 ${req.method} ${req.url}`);
            next();
        });
    }

    setupRoutes() {
        this.app.get('/api/events', async (req, res) => {
            try {
                const limit = parseInt(req.query.limit) || 30;
                const events = await this.db.getEvents(limit);
                res.json(events);
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.delete('/api/events', async (req, res) => {
            try {
                await this.db.clearEvents();
                res.json({ success: true });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.get('/api/state', async (req, res) => {
            try {
                const state = await this.db.getAllSensorStates();
                const result = {};
                state.forEach(row => {
                    result[row.sensor_id] = row.value;
                });
                res.json(result);
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/control/:actuator', async (req, res) => {
            try {
                const { actuator } = req.params;
                const { value } = req.body;
                
                const topic = `esp32/control/${actuator}`;
                const published = this.mqtt.publish(topic, String(value));
                
                if (published) {
                    await this.db.saveEvent(`🎮 Control: ${actuator} = ${value}`, 'control');
                    res.json({ success: true });
                } else {
                    res.status(503).json({ error: 'MQTT no conectado' });
                }
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.post('/api/request_state', async (req, res) => {
            try {
                const published = this.mqtt.publish('esp32/control/request_state', '1');
                if (published) {
                    res.json({ success: true });
                } else {
                    res.status(503).json({ error: 'MQTT no conectado' });
                }
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });

        this.app.get('/api/health', (req, res) => {
            res.json({
                status: 'online',
                mqtt: this.mqtt.isConnected(),
                uptime: process.uptime(),
                timestamp: new Date().toISOString()
            });
        });

        this.app.get('/api/stats', async (req, res) => {
            try {
                const events = await this.db.getEvents(1);
                const state = await this.db.getAllSensorStates();
                res.json({
                    events_count: events.length || 0,
                    sensors_count: state.length || 0,
                    mqtt_connected: this.mqtt.isConnected(),
                    uptime: process.uptime()
                });
            } catch (error) {
                res.status(500).json({ error: error.message });
            }
        });
    }

    setupWebSocket() {
        this.io.on('connection', async (socket) => {
            logger.info('🔌 Cliente WebSocket conectado');
            
            try {
                const state = await this.db.getAllSensorStates();
                socket.emit('state_update', state);

                const events = await this.db.getEvents(30);
                socket.emit('events_update', events);

                socket.emit('esp32_status', { 
                    status: this.mqtt.isConnected() ? 'online' : 'offline' 
                });

                if (this.mqtt.lastHeartbeat) {
                    socket.emit('heartbeat', { timestamp: this.mqtt.lastHeartbeat });
                }

            } catch (error) {
                logger.error('Error enviando estado inicial:', error);
            }

            socket.on('control', (data) => {
                const { actuator, value } = data;
                const topic = `esp32/control/${actuator}`;
                this.mqtt.publish(topic, String(value));
                this.db.saveEvent(`🎮 Control: ${actuator} = ${value}`, 'control');
            });

            socket.on('request_state', () => {
                this.mqtt.publish('esp32/control/request_state', '1');
            });

            socket.on('disconnect', () => {
                logger.info('🔌 Cliente WebSocket desconectado');
            });
        });
    }

    start() {
        const port = CONFIG.server.port;
        this.server.listen(port, () => {
            logger.info(`🚀 Servidor en http://localhost:${port}`);
        });
    }
}

// ============================================================
// INICIO
// ============================================================
console.log('\n╔═══════════════════════════════════════════════╗');
console.log('║  SCADA NANO v2.0 - SERVIDOR CENTRAL         ║');
console.log('╚═══════════════════════════════════════════════╝\n');

if (!fs.existsSync('logs')) {
    fs.mkdirSync('logs');
}

const db = new Database();
const mqttClient = new MQTTClient(db);
mqttClient.connect();

const server = new Server(db, mqttClient);
server.start();

process.on('SIGINT', () => {
    logger.info('\n👋 Cerrando servidor...');
    process.exit(0);
});
