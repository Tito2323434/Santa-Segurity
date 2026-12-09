import React, { useEffect, useState } from 'react';
import {
  Key,
  Save,
  RotateCw,
  ShieldCheck,
  UserPlus,
  Copy,
  Check,
  Smartphone,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { AdminRole, AdminUser, SecuritySettings, SigningKeyPublic } from '../types/api';
import { formatDateTime } from '../components/ui';

export function SettingsPage({
  currentAdmin,
  onAdminUpdated,
}: {
  currentAdmin: AdminUser;
  onAdminUpdated: (admin: AdminUser) => void;
}) {
  const [settings, setSettings] = useState<SecuritySettings | null>(null);
  const [signingKeys, setSigningKeys] = useState<SigningKeyPublic[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [domainsStr, setDomainsStr] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  // New Admin Form
  const [newEmail, setNewEmail] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<AdminRole>('OPERATOR');

  // 2FA Setup
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpUri, setTotpUri] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [disablePw, setDisablePw] = useState('');

  async function load() {
    const res = await apiRequest<{
      ok: boolean;
      settings: SecuritySettings;
      signingKeys: SigningKeyPublic[];
      adminUsers: AdminUser[];
    }>('/api/admin/settings');
    setSettings(res.settings);
    setDomainsStr(res.settings.allowedDomains.join(', '));
    setSigningKeys(res.signingKeys);
    setAdminUsers(res.adminUsers);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const allowedDomains = domainsStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiRequest<{ ok: boolean; settings: SecuritySettings }>(
        '/api/admin/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({ ...settings, allowedDomains }),
        }
      );
      setSettings(res.settings);
      setMessage('Configuración de seguridad y licencias guardada.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al guardar configuración');
    } finally {
      setSaving(false);
    }
  }

  async function handleRotateKey() {
    setError(null);
    setMessage(null);
    try {
      await apiRequest('/api/admin/settings/rotate-key', { method: 'POST', body: '{}' });
      await load();
      setMessage('Par de claves Ed25519 rotado. Actualiza config.lua con la nueva clave pública.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al rotar clave');
    }
  }

  async function handleCreateAdmin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          email: newEmail,
          username: newUsername,
          password: newPassword,
          role: newRole,
        }),
      });
      setNewEmail('');
      setNewUsername('');
      setNewPassword('');
      await load();
      setMessage('Usuario administrativo creado.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al crear administrador');
    }
  }

  async function start2faSetup() {
    const res = await apiRequest<{ ok: boolean; secret: string; otpauthUri: string }>(
      '/api/admin/auth/2fa/setup',
      { method: 'POST', body: '{}' }
    );
    setTotpSecret(res.secret);
    setTotpUri(res.otpauthUri);
  }

  async function enable2fa(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/admin/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      });
      setTotpSecret(null);
      setTotpUri(null);
      setTotpCode('');
      onAdminUpdated({ ...currentAdmin, twoFactorEnabled: true });
      await load();
      setMessage('Autenticación 2FA activada correctamente.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Código 2FA inválido');
    }
  }

  async function disable2fa(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/admin/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ password: disablePw }),
      });
      setDisablePw('');
      onAdminUpdated({ ...currentAdmin, twoFactorEnabled: false });
      await load();
      setMessage('Autenticación 2FA desactivada.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Contraseña incorrecta');
    }
  }

  if (!settings) {
    return <div className="text-xs text-slate-400 py-10 text-center">Cargando configuración...</div>;
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <div>
        <h1 className="text-xl font-bold text-white">Configuración y Criptografía</h1>
        <p className="text-xs text-slate-400">
          Parámetros de la API, ventana de gracia, rotación de claves Ed25519, administradores y 2FA
        </p>
      </div>

      {message && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-4 py-2.5 text-xs text-emerald-200">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Policies & API Settings */}
      <form
        onSubmit={handleSaveSettings}
        className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/90 p-6 space-y-4 text-xs"
      >
        <div className="text-sm font-semibold text-white">Políticas de Licencia, API y Gracia</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-slate-400 mb-1">Duración Token Autorización (seg)</label>
            <input
              type="number"
              min={60}
              max={86400}
              value={settings.tokenTtlSeconds}
              onChange={(e) => setSettings({ ...settings, tokenTtlSeconds: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Ventana de Gracia Offline (horas)</label>
            <input
              type="number"
              min={1}
              max={720}
              value={settings.graceWindowHours}
              onChange={(e) => setSettings({ ...settings, graceWindowHours: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Ventana Anti-Replay (seg)</label>
            <input
              type="number"
              min={30}
              max={3600}
              value={settings.replayWindowSeconds}
              onChange={(e) =>
                setSettings({ ...settings, replayWindowSeconds: Number(e.target.value) })
              }
              className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Alerta Próximo Vencimiento (días)</label>
            <input
              type="number"
              min={1}
              max={90}
              value={settings.expiringSoonDays}
              onChange={(e) => setSettings({ ...settings, expiringSoonDays: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-slate-400 mb-1">URL Pública API</label>
            <input
              type="url"
              value={settings.apiBaseUrl}
              onChange={(e) => setSettings({ ...settings, apiBaseUrl: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Dominios CORS Permitidos (coma)</label>
            <input
              type="text"
              value={domainsStr}
              onChange={(e) => setDomainsStr(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-1">
          <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.strictIpBinding}
              onChange={(e) => setSettings({ ...settings, strictIpBinding: e.target.checked })}
            />
            Vinculación estricta de IP (rechazar IPs no registradas)
          </label>
          <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoBindPendingIp}
              onChange={(e) => setSettings({ ...settings, autoBindPendingIp: e.target.checked })}
            />
            Auto-vincular IP en primera activación pendiente
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 font-semibold text-white cursor-pointer"
          >
            <Save className="w-4 h-4" /> Guardar Políticas
          </button>
        </div>
      </form>

      {/* Ed25519 Signing Keys & Rotation */}
      <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/90 p-6 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-white flex items-center gap-2">
              <Key className="w-4 h-4 text-cyan-400" /> Claves de Firma Digital Ed25519
            </div>
            <p className="text-slate-400 mt-0.5">
              La clave privada permanece cifrada (AES-256-GCM) exclusivamente en el backend. Copia la clave pública hex en <code className="text-cyan-300">santa_security/config.lua</code>.
            </p>
          </div>
          {currentAdmin.role === 'SUPER_ADMIN' && (
            <button
              type="button"
              onClick={handleRotateKey}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600/20 border border-blue-500/40 px-3.5 py-2 text-blue-200 hover:bg-blue-600/35 cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" /> Rotar Clave Ed25519
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          {signingKeys.map((k) => (
            <div
              key={k.id}
              className="rounded-xl bg-[#060A18] border border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-white">{k.id}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      k.status === 'ACTIVE'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {k.status}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-cyan-300 mt-1 break-all">
                  {k.publicKeyHex}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(k.publicKeyHex);
                  setCopiedKeyId(k.id);
                  setTimeout(() => setCopiedKeyId(null), 1800);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F1733] border border-slate-700 text-slate-200 cursor-pointer shrink-0"
              >
                {copiedKeyId === k.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                Copiar Hex
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* 2FA & Admin Users Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 2FA */}
        <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/90 p-6 space-y-4 text-xs">
          <div className="text-sm font-semibold text-white flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-cyan-400" /> Autenticación de Dos Factores (2FA)
          </div>
          <p className="text-slate-400">
            Estado actual para <strong>{currentAdmin.email}</strong>:{' '}
            <span className={currentAdmin.twoFactorEnabled ? 'text-emerald-300' : 'text-amber-300'}>
              {currentAdmin.twoFactorEnabled ? 'ACTIVO' : 'INACTIVO'}
            </span>
          </p>

          {!currentAdmin.twoFactorEnabled ? (
            !totpSecret ? (
              <button
                type="button"
                onClick={start2faSetup}
                className="px-4 py-2 rounded-xl bg-blue-600/25 border border-blue-500/40 text-blue-200 font-semibold cursor-pointer"
              >
                Configurar 2FA TOTP
              </button>
            ) : (
              <form onSubmit={enable2fa} className="space-y-3">
                <div className="rounded-xl bg-[#060A18] border border-slate-800 p-3 space-y-1">
                  <div className="text-slate-400">Secreto Base32 (Google Authenticator / Authy):</div>
                  <div className="font-mono text-cyan-300 font-bold break-all">{totpSecret}</div>
                  {totpUri && <div className="text-[10px] text-slate-500 break-all">{totpUri}</div>}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="Código 6 dígitos"
                    className="px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white font-mono"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-semibold cursor-pointer"
                  >
                    Verificar y Activar
                  </button>
                </div>
              </form>
            )
          ) : (
            <form onSubmit={disable2fa} className="flex gap-2">
              <input
                type="password"
                required
                value={disablePw}
                onChange={(e) => setDisablePw(e.target.value)}
                placeholder="Contraseña actual para desactivar"
                className="flex-1 px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-200 cursor-pointer"
              >
                Desactivar 2FA
              </button>
            </form>
          )}
        </div>

        {/* Admin Users */}
        <div className="rounded-2xl bg-[#0A1022]/90 border border-slate-800/90 p-6 space-y-4 text-xs">
          <div className="text-sm font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-400" /> Usuarios Administrativos ({adminUsers.length})
          </div>

          <div className="space-y-2 max-h-48 overflow-y-auto">
            {adminUsers.map((u) => (
              <div
                key={u.id}
                className="rounded-xl bg-[#060A18] border border-slate-800 px-3 py-2 flex items-center justify-between"
              >
                <div>
                  <div className="font-semibold text-white">
                    {u.username} <span className="text-cyan-400 font-normal">({u.role})</span>
                  </div>
                  <div className="text-[11px] text-slate-400">{u.email}</div>
                </div>
                <div className="text-right text-[10px] text-slate-500">
                  <div>{u.twoFactorEnabled ? '2FA ON' : '2FA OFF'}</div>
                  <div>{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Sin logins'}</div>
                </div>
              </div>
            ))}
          </div>

          {currentAdmin.role === 'SUPER_ADMIN' && (
            <form onSubmit={handleCreateAdmin} className="pt-3 border-t border-slate-800 space-y-2">
              <div className="font-semibold text-slate-300 flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5 text-cyan-400" /> Añadir Administrador / Operador
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="Usuario"
                  className="px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
                />
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="Correo"
                  className="px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="password"
                  required
                  minLength={12}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Contraseña (min 12 chars)"
                  className="px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
                />
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as AdminRole)}
                  className="px-3 py-2 rounded-xl bg-[#050814] border border-slate-800 text-white"
                >
                  <option value="OPERATOR">OPERATOR</option>
                  <option value="ADMIN">ADMIN</option>
                  <option value="AUDITOR">AUDITOR</option>
                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-blue-600/25 border border-blue-500/40 text-blue-200 font-semibold hover:bg-blue-600/40 cursor-pointer"
              >
                Crear Usuario Admin
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
