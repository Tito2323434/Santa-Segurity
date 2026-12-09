import React from 'react';
import { X } from 'lucide-react';
import type { LicenseStatus } from '../types/api';

export function formatDate(value: string | null | undefined): string {
  if (!value) return 'Permanente';
  return new Date(value).toLocaleDateString('es-ES', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('es-ES', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function isExpiringSoon(expiresAt: string | null, days = 7): boolean {
  if (!expiresAt) return false;
  const diff = new Date(expiresAt).getTime() - Date.now();
  return diff > 0 && diff <= days * 86400 * 1000;
}

export function getEffectiveStatus(status: LicenseStatus, expiresAt: string | null): string {
  if (status === 'ACTIVE' && expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
    return 'EXPIRED';
  }
  if (status === 'ACTIVE' && isExpiringSoon(expiresAt)) {
    return 'EXPIRING_SOON';
  }
  return status;
}

const STATUS_STYLES: Record<string, { label: string; badge: string; dot: string }> = {
  ACTIVE: {
    label: 'Activa',
    badge: 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30',
    dot: 'bg-emerald-400 shadow-[0_0_8px_#34d399]',
  },
  EXPIRING_SOON: {
    label: 'Por vencer',
    badge: 'bg-amber-500/10 text-amber-300 border border-amber-500/35',
    dot: 'bg-amber-400 shadow-[0_0_8px_#fbbf24]',
  },
  PENDING: {
    label: 'Pendiente',
    badge: 'bg-cyan-500/10 text-cyan-300 border border-cyan-500/30',
    dot: 'bg-cyan-400 shadow-[0_0_8px_#22d3ee]',
  },
  SUSPENDED: {
    label: 'Suspendida',
    badge: 'bg-orange-500/10 text-orange-300 border border-orange-500/30',
    dot: 'bg-orange-400',
  },
  REVOKED: {
    label: 'Revocada',
    badge: 'bg-rose-500/10 text-rose-300 border border-rose-500/35',
    dot: 'bg-rose-500',
  },
  EXPIRED: {
    label: 'Vencida',
    badge: 'bg-rose-500/10 text-rose-300 border border-rose-500/30',
    dot: 'bg-rose-400',
  },
  ONLINE: {
    label: 'En línea',
    badge: 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30',
    dot: 'bg-emerald-400 shadow-[0_0_8px_#34d399]',
  },
  OFFLINE: {
    label: 'Desconectado',
    badge: 'bg-slate-500/15 text-slate-300 border border-slate-600/40',
    dot: 'bg-slate-400',
  },
  DEACTIVATED: {
    label: 'Desactivada',
    badge: 'bg-slate-500/15 text-slate-300 border border-slate-600/40',
    dot: 'bg-slate-400',
  },
  BLOCKED: {
    label: 'Bloqueado',
    badge: 'bg-rose-500/10 text-rose-300 border border-rose-500/35',
    dot: 'bg-rose-500',
  },
};

export function StatusBadge({ status, expiresAt }: { status: string; expiresAt?: string | null }) {
  const effective =
    expiresAt !== undefined
      ? getEffectiveStatus(status as LicenseStatus, expiresAt)
      : status;
  const style = STATUS_STYLES[effective] ?? {
    label: effective,
    badge: 'bg-slate-700/30 text-slate-300 border border-slate-600/40',
    dot: 'bg-slate-400',
  };

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${style.badge}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

type AccentColor = 'blue' | 'cyan' | 'emerald' | 'amber' | 'rose' | 'indigo';

const ACCENT_MAP: Record<AccentColor, string> = {
  blue: 'border-blue-500/35 hover:border-blue-400/60 shadow-[0_0_24px_-10px_rgba(37,99,235,0.45)]',
  cyan: 'border-cyan-500/35 hover:border-cyan-400/60 shadow-[0_0_24px_-10px_rgba(6,182,212,0.4)]',
  emerald: 'border-emerald-500/35 hover:border-emerald-400/60 shadow-[0_0_24px_-10px_rgba(16,185,129,0.35)]',
  amber: 'border-amber-500/35 hover:border-amber-400/60 shadow-[0_0_24px_-10px_rgba(245,158,11,0.35)]',
  rose: 'border-rose-500/35 hover:border-rose-400/60 shadow-[0_0_24px_-10px_rgba(244,63,94,0.35)]',
  indigo: 'border-indigo-500/35 hover:border-indigo-400/60 shadow-[0_0_24px_-10px_rgba(99,102,241,0.4)]',
};

const ICON_BG_MAP: Record<AccentColor, string> = {
  blue: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  cyan: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
  emerald: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  amber: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  rose: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  indigo: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
};

export function KpiCard({
  label,
  value,
  sublabel,
  icon: Icon,
  accent = 'blue',
  onClick,
}: {
  label: string;
  value: number | string;
  sublabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: AccentColor;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={`group rounded-2xl bg-[#0A1022]/90 backdrop-blur-md border p-4 transition-all duration-200 ${ACCENT_MAP[accent]} ${onClick ? 'cursor-pointer hover:-translate-y-0.5' : ''}`}
    >
      <div className="flex items-center gap-3.5">
        <div className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${ICON_BG_MAP[accent]}`}>
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="text-2xl font-bold tracking-tight text-white tabular-nums">{value}</div>
          <div className="text-xs font-medium text-slate-400 truncate">{label}</div>
          {sublabel && <div className="text-[11px] text-slate-500 mt-0.5 truncate">{sublabel}</div>}
        </div>
      </div>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-up">
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-2xl bg-[#0A1124] border border-blue-500/25 shadow-2xl shadow-blue-950/60 overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-800/80 bg-[#0D1630]/60">
          <div>
            <h3 className="text-base font-semibold text-white">{title}</h3>
            {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function SeverityBadge({ severity }: { severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' }) {
  const styles = {
    LOW: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    MEDIUM: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    HIGH: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    CRITICAL: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  }[severity];

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${styles}`}>
      {severity}
    </span>
  );
}
