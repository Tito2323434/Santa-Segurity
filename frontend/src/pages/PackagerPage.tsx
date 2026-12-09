import React, { useEffect, useState } from 'react';
import JSZip from 'jszip';
import {
  FileArchive,
  FolderUp,
  ShieldCheck,
  Sparkles,
  Download,
  Copy,
  Check,
  AlertTriangle,
  FileCode2,
  Lock,
} from 'lucide-react';
import { apiRequest, ApiError, getApiBaseUrl } from '../lib/api';
import type { Client, LicenseType, Product } from '../types/api';

interface ParsedResource {
  rootFolderName: string;
  textFiles: Array<{ path: string; content: string }>;
  binaryFiles: Array<{ path: string; data: Uint8Array }>;
  metaInfo: {
    name: string;
    version: string;
    description: string;
    scripts: Array<{ src: string; type: string }>;
  };
}

const TEXT_EXTENSIONS = new Set(['.lua', '.xml', '.json', '.txt', '.md', '.fx', '.html', '.css', '.js']);

function isTextFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  for (const ext of TEXT_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

function parseMetaXmlInfo(xmlText: string, fallbackName: string) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const infoEl = doc.querySelector('info');
  const name = infoEl?.getAttribute('name') || fallbackName || 'mta_resource';
  const version = infoEl?.getAttribute('version') || '1.0.0';
  const description = infoEl?.getAttribute('description') || '';
  const scripts = Array.from(doc.querySelectorAll('script')).map((el) => ({
    src: el.getAttribute('src') || '',
    type: el.getAttribute('type') || 'server',
  }));
  return { name, version, description, scripts };
}

function normalizeCommonRoot(paths: string[]): { prefix: string; rootName: string } {
  const metaPath = paths.find((p) => p.toLowerCase() === 'meta.xml' || p.toLowerCase().endsWith('/meta.xml'));
  if (!metaPath) return { prefix: '', rootName: 'mta_resource' };
  const idx = metaPath.toLowerCase().lastIndexOf('meta.xml');
  const prefix = metaPath.slice(0, idx);
  const parts = prefix.replace(/\/$/, '').split('/').filter(Boolean);
  return { prefix, rootName: parts[parts.length - 1] || 'mta_resource' };
}

