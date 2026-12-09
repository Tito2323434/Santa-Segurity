import React, { useEffect, useState } from 'react';
import { Server, Globe, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Activation, LicenseHistoryEntry } from '../types/api';
import { StatusBadge, formatDateTime } from '../components/ui';

export function ServersPage() {
  const [servers, setServers] = useState<Activation[]>([]);
  const [ipHistory, setIpHistory] = useState<LicenseHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        servers: Activation[];
        ipHistory: LicenseHistoryEntry[];
      }>('/api/admin/servers');
      setServers(res.servers);
      setIpHistory(res.ipHistory);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Servidores e IPs Autorizadas</h1>
          <p className="text-xs text-slate-400">
            Control de origen real extraído de la conexión entrante y trazabilidad de cambios de IP
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 rounded-xl bg-[#0A1022] border border-slate-800 px-3.5 py-2 text-xs text-slate-200 hover:border-blue-500 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Active & Historical Server Connections */}
      <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/80 overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center gap-2 text-sm font-semibold text-white">
          <Server className="w-4 h-4 text-blue-400" />
          Instancias de Servidores MTA:SA ({servers.length})
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400 bg-[#070B19]">
            <tr>
              <th className="px-4 py-3 font-medium">IP Vinculada</th>
              <th className="px-4 py-3 font-medium">Servidor / Versión</th>
              <th className="px-4 py-3 font-medium">Producto</th>
              <th className="px-4 py-3 font-medium">Cliente / Licencia</th>
              <th className="px-4 py-3 font-medium">Fecha Activación</th>
              <th className="px-4 py-3 font-medium">Última Conexión</th>
              <th className="px-4 py-3 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {servers.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  Ningún servidor ha activado una licencia todavía.
                </td>
              </tr>
            ) : (
              servers.map((s) => (
                <tr key={s.id} className="hover:bg-blue-950/20">
                  <td className="px-4 py-3 font-mono font-semibold text-cyan-300">
                    {s.ipAddress}
                    {s.serverPort ? `:${s.serverPort}` : ''}
                  </td>
                  <td className="px-4 py-3 text-slate-200">
                    {s.serverName || 'MTA Server'}
                    {s.resourceVersion && (
                      <span className="ml-1.5 text-[10px] text-slate-400 font-mono">v{s.resourceVersion}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-white">{s.product?.name}</td>
                  <td className="px-4 py-3">
                    <div className="text-slate-200">{s.license?.client?.name}</div>
                    <div className="text-[10px] font-mono text-slate-500">{s.license?.keyMasked}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-400">{formatDateTime(s.firstActivatedAt)}</td>
                  <td className="px-4 py-3 text-slate-300">{formatDateTime(s.lastHeartbeatAt)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={s.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* IP Change History */}
      <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/80 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-white mb-4">
          <Globe className="w-4 h-4 text-cyan-400" />
          Historial de Cambios de IP
        </div>
        {ipHistory.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">Sin cambios de IP registrados.</p>
        ) : (
          <div className="space-y-2">
            {ipHistory.map((h) => (
              <div
                key={h.id}
                className="rounded-xl bg-[#060A18] border border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-cyan-300">{h.action}</span> •{' '}
                  <span className="font-mono text-white">{h.license?.keyMasked}</span> ({h.license?.product?.name})
                  {h.reason && <span className="text-slate-400"> — {h.reason}</span>}
                </div>
                <div className="text-[11px] text-slate-500">
                  {h.performedByAdmin?.username || 'Auto-bind'} • {formatDateTime(h.createdAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
