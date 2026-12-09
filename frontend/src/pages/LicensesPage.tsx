import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  LayoutGrid,
  List,
  KeyRound,
  User,
  Calendar,
  Globe,
  Pause,
  Play,
  Ban,
  RefreshCw,
  Eye,
  Copy,
  Check,
  Trash2,
  ShieldAlert,
  Server,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { Client, License, LicenseType, Product } from '../types/api';
import { KpiCard, Modal, StatusBadge, formatDate, formatDateTime, isExpiringSoon } from '../components/ui';

const FILTER_PILLS = [
  { id: 'ALL', label: 'Todas' },
  { id: 'ACTIVE', label: 'Activas' },
  { id: 'EXPIRING_SOON', label: 'Por vencer' },
  { id: 'PENDING', label: 'Pendientes' },
  { id: 'SUSPENDED', label: 'Suspendidas' },
  { id: 'EXPIRED', label: 'Vencidas' },
  { id: 'REVOKED', label: 'Revocadas' },
];

export function LicensesPage() {
  const [licenses, setLicenses] = useState<License[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [keyMode, setKeyMode] = useState<'auto' | 'manual'>('auto');
  const [manualKey, setManualKey] = useState('');
  const [productId, setProductId] = useState('');
  const [clientId, setClientId] = useState('');
  const [licenseType, setLicenseType] = useState<LicenseType>('MONTHLY');
  const [maxServers, setMaxServers] = useState(1);
  const [authorizedIp, setAuthorizedIp] = useState('');
  const [customExpiresAt, setCustomExpiresAt] = useState('');
  const [notes, setNotes] = useState('');
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Detail Modal
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailLicense, setDetailLicense] = useState<License | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'ips' | 'history' | 'activations'>('overview');
  const [newIp, setNewIp] = useState('');
  const [newIpLabel, setNewIpLabel] = useState('');
  const [replaceExistingIp, setReplaceExistingIp] = useState(false);
  const [ipReason, setIpReason] = useState('');
  const [renewType, setRenewType] = useState<LicenseType>('MONTHLY');
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    try {
      const [licRes, prodRes, cliRes] = await Promise.all([
        apiRequest<{ ok: boolean; licenses: License[] }>('/api/admin/licenses'),
        apiRequest<{ ok: boolean; products: Product[] }>('/api/admin/products'),
        apiRequest<{ ok: boolean; clients: Client[] }>('/api/admin/clients'),
      ]);
      setLicenses(licRes.licenses);
      setProducts(prodRes.products);
      setClients(cliRes.clients);
      if (!productId && prodRes.products[0]) setProductId(prodRes.products[0].id);
      if (!clientId && cliRes.clients[0]) setClientId(cliRes.clients[0].id);
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(id: string) {
    const res = await apiRequest<{ ok: boolean; license: License }>(`/api/admin/licenses/${id}`);
    setDetailLicense(res.license);
    setRenewType(res.license.type);
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    } else {
      setDetailLicense(null);
    }
  }, [selectedId]);

  const counts = useMemo(() => {
    let active = 0;
    let soon = 0;
    let expired = 0;
    for (const l of licenses) {
      const isExp =
        l.status === 'EXPIRED' ||
        (l.status === 'ACTIVE' && l.expiresAt && new Date(l.expiresAt).getTime() <= Date.now());
      if (isExp) expired++;
      else if (l.status === 'ACTIVE' && isExpiringSoon(l.expiresAt)) soon++;
      if (l.status === 'ACTIVE' && !isExp) active++;
    }
    return { total: licenses.length, active, soon, expired };
  }, [licenses]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return licenses.filter((l) => {
      const isExp =
        l.status === 'EXPIRED' ||
        (l.status === 'ACTIVE' && l.expiresAt && new Date(l.expiresAt).getTime() <= Date.now());
      if (filterStatus === 'EXPIRING_SOON') {
        if (!(l.status === 'ACTIVE' && !isExp && isExpiringSoon(l.expiresAt))) return false;
      } else if (filterStatus === 'EXPIRED') {
        if (!isExp) return false;
      } else if (filterStatus === 'ACTIVE') {
        if (!(l.status === 'ACTIVE' && !isExp)) return false;
      } else if (filterStatus !== 'ALL') {
        if (l.status !== filterStatus) return false;
      }

      if (!q) return true;
      return (
        l.keyMasked.toLowerCase().includes(q) ||
        l.product.name.toLowerCase().includes(q) ||
        l.product.slug.toLowerCase().includes(q) ||
        l.client.name.toLowerCase().includes(q) ||
        l.client.email.toLowerCase().includes(q) ||
        l.authorizedIps.some((ip) => ip.ipAddress.includes(q))
      );
    });
  }, [licenses, filterStatus, search]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    try {
      const res = await apiRequest<{ ok: boolean; license: License; rawKey: string }>(
        '/api/admin/licenses',
        {
          method: 'POST',
          body: JSON.stringify({
            manualKey: keyMode === 'manual' ? manualKey : undefined,
            productId,
            clientId,
            type: licenseType,
            maxServers,
            authorizedIp: authorizedIp.trim() || undefined,
            expiresAt:
              licenseType === 'PERMANENT'
                ? null
                : customExpiresAt
                  ? new Date(customExpiresAt).toISOString()
                  : undefined,
            notes: notes.trim() || undefined,
          }),
        }
      );
      setCreatedRawKey(res.rawKey);
      setCreateOpen(false);
      setManualKey('');
      setAuthorizedIp('');
      setNotes('');
      await loadAll();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'No se pudo crear la licencia');
    }
  }

  async function runLicenseAction(
    id: string,
    action: 'suspend' | 'reactivate' | 'revoke' | 'renew',
    body?: Record<string, unknown>
  ) {
    setActionMsg(null);
    try {
      await apiRequest(`/api/admin/licenses/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify(body ?? {}),
      });
      await loadAll();
      if (selectedId === id) {
        await loadDetail(id);
      }
      setActionMsg(`Acción "${action}" ejecutada correctamente.`);
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'Error al ejecutar acción');
    }
  }

  async function handleAddIp(e: React.FormEvent) {
    e.preventDefault();
    if (!detailLicense) return;
    setActionMsg(null);
    try {
      await apiRequest(`/api/admin/licenses/${detailLicense.id}/ips`, {
        method: 'POST',
        body: JSON.stringify({
          ipAddress: newIp.trim(),
          label: newIpLabel.trim() || undefined,
          replaceExisting: replaceExistingIp,
          reason: ipReason.trim() || undefined,
        }),
      });
      setNewIp('');
      setNewIpLabel('');
      setIpReason('');
      await loadAll();
      await loadDetail(detailLicense.id);
      setActionMsg('IP autorizada actualizada con registro de auditoría.');
    } catch (err) {
      setActionMsg(err instanceof ApiError ? err.message : 'Error al actualizar IP');
    }
  }

  async function handleRemoveIp(ipId: string) {
    if (!detailLicense) return;
    await apiRequest(`/api/admin/licenses/${detailLicense.id}/ips/${ipId}`, {
      method: 'DELETE',
    });
    await loadAll();
    await loadDetail(detailLicense.id);
  }

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Gestión de Licencias</h1>
          <p className="text-xs text-slate-400">
            Claves únicas SANTA-XXXX-XXXX-XXXX protegidas con Argon2id y vinculación de IP
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-blue-600/25 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Nueva Licencia
        </button>
      </div>

      {/* One-time Raw Key Banner */}
      {createdRawKey && (
        <div className="rounded-2xl bg-gradient-to-r from-blue-950/90 to-cyan-950/80 border border-cyan-400/50 p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-cyan-300 uppercase tracking-wider">
              Clave generada (Guárdala ahora — no se volverá a mostrar en texto plano)
            </div>
            <div className="text-lg font-mono font-bold text-white mt-1">{createdRawKey}</div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(createdRawKey);
                setCopiedKey(true);
                setTimeout(() => setCopiedKey(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/20 border border-cyan-400/40 px-3 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/30 cursor-pointer"
            >
              {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey ? 'Copiada' : 'Copiar KEY'}
            </button>
            <button
              type="button"
              onClick={() => setCreatedRawKey(null)}
              className="rounded-xl bg-slate-800/80 px-3 py-2 text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* Summary KPI Bar inspired by reference image */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard label="Vencidas" value={counts.expired} icon={ShieldAlert} accent="rose" onClick={() => setFilterStatus('EXPIRED')} />
        <KpiCard label="Por vencer" value={counts.soon} icon={Calendar} accent="amber" onClick={() => setFilterStatus('EXPIRING_SOON')} />
        <KpiCard label="Activas" value={counts.active} icon={KeyRound} accent="emerald" onClick={() => setFilterStatus('ACTIVE')} />
        <KpiCard label="Total" value={counts.total} icon={Server} accent="blue" onClick={() => setFilterStatus('ALL')} />
      </div>

      {/* Filter Pills + Search + Grid/List Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_PILLS.map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilterStatus(pill.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                filterStatus === pill.id
                  ? 'bg-blue-600/25 text-cyan-200 border border-blue-400/50 shadow-[0_0_14px_-4px_rgba(59,130,246,0.6)]'
                  : 'bg-[#0A1022] text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar KEY, cliente, producto, IP..."
              className="pl-8 pr-3 py-1.5 rounded-xl bg-[#0A1022] border border-slate-800 focus:border-blue-500 focus:outline-none text-xs text-white w-56 sm:w-64"
            />
          </div>
          <div className="flex rounded-xl bg-[#0A1022] border border-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'grid' ? 'bg-blue-600/30 text-cyan-300' : 'text-slate-400'}`}
              title="Vista tarjetas"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'list' ? 'bg-blue-600/30 text-cyan-300' : 'text-slate-400'}`}
              title="Vista tabla"
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Cards or Table */}
      {loading && licenses.length === 0 ? (
        <div className="text-center py-12 text-xs text-slate-400">Cargando licencias...</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#0A1022]/80 border border-slate-800/80 py-14 text-center text-sm text-slate-400">
          No hay licencias que coincidan con el filtro seleccionado.
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((lic) => (
            <div
              key={lic.id}
              className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/90 hover:border-blue-500/45 p-5 flex flex-col justify-between transition-all shadow-lg shadow-black/30"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white leading-snug">{lic.product.name}</h3>
                    <div className="text-[11px] font-mono text-cyan-400/90 mt-0.5">{lic.product.slug}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/25 text-[10px] font-semibold text-blue-300">
                    {lic.type}
                  </span>
                </div>

                <div className="mt-4 space-y-2 text-xs">
                  <div className="flex items-center gap-2 text-slate-300">
                    <User className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    <span className="truncate">{lic.client.name}</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-300 font-mono">
                    <KeyRound className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="truncate">{lic.keyMasked}</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-300 font-mono">
                    <Globe className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="truncate">
                      {lic.authorizedIps.length > 0
                        ? lic.authorizedIps.map((i) => i.ipAddress).join(', ')
                        : 'Pendiente de vinculación IP'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
                    <span>Creada: {formatDate(lic.createdAt)}</span>
                    <span>Expira: <strong className="text-slate-200">{formatDate(lic.expiresAt)}</strong></span>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
                <StatusBadge status={lic.status} expiresAt={lic.expiresAt} />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDetailTab('overview');
                      setSelectedId(lic.id);
                    }}
                    title="Gestionar / Detalles"
                    className="p-2 rounded-xl bg-[#0F1733] hover:bg-blue-600/25 border border-slate-700/70 hover:border-blue-500/40 text-slate-200 transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  {lic.status === 'ACTIVE' ? (
                    <button
                      type="button"
                      onClick={() => runLicenseAction(lic.id, 'suspend')}
                      title="Suspender"
                      className="p-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 transition-colors cursor-pointer"
                    >
                      <Pause className="w-3.5 h-3.5" />
                    </button>
                  ) : lic.status === 'SUSPENDED' ? (
                    <button
                      type="button"
                      onClick={() => runLicenseAction(lic.id, 'reactivate')}
                      title="Reactivar"
                      className="p-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 transition-colors cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                  {lic.status !== 'REVOKED' && (
                    <button
                      type="button"
                      onClick={() => runLicenseAction(lic.id, 'revoke')}
                      title="Revocar"
                      className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 transition-colors cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/80 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400 bg-[#070B19]">
              <tr>
                <th className="px-4 py-3 font-medium">KEY</th>
                <th className="px-4 py-3 font-medium">Producto</th>
                <th className="px-4 py-3 font-medium">Cliente</th>
                <th className="px-4 py-3 font-medium">IP Autorizada</th>
                <th className="px-4 py-3 font-medium">Tipo</th>
                <th className="px-4 py-3 font-medium">Expira</th>
                <th className="px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3 font-medium text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filtered.map((lic) => (
                <tr key={lic.id} className="hover:bg-blue-950/20">
                  <td className="px-4 py-3 font-mono text-cyan-300">{lic.keyMasked}</td>
                  <td className="px-4 py-3 text-white font-medium">{lic.product.name}</td>
                  <td className="px-4 py-3 text-slate-300">{lic.client.name}</td>
                  <td className="px-4 py-3 font-mono text-slate-300">
                    {lic.authorizedIps[0]?.ipAddress || 'Auto al activar'}
                  </td>
                  <td className="px-4 py-3 text-blue-300">{lic.type}</td>
                  <td className="px-4 py-3 text-slate-300">{formatDate(lic.expiresAt)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={lic.status} expiresAt={lic.expiresAt} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedId(lic.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600/20 border border-blue-500/30 px-2.5 py-1 text-xs text-blue-200 hover:bg-blue-600/35 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" /> Gestionar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create License Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Crear Nueva Licencia"
        subtitle="Generación automática o manual con hash Argon2id"
      >
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          {formError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-rose-200">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setKeyMode('auto')}
              className={`py-2 rounded-xl border font-medium cursor-pointer ${
                keyMode === 'auto'
                  ? 'bg-blue-600/25 border-blue-500 text-white'
                  : 'bg-[#060A18] border-slate-800 text-slate-400'
              }`}
            >
              KEY Automática
            </button>
            <button
              type="button"
              onClick={() => setKeyMode('manual')}
              className={`py-2 rounded-xl border font-medium cursor-pointer ${
                keyMode === 'manual'
                  ? 'bg-blue-600/25 border-blue-500 text-white'
                  : 'bg-[#060A18] border-slate-800 text-slate-400'
              }`}
            >
              KEY Manual
            </button>
          </div>

          {keyMode === 'manual' && (
            <div>
              <label className="block text-slate-300 mb-1">KEY personalizada</label>
              <input
                type="text"
                required
                value={manualKey}
                onChange={(e) => setManualKey(e.target.value.toUpperCase())}
                placeholder="SANTA-XXXX-XXXX-XXXX"
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Producto</label>
              <select
                required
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
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Cliente</label>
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Tipo / Plan</label>
              <select
                value={licenseType}
                onChange={(e) => setLicenseType(e.target.value as LicenseType)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              >
                <option value="TRIAL">Trial (3 días)</option>
                <option value="WEEKLY">Semanal (7 días)</option>
                <option value="MONTHLY">Mensual (30 días)</option>
                <option value="QUARTERLY">Trimestral (90 días)</option>
                <option value="PERMANENT">Permanente</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Máx. Servidores</label>
              <input
                type="number"
                min={1}
                max={100}
                value={maxServers}
                onChange={(e) => setMaxServers(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">IP autorizada inicial (opcional)</label>
              <input
                type="text"
                value={authorizedIp}
                onChange={(e) => setAuthorizedIp(e.target.value)}
                placeholder="Dejar vacío para auto-vincular"
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
              />
            </div>
            {licenseType !== 'PERMANENT' && (
              <div>
                <label className="block text-slate-300 mb-1">Vencimiento manual (opcional)</label>
                <input
                  type="datetime-local"
                  value={customExpiresAt}
                  onChange={(e) => setCustomExpiresAt(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-slate-300 mb-1">Notas internas</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-semibold cursor-pointer"
            >
              Crear Licencia
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail / Manage License Modal */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        title={detailLicense ? `Licencia ${detailLicense.keyMasked}` : 'Cargando...'}
        subtitle={
          detailLicense
            ? `${detailLicense.product.name} • Cliente: ${detailLicense.client.name}`
            : undefined
        }
        maxWidth="max-w-3xl"
      >
        {detailLicense && (
          <div className="space-y-5 text-xs">
            {actionMsg && (
              <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/35 px-3 py-2 text-cyan-200">
                {actionMsg}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <StatusBadge status={detailLicense.status} expiresAt={detailLicense.expiresAt} />
                <span className="px-2.5 py-1 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-300 font-medium">
                  {detailLicense.type}
                </span>
                <span className="text-slate-400">Expira: {formatDate(detailLicense.expiresAt)}</span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(['overview', 'ips', 'history', 'activations'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDetailTab(t)}
                    className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                      detailTab === t
                        ? 'bg-blue-600/30 text-cyan-200 border border-blue-500/40'
                        : 'bg-[#060A18] text-slate-400 hover:text-white'
                    }`}
                  >
                    {t === 'overview'
                      ? 'Control'
                      : t === 'ips'
                        ? `IPs (${detailLicense.authorizedIps.length})`
                        : t === 'history'
                          ? `Historial (${detailLicense.history?.length ?? 0})`
                          : `Activaciones (${detailLicense.activations?.length ?? 0})`}
                  </button>
                ))}
              </div>
            </div>

            {detailTab === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-[#060A18] border border-slate-800 p-3">
                    <div className="text-slate-400">Producto</div>
                    <div className="text-white font-semibold mt-0.5">{detailLicense.product.name}</div>
                  </div>
                  <div className="rounded-xl bg-[#060A18] border border-slate-800 p-3">
                    <div className="text-slate-400">Cliente</div>
                    <div className="text-white font-semibold mt-0.5">{detailLicense.client.name}</div>
                  </div>
                  <div className="rounded-xl bg-[#060A18] border border-slate-800 p-3">
                    <div className="text-slate-400">Máx. Servidores</div>
                    <div className="text-white font-semibold mt-0.5">{detailLicense.maxServers}</div>
                  </div>
                  <div className="rounded-xl bg-[#060A18] border border-slate-800 p-3">
                    <div className="text-slate-400">Creada</div>
                    <div className="text-white font-semibold mt-0.5">{formatDate(detailLicense.createdAt)}</div>
                  </div>
                </div>

                {/* Lifecycle Actions */}
                <div className="rounded-xl bg-[#060A18] border border-slate-800 p-4 space-y-3">
                  <div className="font-semibold text-white">Acciones de Ciclo de Vida</div>
                  <div className="flex flex-wrap items-center gap-2">
                    {detailLicense.status !== 'SUSPENDED' && detailLicense.status !== 'REVOKED' && (
                      <button
                        type="button"
                        onClick={() => runLicenseAction(detailLicense.id, 'suspend')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                      >
                        <Pause className="w-3.5 h-3.5" /> Suspender
                      </button>
                    )}
                    {(detailLicense.status === 'SUSPENDED' || detailLicense.status === 'PENDING') && (
                      <button
                        type="button"
                        onClick={() => runLicenseAction(detailLicense.id, 'reactivate')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" /> Reactivar
                      </button>
                    )}
                    {detailLicense.status !== 'REVOKED' && (
                      <button
                        type="button"
                        onClick={() => runLicenseAction(detailLicense.id, 'revoke')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" /> Revocar Permanentemente
                      </button>
                    )}
                  </div>

                  {detailLicense.status !== 'REVOKED' && (
                    <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center gap-2">
                      <select
                        value={renewType}
                        onChange={(e) => setRenewType(e.target.value as LicenseType)}
                        className="px-3 py-2 rounded-xl bg-[#0A1022] border border-slate-700 text-white"
                      >
                        <option value="TRIAL">Renovar Trial (+3d)</option>
                        <option value="WEEKLY">Renovar Semanal (+7d)</option>
                        <option value="MONTHLY">Renovar Mensual (+1m)</option>
                        <option value="QUARTERLY">Renovar Trimestral (+3m)</option>
                        <option value="PERMANENT">Convertir a Permanente</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          runLicenseAction(detailLicense.id, 'renew', { type: renewType })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600/25 border border-blue-500/40 text-blue-200 hover:bg-blue-600/40 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Aplicar Renovación
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {detailTab === 'ips' && (
              <div className="space-y-4">
                <form onSubmit={handleAddIp} className="rounded-xl bg-[#060A18] border border-slate-800 p-4 space-y-3">
                  <div className="font-semibold text-white">Vincular o Cambiar IP Autorizada</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      value={newIp}
                      onChange={(e) => setNewIp(e.target.value)}
                      placeholder="IP pública MTA (ej. 190.12.34.56)"
                      className="px-3 py-2 rounded-xl bg-[#0A1022] border border-slate-700 text-white font-mono"
                    />
                    <input
                      type="text"
                      value={newIpLabel}
                      onChange={(e) => setNewIpLabel(e.target.value)}
                      placeholder="Etiqueta (ej. Servidor Principal)"
                      className="px-3 py-2 rounded-xl bg-[#0A1022] border border-slate-700 text-white"
                    />
                    <input
                      type="text"
                      value={ipReason}
                      onChange={(e) => setIpReason(e.target.value)}
                      placeholder="Motivo del cambio (auditoría)"
                      className="px-3 py-2 rounded-xl bg-[#0A1022] border border-slate-700 text-white"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={replaceExistingIp}
                        onChange={(e) => setReplaceExistingIp(e.target.checked)}
                        className="rounded border-slate-700"
                      />
                      Reemplazar IPs activas anteriores
                    </label>
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-xl bg-blue-600 text-white font-semibold hover:bg-blue-500 cursor-pointer"
                    >
                      Guardar IP Autorizada
                    </button>
                  </div>
                </form>

                <div className="space-y-2">
                  {detailLicense.authorizedIps.map((ip) => (
                    <div
                      key={ip.id}
                      className="flex items-center justify-between rounded-xl bg-[#060A18] border border-slate-800 px-3.5 py-2.5"
                    >
                      <div>
                        <div className="font-mono text-white font-semibold">
                          {ip.ipAddress}{' '}
                          {ip.isPrimary && (
                            <span className="ml-2 text-[10px] px-2 py-0.5 rounded bg-blue-500/20 text-blue-300">
                              Principal
                            </span>
                          )}
                          {!ip.isActive && (
                            <span className="ml-2 text-[10px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">
                              Revocada
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {ip.label || 'Sin etiqueta'} • {formatDateTime(ip.createdAt)}
                        </div>
                      </div>
                      {ip.isActive && (
                        <button
                          type="button"
                          onClick={() => handleRemoveIp(ip.id)}
                          className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                          title="Desautorizar IP"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailTab === 'history' && (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {(detailLicense.history ?? []).map((h) => (
                  <div
                    key={h.id}
                    className="rounded-xl bg-[#060A18] border border-slate-800 px-3.5 py-2.5 flex items-start justify-between gap-3"
                  >
                    <div>
                      <span className="font-semibold text-cyan-300">{h.action}</span>
                      {h.reason && <p className="text-slate-300 mt-0.5">{h.reason}</p>}
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Por: {h.performedByAdmin?.username || 'Sistema'} • IP: {h.performedByIp || '—'}
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-500 shrink-0">{formatDateTime(h.createdAt)}</span>
                  </div>
                ))}
              </div>
            )}

            {detailTab === 'activations' && (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {(detailLicense.activations ?? []).length === 0 ? (
                  <p className="text-slate-500 text-center py-6">Sin activaciones registradas.</p>
                ) : (
                  (detailLicense.activations ?? []).map((act) => (
                    <div
                      key={act.id}
                      className="rounded-xl bg-[#060A18] border border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-mono text-white font-semibold">
                          {act.ipAddress} {act.serverName ? `— ${act.serverName}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Primera activación: {formatDateTime(act.firstActivatedAt)} • Último heartbeat:{' '}
                          {formatDateTime(act.lastHeartbeatAt)}
                        </div>
                      </div>
                      <StatusBadge status={act.status} />
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
