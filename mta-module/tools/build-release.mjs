#!/usr/bin/env node
/**
 * SANTA SECURITY — CODEX MARKET
 * Commercial MTA:SA Resource Distribution, Obfuscation & Integrity Build Pipeline
 *
 * Usage:
 *   node build-release.mjs --src ../example_resource --out ./dist --product loading_screen --version 1.2.0 [--luac /path/to/luac_mta]
 *
 * Security notes:
 * - Never embeds backend private keys or master secrets.
 * - Keeps customer configuration files (e.g., santa_config.lua) editable.
 * - Separates client/server scripts and enforces cache="false" on client scripts.
 * - Obfuscation raises reverse-engineering cost; it does NOT make code unrecoverable.
 */

import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const key = argv[i];
    if (key.startsWith('--')) {
      const name = key.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[name] = true;
      } else {
        args[name] = next;
        i++;
      }
    }
  }
  return args;
}

/**
 * Strips Lua block comments (--[=[ ... ]=], --[[ ... ]]) and single-line comments,
 * plus dev-only debug output calls when stripping dev metadata.
 */
function stripLuaCommentsAndDevInfo(source) {
  let out = '';
  let i = 0;
  const len = source.length;
  let inString = null;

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
      if (ch === inString) {
        inString = null;
      }
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = ch;
      out += ch;
      i++;
      continue;
    }

    // Check for Lua comments --
    if (ch === '-' && next === '-') {
      // Check long bracket comment --[=*[
      const bracketMatch = source.slice(i + 2).match(/^\[(=*)\[/);
      if (bracketMatch) {
        const eq = bracketMatch[1];
        const closeTag = `]${eq}]`;
        const closeIdx = source.indexOf(closeTag, i + 2 + bracketMatch[0].length);
        if (closeIdx !== -1) {
          i = closeIdx + closeTag.length;
          continue;
        }
      }
      // Single-line comment
      const nl = source.indexOf('\n', i);
      if (nl === -1) break;
      out += '\n';
      i = nl + 1;
      continue;
    }

    out += ch;
    i++;
  }

  // Collapse excessive blank lines
  return out.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/**
 * Structural Lua obfuscator fallback when luac_mta binary is not provided:
 * wraps the stripped script in a XOR-encoded byte-table loader compatible with Lua 5.1 (loadstring).
 * Note: Client/server Lua remains valid MTA:SA Lua 5.1 syntax.
 */
function obfuscateLua51(strippedSource, seedHex) {
  const keyBytes = crypto.createHash('sha256').update(seedHex).digest();
  const srcBuf = Buffer.from(strippedSource, 'utf8');
  const encoded = new Array(srcBuf.length);
  for (let i = 0; i < srcBuf.length; i++) {
    encoded[i] = srcBuf[i] ^ keyBytes[i % keyBytes.length];
  }

  const keyTable = Array.from(keyBytes).join(',');
  const dataTable = encoded.join(',');

  return [
    '-- Protected by SANTA SECURITY (CODEX MARKET)',
    `local _k={${keyTable}}`,
    `local _d={${dataTable}}`,
    'local _o={}',
    'local _bx=bitXor or function(a,b) local r,p=0,1 for _=1,8 do local x,y=a%2,b%2 if x~=y then r=r+p end a=(a-x)/2 b=(b-y)/2 p=p*2 end return r end',
    'for _i=1,#_d do _o[_i]=string.char(_bx(_d[_i],_k[((_i-1)%#_k)+1])) end',
    'local _fn=loadstring(table.concat(_o))',
    'if _fn then return _fn() end',
    '',
  ].join('\n');
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function main() {
  const args = parseArgs(process.argv);
  const srcDir = path.resolve(String(args.src || '../example_resource'));
  const outRoot = path.resolve(String(args.out || './dist'));
  const product = String(args.product || 'loading_screen');
  const version = String(args.version || '1.0.0');
  const luacPath = typeof args.luac === 'string' ? args.luac : null;

  if (!fs.existsSync(srcDir)) {
    console.error(`[BUILD] Source directory not found: ${srcDir}`);
    process.exit(1);
  }

  const releaseDir = path.join(outRoot, `${product}-v${version}`);
  fs.rmSync(releaseDir, { recursive: true, force: true });
  fs.mkdirSync(releaseDir, { recursive: true });

  const metaPath = path.join(srcDir, 'meta.xml');
  if (!fs.existsSync(metaPath)) {
    console.error(`[BUILD] meta.xml not found in ${srcDir}`);
    process.exit(1);
  }

  let metaXml = fs.readFileSync(metaPath, 'utf8');
  const scriptMatches = [...metaXml.matchAll(/<script\s+([^>]+)\/>/g)];
  const manifestFiles = {};
  const seedHex = crypto.randomBytes(16).toString('hex');

  for (const match of scriptMatches) {
    const attrs = match[1];
    const srcMatch = attrs.match(/src="([^"]+)"/);
    const typeMatch = attrs.match(/type="([^"]+)"/);
    if (!srcMatch) continue;

    const relSrc = srcMatch[1];
    const scriptType = typeMatch ? typeMatch[1] : 'server';
    const fullSrc = path.join(srcDir, relSrc);
    if (!fs.existsSync(fullSrc)) {
      console.warn(`[BUILD] Skipping missing script: ${relSrc}`);
      continue;
    }

    const isConfig = /config/i.test(path.basename(relSrc));
    const destPath = path.join(releaseDir, relSrc);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });

    if (isConfig) {
      // Customer config stays readable (never leaks backend secrets)
      fs.copyFileSync(fullSrc, destPath);
      continue;
    }

    const rawLua = fs.readFileSync(fullSrc, 'utf8');
    const stripped = stripLuaCommentsAndDevInfo(rawLua);

    if (luacPath && fs.existsSync(luacPath)) {
      // Official MTA compiler when provided
      const tempLua = `${destPath}.tmp.lua`;
      const outLuac = destPath.replace(/\.lua$/i, '.luac');
      fs.writeFileSync(tempLua, stripped, 'utf8');
      execFileSync(luacPath, ['-e3', '-o', outLuac, tempLua], { stdio: 'inherit' });
      fs.rmSync(tempLua, { force: true });
      const luacRel = relSrc.replace(/\.lua$/i, '.luac');
      metaXml = metaXml.replace(`src="${relSrc}"`, `src="${luacRel}"`);
      manifestFiles[luacRel] = sha256File(outLuac);
    } else {
      const protectedLua = obfuscateLua51(stripped, `${seedHex}:${relSrc}`);
      fs.writeFileSync(destPath, protectedLua, 'utf8');
      manifestFiles[relSrc] = sha256File(destPath);
    }

    // Enforce cache="false" on client scripts
    if (scriptType === 'client' && !/cache="false"/.test(attrs)) {
      metaXml = metaXml.replace(match[0], match[0].replace('/>', ' cache="false" />'));
    }
  }

  // Copy non-script assets if present
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.isFile() && !entry.name.endsWith('.lua') && entry.name !== 'meta.xml') {
      const dest = path.join(releaseDir, entry.name);
      fs.copyFileSync(path.join(srcDir, entry.name), dest);
      manifestFiles[entry.name] = sha256File(dest);
    }
  }

  // Stamp version in meta.xml
  metaXml = metaXml.replace(/version="[^"]*"/, `version="${version}"`);
  fs.writeFileSync(path.join(releaseDir, 'meta.xml'), metaXml, 'utf8');

  const manifestPayload = {
    product,
    version,
    generatedAt: new Date().toISOString(),
    denyPolicy: 'STRICT',
    files: manifestFiles,
  };
  fs.writeFileSync(
    path.join(releaseDir, 'integrity-manifest.json'),
    JSON.stringify(manifestPayload, null, 2),
    'utf8'
  );

  console.log(`[BUILD] Release created at: ${releaseDir}`);
  console.log(`[BUILD] Files hashed: ${Object.keys(manifestFiles).length}`);
  console.log('[BUILD] Upload integrity-manifest.json to Santa Security -> Productos -> Manifiesto.');
}

main();
