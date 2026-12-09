import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  CheckCircle2,
  PauseCircle,
  XCircle,
  Clock,
  Users,
  Package,
  Server,
  ShieldAlert,
  Activity,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiRequest } from '../lib/api';
import type { DashboardData } from '../types/api';
import { KpiCard, SeverityBadge, StatusBadge, formatDateTime } from '../components/ui';

export function DashboardPage({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await apiRequest<{ ok: boolean } & DashboardData>('/api/admin/dashboard');
      setData(res);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-24 rounded-2xl bg-[#0A1022]/80 border border-slate-800/70 animate-pulse" />
        ))}
      </div>
    );
  }

  if (!data) return null;

  const { kpis, chartSeries, recentActivations, recentSecurityEvents } = data;

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">Resumen de Seguridad y Licencias</h1>
          <p className="text-xs text-slate-400">
            Telemetría en tiempo real de recursos MTA:SA protegidos • CODEX MARKET
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 rounded-xl bg-[#0C142B] border border-blue-500/30 hover:border-cyan-400/50 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Primary KPI Grid matching the reference aesthetic */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Licencias Totales"
          value={kpis.totalLicenses}
          sublabel={`${kpis.pendingLicenses} pendientes de activación`}
          icon={KeyRound}
          accent="blue"
          onClick={() => onNavigate('licenses')}
        />
        <KpiCard
          label="Licencias Activas"
          value={kpis.activeLicenses}
          sublabel={`${kpis.onlineServers} servidores en línea`}
          icon={CheckCircle2}
          accent="emerald"
          onClick={() => onNavigate('licenses')}
        />
        <KpiCard
          label="Próximas a Vencer"
          value={kpis.expiringSoonLicenses}
          sublabel="Ventana de 7 días"
          icon={Clock}
          accent="amber"
          onClick={() => onNavigate('licenses')}
        />
        <KpiCard
          label="Vencidas / Suspendidas"
          value={kpis.expiredLicenses + kpis.suspendedLicenses}
          sublabel={`${kpis.expiredLicenses} vencidas • ${kpis.suspendedLicenses} susp. • ${kpis.revokedLicenses} rev.`}
          icon={XCircle}
          accent="rose"
          onClick={() => onNavigate('licenses')}
        />
      </div>

      {/* Secondary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Clientes Registrados"
          value={kpis.totalClients}
          sublabel="Compradores Codex Market"
          icon={Users}
          accent="cyan"
          onClick={() => onNavigate('clients')}
        />
        <KpiCard
          label="Productos Protegidos"
          value={kpis.totalProducts}
          sublabel="Scripts e interfaces MTA:SA"
          icon={Package}
          accent="indigo"
          onClick={() => onNavigate('products')}
        />
        <KpiCard
          label="Servidores Conectados"
          value={kpis.onlineServers}
          sublabel="Sesiones con heartbeat activo"
          icon={Server}
          accent="blue"
          onClick={() => onNavigate('servers')}
        />
      </div>

      {/* Statistical Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-[#0A1022]/90 border border-blue-500/20 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-400" />
                Activaciones (Últimos 14 días)
              </h2>
              <p className="text-xs text-slate-400">Autorizaciones emitidas vía Ed25519</p>
            </div>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartSeries}>
                <defs>
                  <linearGradient id="actGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#06B6D4" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} />
                <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#070D1F',
                    borderColor: '#1E3A8A',
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="activations"
                  name="Activaciones"
                  stroke="#3B82F6"
                  strokeWidth={2}
                  fill="url(#actGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl bg-[#0A1022]/90 border border-rose-500/20 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                Bloqueos e Incidentes de Seguridad (14 días)
              </h2>
              <p className="text-xs text-slate-400">IPs no autorizadas, claves inválidas y tampering</p>
            </div>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} />
                <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#070D1F',
                    borderColor: '#881337',
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="blocks" name="Bloqueos" fill="#F43F5E" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Activations & Recent Security Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/80 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-white">Activaciones Recientes</h2>
            <button
              type="button"
              onClick={() => onNavigate('servers')}
              className="text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Ver servidores →
            </button>
          </div>
          {recentActivations.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">Sin activaciones registradas aún.</p>
          ) : (
            <div className="space-y-2.5">
              {recentActivations.map((act) => (
                <div
                  key={act.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#060A18] border border-slate-800/80 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {act.product?.name} • <span className="text-cyan-400 font-mono">{act.ipAddress}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {act.license?.client?.name} • {act.license?.keyMasked}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StatusBadge status={act.status} />
                    <span className="text-[10px] text-slate-500">{formatDateTime(act.lastHeartbeatAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/80 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-white">Actividad de Seguridad</h2>
            <button
              type="button"
              onClick={() => onNavigate('security')}
              className="text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Ver alertas →
            </button>
          </div>
          {recentSecurityEvents.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">Sin incidentes de seguridad recientes.</p>
          ) : (
            <div className="space-y-2.5">
              {recentSecurityEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-3 rounded-xl bg-[#060A18] border border-slate-800/80 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <SeverityBadge severity={ev.severity} />
                      <span className="text-xs font-semibold text-slate-200">{ev.eventType}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 line-clamp-1">{ev.message}</p>
                    <span className="text-[10px] text-slate-500 font-mono">{ev.ipAddress}</span>
                  </div>
                  <span className="text-[10px] text-slate-500 shrink-0">{formatDateTime(ev.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
