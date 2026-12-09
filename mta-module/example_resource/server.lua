--[=[
  CODEX MARKET — Ejemplo de Recurso Comercial Protegido (loading_screen)
  Las funciones protegidas NO se inician hasta recibir autorización válida de Santa Security.
]=]

local featureEnabled = false
local playerSyncState = {}

local function initializeProtectedFeatures(claims)
    if featureEnabled then return end
    featureEnabled = true

    outputServerLog(string.format(
        "[CODEX LOADING SCREEN] Recurso activado para %s (Plan: %s).",
        tostring(claims.sub or "cliente"), tostring(claims.type or "N/A")
    ))

    -- Registrar evento protegido con validación estricta de tipos, cantidades y rate limit
    exports.santa_security:registerSecureEvent(
        "codex:loading:requestProfile",
        {
            { type = "string", required = true, minLength = 2, maxLength = 32 },
            { type = "number", required = true, integer = true, min = 1, max = 10 },
        },
        function(player, themeMode, qualityLevel)
            playerSyncState[player] = { theme = themeMode, quality = qualityLevel }
            triggerClientEvent(player, "codex:loading:applyConfig", player, {
                theme = themeMode,
                quality = qualityLevel,
                brand = "CODEX MARKET",
            })
        end,
        {
            product = SantaSecurity.product,
            rateLimitMs = 2000,
            maxBurst = 3,
            actionValidator = function(player, themeMode)
                if themeMode ~= "dark" and themeMode ~= "neon" then
                    return false, "Tema no permitido"
                end
                return true
            end,
        }
    )
end

local function lockProtectedFeatures(reasonCode, reasonMessage)
    featureEnabled = false
    outputServerLog(string.format(
        "[CODEX LOADING SCREEN] Funciones bloqueadas [%s]: %s",
        tostring(reasonCode), tostring(reasonMessage)
    ))
end

addEventHandler("onSantaLicenseAuthorized", root, function(productSlug, claims)
    if productSlug ~= SantaSecurity.product then return end
    initializeProtectedFeatures(claims or {})
end)

addEventHandler("onSantaLicenseDenied", root, function(productSlug, reasonCode, reasonMessage)
    if productSlug ~= SantaSecurity.product then return end
    lockProtectedFeatures(reasonCode, reasonMessage)
end)

addEventHandler("onResourceStart", resourceRoot, function()
    local santaRes = getResourceFromName("santa_security")
    if not santaRes or getResourceState(santaRes) ~= "running" then
        outputServerLog("[CODEX LOADING SCREEN] ERROR: El recurso 'santa_security' debe estar iniciado.")
        return
    end

    -- Solicita autorización asíncrona; las funciones protegidas esperan el evento onSantaLicenseAuthorized
    exports.santa_security:authorizeResource(SantaSecurity)
end)

addEventHandler("onPlayerQuit", root, function()
    playerSyncState[source] = nil
end)
