import React, { useState } from 'react';
import { ShellNotice } from './AppShell';

/**
 * Declared-capabilities panel (L1 Control / L7 Interface).
 *
 * Renders `GET /api/factory/capabilities` — the same manifest README and the
 * evidence page are generated from. The route is tenant-authenticated (it is
 * not in the public path list), so this panel takes the operator's credential
 * exactly like `LoopControlPanel` does: component state only, never written to
 * localStorage, sessionStorage, a cookie, or the URL, and dropped on unmount.
 *
 * States: idle (empty), loading, error (server message, per the error
 * contract), unavailable (refused credential), and empty (manifest with no
 * entries). A blocked entry names its owner; a live entry names the command
 * or route that proves it. Nothing here is hardcoded: if the server changes
 * the manifest, this panel changes with it.
 */

interface CapabilityEntry {
  id: string;
  title: string;
  status: 'live' | 'planned' | 'blocked';
  summary: string;
  proves?: string;
  owner?: string;
}

interface ManifestResponse {
  status: string;
  count: number;
  live: number;
  capabilities: CapabilityEntry[];
}

type PanelState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'unavailable'; detail: string }
  | { kind: 'error'; detail: string }
  | { kind: 'ready'; live: number; count: number; capabilities: CapabilityEntry[] };

export function CapabilitiesPanel(): React.ReactElement {
  const [tenantId, setTenantId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [state, setState] = useState<PanelState>({ kind: 'idle' });

  const ready = Boolean(tenantId.trim() && apiKey.trim());

  async function load(): Promise<void> {
    setState({ kind: 'loading' });
    try {
      const response = await fetch('/api/factory/capabilities', {
        headers: { 'x-api-key': apiKey, 'x-tenant-id': tenantId },
      });
      const body = (await response.json().catch(() => ({}))) as Partial<ManifestResponse> & {
        code?: string;
        message?: string;
      };
      if (response.status === 401 || response.status === 403) {
        setState({
          kind: 'unavailable',
          detail: 'The server refused this credential. Enter an authorized tenant credential.',
        });
        return;
      }
      if (!response.ok || body.status !== 'success' || !Array.isArray(body.capabilities)) {
        setState({
          kind: 'error',
          detail: String(body.message || body.code || `Request failed (${response.status})`),
        });
        return;
      }
      setState({
        kind: 'ready',
        live: Number(body.live ?? body.capabilities.filter((c) => c.status === 'live').length),
        count: Number(body.count ?? body.capabilities.length),
        capabilities: body.capabilities,
      });
    } catch (err) {
      setState({ kind: 'error', detail: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-white font-semibold text-sm">Declared Capabilities</span>
        {state.kind === 'ready' ? (
          <span className="text-[11px] font-mono text-slate-400">
            {state.live} live · {state.count - state.live} blocked
          </span>
        ) : null}
      </div>
      <p className="text-xs text-slate-400">
        Read from the running server, not from documentation. Every live entry names its proof; every
        blocked entry names its owner.
      </p>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          className="flex-1 bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs font-mono text-slate-200"
          placeholder="tenant id"
          value={tenantId}
          onChange={(e) => setTenantId(e.target.value)}
          autoComplete="off"
        />
        <input
          className="flex-1 bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs font-mono text-slate-200"
          placeholder="api key"
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          autoComplete="off"
        />
        <button
          onClick={load}
          disabled={!ready || state.kind === 'loading'}
          className="px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium transition"
        >
          {state.kind === 'loading' ? 'Loading…' : 'Load'}
        </button>
      </div>

      {state.kind === 'idle' ? (
        <ShellNotice kind="empty" title="No manifest loaded yet." detail="Enter a tenant credential and load." />
      ) : null}
      {state.kind === 'loading' ? <ShellNotice kind="loading" title="Reading the capability manifest…" /> : null}
      {state.kind === 'unavailable' ? (
        <ShellNotice kind="unavailable" title="Credential refused." detail={state.detail} />
      ) : null}
      {state.kind === 'error' ? <ShellNotice kind="error" title="Capabilities unavailable." detail={state.detail} /> : null}
      {state.kind === 'ready' && state.capabilities.length === 0 ? (
        <ShellNotice kind="empty" title="The server returned an empty manifest." />
      ) : null}
      {state.kind === 'ready' && state.capabilities.length > 0 ? (
        <div className="space-y-2 text-xs max-h-96 overflow-y-auto">
          {state.capabilities.map((entry) => (
            <div key={entry.id} className="bg-slate-950 p-3 rounded-lg border border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">{entry.title}</span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-mono border ${
                    entry.status === 'live'
                      ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                      : 'bg-amber-950 text-amber-300 border-amber-800'
                  }`}
                >
                  {entry.status}
                </span>
              </div>
              <p className="text-slate-400 mt-1 leading-relaxed">{entry.summary}</p>
              {entry.status === 'live' && entry.proves ? (
                <p className="font-mono text-[11px] text-indigo-300 mt-1">proves: {entry.proves}</p>
              ) : null}
              {entry.status !== 'live' && entry.owner ? (
                <p className="font-mono text-[11px] text-amber-300 mt-1">owner: {entry.owner}</p>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
