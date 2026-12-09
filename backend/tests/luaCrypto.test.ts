import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as fengari from 'fengari';

const { lua, lauxlib, lualib } = fengari;

function loadCryptoLua() {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const cryptoLuaPath = path.resolve(__dirname, '../../mta-module/santa_security/crypto.lua');
  const code = fs.readFileSync(cryptoLuaPath, 'utf8');
  const status = lauxlib.luaL_dostring(L, fengari.to_luastring(code));
  if (status !== 0) {
    throw new Error(`Lua load error: ${fengari.to_jsstring(lua.lua_tostring(L, -1))}`);
  }
  return L;
}

test('Pure-Lua SantaCrypto verifies Node.js Ed25519 signatures, SHA-256, and Base64', () => {
  const L = loadCryptoLua();

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const pubHex = pubDer.subarray(pubDer.length - 32).toString('hex');

  const payload = {
    authorized: true,
    product: 'loading_screen',
    ip: '192.168.1.50',
    iat: 1796518300,
    exp: 1796521900,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  const sigHex = crypto.sign(null, Buffer.from(payloadB64, 'utf8'), privateKey).toString('hex');
  const shaExpected = crypto.createHash('sha256').update(payloadB64, 'utf8').digest('hex');
  const sha512Expected = crypto.createHash('sha512').update(payloadB64, 'utf8').digest('hex');

  const sha512EmptyExpected = crypto.createHash('sha512').update('', 'utf8').digest('hex');

  const script = `
    local sha512Empty = SantaCrypto.sha512Hex("")
    local okValid = SantaCrypto.verifyEd25519("${payloadB64}", "${sigHex}", "${pubHex}")
    local okTampered = SantaCrypto.verifyEd25519("${payloadB64}X", "${sigHex}", "${pubHex}")
    local okWrongSig = SantaCrypto.verifyEd25519("${payloadB64}", "${'00'.repeat(64)}", "${pubHex}")
    local sha = SantaCrypto.sha256Hex("${payloadB64}")
    local sha512 = SantaCrypto.sha512Hex("${payloadB64}")
    local decoded = SantaCrypto.base64Decode("${payloadB64}")
    return sha512Empty, okValid, okTampered, okWrongSig, sha, sha512, decoded
  `;

  const execStatus = lauxlib.luaL_dostring(L, fengari.to_luastring(script));
  assert.equal(
    execStatus,
    0,
    execStatus !== 0 ? fengari.to_jsstring(lua.lua_tostring(L, -1)) : ''
  );

  const sha512EmptyActual = fengari.to_jsstring(lua.lua_tostring(L, -7));
  const okValid = lua.lua_toboolean(L, -6);
  const okTampered = lua.lua_toboolean(L, -5);
  const okWrongSig = lua.lua_toboolean(L, -4);
  const shaActual = fengari.to_jsstring(lua.lua_tostring(L, -3));
  const sha512Actual = fengari.to_jsstring(lua.lua_tostring(L, -2));
  const decodedActual = fengari.to_jsstring(lua.lua_tostring(L, -1));

  assert.equal(sha512EmptyActual, sha512EmptyExpected, 'Empty SHA-512 must match');

  assert.equal(shaActual, shaExpected, 'Pure-Lua SHA-256 must match Node SHA-256');
  assert.equal(sha512Actual, sha512Expected, 'Pure-Lua SHA-512 must match Node SHA-512');
  assert.deepEqual(JSON.parse(decodedActual), payload, 'Pure-Lua Base64 decode must match JSON');
  assert.equal(okValid, true, 'Valid Ed25519 signature must pass in Lua');
  assert.equal(okTampered, false, 'Tampered payload must fail in Lua');
  assert.equal(okWrongSig, false, 'Zeroed signature must fail in Lua');
});
