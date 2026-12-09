# Despliegue en GitHub Pages (Frontend) + Render / Neon (Backend + PostgreSQL)

**GitHub Pages** sirve exclusivamente el panel web estático (`frontend/dist`) de forma gratuita e ilimitada. El backend Node.js + PostgreSQL se despliega aparte (por ejemplo en **Render** usando el archivo `render.yaml` incluido, o en un VPS con `docker-compose.yml`).

---

## Paso 1: Subir el proyecto a GitHub

1. Crea un repositorio nuevo en https://github.com/new (por ejemplo `santa-security`).
2. Sube la carpeta `C:\Users\Administrator\.gemini\antigravity\scratch\santa-security` (excluyendo `node_modules/`, `.netlify/`, `.env`).

---

## Paso 2: Desplegar el Backend + PostgreSQL en Render (Gratis)

1. Entra a https://dashboard.render.com y selecciona **New → Blueprint**.
2. Conecta tu repositorio `santa-security` de GitHub. Render leerá automáticamente `render.yaml` y creará:
   - Base de datos PostgreSQL (`santa-security-db`).
   - API Node.js (`santa-security-api`).
3. Cuando Render te pida `CORS_ORIGINS`, pon la URL de tu GitHub Pages (sin barra al final):
   ```text
   https://TU-USUARIO.github.io
   ```
4. En **Environment** del servicio `santa-security-api` en Render, revisa el valor autogenerado de `ADMIN_BOOTSTRAP_PASSWORD` (o pon la contraseña que quieras antes del primer arranque) para tu usuario `admin@codexmarket.com`.
5. Copia la URL pública que te dé Render (ej. `https://santa-security-api.onrender.com`).

---

## Paso 3: Activar GitHub Pages

1. En tu repositorio de GitHub ve a **Settings → Secrets and variables → Actions → Variables → New repository variable**:
   - **Name**: `VITE_API_BASE_URL`
   - **Value**: `https://santa-security-api.onrender.com` *(la URL de tu backend en Render, sin `/` al final)*.
2. Ve a **Settings → Pages → Build and deployment → Source** y elige **GitHub Actions**.
3. Ve a **Actions → Deploy Frontend to GitHub Pages → Run workflow** (o haz un commit en `main`).
4. Abre `https://TU-USUARIO.github.io/santa-security/` e inicia sesión con `admin@codexmarket.com`.

> *(Nota: si subiste manualmente `frontend/dist` a GitHub Pages sin usar la variable `VITE_API_BASE_URL`, la pantalla de Login en `github.io` mostrará automáticamente el campo **"URL del Backend API"** para que pegues ahí la URL de tu backend).*
