import React, { useState } from 'react';
import { getCapabilities, type CapabilityEntry } from '../services/factoryApi';

/**
 * Declared-capabilities panel (L1 Control / L7 Interface).
 *
 * Renders `GET /api/factory/capabilities` — the same manifest README is
 * generated from. The route is tenant-authenticated, so the panel takes the
 * operator's credential exactly like `LoopControlPanel` does: component state
 * only, never persisted, dropped on unmount.
 *
 * Idle, loading, refused, failed, and empty states render inline banners in
 * the cockpit's own `role="alert"` style. A live entry names its proof; a
 * blocked entry names its owner. Nothing here is hardcoded: if the server
 * changes the manifest, this panel changes with it.
 */
export function CapabilitiesPanel(): React.ReactElement {
  const [tenantId, setTenantId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [entries, setEntries] = useState<CapabilityEntry[] | null>(null);
  const [liveCount, setLiveCount] = useState(0);

  const ready = Boolean(tenantId.trim() && apiKey.trim());

  async function load(): Promise<void> {
    setLoading(true);
    setNotice(null);
    try {
      const manifest = await getCapabilities(tenantId, apiKey);
      if (manifest.status !== 'success' || !Array.isArray(manifest.capabilities)) {
        setEntries(null);
        setNotice({ kind: 'error', text: 'Capabilities endpoint answered without a manifest.' });
        return;
      }
      setEntries(manifest.capabilities);
      setLiveCount(manifest.capabilities.filter((entry) => entry.status === 'live').length);
    } catch (err) {
      setEntries(null);
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Capabilities request failed.' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-white font-semibold text-sm">Declared Capabilities</span>
        {entries !== null ? (
          <span className="text-[11px] font-mono text-slate-400">
            {liveCount} live · {entries.length - liveCount} blocked
          </span>
        ) : null}
      </div>
      <p className="text-xs text-slate-400">
        Read from the running server, not from documentation. Every live entry names its proof; every blocked
        entry names its owner.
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
          disabled={!ready || loading}
          className="px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium transition"
        >
          {loading ? 'Loading…' : 'Load'}
        </button>
      </div>

      {notice ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-800/70 bg-rose-950/30 px-4 py-3 text-xs text-rose-200"
        >
          <p className="font-semibold">{notice.text}</p>
        </div>
      ) : null}
      {entries !== null && entries.length === 0 && !notice ? (
        <div role="status" className="text-xs text-slate-400">
          The server returned an empty manifest.
        </div>
      ) : null}
      {entries !== null && entries.length > 0 ? (
        <div className="space-y-2 text-xs max-h-96 overflow-y-auto">
          {entries.map((entry) => (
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
