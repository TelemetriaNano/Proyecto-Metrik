# SCADA NANO v2.0

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Sistema de Telemetría Industrial con arquitectura cliente-servidor.

## 🚀 Características

- 📡 Comunicación MQTT con ESP32
- 🗄️ Persistencia en SQLite
- 📊 Dashboard en tiempo real con WebSocket
- 🔔 Sistema de alarmas
- 🎮 Control de actuadores
- 🔄 Actualización por cambio

## 📋 Requisitos

- Node.js 18+
- NPM 9+
- ESP32

## 🔧 Instalación

```bash
git clone https://github.com/tu-usuario/scada-nano.git
cd scada-nano
npm install
cp .env.example .env
npm start
