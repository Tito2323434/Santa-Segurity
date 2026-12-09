import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { LicenseType } from '@prisma/client';
import { ensureActiveSigningKey } from '../crypto/ed25519';
import { prisma } from '../db/prisma';
import { recordAuditLog } from './auditService';
import { createOrUpdateIntegrityManifest } from './integrityService';
import { createLicenseRecord } from './licenseService';
import { getSecuritySettings } from './settingsService';

export interface PackagerInputFile {
  path: string;
  content: string;
}

export interface ProtectResourceInput {
  productId?: string;
  newProduct?: {
    name: string;
    slug: string;
    version: string;
    category?: string;
    description?: string;
  };
  clientId?: string;
  licenseType: LicenseType;
  maxServers?: number;
  authorizedIp?: string;
  manualKey?: string;
  generateLicense: boolean;
  embedRuntime: boolean;
  obfuscate: boolean;
  registerManifest: boolean;
  autoGateServer: boolean;
  apiBaseUrl?: string;
  files: PackagerInputFile[];
  adminId: string;
  adminIp: string;
}

function resolveSantaLuaDir(): string {
  const candidates = [
    path.resolve(__dirname, '../../../mta-module/santa_security'),
    path.resolve(__dirname, '../../mta-module/santa_security'),
    path.resolve(process.cwd(), 'mta-module/santa_security'),
    path.resolve(process.cwd(), '../mta-module/santa_security'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'crypto.lua'))) {
      return dir;
    }
  }
  throw new Error('Could not locate mta-module/santa_security Lua runtime files');
}

