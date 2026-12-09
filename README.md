# SANTA SECURITY — CODEX MARKET

**Advanced MTA:SA License Protection System**

Plataforma comercial completa de licenciamiento online, protección anti-tampering, verificación criptográfica Ed25519, control de IP real, auditoría y protección de eventos para recursos **Multi Theft Auto: San Andreas** vendidos en **CODEX MARKET**.

---

## Arquitectura del Proyecto

```
santa-security/
├── backend/              # API REST Node.js + Express + TypeScript + Prisma ORM
├── frontend/             # Panel Administrativo React + TypeScript + Tailwind CSS
├── database/             # Scripts de inicialización PostgreSQL
├── mta-module/
│   ├── santa_security/   # Recurso MTA:SA reutilizable (Lua 5.1 + Ed25519 + SHA-256 + Eventos)
│   ├── example_resource/ # Ejemplo comercial integrado (loading_screen)
│   └── tools/            # Pipeline CLI de compilación, ofuscación y manifiestos SHA-256
├── nginx/                # Reverse proxy HTTPS TLS con reenvío seguro de IP real
├── docs/                 # Documentación técnica, instalación, despliegue y modelo de amenazas
├── docker-compose.yml    # Orquestación PostgreSQL + Backend + Frontend + Nginx
└── .env.example          # Plantilla de variables de entorno
```

## Características Principales

- **Criptografía Real**:
  - Claves de licencia `SANTA-XXXX-XXXX-XXXX` hasheadas con **Argon2id** + índice ciego **HMAC-SHA256**.
  - Tokens de autorización temporales y directivas de revocación firmadas con **Ed25519** (claves privadas cifradas en reposo con AES-256-GCM y soporte de rotación).
  - Verificación Ed25519 y SHA-256 en **Lua 5.1 puro** dentro del recurso `santa_security` (sin secretos compartidos en Lua).
- **Vinculación Estricta de IP**: La API extrae la IP real desde el socket/proxy confiable (`TRUST_PROXY`), nunca desde el payload enviado por el cliente.
- **Disponibilidad y Ventana de Gracia**: Caché firmada con Ed25519 (`24h` configurables) y revocación inmediata ante respuesta auténtica del backend.
- **Seguridad del Panel**: Login con Argon2id, sesiones respaldadas en base de datos, protección CSRF, RBAC (`SUPER_ADMIN`, `ADMIN`, `OPERATOR`, `AUDITOR`), autenticación **2FA TOTP** y logs de acceso.
- **Integración CODEX MARKET**: Capa desacoplada para aprovisionar pedidos, asociar clientes, renovar licencias y manejar reembolsos vía webhook HMAC.

## Documentación Detallada

- [Instalación y Despliegue](docs/INSTALLATION_AND_DEPLOYMENT.md)
- [Arquitectura, Criptografía y Modelo de Amenazas](docs/ARCHITECTURE_AND_SECURITY.md)
- [Módulo MTA:SA (`santa_security`)](mta-module/santa_security/README.md)
