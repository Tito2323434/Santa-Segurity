--[=[
  SANTA SECURITY — CODEX MARKET
  Módulo Anti-Tampering e Integridad de Archivos (SHA-256 + Manifiesto Firmado)

  NOTA SOBRE MODELO DE AMENAZAS:
  Cuando el comprador controla el servidor MTA:SA (acceso físico/root al sistema de archivos),
  ningún cliente puede confiar en un hash almacenado únicamente en el mismo archivo que protege.
  Por ello, Santa Security genera el manifiesto en compilación confiable, lo firma con Ed25519
  en el backend y verifica los hashes locales contra la API central (/api/integrity/check)
  además de validar localmente la firma Ed25519 cuando se adjunta un manifiesto firmado.
]=]

SantaIntegrity = {}

local function readResourceFileBytes(res, relativePath)
    local pathPrefix = ":" .. getResourceName(res) .. "/"
    local fullPath = pathPrefix .. relativePath
    if not fileExists(fullPath) then
        return nil
    end
    local f = fileOpen(fullPath, true)
    if not f then
        return nil
    end
    local size = fileGetSize(f)
    local content = ""
    if size > 0 then
        content = fileRead(f, size)
    end
    fileClose(f)
    return content
end

--- Calcula el SHA-256 de una lista de archivos críticos de un recurso MTA.
function SantaIntegrity.hashFiles(targetResource, filePaths)
    local res = targetResource or getThisResource()
    local hashes = {}
    local missing = {}

    for _, relPath in ipairs(filePaths or {}) do
        local content = readResourceFileBytes(res, relPath)
        if content == nil then
            missing[#missing + 1] = relPath
        else
            hashes[relPath] = SantaCrypto.sha256Hex(content)
        end
    end

    return hashes, missing
end

--- Construye la cadena canónica del manifiesto igual que el backend Node.js.
function SantaIntegrity.buildCanonicalManifest(productSlug, version, fileHashes)
    local keys = {}
    for k, _ in pairs(fileHashes) do
        keys[#keys + 1] = k
    end
    table.sort(keys)
    local lines = { tostring(productSlug) .. "@" .. tostring(version) }
    for _, k in ipairs(keys) do
        lines[#lines + 1] = k .. ":" .. string.lower(tostring(fileHashes[k]))
    end
    return table.concat(lines, "\n")
end

--- Verifica un manifiesto embebido localmente contra una firma Ed25519 de compilación confiable.
function SantaIntegrity.verifySignedManifestLocally(productSlug, version, fileHashes, signatureHex, signingKeyId)
    local pubHex = SantaSecurity and SantaSecurity.publicKeys and SantaSecurity.publicKeys[signingKeyId]
    if not pubHex then
        return false, "UNKNOWN_SIGNING_KEY"
    end
    local canonical = SantaIntegrity.buildCanonicalManifest(productSlug, version, fileHashes)
    local ok = SantaCrypto.verifyEd25519(canonical, signatureHex, pubHex)
    if not ok then
        return false, "INVALID_MANIFEST_SIGNATURE"
    end
    return true, "VERIFIED"
end

--- Envía los hashes SHA-256 reales al backend /api/integrity/check de manera asíncrona.
function SantaIntegrity.checkRemote(options, callback)
    local targetRes = options.resource or getThisResource()
    local productSlug = options.product or (SantaSecurity and SantaSecurity.product)
    local version = options.version or (SantaSecurity and SantaSecurity.version) or "1.0.0"
    local apiBase = string.gsub(options.api or (SantaSecurity and SantaSecurity.api) or "", "/$", "")
    local criticalFiles = options.files or {}

    local hashes, missing = SantaIntegrity.hashFiles(targetRes, criticalFiles)
    if #missing > 0 then
        SantaIntegrity.reportIncident(apiBase, productSlug, "TAMPER_DETECTED", "CRITICAL",
            "Missing critical files in resource: " .. table.concat(missing, ", "), { missing = missing })
        if type(callback) == "function" then
            callback(false, "MISSING_CRITICAL_FILES", { missing = missing })
        end
        return
    end

    local payload = toJSON({
        product = productSlug,
        version = version,
        files = hashes,
    }, true)

    -- toJSON de MTA devuelve "[ { ... } ]"; extraemos el objeto si viene envuelto en array
    if string.sub(payload, 1, 1) == "[" then
        payload = string.sub(payload, 2, -2)
    end

    fetchRemote(
        apiBase .. "/api/integrity/check",
        {
            method = "POST",
            headers = { ["Content-Type"] = "application/json" },
            postData = payload,
            connectTimeout = (SantaSecurity and SantaSecurity.requestTimeoutMs) or 10000,
        },
        function(responseData, responseInfo)
            if not responseInfo or responseInfo.statusCode == 0 then
                if type(callback) == "function" then
                    callback(false, "NETWORK_ERROR", nil)
                end
                return
            end
            local parsed = fromJSON(responseData or "")
            if not parsed then
                if type(callback) == "function" then
                    callback(false, "INVALID_RESPONSE", nil)
                end
                return
            end

            local ok = (parsed.verified == true) or (parsed.deny == false)
            if type(callback) == "function" then
                callback(ok, parsed.reason or "CHECK_COMPLETE", parsed)
            end
        end
    )
end

function SantaIntegrity.reportIncident(apiBase, productSlug, eventType, severity, message, metadata)
    if not apiBase or apiBase == "" then return end
    local body = toJSON({
        product = productSlug,
        eventType = eventType or "SUSPICIOUS_EVENT",
        severity = severity or "HIGH",
        message = tostring(message),
        metadata = metadata or {},
    }, true)
    if string.sub(body, 1, 1) == "[" then
        body = string.sub(body, 2, -2)
    end
    fetchRemote(
        apiBase .. "/api/security/report",
        {
            method = "POST",
            headers = { ["Content-Type"] = "application/json" },
            postData = body,
            connectTimeout = 5000,
        },
        function() end
    )
end
