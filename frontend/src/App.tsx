import Editor from './castillo/Editor';
import Caja from './pages/Caja';
import { roleFromToken } from './utils/userRole';
import Compras from './pages/Compras';
import BandejaAsesor from './pages/BandejaAsesor';
import PublicAIChatbot from './components/PublicAIChatbot';
import appI18n, { chooseLanguage } from "./i18n";
import { BrowserRouter, Routes, Route, Link, useLocation, Navigate, Outlet, useParams } from 'react-router-dom';
import SeguimientoCliente from './pages/SeguimientoCliente';
import { Wrench, LayoutDashboard, LogOut, History, Globe, BarChart3, Users, Wallet, Landmark, HandCoins, ScanLine, Plus, Gauge, type LucideIcon, Target, Newspaper, Sparkles, ChevronDown, ShieldCheck, UserCircle2, Receipt, Package, Menu, X, MessageSquarePlus } from 'lucide-react';
import { useRegional } from './utils/regional';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useTranslation } from 'react-i18next';
import { useState, useRef, useEffect } from 'react';
import { trackEvent, trackPageview, seccionDesdePath, isAnalyticsEnabled } from './utils/analytics';
import { FeedbackModal } from './components/FeedbackModal';
import api from './services/api';
import { NavigationDropdown, type NavigationItem } from './components/NavigationDropdown';

import Dashboard from './pages/Dashboard';
import NuevoIngreso from './pages/NuevoIngreso';
import Diagnostico from './pages/Diagnostico';
import Checkout from './pages/Checkout';
import Login from './pages/Login';
import RegistroEjemplo from './pages/RegistroEjemplo';
import Registro from './pages/Registro';
import Historial from './pages/Historial';
import HistorialDetalle from './pages/HistorialDetalle';
import Reportes from './pages/Reportes';
import Equipo from './pages/Equipo';
import Kiosco from './pages/Kiosco';
import ReporteLiquidaciones from './pages/ReporteLiquidaciones';
import CRM from './pages/CRM';
import Configuracion from './pages/Configuracion';
import Inventario from './pages/Inventario';
import Gastos from './pages/Gastos';
import { AIChatDrawer } from './components/AIChatDrawer';

