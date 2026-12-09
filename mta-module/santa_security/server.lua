--[=[
  SANTA SECURITY — CODEX MARKET
  Core Server Engine para MTA:SA
  Gestiona activación online asíncrona, verificación Ed25519, caché con ventana de gracia,
  heartbeat periódico, revocación inmediata y desactivación limpia.
]=]

SantaCore = {}

local resourceStates = {}

addEvent("onSantaLicenseAuthorized", false)
addEvent("onSantaLicenseDenied", false)

local function trimSlash(url)
    return string.gsub(tostring(url or ""), "/$", "")
end

local function encodeJsonObject(tbl)
    local raw = toJSON(tbl, true)
    if string.sub(raw, 1, 1) == "[" then
        raw = string.sub(raw, 2, -2)
    end
    return raw
end

local function generateNonce()
    local rt = getRealTime()
    local seed = tostring(rt.timestamp) .. "-" .. tostring(getTickCount()) .. "-" .. tostring(math.random(100000, 999999)) .. "-" .. tostring(math.random(100000, 999999))
    return SantaCrypto.sha256Hex(seed)
end

local function loadCacheMap(cachePath)
    if not fileExists(cachePath) then
        return {}
    end
    local f = fileOpen(cachePath, true)
    if not f then return {} end
    local size = fileGetSize(f)
    local raw = size > 0 and fileRead(f, size) or "{}"
    fileClose(f)
    local parsed = fromJSON(raw)
    if type(parsed) == "table" then
        return parsed
    end
    return {}
end

local function saveCacheMap(cachePath, map)
    local f = fileCreate(cachePath)
    if not f then return false end
    fileWrite(f, encodeJsonObject(map))
    fileClose(f)
    return true
end

local function saveCachedToken(cfg, tokenEnvelope)
    local cachePath = cfg.cacheFile or "@santa_auth_cache.json"
    local map = loadCacheMap(cachePath)
    map[cfg.product] = {
        kid = tokenEnvelope.kid,
        payloadB64 = tokenEnvelope.payloadB64,
        signatureHex = tokenEnvelope.signatureHex,
        savedAt = getRealTime().timestamp,
    }
    saveCacheMap(cachePath, map)
end

local function clearCachedToken(cfg)
    local cachePath = cfg.cacheFile or "@santa_auth_cache.json"
    local map = loadCacheMap(cachePath)
    if map[cfg.product] ~= nil then
        map[cfg.product] = nil
        saveCacheMap(cachePath, map)
    end
end

--- Verifica criptográficamente una respuesta o caché firmada con Ed25519.
local function verifySignedEnvelope(cfg, tokenEnvelope, expectedNonce)
    if type(tokenEnvelope) ~= "table" then
        return false, nil, "MISSING_TOKEN"
    end
    local kid = tokenEnvelope.kid
    local payloadB64 = tokenEnvelope.payloadB64
    local sigHex = tokenEnvelope.signatureHex

    local publicKeys = cfg.publicKeys or (SantaSecurity and SantaSecurity.publicKeys) or {}
    local pubHex = publicKeys[kid]
    if not pubHex then
        return false, nil, "UNTRUSTED_KEY_ID"
    end

    if not SantaCrypto.verifyEd25519(payloadB64, sigHex, pubHex) then
        return false, nil, "INVALID_ED25519_SIGNATURE"
    end

    local decodedJson = SantaCrypto.base64Decode(payloadB64)
    local claims = fromJSON(decodedJson)
    if type(claims) ~= "table" then
        return false, nil, "MALFORMED_CLAIMS"
    end

    if claims.product ~= cfg.product then
        return false, claims, "PRODUCT_MISMATCH"
    end

    if expectedNonce ~= nil and claims.nonce ~= expectedNonce then
        return false, claims, "NONCE_MISMATCH"
    end

    return true, claims, "SIGNATURE_VALID"
end

local function tryOfflineGraceAuthorization(cfg, state, reason)
    local cachePath = cfg.cacheFile or "@santa_auth_cache.json"
    local map = loadCacheMap(cachePath)
    local cached = map[cfg.product]
    if not cached then
        return false, "NO_CACHED_TOKEN"
    end

    local okSig, claims, sigErr = verifySignedEnvelope(cfg, cached, nil)
    if not okSig or not claims or claims.authorized ~= true then
        clearCachedToken(cfg)
        return false, sigErr or "INVALID_CACHED_TOKEN"
    end

    local now = getRealTime().timestamp
    local graceUntil = tonumber(claims.graceUntil) or 0
    local licExp = claims.licenseExpiresAt and tonumber(claims.licenseExpiresAt) or nil

    if licExp and now > licExp then
        clearCachedToken(cfg)
        return false, "CACHED_LICENSE_EXPIRED"
    end

    if now > graceUntil then
        clearCachedToken(cfg)
        return false, "GRACE_WINDOW_EXPIRED"
    end

    local remainingHrs = math.floor((graceUntil - now) / 3600)
    outputServerLog(string.format(
        "[SANTA SECURITY] (%s) API inaccesible (%s). Autorizado en ventana de gracia (%dh restantes).",
        tostring(cfg.product), tostring(reason), remainingHrs
    ))

    state.authorized = true
    state.claims = claims
    triggerEvent("onSantaLicenseAuthorized", root, cfg.product, claims)
    if not state.callbackFired and type(state.onAuthorized) == "function" then
        state.callbackFired = true
        state.onAuthorized(claims)
    end
    return true, "GRACE_ACTIVE"
