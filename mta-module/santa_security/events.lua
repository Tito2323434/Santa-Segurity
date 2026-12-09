--[=[
  SANTA SECURITY — CODEX MARKET
  Módulo de Protección de Eventos del Lado Servidor (MTA:SA)

  Protege eventos cliente -> servidor contra:
  - Suplantación de elemento jugador (usa siempre `client` verificado)
  - Inyección de tipos y argumentos fuera de rango
  - Abuso de cantidades (ej. dinero/items negativos o desbordados)
  - Flood / Spam de eventos (rate limiting por jugador y evento)
  - Falta de permisos ACL o validadores de estado de acción
]=]

SantaEvents = {}

local playerRateBuckets = {}

local function cleanupPlayerBucket(player)
    playerRateBuckets[player] = nil
end

if type(addEventHandler) == "function" and type(root) ~= "nil" then
    addEventHandler("onPlayerQuit", root, function()
        cleanupPlayerBucket(source)
    end)
end

local function validateArgument(value, rule)
    if rule.required and value == nil then
        return false, "missing required argument"
    end
    if value == nil then
        return true
    end

    local t = type(value)
    if rule.type == "element" then
        if not isElement(value) then
            return false, "expected element"
        end
        if rule.elementType and getElementType(value) ~= rule.elementType then
            return false, "invalid elementType"
        end
        return true
    elseif rule.type and t ~= rule.type then
        return false, "expected " .. rule.type .. ", got " .. t
    end

    if t == "number" then
        -- Reject NaN / Inf
        if value ~= value or value == math.huge or value == -math.huge then
            return false, "invalid non-finite number"
        end
        if rule.integer and math.floor(value) ~= value then
            return false, "expected integer"
        end
        if rule.min ~= nil and value < rule.min then
            return false, "below minimum"
        end
        if rule.max ~= nil and value > rule.max then
            return false, "above maximum"
        end
    elseif t == "string" then
        if rule.minLength and #value < rule.minLength then
            return false, "string too short"
        end
        if rule.maxLength and #value > rule.maxLength then
            return false, "string too long"
        end
        if rule.pattern and not string.match(value, rule.pattern) then
            return false, "string pattern mismatch"
        end
    end

    if rule.enum then
        local allowed = false
        for _, v in ipairs(rule.enum) do
            if value == v then
                allowed = true
                break
            end
        end
        if not allowed then
            return false, "value not in allowed enum"
        end
    end

    return true
end

--- Registra un evento remoto protegido en el servidor MTA:SA.
-- @param eventName string Nombre del evento (se registra automáticamente con addEvent(..., true))
-- @param schema table Lista de reglas por posición de argumento
-- @param handler function Callback handler(player, ...)
-- @param opts table|nil { product, rateLimitMs, maxBurst, permissionCheck, actionValidator, requireAuthorized }
function SantaEvents.registerSecureEvent(eventName, schema, handler, opts)
    opts = opts or {}
    local rateLimitMs = opts.rateLimitMs or 500
    local maxBurst = opts.maxBurst or 5
    local productSlug = opts.product or (SantaSecurity and SantaSecurity.product) or "unknown"

    addEvent(eventName, true)
    addEventHandler(eventName, root, function(...)
        local player = client
        if not isElement(player) or getElementType(player) ~= "player" then
            return
        end

        -- Comprobar que la licencia del recurso siga autorizada si se exige
        if opts.requireAuthorized ~= false and type(SantaCore) == "table" and not SantaCore.isAuthorized(productSlug) then
            outputDebugString("[SANTA SECURITY] Evento bloqueado (licencia no autorizada): " .. eventName, 2)
            return
        end

        -- 1. Rate limiting por jugador y evento
        local now = getTickCount()
        playerRateBuckets[player] = playerRateBuckets[player] or {}
        local bucket = playerRateBuckets[player][eventName]
        if not bucket then
            bucket = { lastReset = now, count = 0 }
            playerRateBuckets[player][eventName] = bucket
        end

        if (now - bucket.lastReset) > rateLimitMs then
            bucket.lastReset = now
            bucket.count = 0
        end

        bucket.count = bucket.count + 1
        if bucket.count > maxBurst then
            if bucket.count == maxBurst + 1 and type(SantaIntegrity) == "table" then
                local apiBase = string.gsub((SantaSecurity and SantaSecurity.api) or "", "/$", "")
                SantaIntegrity.reportIncident(
                    apiBase,
                    productSlug,
                    "SUSPICIOUS_EVENT",
                    "MEDIUM",
                    "Rate limit exceeded on event " .. eventName,
                    { playerName = getPlayerName(player), serial = getPlayerSerial(player), event = eventName }
                )
            end
            return
        end

        -- 2. Validación de permisos (ACL / callback)
        if type(opts.permissionCheck) == "function" then
            local permitted, permErr = opts.permissionCheck(player)
            if not permitted then
                if type(SantaIntegrity) == "table" then
                    local apiBase = string.gsub((SantaSecurity and SantaSecurity.api) or "", "/$", "")
                    SantaIntegrity.reportIncident(
                        apiBase,
                        productSlug,
                        "SUSPICIOUS_EVENT",
                        "HIGH",
                        "Unauthorized event attempt on " .. eventName .. ": " .. tostring(permErr or "denied"),
                        { playerName = getPlayerName(player), serial = getPlayerSerial(player) }
                    )
                end
                return
            end
        end

        -- 3. Validación estricta de argumentos y tipos
        local args = { ... }
        if schema then
            if #args > #schema then
                return
            end
            for idx, rule in ipairs(schema) do
                local ok, reason = validateArgument(args[idx], rule)
                if not ok then
                    if type(SantaIntegrity) == "table" then
                        local apiBase = string.gsub((SantaSecurity and SantaSecurity.api) or "", "/$", "")
                        SantaIntegrity.reportIncident(
                            apiBase,
                            productSlug,
                            "SUSPICIOUS_EVENT",
                            "HIGH",
                            "Malformed argument #" .. idx .. " on " .. eventName .. ": " .. reason,
                            { playerName = getPlayerName(player), serial = getPlayerSerial(player) }
                        )
                    end
                    return
                end
            end
        end

        -- 4. Validación de estado / acción de negocio
        if type(opts.actionValidator) == "function" then
            local validAction, actionReason = opts.actionValidator(player, unpack(args))
            if not validAction then
                outputDebugString("[SANTA SECURITY] Acción rechazada en " .. eventName .. ": " .. tostring(actionReason), 2)
                return
            end
        end

        handler(player, unpack(args))
    end)
end

-- Exportación directa para uso sin prefijo si se importa como script compartido
function registerSecureEvent(eventName, schema, handler, opts)
    return SantaEvents.registerSecureEvent(eventName, schema, handler, opts)
end
