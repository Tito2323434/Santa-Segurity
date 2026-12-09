--[=[
  SANTA SECURITY — CODEX MARKET
  Configuración base del módulo reutilizable para MTA:SA
  IMPORTANTE: Nunca incluir claves privadas ni secretos maestros aquí.
]=]

SantaSecurity = SantaSecurity or {
    -- Identificador del producto cuando se usa santa_security de forma directa
    product = "loading_screen",
    -- Licencia adquirida en CODEX MARKET
    license = "SANTA-XXXX-XXXX-XXXX",
    -- Endpoint HTTPS de la API central de Santa Security
    api = "https://api.midominio.com",
    -- Versión del recurso
    version = "1.0.0",

    -- Claves públicas Ed25519 permitidas (Key ID -> Hex 64 caracteres / 32 bytes)
    -- Permite rotación segura manteniendo claves anteriores en modo verificación.
    publicKeys = {
        -- ["santa-ed25519-..."] = "0123456789abcdef..."
    },

    -- Intervalos operativos y disponibilidad
    heartbeatIntervalMs = 300000, -- 5 minutos
    retryIntervalMs = 15000,      -- 15 segundos ante error de red
    maxRetries = 3,
    requestTimeoutMs = 10000,

    -- Archivo privado del recurso (@) para caché firmada de ventana de gracia (24h por defecto en token)
    cacheFile = "@santa_auth_cache.json",
}
