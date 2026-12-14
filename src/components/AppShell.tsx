import React from 'react';
import { Boxes, RefreshCw, ShieldCheck } from 'lucide-react';

/**
 * Mission Control application shell (L7 Interface).
 *
 * Layout owner for the web surface: sticky brand bar (server-reported version,
 * readiness badge, refresh), tab navigation, main content area, and an overlay
 * slot for fixed modals. Ported from the Stitch reference layout
 * (`proposed UI from Stitch/stitch_product_ui_enhancement/code.html`), which
 * stays a reference only and is never served.
 *
 * The shell fetches nothing and invents nothing. Every value arrives as props
 * from callers wired to real APIs: `version` comes from
 * `GET /api/factory/health`, `readiness` from the same payload, and tab content
 * from each tab's own data path. Before the first health poll succeeds the
 * shell says `connecting` and `unknown`, never a placeholder fact.
 */

type ShellReadiness = 'healthy' | 'degraded' | 'unhealthy' | 'connecting';

export interface ShellTab {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface AppShellProps {
  /** Server-reported build version. `'unknown'` until the first health poll. */
  version: string;
  readiness: ShellReadiness;
  refreshing: boolean;
  onRefresh: () => void;
  tabs: ShellTab[];
  activeTab: string;
  onTabChange: (id: string) => void;
  children: React.ReactNode;
  /** Fixed overlays (modals) rendered inside the root, after `<main>`. */
  overlay?: React.ReactNode;
}

function readinessDot(readiness: ShellReadiness): string {
  if (readiness === 'healthy') return 'bg-emerald-400';
  if (readiness === 'unhealthy') return 'bg-rose-400';
  if (readiness === 'degraded') return 'bg-amber-400';
  return 'bg-slate-500';
}

function readinessLabel(readiness: ShellReadiness): string {
  if (readiness === 'connecting') return 'Readiness: connecting…';
  return `Readiness: ${readiness}`;
}

export const AppShell: React.FC<AppShellProps> = ({
  version,
  readiness,
  refreshing,
  onRefresh,
  tabs,
  activeTab,
  onTabChange,
  children,
  overlay,
}) => {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-indigo-500 selection:text-white">
      {/* Top Enterprise Control Bar */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md px-6 py-4 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <Boxes className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-semibold text-lg tracking-tight text-white">SOFTWARE FACTORY</h1>
                <span
                  className="px-2 py-0.5 rounded text-[11px] font-mono font-medium bg-indigo-950 text-indigo-300 border border-indigo-800"
                  title="Version reported by the running server, read from its own package.json"
                >
                  v{version}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Multi-Tenant B2B SaaS Control Plane • Node runtime • Durable ledger + Gemini Structured AI
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700/80 text-xs">
              <span className={`w-2 h-2 rounded-full ${readinessDot(readiness)} animate-pulse`}></span>
              <span className="text-slate-300 font-mono">{readinessLabel(readiness)}</span>
            </div>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700/80 text-xs">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
              <span className="text-slate-300 font-mono">Zero Conflation: Enforced</span>
            </div>
            <button
              onClick={onRefresh}
              disabled={refreshing}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 hover:text-white transition"
              title="Refresh Engine Telemetry"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-indigo-400' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Navigation Sub-header */}
      <div className="border-b border-slate-800 bg-slate-900/40 px-6">
        <div className="max-w-7xl mx-auto flex gap-2 overflow-x-auto py-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onTabChange(tab.id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-all ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 space-y-6">{children}</main>

      {overlay}
    </div>
  );
};

export type ShellNoticeKind = 'loading' | 'empty' | 'error' | 'unavailable';

/**
 * Shared status surface for panel states. Every tab content area renders one of
 * these instead of inventing data while a request is in flight, when it returns
 * nothing, when it fails, or when the capability behind it is operator-blocked.
 */
export function ShellNotice({
  kind,
  title,
  detail,
}: {
  kind: ShellNoticeKind;
  title: string;
  detail?: string;
}): React.ReactElement {
  const badge =
    kind === 'error'
      ? 'bg-rose-950 text-rose-300 border-rose-800'
      : kind === 'unavailable'
        ? 'bg-amber-950 text-amber-300 border-amber-800'
        : 'bg-slate-900 text-slate-300 border-slate-700';
  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-6 text-center space-y-2" role="status">
      <span className={`inline-block text-[11px] font-mono px-2 py-0.5 rounded border ${badge}`}>{kind}</span>
      <p className="text-sm text-slate-200">{title}</p>
      {detail ? <p className="text-xs text-slate-400">{detail}</p> : null}
    </div>
  );
}
