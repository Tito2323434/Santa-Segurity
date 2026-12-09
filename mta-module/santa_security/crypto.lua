--[=[
  SANTA SECURITY — CODEX MARKET
  Pure-Lua 5.1 Cryptographic Primitives:
  - Base64 decoder
  - SHA-256
  - SHA-512
  - Ed25519 signature verification (TweetNaCl / RFC 8032 compatible)
  Compatible con MTA:SA Lua 5.1 (IEEE-754 53-bit exact integer numbers) y Lua estándar.
]=]

SantaCrypto = {}

local floor = math.floor
local mod = math.fmod or function(a, b) return a % b end
local byte = string.byte
local char = string.char
local sub = string.sub
local concat = table.concat

local M32 = 4294967296.0 -- 2^32 (float so arithmetic stays IEEE-754 53-bit safe)

local function u32(x)
    return floor((x + 0.0) % M32) + 0.0
end

local function band32(a, b)
    local res = 0.0
    local bitval = 1.0
    a = u32(a)
    b = u32(b)
    for _ = 1, 32 do
        local ra = a % 2
        local rb = b % 2
        if ra == 1 and rb == 1 then
            res = res + bitval
        end
        a = (a - ra) / 2
        b = (b - rb) / 2
        bitval = bitval * 2.0
    end
    return u32(res)
end

local function bxor32(a, b)
    local res = 0.0
    local bitval = 1.0
    a = u32(a)
    b = u32(b)
    for _ = 1, 32 do
        local ra = a % 2
        local rb = b % 2
        if ra ~= rb then
            res = res + bitval
        end
        a = (a - ra) / 2
        b = (b - rb) / 2
        bitval = bitval * 2.0
    end
    return u32(res)
end

local function bnot32(a)
    return M32 - 1 - u32(a)
end

local function rshift32(a, n)
    if n == 0 then return u32(a) end
    return floor(u32(a) / (2 ^ n))
end

local function lshift32(a, n)
    if n == 0 then return u32(a) end
    local mask = 2 ^ (32 - n)
    return floor((u32(a) % mask) * (2 ^ n))
end

local function rrotate32(a, n)
    a = u32(a)
    if n == 0 then return a end
    local lowMask = 2 ^ n
    local low = a % lowMask
    return floor(a / lowMask) + floor(low * (2 ^ (32 - n)))
end

