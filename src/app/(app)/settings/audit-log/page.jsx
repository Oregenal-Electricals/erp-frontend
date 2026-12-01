'use client';
import { useState, useEffect, useCallback } from 'react';
import AppLayout from '@/components/layout/AppLayout';

const API = process.env.NEXT_PUBLIC_API_URL;
function getToken() { if (typeof window !== 'undefined') return localStorage.getItem('erp_token'); }
async function api(path) {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message || 'Request failed');
  return data;
}
const listOf = d => Array.isArray(d) ? d : (d?.data || []);

const ACTIONS = ['CREATE', 'UPDATE', 'DELETE', 'VIEW', 'ACTIVATE', 'DEACTIVATE'];
const ACTION_COLORS = {
  CREATE: 'bg-green-100 text-green-700',
  UPDATE: 'bg-blue-100 text-blue-700',
  DELETE: 'bg-red-100 text-red-700',
  VIEW: 'bg-gray-100 text-gray-600',
  ACTIVATE: 'bg-emerald-100 text-emerald-700',
  DEACTIVATE: 'bg-orange-100 text-orange-700',
};

const fmtDateTime = d => d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const fmtTable = t => t ? t.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : '—';
const nameOf = u => { if (!u) return null; const n = `${u.firstName || ''} ${u.lastName || ''}`.trim(); return n || u.email || null; };

export default function AuditLogPage() {
  const [entries, setEntries] = useState([]);
  const [tables, setTables] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState(null);

  const [search, setSearch] = useState('');
  const [tableName, setTableName] = useState('');
  const [action, setAction] = useState('');
  const [changedBy, setChangedBy] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    api('/audit-log/tables').then(setTables).catch(() => {});
    // Best-effort - a role with AUDIT_VIEW but not USER_VIEW still gets a
    // working log, just without names in the "Changed By" dropdown (the
    // log entries themselves still resolve and show names either way).
    api('/users?limit=200').then(d => setUsers(listOf(d))).catch(() => {});
  }, []);

  const fetchList = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ page, limit: 50 });
      if (search) params.set('search', search);
      if (tableName) params.set('tableName', tableName);
      if (action) params.set('action', action);
      if (changedBy) params.set('changedBy', changedBy);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const d = await api(`/audit-log?${params}`);
      setEntries(listOf(d));
      setTotalPages(d?.totalPages || 1);
      setTotal(d?.total ?? listOf(d).length);
    } catch (e) { setError(e.message || 'Could not load the audit log'); setEntries([]); }
    setLoading(false);
  }, [page, search, tableName, action, changedBy, from, to]);
  useEffect(() => { fetchList(); }, [fetchList]);

  const hasFilters = search || tableName || action || changedBy || from || to;
  function clearFilters() {
    setSearch(''); setTableName(''); setAction(''); setChangedBy(''); setFrom(''); setTo(''); setPage(1);
  }

  return (
    <AppLayout>
      <div className="p-6 max-w-7xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Audit Log</h1>
          <p className="text-gray-500 text-sm mt-1">Every create, update and delete across the system - what happened, when, and who did it. Read-only.</p>
        </div>

        {error && <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2">{error}</div>}

        <div className="bg-white rounded-xl shadow-sm border border-gray-200 mb-4">
          <div className="p-4 flex flex-wrap gap-3 items-end">
            <div className="flex-1 min-w-48">
              <label className="block text-xs text-gray-500 mb-1">Search</label>
              <input className="border rounded-lg px-3 py-2 text-sm w-full" placeholder="Document number, reason..." value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Module</label>
              <select className="border rounded-lg px-3 py-2 text-sm" value={tableName} onChange={e => { setTableName(e.target.value); setPage(1); }}>
                <option value="">All Modules</option>
                {tables.map(t => <option key={t} value={t}>{fmtTable(t)}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Action</label>
              <select className="border rounded-lg px-3 py-2 text-sm" value={action} onChange={e => { setAction(e.target.value); setPage(1); }}>
                <option value="">All Actions</option>
                {ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Changed By</label>
              <select className="border rounded-lg px-3 py-2 text-sm" value={changedBy} onChange={e => { setChangedBy(e.target.value); setPage(1); }}>
                <option value="">Anyone</option>
                {users.map(u => <option key={u.id} value={u.id}>{nameOf(u) || u.email}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">From</label>
              <input type="date" className="border rounded-lg px-3 py-2 text-sm" value={from} onChange={e => { setFrom(e.target.value); setPage(1); }} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">To</label>
              <input type="date" className="border rounded-lg px-3 py-2 text-sm" value={to} onChange={e => { setTo(e.target.value); setPage(1); }} />
            </div>
            {hasFilters && <button onClick={clearFilters} className="px-3 py-2 text-xs text-gray-500 hover:text-gray-700 underline">Clear filters</button>}
            <span className="text-sm text-gray-500 ml-auto self-center whitespace-nowrap">{total} entries</span>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-gray-200">
          {loading ? (
            <div className="text-center py-12 text-gray-400">Loading...</div>
          ) : entries.length === 0 ? (
            <div className="text-center py-12 text-gray-400">{hasFilters ? 'No audit entries match these filters.' : 'No audit entries yet.'}</div>
          ) : entries.map(e => (
            <div key={e.id} className="border-b last:border-0">
              <button onClick={() => setExpandedId(expandedId === e.id ? null : e.id)} className="w-full flex items-center justify-between gap-3 px-4 py-3 hover:bg-gray-50 text-left flex-wrap">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="text-xs text-gray-400 w-40 flex-shrink-0">{fmtDateTime(e.changedAt)}</span>
                  <span className="text-sm font-medium text-gray-700">{fmtTable(e.tableName)}</span>
                  <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${ACTION_COLORS[e.action] || 'bg-gray-100 text-gray-600'}`}>{e.action}</span>
                  <span className="text-xs text-gray-400 font-mono" title={e.recordId}>{e.recordId ? `${e.recordId.slice(0, 8)}...` : '—'}</span>
                  {e.reason && <span className="text-xs text-gray-500">— {e.reason}</span>}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-gray-600">{nameOf(e.changedByUser) || 'System'}</span>
                  <span className="text-gray-400 text-xs">{expandedId === e.id ? '▲' : '▼'}</span>
                </div>
              </button>
              {expandedId === e.id && (
                <div className="px-4 pb-4 bg-gray-50 border-t text-xs">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3">
                    <div>
                      <div className="font-medium text-gray-500 uppercase text-[10px] mb-1">Before</div>
                      <pre className="bg-white border rounded-lg p-3 overflow-auto max-h-64 whitespace-pre-wrap break-words">{e.oldValues ? JSON.stringify(e.oldValues, null, 2) : '—'}</pre>
                    </div>
                    <div>
                      <div className="font-medium text-gray-500 uppercase text-[10px] mb-1">After</div>
                      <pre className="bg-white border rounded-lg p-3 overflow-auto max-h-64 whitespace-pre-wrap break-words">{e.newValues ? JSON.stringify(e.newValues, null, 2) : '—'}</pre>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>

        {totalPages > 1 && (
          <div className="mt-4 flex justify-center gap-2">
            <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="px-3 py-1 rounded border text-sm disabled:opacity-40">Prev</button>
            <span className="px-3 py-1 text-sm">{page} of {totalPages}</span>
            <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)} className="px-3 py-1 rounded border text-sm disabled:opacity-40">Next</button>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
