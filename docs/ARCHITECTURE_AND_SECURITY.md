# Arquitectura, Criptografía y Modelo de Amenazas

## 1. Arquitectura de Tres Capas

1. **Dashboard Web (`frontend/`)**: SPA en React + TypeScript + Tailwind CSS comunicada mediante cookies `HttpOnly` + `SameSite=Lax` y protección CSRF por doble verificación (`X-CSRF-Token`).
2. **Backend y API Central (`backend/`)**: Express + TypeScript + Prisma ORM sobre PostgreSQL. Gestiona emisión/validación de licencias, control de IP real, rotación Ed25519, integridad SHA-256, auditoría e integración con CODEX MARKET.
3. **Módulo MTA:SA (`mta-module/santa_security/`)**: Recurso Lua 5.1 reutilizable que verifica firmas Ed25519 localmente sin almacenar secretos privados.

---

## 2. Diseño Criptográfico

- **Almacenamiento de Licencias**:
  - Cada clave `SANTA-XXXX-XXXX-XXXX` se normaliza y se indexa mediante `HMAC-SHA256(key, LICENSE_HMAC_SECRET)` (`keyHmac`) para búsqueda O(1) sin exponer la clave en texto plano.
  - Además se guarda un hash **Argon2id** (`keyHash`, `m=65536 KiB, t=3, p=1`) verificado en tiempo constante.
- **Tokens Temporales y Revocación (Ed25519)**:
  - El backend firma el payload Base64 (`<kid>.<payloadB64>.<signatureHex>`) con su clave privada **Ed25519** (cifrada en base de datos con **AES-256-GCM** usando `MASTER_ENCRYPTION_KEY`).
  - Tanto autorizaciones como directivas de revocación (`REVOKED`, `SUSPENDED`, `EXPIRED`, `UNAUTHORIZED_IP`) van firmadas con Ed25519 e incluyen el `nonce` enviado en la petición para impedir ataques de repetición (replay).
  - La rotación de claves mueve la clave previa a `VERIFY_ONLY`, permitiendo verificar tokens vigentes sin interrupciones.
- **Anti-Replay**:
  - Cada solicitud desde Lua incluye `nonce` único y `timestamp`. El backend valida la ventana temporal (`REPLAY_WINDOW_SECONDS`) y registra el `nonce` en `UsedNonce`.

---

## 3. Control de IP Real

- El backend utiliza `trust proxy` configurado (`TRUST_PROXY=1` detrás de Nginx) y extrae la IP desde `req.ip`.
- Cualquier campo IP enviado en el JSON del cliente Lua es ignorado para decisiones de autorización.

---

## 4. Anti-Tampering, Ofuscación y Limitaciones Reales

Es fundamental documentar con honestidad técnica los límites cuando **el comprador controla su propio servidor MTA:SA**:

1. **Control del Host por el Comprador**: Si un comprador malintencionado tiene acceso root/administrador al servidor donde corre MTA:SA, puede interceptar llamadas HTTP salientes, modificar el binario del servidor o inspeccionar memoria Lua en tiempo de ejecución (`hook` de funciones globales o `debug` library).
2. **Por qué no confiamos en hashes locales sin firma**: Un atacante podría modificar tanto el archivo Lua como un hash en texto plano guardado junto a él. Por ello, los manifiestos se generan en compilación confiable, se almacenan y firman en el backend (`IntegrityManifest`) y se verifican remotamente en `/api/integrity/check`.
3. **Alcance de la Ofuscación**: La compilación (`luac_mta`) y la ofuscación estructural elevan el costo de ingeniería inversa y protegen propiedad intelectual casual, pero **no hacen imposible recuperar la lógica** si un atacante dedica esfuerzo avanzado sobre el entorno que él mismo ejecuta.
4. **Defensa en Profundidad**: La verdadera seguridad comercial combina:
   - Separación cliente/servidor (`cache="false"` en cliente, lógica sensible únicamente en servidor).
   - Validación de eventos (`SantaEvents.registerSecureEvent`) para evitar que jugadores exploten eventos remotos.
   - Verificación online + firma Ed25519 + revocación inmediata + trazabilidad de IPs y alertas.

---

## 5. Capa de Integración CODEX MARKET

El módulo `backend/src/integrations/codex-market/` desacopla la lógica de ventas del núcleo de licencias:

- Recibe webhooks autenticados por HMAC-SHA256 (`POST /api/integrations/codex-market/webhook`) cuando `CODEX_MARKET_WEBHOOK_SECRET` está configurado.
- Permite aprovisionar pedidos (`CodexOrder`), crear/actualizar clientes, generar claves vinculadas y suspender automáticamente licencias ante reembolsos (`REFUNDED`) o cancelaciones (`CANCELLED`).
- No asume URLs ni credenciales externas hasta que el operador configure `CODEX_MARKET_API_URL`, `CODEX_MARKET_API_KEY` y `CODEX_MARKET_WEBHOOK_SECRET` en `.env`.