export function PackagerPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [parsed, setParsed] = useState<ParsedResource | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  // Product / License options
  const [productMode, setProductMode] = useState<'new' | 'existing'>('new');
  const [productId, setProductId] = useState('');
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newVersion, setNewVersion] = useState('1.0.0');
  const [newCategory, setNewCategory] = useState('Script');

  const [generateLicense, setGenerateLicense] = useState(true);
  const [clientId, setClientId] = useState('');
  const [licenseType, setLicenseType] = useState<LicenseType>('MONTHLY');
  const [maxServers, setMaxServers] = useState(1);
  const [authorizedIp, setAuthorizedIp] = useState('');
  const [manualKey, setManualKey] = useState('');

  // Protection options
  const [embedRuntime, setEmbedRuntime] = useState(true);
  const [autoGateServer, setAutoGateServer] = useState(true);
  const [obfuscate, setObfuscate] = useState(true);
  const [registerManifest, setRegisterManifest] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    rawKey: string;
    signingKeyId: string;
    manifestHash?: string;
    zipBlobUrl: string;
    zipFilename: string;
    slug: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    Promise.all([
      apiRequest<{ ok: boolean; products: Product[] }>('/api/admin/products'),
      apiRequest<{ ok: boolean; clients: Client[] }>('/api/admin/clients'),
    ]).then(([pRes, cRes]) => {
      setProducts(pRes.products);
      setClients(cRes.clients);
      if (pRes.products[0]) setProductId(pRes.products[0].id);
      if (cRes.clients[0]) setClientId(cRes.clients[0].id);
    });
  }, []);

  function applyParsedResource(res: ParsedResource) {
    setParsed(res);
    setParseError(null);
    setResult(null);
    const slug = res.metaInfo.name.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    setNewName(res.metaInfo.name);
    setNewSlug(slug);
    setNewVersion(res.metaInfo.version || '1.0.0');
    const matched = products.find((p) => p.slug === slug);
    if (matched) {
      setProductMode('existing');
      setProductId(matched.id);
    } else {
      setProductMode('new');
    }
  }

  async function handleZipUpload(file: File) {
    setParseError(null);
    try {
      const zip = await JSZip.loadAsync(file);
      const entries = Object.values(zip.files).filter((entry) => !entry.dir);
      const allPaths = entries.map((e) => e.name.replace(/\\/g, '/'));
      const { prefix, rootName } = normalizeCommonRoot(allPaths);

      const textFiles: Array<{ path: string; content: string }> = [];
      const binaryFiles: Array<{ path: string; data: Uint8Array }> = [];

      for (const entry of entries) {
        const cleanPath = entry.name.replace(/\\/g, '/');
        if (prefix && !cleanPath.startsWith(prefix)) continue;
        const relPath = cleanPath.slice(prefix.length);
        if (!relPath || relPath.startsWith('__MACOSX')) continue;

        if (isTextFile(relPath)) {
          textFiles.push({ path: relPath, content: await entry.async('string') });
        } else {
          binaryFiles.push({ path: relPath, data: await entry.async('uint8array') });
        }
      }

      const meta = textFiles.find((f) => f.path.toLowerCase() === 'meta.xml');
      if (!meta) {
        setParseError('No se encontró meta.xml dentro del archivo ZIP.');
        return;
      }

      const metaInfo = parseMetaXmlInfo(meta.content, rootName || file.name.replace(/\.zip$/i, ''));
      applyParsedResource({ rootFolderName: metaInfo.name, textFiles, binaryFiles, metaInfo });
    } catch {
      setParseError('No se pudo leer el archivo ZIP. Verifica que sea un ZIP válido.');
    }
  }

  async function handleFolderSelect(fileList: FileList) {
    setParseError(null);
    const filesArr = Array.from(fileList);
    const allPaths = filesArr.map((f) => (f.webkitRelativePath || f.name).replace(/\\/g, '/'));
    const { prefix, rootName } = normalizeCommonRoot(allPaths);

    const textFiles: Array<{ path: string; content: string }> = [];
    const binaryFiles: Array<{ path: string; data: Uint8Array }> = [];

    for (const file of filesArr) {
      const fullPath = (file.webkitRelativePath || file.name).replace(/\\/g, '/');
      if (prefix && !fullPath.startsWith(prefix)) continue;
      const relPath = fullPath.slice(prefix.length);
      if (!relPath) continue;

      if (isTextFile(relPath)) {
        textFiles.push({ path: relPath, content: await file.text() });
      } else {
        const buf = await file.arrayBuffer();
        binaryFiles.push({ path: relPath, data: new Uint8Array(buf) });
      }
    }

    const meta = textFiles.find((f) => f.path.toLowerCase() === 'meta.xml');
    if (!meta) {
      setParseError('No se encontró meta.xml dentro de la carpeta seleccionada.');
      return;
    }

    const metaInfo = parseMetaXmlInfo(meta.content, rootName);
    applyParsedResource({ rootFolderName: metaInfo.name, textFiles, binaryFiles, metaInfo });
  }

  async function handleProtectAndDownload(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const apiOrigin = getApiBaseUrl() || window.location.origin;
      const res = await apiRequest<{
        ok: boolean;
        product: Product;
        rawKey: string;
        signingKeyId: string;
        manifest?: { manifestHash: string } | null;
        files: Array<{ path: string; content: string }>;
      }>('/api/admin/packager/protect', {
        method: 'POST',
        body: JSON.stringify({
          productId: productMode === 'existing' ? productId : undefined,
          newProduct:
            productMode === 'new'
              ? {
                  name: newName,
                  slug: newSlug,
                  version: newVersion,
                  category: newCategory,
                  description: parsed.metaInfo.description,
                }
              : undefined,
          clientId: generateLicense ? clientId : undefined,
          licenseType,
          maxServers,
          authorizedIp: authorizedIp.trim() || undefined,
          manualKey: manualKey.trim() || undefined,
          generateLicense,
          embedRuntime,
          obfuscate,
          registerManifest,
          autoGateServer,
          apiBaseUrl: apiOrigin,
          files: parsed.textFiles,
        }),
      });

      const outZip = new JSZip();
      const folder = outZip.folder(res.product.slug) || outZip;

      for (const tf of res.files) {
        folder.file(tf.path, tf.content);
      }
      for (const bf of parsed.binaryFiles) {
        folder.file(bf.path, bf.data);
      }

      const blob = await outZip.generateAsync({ type: 'blob' });
      const blobUrl = URL.createObjectURL(blob);
      const zipFilename = `${res.product.slug}-protected-v${newVersion}.zip`;

      // Trigger automatic browser download
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = zipFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();

      setResult({
        rawKey: res.rawKey,
        signingKeyId: res.signingKeyId,
        manifestHash: res.manifest?.manifestHash,
        zipBlobUrl: blobUrl,
        zipFilename,
        slug: res.product.slug,
      });
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : 'Error al proteger el recurso');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <div>
        <h1 className="text-xl font-bold text-white flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-cyan-400" />
          Protector Automático de Recursos MTA:SA
        </h1>
        <p className="text-xs text-slate-400">
          Sube la carpeta o ZIP de tu script, genera su KEY, inyecta la protección Ed25519, ofusca el código y descarga el recurso listo para usar.
        </p>
      </div>

      {/* Upload Dropzone */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <label className="rounded-2xl bg-[#0A1022]/90 border border-dashed border-blue-500/45 hover:border-cyan-400 p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
          <FileArchive className="w-8 h-8 text-blue-400 mb-2" />
          <div className="text-sm font-semibold text-white">Subir archivo .ZIP del script</div>
          <div className="text-xs text-slate-400 mt-1">
            Debe contener <code className="text-cyan-300">meta.xml</code> y tus archivos <code className="text-cyan-300">.lua</code>
          </div>
          <input
            type="file"
            accept=".zip"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleZipUpload(f);
            }}
          />
        </label>

        <label className="rounded-2xl bg-[#0A1022]/90 border border-dashed border-cyan-500/45 hover:border-cyan-300 p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
          <FolderUp className="w-8 h-8 text-cyan-400 mb-2" />
          <div className="text-sm font-semibold text-white">Seleccionar Carpeta del Script</div>
          <div className="text-xs text-slate-400 mt-1">
            Ej. selecciona directamente la carpeta <code className="text-cyan-300">vortex_anuncio</code>
          </div>
          <input
            type="file"
            className="hidden"
            webkitdirectory=""
            multiple
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                handleFolderSelect(e.target.files);
              }
            }}
          />
        </label>
      </div>

      {parseError && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          {parseError}
        </div>
      )}

      {result && (
        <div className="rounded-2xl bg-gradient-to-r from-emerald-950/70 to-cyan-950/70 border border-emerald-400/50 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                ¡Recurso Protegido y Descargado! ({result.zipFilename})
              </div>
              <div className="text-lg font-mono font-bold text-white mt-1">{result.rawKey}</div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                Producto: <span className="font-mono text-cyan-300">{result.slug}</span> • Key ID Ed25519:{' '}
                <span className="font-mono">{result.signingKeyId}</span>
              </div>
              {result.manifestHash && (
                <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                  Manifiesto SHA-256 registrado: {result.manifestHash}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(result.rawKey);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 px-3 py-2 text-xs font-medium text-emerald-200 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'KEY Copiada' : 'Copiar KEY'}
              </button>
              <a
                href={result.zipBlobUrl}
                download={result.zipFilename}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Download className="w-3.5 h-3.5" /> Descargar ZIP
              </a>
            </div>
          </div>
          <p className="text-[11px] text-slate-300">
            Solo descomprime el ZIP en <code className="text-cyan-300">mods/deathmatch/resources/</code> de tu servidor MTA y dale permiso{' '}
            <code className="text-cyan-300">function.fetchRemote</code> en <code className="text-cyan-300">acl.xml</code> al recurso.
          </p>
        </div>
      )}

      {/* Configuration Form once resource is parsed */}
      {parsed && (
        <form onSubmit={handleProtectAndDownload} className="grid grid-cols-1 lg:grid-cols-3 gap-5 text-xs">
          {/* Left: Detected Files */}
          <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800 p-5 space-y-3">
            <div className="text-sm font-semibold text-white flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-cyan-400" />
              Recurso Detectado
            </div>
            <div className="rounded-xl bg-[#060A18] border border-slate-800 p-3 space-y-1">
              <div className="text-white font-semibold">{parsed.metaInfo.name}</div>
              <div className="text-slate-400">Versión meta.xml: {parsed.metaInfo.version}</div>
              <div className="text-slate-400">
                Archivos: {parsed.textFiles.length} texto/Lua • {parsed.binaryFiles.length} assets binarios
              </div>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1">
              {parsed.metaInfo.scripts.map((s, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-lg bg-[#060A18] border border-slate-800/70 px-2.5 py-1.5"
                >
                  <span className="font-mono text-slate-200 truncate">{s.src}</span>
                  <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 text-[10px]">
                    {s.type}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Right 2 cols: Product, License & Security Options */}
          <div className="lg:col-span-2 rounded-2xl bg-[#0A1022]/90 border border-slate-800 p-5 space-y-5">
            {submitError && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-rose-200">
                {submitError}
              </div>
            )}

            {/* Product */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-white">1. Producto en Santa Security</div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setProductMode('new')}
                    className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                      productMode === 'new'
                        ? 'bg-blue-600/25 border-blue-500 text-white'
                        : 'bg-[#060A18] border-slate-800 text-slate-400'
                    }`}
                  >
                    Crear Nuevo
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductMode('existing')}
                    className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                      productMode === 'existing'
                        ? 'bg-blue-600/25 border-blue-500 text-white'
                        : 'bg-[#060A18] border-slate-800 text-slate-400'
                    }`}
                  >
                    Usar Existente
                  </button>
                </div>
              </div>

              {productMode === 'new' ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Nombre</label>
                    <input
                      type="text"
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Slug único</label>
                    <input
                      type="text"
                      required
                      value={newSlug}
                      onChange={(e) => setNewSlug(e.target.value.toLowerCase())}
                      className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Versión</label>
                    <input
                      type="text"
                      required
                      value={newVersion}
                      onChange={(e) => setNewVersion(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
                    />
                  </div>
                </div>
              ) : (
                <select
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.slug})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* License */}
            <div className="space-y-3 pt-3 border-t border-slate-800">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-white">2. Generación Automática de KEY</div>
                <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={generateLicense}
                    onChange={(e) => setGenerateLicense(e.target.checked)}
                  />
                  Crear e inyectar KEY nueva
                </label>
              </div>

              {generateLicense ? (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-slate-400 mb-1">Cliente</label>
                    <select
                      required
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
                    >
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.email})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Plan</label>
                    <select
                      value={licenseType}
                      onChange={(e) => setLicenseType(e.target.value as LicenseType)}
                      className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
                    >
                      <option value="TRIAL">TRIAL (3d)</option>
                      <option value="WEEKLY">WEEKLY (7d)</option>
                      <option value="MONTHLY">MONTHLY (30d)</option>
                      <option value="QUARTERLY">QUARTERLY (90d)</option>
                      <option value="PERMANENT">PERMANENT</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">IP (opcional)</label>
                    <input
                      type="text"
                      value={authorizedIp}
                      onChange={(e) => setAuthorizedIp(e.target.value)}
                      placeholder="Auto al activar"
                      className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-slate-400 mb-1">KEY manual o plantilla</label>
                  <input
                    type="text"
                    value={manualKey}
                    onChange={(e) => setManualKey(e.target.value.toUpperCase())}
                    placeholder="SANTA-XXXX-XXXX-XXXX"
                    className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
                  />
                </div>
              )}
            </div>

            {/* Security Toggles */}
            <div className="space-y-2.5 pt-3 border-t border-slate-800">
              <div className="text-sm font-semibold text-white">3. Protección y Ofuscación</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-300">
                <label className="flex items-center gap-2 rounded-xl bg-[#060A18] border border-slate-800 p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={embedRuntime}
                    onChange={(e) => setEmbedRuntime(e.target.checked)}
                  />
                  <span>Incrustar Santa Security dentro del ZIP (autónomo)</span>
                </label>
                <label className="flex items-center gap-2 rounded-xl bg-[#060A18] border border-slate-800 p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoGateServer}
                    onChange={(e) => setAutoGateServer(e.target.checked)}
                  />
                  <span>Bloquear funciones server hasta validar licencia</span>
                </label>
                <label className="flex items-center gap-2 rounded-xl bg-[#060A18] border border-slate-800 p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={obfuscate}
                    onChange={(e) => setObfuscate(e.target.checked)}
                  />
                  <span>Ofuscar scripts Lua (deja config editable)</span>
                </label>
                <label className="flex items-center gap-2 rounded-xl bg-[#060A18] border border-slate-800 p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={registerManifest}
                    onChange={(e) => setRegisterManifest(e.target.checked)}
                  />
                  <span>Firmar manifiesto SHA-256 anti-tampering</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 disabled:opacity-50 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-blue-600/25 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                {submitting ? 'Protegiendo y generando ZIP...' : 'Proteger, Generar KEY y Descargar ZIP'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
