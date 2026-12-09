# SANTA SECURITY — Recurso MTA:SA (`santa_security`)

Módulo reutilizable de licenciamiento online, verificación Ed25519, anti-tampering SHA-256 y protección de eventos para recursos comerciales de **CODEX MARKET**.

## Permisos ACL requeridos en MTA:SA

Dado que `santa_security` utiliza `fetchRemote` para comunicarse por HTTPS con la API central, añade el recurso al grupo ACL correspondiente en `acl.xml` (o otorga `function.fetchRemote`):

```xml
<group name="SantaSecurityGroup">
    <acl name="SantaSecurityACL" />
    <object name="resource.santa_security" />
</group>
<acl name="SantaSecurityACL">
    <right name="function.fetchRemote" access="true" />
</acl>
```

## Configuración (`config.lua`)

Copia la clave pública Ed25519 (formato hex 64 caracteres) desde **Configuración** en el panel de Santa Security dentro de `SantaSecurity.publicKeys`.

```lua
SantaSecurity = {
    product = "loading_screen",
    license = "SANTA-XXXX-XXXX-XXXX",
    api = "https://api.midominio.com",
    version = "1.0.0",
    publicKeys = {
        ["santa-ed25519-xxxx"] = "TU_CLAVE_PUBLICA_HEX_64_CHARS",
    },
}
```

## Integración en un recurso comercial

Consulta `../example_resource/` para ver una integración completa donde las funciones protegidas no se inician hasta recibir una autorización válida firmada con Ed25519.