end

local function performRemoteCheck(cfg, state, endpoint, retryCount)
    local apiBase = trimSlash(cfg.api)
    if apiBase == "" or not cfg.product or not cfg.license then
        outputServerLog("[SANTA SECURITY] Configuración incompleta (api/product/license).")
        if type(state.onDenied) == "function" then
            state.onDenied("CONFIG_ERROR", "Configuración incompleta de SantaSecurity")
        end
        return
    end

    local nonce = generateNonce()
    local now = getRealTime().timestamp
    local body = encodeJsonObject({
        licenseKey = cfg.license,
        product = cfg.product,
        nonce = nonce,
        timestamp = now,
        serverName = getServerName and getServerName() or "MTA Server",
        serverPort = getServerPort and tonumber(getServerPort()) or nil,
        resourceVersion = cfg.version or "1.0.0",
        mtaVersion = getVersion and getVersion().sortable or nil,
    })

    fetchRemote(
        apiBase .. endpoint,
        {
            method = "POST",
            headers = { ["Content-Type"] = "application/json" },
            postData = body,
            connectTimeout = cfg.requestTimeoutMs or 10000,
        },
        function(responseData, responseInfo)
            local statusCode = responseInfo and responseInfo.statusCode or 0
            if statusCode == 0 or statusCode >= 500 then
                local maxRetries = cfg.maxRetries or 3
                if retryCount < maxRetries then
                    local delay = (cfg.retryIntervalMs or 15000) * (retryCount + 1)
                    outputServerLog(string.format(
                        "[SANTA SECURITY] (%s) Error de red (%s). Reintentando en %ds...",
                        tostring(cfg.product), tostring(statusCode), math.floor(delay / 1000)
                    ))
                    setTimer(function()
                        performRemoteCheck(cfg, state, endpoint, retryCount + 1)
                    end, delay, 1)
                    return
                end

                local graceOk, graceReason = tryOfflineGraceAuthorization(cfg, state, "HTTP_" .. tostring(statusCode))
                if not graceOk then
                    state.authorized = false
                    outputServerLog(string.format(
                        "[SANTA SECURITY] (%s) Autorización denegada: backend inaccesible y sin gracia válida (%s).",
                        tostring(cfg.product), tostring(graceReason)
                    ))
                    if type(state.onDenied) == "function" then
                        state.onDenied("BACKEND_UNREACHABLE", graceReason)
                    end
                end
                return
            end

            local parsed = fromJSON(responseData or "")
            if type(parsed) ~= "table" then
                outputServerLog("[SANTA SECURITY] Respuesta inválida del servidor de licencias.")
                if type(state.onDenied) == "function" then
                    state.onDenied("INVALID_RESPONSE", "Respuesta JSON inválida")
                end
                return
            end

            -- Verificar firma Ed25519 tanto para autorizaciones como para revocaciones auténticas
            local sigOk, claims, sigErr = verifySignedEnvelope(cfg, parsed.token, nonce)
            if not sigOk then
                outputServerLog(string.format(
                    "[SANTA SECURITY] (%s) Firma Ed25519 rechazada (%s). Acceso denegado.",
                    tostring(cfg.product), tostring(sigErr)
                ))
                state.authorized = false
                if type(state.onDenied) == "function" then
                    state.onDenied("SIGNATURE_INVALID", sigErr)
                end
                return
            end

            if claims.authorized == true then
                saveCachedToken(cfg, parsed.token)
                state.authorized = true
                state.claims = claims

                if endpoint == "/api/license/activate" then
                    outputServerLog(string.format(
                        "[SANTA SECURITY] (%s) Licencia autorizada correctamente [Plan: %s | IP: %s].",
                        tostring(cfg.product), tostring(claims.type), tostring(claims.ip)
                    ))
                end

                if not state.callbackFired and type(state.onAuthorized) == "function" then
                    state.callbackFired = true
                    state.onAuthorized(claims)
                end
                triggerEvent("onSantaLicenseAuthorized", root, cfg.product, claims)

                -- Verificación opcional de integridad de archivos críticos
                if type(cfg.integrityFiles) == "table" and #cfg.integrityFiles > 0 and not state.integrityChecked then
                    state.integrityChecked = true
                    SantaIntegrity.checkRemote({
                        resource = state.callerResource,
                        product = cfg.product,
                        version = cfg.version or "1.0.0",
                        api = cfg.api,
                        files = cfg.integrityFiles,
                    }, function(intOk, intReason)
                        if not intOk then
                            state.authorized = false
                            outputServerLog(string.format(
                                "[SANTA SECURITY] (%s) ALERTA DE INTEGRIDAD (%s). Funciones protegidas bloqueadas.",
                                tostring(cfg.product), tostring(intReason)
                            ))
                            if type(state.onDenied) == "function" then
                                state.onDenied("TAMPER_DETECTED", intReason)
                            end
                        end
                    end)
                end
            else
                -- Revocación / Suspensión / Denegación auténtica firmada por el backend
                if claims.revokeCache == true or parsed.revokeCache == true then
                    clearCachedToken(cfg)
                end
                state.authorized = false
                local reasonCode = tostring(claims.code or parsed.code or "DENIED")
                local reasonMsg = tostring(parsed.message or "Licencia no autorizada")
                outputServerLog(string.format(
                    "[SANTA SECURITY] (%s) Licencia rechazada [%s]: %s",
                    tostring(cfg.product), reasonCode, reasonMsg
                ))
                if type(state.onDenied) == "function" then
                    state.onDenied(reasonCode, reasonMsg)
                end
                triggerEvent("onSantaLicenseDenied", root, cfg.product, reasonCode, reasonMsg)
            end
        end
    )
