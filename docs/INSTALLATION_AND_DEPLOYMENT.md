# Instalación y Despliegue — SANTA SECURITY (CODEX MARKET)

## 1. Requisitos

- **Producción recomendada**: Docker + Docker Compose v2 + dominio apuntando al VPS + certificados TLS (Let's Encrypt / Certbot).
- **Desarrollo local**: Node.js `>= 22.x` (recomendado `24+` con `crypto.argon2Sync` nativo), PostgreSQL `16+`.

---

## 2. Instalación Local (Desarrollo)

### 2.1 Base de Datos y Backend

1. Copia `.env.example` hacia `backend/.env` y configura `DATABASE_URL` con tu instancia PostgreSQL y secretos aleatorios de al menos 32 caracteres:
   ```bash
   cp .env.example backend/.env
   ```
2. Instala dependencias, genera el cliente Prisma y aplica las migraciones:
   ```bash
   cd backend
   npm install
   npx prisma generate
   npx prisma migrate deploy
   npm run prisma:seed
   ```
3. Inicia la API en modo desarrollo:
   ```bash
   npm run dev
   ```

### 2.2 Panel Administrativo (Frontend)

```bash
cd frontend
npm install
npm run dev
```

El proxy de Vite redirige automáticamente `/api/*` hacia `http://localhost:4000`.

---

## 3. Despliegue en Producción con Docker Compose y HTTPS

1. Prepara `.env` en la raíz a partir de `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Genera secretos criptográficos seguros:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. Coloca tus certificados TLS en `nginx/certs/`:
   - `nginx/certs/fullchain.pem`
   - `nginx/certs/privkey.pem`
3. Levanta la pila completa:
   ```bash
   docker compose up -d --build
   ```
4. El contenedor `backend` ejecutará automáticamente `npx prisma migrate deploy` antes de iniciar el servidor Express.
5. Si no configuraste `ADMIN_BOOTSTRAP_*` en `.env`, ejecuta el seed una única vez o crea tu primer administrador antes de operar en producción:
   ```bash
   docker compose exec backend npx tsx prisma/seed.ts
   ```
   > **Importante**: cambia inmediatamente las credenciales por defecto tras el primer inicio de sesión y activa **2FA (TOTP)** en **Configuración**.

---

## 4. Configuración del Recurso MTA:SA (`santa_security`)

1. Copia `mta-module/santa_security/` dentro de `mods/deathmatch/resources/[codex]/santa_security/`.
2. Otorga permiso `function.fetchRemote` en `acl.xml` para `resource.santa_security`.
3. En el panel administrativo, ve a **Configuración → Claves de Firma Digital Ed25519**, copia la clave pública Hex (64 caracteres) y colócala en `santa_config.lua` / `config.lua`:
   ```lua
   SantaSecurity = {
       product = "loading_screen",
       license = "SANTA-XXXX-XXXX-XXXX",
       api = "https://api.tudominio.com",
       version = "1.2.0",
       publicKeys = {
           ["santa-ed25519-xxxx"] = "CLAVE_PUBLICA_HEX_64_CHARS",
       },
   }
   ```

---

## 5. Empaquetado de Recursos Comerciales

Usa el pipeline de distribución para separar cliente/servidor, eliminar comentarios, ofuscar/compilar y generar el manifiesto SHA-256:

```bash
cd mta-module/tools
node build-release.mjs --src ../example_resource --out ./dist --product loading_screen --version 1.2.0
```

Si cuentas con el compilador oficial de MTA (`luac_mta`), pásalo con `--luac /ruta/a/luac_mta`. Luego sube el contenido de `integrity-manifest.json` en **Productos → Manifiesto** para firmarlo con Ed25519.