-- ============================================================================
-- HEX & BASE64 UTILITIES
-- ============================================================================
function SantaCrypto.hexToBytes(hex)
    if type(hex) ~= "string" or (#hex % 2) ~= 0 then
        return nil
    end
    local out = {}
    for i = 1, #hex, 2 do
        local n = tonumber(sub(hex, i, i + 1), 16)
        if not n then return nil end
        out[#out + 1] = n
    end
    return out
end

function SantaCrypto.bytesToHex(bytes)
    local out = {}
    for i = 1, #bytes do
        out[i] = string.format("%02x", bytes[i])
    end
    return concat(out)
end

function SantaCrypto.strToBytes(str)
    local out = {}
    for i = 1, #str do
        out[i] = byte(str, i)
    end
    return out
end

function SantaCrypto.bytesToStr(bytes)
    local out = {}
    for i = 1, #bytes do
        out[i] = char(bytes[i])
    end
    return concat(out)
end

local B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
local B64_LOOKUP = {}
for i = 1, #B64_CHARS do
    B64_LOOKUP[sub(B64_CHARS, i, i)] = i - 1
end

function SantaCrypto.base64Decode(data)
    data = string.gsub(data, "[^" .. B64_CHARS .. "=]", "")
    local out = {}
    local i = 1
    while i <= #data do
        local c1 = B64_LOOKUP[sub(data, i, i)] or 0
        local c2 = B64_LOOKUP[sub(data, i + 1, i + 1)] or 0
        local ch3 = sub(data, i + 2, i + 2)
        local ch4 = sub(data, i + 3, i + 3)
        local c3 = B64_LOOKUP[ch3] or 0
        local c4 = B64_LOOKUP[ch4] or 0

        local n = c1 * 262144 + c2 * 4096 + c3 * 64 + c4
        out[#out + 1] = char(floor(n / 65536) % 256)
        if ch3 ~= "=" and ch3 ~= "" then
            out[#out + 1] = char(floor(n / 256) % 256)
        end
        if ch4 ~= "=" and ch4 ~= "" then
            out[#out + 1] = char(n % 256)
        end
        i = i + 4
    end
    return concat(out)
end

-- ============================================================================
-- SHA-256 (for file integrity hashing)
-- ============================================================================
local K256 = {
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
}

function SantaCrypto.sha256Hex(msg)
    -- If MTA native sha256() is available, use it for maximum speed
    if type(sha256) == "function" then
        return string.lower(sha256(msg))
    end

    local h = {
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    }
    local bytes = SantaCrypto.strToBytes(msg)
    local bitLen = #bytes * 8
    bytes[#bytes + 1] = 0x80
    while (#bytes % 64) ~= 56 do
        bytes[#bytes + 1] = 0
    end
    local hiLen = floor(bitLen / M32)
    local loLen = bitLen % M32
    for s = 24, 0, -8 do bytes[#bytes + 1] = floor(hiLen / (2 ^ s)) % 256 end
    for s = 24, 0, -8 do bytes[#bytes + 1] = floor(loLen / (2 ^ s)) % 256 end

    local w = {}
    for chunk = 1, #bytes, 64 do
        for i = 1, 16 do
            local idx = chunk + (i - 1) * 4
            w[i] = ((bytes[idx] * 256 + bytes[idx + 1]) * 256 + bytes[idx + 2]) * 256 + bytes[idx + 3]
        end
        for i = 17, 64 do
            local s0 = bxor32(bxor32(rrotate32(w[i - 15], 7), rrotate32(w[i - 15], 18)), rshift32(w[i - 15], 3))
            local s1 = bxor32(bxor32(rrotate32(w[i - 2], 17), rrotate32(w[i - 2], 19)), rshift32(w[i - 2], 10))
            w[i] = u32(w[i - 16] + s0 + w[i - 7] + s1)
        end

        local a, b, c, d, e, f, g, hh = h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8]
        for i = 1, 64 do
            local S1 = bxor32(bxor32(rrotate32(e, 6), rrotate32(e, 11)), rrotate32(e, 25))
            local ch = bxor32(band32(e, f), band32(bnot32(e), g))
            local temp1 = u32(hh + S1 + ch + K256[i] + w[i])
            local S0 = bxor32(bxor32(rrotate32(a, 2), rrotate32(a, 13)), rrotate32(a, 22))
            local maj = bxor32(bxor32(band32(a, b), band32(a, c)), band32(b, c))
            local temp2 = u32(S0 + maj)
            hh = g; g = f; f = e; e = u32(d + temp1)
            d = c; c = b; b = a; a = u32(temp1 + temp2)
        end
        h[1] = u32(h[1] + a); h[2] = u32(h[2] + b); h[3] = u32(h[3] + c); h[4] = u32(h[4] + d)
        h[5] = u32(h[5] + e); h[6] = u32(h[6] + f); h[7] = u32(h[7] + g); h[8] = u32(h[8] + hh)
    end

    local out = {}
    for i = 1, 8 do
        local v = u32(h[i])
        out[#out + 1] = string.format(
            "%02x%02x%02x%02x",
            floor(v / 16777216) % 256,
            floor(v / 65536) % 256,
            floor(v / 256) % 256,
            v % 256
        )
    end
    return concat(out)
end

-- ============================================================================
-- SHA-512 (64-bit represented as {hi, lo} 32-bit pairs)
-- ============================================================================
local function add64(x, y)
    local lo = u32(x[2]) + u32(y[2])
    local carry = floor(lo / M32)
    return { u32(u32(x[1]) + u32(y[1]) + carry), u32(lo) }
end

local function xor64(x, y)
    return { bxor32(x[1], y[1]), bxor32(x[2], y[2]) }
end

local function and64(x, y)
    return { band32(x[1], y[1]), band32(x[2], y[2]) }
end

local function not64(x)
    return { bnot32(x[1]), bnot32(x[2]) }
end

local function rotr64(x, n)
    local hi, lo = x[1], x[2]
    if n < 32 then
        return {
            u32(rshift32(hi, n) + lshift32(lo, 32 - n)),
            u32(rshift32(lo, n) + lshift32(hi, 32 - n)),
        }
    elseif n == 32 then
        return { lo, hi }
    else
        n = n - 32
        return {
            u32(rshift32(lo, n) + lshift32(hi, 32 - n)),
            u32(rshift32(hi, n) + lshift32(lo, 32 - n)),
        }
    end
end

local function shr64(x, n)
    local hi, lo = x[1], x[2]
    if n < 32 then
        return {
            rshift32(hi, n),
            u32(rshift32(lo, n) + lshift32(hi, 32 - n)),
        }
    else
        return { 0, rshift32(hi, n - 32) }
    end
end

local K512 = {
    {0x428a2f98, 0xd728ae22}, {0x71374491, 0x23ef65cd}, {0xb5c0fbcf, 0xec4d3b2f}, {0xe9b5dba5, 0x8189dbbc},
    {0x3956c25b, 0xf348b538}, {0x59f111f1, 0xb605d019}, {0x923f82a4, 0xaf194f9b}, {0xab1c5ed5, 0xda6d8118},
    {0xd807aa98, 0xa3030242}, {0x12835b01, 0x45706fbe}, {0x243185be, 0x4ee4b28c}, {0x550c7dc3, 0xd5ffb4e2},
    {0x72be5d74, 0xf27b896f}, {0x80deb1fe, 0x3b1696b1}, {0x9bdc06a7, 0x25c71235}, {0xc19bf174, 0xcf692694},
    {0xe49b69c1, 0x9ef14ad2}, {0xefbe4786, 0x384f25e3}, {0x0fc19dc6, 0x8b8cd5b5}, {0x240ca1cc, 0x77ac9c65},
    {0x2de92c6f, 0x592b0275}, {0x4a7484aa, 0x6ea6e483}, {0x5cb0a9dc, 0xbd41fbd4}, {0x76f988da, 0x831153b5},
    {0x983e5152, 0xee66dfab}, {0xa831c66d, 0x2db43210}, {0xb00327c8, 0x98fb213f}, {0xbf597fc7, 0xbeef0ee4},
    {0xc6e00bf3, 0x3da88fc2}, {0xd5a79147, 0x930aa725}, {0x06ca6351, 0xe003826f}, {0x14292967, 0x0a0e6e70},
    {0x27b70a85, 0x46d22ffc}, {0x2e1b2138, 0x5c26c926}, {0x4d2c6dfc, 0x5ac42aed}, {0x53380d13, 0x9d95b3df},
    {0x650a7354, 0x8baf63de}, {0x766a0abb, 0x3c77b2a8}, {0x81c2c92e, 0x47edaee6}, {0x92722c85, 0x1482353b},
    {0xa2bfe8a1, 0x4cf10364}, {0xa81a664b, 0xbc423001}, {0xc24b8b70, 0xd0f89791}, {0xc76c51a3, 0x0654be30},
    {0xd192e819, 0xd6ef5218}, {0xd6990624, 0x5565a910}, {0xf40e3585, 0x5771202a}, {0x106aa070, 0x32bbd1b8},
    {0x19a4c116, 0xb8d2d0c8}, {0x1e376c08, 0x5141ab53}, {0x2748774c, 0xdf8eeb99}, {0x34b0bcb5, 0xe19b48a8},
    {0x391c0cb3, 0xc5c95a63}, {0x4ed8aa4a, 0xe3418acb}, {0x5b9cca4f, 0x7763e373}, {0x682e6ff3, 0xd6b2b8a3},
    {0x748f82ee, 0x5defb2fc}, {0x78a5636f, 0x43172f60}, {0x84c87814, 0xa1f0ab72}, {0x8cc70208, 0x1a6439ec},
    {0x90befffa, 0x23631e28}, {0xa4506ceb, 0xde82bde9}, {0xbef9a3f7, 0xb2c67915}, {0xc67178f2, 0xe372532b},
    {0xca273ece, 0xea26619c}, {0xd186b8c7, 0x21c0c207}, {0xeada7dd6, 0xcde0eb1e}, {0xf57d4f7f, 0xee6ed178},
    {0x06f067aa, 0x72176fba}, {0x0a637dc5, 0xa2c898a6}, {0x113f9804, 0xbef90dae}, {0x1b710b35, 0x131c471b},
    {0x28db77f5, 0x23047d84}, {0x32caab7b, 0x40c72493}, {0x3c9ebe0a, 0x15c9bebc}, {0x431d67c4, 0x9c100d4c},
    {0x4cc5d4be, 0xcb3e42b6}, {0x597f299c, 0xfc657e2a}, {0x5fcb6fab, 0x3ad6faec}, {0x6c44198c, 0x4a475817},
}

local function sha512Bytes(inputBytes)
    local H = {
        {0x6a09e667, 0xf3bcc908}, {0xbb67ae85, 0x84caa73b},
        {0x3c6ef372, 0xfe94f82b}, {0xa54ff53a, 0x5f1d36f1},
        {0x510e527f, 0xade682d1}, {0x9b05688c, 0x2b3e6c1f},
        {0x1f83d9ab, 0xfb41bd6b}, {0x5be0cd19, 0x137e2179},
    }

    local m = {}
    for i = 1, #inputBytes do
        m[i] = inputBytes[i]
    end
    local bitLen = #m * 8
    m[#m + 1] = 0x80
    while (#m % 128) ~= 112 do
        m[#m + 1] = 0
    end
    -- 128-bit big-endian bit length (high 64 bits are 0)
    for _ = 1, 8 do m[#m + 1] = 0 end
    local hiLen = floor(bitLen / M32)
    local loLen = bitLen % M32
    for s = 24, 0, -8 do m[#m + 1] = floor(hiLen / (2 ^ s)) % 256 end
    for s = 24, 0, -8 do m[#m + 1] = floor(loLen / (2 ^ s)) % 256 end

    local W = {}
    for offset = 1, #m, 128 do
        for i = 1, 16 do
            local idx = offset + (i - 1) * 8
            local hi = ((m[idx] * 256 + m[idx + 1]) * 256 + m[idx + 2]) * 256 + m[idx + 3]
            local lo = ((m[idx + 4] * 256 + m[idx + 5]) * 256 + m[idx + 6]) * 256 + m[idx + 7]
            W[i] = { hi, lo }
        end
        for i = 17, 80 do
            local w15 = W[i - 15]
            local s0 = xor64(xor64(rotr64(w15, 1), rotr64(w15, 8)), shr64(w15, 7))
            local w2 = W[i - 2]
            local s1 = xor64(xor64(rotr64(w2, 19), rotr64(w2, 61)), shr64(w2, 6))
            W[i] = add64(add64(W[i - 16], s0), add64(W[i - 7], s1))
        end

        local a, b, c, d, e, f, g, h = H[1], H[2], H[3], H[4], H[5], H[6], H[7], H[8]
        for i = 1, 80 do
            local S1 = xor64(xor64(rotr64(e, 14), rotr64(e, 18)), rotr64(e, 41))
            local ch = xor64(and64(e, f), and64(not64(e), g))
            local temp1 = add64(add64(add64(h, S1), add64(ch, K512[i])), W[i])
            local S0 = xor64(xor64(rotr64(a, 28), rotr64(a, 34)), rotr64(a, 39))
            local maj = xor64(xor64(and64(a, b), and64(a, c)), and64(b, c))
            local temp2 = add64(S0, maj)

            h = g; g = f; f = e; e = add64(d, temp1)
            d = c; c = b; b = a; a = add64(temp1, temp2)
        end

        H[1] = add64(H[1], a); H[2] = add64(H[2], b); H[3] = add64(H[3], c); H[4] = add64(H[4], d)
        H[5] = add64(H[5], e); H[6] = add64(H[6], f); H[7] = add64(H[7], g); H[8] = add64(H[8], h)
    end

    local digest = {}
    for i = 1, 8 do
        local hi, lo = H[i][1], H[i][2]
        for s = 24, 0, -8 do digest[#digest + 1] = floor(hi / (2 ^ s)) % 256 end
        for s = 24, 0, -8 do digest[#digest + 1] = floor(lo / (2 ^ s)) % 256 end
    end
    return digest
end

function SantaCrypto.sha512Hex(msg)
    return SantaCrypto.bytesToHex(sha512Bytes(SantaCrypto.strToBytes(msg)))
end

-- ============================================================================
-- Ed25519 SIGNATURE VERIFICATION (TweetNaCl port, 0-based -> 1-based Lua tables)
-- ============================================================================
local function gf(init)
    local r = { 0.0,0.0,0.0,0.0, 0.0,0.0,0.0,0.0, 0.0,0.0,0.0,0.0, 0.0,0.0,0.0,0.0 }
    if init then
        for i = 1, #init do r[i] = init[i] + 0.0 end
    end
    return r
end

local gf0 = gf()
local gf1 = gf({ 1 })
local D = gf({ 0x78a3, 0x1359, 0x4dca, 0x75eb, 0xd8ab, 0x4141, 0x0a4d, 0x0070, 0xe898, 0x7779, 0x4079, 0x8cc7, 0xfe73, 0x2b6f, 0x6cee, 0x5203 })
local D2 = gf({ 0xf159, 0x26b2, 0x9b94, 0xebd6, 0xb156, 0x8283, 0x149a, 0x00e0, 0xd130, 0xeef3, 0x80f2, 0x198e, 0xfce7, 0x56df, 0xd9dc, 0x2406 })
local X = gf({ 0xd51a, 0x8f25, 0x2d60, 0xc956, 0xa7b2, 0x9525, 0xc760, 0x692c, 0xdc5c, 0xfdd6, 0xe231, 0xc0a4, 0x53fe, 0xcd6e, 0x36d3, 0x2169 })
local Y = gf({ 0x6658, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666 })
local I = gf({ 0xa0b0, 0x4a0e, 0x1b27, 0xc4ee, 0xe478, 0xad2f, 0x1806, 0x2f43, 0xd7a7, 0x3dfb, 0x0099, 0x2b4d, 0xdf0b, 0x4fc1, 0x2480, 0x2b83 })

local function car25519(o)
    for i = 1, 16 do
        o[i] = o[i] + 65536.0
        local c = floor(o[i] / 65536.0) + 0.0
        if i < 16 then
            o[i + 1] = o[i + 1] + (c - 1.0)
        else
            o[1] = o[1] + 38.0 * (c - 1.0)
        end
        o[i] = o[i] - c * 65536.0
    end
end

local function sel25519(p, q, b)
    for i = 1, 16 do
        local t = b * (p[i] - q[i])
        p[i] = p[i] - t
        q[i] = q[i] + t
    end
end

local function A(o, a, b)
    for i = 1, 16 do o[i] = a[i] + b[i] end
end

local function Z(o, a, b)
    for i = 1, 16 do o[i] = a[i] - b[i] end
end

local function M(o, a, b)
    local t = {}
    for i = 1, 31 do t[i] = 0.0 end
    for i = 1, 16 do
        for j = 1, 16 do
            t[i + j - 1] = t[i + j - 1] + (a[i] + 0.0) * (b[j] + 0.0)
        end
    end
    for i = 1, 15 do
        t[i] = t[i] + 38.0 * t[i + 16]
    end
    for i = 1, 16 do o[i] = t[i] end
    car25519(o)
    car25519(o)
end

local function S(o, a)
    M(o, a, a)
end

local function inv25519(o, i)
    local c = gf()
    for a = 1, 16 do c[a] = i[a] end
    for a = 253, 0, -1 do
        S(c, c)
        if a ~= 2 and a ~= 4 then
            M(c, c, i)
        end
    end
    for a = 1, 16 do o[a] = c[a] end
end

local function pow2523(o, i)
    local c = gf()
    for a = 1, 16 do c[a] = i[a] end
    for a = 250, 0, -1 do
        S(c, c)
        if a ~= 1 then
            M(c, c, i)
        end
    end
    for a = 1, 16 do o[a] = c[a] end
end

local function pack25519(o, n)
    local t = gf()
    local m = gf()
    for i = 1, 16 do t[i] = n[i] end
    car25519(t)
    car25519(t)
    car25519(t)
    for _ = 1, 2 do
        m[1] = t[1] - 65517.0
        for i = 2, 15 do
            m[i] = t[i] - 65535.0 - (floor(m[i - 1] / 65536.0) % 2)
            m[i - 1] = m[i - 1] % 65536.0
        end
        m[16] = t[16] - 32767.0 - (floor(m[15] / 65536.0) % 2)
        local b = (floor(m[16] / 65536.0) % 2) + 0.0
        m[15] = m[15] % 65536.0
        sel25519(t, m, 1.0 - b)
    end
    for i = 1, 16 do
        o[2 * i - 1] = floor(t[i] % 256.0)
        o[2 * i] = floor(t[i] / 256.0) % 256
    end
end

local function unpack25519(o, n)
    for i = 1, 16 do
        o[i] = n[2 * i - 1] + n[2 * i] * 256
    end
    o[16] = o[16] % 32768
end

local function par25519(a)
    local d = {}
    pack25519(d, a)
    return d[1] % 2
end

local function neq25519(a, b)
    local c, d = {}, {}
    pack25519(c, a)
    pack25519(d, b)
    local diff = 0
    for i = 1, 32 do
        if c[i] ~= d[i] then diff = 1 end
    end
    return diff
end

local function set25519(r, a)
    for i = 1, 16 do r[i] = a[i] end
end

local function cswap(p, q, b)
    for i = 1, 4 do
        sel25519(p[i], q[i], b)
    end
end

local function add(p, q)
    local a, b, c, d, t, e, f, g, h = gf(), gf(), gf(), gf(), gf(), gf(), gf(), gf(), gf()
    Z(a, p[2], p[1])
    Z(t, q[2], q[1])
    M(a, a, t)
    A(b, p[1], p[2])
    A(t, q[1], q[2])
    M(b, b, t)
    M(c, p[4], q[4])
    M(c, c, D2)
    M(d, p[3], q[3])
    A(d, d, d)
    Z(e, b, a)
    Z(f, d, c)
    A(g, d, c)
    A(h, b, a)

    M(p[1], e, f)
    M(p[2], h, g)
    M(p[3], g, f)
    M(p[4], e, h)
end

local function scalarmult(p, q, s)
    set25519(p[1], gf0)
    set25519(p[2], gf1)
    set25519(p[3], gf1)
    set25519(p[4], gf0)
    for i = 255, 0, -1 do
        local byteIdx = floor(i / 8) + 1
        local bitIdx = i % 8
        local b = floor(s[byteIdx] / (2 ^ bitIdx)) % 2
        cswap(p, q, b)
        add(q, p)
        add(p, p)
        cswap(p, q, b)
    end
end

local function scalarbase(p, s)
    local q = { gf(), gf(), gf(), gf() }
    set25519(q[1], X)
    set25519(q[2], Y)
    set25519(q[3], gf1)
    M(q[4], X, Y)
    scalarmult(p, q, s)
end

local function unpackneg(r, p)
    local t, chk, num, den, den2, den4, den6 = gf(), gf(), gf(), gf(), gf(), gf(), gf()
    set25519(r[3], gf1)
    unpack25519(r[2], p)
    S(num, r[2])
    M(den, num, D)
    Z(num, num, r[3])
    A(den, r[3], den)

    S(den2, den)
    S(den4, den2)
    M(den6, den4, den2)
    M(t, den6, num)
    M(t, t, den)

    pow2523(t, t)
    M(t, t, num)
    M(t, t, den)
    M(t, t, den)
    M(r[1], t, den)

    S(chk, r[1])
    M(chk, chk, den)
    if neq25519(chk, num) ~= 0 then
        M(r[1], r[1], I)
    end

    S(chk, r[1])
    M(chk, chk, den)
    if neq25519(chk, num) ~= 0 then
        return -1
    end

    local expectedSign = floor(p[32] / 128) % 2
    if par25519(r[1]) == expectedSign then
        Z(r[1], gf0, r[1])
    end
    M(r[4], r[1], r[2])
    return 0
end

local L = {
    0xed, 0xd3, 0xf5, 0x5c, 0x1a, 0x63, 0x12, 0x58,
    0xd6, 0x9c, 0xf7, 0xa2, 0xde, 0xf9, 0xde, 0x14,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10,
}

local function modL(r, x)
    for i = 1, 64 do x[i] = x[i] + 0.0 end
    for i = 64, 33, -1 do
        local carry = 0.0
        local j = i - 32
        local k = i - 12
        while j < k do
            x[j] = x[j] + carry - 16.0 * x[i] * L[j - (i - 32) + 1]
            carry = floor((x[j] + 128.0) / 256.0) + 0.0
            x[j] = x[j] - carry * 256.0
            j = j + 1
        end
        x[j] = x[j] + carry
        x[i] = 0.0
    end
    local carry = 0.0
    for j = 1, 32 do
        x[j] = x[j] + carry - (floor(x[32] / 16.0) + 0.0) * L[j]
        carry = floor((x[j] + 128.0) / 256.0) + 0.0
        x[j] = x[j] - carry * 256.0
    end
    for j = 1, 32 do
        x[j] = x[j] - carry * L[j]
    end
    for i = 1, 32 do
        x[i + 1] = x[i + 1] + (floor(x[i] / 256.0) + 0.0)
        r[i] = floor(x[i] % 256.0)
    end
end

local function reduce(r)
    local x = {}
    for i = 1, 64 do x[i] = r[i] end
    for i = 1, 64 do r[i] = 0 end
    modL(r, x)
end

local function packPoint(r, p)
    local tx, ty, zi = gf(), gf(), gf()
    inv25519(zi, p[3])
    M(tx, p[1], zi)
    M(ty, p[2], zi)
    pack25519(r, ty)
    local par = par25519(tx)
    r[32] = bxor32(r[32], par * 128)
end

--- Verifies an Ed25519 signature over `message` (string).
-- @param message string Raw ASCII/UTF-8 message bytes that were signed
-- @param sigHex string 128-char hex signature (64 bytes)
-- @param pubKeyHex string 64-char hex raw Ed25519 public key (32 bytes)
-- @return boolean
function SantaCrypto.verifyEd25519(message, sigHex, pubKeyHex)
    if type(message) ~= "string" or type(sigHex) ~= "string" or type(pubKeyHex) ~= "string" then
        return false
    end
    local sig = SantaCrypto.hexToBytes(sigHex)
    local pk = SantaCrypto.hexToBytes(pubKeyHex)
    if not sig or #sig ~= 64 or not pk or #pk ~= 32 then
        return false
    end

    local q = { gf(), gf(), gf(), gf() }
    if unpackneg(q, pk) ~= 0 then
        return false
    end

    -- RFC 8032 canonical S < L check
    local ltL = false
    for i = 32, 1, -1 do
        if sig[32 + i] < L[i] then
            ltL = true
            break
        elseif sig[32 + i] > L[i] then
            return false
        end
    end
    if not ltL then return false end

    -- h = SHA512(R || A || M)
    local mBytes = SantaCrypto.strToBytes(message)
    local hashInput = {}
    for i = 1, 32 do hashInput[#hashInput + 1] = sig[i] end
    for i = 1, 32 do hashInput[#hashInput + 1] = pk[i] end
    for i = 1, #mBytes do hashInput[#hashInput + 1] = mBytes[i] end

    local h = sha512Bytes(hashInput)
    reduce(h)

    local p = { gf(), gf(), gf(), gf() }
    local rCheck = { gf(), gf(), gf(), gf() }
    local sBytes = {}
    for i = 1, 32 do sBytes[i] = sig[32 + i] end

    scalarmult(p, q, h)
    scalarbase(rCheck, sBytes)
    add(p, rCheck)

    local t = {}
    packPoint(t, p)

    local ok = true
    for i = 1, 32 do
        if t[i] ~= sig[i] then
            ok = false
        end
    end
    return ok
end
