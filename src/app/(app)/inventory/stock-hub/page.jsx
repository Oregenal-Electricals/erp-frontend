'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import AppLayout from '@/components/layout/AppLayout';

const API = process.env.NEXT_PUBLIC_API_URL;
function getToken() { if (typeof window !== 'undefined') return localStorage.getItem('erp_token'); }
async function api(path) {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error('Request failed');
  return res.json();
}
const listOf = d => Array.isArray(d) ? d : (d?.data || []);
// STORE-009 section 51: "Put-Away Pending Since" / Age - helps spot
// material that's been sitting in the receiving/IQC area too long.
function formatAge(dateStr) {
  if (!dateStr) return '-';
  const ms = Date.now() - new Date(dateStr).getTime();
  const hours = Math.floor(ms / 3600000);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

const TABS = ['Available', 'Ledger', 'Put-Away Pending', 'QC Pending', 'Hold', 'Rejected', 'Location View', 'Material View', 'Stock Count'];

// Safety net, not a normal step: IQC approval auto-credits stock
// (IqcService.approve() -> StockLedgerService.receiveFromIqc()), so this
// list is normally empty. It only ever shows an IQC that got approved but,
// for some reason, never actually got its stock-ledger entry posted -
// without this, that gap would be invisible and the material would sit
// "approved" yet absent from Available stock with no way to recover from
// the UI. Ported from the old standalone /inventory/stock page.
function PendingReceiveBanner() {
  const [approvedIqcs, setApprovedIqcs] = useState([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const refresh = useCallback(() => {
    api('/stock-ledger/pending-receive').then(d => setApprovedIqcs(listOf(d))).catch(() => {});
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  async function handleReceive(iqcId) {
    setSaving(true); setMsg('');
    try {
      const res = await fetch(`${API}/stock-ledger/receive/${iqcId}`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` } });
      const data = await res.json();
      if (res.ok) { setMsg(data.message || 'Received'); refresh(); }
      else setMsg(data.message || 'Failed');
    } catch { setMsg('Failed'); }
    setSaving(false);
  }

  if (approvedIqcs.length === 0) return null;
  return (
    <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 mb-6">
      <div className="text-sm font-semibold text-yellow-800 mb-3">⚠️ {approvedIqcs.length} IQC-approved {approvedIqcs.length === 1 ? 'batch' : 'batches'} never posted to stock — needs manual receive</div>
      {msg && <div className="text-xs text-green-700 mb-2">{msg}</div>}
      <div className="space-y-2">
        {approvedIqcs.map(iqc => (
          <div key={iqc.id} className="flex items-center justify-between bg-white rounded p-3 border">
            <div>
              <span className="font-mono text-sm font-bold text-blue-600">{iqc.iqcNumber}</span>
              <span className="ml-3 text-xs text-gray-500">GRN: {iqc.grn?.grnNumber} · {iqc.grn?.warehouse?.name}</span>
              <span className="ml-3 text-xs text-gray-400">{iqc._count?.items} items</span>
            </div>
            <button onClick={() => handleReceive(iqc.id)} disabled={saving} className="px-3 py-1 text-xs bg-green-600 text-white rounded hover:bg-green-700 disabled:opacity-50">
              {saving ? 'Receiving...' : 'Receive Stock'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function StockPage() {
  const [activeTab, setActiveTab] = useState('Available');
  const [warehouses, setWarehouses] = useState([]);
  useEffect(() => { api('/warehouses?limit=100').then(d => setWarehouses(listOf(d))).catch(() => {}); }, []);

  return (
    <AppLayout>
      <div className="p-6 max-w-6xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Stock</h1>
          <p className="text-gray-500 text-sm mt-1">Available stock, what&apos;s still waiting for a shelf, what&apos;s rejected, and where everything physically sits.</p>
        </div>

        <PendingReceiveBanner />

        <div className="flex gap-2 mb-6 border-b overflow-x-auto">
          {TABS.map(t => (
            <button key={t} onClick={() => setActiveTab(t)}
              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${activeTab===t ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
              {t}
            </button>
          ))}
        </div>

        {activeTab === 'Available' && <AvailableTab warehouses={warehouses} />}
        {activeTab === 'Ledger' && <LedgerTab warehouses={warehouses} />}
        {activeTab === 'Put-Away Pending' && <PutAwayPendingTab />}
        {activeTab === 'QC Pending' && <QcPendingTab />}
        {activeTab === 'Hold' && <HoldTab />}
        {activeTab === 'Rejected' && <RejectedTab />}
        {activeTab === 'Location View' && <LocationViewTab warehouses={warehouses} />}
        {activeTab === 'Material View' && <MaterialViewTab />}
        {activeTab === 'Stock Count' && <StockCountTab warehouses={warehouses} />}
      </div>
    </AppLayout>
  );
}

// ---------- TAB 1: Available ----------
function AvailableTab({ warehouses }) {
  const [rows, setRows] = useState([]);
  const [pendingItemCodes, setPendingItemCodes] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [warehouseId, setWarehouseId] = useState('');

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: 50 });
      if (search) params.set('search', search);
      if (warehouseId) params.set('warehouseId', warehouseId);
      const [balanceRes, pendingList] = await Promise.all([
        api(`/stock-ledger/balance?${params}`),
        api('/stock-putaway/pending-iqcs').catch(() => []),
      ]);
      setRows(listOf(balanceRes));
      // pending-iqcs' list response has no items array (only grn summary) -
      // fetch each pending IQC's full detail to get its item codes. This
      // list is normally small (a handful of IQC-approved, not-yet-binned
      // records), so N+1 here is fine for a dashboard-style view.
      const codes = new Set();
      await Promise.all((pendingList || []).map(async iqc => {
        try {
          const full = await api(`/iqc/${iqc.id}`);
          (full.items || []).forEach(it => { if (it.acceptedQty > 0) codes.add(it.itemCode); });
        } catch (e) { /* skip */ }
      }));
      setPendingItemCodes(codes);
    } catch (e) { /* silent */ }
    setLoading(false);
  }, [search, warehouseId]);
  useEffect(() => { fetchAll(); }, [fetchAll]);

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-4">
      <div className="flex gap-3 flex-wrap">
        <input className="border rounded-lg px-3 py-2 text-sm" placeholder="Search item code or name..." value={search} onChange={e => setSearch(e.target.value)} />
        <select className="border rounded-lg px-3 py-2 text-sm" value={warehouseId} onChange={e => setWarehouseId(e.target.value)}>
          <option value="">All Warehouses</option>
          {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </div>
      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-500 text-xs uppercase"><tr>{['Item','Warehouse','Available','Reserved','In QC',''].map(h=><th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr></thead>
          <tbody className="divide-y">
            {rows.length === 0 && <tr><td colSpan={6} className="text-center py-8 text-gray-400 text-xs">No stock found</td></tr>}
            {rows.map(r => (
              <tr key={r.id} className={`hover:bg-gray-50 ${r.isLowStock ? 'bg-red-50' : ''}`}>
                <td className="px-3 py-2 text-xs">{r.itemName} <span className="text-gray-400 font-mono">({r.itemCode})</span></td>
                <td className="px-3 py-2 text-xs text-gray-500">{r.warehouse?.name}</td>
                <td className="px-3 py-2 text-xs font-bold text-green-600">{r.availableQty}{r.isLowStock && <span className="ml-1.5 px-1.5 py-0.5 bg-red-100 text-red-700 rounded text-xs font-semibold">LOW</span>}</td>
                <td className="px-3 py-2 text-xs text-gray-500">{r.reservedQty}</td>
                <td className="px-3 py-2 text-xs text-yellow-600">{r.inQcQty}</td>
                <td className="px-3 py-2 text-xs">
                  {pendingItemCodes.has(r.itemCode) && <span className="px-2 py-1 rounded-full bg-orange-100 text-orange-700 text-xs">No bin yet</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- TAB: Ledger (movement history - every stock transaction, with
// a per-item drill-down) - ported from the old standalone /inventory/stock
// page, which this one replaces. "Available" above answers "how much is
// there now"; this answers "how did it get there" / "where did it go". ----------
const TXN_COLORS = {
  IQC_ACCEPT: 'bg-green-100 text-green-700',
  IQC_REJECT: 'bg-red-100 text-red-600',
  ISSUE: 'bg-orange-100 text-orange-700',
  TRANSFER_IN: 'bg-blue-100 text-blue-700',
  TRANSFER_OUT: 'bg-purple-100 text-purple-700',
  ADJUSTMENT: 'bg-gray-100 text-gray-600',
  GRN_RECEIPT: 'bg-teal-100 text-teal-700',
};
const fmtQty = n => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const fmtInr = n => n ? `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '₹0';

function LedgerTab({ warehouses }) {
  const [ledger, setLedger] = useState([]);
  const [loading, setLoading] = useState(true);
  const [warehouseId, setWarehouseId] = useState('');
  const [txnType, setTxnType] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [selectedItem, setSelectedItem] = useState(null);
  const [itemLedger, setItemLedger] = useState([]);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, limit: 20 });
      if (warehouseId) params.set('warehouseId', warehouseId);
      if (txnType) params.set('transactionType', txnType);
      const d = await api(`/stock-ledger?${params}`);
      setLedger(listOf(d));
      setTotalPages(d?.totalPages || 1);
      setTotal(d?.total ?? listOf(d).length);
    } catch { /* silent */ }
    setLoading(false);
  }, [page, warehouseId, txnType]);
  useEffect(() => { fetchList(); }, [fetchList]);

  async function handleItemClick(itemCode) {
    setSelectedItem(itemCode);
    try { setItemLedger(listOf(await api(`/stock-ledger/item/${itemCode}`))); } catch { setItemLedger([]); }
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-3 flex-wrap items-center">
        <select className="border rounded-lg px-3 py-2 text-sm" value={txnType} onChange={e => { setTxnType(e.target.value); setPage(1); }}>
          <option value="">All Types</option>
          {Object.keys(TXN_COLORS).map(t => <option key={t}>{t}</option>)}
        </select>
        <select className="border rounded-lg px-3 py-2 text-sm" value={warehouseId} onChange={e => { setWarehouseId(e.target.value); setPage(1); }}>
          <option value="">All Warehouses</option>
          {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <span className="text-sm text-gray-500">{total} entries</span>
      </div>
      <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-600 text-xs uppercase">
            <tr>{['Date', 'Type', 'Item Code', 'Warehouse', 'Reference', 'In Qty', 'Out Qty', 'Balance', 'Unit Cost', 'Total Cost'].map(h => <th key={h} className="px-3 py-3 text-left">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr><td colSpan={10} className="text-center py-10 text-gray-400">Loading...</td></tr>
            ) : ledger.length === 0 ? (
              <tr><td colSpan={10} className="text-center py-10 text-gray-400">No movements found</td></tr>
            ) : ledger.map(l => (
              <tr key={l.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => handleItemClick(l.itemCode)}>
                <td className="px-3 py-3 text-xs text-gray-500">{new Date(l.transactionDate || l.createdAt).toLocaleDateString()}</td>
                <td className="px-3 py-3"><span className={`px-2 py-1 rounded-full text-xs font-medium ${TXN_COLORS[l.transactionType] || 'bg-gray-100 text-gray-600'}`}>{l.transactionType?.replace(/_/g, ' ')}</span></td>
                <td className="px-3 py-3 font-mono text-blue-600 text-xs">{l.itemCode}</td>
                <td className="px-3 py-3 text-xs text-gray-500">{l.warehouse?.name}</td>
                <td className="px-3 py-3 font-mono text-xs text-gray-500">{l.referenceNumber || '—'}</td>
                <td className="px-3 py-3 text-green-600 font-medium">{l.inQty > 0 ? fmtQty(l.inQty) : '—'}</td>
                <td className="px-3 py-3 text-red-500 font-medium">{l.outQty > 0 ? fmtQty(l.outQty) : '—'}</td>
                <td className="px-3 py-3 font-bold">{fmtQty(l.balanceQty)}</td>
                <td className="px-3 py-3 text-xs">{fmtInr(l.unitCost)}</td>
                <td className="px-3 py-3 text-xs">{fmtInr(l.totalCost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && (
        <div className="flex justify-center gap-2">
          <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="px-3 py-1 rounded border text-sm disabled:opacity-40">Prev</button>
          <span className="px-3 py-1 text-sm">{page} of {totalPages}</span>
          <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)} className="px-3 py-1 rounded border text-sm disabled:opacity-40">Next</button>
        </div>
      )}

      {selectedItem && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50 p-4" onClick={() => setSelectedItem(null)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-screen overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="p-6 border-b flex justify-between sticky top-0 bg-white">
              <h2 className="text-lg font-bold">Item Ledger — <span className="font-mono text-blue-600">{selectedItem}</span></h2>
              <button onClick={() => setSelectedItem(null)} className="text-gray-400 text-xl">✕</button>
            </div>
            <div className="p-6">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                  <tr>{['Date', 'Type', 'Reference', 'In', 'Out', 'Balance', 'Cost/Unit'].map(h => <th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y">
                  {itemLedger.map(l => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 text-xs text-gray-500">{new Date(l.createdAt).toLocaleDateString()}</td>
                      <td className="px-3 py-2"><span className={`px-2 py-1 rounded text-xs ${TXN_COLORS[l.transactionType] || 'bg-gray-100 text-gray-600'}`}>{l.transactionType?.replace(/_/g, ' ')}</span></td>
                      <td className="px-3 py-2 font-mono text-xs text-gray-400">{l.referenceNumber || '—'}</td>
                      <td className="px-3 py-2 text-green-600">{l.inQty > 0 ? fmtQty(l.inQty) : '—'}</td>
                      <td className="px-3 py-2 text-red-500">{l.outQty > 0 ? fmtQty(l.outQty) : '—'}</td>
                      <td className="px-3 py-2 font-bold">{fmtQty(l.balanceQty)}</td>
                      <td className="px-3 py-2 text-xs">{fmtInr(l.unitCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- TAB 2: Put-Away Pending (summary + link to the action) ----------
function PutAwayPendingTab() {
  const [pending, setPending] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => { api('/stock-putaway/pending-iqcs').then(setPending).catch(() => setPending([])).finally(() => setLoading(false)); }, []);

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-400">Already counted as Available Stock (IQC-approved) - just waiting for a physical shelf location. To place it, use the Put-Away tab in Material In.</p>
      {pending.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">Nothing waiting for a bin.</div>}
      {pending.map(iqc => (
        <div key={iqc.id} className="bg-white rounded-xl border shadow-sm p-4 flex items-center justify-between">
          <div>
            <span className="font-mono text-green-600 font-bold text-sm">{iqc.iqcNumber}</span>
            <span className="text-xs text-gray-500 ml-3">{iqc.grn?.grnNumber}</span>
            <span className="text-xs text-gray-400 ml-3">{iqc.grn?.warehouse?.name}</span>
            <span className="text-xs text-gray-400 ml-3">Pending {formatAge(iqc.updatedAt)}</span>
          </div>
          <Link href="/inventory/material-in" className="text-sm text-blue-600 hover:underline">Put Away →</Link>
        </div>
      ))}
    </div>
  );
}

// ---------- QC Pending (summary - actual action is in Material In's IQC Handover tab) ----------
function QcPendingTab() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api('/iqc?limit=100').then(d => setRows(listOf(d).filter(i => !['APPROVED', 'REJECTED'].includes(i.status)))).catch(() => setRows([])).finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-400">Received and handed to IQC, not yet quality-released - not Available, not issueable. To act on these, use Material In&apos;s IQC Handover tab.</p>
      {rows.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">Nothing waiting on QC.</div>}
      {rows.map(iqc => (
        <div key={iqc.id} className="bg-white rounded-xl border shadow-sm p-4 flex items-center justify-between">
          <div>
            <span className="font-mono text-purple-600 font-bold text-sm">{iqc.iqcNumber}</span>
            <span className="text-xs text-gray-500 ml-3">{iqc.grn?.grnNumber}</span>
            <span className="text-xs text-gray-400 ml-3">{iqc.grn?.warehouse?.name}</span>
          </div>
          <span className="px-2 py-1 rounded-full text-xs bg-purple-100 text-purple-700">{iqc.status}</span>
        </div>
      ))}
    </div>
  );
}

// ---------- Hold (summary - actual reinspect action is in Material In's Hold tab) ----------
function HoldTab() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => { api('/hold-stock?limit=50').then(d => setRecords(listOf(d))).catch(() => setRecords([])).finally(() => setLoading(false)); }, []);

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-400">Held material is never Available Stock or WO-issueable until Quality reinspects it. To reinspect, use the Hold tab in Material In.</p>
      {records.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">No held stock.</div>}
      {records.map(r => (
        <div key={r.id} className="bg-white rounded-xl border shadow-sm p-4 flex items-center justify-between">
          <div>
            <span className="font-mono text-orange-600 font-bold text-sm">{r.holdNumber}</span>
            <span className="text-xs text-gray-500 ml-3">{r.warehouse?.name}</span>
            <span className="text-xs text-gray-400 ml-3">Total: {r.totalHoldQty}</span>
          </div>
          <span className={`px-2 py-1 rounded-full text-xs ${r.status === 'CLOSED' ? 'bg-gray-100 text-gray-600' : 'bg-orange-100 text-orange-700'}`}>{r.status}</span>
        </div>
      ))}
    </div>
  );
}

// ---------- TAB 3: Rejected (summary + link to the action) ----------
function RejectedTab() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => { api('/rejected-stock?limit=50').then(d => setRecords(listOf(d))).catch(() => setRecords([])).finally(() => setLoading(false)); }, []);

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-400">Rejected material is never Available Stock or WO-issueable - kept physically and system-wise separate. To disposition it or manage Return to Vendor, use the Rejected Stock page.</p>
      {records.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">No rejected stock.</div>}
      {records.map(r => (
        <div key={r.id} className="bg-white rounded-xl border shadow-sm p-4 flex items-center justify-between">
          <div>
            <span className="font-mono text-red-600 font-bold text-sm">{r.rejectionNumber}</span>
            <span className="text-xs text-gray-500 ml-3">{r.warehouse?.name}</span>
            <span className="text-xs text-gray-400 ml-3">Total: {r.totalRejectedQty}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className={`px-2 py-1 rounded-full text-xs ${r.status === 'QUARANTINED' ? 'bg-yellow-100 text-yellow-700' : r.status === 'CLOSED' ? 'bg-gray-100 text-gray-600' : 'bg-orange-100 text-orange-700'}`}>{r.status}</span>
            {r.status !== 'CLOSED' && <Link href="/inventory/rejected" className="text-sm text-blue-600 hover:underline">Disposition →</Link>}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------- TAB 4: Location View ----------
function LocationViewTab({ warehouses }) {
  const [warehouseId, setWarehouseId] = useState('');
  const [zones, setZones] = useState([]);
  const [racks, setRacks] = useState({});
  const [bins, setBins] = useState({});
  const [loading, setLoading] = useState(false);
  // STORE-015: which bin the transfer form is open for, and the form's own state.
  const [transferFrom, setTransferFrom] = useState(null);
  const [transferForm, setTransferForm] = useState({ toBinId: '', qty: '', reason: 'REORGANIZATION' });
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { if (warehouses.length > 0 && !warehouseId) setWarehouseId(warehouses[0].id); }, [warehouses, warehouseId]);

  const load = useCallback(async () => {
    if (!warehouseId) return;
    setLoading(true);
    try {
      const zoneList = await api(`/warehouses/${warehouseId}/zones`);
      setZones(listOf(zoneList));
      const rackMap = {};
      for (const z of listOf(zoneList)) {
        const rackList = await api(`/warehouses/zones/${z.id}/racks`);
        rackMap[z.id] = listOf(rackList);
      }
      setRacks(rackMap);
      const binMap = {};
      for (const rackArr of Object.values(rackMap)) {
        for (const rack of rackArr) {
          const binList = await api(`/warehouses/racks/${rack.id}/bins`);
          binMap[rack.id] = listOf(binList);
        }
      }
      setBins(binMap);
    } catch (e) { /* silent */ }
    setLoading(false);
  }, [warehouseId]);
  useEffect(() => { load(); }, [load]);

  // Flat list of every bin in the current warehouse, for the transfer
  // form's destination dropdown - reuses the same data already loaded
  // above rather than a separate fetch.
  const allBins = Object.values(bins).flat();

  function openTransfer(bin) {
    setTransferFrom(bin);
    setTransferForm({ toBinId: '', qty: '', reason: 'REORGANIZATION' });
    setError('');
  }

  async function submitTransfer() {
    if (!transferForm.toBinId) { setError('Select a destination bin'); return; }
    if (!transferForm.qty || Number(transferForm.qty) <= 0) { setError('Enter a qty to transfer'); return; }
    setBusy(true);
    setError('');
    try {
      await api('/stock-location-transfer', {
        method: 'POST',
        body: JSON.stringify({
          itemCode: transferFrom.itemCode, itemName: transferFrom.itemCode, uom: 'PCS',
          fromBinId: transferFrom.id, toBinId: transferForm.toBinId,
          qty: Number(transferForm.qty), reason: transferForm.reason,
        }),
      });
      setToast(`Moved ${transferForm.qty} ${transferFrom.itemCode} to another bin`);
      setTimeout(() => setToast(''), 4000);
      setTransferFrom(null);
      await load();
    } catch (e) { setError(e.message || 'Transfer failed'); }
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <select className="border rounded-lg px-3 py-2 text-sm" value={warehouseId} onChange={e => setWarehouseId(e.target.value)}>
        {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>

      {toast && <div className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-4 py-2">{toast}</div>}

      {transferFrom && (
        <div className="bg-white rounded-xl border shadow-sm p-4">
          <div className="font-semibold text-gray-700 mb-2">Transfer Location - {transferFrom.itemCode} from {transferFrom.code}</div>
          <p className="text-xs text-gray-400 mb-3">Moving between bins in the same warehouse only - batch, status, and reservation all stay exactly as they are. Total stock never changes.</p>
          {error && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2 mb-2">{error}</div>}
          <div className="flex gap-2 items-end flex-wrap">
            <select className="border rounded px-2 py-1 text-xs" value={transferForm.toBinId} onChange={e => setTransferForm(prev => ({ ...prev, toBinId: e.target.value }))}>
              <option value="">Destination bin...</option>
              {allBins.filter(b => b.id !== transferFrom.id).map(b => (
                <option key={b.id} value={b.id}>{b.code} {b.status === 'EMPTY' ? '(empty)' : `(${b.itemCode || ''}, ${b.currentQty}${b.maxQty ? `/${b.maxQty}` : ''})`}</option>
              ))}
            </select>
            <input type="number" placeholder={`Qty (max ${transferFrom.currentQty})`} className="border rounded px-2 py-1 text-xs w-32" value={transferForm.qty} onChange={e => setTransferForm(prev => ({ ...prev, qty: e.target.value }))} />
            <select className="border rounded px-2 py-1 text-xs" value={transferForm.reason} onChange={e => setTransferForm(prev => ({ ...prev, reason: e.target.value }))}>
              <option value="SPACE_OPTIMIZATION">Space Optimization</option>
              <option value="BIN_FULL">Bin Full</option>
              <option value="REORGANIZATION">Reorganization</option>
              <option value="MATERIAL_CONSOLIDATION">Material Consolidation</option>
              <option value="PICKING_CONVENIENCE">Picking Convenience</option>
              <option value="SAFETY">Safety</option>
              <option value="RACK_MAINTENANCE">Rack Maintenance</option>
              <option value="OTHER">Other</option>
            </select>
            <button onClick={submitTransfer} disabled={busy} className="px-3 py-1 bg-blue-600 text-white rounded text-xs hover:bg-blue-700 disabled:opacity-50">{busy ? 'Moving...' : 'Move'}</button>
            <button onClick={() => setTransferFrom(null)} className="px-3 py-1 bg-gray-200 text-gray-700 rounded text-xs hover:bg-gray-300">Cancel</button>
          </div>
        </div>
      )}

      {loading && <div className="text-center py-8 text-gray-400">Loading...</div>}
      {!loading && zones.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">No zones set up for this warehouse yet.</div>}

      {!loading && zones.map(z => (
        <div key={z.id} className="bg-white rounded-xl border shadow-sm p-4">
          <div className="font-semibold text-gray-700 mb-2">{z.name} <span className="text-xs text-gray-400 font-mono">({z.code})</span></div>
          {(racks[z.id] || []).map(rack => (
            <div key={rack.id} className="mb-3">
              <div className="text-xs text-gray-500 mb-1">Rack {rack.code}</div>
              <div className="grid grid-cols-4 md:grid-cols-6 gap-2">
                {(bins[rack.id] || []).map(bin => (
                  <div key={bin.id} onClick={() => bin.status !== 'EMPTY' && openTransfer(bin)}
                    className={`rounded-lg border p-2 text-xs ${bin.status !== 'EMPTY' ? 'cursor-pointer hover:ring-2 hover:ring-blue-300' : ''} ${bin.status === 'EMPTY' ? 'bg-gray-50 border-gray-200' : bin.status === 'FULL' ? 'bg-red-50 border-red-200' : 'bg-green-50 border-green-200'}`}>
                    <div className="font-mono font-bold">{bin.code}</div>
                    {bin.status === 'EMPTY' ? <div className="text-gray-400">Empty</div> : (
                      <>
                        <div className="text-gray-600 truncate">{bin.itemCode}</div>
                        <div className="font-bold">{bin.currentQty}{bin.maxQty ? `/${bin.maxQty}` : ''}</div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ---------- TAB 5: Material View (STORE-009) ----------
function MaterialViewTab() {
  const [itemCode, setItemCode] = useState('');
  const [result, setResult] = useState(null);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function search() {
    if (!itemCode.trim()) return;
    setLoading(true);
    setError('');
    setResult(null);
    setSummary(null);
    try {
      const [locations, materialSummary] = await Promise.all([
        api(`/stock-putaway/by-item/${encodeURIComponent(itemCode.trim())}`),
        api(`/stock-ledger/summary/${encodeURIComponent(itemCode.trim())}`),
      ]);
      setResult(locations);
      setSummary(materialSummary);
    } catch (e) { setError('Could not load that item.'); }
    setLoading(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <input
          type="text" placeholder="Search item code (e.g. DRIVER-01)..."
          className="border rounded-lg px-3 py-2 text-sm flex-1"
          value={itemCode} onChange={ev => setItemCode(ev.target.value)}
          onKeyDown={ev => ev.key === 'Enter' && search()}
        />
        <button onClick={search} disabled={loading} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50">
          {loading ? 'Searching...' : 'Search'}
        </button>
      </div>

      {error && <div className="text-sm text-red-600">{error}</div>}

      {summary && (
        <div className="bg-white rounded-xl border shadow-sm p-4">
          <div className="flex items-center justify-between mb-4">
            <span className="font-mono font-bold text-gray-900">{summary.itemCode}</span>
            <span className="text-xs text-gray-400">{summary.itemName}</span>
          </div>
          <div className="grid grid-cols-3 md:grid-cols-6 gap-3 text-center">
            <div><div className="text-xs text-gray-400">Physical Total</div><div className="font-bold text-gray-900">{summary.physicalTotal}</div></div>
            <div><div className="text-xs text-gray-400">Available</div><div className="font-bold text-green-600">{summary.available}</div></div>
            <div><div className="text-xs text-gray-400">Reserved</div><div className="font-bold text-blue-600">{summary.reserved}</div></div>
            <div><div className="text-xs text-gray-400">Free Available</div><div className="font-bold text-green-700">{summary.freeAvailable}</div></div>
            <div><div className="text-xs text-gray-400">Put-Away Pending</div><div className="font-bold text-yellow-600">{summary.putAwayPending}</div></div>
            <div><div className="text-xs text-gray-400">QC Pending</div><div className="font-bold text-purple-600">{summary.qcPending}</div></div>
            <div><div className="text-xs text-gray-400">Hold</div><div className="font-bold text-orange-600">{summary.hold}</div></div>
            <div><div className="text-xs text-gray-400">Rejected</div><div className="font-bold text-red-600">{summary.rejected}</div></div>
          </div>
        </div>
      )}

      {result && (
        <div className="bg-white rounded-xl border shadow-sm p-4">
          <div className="text-xs text-gray-400 mb-3">Available by batch and location</div>
          {result.locations.length === 0 ? (
            <div className="text-center py-8 text-gray-400">No completed put-away found for this item yet.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-xs uppercase"><tr>{['Warehouse', 'Rack/Bin', 'Batch', 'Qty'].map(h => <th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr></thead>
              <tbody className="divide-y">
                {result.locations.map((loc, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2 text-xs text-gray-500">{loc.putaway?.warehouse?.name}</td>
                    <td className="px-3 py-2 text-xs font-mono">{loc.bin?.rack?.code}/{loc.bin?.code}</td>
                    <td className="px-3 py-2 text-xs text-gray-500">{loc.stockBatch?.batchNumber || '-'}</td>
                    <td className="px-3 py-2 text-xs font-bold text-green-600">{loc.qty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- TAB 8: Stock Count / Verify Stock (STORE-016) ----------
function StockCountTab({ warehouses }) {
  const [warehouseId, setWarehouseId] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [itemName, setItemName] = useState('');
  const [uom, setUom] = useState('PCS');
  const [status, setStatus] = useState('AVAILABLE');
  const [physicalQty, setPhysicalQty] = useState('');
  const [reason, setReason] = useState('COUNTING_ERROR');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [adjustments, setAdjustments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { if (warehouses.length > 0 && !warehouseId) setWarehouseId(warehouses[0].id); }, [warehouses, warehouseId]);

  const load = useCallback(async () => {
    setLoading(true);
    try { setAdjustments(listOf(await api('/stock-adjustments?limit=20'))); }
    catch (e) { /* silent */ }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  function notify(msg) { setToast(msg); setTimeout(() => setToast(''), 4000); }

  // Store enters ONLY the physical count - ERP Expected Qty is never
  // typed here, it's computed server-side from the actual system-of-
  // record for whichever status this line is scoped to.
  async function submitCount() {
    if (!itemCode.trim()) { setError('Enter an item code'); return; }
    if (!physicalQty) { setError('Enter the physical count'); return; }
    setBusy(true);
    setError('');
    try {
      const created = await api('/stock-adjustments', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId, adjustmentType: 'RECOUNT', reason, remarks,
          items: [{ itemCode, itemName: itemName || itemCode, uom, status, physicalQty: Number(physicalQty), unitCost: 0 }],
        }),
      });
      const line = created.items?.[0];
      notify(`Counted ${itemCode}: ERP ${line?.systemQty ?? '?'}, Physical ${physicalQty}, Variance ${line?.adjustmentQty > 0 ? '+' : ''}${line?.adjustmentQty ?? '?'}`);
      setItemCode(''); setItemName(''); setPhysicalQty('');
      await load();
    } catch (e) { setError(e.message || 'Count failed'); }
    setBusy(false);
  }

  async function approve(id) {
    setBusy(true);
    try { await api(`/stock-adjustments/${id}/approve`, { method: 'POST' }); notify('Adjustment approved and posted'); await load(); }
    catch (e) { setError(e.message || 'Approval failed'); }
    setBusy(false);
  }

  async function cancel(id) {
    setBusy(true);
    try { await api(`/stock-adjustments/${id}/cancel`, { method: 'POST' }); notify('Count cancelled'); await load(); }
    catch (e) { setError(e.message || 'Cancel failed'); }
    setBusy(false);
  }

  async function reverse(id) {
    const reason = window.prompt('Reason for reversing this adjustment?');
    if (!reason) return;
    setBusy(true);
    try { await api(`/stock-adjustments/${id}/reverse`, { method: 'POST', body: JSON.stringify({ reason }) }); notify('Adjustment reversed'); await load(); }
    catch (e) { setError(e.message || 'Reversal failed'); }
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border shadow-sm p-4">
        <div className="font-semibold text-gray-700 mb-2">Count a Material</div>
        <p className="text-xs text-gray-400 mb-3">Enter the physical count you found - the ERP expected qty is looked up automatically, you never type it. A variance does not change stock by itself; it needs approval below first.</p>
        {error && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2 mb-2">{error}</div>}
        <div className="flex gap-2 items-end flex-wrap">
          <select className="border rounded px-2 py-1 text-xs" value={warehouseId} onChange={e => setWarehouseId(e.target.value)}>
            {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <input placeholder="Item code" className="border rounded px-2 py-1 text-xs w-32" value={itemCode} onChange={e => setItemCode(e.target.value)} />
          <input placeholder="Item name (optional)" className="border rounded px-2 py-1 text-xs w-40" value={itemName} onChange={e => setItemName(e.target.value)} />
          <input placeholder="UOM" className="border rounded px-2 py-1 text-xs w-16" value={uom} onChange={e => setUom(e.target.value)} />
          <select className="border rounded px-2 py-1 text-xs" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="AVAILABLE">Available</option>
            <option value="HOLD">Hold</option>
            <option value="REJECTED">Rejected</option>
            <option value="QC_PENDING">QC Pending</option>
          </select>
          <input type="number" placeholder="Physical count" className="border rounded px-2 py-1 text-xs w-32" value={physicalQty} onChange={e => setPhysicalQty(e.target.value)} />
          <select className="border rounded px-2 py-1 text-xs" value={reason} onChange={e => setReason(e.target.value)}>
            <option value="COUNTING_ERROR">Counting Error</option>
            <option value="UNRECORDED_LOCATION_TRANSFER">Unrecorded Location Transfer</option>
            <option value="MATERIAL_LOSS">Material Loss</option>
            <option value="MATERIAL_FOUND">Material Found</option>
            <option value="INCORRECT_PREVIOUS_ISSUE">Incorrect Previous Issue</option>
            <option value="INCORRECT_RETURN">Incorrect Return</option>
            <option value="DAMAGE">Damage</option>
            <option value="PACKING_DIFFERENCE">Packing Difference</option>
            <option value="OTHER">Other</option>
          </select>
          <button onClick={submitCount} disabled={busy} className="px-3 py-1 bg-blue-600 text-white rounded text-xs hover:bg-blue-700 disabled:opacity-50">Submit Count</button>
        </div>
      </div>

      {toast && <div className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-4 py-2">{toast}</div>}

      <div className="bg-white rounded-xl border shadow-sm">
        <div className="p-4 border-b font-semibold text-gray-700">Recent Counts / Adjustments</div>
        {loading && <div className="text-center py-8 text-gray-400">Loading...</div>}
        {!loading && adjustments.length === 0 && <div className="text-center py-8 text-gray-400">No counts yet.</div>}
        <div className="divide-y">
          {adjustments.map(adj => (
            <div key={adj.id} className="p-4 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <span className="font-mono text-blue-600 font-bold text-sm">{adj.adjustmentNumber}</span>
                <span className={`ml-2 text-xs px-2 py-0.5 rounded-full ${adj.status === 'APPROVED' ? 'bg-green-100 text-green-700' : adj.status === 'REVERSED' ? 'bg-gray-200 text-gray-600' : adj.status === 'CANCELLED' ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'}`}>{adj.status}</span>
                <span className="ml-2 text-xs text-gray-400">{adj._count?.items ?? ''} item(s)</span>
              </div>
              <div className="flex gap-2">
                {adj.status === 'DRAFT' && <button onClick={() => approve(adj.id)} disabled={busy} className="px-3 py-1 bg-green-600 text-white rounded text-xs hover:bg-green-700 disabled:opacity-50">Approve &amp; Post</button>}
                {adj.status === 'DRAFT' && <button onClick={() => cancel(adj.id)} disabled={busy} className="px-3 py-1 bg-gray-200 text-gray-700 rounded text-xs hover:bg-gray-300 disabled:opacity-50">Cancel</button>}
                {adj.status === 'APPROVED' && <button onClick={() => reverse(adj.id)} disabled={busy} className="px-3 py-1 bg-red-600 text-white rounded text-xs hover:bg-red-700 disabled:opacity-50">Reverse</button>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
