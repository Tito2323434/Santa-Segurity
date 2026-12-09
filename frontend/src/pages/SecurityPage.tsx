import React, { useEffect, useState } from 'react';
import { ShieldAlert, CheckCheck, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { SecurityEvent } from '../types/api';
import { SeverityBadge, formatDateTime } from '../components/ui';

const EVENT_TYPES = [
  'ALL',
  'INVALID_KEY',
  'UNAUTHORIZED_IP',
  'EXPIRED_LICENSE',
  'TAMPER_DETECTED',
  'AUTH_ERROR',
  'REPLAY_ATTEMPT',
  'REJECTED_CHECK',
  'SUSPICIOUS_EVENT',
];

export function SecurityPage() {
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [summary, setSummary] = useState<Array<{ eventType: string; count: number }>>([]);
  const [filterType, setFilterType] = useState('ALL');
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const q = filterType !== 'ALL' ? `?eventType=${filterType}` : '';
      const res = await apiRequest<{
        ok: boolean;
        events: SecurityEvent[];
        summary: Array<{ eventType: string; count: number }>;
      }>(`/api/admin/security${q}`);
      setEvents(res.events);
      setSummary(res.summary);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [filterType]);

  async function resolveEvent(id: string) {
    await apiRequest(`/api/admin/security/${id}/resolve`, { method: 'POST', body: '{}' });
    await load();
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Centro de Seguridad Anti-Tampering</h1>
          <p className="text-xs text-slate-400">
            Detección de claves inválidas, IPs no autorizadas, expiraciones, manipulación y replays
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 rounded-xl bg-[#0A1022] border border-slate-800 px-3.5 py-2 text-xs text-slate-200 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Category summary pills */}
      <div className="flex flex-wrap gap-2">
        {EVENT_TYPES.map((t) => {
          const count =
            t === 'ALL'
              ? summary.reduce((acc, s) => acc + s.count, 0)
              : summary.find((s) => s.eventType === t)?.count ?? 0;
          return (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                filterType === t
                  ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                  : 'bg-[#0A1022] border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {t} <span className="ml-1 opacity-75">({count})</span>
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/80 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-[#070B19]">
            <tr>
              <th className="px-4 py-3 font-medium">Severidad</th>
              <th className="px-4 py-3 font-medium">Tipo</th>
              <th className="px-4 py-3 font-medium">IP Origen</th>
              <th className="px-4 py-3 font-medium">Producto / KEY</th>
              <th className="px-4 py-3 font-medium">Detalle</th>
              <th className="px-4 py-3 font-medium">Fecha</th>
              <th className="px-4 py-3 font-medium text-right">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {events.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  <ShieldAlert className="w-6 h-6 mx-auto mb-2 opacity-40" />
                  No hay incidentes de seguridad registrados en esta categoría.
                </td>
              </tr>
            ) : (
              events.map((ev) => (
                <tr key={ev.id} className="hover:bg-rose-950/10">
                  <td className="px-4 py-3">
                    <SeverityBadge severity={ev.severity} />
                  </td>
                  <td className="px-4 py-3 font-semibold text-white">{ev.eventType}</td>
                  <td className="px-4 py-3 font-mono text-cyan-300">{ev.ipAddress}</td>
                  <td className="px-4 py-3">
                    <div className="text-slate-200 font-mono">{ev.productSlug || '—'}</div>
                    <div className="text-[10px] text-slate-500 font-mono">
                      {ev.license?.keyMasked || ev.keyHint || ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-300 max-w-md">{ev.message}</td>
                  <td className="px-4 py-3 text-slate-400 whitespace-nowrap">{formatDateTime(ev.createdAt)}</td>
                  <td className="px-4 py-3 text-right">
                    {ev.resolved ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400 text-[11px]">
                        <CheckCheck className="w-3.5 h-3.5" /> Resuelto
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => resolveEvent(ev.id)}
                        className="px-2.5 py-1 rounded-lg bg-blue-600/20 border border-blue-500/35 text-blue-200 hover:bg-blue-600/35 cursor-pointer"
                      >
                        Marcar resuelto
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
