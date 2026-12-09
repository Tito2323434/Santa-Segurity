import React, { useEffect, useState } from 'react';
import { Store, Plus, Copy, Check, RefreshCw } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { CodexOrder, LicenseType, Product } from '../types/api';
import { Modal, StatusBadge, formatDateTime } from '../components/ui';

export function CodexMarketPage() {
  const [orders, setOrders] = useState<CodexOrder[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [externalOrderId, setExternalOrderId] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [productSlug, setProductSlug] = useState('');
  const [licenseType, setLicenseType] = useState<LicenseType>('MONTHLY');
  const [amountUsd, setAmountUsd] = useState('25.00');
  const [authorizedIp, setAuthorizedIp] = useState('');
  const [provisionedKey, setProvisionedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const [ordRes, prodRes] = await Promise.all([
        apiRequest<{ ok: boolean; configured: boolean; orders: CodexOrder[] }>(
          '/api/admin/codex-market/orders'
        ),
        apiRequest<{ ok: boolean; products: Product[] }>('/api/admin/products'),
      ]);
      setOrders(ordRes.orders);
      setConfigured(ordRes.configured);
      setProducts(prodRes.products);
      if (!productSlug && prodRes.products[0]) setProductSlug(prodRes.products[0].slug);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleProvision(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<{ ok: boolean; rawKey?: string | null }>(
        '/api/admin/codex-market/orders',
        {
          method: 'POST',
          body: JSON.stringify({
            externalOrderId,
            buyerEmail,
            buyerName,
            productSlug,
            licenseType,
            amountCents: Math.round(Number(amountUsd) * 100),
            currency: 'USD',
            authorizedIp: authorizedIp.trim() || undefined,
          }),
        }
      );
      if (res.rawKey) setProvisionedKey(res.rawKey);
      setModalOpen(false);
      setExternalOrderId('');
      setBuyerEmail('');
      setBuyerName('');
      setAuthorizedIp('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al aprovisionar pedido');
    }
  }

  async function handleStatus(orderId: string, status: CodexOrder['status']) {
    await apiRequest(`/api/admin/codex-market/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await load();
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Integración CODEX MARKET</h1>
          <p className="text-xs text-slate-400">
            Capa independiente de aprovisionamiento automático de licencias para pedidos de la tienda
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A1022] border border-slate-800 px-3 py-2 text-xs text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Aprovisionar Pedido
          </button>
        </div>
      </div>

      {/* Integration Status Card */}
      <div className="rounded-2xl bg-[#0A1022]/90 border border-blue-500/25 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">
              Endpoint Webhook: <code className="text-cyan-300 font-mono text-xs">POST /api/integrations/codex-market/webhook</code>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {configured
                ? 'Credenciales de webhook configuradas en .env (HMAC-SHA256 activo).'
                : 'En espera de credenciales CODEX_MARKET_WEBHOOK_SECRET / CODEX_MARKET_API_URL en .env para entrega externa.'}
            </p>
          </div>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-xs font-semibold border ${
            configured
              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
              : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
          }`}
        >
          {configured ? 'Webhook Configurado' : 'Modo Local Preparado'}
        </span>
      </div>

      {provisionedKey && (
        <div className="rounded-2xl bg-cyan-950/70 border border-cyan-400/50 p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-cyan-300">KEY generada para el pedido</div>
            <div className="text-base font-mono font-bold text-white">{provisionedKey}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(provisionedKey);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/20 text-cyan-200 text-xs cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copiada' : 'Copiar'}
          </button>
        </div>
      )}

      <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/80 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-[#070B19]">
            <tr>
              <th className="px-4 py-3 font-medium">Pedido</th>
              <th className="px-4 py-3 font-medium">Comprador</th>
              <th className="px-4 py-3 font-medium">Producto / Plan</th>
              <th className="px-4 py-3 font-medium">Licencia Asociada</th>
              <th className="px-4 py-3 font-medium">Importe</th>
              <th className="px-4 py-3 font-medium">Estado Pedido</th>
              <th className="px-4 py-3 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {orders.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No hay pedidos registrados desde CODEX MARKET.
                </td>
              </tr>
            ) : (
              orders.map((o) => (
                <tr key={o.id}>
                  <td className="px-4 py-3 font-mono text-white">
                    {o.externalOrderId}
                    <div className="text-[10px] text-slate-500">{formatDateTime(o.createdAt)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-slate-200">{o.client.name}</div>
                    <div className="text-[11px] text-slate-400">{o.buyerEmail}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-200">
                    {o.product.name} ({o.licenseType})
                  </td>
                  <td className="px-4 py-3">
                    {o.license ? (
                      <div className="space-y-1">
                        <div className="font-mono text-cyan-300">{o.license.keyMasked}</div>
                        <StatusBadge status={o.license.status} expiresAt={o.license.expiresAt} />
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-3 font-semibold text-white">
                    ${(o.amountCents / 100).toFixed(2)} {o.currency}
                  </td>
                  <td className="px-4 py-3 text-slate-200 font-semibold">{o.status}</td>
                  <td className="px-4 py-3 text-right">
                    {o.status === 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() => handleStatus(o.id, 'REFUNDED')}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                      >
                        Reembolsar (Suspender KEY)
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Registrar y Aprovisionar Pedido"
        subtitle="Crea el cliente si es nuevo, registra el pedido y genera la KEY vinculada"
      >
        <form onSubmit={handleProvision} className="space-y-3.5 text-xs">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-rose-200">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">ID Externo del Pedido</label>
              <input
                type="text"
                required
                value={externalOrderId}
                onChange={(e) => setExternalOrderId(e.target.value)}
                placeholder="CM-2026-0001"
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Producto</label>
              <select
                required
                value={productSlug}
                onChange={(e) => setProductSlug(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.slug}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Nombre del comprador</label>
              <input
                type="text"
                required
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Email del comprador</label>
              <input
                type="email"
                required
                value={buyerEmail}
                onChange={(e) => setBuyerEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Plan</label>
              <select
                value={licenseType}
                onChange={(e) => setLicenseType(e.target.value as LicenseType)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              >
                <option value="TRIAL">TRIAL</option>
                <option value="WEEKLY">WEEKLY</option>
                <option value="MONTHLY">MONTHLY</option>
                <option value="QUARTERLY">QUARTERLY</option>
                <option value="PERMANENT">PERMANENT</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Importe (USD)</label>
              <input
                type="number"
                step="0.01"
                value={amountUsd}
                onChange={(e) => setAmountUsd(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">IP (opcional)</label>
              <input
                type="text"
                value={authorizedIp}
                onChange={(e) => setAuthorizedIp(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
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
              Aprovisionar y Generar KEY
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