// ─── Profile Dropdown ──────────────────────────────────────────────────────────
const ProfileMenu = () => {
  const { slug } = useParams<{ slug: string }>();
  const { empresaNombre, email, logout, token } = useAuth();
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Close on route change
  useEffect(() => { setOpen(false); }, [location.pathname]);

  const initials = empresaNombre
    ? empresaNombre.slice(0, 2).toUpperCase()
    : 'T';

  const isConfigActive = location.pathname.includes('/configuracion');

  return (
    <div ref={ref} className="relative ml-2">
      {/* Trigger button */}
      <button
        onClick={() => setOpen(prev => !prev)}
        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border transition-all duration-200 ${
          open || isConfigActive
            ? 'bg-indigo-600 border-indigo-500 text-white shadow-md shadow-indigo-500/20'
            : 'border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white hover:border-slate-600'
        }`}
        title={appI18n.t("ui.App.profile_and_settings")}
      >
        {/* Avatar circle */}
        <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-black ${
          open || isConfigActive ? 'bg-white/20 text-white' : 'bg-indigo-500/30 text-indigo-300'
        }`}>
          {initials}
        </span>
        <span className="hidden sm:block text-sm font-semibold max-w-[100px] truncate">
          {empresaNombre || 'TallerPro'}
        </span>
        <ChevronDown
          size={14}
          className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Dropdown panel */}
      {open && (
        <div className="absolute right-0 top-full mt-2 w-64 bg-slate-800 border border-slate-700 rounded-xl shadow-2xl shadow-black/40 overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-150">
          {/* User info header */}
          <div className="px-4 py-3 border-b border-slate-700 bg-slate-900/50">
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-9 h-9 rounded-full bg-indigo-500/30 border border-indigo-500/40 shrink-0">
                <UserCircle2 size={20} className="text-indigo-300" />
              </div>
              <div className="min-w-0">
                <p className="text-white font-semibold text-sm truncate">{empresaNombre}</p>
                {email && <p className="text-slate-400 text-xs truncate">{email}</p>}
              </div>
            </div>
          </div>

          {/* Menu items */}
          <div className="py-1.5">
            {slug === 'elcastillo' && roleFromToken(token) === 'admin' && <Link className="block px-4 py-2" onClick={() => setOpen(false)} to={'/'+slug+'/historias'}>{t('castilloBlog')}</Link>}
            {roleFromToken(token) === 'admin' && <Link
              to={`/${slug}/configuracion`}
              className={`flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                isConfigActive
                  ? 'bg-indigo-600/20 text-indigo-300'
                  : 'text-slate-300 hover:bg-slate-700 hover:text-white'
              }`}
            >
              <ShieldCheck size={16} className="shrink-0" />
              <span>{t('navbar.configuracion', 'Dispositivos Vinculados')}</span>
              {isConfigActive && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-indigo-400" />}
            </Link>}

            {/* Feedback */}
            {isAnalyticsEnabled() && (
              <button
                onClick={() => {
                  setOpen(false);
                  setFeedbackOpen(true);
                  trackEvent('feedback.abrir', { seccion: seccionDesdePath(location.pathname) });
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
              >
                <MessageSquarePlus size={16} className="shrink-0" />
                <span>{t('navbar.feedback', 'Enviar sugerencia')}</span>
              </button>
            )}

            {/* Separator */}
            <div className="my-1.5 border-t border-slate-700/60" />

            {/* Language toggle */}
            <button
              onClick={() => chooseLanguage(i18n.language === 'es' ? 'en' : 'es')}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
            >
              <Globe size={16} className="shrink-0" />
              <span>
                {i18n.language === 'es' ? appI18n.t('ui.App.switch_to_english') : appI18n.t('ui.App.cambiar_a_espa_ol')}
              </span>
              <span className="ml-auto text-xs font-bold bg-slate-700 text-slate-300 px-1.5 py-0.5 rounded">
                {i18n.language.toUpperCase()}
              </span>
            </button>

            {/* Separator */}
            <div className="my-1.5 border-t border-slate-700/60" />

            {/* Logout */}
            <button
              onClick={() => { setOpen(false); logout(); }}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-400 hover:bg-red-500/10 hover:text-red-300 transition-colors"
            >
              <LogOut size={16} className="shrink-0" />
              <span>{t('navbar.cerrar_sesion')}</span>
            </button>
          </div>
        </div>
      )}

      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </div>
  );
};

// ─── Navbar ───────────────────────────────────────────────────────────────────
const Navbar = () => {
  const location = useLocation();
  const { slug } = useParams<{ slug: string }>();
  const { empresaNombre, token } = useAuth();
  const { t } = useTranslation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pending, setPending] = useState(0);
  useEffect(() => {
    if (!slug || !token || roleFromToken(token) === 'compras') return;
    setPending(0);
    const controller = new AbortController();
    async function refresh() {
      if (document.visibilityState !== 'visible') return;
      try {
        const { data } = await api.get<{ pendientes: number }>('/ai/admin/bandeja/resumen', { signal: controller.signal });
        if (!controller.signal.aborted) setPending(data.pendientes || 0);
      } catch { /* Retry on visibility change or next interval. */ }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [slug, token]);
  const badge = pending > 0 && <span className="rounded-full bg-amber-300 px-1.5 text-xs font-bold text-amber-950"
    aria-label={t('asesor.pendingBadge', { count: pending })}>{pending}</span>;

  // Cerrar drawer al cambiar de ruta
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  // Cerrar con Escape y bloquear scroll del body cuando el drawer móvil está abierto
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  const [openGroup, setOpenGroup] = useState<string | null>(null);
  useEffect(() => setOpenGroup(null), [location.pathname]);
  function item(path: string, label: string, icon: LucideIcon, onClick?: () => void): NavigationItem {
    const to = path ? `/${slug}/${path}` : `/${slug}`;
    return { to, label, icon, onClick, active: location.pathname === to || (!!path && location.pathname.startsWith(to + '/')) };
  }
  const operation = [
    item('', t('navbar.mainPanel'), LayoutDashboard),
    item('bandeja', t('asesor.nav'), MessageSquarePlus),
    item('historial', t('navbar.historial'), History, () => trackEvent('navbar.click_historial', { from_path: location.pathname })),
    item('reportes', t('navbar.reportes'), BarChart3),
  ];
  const admin = roleFromToken(token) === 'admin';
  const groups = [
    { id: 'finance', label: t('navbar.finance'), icon: Wallet, items: admin ? [
      item('caja', t('ui.Caja.titulo'), Landmark),
      item('gastos', t('navbar.gastos'), Receipt),
      item('compras', t('perfiles.recordExpense'), ScanLine),
      item('liquidaciones', t('navbar.liquidaciones'), HandCoins),
    ] : [] },
    { id: 'workshop', label: t('navbar.workshop'), icon: Wrench, items: [
      item('inventario', t('ui.App.inventory'), Package),
      ...(admin ? [item('equipo', t('navbar.equipo'), Users)] : []),
      item('crm', t('navbar.crm'), Target),
      ...(admin && slug === 'elcastillo' ? [item('historias', t('castilloBlog'), Newspaper)] : []),
    ] },
  ].filter(group => group.items.length);
  const newEntry = item('nuevo-ingreso', t('navbar.newEntry'), Plus);
  const activeItem = [...operation, ...groups.flatMap(group => group.items), newEntry].find(item => item.active);
  const primary = 'shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500';

  return (
    <>
      <nav className="bg-slate-900 border-b border-slate-800 text-white shadow-xl sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16 items-center gap-2">
            {/* Izquierda: botón menú móvil + logo + título de sección actual en móvil */}
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(prev => !prev)}
                className="lg:hidden p-2 -ml-2 rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                aria-label={mobileOpen ? appI18n.t('ui.App.close_menu') : appI18n.t('ui.App.open_menu')}
                aria-expanded={mobileOpen}
              >
                {mobileOpen ? <X size={22} /> : <Menu size={22} />}
              </button>

              <Link
                to={`/${slug}`}
                className="flex items-center gap-2.5 shrink-0"
                aria-label={empresaNombre || 'TallerPro'}
              >
                <div className="p-2 bg-indigo-500 rounded-lg shadow-lg shadow-indigo-500/30">
                  <Gauge className="h-5 w-5 sm:h-6 sm:w-6 text-white" />
                </div>
              </Link>

              <span className="lg:hidden text-sm font-semibold text-white truncate">
                {activeItem?.label || empresaNombre || 'TallerPro'}
              </span>
            </div>

            <div className="hidden flex-1 items-center gap-1 lg:flex">
              {operation.map((item, index) => <Link key={item.to} to={item.to} onClick={item.onClick}
                aria-current={item.active ? 'page' : undefined} title={item.label}
                aria-label={item.icon === MessageSquarePlus && pending > 0 ? `${item.label} · ${t('asesor.pendingBadge', { count: pending })}` : item.label}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-sm font-medium ${item.active ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`}>
                <item.icon size={17} aria-hidden="true" />
                <span className={index ? 'hidden xl:inline' : ''}>{item.label}</span>
                {item.icon === MessageSquarePlus && badge}
              </Link>)}
              {groups.map(group => <NavigationDropdown key={group.id} {...group} open={openGroup === group.id}
                onOpenChange={open => setOpenGroup(current => open ? group.id : current === group.id ? null : current)} />)}
            </div>
            <Link to={newEntry.to} aria-current={newEntry.active ? 'page' : undefined} className={`hidden lg:flex ${primary}`}>
              <Plus size={18} aria-hidden="true" /> {newEntry.label}
            </Link>

            {/* Profile menu — always visible */}
            <ProfileMenu />
          </div>
        </div>
      </nav>

      {/* Drawer lateral móvil/tablet (< lg) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label={appI18n.t("ui.App.navigation_menu")}>
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />

          {/* Panel lateral */}
          <div className="relative w-72 max-w-[82vw] h-full bg-slate-900 border-r border-slate-800 shadow-2xl flex flex-col animate-slide-right">
            <div className="flex items-center justify-between h-16 px-4 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 bg-indigo-500 rounded-lg shadow-lg shadow-indigo-500/30 shrink-0">
                  <Gauge className="h-5 w-5 text-white" />
                </div>
                <span className="text-white font-bold text-sm truncate">
                  {empresaNombre || 'TallerPro'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
                aria-label={appI18n.t("ui.App.close_menu")}
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
              <Link to={newEntry.to} aria-current={newEntry.active ? 'page' : undefined} className={`flex ${primary}`} onClick={() => setMobileOpen(false)}>
                <Plus size={18} aria-hidden="true" /> {newEntry.label}
              </Link>
              {[{ id: 'operation', label: t('navbar.operation'), items: operation }, ...groups].map(group =>
                <section key={group.id}>
                  <h2 className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{group.label}</h2>
                  {group.items.map(item => <Link key={item.to} to={item.to}
                    aria-current={item.active ? 'page' : undefined}
                    onClick={() => { item.onClick?.(); setMobileOpen(false); }}
                    className={`flex items-center gap-2.5 rounded-xl px-2 py-2 text-sm font-medium ${item.active ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`}>
                    <item.icon size={17} aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.icon === MessageSquarePlus && badge}
                  </Link>)}
                </section>
              )}
            </div>

          </div>
        </div>
      )}
    </>
  );
};

const ProtectedLayout = () => {
  const { regionalReady } = useRegional();
  const { slug } = useParams<{ slug: string }>();
  const { token, empresaSlug, logout } = useAuth();
  // AI Chat State
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [messages, setMessages] = useState<{ role: 'user' | 'model'; parts: { text: string }[] }[]>([]);
  const location = useLocation();
  const sesionValida = !!token && (!empresaSlug || slug === empresaSlug);

  // Pageview por sección (normalizada, sin slug ni ids)
  useEffect(() => {
    if (sesionValida) trackPageview(seccionDesdePath(location.pathname));
  }, [location.pathname, sesionValida]);

  if (!token) {
    return <Navigate to={`/login`} replace />;
  }

  // Si intentan acceder a otro taller con una sesión distinta
  if (empresaSlug && slug !== empresaSlug) {
    logout();
    return <Navigate to={`/login`} replace />;
  }

  const role = roleFromToken(token);
  if (role === 'tecnico' && ['historias', 'equipo', 'configuracion', 'compras', 'gastos', 'liquidaciones', 'caja'].includes(location.pathname.split('/')[2])) {
    return <p role="alert">{appI18n.t('perfiles.denied')}</p>;
  }
  if (role === 'compras') {
    if (location.pathname !== '/' + slug + '/compras') return <Navigate to={'/' + slug + '/compras'} replace />;
    return <div className="min-h-screen bg-slate-50 px-4 py-4">
      <div className="mx-auto mb-4 flex max-w-lg justify-end">
        <button type="button" onClick={logout}>{appI18n.t('compras.logout')}</button>
      </div>
      {regionalReady && <Outlet />}
    </div>;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-indigo-200 relative">
      <Navbar />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {regionalReady && <Outlet />}
      </main>
      {role === 'admin' && <>
      {/* FAB - Botón Flotante para el Asistente */}
      <button
        onClick={() => setIsDrawerOpen(true)}
        className="fixed bottom-6 right-6 p-4 bg-indigo-600 text-white rounded-full shadow-lg hover:bg-indigo-700 hover:scale-105 transition-all z-40 group"
        title={appI18n.t("ui.App.open_virtual_assistant")}
      >
        <Sparkles size={24} className="group-hover:animate-pulse" />
      </button>

      {/* Drawer del Asistente */}
      <AIChatDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        messages={messages}
        setMessages={setMessages}
      />
      </>}
    </div>
  );
};

function ExpenseInstallMetadata() {
  const { pathname } = useLocation();
  const { token, empresaSlug } = useAuth();
  const role = roleFromToken(token);
  const installable = role !== 'tecnico' && (
    pathname === '/registrar-gasto' || (!!token && pathname === '/' + empresaSlug + '/compras')
  );
  useEffect(() => {
    if (!installable) return;
    const manifest = document.createElement('link');
    manifest.rel = 'manifest';
    manifest.href = '/registrar-gasto.webmanifest';
    const icon = document.createElement('link');
    icon.rel = 'apple-touch-icon';
    icon.href = '/gasto-192.png';
    document.head.append(manifest, icon);
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/gasto-sw.js').catch(() => {});
    }
    return () => { manifest.remove(); icon.remove(); };
  }, [installable]);
  return null;
}

function ExpenseEntry() {
  const { token, empresaSlug } = useAuth();
  const { t } = useTranslation();
  if (token && roleFromToken(token) === 'tecnico') return <p role="alert">{t('perfiles.denied')}</p>;
  if (token && empresaSlug) return <Navigate to={`/${empresaSlug}/compras`} replace />;
  const params = new URLSearchParams({ modo: 'compras' });
  try {
    const lastSlug = localStorage.getItem('taller_last_slug');
    if (lastSlug) params.set('taller', lastSlug);
  } catch { /* Storage can be disabled. */ }
  return <Navigate to={'/login?' + params} replace />;
}

function PublicChatLanding() {
  const { slug } = useParams<{ slug: string }>();
  if (!slug) return null;
  const workshopName = slug.split('-').filter(Boolean).map(part => part[0].toUpperCase() + part.slice(1)).join(' ');
  return <main className="mx-auto max-w-2xl p-8">
    <h1 className="text-2xl font-bold">{workshopName}</h1>
    <PublicAIChatbot key={slug} empresaSlug={slug} workshopName={workshopName} />
  </main>;
}

function App() {
  // Refresh route elements and their localized labels on language changes.
  useTranslation();

  return (
    <AuthProvider>
      <BrowserRouter>
        <ExpenseInstallMetadata />
        <Routes>
          {/* Global entry point */}
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="/registrar-gasto" element={<ExpenseEntry />} />
          <Route path="/login" element={<Login />} />
          <Route path="/seguimiento/visita" element={<SeguimientoCliente />} />
          <Route path="/registro/ejemplo" element={<RegistroEjemplo />} />
          <Route path="/registro" element={<Registro />} />
          <Route path="/kiosco/:slug" element={<Kiosco />} />
          <Route path="/chat/:slug" element={<PublicChatLanding />} />

          <Route path="/:slug" element={<ProtectedLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="nuevo-ingreso" element={<NuevoIngreso />} />
            <Route path="diagnostico/:id" element={<Diagnostico />} />
            <Route path="checkout/:id" element={<Checkout />} />
            <Route path="historial" element={<Historial />} />
            <Route path="historial/:id" element={<HistorialDetalle />} />
            <Route path="reportes" element={<Reportes />} />
            <Route path="equipo" element={<Equipo />} />
            <Route path="liquidaciones" element={<ReporteLiquidaciones />} />
            <Route path="crm" element={<CRM />} />
            <Route path="bandeja" element={<BandejaAsesor />} />
            <Route path="compras" element={<Compras />} />
            <Route path="historias" element={<Editor />} />
            <Route path="configuracion" element={<Configuracion />} />
            <Route path="configuracion/cuentas" element={<Configuracion cuentas />} />
            <Route path="caja" element={<Caja />} />
            <Route path="gastos" element={<Gastos />} />
            <Route path="inventario" element={<Inventario />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
