import React, { useEffect, useState } from 'react';
import { Users, Plus, Search, Eye, Pause, Play, Edit3 } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { Client, CodexOrder, License, LicenseHistoryEntry } from '../types/api';
import { Modal, StatusBadge, formatDate, formatDateTime } from '../components/ui';

interface ClientDetailResponse {
  client: Client & {
    licenses: License[];
    orders: CodexOrder[];
  };
  activity: LicenseHistoryEntry[];
}

export function ClientsPage() {
  const [clients, setClients] = useState<Client[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [discordTag, setDiscordTag] = useState('');
  const [company, setCompany] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [detail, setDetail] = useState<ClientDetailResponse | null>(null);

  async function load() {
    setLoading(true);
    try {
      const q = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await apiRequest<{ ok: boolean; clients: Client[] }>(`/api/admin/clients${q}`);
      setClients(res.clients);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function openDetail(id: string) {
    const res = await apiRequest<{ ok: boolean } & ClientDetailResponse>(`/api/admin/clients/${id}`);
    setDetail(res);
  }

  function openCreate() {
    setEditing(null);
    setName('');
    setEmail('');
    setDiscordTag('');
    setCompany('');
    setNotes('');
    setError(null);
    setFormOpen(true);
  }

  function openEdit(c: Client) {
    setEditing(c);
    setName(c.name);
    setEmail(c.email);
    setDiscordTag(c.discordTag || '');
    setCompany(c.company || '');
    setNotes(c.notes || '');
    setError(null);
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const payload = {
        name,
        email,
        discordTag: discordTag || null,
        company: company || null,
        notes: notes || null,
      };
      if (editing) {
        await apiRequest(`/api/admin/clients/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/admin/clients', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al guardar cliente');
    }
  }

  async function toggleStatus(c: Client) {
    const action = c.status === 'ACTIVE' ? 'suspend' : 'reactivate';
    await apiRequest(`/api/admin/clients/${c.id}/${action}`, { method: 'POST', body: '{}' });
    await load();
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Clientes y Compradores</h1>
          <p className="text-xs text-slate-400">
            Gestión de cuentas, licencias asociadas, compras Codex Market e IPs autorizadas
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
              placeholder="Buscar cliente..."
              className="pl-8 pr-3 py-2 rounded-xl bg-[#0A1022] border border-slate-800 text-xs text-white"
            />
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Nuevo Cliente
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/80 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-[#070B19]">
            <tr>
              <th className="px-4 py-3 font-medium">Cliente</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Discord / Servidor</th>
              <th className="px-4 py-3 font-medium">Licencias</th>
              <th className="px-4 py-3 font-medium">Compras</th>
              <th className="px-4 py-3 font-medium">Estado</th>
              <th className="px-4 py-3 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {loading && clients.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  Cargando clientes...
                </td>
              </tr>
            ) : clients.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No hay clientes registrados.
                </td>
              </tr>
            ) : (
              clients.map((c) => (
                <tr key={c.id} className="hover:bg-blue-950/20">
                  <td className="px-4 py-3 font-semibold text-white">{c.name}</td>
                  <td className="px-4 py-3 text-slate-300">{c.email}</td>
                  <td className="px-4 py-3 text-slate-400">
                    {c.discordTag || '—'} {c.company ? `• ${c.company}` : ''}
                  </td>
                  <td className="px-4 py-3 text-cyan-300 font-semibold">{c._count?.licenses ?? 0}</td>
                  <td className="px-4 py-3 text-blue-300 font-semibold">{c._count?.orders ?? 0}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openDetail(c.id)}
                        className="p-1.5 rounded-lg bg-[#0F1733] border border-slate-700 text-slate-200 hover:border-blue-500 cursor-pointer"
                        title="Consultar perfil"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        className="p-1.5 rounded-lg bg-[#0F1733] border border-slate-700 text-slate-200 hover:border-cyan-500 cursor-pointer"
                        title="Editar"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleStatus(c)}
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          c.status === 'ACTIVE'
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        }`}
                        title={c.status === 'ACTIVE' ? 'Suspender cliente' : 'Reactivar cliente'}
                      >
                        {c.status === 'ACTIVE' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create / Edit Client Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Editar Cliente: ${editing.name}` : 'Registrar Cliente'}
      >
        <form onSubmit={handleSave} className="space-y-3.5 text-xs">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-rose-200">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Nombre completo / Proyecto</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Discord Tag</label>
              <input
                type="text"
                value={discordTag}
                onChange={(e) => setDiscordTag(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Comunidad / Servidor</label>
              <input
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              />
            </div>
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Notas</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-semibold cursor-pointer"
            >
              Guardar
            </button>
          </div>
        </form>
      </Modal>

      {/* Client Detail Modal */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? detail.client.name : ''}
        subtitle={detail ? `${detail.client.email} • ${detail.client.discordTag || 'Sin Discord'}` : ''}
        maxWidth="max-w-3xl"
      >
        {detail && (
          <div className="space-y-5 text-xs">
            <div>
              <h4 className="font-semibold text-white mb-2">Licencias ({detail.client.licenses.length})</h4>
              <div className="space-y-2">
                {detail.client.licenses.map((l) => (
                  <div
                    key={l.id}
                    className="rounded-xl bg-[#060A18] border border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-mono text-cyan-300 font-semibold">{l.keyMasked}</div>
                      <div className="text-[11px] text-slate-400">
                        {l.product.name} • IPs:{' '}
                        {l.authorizedIps.map((i) => i.ipAddress).join(', ') || 'Sin IP'} • Expira:{' '}
                        {formatDate(l.expiresAt)}
                      </div>
                    </div>
                    <StatusBadge status={l.status} expiresAt={l.expiresAt} />
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-white mb-2">
                Compras CODEX MARKET ({detail.client.orders.length})
              </h4>
              {detail.client.orders.length === 0 ? (
                <p className="text-slate-500">Sin pedidos registrados.</p>
              ) : (
                <div className="space-y-2">
                  {detail.client.orders.map((o) => (
                    <div
                      key={o.id}
                      className="rounded-xl bg-[#060A18] border border-slate-800 px-3.5 py-2 flex items-center justify-between"
                    >
                      <div>
                        <span className="font-mono text-white">{o.externalOrderId}</span> — {o.product.name}
                      </div>
                      <div className="text-cyan-300 font-semibold">
                        {(o.amountCents / 100).toFixed(2)} {o.currency} ({o.status})
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-semibold text-white mb-2">Actividad Reciente</h4>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {detail.activity.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-lg bg-[#060A18] border border-slate-800/70 px-3 py-1.5 flex items-center justify-between"
                  >
                    <span className="text-slate-300">
                      <strong className="text-blue-300">{a.action}</strong> {a.reason ? `— ${a.reason}` : ''}
                    </span>
                    <span className="text-slate-500">{formatDateTime(a.createdAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
