import { formatWIB } from '@ann/shared';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { BrandLogo } from '../BrandLogo';
import { AuthImage } from './AuthImage';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  adminOnly?: boolean;
  note?: string;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/admin', label: 'Dashboard', icon: 'dashboard', adminOnly: true },
  { to: '/admin/events', label: 'Events', icon: 'event', adminOnly: true },
  { to: '/admin/restaurants', label: 'Restaurants', icon: 'restaurant', adminOnly: true },
  { to: '/admin/guests', label: 'Guests & QR', icon: 'qr_code_2', adminOnly: true },
  { to: '/admin/assignments', label: 'Staff & Bookings', icon: 'groups' },
  { to: '/admin/layouts', label: 'Layout Editor', icon: 'grid_view' },
  { to: '/admin/payments', label: 'Sales & Payments', icon: 'payments', adminOnly: true },
  { to: '/admin/purchases', label: 'Purchases', icon: 'shopping_bag', adminOnly: true },
  { to: '/admin/assets', label: 'Assets', icon: 'inventory_2', adminOnly: true },
  { to: '/admin/users', label: 'Users', icon: 'manage_accounts', adminOnly: true },
  { to: '/admin/cms', label: 'Landing CMS', icon: 'web', adminOnly: true },
  { to: '/admin/reports', label: 'Reports', icon: 'assessment', adminOnly: true },
];

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

interface AdminLayoutProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}

export function AdminLayout({ title, subtitle, actions, children }: AdminLayoutProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [nowWIB, setNowWIB] = useState(() => formatWIB(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => setNowWIB(formatWIB(new Date())), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const isAdmin = user?.role === 'admin';
  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);

  const sidebarContent = (
    <div className="flex flex-col justify-between h-full px-4 py-5">
      <div className="flex flex-col min-h-0 flex-1">
        <div className="px-2 mb-6 flex items-center justify-between gap-2">
          <Link to={isAdmin ? '/admin' : '/admin/layouts'} className="inline-flex">
            <BrandLogo size="sm" />
          </Link>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
              close
            </span>
          </button>
        </div>

        <nav aria-label="Admin navigation" className="flex-1 overflow-y-auto space-y-0.5 pr-1">
          {visibleItems.map((item) => {
            const active =
              item.to === '/admin'
                ? location.pathname === '/admin'
                : location.pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center justify-between gap-2 min-h-[42px] px-3 rounded-lg text-sm transition-colors ${
                  active
                    ? 'bg-inverse-surface text-inverse-primary font-semibold'
                    : 'text-on-surface-variant font-medium hover:bg-surface-container-high hover:text-inverse-surface'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.note && (
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                      active
                        ? 'bg-white/15 text-white'
                        : 'bg-surface-container-high text-on-surface-variant'
                    }`}
                  >
                    {item.note}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="mt-5 pt-4 border-t border-sand space-y-3 shrink-0">
        <Link
          to="/app/seat"
          className="flex items-center justify-between min-h-[42px] px-3 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-inverse-surface text-xs font-semibold transition-colors"
        >
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="material-symbols-outlined text-secondary text-[18px]">
              smartphone
            </span>
            Field Operations
          </span>
          <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
            arrow_forward
          </span>
        </Link>

        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <AuthImage
              src={user?.photoUrl}
              alt={user?.name ?? 'Staff avatar'}
              width={36}
              height={36}
              className="w-9 h-9 rounded-full object-cover border border-sand shrink-0"
              fallback={
                <div className="w-9 h-9 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center text-xs font-bold shrink-0">
                  {getInitials(user?.name ?? 'A')}
                </div>
              }
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-inverse-surface truncate">{user?.name}</p>
              <p className="text-[11px] text-on-surface-variant capitalize">{user?.role}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            title="Sign out"
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-inverse-surface transition-colors"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
              logout
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface-container text-on-surface flex">
      {/* Desktop sidebar */}
      <aside className="no-print hidden lg:block fixed top-0 left-0 w-64 h-screen bg-surface-container-low border-r border-sand z-30">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {drawerOpen && (
        <div
          className="no-print fixed inset-0 z-40 lg:hidden bg-inverse-surface/40"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <aside className="w-72 max-w-[85vw] h-full bg-surface-container-low border-r border-sand shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="print-reset-layout flex-1 lg:ml-64 min-w-0 flex flex-col min-h-screen">
        <header className="no-print sticky top-0 z-20 bg-surface-container-low border-b border-sand px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-sand bg-surface-container-lowest text-inverse-surface"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                menu
              </span>
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h1 className="font-headline font-bold text-xl sm:text-2xl tracking-tight text-inverse-surface truncate">
                  {title}
                </h1>
                <span className="text-xs font-medium text-on-surface-variant tabular-nums">
                  {nowWIB}
                </span>
              </div>
              {subtitle && (
                <p className="text-xs text-on-surface-variant mt-0.5">{subtitle}</p>
              )}
            </div>
          </div>

          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>

        <main className="print-reset-layout flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6">{children}</main>
      </div>
    </div>
  );
}
