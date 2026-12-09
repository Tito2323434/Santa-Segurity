import React, { useEffect, useState } from 'react';
import { Package, Plus, ShieldCheck, Edit3, FileCheck2 } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { Product, ProductStatus } from '../types/api';
import { Modal, StatusBadge, formatDateTime } from '../components/ui';

export function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [currentVersion, setCurrentVersion] = useState('1.0.0');
  const [category, setCategory] = useState('Script');
  const [status, setStatus] = useState<ProductStatus>('ACTIVE');
  const [compatibleStr, setCompatibleStr] = useState('santa_security');
  const [error, setError] = useState<string | null>(null);

  // Manifest Modal
  const [manifestProduct, setManifestProduct] = useState<Product | null>(null);
  const [manifestVersion, setManifestVersion] = useState('1.0.0');
  const [denyPolicy, setDenyPolicy] = useState<'STRICT' | 'WARN_ONLY'>('STRICT');
  const [filesJson, setFilesJson] = useState('{\n  "server.lua": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"\n}');
  const [manifestError, setManifestError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest<{ ok: boolean; products: Product[] }>('/api/admin/products');
      setProducts(res.products);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openCreate() {
    setEditing(null);
    setName('');
    setSlug('');
    setDescription('');
    setCurrentVersion('1.0.0');
    setCategory('Script');
    setStatus('ACTIVE');
    setCompatibleStr('santa_security');
    setError(null);
    setModalOpen(true);
  }

  function openEdit(p: Product) {
    setEditing(p);
    setName(p.name);
    setSlug(p.slug);
    setDescription(p.description || '');
    setCurrentVersion(p.currentVersion);
    setCategory(p.category);
    setStatus(p.status);
    setCompatibleStr((p.compatibleResources || []).join(', '));
    setError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const compatibleResources = compatibleStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      if (editing) {
        await apiRequest(`/api/admin/products/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name,
            slug,
            description,
            currentVersion,
            category,
            status,
            compatibleResources,
          }),
        });
      } else {
        await apiRequest('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify({
            name,
            slug,
            description,
            currentVersion,
            category,
            status,
            compatibleResources,
          }),
        });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al guardar producto');
    }
  }

  async function handleSaveManifest(e: React.FormEvent) {
    e.preventDefault();
    if (!manifestProduct) return;
    setManifestError(null);
    try {
      const parsedFiles = JSON.parse(filesJson) as Record<string, string>;
      await apiRequest(`/api/admin/products/${manifestProduct.id}/manifests`, {
        method: 'POST',
        body: JSON.stringify({
          version: manifestVersion,
          files: parsedFiles,
          denyPolicy,
        }),
      });
      setManifestProduct(null);
      await load();
    } catch (err) {
      setManifestError(
        err instanceof SyntaxError
          ? 'JSON inválido para el mapa de archivos SHA-256'
          : err instanceof ApiError
            ? err.message
            : 'Error al registrar manifiesto'
      );
    }
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Productos y Manifiestos de Integridad</h1>
          <p className="text-xs text-slate-400">
            Registro de recursos MTA:SA comerciales, versiones y manifiestos SHA-256 firmados con Ed25519
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Nuevo Producto
        </button>
      </div>

      {loading && products.length === 0 ? (
        <div className="text-xs text-slate-400 py-10 text-center">Cargando productos...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {products.map((p) => {
            const activeManifest = p.manifests?.[0];
            return (
              <div
                key={p.id}
                className="rounded-2xl bg-[#0A1022]/90 border border-slate-800 hover:border-blue-500/40 p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
                        <Package className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-white">{p.name}</h3>
                        <span className="text-[11px] font-mono text-cyan-400">{p.slug}</span>
                      </div>
                    </div>
                    <StatusBadge status={p.status} />
                  </div>

                  {p.description && (
                    <p className="text-xs text-slate-400 mt-3 line-clamp-2">{p.description}</p>
                  )}

                  <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl bg-[#060A18] border border-slate-800/80 p-2.5">
                      <div className="text-[11px] text-slate-500">Versión / Categoría</div>
                      <div className="text-slate-200 font-medium mt-0.5">
                        v{p.currentVersion} • {p.category}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#060A18] border border-slate-800/80 p-2.5">
                      <div className="text-[11px] text-slate-500">Licencias / Activas</div>
                      <div className="text-slate-200 font-medium mt-0.5">
                        {p._count?.licenses ?? 0} lic. • {p._count?.activations ?? 0} srv.
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl bg-[#060A18] border border-slate-800/80 p-2.5 text-[11px]">
                    <div className="flex items-center justify-between text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                        Manifiesto de Integridad
                      </span>
                      {activeManifest ? (
                        <span className="text-emerald-300 font-mono">v{activeManifest.version}</span>
                      ) : (
                        <span className="text-slate-500">Sin registrar</span>
                      )}
                    </div>
                    {activeManifest && (
                      <div className="text-[10px] font-mono text-slate-500 truncate mt-1">
                        SHA-256: {activeManifest.manifestHash}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F1733] border border-slate-700 text-xs text-slate-200 hover:border-blue-500/40 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManifestProduct(p);
                      setManifestVersion(p.currentVersion);
                      setManifestError(null);
                      if (activeManifest?.files) {
                        setFilesJson(JSON.stringify(activeManifest.files, null, 2));
                        setDenyPolicy(activeManifest.denyPolicy);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-xs text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" /> Manifiesto
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Product Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Editar ${editing.name}` : 'Registrar Producto'}
      >
        <form onSubmit={handleSave} className="space-y-3.5 text-xs">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-rose-200">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Nombre</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Identificador único (slug)</label>
              <input
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                placeholder="loading_screen"
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Versión</label>
              <input
                type="text"
                required
                value={currentVersion}
                onChange={(e) => setCurrentVersion(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Categoría</label>
              <input
                type="text"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Estado</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProductStatus)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
                <option value="DEPRECATED">DEPRECATED</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Recursos compatibles (separados por coma)</label>
            <input
              type="text"
              value={compatibleStr}
              onChange={(e) => setCompatibleStr(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Descripción</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-semibold cursor-pointer"
            >
              Guardar Producto
            </button>
          </div>
        </form>
      </Modal>

      {/* Integrity Manifest Modal */}
      <Modal
        open={Boolean(manifestProduct)}
        onClose={() => setManifestProduct(null)}
        title={manifestProduct ? `Manifiesto SHA-256: ${manifestProduct.name}` : ''}
        subtitle="Se firmará automáticamente con la clave Ed25519 activa del backend"
      >
        <form onSubmit={handleSaveManifest} className="space-y-3.5 text-xs">
          {manifestError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-rose-200">
              {manifestError}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Versión del recurso</label>
              <input
                type="text"
                required
                value={manifestVersion}
                onChange={(e) => setManifestVersion(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Política ante manipulación</label>
              <select
                value={denyPolicy}
                onChange={(e) => setDenyPolicy(e.target.value as 'STRICT' | 'WARN_ONLY')}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              >
                <option value="STRICT">STRICT (Bloquear recurso)</option>
                <option value="WARN_ONLY">WARN_ONLY (Solo alertar)</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Mapa JSON de archivos y SHA-256 (64 hex)</label>
            <textarea
              rows={7}
              required
              value={filesJson}
              onChange={(e) => setFilesJson(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-cyan-200 font-mono text-[11px]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setManifestProduct(null)}
              className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-semibold cursor-pointer"
            >
              Firmar y Publicar Manifiesto
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
