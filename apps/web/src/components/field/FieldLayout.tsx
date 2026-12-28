import { formatWIBTime } from '@ann/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useFieldEvent } from '../../context/FieldEventContext';
import { BrandLogo } from '../BrandLogo';

interface FieldLayoutProps {
  children: ReactNode;
  showEventBar?: boolean;
  maxWidthClass?: string;
  mainClassName?: string;
}

const NAV_TABS = [
  { to: '/app/seat', label: 'Seat', icon: 'event_seat', match: (p: string) => p.startsWith('/app/seat') },
  { to: '/app/map', label: 'Map', icon: 'map', match: (p: string) => p.startsWith('/app/map') },
  {
    to: '/app/attendance',
    label: 'Attendance',
    icon: 'how_to_reg',
    match: (p: string) => p.startsWith('/app/attendance'),
  },
  {
    to: '/app/upcoming',
    label: 'Events',
    icon: 'calendar_month',
    match: (p: string) => p.startsWith('/app/upcoming') || p.startsWith('/app/book'),
  },
];

export function FieldLayout({
  children,
  showEventBar = false,
  maxWidthClass = 'max-w-lg',
  mainClassName = '',
}: FieldLayoutProps) {
  const { user, logout } = useAuth();
  const { events, activeEvent, setActiveEventId, uploads } = useFieldEvent();
  const location = useLocation();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const failedUploadsCount = Object.values(uploads).filter((u) => u.status === 'failed').length;
  const uploadingCount = Object.values(uploads).filter((u) => u.status === 'uploading').length;

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [menuOpen]);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-screen bg-surface-container text-on-surface flex flex-col">
      <header className="sticky top-0 z-40 bg-surface-container-low border-b border-sand">
        <div className="max-w-5xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/app/seat" className="shrink-0">
              <BrandLogo size="sm" />
            </Link>
            {showEventBar && activeEvent && (
              <>
                <div className="hidden sm:block h-6 w-px bg-sand shrink-0" />
                <div className="hidden sm:flex flex-col min-w-0">
                  <span className="font-headline font-bold text-xs text-inverse-surface truncate max-w-[200px]">
                    {activeEvent.name}
                  </span>
                  <span className="text-[11px] text-on-surface-variant truncate max-w-[200px] tabular-nums">
                    {activeEvent.restaurantName} · {formatWIBTime(activeEvent.eventAt)}
                  </span>
                </div>
              </>
            )}
          </div>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1">
            {NAV_TABS.map((tab) => {
              const active = tab.match(location.pathname);
              return (
                <Link
                  key={tab.to}
                  to={tab.to}
                  className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl text-sm transition-colors ${
                    active
                      ? 'bg-secondary-container text-on-secondary-container font-semibold'
                      : 'text-on-surface-variant font-medium hover:bg-surface-container hover:text-inverse-surface'
                  }`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                    {tab.icon}
                  </span>
                  <span>{tab.label}</span>
                  {tab.to === '/app/attendance' && (failedUploadsCount > 0 || uploadingCount > 0) && (
                    <span
                      className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold tabular-nums ${
                        failedUploadsCount > 0
                          ? 'bg-status-danger text-white'
                          : 'bg-status-warning text-white'
                      }`}
                    >
                      {failedUploadsCount > 0 ? failedUploadsCount : uploadingCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div ref={menuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-label="Account menu"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-full bg-secondary-container text-on-secondary-container text-xs font-semibold capitalize hover:bg-tertiary-container transition-colors"
            >
              <span>{user?.role ?? 'Staff'}</span>
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                {menuOpen ? 'expand_less' : 'expand_more'}
              </span>
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-60 rounded-xl bg-surface-container-lowest border border-sand shadow-lg py-2 z-50"
              >
                <div className="px-4 py-2 border-b border-sand/70">
                  <p className="text-sm font-semibold text-inverse-surface truncate">{user?.name}</p>
                  <p className="text-xs text-on-surface-variant truncate">@{user?.username}</p>
                </div>

                <div className="py-1">
                  <Link
                    role="menuitem"
                    to="/app/book"
                    className="flex items-center gap-2.5 min-h-[44px] px-4 text-sm text-on-surface hover:bg-surface-container transition-colors"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-secondary">
                      event_available
                    </span>
                    Book Event
                  </Link>

                  {(user?.role === 'admin' || user?.role === 'leader') && (
                    <>
                      <Link
                        role="menuitem"
                        to="/admin/assignments"
                        className="flex items-center gap-2.5 min-h-[44px] px-4 text-sm text-on-surface hover:bg-surface-container transition-colors"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-secondary">
                          groups
                        </span>
                        Staff &amp; Bookings
                      </Link>
                      <Link
                        role="menuitem"
                        to="/admin/layouts"
                        className="flex items-center gap-2.5 min-h-[44px] px-4 text-sm text-on-surface hover:bg-surface-container transition-colors"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-secondary">
                          grid_view
                        </span>
                        Layout Editor
                      </Link>
                    </>
                  )}

                  {user?.role === 'admin' && (
                    <Link
                      role="menuitem"
                      to="/admin"
                      className="flex items-center gap-2.5 min-h-[44px] px-4 text-sm text-on-surface hover:bg-surface-container transition-colors"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-secondary">
                        dashboard
                      </span>
                      Admin Console
                    </Link>
                  )}
                </div>

                <div className="pt-1 border-t border-sand/70">
                  <button
                    role="menuitem"
                    type="button"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 min-h-[44px] px-4 text-sm font-semibold text-status-danger hover:bg-status-danger-bg/60 transition-colors"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                      logout
                    </span>
                    Sign Out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {showEventBar && events.length > 1 && (
          <div className="max-w-5xl mx-auto px-4 pb-2.5">
            <label htmlFor="field-event-switcher" className="sr-only">
              Select active event
            </label>
            <select
              id="field-event-switcher"
              value={activeEvent?.id ?? ''}
              onChange={(e) => setActiveEventId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-surface-container-lowest border border-sand text-xs font-semibold text-inverse-surface focus:outline-none focus:ring-2 focus:ring-secondary"
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name} ({ev.restaurantName}, {formatWIBTime(ev.eventAt)})
                </option>
              ))}
            </select>
          </div>
        )}
      </header>

      <main className={`flex-1 w-full mx-auto px-4 pt-4 pb-24 md:pb-8 ${maxWidthClass} ${mainClassName}`}>
        {children}
      </main>

      <nav
        aria-label="Bottom navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface-container-low border-t border-sand px-2 py-1.5"
      >
        <div className="max-w-lg mx-auto grid grid-cols-4 gap-1">
          {NAV_TABS.map((tab) => {
            const active = tab.match(location.pathname);
            return (
              <Link
                key={tab.to}
                to={tab.to}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center min-h-[48px] px-2 py-1 rounded-xl transition-colors ${
                  active
                    ? 'bg-secondary-container text-on-secondary-container font-semibold'
                    : 'text-on-surface-variant hover:bg-surface-container hover:text-inverse-surface'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined text-[20px]"
                  style={active ? { fontVariationSettings: "'FILL' 1" } : undefined}
                >
                  {tab.icon}
                </span>
                <span className="text-[11px] font-medium mt-0.5 leading-tight">{tab.label}</span>
                {tab.to === '/app/attendance' && (failedUploadsCount > 0 || uploadingCount > 0) && (
                  <span
                    className={`absolute top-1 right-2.5 inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-bold tabular-nums ${
                      failedUploadsCount > 0
                        ? 'bg-status-danger text-white'
                        : 'bg-status-warning text-white'
                    }`}
                  >
                    {failedUploadsCount > 0 ? failedUploadsCount : uploadingCount}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
