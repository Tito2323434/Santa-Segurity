--[=[
  CODEX MARKET — Cliente del recurso comercial (separado del servidor)
]=]

local activeTheme = "dark"

addEvent("codex:loading:applyConfig", true)
addEventHandler("codex:loading:applyConfig", localPlayer, function(cfg)
    if type(cfg) ~= "table" then return end
    activeTheme = tostring(cfg.theme or "dark")
    outputDebugString("[CODEX LOADING SCREEN] Tema aplicado: " .. activeTheme)
end)

addEventHandler("onClientResourceStart", resourceRoot, function()
    triggerServerEvent("codex:loading:requestProfile", localPlayer, "dark", 5)
end)