function stripLuaComments(source: string): string {
  let out = '';
  let i = 0;
  const len = source.length;
  let inString: string | null = null;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (inString) {
      out += ch;
      if (ch === '\\' && i + 1 < len) {
        out += source[i + 1];
        i += 2;
        continue;
      }
      if (ch === inString) inString = null;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = ch;
      out += ch;
      i++;
      continue;
    }

    if (ch === '-' && next === '-') {
      const bracketMatch = source.slice(i + 2).match(/^\[(=*)\[/);
      if (bracketMatch) {
        const closeTag = `]${bracketMatch[1]}]`;
        const closeIdx = source.indexOf(closeTag, i + 2 + bracketMatch[0].length);
        if (closeIdx !== -1) {
          i = closeIdx + closeTag.length;
          continue;
        }
      }
      const nl = source.indexOf('\n', i);
      if (nl === -1) break;
      out += '\n';
      i = nl + 1;
      continue;
    }

    out += ch;
    i++;
  }

  return out.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function obfuscateLua51(source: string, seed: string): string {
  const clean = stripLuaComments(source);
  const keyBytes = crypto.createHash('sha256').update(seed).digest();
  const buf = Buffer.from(clean, 'utf8');
  const encoded = new Array<number>(buf.length);
  for (let i = 0; i < buf.length; i++) {
    encoded[i] = buf[i] ^ keyBytes[i % keyBytes.length];
  }

  return [
    '-- Protected by SANTA SECURITY (CODEX MARKET)',
    `local _k={${Array.from(keyBytes).join(',')}}`,
    `local _d={${encoded.join(',')}}`,
    'local _o={}',
    'local _bx=bitXor or function(a,b) local r,p=0,1 for _=1,8 do local x,y=a%2,b%2 if x~=y then r=r+p end a=(a-x)/2 b=(b-y)/2 p=p*2 end return r end',
    'for _i=1,#_d do _o[_i]=string.char(_bx(_d[_i],_k[((_i-1)%#_k)+1])) end',
    'local _fn=loadstring(table.concat(_o))',
    'if _fn then return _fn() end',
    '',
  ].join('\n');
}

function sha256Hex(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function wrapServerScriptWithGate(
  originalCode: string,
  exportedServerFns: string[]
): string {
  // If script already uses Santa Security hooks directly, keep its logic intact
  if (/onSantaLicenseAuthorized|authorizeResource/.test(originalCode)) {
    return originalCode;
  }

  const exportStubs = exportedServerFns
    .map(
      (fn) => `
if type(_G["${fn}"]) ~= "function" then
    _G["${fn}"] = function(...)
        if not SantaCore or not SantaCore.isAuthorized(SantaSecurity.product) then
            outputDebugString("[SANTA SECURITY] Export '${fn}' bloqueado: licencia no autorizada.", 2)
            return false
        end
        return nil
    end
end`
    )
    .join('\n');

  return `-- Auto-gated by SANTA SECURITY (CODEX MARKET)
local _santaProtectedInitialized = false
${exportStubs}

local function _santaRunProtectedModule()
    local _realAddEventHandler = addEventHandler
    local _deferredStartHandlers = {}

    -- Capture onResourceStart handlers so they execute right after authorization arrives
    local function _gatedAddEventHandler(eventName, attachedTo, handlerFn, ...)
        if eventName == "onResourceStart" and (attachedTo == resourceRoot or attachedTo == root) and type(handlerFn) == "function" then
            _deferredStartHandlers[#_deferredStartHandlers + 1] = handlerFn
            return true
        end
        return _realAddEventHandler(eventName, attachedTo, handlerFn, ...)
    end

    addEventHandler = _gatedAddEventHandler
    local _ok, _err = pcall(function()
${originalCode}
    end)
    addEventHandler = _realAddEventHandler

    if not _ok then
        outputServerLog("[SANTA SECURITY] Error al inicializar recurso protegido: " .. tostring(_err))
        return
    end

    for _, _fn in ipairs(_deferredStartHandlers) do
        pcall(_fn, getThisResource())
    end
end

addEventHandler("onSantaLicenseAuthorized", root, function(productSlug)
    if productSlug ~= SantaSecurity.product then return end
    if _santaProtectedInitialized then return end
    _santaProtectedInitialized = true
    _santaRunProtectedModule()
end)

addEventHandler("onSantaLicenseDenied", root, function(productSlug, reasonCode, reasonMsg)
    if productSlug ~= SantaSecurity.product then return end
    outputServerLog(string.format(
        "[SANTA SECURITY] (%s) Ejecución bloqueada [%s]: %s",
        tostring(SantaSecurity.product), tostring(reasonCode), tostring(reasonMsg)
    ))
end)
`;
}

export async function protectAndPackageResource(input: ProtectResourceInput) {
  const settings = await getSecuritySettings();
  const signingKey = await ensureActiveSigningKey();

  // 1. Resolve or create Product
  let product;
  if (input.productId) {
    product = await prisma.product.findUnique({ where: { id: input.productId } });
    if (!product) throw new Error('Producto seleccionado no encontrado');
  } else if (input.newProduct) {
    const slug = input.newProduct.slug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    const existing = await prisma.product.findUnique({ where: { slug } });
    if (existing) {
      product = existing;
    } else {
      product = await prisma.product.create({
        data: {
          name: input.newProduct.name.trim(),
          slug,
          currentVersion: input.newProduct.version.trim() || '1.0.0',
          category: input.newProduct.category?.trim() || 'Script',
          description: input.newProduct.description?.trim() || null,
          status: 'ACTIVE',
          compatibleResources: ['santa_security'],
          versions: {
            create: {
              version: input.newProduct.version.trim() || '1.0.0',
              changelog: 'Registrado desde Protector MTA',
              isLatest: true,
            },
          },
        },
      });
    }
  } else {
    throw new Error('Debes seleccionar un producto o indicar datos para crear uno nuevo');
  }

  // 2. Generate or assign License Key
  let rawKey = input.manualKey?.trim().toUpperCase() || 'SANTA-XXXX-XXXX-XXXX';
  let licenseRecord = null;
  if (input.generateLicense) {
    if (!input.clientId) {
      throw new Error('Debes seleccionar un cliente para generar una licencia automática');
    }
    const created = await createLicenseRecord({
      manualKey: input.manualKey?.trim() || undefined,
      productId: product.id,
      clientId: input.clientId,
      type: input.licenseType,
      maxServers: input.maxServers ?? 1,
      authorizedIp: input.authorizedIp?.trim() || undefined,
      notes: `Generada automáticamente por Protector MTA para ${product.slug}`,
      adminId: input.adminId,
      adminIp: input.adminIp,
    });
    licenseRecord = created.license;
    rawKey = created.rawKey;
  }

  // 3. Parse meta.xml from uploaded files
  const metaFile = input.files.find((f) => f.path.toLowerCase() === 'meta.xml');
  if (!metaFile) {
    throw new Error('El recurso debe contener un archivo meta.xml en la raíz');
  }

  let metaXml = metaFile.content;
  const scriptTags = [...metaXml.matchAll(/<script\s+([^>]+)\/?>/gi)];
  const exportTags = [...metaXml.matchAll(/<export\s+([^>]+)\/?>/gi)];

  const exportedServerFns: string[] = [];
  for (const ex of exportTags) {
    const fnMatch = ex[1].match(/function="([^"]+)"/i);
    const typeMatch = ex[1].match(/type="([^"]+)"/i);
    if (fnMatch && (!typeMatch || typeMatch[1].toLowerCase() === 'server')) {
      exportedServerFns.push(fnMatch[1]);
    }
  }

  const serverScriptPaths = new Set<string>();
  const clientScriptPaths = new Set<string>();
  for (const tag of scriptTags) {
    const srcMatch = tag[1].match(/src="([^"]+)"/i);
    const typeMatch = tag[1].match(/type="([^"]+)"/i);
    if (!srcMatch) continue;
    const relPath = srcMatch[1].replace(/^\.\//, '');
    const stype = typeMatch ? typeMatch[1].toLowerCase() : 'server';
    if (stype === 'server') serverScriptPaths.add(relPath);
    if (stype === 'client') clientScriptPaths.add(relPath);
  }

  const apiUrl = (input.apiBaseUrl || settings.apiBaseUrl || '').replace(/\/$/, '');
  const version = input.newProduct?.version?.trim() || product.currentVersion || '1.0.0';
  const integrityFileList: string[] = [];
  const manifestHashes: Record<string, string> = {};
  const outputFiles: PackagerInputFile[] = [];
  const seed = crypto.randomBytes(16).toString('hex');

  // 4. Process all uploaded files
  for (const file of input.files) {
    if (file.path.toLowerCase() === 'meta.xml') continue;
    if (file.path.toLowerCase() === 'santa_config.lua') continue; // Will be regenerated with real values

    const normalizedPath = file.path.replace(/^\.\//, '');
    const isLua = normalizedPath.toLowerCase().endsWith('.lua');
    const isUserConfig = /(^|\/)config\.lua$/i.test(normalizedPath);

    let finalContent = file.content;

    if (isLua && !isUserConfig) {
      if (serverScriptPaths.has(normalizedPath) && input.autoGateServer) {
        finalContent = wrapServerScriptWithGate(finalContent, exportedServerFns);
      }
      if (input.obfuscate) {
        finalContent = obfuscateLua51(finalContent, `${seed}:${normalizedPath}`);
      }
      integrityFileList.push(normalizedPath);
      manifestHashes[normalizedPath] = sha256Hex(finalContent);
    }

    outputFiles.push({ path: normalizedPath, content: finalContent });
  }

  // 5. Build santa_config.lua
  const integrityLuaArray = integrityFileList.map((p) => `        "${p}",`).join('\n');
  const santaConfigLua = `--[=[
  SANTA SECURITY — CODEX MARKET
  Configuración generada automáticamente para: ${product.name} (${product.slug})
  No compartas tu KEY ni elimines la clave pública Ed25519.
]=]

SantaSecurity = {
    product = "${product.slug}",
    license = "${rawKey}",
    api = "${apiUrl}",
    version = "${version}",
    publicKeys = {
        ["${signingKey.id}"] = "${signingKey.publicKeyHex}",
    },
    integrityFiles = {
${integrityLuaArray}
    },
}
`;
  outputFiles.push({ path: 'santa_config.lua', content: santaConfigLua });

  // 6. Embed Santa Security Lua runtime OR include external resource
  const injectedScriptTags: string[] = [];
  injectedScriptTags.push('    <script src="santa_config.lua" type="server" />');

  if (input.embedRuntime) {
    const luaDir = resolveSantaLuaDir();
    const runtimeFiles = ['crypto.lua', 'integrity.lua', 'events.lua', 'server.lua'];
    for (const rf of runtimeFiles) {
      let code = fs.readFileSync(path.join(luaDir, rf), 'utf8');
      if (rf === 'server.lua') {
        // Auto-start license verification inside embedded runtime on resource start
        code += `\naddEventHandler("onResourceStart", resourceRoot, function()\n    SantaCore.authorize(SantaSecurity, nil, nil, getThisResource())\nend)\n`;
      }
      if (input.obfuscate) {
        code = obfuscateLua51(code, `${seed}:santa_${rf}`);
      }
      const targetName = `santa_${rf}`;
      outputFiles.push({ path: targetName, content: code });
      injectedScriptTags.push(`    <script src="${targetName}" type="server" />`);
    }
  } else {
    if (!/<include\s+resource="santa_security"/i.test(metaXml)) {
      injectedScriptTags.unshift('    <include resource="santa_security" />');
    }
    // Add an auto-start trigger script if the script did not already call authorizeResource
    const hasExplicitTrigger = outputFiles.some(
      (f) => f.path.endsWith('.lua') && /authorizeResource/.test(f.content)
    );
    if (!hasExplicitTrigger) {
      let starterLua = `addEventHandler("onResourceStart", resourceRoot, function()
    local res = getResourceFromName("santa_security")
    if not res or getResourceState(res) ~= "running" then
        outputServerLog("[SANTA SECURITY] ERROR: Inicia primero el recurso 'santa_security'.")
        return
    end
    exports.santa_security:authorizeResource(SantaSecurity)
end)\n`;
      if (input.obfuscate) {
        starterLua = obfuscateLua51(starterLua, `${seed}:santa_loader`);
      }
      outputFiles.push({ path: 'santa_loader.lua', content: starterLua });
      injectedScriptTags.push('    <script src="santa_loader.lua" type="server" />');
    }
  }

  // 7. Cleanly update meta.xml (remove old santa_* tags to avoid duplicates, enforce min_mta_version & cache="false" on clients)
  metaXml = metaXml
    .replace(/\s*<script\s+src="santa_[^"]*"[^>]*\/?>/gi, '')
    .replace(/\s*<include\s+resource="santa_security"[^>]*\/?>/gi, '');

  if (!/<min_mta_version/i.test(metaXml)) {
    metaXml = metaXml.replace(/<meta>/i, '<meta>\n    <min_mta_version server="1.5.9" client="1.5.9" />');
  }

  // Enforce cache="false" on client scripts
  for (const clientPath of clientScriptPaths) {
    const escaped = clientPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<script\\s+([^>]*src="${escaped}"[^>]*?)\\s*\\/?>`, 'i');
    metaXml = metaXml.replace(re, (full, attrs) => {
      if (/cache="/i.test(attrs)) return full;
      return `<script ${attrs} cache="false" />`;
    });
  }

  metaXml = metaXml.replace(
    /<min_mta_version[^>]*\/?>/i,
    (m) => `${m}\n\n    <!-- Protección Automática SANTA SECURITY -->\n${injectedScriptTags.join('\n')}`
  );

  outputFiles.push({ path: 'meta.xml', content: metaXml });

  // 8. Register & sign IntegrityManifest in DB if requested and files exist
  let manifestRecord = null;
  if (input.registerManifest && Object.keys(manifestHashes).length > 0) {
    manifestRecord = await createOrUpdateIntegrityManifest({
      productId: product.id,
      version,
      files: manifestHashes,
      denyPolicy: 'STRICT',
      adminId: input.adminId,
      ipAddress: input.adminIp,
    });
  }

  await recordAuditLog({
    category: 'SETTINGS',
    action: 'RESOURCE_AUTO_PACKAGED',
    actorType: 'ADMIN',
    actorId: input.adminId,
    ipAddress: input.adminIp,
    targetType: 'Product',
    targetId: product.id,
    details: {
      slug: product.slug,
      version,
      embedRuntime: input.embedRuntime,
      obfuscate: input.obfuscate,
      generatedLicense: Boolean(licenseRecord),
      fileCount: outputFiles.length,
    },
  });

  return {
    product,
    license: licenseRecord,
    rawKey,
    signingKeyId: signingKey.id,
    publicKeyHex: signingKey.publicKeyHex,
    manifest: manifestRecord,
    files: outputFiles,
  };
}