end

--- Punto de entrada principal para recursos comerciales de CODEX MARKET.
function SantaCore.authorize(cfg, onAuthorized, onDenied, callerResource)
    local productSlug = cfg and cfg.product
    if not productSlug then
        outputServerLog("[SANTA SECURITY] Error: falta 'product' en la configuración.")
        return false
    end

    -- Combinar valores por defecto de config.lua
    local merged = {
        product = cfg.product,
        license = cfg.license,
        api = cfg.api,
        version = cfg.version or "1.0.0",
        publicKeys = cfg.publicKeys or (SantaSecurity and SantaSecurity.publicKeys) or {},
        heartbeatIntervalMs = cfg.heartbeatIntervalMs or (SantaSecurity and SantaSecurity.heartbeatIntervalMs) or 300000,
        retryIntervalMs = cfg.retryIntervalMs or (SantaSecurity and SantaSecurity.retryIntervalMs) or 15000,
        maxRetries = cfg.maxRetries or (SantaSecurity and SantaSecurity.maxRetries) or 3,
        requestTimeoutMs = cfg.requestTimeoutMs or (SantaSecurity and SantaSecurity.requestTimeoutMs) or 10000,
        cacheFile = cfg.cacheFile or (SantaSecurity and SantaSecurity.cacheFile) or "@santa_auth_cache.json",
        integrityFiles = cfg.integrityFiles,
    }

    local existing = resourceStates[productSlug]
    if existing and isTimer(existing.heartbeatTimer) then
        killTimer(existing.heartbeatTimer)
    end

    local state = {
        config = merged,
        authorized = false,
        callbackFired = false,
        integrityChecked = false,
        onAuthorized = onAuthorized,
        onDenied = onDenied,
        callerResource = callerResource or sourceResource or getThisResource(),
        heartbeatTimer = nil,
    }
    resourceStates[productSlug] = state

    performRemoteCheck(merged, state, "/api/license/activate", 0)

    state.heartbeatTimer = setTimer(function()
        performRemoteCheck(merged, state, "/api/license/heartbeat", 0)
    end, merged.heartbeatIntervalMs, 0)

    return true
end

function SantaCore.isAuthorized(productSlug)
    local st = resourceStates[productSlug]
    return st ~= nil and st.authorized == true
end

function SantaCore.deactivate(productSlug)
    local st = resourceStates[productSlug]
    if not st then return end
    if isTimer(st.heartbeatTimer) then
        killTimer(st.heartbeatTimer)
    end
    local apiBase = trimSlash(st.config.api)
    if apiBase ~= "" then
        local body = encodeJsonObject({
            licenseKey = st.config.license,
            product = st.config.product,
        })
        fetchRemote(
            apiBase .. "/api/license/deactivate",
            {
                method = "POST",
                headers = { ["Content-Type"] = "application/json" },
                postData = body,
                connectTimeout = 4000,
            },
            function() end
        )
    end
    st.authorized = false
end

-- Exports públicos del recurso santa_security
function authorizeResource(cfg, onAuthorized, onDenied)
    return SantaCore.authorize(cfg, onAuthorized, onDenied, sourceResource)
end

function isResourceAuthorized(productSlug)
    return SantaCore.isAuthorized(productSlug)
end

function verifyResourceIntegrity(options, callback)
    return SantaIntegrity.checkRemote(options, callback)
end

addEventHandler("onResourceStop", resourceRoot, function()
    for slug, _ in pairs(resourceStates) do
        SantaCore.deactivate(slug)
    end
end)
