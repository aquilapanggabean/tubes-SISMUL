import { useState, type ReactNode } from 'react';
import {
  Activity,
  BookOpen,
  Camera,
  FlaskConical,
  History,
  LayoutDashboard,
  Menu,
  ScanLine,
  X,
} from 'lucide-react';
import type { CameraStatus, HealthResponse } from '../types/api';
import { getCameraStatusLabel } from '../utils/formatters';

export type AppRoute =
  | '/'
  | '/live-scan'
  | '/analyze'
  | '/experiments'
  | '/history'
  | '/methodology'
  | `/results/${string}`;

interface NavItem {
  path: AppRoute;
  label: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard },
  { path: '/live-scan', label: 'Live Scan', icon: Camera },
  { path: '/analyze', label: 'Analisis', icon: ScanLine },
  { path: '/experiments', label: 'Eksperimen', icon: FlaskConical },
  { path: '/history', label: 'Riwayat', icon: History },
  { path: '/methodology', label: 'Metodologi', icon: BookOpen },
];

interface AppShellProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  health: HealthResponse | null;
  healthError: boolean;
  cameraStatus: CameraStatus;
  pageTitle: string;
  pageSubtitle?: string;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
  children: ReactNode;
}

export function AppShell({
  currentPath,
  onNavigate,
  health,
  healthError,
  cameraStatus,
  pageTitle,
  pageSubtitle,
  primaryActionLabel = 'Mulai Pemindaian',
  onPrimaryAction,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isNavActive = (itemPath: string) => {
    if (itemPath === '/') return currentPath === '/';
    if (itemPath === '/history' && currentPath.startsWith('/results/')) return true;
    return currentPath === itemPath;
  };

  const camInfo = getCameraStatusLabel(cameraStatus);
  const backendConnected = Boolean(health && health.status === 'ok' && !healthError);
  const isBrowserMode = health?.mode === 'browser';

  const handleNavClick = (path: string) => {
    setMobileMenuOpen(false);
    onNavigate(path);
  };

  const renderNavList = () => (
    <nav aria-label="Navigasi utama" className="flex flex-col gap-1 px-3 py-4">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = isNavActive(item.path);
        return (
          <a
            key={item.path}
            href={item.path}
            onClick={(e) => {
              e.preventDefault();
              handleNavClick(item.path);
            }}
            aria-current={active ? 'page' : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-[#14532D] text-white'
                : 'text-[#374151] hover:bg-[#EEF1EC] hover:text-[#111827]'
            }`}
          >
            <Icon
              className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-[#6B7280]'}`}
              aria-hidden="true"
            />
            <span>{item.label}</span>
          </a>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#F4F5F3] text-[#111827] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col lg:border-r lg:border-[#E2E6DF] lg:bg-white">
        <div className="flex h-14 items-center gap-2.5 border-b border-[#E2E6DF] px-5">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#14532D] text-xs font-bold text-white"
            aria-hidden="true"
          >
            R
          </div>
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleNavClick('/');
            }}
            className="font-display text-base font-bold tracking-tight text-[#111827] whitespace-nowrap"
          >
            RIPEN
          </a>
        </div>

        <div className="flex-1 overflow-y-auto">{renderNavList()}</div>

        {/* Real Operational Status Footer inside Sidebar */}
        <div className="border-t border-[#E2E6DF] bg-[#FAFBF9] px-4 py-3.5 text-xs">
          <p className="font-medium text-[#374151]">Status Perangkat</p>
          <div className="mt-2 space-y-1.5 text-[#4B5563]">
            <div className="flex items-center justify-between gap-2">
              <span>Pipeline Engine</span>
              <span
                className={`font-medium ${
                  backendConnected ? 'text-[#166534]' : 'text-[#B91C1C]'
                }`}
              >
                {backendConnected
                  ? isBrowserMode
                    ? 'Mode Browser'
                    : 'API Server'
                  : 'Offline'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Kamera</span>
              <span
                className={`font-medium ${
                  camInfo.tone === 'success'
                    ? 'text-[#166534]'
                    : camInfo.tone === 'error'
                      ? 'text-[#B91C1C]'
                      : camInfo.tone === 'warning'
                        ? 'text-[#B45309]'
                        : 'text-[#4B5563]'
                }`}
              >
                {camInfo.label}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Pemroses Video</span>
              <span className="font-mono-num text-[#374151]">
                {health ? (isBrowserMode ? 'Web Canvas' : health.ffmpegAvailable ? 'FFmpeg' : 'Tidak ada') : '—'}
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Slide-Over Navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Menu Navigasi">
          <div
            className="fixed inset-0 bg-black/35"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 max-w-[80vw] flex-col border-r border-[#E2E6DF] bg-white">
            <div className="flex h-14 items-center justify-between border-b border-[#E2E6DF] px-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#14532D] text-xs font-bold text-white">
                  R
                </div>
                <span className="font-display text-base font-bold text-[#111827]">RIPEN</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu navigasi"
                className="flex h-9 w-9 items-center justify-center rounded-md text-[#4B5563] hover:bg-[#F3F4F6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderNavList()}</div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Topbar (3 zones) */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#E2E6DF] bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#E2E6DF] text-[#374151] hover:bg-[#F4F5F3] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate font-display text-base font-semibold text-[#111827] sm:text-lg">
                  {pageTitle}
                </h1>
              </div>
              {pageSubtitle && (
                <p className="hidden truncate text-xs text-[#6B7280] sm:block">{pageSubtitle}</p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3 sm:gap-4">
            {/* Concise Real Status Readout (hidden on very narrow screens, shown in sidebar/dashboard) */}
            <div className="hidden items-center gap-2 text-xs text-[#4B5563] md:flex">
              <Activity
                className={`h-3.5 w-3.5 ${
                  backendConnected ? 'text-[#166534]' : 'text-[#DC2626]'
                }`}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap">
                {backendConnected
                  ? isBrowserMode
                    ? 'Mode Browser'
                    : 'API Aktif'
                  : 'API Offline'}
              </span>
              <span aria-hidden="true" className="text-[#D1D5DB]">
                ·
              </span>
              <span className="whitespace-nowrap">{camInfo.label}</span>
            </div>

            <button
              type="button"
              onClick={() => {
                if (onPrimaryAction) {
                  onPrimaryAction();
                } else {
                  onNavigate('/live-scan');
                }
              }}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#14532D] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#166534] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14532D] whitespace-nowrap shrink-0"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{primaryActionLabel}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-5 sm:px-6 lg:py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
