import React, { useEffect, useState } from 'react';
import { ScrollText, Search, RefreshCw, Shield } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AdminLoginLog, AuditLog } from '../types/api';
import { formatDateTime } from '../components/ui';

const CATEGORIES = [
  'ALL',
  'ACTIVATION',
  'DEACTIVATION',
  'IP_CHANGE',
  'LICENSE_MOD',
  'BLOCK',
  'API_QUERY',
  'INTEGRITY_ALERT',
  'ADMIN_AUTH',
  'SETTINGS',
  'CODEX_MARKET',
];

export function LogsPage() {
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loginLogs, setLoginLogs] = useState<AdminLoginLog[]>([]);
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'audit' | 'logins'>('audit');
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (category !== 'ALL') params.set('category', category);
      if (search.trim()) params.set('search', search.trim());
      const q = params.toString() ? `?${params.toString()}` : '';
      const res = await apiRequest<{
        ok: boolean;
        auditLogs: AuditLog[];
        loginLogs: AdminLoginLog[];
      }>(`/api/admin/logs${q}`);
      setAuditLogs(res.auditLogs);
      setLoginLogs(res.loginLogs);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [category]);

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Logs y Auditoría del Sistema</h1>
          <p className="text-xs text-slate-400">
            Registro completo de activaciones, cambios de IP, modificaciones, bloqueos e inicios de sesión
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
              placeholder="Buscar acción o IP..."
              className="pl-8 pr-3 py-2 rounded-xl bg-[#0A1022] border border-slate-800 text-xs text-white"
            />
          </div>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A1022] border border-slate-800 px-3 py-2 text-xs text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${loading ? 'animate-spin' : ''}`} />
            Refrescar
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border cursor-pointer ${
              tab === 'audit'
                ? 'bg-blue-600/25 border-blue-500/50 text-white'
                : 'bg-[#0A1022] border-slate-800 text-slate-400'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" /> Auditoría General ({auditLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('logins')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border cursor-pointer ${
              tab === 'logins'
                ? 'bg-blue-600/25 border-blue-500/50 text-white'
                : 'bg-[#0A1022] border-slate-800 text-slate-400'
            }`}
          >
            <Shield className="w-3.5 h-3.5" /> Inicios de Sesión Admin ({loginLogs.length})
          </button>
        </div>
      </div>

      {tab === 'audit' && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                  category === c
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                    : 'bg-[#0A1022] border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/80 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400 bg-[#070B19]">
                <tr>
                  <th className="px-4 py-3 font-medium">Categoría</th>
                  <th className="px-4 py-3 font-medium">Acción</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">IP</th>
                  <th className="px-4 py-3 font-medium">Detalles</th>
                  <th className="px-4 py-3 font-medium">Fecha</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-blue-950/15">
                    <td className="px-4 py-2.5">
                      <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 font-mono text-[10px]">
                        {log.category}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-white">{log.action}</td>
                    <td className="px-4 py-2.5 text-slate-300">{log.actorType}</td>
                    <td className="px-4 py-2.5 font-mono text-cyan-300">{log.ipAddress || '—'}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400 max-w-md truncate">
                      {log.details ? JSON.stringify(log.details) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap">
                      {formatDateTime(log.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'logins' && (
        <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/80 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400 bg-[#070B19]">
              <tr>
                <th className="px-4 py-3 font-medium">Resultado</th>
                <th className="px-4 py-3 font-medium">Correo</th>
                <th className="px-4 py-3 font-medium">IP</th>
                <th className="px-4 py-3 font-medium">Motivo / Agente</th>
                <th className="px-4 py-3 font-medium">Fecha</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loginLogs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                        l.success
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {l.success ? 'EXITOSO' : 'DENEGADO'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-white">{l.email}</td>
                  <td className="px-4 py-2.5 font-mono text-cyan-300">{l.ipAddress}</td>
                  <td className="px-4 py-2.5 text-slate-400 max-w-md truncate">
                    {l.reason || l.userAgent || '—'}
                  </td>
                  <td className="px-4 py-2.5 text-slate-400">{formatDateTime(l.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
