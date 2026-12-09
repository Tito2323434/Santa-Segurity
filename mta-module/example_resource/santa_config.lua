--[=[
  Ejemplo de configuración comercial para el comprador (CODEX MARKET)
  Este archivo permanece editable para que el cliente inserte su KEY.
]=]

SantaSecurity = {
    product = "loading_screen",
    license = "SANTA-XXXX-XXXX-XXXX",
    api = "https://api.midominio.com",
    version = "1.2.0",
    publicKeys = {
        -- Copia aquí la clave pública Ed25519 desde Panel Santa Security -> Configuración
        ["santa-ed25519-default"] = "REEMPLAZAR_CON_PUBLIC_KEY_HEX_DEL_BACKEND",
    },
    integrityFiles = {
        "server.lua",
        "client.lua",
    },
}
