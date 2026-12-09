import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, KeyRound, ArrowRight, AlertTriangle, Server } from 'lucide-react';
import { apiRequest, ApiError, getApiBaseUrl, setApiBaseUrl } from '../lib/api';
import type { AdminUser } from '../types/api';

export function LoginPage({ onSuccess }: { onSuccess: (admin: AdminUser) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needs2fa, setNeeds2fa] = useState(false);
  const [showApiConfig, setShowApiConfig] = useState(
    () => typeof window !== 'undefined' && window.location.hostname.endsWith('github.io') && !getApiBaseUrl()
  );
  const [apiUrl, setApiUrl] = useState(() => getApiBaseUrl());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    if (showApiConfig) {
      setApiBaseUrl(apiUrl);
    }
    try {
      const res = await apiRequest<{
        ok: boolean;
        requiresTwoFactor?: boolean;
        admin?: AdminUser;
        message?: string;
      }>('/api/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          totpCode: needs2fa ? totpCode : undefined,
        }),
      });

      if (res.requiresTwoFactor) {
        setNeeds2fa(true);
        setLoading(false);
        return;
      }

      if (res.ok && res.admin) {
        onSuccess(res.admin);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error de conexión con el servidor');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#090F21]/95 border border-blue-500/25 shadow-2xl shadow-blue-950/60 p-8 backdrop-blur-xl animate-fade-up">
        <div className="flex items-center gap-3.5 mb-6">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-blue-600/30">
            <ShieldCheck className="w-7 h-7 text-white" />
          </div>
          <div>
            <div className="text-xl font-bold tracking-tight text-white">
              SANTA <span className="text-cyan-400">SECURITY</span>
            </div>
            <div className="text-[11px] font-semibold tracking-widest uppercase text-blue-400/90">
              CODEX MARKET • PROTECTION SYSTEM
            </div>
          </div>
        </div>

        <p className="text-sm text-slate-400 mb-6">
          Acceso administrativo protegido con Argon2id, sesiones firmadas y verificación 2FA.
        </p>

        {error && (
          <div className="mb-4 flex items-center gap-2.5 rounded-xl bg-rose-500/10 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-200">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Correo electrónico
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@codexmarket.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#050814] border border-slate-800 focus:border-blue-500 focus:outline-none text-sm text-white placeholder:text-slate-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#050814] border border-slate-800 focus:border-blue-500 focus:outline-none text-sm text-white placeholder:text-slate-600"
              />
            </div>
          </div>

          {needs2fa && (
            <div className="animate-fade-up">
              <label className="block text-xs font-medium text-cyan-300 mb-1.5">
                Código 2FA (TOTP 6 dígitos)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-cyan-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#050814] border border-cyan-500/50 focus:border-cyan-400 focus:outline-none text-sm tracking-widest text-white"
                />
              </div>
            </div>
          )}

          {showApiConfig ? (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                URL del Backend API (Render / VPS)
              </label>
              <div className="relative">
                <Server className="w-4 h-4 text-cyan-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  value={apiUrl}
                  onChange={(e) => {
                    setApiUrl(e.target.value);
                    setApiBaseUrl(e.target.value);
                  }}
                  placeholder="https://santa-security-api.onrender.com"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#050814] border border-slate-800 focus:border-blue-500 focus:outline-none text-xs font-mono text-white placeholder:text-slate-600"
                />
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowApiConfig(true)}
              className="text-[11px] text-slate-500 hover:text-cyan-400 cursor-pointer"
            >
              Configurar URL del servidor Backend →
            </button>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition-all cursor-pointer"
          >
            {loading ? 'Verificando credenciales...' : needs2fa ? 'Verificar 2FA y entrar' : 'Iniciar sesión'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
