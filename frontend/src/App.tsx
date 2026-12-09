import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  KeyRound,
  Package,
  Users,
  Server,
  ShieldAlert,
  ScrollText,
  Store,
  Settings,
  ShieldCheck,
  FileArchive,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { apiRequest, setCsrfToken } from './lib/api';
import type { AdminUser } from './types/api';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { LicensesPage } from './pages/LicensesPage';
import { ProductsPage } from './pages/ProductsPage';
import { ClientsPage } from './pages/ClientsPage';
import { ServersPage } from './pages/ServersPage';
import { SecurityPage } from './pages/SecurityPage';
import { LogsPage } from './pages/LogsPage';
import { CodexMarketPage } from './pages/CodexMarketPage';
import { SettingsPage } from './pages/SettingsPage';
import { PackagerPage } from './pages/PackagerPage';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'licenses', label: 'Licencias', icon: KeyRound },
  { id: 'packager', label: 'Protector MTA', icon: FileArchive },
  { id: 'products', label: 'Productos', icon: Package },
  { id: 'clients', label: 'Clientes', icon: Users },
  { id: 'servers', label: 'Servidores e IP', icon: Server },
  { id: 'security', label: 'Seguridad', icon: ShieldAlert },
  { id: 'logs', label: 'Logs', icon: ScrollText },
  { id: 'codex-market', label: 'Codex Market', icon: Store },
  { id: 'settings', label: 'Configuración', icon: Settings },
];

export function App() {
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    apiRequest<{ ok: boolean; admin: AdminUser }>('/api/admin/auth/me')
      .then((res) => {
        if (res.ok && res.admin) setAdmin(res.admin);
      })
      .catch(() => {
        setAdmin(null);
      })
      .finally(() => setCheckingSession(false));
  }, []);

  async function handleLogout() {
    await apiRequest('/api/admin/auth/logout', { method: 'POST', body: '{}' }).catch(() => {});
    setCsrfToken('');
    setAdmin(null);
  }

  if (checkingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-slate-300">
          <div className="w-5 h-5 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
          Iniciando SANTA SECURITY...
        </div>
      </div>
    );
  }

  if (!admin) {
    return <LoginPage onSuccess={(a) => setAdmin(a)} />;
  }

  const SidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand Logo */}
      <div className="px-5 py-5 border-b border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-blue-600/30 shrink-0">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight text-white truncate">
              SANTA <span className="text-cyan-400">SECURITY</span>
            </div>
            <div className="text-[10px] font-semibold tracking-widest uppercase text-blue-400/90 truncate">
              CODEX MARKET
            </div>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-blue-600/25 to-cyan-500/10 text-white border border-blue-500/40 shadow-[0_0_20px_-6px_rgba(37,99,235,0.6)]'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/40 border border-transparent'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-cyan-400' : 'text-slate-500'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Admin Footer */}
      <div className="p-4 border-t border-slate-800/80 space-y-3">
        <div className="rounded-xl bg-[#060A18] border border-slate-800/80 px-3 py-2.5">
          <div className="text-xs font-semibold text-white truncate">{admin.username}</div>
          <div className="text-[10px] text-slate-400 truncate">{admin.email}</div>
          <div className="mt-1 inline-flex items-center px-2 py-0.5 rounded bg-blue-500/15 text-[10px] font-semibold text-blue-300">
            {admin.role}
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900/90 hover:bg-rose-500/15 border border-slate-800 hover:border-rose-500/35 px-3 py-2 text-xs font-medium text-slate-300 hover:text-rose-200 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Cerrar Sesión
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#050814] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-[#070C1C]/95 border-r border-slate-800/80 backdrop-blur-xl sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#070C1C] border-r border-slate-800 h-full z-10">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-4 right-3 p-1.5 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 border-b border-slate-800/80 bg-[#050814]/85 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-[#0A1022] border border-slate-800 text-slate-300"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-400 hidden sm:block">
              <span className="text-slate-200 font-semibold">SANTA SECURITY</span> • Advanced MTA:SA License Protection System
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Ed25519 Activo
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && <DashboardPage onNavigate={setActiveTab} />}
          {activeTab === 'licenses' && <LicensesPage />}
          {activeTab === 'packager' && <PackagerPage />}
          {activeTab === 'products' && <ProductsPage />}
          {activeTab === 'clients' && <ClientsPage />}
          {activeTab === 'servers' && <ServersPage />}
          {activeTab === 'security' && <SecurityPage />}
          {activeTab === 'logs' && <LogsPage />}
          {activeTab === 'codex-market' && <CodexMarketPage />}
          {activeTab === 'settings' && (
            <SettingsPage currentAdmin={admin} onAdminUpdated={setAdmin} />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
