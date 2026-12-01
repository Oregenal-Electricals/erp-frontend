'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import AppLayout from '@/components/layout/AppLayout';

const API = process.env.NEXT_PUBLIC_API_URL;
function getToken() { if (typeof window !== 'undefined') return localStorage.getItem('erp_token'); }
async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message || 'Request failed');
  return data;
}
const listOf = d => Array.isArray(d) ? d : (d?.data || []);
function formatAge(dateStr) {
  if (!dateStr) return '-';
  const ms = Date.now() - new Date(dateStr).getTime();
  const hours = Math.floor(ms / 3600000);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
const fmtDate = d => d ? new Date(d).toLocaleDateString('en-IN') : '—';

const TABS = ['Gate Arrivals', 'All GRNs', 'Receive & Verify', 'IQC Handover', 'Put-Away', 'Discrepancies', 'Rejected', 'Hold'];

export default function MaterialInPage() {
  const [activeTab, setActiveTab] = useState('Gate Arrivals');
  const [warehouses, setWarehouses] = useState([]);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => { api('/warehouses?limit=100').then(d => setWarehouses(listOf(d))).catch(() => {}); }, []);

  function notify(msg) { setToast(msg); setTimeout(() => setToast(''), 3000); }
  function fail(e) { setError(e.message || 'Something went wrong'); setTimeout(() => setError(''), 5000); }

  return (
    <AppLayout>
      <div className="p-6 max-w-6xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Material In</h1>
          <p className="text-gray-500 text-sm mt-1">Gate → Receive → Verify → IQC → Put-Away / Rejected — one screen, follow the chain.</p>
        </div>

        {toast && <div className="mb-4 text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-4 py-2">{toast}</div>}
        {error && <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2">{error}</div>}

        <div className="flex gap-2 mb-6 border-b overflow-x-auto">
          {TABS.map(t => (
            <button key={t} onClick={() => setActiveTab(t)}
              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${activeTab===t ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
              {t}
            </button>
          ))}
        </div>

        {activeTab === 'Gate Arrivals' && <GateArrivalsTab warehouses={warehouses} onDone={() => { notify('Material received - now verify quantities in the next tab'); setActiveTab('Receive & Verify'); }} onError={fail} />}
        {activeTab === 'All GRNs' && <AllGrnsTab warehouses={warehouses} onDone={() => notify('GRN created - verify quantities in Receive & Verify')} onError={fail} />}
        {activeTab === 'Receive & Verify' && <ReceiveVerifyTab onSent={() => { notify('Sent to IQC'); setActiveTab('IQC Handover'); }} onSaved={() => notify('Verification saved')} onFlagged={() => notify('Discrepancy raised - see the Discrepancies tab')} onError={fail} />}
        {activeTab === 'IQC Handover' && <IqcHandoverTab onDone={(msg) => notify(msg || 'Handed over to IQC')} onReversed={() => notify('GRN reversed')} onError={fail} />}
        {activeTab === 'Put-Away' && <PutAwayTab onDone={() => notify('Put-away completed - material is now Available Stock')} onError={fail} />}
        {activeTab === 'Discrepancies' && <DiscrepanciesTab warehouses={warehouses} onDone={() => notify('Saved')} onError={fail} />}
        {activeTab === 'Rejected' && <RejectedTab onDone={() => notify('Rejected material placed and dispositioned')} onError={fail} />}
        {activeTab === 'Hold' && <HoldTab onDone={() => notify('Reinspection recorded')} onError={fail} />}
      </div>
    </AppLayout>
  );
}

// ---------- TAB 1: Gate Arrivals ----------
function GateArrivalsTab({ warehouses, onDone, onError }) {
  const [pos, setPos] = useState([]);
  const [poId, setPoId] = useState('');
  useEffect(() => { api('/purchase-orders?limit=200').then(d => setPos(listOf(d))).catch(() => {}); }, []);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [warehouseId, setWarehouseId] = useState('');
  const [itemQtys, setItemQtys] = useState({});
  const [saving, setSaving] = useState(false);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      // STORE-009: Gate can walk an entry all the way to VERIFIED or even
      // COMPLETED (via /gate/inward/[id]) without ever routing through this
      // page, so this must not filter to SENT_TO_STORES alone - that left
      // VERIFIED/COMPLETED entries (e.g. GIN completed from Gate Management)
      // permanently invisible here with no way to start a GRN on them.
      // A gate entry can only ever be received into one GRN (enforced
      // server-side in grn.service.ts), so entries already covered by an
      // existing GRN are excluded here too rather than offering a "Receive"
      // action that would just fail.
      const [ginRes, grnRes] = await Promise.all([api('/gate-inward?limit=100'), api('/grn?limit=200')]);
      const alreadyCoveredGinIds = new Set(listOf(grnRes).map(g => g.gateInwardEntryId).filter(Boolean));
      setEntries(listOf(ginRes).filter(g => ['VERIFIED', 'SENT_TO_STORES', 'COMPLETED'].includes(g.status) && !alreadyCoveredGinIds.has(g.id)));
    } catch (e) { onError(e); }
    setLoading(false);
  }, [onError]);
  useEffect(() => { fetchList(); }, [fetchList]);

  async function expand(entry) {
    if (expandedId === entry.id) { setExpandedId(null); setDetail(null); return; }
    setExpandedId(entry.id);
    try {
      const full = await api(`/gate-inward/${entry.id}`);
      setDetail(full);
      const qtys = {};
      (full.items || []).forEach(it => { qtys[it.id] = it.quantity; });
      setItemQtys(qtys);
      setWarehouseId(warehouses[0]?.id || '');
      setPoId(full.poId || '');
    } catch (e) { onError(e); }
  }

  async function receive() {
    if (!warehouseId) { onError(new Error('Select a warehouse')); return; }
    setSaving(true);
    try {
      const items = (detail.items || []).map(it => ({
        itemCode: it.itemCode, itemName: it.itemName, uom: it.uom,
        orderedQty: it.quantity, previouslyReceived: 0,
        receivedQty: Number(itemQtys[it.id] ?? it.quantity), unitPrice: 0,
      }));
      await api('/grn', { method: 'POST', body: JSON.stringify({
        grnType: 'DOMESTIC', gateInwardEntryId: detail.id, warehouseId,
        ...(detail.poId ? {} : { poId }), items,
      }) });
      setExpandedId(null); setDetail(null);
      await fetchList();
      onDone();
    } catch (e) { onError(e); }
    setSaving(false);
  }

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-3">
      {entries.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">Nothing waiting from Gate.</div>}
      {entries.map(e => (
        <div key={e.id} className="bg-white rounded-xl border shadow-sm">
          <button onClick={() => expand(e)} className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 text-left">
            <div>
              <span className="font-mono text-blue-600 font-bold text-sm">{e.ginNumber}</span>
              <span className="text-xs text-gray-500 ml-3">{e.supplierName}</span>
              {e.poNumber && <span className="text-xs text-gray-400 ml-3">PO: {e.poNumber}</span>}
            </div>
            <span className="text-xs text-gray-400">{expandedId === e.id ? 'Collapse' : 'Receive'}</span>
          </button>
          {expandedId === e.id && detail && (
            <div className="border-t p-4 space-y-3">
              <div>
                <label className="block text-xs text-gray-500 mb-1">Warehouse</label>
                <select className="border rounded-lg px-3 py-2 text-sm" value={warehouseId} onChange={ev => setWarehouseId(ev.target.value)}>
                  <option value="">Select...</option>
                  {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>
              {!detail.poId && (
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Purchase Order (this Gate entry has no PO linked - select one to receive against)</label>
                  <select className="border rounded-lg px-3 py-2 text-sm" value={poId} onChange={ev => setPoId(ev.target.value)}>
                    <option value="">Select PO...</option>
                    {pos.map(p => <option key={p.id} value={p.id}>{p.poNumber}</option>)}
                  </select>
                </div>
              )}
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase"><tr>{['Item','UOM','Declared Qty','Receiving Qty'].map(h=><th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr></thead>
                <tbody className="divide-y">
                  {(detail.items || []).map(it => (
                    <tr key={it.id}>
                      <td className="px-3 py-2 text-xs">{it.itemName} <span className="text-gray-400 font-mono">({it.itemCode})</span></td>
                      <td className="px-3 py-2 text-xs text-gray-500">{it.uom}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{it.quantity}</td>
                      <td className="px-3 py-2"><input type="number" className="border rounded px-2 py-1 text-xs w-24" value={itemQtys[it.id] ?? ''} onChange={ev => setItemQtys(prev => ({ ...prev, [it.id]: ev.target.value }))} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button onClick={receive} disabled={saving} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50">
                {saving ? 'Receiving...' : 'Receive Material'}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- TAB: All GRNs (history/search/stats + manual & Import GRN creation) ----------
// Consolidates what used to be the separate /inventory/grn page: a GRN can
// also be created for an IMPORT purchase order (with landed cost), or
// manually for a DOMESTIC PO with no Gate Inward entry at all - neither path
// exists anywhere in the Gate Arrivals / Receive & Verify tabs above, which
// only cover the gate-linked domestic flow.
const GRN_STATUS_COLORS = {
  DRAFT: 'bg-gray-100 text-gray-600',
  IQC_PENDING: 'bg-yellow-100 text-yellow-700',
  PARTIALLY_ACCEPTED: 'bg-orange-100 text-orange-700',
  ACCEPTED: 'bg-green-100 text-green-700',
  CLOSED: 'bg-blue-100 text-blue-700',
};
const GRN_TYPE_COLORS = { DOMESTIC: 'bg-purple-100 text-purple-700', IMPORT: 'bg-blue-100 text-blue-700' };
const fmtInr = n => n ? `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '₹0';
const EMPTY_GRN_FORM = { grnType: 'DOMESTIC', poId: '', ipoId: '', gateInwardEntryId: '', landedCostId: '', warehouseId: '', vehicleNumber: '', dcNumber: '', invoiceNumber: '', invoiceDate: '', remarks: '' };

function AllGrnsTab({ warehouses, onDone, onError }) {
  const [grns, setGrns] = useState([]);
  const [stats, setStats] = useState(null);
  const [pos, setPos] = useState([]);
  const [ipos, setIpos] = useState([]);
  const [gateEntries, setGateEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [grnType, setGrnType] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [showModal, setShowModal] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [grnDetails, setGrnDetails] = useState({});
  const [form, setForm] = useState(EMPTY_GRN_FORM);
  const [items, setItems] = useState([]);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, limit: 20 });
      if (search) params.set('search', search);
      if (status) params.set('status', status);
      if (grnType) params.set('grnType', grnType);
      const [grnRes, statsRes, poRes, ipoRes, ginRes] = await Promise.all([
        api(`/grn?${params}`),
        api('/grn/stats').catch(() => null),
        api('/purchase-orders?limit=200').catch(() => []),
        api('/import-orders?limit=100').catch(() => []),
        api('/gate-inward?limit=100').catch(() => []),
      ]);
      const grnList = listOf(grnRes);
      setGrns(grnList);
      setTotalPages(grnRes?.totalPages || 1);
      setTotal(grnRes?.total ?? grnList.length);
      if (statsRes) setStats(statsRes);
      setPos(listOf(poRes));
      setIpos(listOf(ipoRes).filter(i => ['CUSTOMS_CLEARED', 'SHIPPED'].includes(i.status)));
      const alreadyCoveredGinIds = new Set(grnList.map(g => g.gateInwardEntryId).filter(Boolean));
      setGateEntries(listOf(ginRes).filter(g => ['VERIFIED', 'SENT_TO_STORES', 'COMPLETED'].includes(g.status) && !alreadyCoveredGinIds.has(g.id)));
    } catch (e) { onError(e); }
    setLoading(false);
  }, [page, search, status, grnType, onError]);
  useEffect(() => { fetchAll(); }, [fetchAll]);

  async function toggleExpand(grn) {
    const willOpen = expandedId !== grn.id;
    setExpandedId(willOpen ? grn.id : null);
    if (willOpen && !grnDetails[grn.id]) {
      try {
        const full = await api(`/grn/${grn.id}`);
        setGrnDetails(prev => ({ ...prev, [grn.id]: full }));
      } catch (e) { onError(e); }
    }
  }

  async function handleSourceSelect(type, id) {
    if (!id) { setItems([]); return; }
    setForm(f => ({ ...f, [type === 'IMPORT' ? 'ipoId' : 'poId']: id }));
    try {
      if (type === 'IMPORT') {
        const [ipo, lcs] = await Promise.all([api(`/import-orders/${id}`), api(`/landed-costs/ipo/${id}`).catch(() => [])]);
        const lcItems = {};
        const lc = (lcs || [])[0];
        if (lc) { setForm(f => ({ ...f, landedCostId: lc.id })); lc.items?.forEach(i => { lcItems[i.ipoItemId] = i.landedCostPerUnit; }); }
        setItems((ipo.items || []).map(item => ({
          ipoItemId: item.id, itemCode: item.itemCode, itemName: item.itemName, uom: item.uom,
          orderedQty: item.orderedQty, previouslyReceived: 0, receivedQty: item.orderedQty,
          unitPrice: item.unitPriceInr || item.unitPriceForeign, landedCostPerUnit: lcItems[item.id] || 0,
        })));
      } else {
        const po = await api(`/purchase-orders/${id}`);
        setItems((po.items || []).map(item => ({
          poItemId: item.id, itemCode: item.itemCode, itemName: item.itemName, uom: item.uom,
          orderedQty: item.orderedQty, previouslyReceived: 0, receivedQty: item.orderedQty,
          unitPrice: item.unitPrice, landedCostPerUnit: 0,
        })));
      }
    } catch (e) { onError(e); }
  }

  async function handleGinSelect(ginId) {
    if (!ginId) { setForm(f => ({ ...f, gateInwardEntryId: '' })); setItems([]); return; }
    try {
      const gin = await api(`/gate-inward/${ginId}`);
      setForm(f => ({ ...f, gateInwardEntryId: ginId, invoiceNumber: gin.invoiceNumber || f.invoiceNumber, invoiceDate: gin.invoiceDate ? gin.invoiceDate.split('T')[0] : f.invoiceDate }));
      if (gin.poId) {
        await handleSourceSelect('DOMESTIC', gin.poId);
        if (Array.isArray(gin.items) && gin.items.length > 0) {
          const ginQtyByCode = {};
          gin.items.forEach(gi => { ginQtyByCode[gi.itemCode] = gi.quantity; });
          setItems(prev => prev.map(it => (ginQtyByCode[it.itemCode] != null ? { ...it, receivedQty: ginQtyByCode[it.itemCode] } : it)));
        }
      }
    } catch (e) { onError(e); }
  }

  function openNewGrn() {
    setForm(EMPTY_GRN_FORM);
    setItems([]); setModalError('');
    setShowModal(true);
  }

  async function handleCreate() {
    setModalError('');
    if (!form.warehouseId) { setModalError('Select a Warehouse'); return; }
    if (form.grnType === 'IMPORT' && !form.ipoId) { setModalError('Select an Import PO'); return; }
    if (form.grnType !== 'IMPORT' && !form.poId) { setModalError('Select a Purchase Order'); return; }
    if (items.length === 0) { setModalError('Add at least one item to receive'); return; }
    if (items.some(i => !i.receivedQty || i.receivedQty <= 0)) { setModalError('Every item needs a Received Qty greater than 0'); return; }
    setSaving(true);
    try {
      const body = { ...form, items: items.map(({ totalValue, ...i }) => ({ ...i })) };
      ['poId', 'ipoId', 'gateInwardEntryId', 'landedCostId', 'vehicleNumber', 'dcNumber', 'invoiceNumber', 'remarks'].forEach(k => { if (!body[k]) delete body[k]; });
      if (body.invoiceDate) body.invoiceDate = new Date(body.invoiceDate).toISOString(); else delete body.invoiceDate;
      await api('/grn', { method: 'POST', body: JSON.stringify(body) });
      setShowModal(false);
      onDone();
      await fetchAll();
    } catch (e) { setModalError(e.message || 'Failed'); }
    setSaving(false);
  }

  const totalGrnValue = items.reduce((s, i) => s + (parseFloat(i.receivedQty) * parseFloat(i.unitPrice) || 0), 0);

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-4">
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: 'Total GRNs', value: stats.total, color: 'bg-gray-50' },
            { label: 'IQC Pending', value: stats.iqcPending, color: 'bg-yellow-50' },
            { label: 'Accepted', value: stats.accepted, color: 'bg-green-50' },
            { label: 'Total Value', value: fmtInr(stats.totalValue), color: 'bg-blue-50' },
          ].map(s => (
            <div key={s.label} className={`${s.color} rounded-lg p-4 text-center`}>
              <div className="text-xl font-bold text-gray-800">{s.value}</div>
              <div className="text-xs text-gray-500 mt-1">{s.label}</div>
            </div>
          ))}
        </div>
      )}

      <div className="flex justify-between items-center">
        <p className="text-xs text-gray-400">Import GRNs and GRNs with no Gate Inward entry are created here.</p>
        <button onClick={openNewGrn} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700">+ New GRN</button>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-200">
        <div className="p-4 border-b flex gap-3 flex-wrap">
          <input className="border rounded-lg px-3 py-2 text-sm flex-1 min-w-48" placeholder="Search GRN number, invoice, DC..." value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
          <select className="border rounded-lg px-3 py-2 text-sm" value={grnType} onChange={e => { setGrnType(e.target.value); setPage(1); }}>
            <option value="">All Types</option>
            <option value="DOMESTIC">Domestic</option>
            <option value="IMPORT">Import</option>
          </select>
          <select className="border rounded-lg px-3 py-2 text-sm" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All Status</option>
            {Object.keys(GRN_STATUS_COLORS).map(s => <option key={s}>{s}</option>)}
          </select>
          <span className="text-sm text-gray-500 self-center">{total} GRNs</span>
        </div>

        {grns.length === 0 ? (
          <div className="text-center py-10 text-gray-400">No GRNs found</div>
        ) : grns.map(grn => (
          <div key={grn.id} className="border-b last:border-b-0">
            <div className="p-4 flex items-center justify-between cursor-pointer hover:bg-gray-50 flex-wrap gap-2" onClick={() => toggleExpand(grn)}>
              <div className="flex items-center gap-3 flex-wrap">
                <span className="font-mono font-bold text-blue-600 text-sm">{grn.grnNumber}</span>
                <span className={`px-2 py-1 rounded-full text-xs font-bold ${GRN_TYPE_COLORS[grn.grnType]}`}>{grn.grnType}</span>
                <span className="text-gray-600 text-xs">{grn.po?.vendor?.name || grn.ipo?.vendor?.name}</span>
                <span className="font-mono text-xs text-gray-400">{grn.po?.poNumber || grn.ipo?.ipoNumber}</span>
                <span className="text-xs text-gray-400">{grn.warehouse?.name}</span>
                <span className={`px-2 py-1 rounded-full text-xs font-medium ${GRN_STATUS_COLORS[grn.status]}`}>{grn.status?.replace(/_/g, ' ')}</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-gray-400">{grn._count?.items} items · {new Date(grn.receivedDate || grn.createdAt).toLocaleDateString()}</span>
                <span className="text-gray-400 text-xs">{expandedId === grn.id ? '▲' : '▼'}</span>
              </div>
            </div>
            {expandedId === grn.id && (
              <div className="px-4 pb-4 bg-gray-50 border-t">
                <div className="grid grid-cols-4 gap-3 py-3 text-xs text-gray-600 mb-3">
                  {grn.dcNumber && <div><span className="font-medium">DC:</span> {grn.dcNumber}</div>}
                  {grn.invoiceNumber && <div><span className="font-medium">Invoice:</span> {grn.invoiceNumber}</div>}
                  {grn.vehicleNumber && <div><span className="font-medium">Vehicle:</span> {grn.vehicleNumber}</div>}
                  <div><span className="font-medium">Received:</span> {new Date(grn.receivedDate || grn.createdAt).toLocaleDateString()}</div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-white text-gray-500 uppercase"><tr>{['Item Code', 'Item Name', 'UOM', 'Ordered', 'Received', 'Accepted', 'Rejected', 'Unit Price', 'LC/Unit', 'Total Value'].map(h => <th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr></thead>
                    <tbody className="divide-y divide-gray-100">
                      {(grnDetails[grn.id]?.items || []).map(item => (
                        <tr key={item.id} className="bg-white">
                          <td className="px-3 py-2 font-mono text-blue-600">{item.itemCode}</td>
                          <td className="px-3 py-2">{item.itemName}</td>
                          <td className="px-3 py-2 text-gray-500">{item.uom}</td>
                          <td className="px-3 py-2">{item.orderedQty}</td>
                          <td className="px-3 py-2 font-medium">{item.receivedQty}</td>
                          <td className="px-3 py-2 text-green-600">{item.acceptedQty}</td>
                          <td className="px-3 py-2 text-red-500">{item.rejectedQty}</td>
                          <td className="px-3 py-2">{fmtInr(item.unitPrice)}</td>
                          <td className="px-3 py-2 text-orange-600">{item.landedCostPerUnit ? fmtInr(item.landedCostPerUnit) : '—'}</td>
                          <td className="px-3 py-2 font-bold">{fmtInr(item.totalValue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ))}

        {totalPages > 1 && (
          <div className="p-4 border-t flex justify-center gap-2">
            <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="px-3 py-1 rounded border text-sm disabled:opacity-40">Prev</button>
            <span className="px-3 py-1 text-sm">{page} of {totalPages}</span>
            <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)} className="px-3 py-1 rounded border text-sm disabled:opacity-40">Next</button>
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-5xl max-h-screen overflow-y-auto">
            <div className="p-6 border-b flex justify-between sticky top-0 bg-white z-10">
              <h2 className="text-lg font-bold">New Goods Receipt Note</h2>
              <button onClick={() => setShowModal(false)} className="text-gray-400 text-xl">✕</button>
            </div>
            <div className="p-6 space-y-4">
              {modalError && <div className="bg-red-50 text-red-600 px-3 py-2 rounded text-sm">{modalError}</div>}
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm text-gray-600 mb-1">GRN Type *</label>
                  <select className="w-full border rounded-lg px-3 py-2 text-sm" value={form.grnType} onChange={e => { setForm(f => ({ ...f, grnType: e.target.value, poId: '', ipoId: '', landedCostId: '', gateInwardEntryId: '' })); setItems([]); }}>
                    <option value="DOMESTIC">Domestic</option>
                    <option value="IMPORT">Import</option>
                  </select>
                </div>
                {form.grnType === 'DOMESTIC' && (
                  <div className="col-span-2">
                    <label className="block text-sm text-gray-600 mb-1">Gate Inward Entry (optional - auto-fills PO/invoice below)</label>
                    <select className="w-full border rounded-lg px-3 py-2 text-sm" value={form.gateInwardEntryId} onChange={e => handleGinSelect(e.target.value)}>
                      <option value="">— No gate entry (enter manually) —</option>
                      {gateEntries.map(g => <option key={g.id} value={g.id}>{g.ginNumber} — {g.supplierName} {g.poNumber ? `(${g.poNumber})` : ''}</option>)}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-sm text-gray-600 mb-1">{form.grnType === 'IMPORT' ? 'Import PO' : 'Purchase Order'} *</label>
                  {form.gateInwardEntryId ? (
                    <input className="w-full border rounded-lg px-3 py-2 text-sm bg-gray-50 text-gray-600" disabled
                      value={(() => { const p = pos.find(p => p.id === form.poId); return p ? `${p.poNumber} — ${p.vendor?.name}` : 'Loading...'; })()}
                      title="Locked to the PO linked via the selected Gate Inward Entry" />
                  ) : (
                    <select className="w-full border rounded-lg px-3 py-2 text-sm" value={form.grnType === 'IMPORT' ? form.ipoId : form.poId} onChange={e => handleSourceSelect(form.grnType, e.target.value)}>
                      <option value="">— Select —</option>
                      {form.grnType === 'IMPORT' ? ipos.map(i => <option key={i.id} value={i.id}>{i.ipoNumber} — {i.vendor?.name}</option>) : pos.map(p => <option key={p.id} value={p.id}>{p.poNumber} — {p.vendor?.name}</option>)}
                    </select>
                  )}
                </div>
                <div>
                  <label className="block text-sm text-gray-600 mb-1">Warehouse *</label>
                  <select className="w-full border rounded-lg px-3 py-2 text-sm" value={form.warehouseId} onChange={e => setForm(f => ({ ...f, warehouseId: e.target.value }))}>
                    <option value="">— Select Warehouse —</option>
                    {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm text-gray-600 mb-1">Vehicle Number</label>
                  <input className="w-full border rounded-lg px-3 py-2 text-sm" value={form.vehicleNumber} onChange={e => setForm(f => ({ ...f, vehicleNumber: e.target.value }))} />
                </div>
                <div>
                  <label className="block text-sm text-gray-600 mb-1">DC Number</label>
                  <input className="w-full border rounded-lg px-3 py-2 text-sm font-mono" value={form.dcNumber} onChange={e => setForm(f => ({ ...f, dcNumber: e.target.value }))} />
                </div>
                <div>
                  <label className="block text-sm text-gray-600 mb-1">Invoice Number</label>
                  <input className="w-full border rounded-lg px-3 py-2 text-sm font-mono" value={form.invoiceNumber} onChange={e => setForm(f => ({ ...f, invoiceNumber: e.target.value }))} />
                </div>
              </div>

              {items.length > 0 && (
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <h3 className="font-semibold text-gray-700">Items to Receive</h3>
                    <span className="text-sm text-gray-500">Total: <strong>{fmtInr(totalGrnValue)}</strong></span>
                  </div>
                  <div className="overflow-x-auto border rounded-lg">
                    <table className="w-full text-xs">
                      <thead className="bg-gray-50 text-gray-500 uppercase"><tr>{['Sr. No', 'Item Code', 'Item Name', 'UOM', 'Ordered', 'Received Qty', 'Unit Price', 'LC/Unit', 'Total'].map(h => <th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr></thead>
                      <tbody className="divide-y divide-gray-100">
                        {items.map((item, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2 text-gray-500">{idx + 1}</td>
                            <td className="px-3 py-2 font-mono text-blue-600">{item.itemCode}</td>
                            <td className="px-3 py-2">{item.itemName}</td>
                            <td className="px-3 py-2 text-gray-500">{item.uom}</td>
                            <td className="px-3 py-2">{item.orderedQty}</td>
                            <td className="px-3 py-2">
                              <input type="number" className="w-20 border rounded px-2 py-1 text-xs" value={item.receivedQty}
                                onChange={e => { const v = parseFloat(e.target.value) || 0; setItems(prev => prev.map((it, i) => (i === idx ? { ...it, receivedQty: v } : it))); }} />
                            </td>
                            <td className="px-3 py-2">{fmtInr(item.unitPrice)}</td>
                            <td className="px-3 py-2 text-orange-600">{item.landedCostPerUnit ? fmtInr(item.landedCostPerUnit) : '—'}</td>
                            <td className="px-3 py-2 font-bold">{fmtInr(item.receivedQty * item.unitPrice)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
            <div className="p-6 border-t flex justify-end gap-3 sticky bottom-0 bg-white">
              <button onClick={() => setShowModal(false)} className="px-4 py-2 border rounded-lg text-sm text-gray-600">Cancel</button>
              <button onClick={handleCreate} disabled={saving || items.length === 0} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50">{saving ? 'Creating...' : 'Create GRN'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- TAB 2: Receive & Verify ----------
const PROBLEM_TYPES = ['WRONG_MATERIAL', 'SPECIFICATION_MISMATCH', 'BATCH_MISMATCH', 'UOM_MISMATCH', 'VISIBLE_DAMAGE', 'LABEL_MISMATCH', 'MIXED_MATERIAL', 'DOCUMENT_MISMATCH', 'UNKNOWN'];

function ReceiveVerifyTab({ onSent, onSaved, onFlagged, onError }) {
  const [grns, setGrns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [qtys, setQtys] = useState({});
  const [batches, setBatches] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [flagItem, setFlagItem] = useState(null); // { grnItemId, itemName, receivedQty, heldQty }
  const [flagForm, setFlagForm] = useState({ affectedQty: '', problemType: 'WRONG_MATERIAL', damageType: '', reason: '' });
  const [flagSaving, setFlagSaving] = useState(false);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const list = listOf(await api('/grn?status=DRAFT&limit=50'));
      // The list endpoint only returns _count.items (for the badge), not
      // the item rows themselves - without this, every GRN here showed an
      // empty table with no way to actually verify or send to IQC.
      const full = await Promise.all(list.map(g => api(`/grn/${g.id}`).catch(() => g)));
      setGrns(full);
      const q = {};
      const b = {};
      full.forEach(g => (g.items || []).forEach(it => { q[it.id] = it.receivedQty; b[it.id] = it.batchNumber || ''; }));
      setQtys(q);
      setBatches(b);
    } catch (e) { onError(e); }
    setLoading(false);
  }, [onError]);
  useEffect(() => { fetchList(); }, [fetchList]);

  async function saveVerification(grn) {
    setSavingId(grn.id);
    try {
      // STORE-009 section 30-31: batch number is optional - not every
      // material is batch-tracked, but this is what propagates through
      // to StockBatch and eventual location-level batch traceability.
      const items = (grn.items || []).map(it => ({ id: it.id, receivedQty: Number(qtys[it.id]), batchNumber: batches[it.id] || undefined }));
      await api(`/grn/${grn.id}`, { method: 'PUT', body: JSON.stringify({ items }) });
      onSaved();
      await fetchList();
    } catch (e) { onError(e); }
    setSavingId(null);
  }

  async function sendToIqc(grn) {
    setSavingId(grn.id);
    try {
      await api(`/grn/${grn.id}/submit`, { method: 'POST' });
      onSent();
      await fetchList();
    } catch (e) { onError(e); }
    setSavingId(null);
  }

  function openFlag(it) {
    setFlagItem(it);
    setFlagForm({ affectedQty: '', problemType: 'WRONG_MATERIAL', damageType: '', reason: '' });
  }

  async function submitFlag() {
    if (!flagForm.affectedQty || Number(flagForm.affectedQty) <= 0) { onError(new Error('Enter an affected quantity')); return; }
    setFlagSaving(true);
    try {
      await api(`/grn-discrepancies/grn-item/${flagItem.id}`, { method: 'POST', body: JSON.stringify({
        affectedQty: Number(flagForm.affectedQty), problemType: flagForm.problemType,
        ...(flagForm.problemType === 'VISIBLE_DAMAGE' && flagForm.damageType ? { damageType: flagForm.damageType } : {}),
        ...(flagForm.reason ? { reason: flagForm.reason } : {}),
      }) });
      setFlagItem(null);
      onFlagged();
      await fetchList();
    } catch (e) { onError(e); }
    setFlagSaving(false);
  }

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-3">
      {grns.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">Nothing pending verification.</div>}
      {grns.map(g => (
        <div key={g.id} className="bg-white rounded-xl border shadow-sm p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="font-mono text-blue-600 font-bold text-sm">{g.grnNumber}</span>
            <span className="text-xs text-gray-400">{g.warehouse?.name}</span>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase"><tr>{['Item','UOM','Ordered','Actual Physical Qty','Batch/Lot No.','Held',''].map(h=><th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr></thead>
            <tbody className="divide-y">
              {(g.items || []).map(it => (
                <tr key={it.id}>
                  <td className="px-3 py-2 text-xs">{it.itemName} <span className="text-gray-400 font-mono">({it.itemCode})</span></td>
                  <td className="px-3 py-2 text-xs text-gray-500">{it.uom}</td>
                  <td className="px-3 py-2 text-xs text-gray-500">{it.orderedQty}</td>
                  <td className="px-3 py-2"><input type="number" className="border rounded px-2 py-1 text-xs w-24" value={qtys[it.id] ?? ''} onChange={ev => setQtys(prev => ({ ...prev, [it.id]: ev.target.value }))} /></td>
                  <td className="px-3 py-2"><input type="text" placeholder="optional" className="border rounded px-2 py-1 text-xs w-28" value={batches[it.id] ?? ''} onChange={ev => setBatches(prev => ({ ...prev, [it.id]: ev.target.value }))} /></td>
                  <td className="px-3 py-2 text-xs">{it.heldQty > 0 ? <span className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 font-medium">{it.heldQty} held</span> : <span className="text-gray-300">—</span>}</td>
                  <td className="px-3 py-2"><button onClick={() => openFlag(it)} className="text-xs text-orange-600 hover:underline">Flag Issue</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex gap-2 mt-3">
            <button onClick={() => saveVerification(g)} disabled={savingId===g.id} className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm hover:bg-gray-200 disabled:opacity-50">Save Verified Qty</button>
            <button onClick={() => sendToIqc(g)} disabled={savingId===g.id} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50">Send to IQC</button>
          </div>
          {g.items?.some(it => it.heldQty > 0) && <p className="text-xs text-gray-400 mt-2">Held quantities are excluded from what goes to IQC - resolve them from the Discrepancies tab.</p>}
        </div>
      ))}

      {flagItem && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5">
            <h3 className="font-bold text-gray-900 mb-1">Flag a Discrepancy</h3>
            <p className="text-xs text-gray-500 mb-4">{flagItem.itemName} ({flagItem.itemCode}) — received {flagItem.receivedQty}, already held {flagItem.heldQty || 0}</p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-gray-500 mb-1">Problem Type</label>
                <select className="border rounded-lg px-3 py-2 text-sm w-full" value={flagForm.problemType} onChange={ev => setFlagForm(f => ({ ...f, problemType: ev.target.value }))}>
                  {PROBLEM_TYPES.map(p => <option key={p} value={p}>{p.replace(/_/g, ' ')}</option>)}
                </select>
              </div>
              {flagForm.problemType === 'VISIBLE_DAMAGE' && (
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Damage Type</label>
                  <select className="border rounded-lg px-3 py-2 text-sm w-full" value={flagForm.damageType} onChange={ev => setFlagForm(f => ({ ...f, damageType: ev.target.value }))}>
                    <option value="">Select...</option>
                    <option value="PACKAGING_DAMAGED">Packaging Damaged</option>
                    <option value="MATERIAL_DAMAGED">Material Damaged</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs text-gray-500 mb-1">Affected Quantity</label>
                <input type="number" className="border rounded-lg px-3 py-2 text-sm w-full" value={flagForm.affectedQty} onChange={ev => setFlagForm(f => ({ ...f, affectedQty: ev.target.value }))} />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Reason / Notes</label>
                <textarea className="border rounded-lg px-3 py-2 text-sm w-full" rows={2} value={flagForm.reason} onChange={ev => setFlagForm(f => ({ ...f, reason: ev.target.value }))} />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setFlagItem(null)} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
              <button onClick={submitFlag} disabled={flagSaving} className="px-4 py-2 bg-orange-600 text-white rounded-lg text-sm hover:bg-orange-700 disabled:opacity-50">{flagSaving ? 'Saving...' : 'Flag Discrepancy'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- TAB 3: IQC Handover ----------
function IqcHandoverTab({ onDone, onReversed, onError }) {
  const [grns, setGrns] = useState([]);
  const [iqcByGrn, setIqcByGrn] = useState({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [reverseId, setReverseId] = useState(null);
  const [reverseReason, setReverseReason] = useState('');
  const [handoverGrn, setHandoverGrn] = useState(null);
  const [confirmIqc, setConfirmIqc] = useState(null);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const list = listOf(await api('/grn?status=IQC_PENDING&limit=50'));
      // Same as Receive & Verify: the list endpoint has no item rows, and
      // the handover modal below needs them (remainingPutAwayQty etc.) -
      // fetch each GRN's full detail instead of using the list entry as-is.
      const [full, byGrn] = await Promise.all([
        Promise.all(list.map(g => api(`/grn/${g.id}`).catch(() => g))),
        (async () => {
          const map = {};
          await Promise.all(list.map(async g => {
            try { map[g.id] = listOf(await api(`/iqc/grn/${g.id}`)); } catch { map[g.id] = []; }
          }));
          return map;
        })(),
      ]);
      setGrns(full);
      setIqcByGrn(byGrn);
    } catch (e) { onError(e); }
    setLoading(false);
  }, [onError]);
  useEffect(() => { fetchList(); }, [fetchList]);

  function remainingQty(item) {
    return Math.max(item.receivedQty - (item.heldQty || 0) - (item.sentToIqcQty || 0), 0);
  }

  function openHandover(grn) {
    const qtys = {};
    (grn.items || []).forEach(it => { const r = remainingQty(it); if (r > 0) qtys[it.id] = r; });
    setHandoverGrn({ grn, qtys });
  }

  async function submitHandover() {
    const items = Object.entries(handoverGrn.qtys).filter(([, q]) => Number(q) > 0).map(([grnItemId, qty]) => ({ grnItemId, qty: Number(qty) }));
    if (items.length === 0) { onError(new Error('Enter a quantity for at least one item')); return; }
    setSavingId(handoverGrn.grn.id);
    try {
      const r = await api('/iqc', { method: 'POST', body: JSON.stringify({ grnId: handoverGrn.grn.id, items }) });
      setHandoverGrn(null);
      onDone(r.skippedIqc ? 'Material accepted directly - IQC not required' : 'Sent to IQC - awaiting QC receipt confirmation');
      await fetchList();
    } catch (e) { onError(e); }
    setSavingId(null);
  }

  function openConfirm(iqc) {
    const qtys = {};
    (iqc.items || []).forEach(it => { qtys[it.id] = it.receivedQty; });
    setConfirmIqc({ iqc, qtys });
  }

  async function submitConfirm() {
    const items = Object.entries(confirmIqc.qtys).map(([itemId, confirmedQty]) => ({ itemId, confirmedQty: Number(confirmedQty) }));
    setSavingId(confirmIqc.iqc.id);
    try {
      const r = await api(`/iqc/${confirmIqc.iqc.id}/confirm-receipt`, { method: 'POST', body: JSON.stringify({ items }) });
      setConfirmIqc(null);
      onDone(r.handoverMismatches?.length > 0
        ? `Receipt confirmed - ${r.handoverMismatches.length} item(s) short of what Store sent`
        : 'Receipt confirmed - matches what Store sent');
      await fetchList();
    } catch (e) { onError(e); }
    setSavingId(null);
  }

  async function confirmReverse() {
    if (!reverseReason.trim()) { onError(new Error('A reason is required to reverse a GRN')); return; }
    setSavingId(reverseId);
    try {
      await api(`/grn/${reverseId}/reverse`, { method: 'POST', body: JSON.stringify({ reason: reverseReason }) });
      setReverseId(null); setReverseReason('');
      onReversed();
      await fetchList();
    } catch (e) { onError(e); }
    setSavingId(null);
  }

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-3">
      {grns.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">Nothing pending IQC handover.</div>}
      {grns.map(g => {
        const inspections = iqcByGrn[g.id] || [];
        const totalRemaining = (g.items || []).reduce((s, it) => s + remainingQty(it), 0);
        return (
          <div key={g.id} className="bg-white rounded-xl border shadow-sm p-4">
            <div className="flex items-center justify-between mb-2">
              <div>
                <span className="font-mono text-blue-600 font-bold text-sm">{g.grnNumber}</span>
                <span className="text-xs text-gray-400 ml-3">{g.warehouse?.name}</span>
              </div>
              <div className="flex items-center gap-2">
                {inspections.length === 0 && (
                  <button onClick={() => { setReverseId(g.id); setReverseReason(''); }} className="px-3 py-2 text-red-600 text-xs hover:bg-red-50 rounded-lg">Reverse GRN</button>
                )}
                {totalRemaining > 0 && (
                  <button onClick={() => openHandover(g)} disabled={savingId===g.id} className="px-4 py-2 bg-purple-600 text-white rounded-lg text-sm hover:bg-purple-700 disabled:opacity-50">
                    {inspections.length > 0 ? 'Send More to IQC' : 'Handover to IQC'}
                  </button>
                )}
              </div>
            </div>
            {inspections.length > 0 && (
              <div className="space-y-1 mt-2">
                {inspections.map(iqc => (
                  <div key={iqc.id} className="flex items-center justify-between text-xs bg-gray-50 rounded-lg px-3 py-2">
                    <a href={`/inventory/iqc/${iqc.id}`} className="text-purple-600 hover:underline font-mono">{iqc.iqcNumber}</a>
                    <span className={`px-2 py-0.5 rounded-full font-medium ${iqc.status==='AWAITING_QC_RECEIPT' ? 'bg-orange-100 text-orange-700' : iqc.status==='APPROVED' ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'}`}>{iqc.status.replace(/_/g,' ')}</span>
                    {iqc.status === 'AWAITING_QC_RECEIPT' ? (
                      <button onClick={() => openConfirm(iqc)} className="text-blue-600 hover:underline">Confirm Receipt</button>
                    ) : <span className="text-gray-400">(view in Quality)</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {handoverGrn && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-5">
            <h3 className="font-bold text-gray-900 mb-1">Send to IQC</h3>
            <p className="text-xs text-gray-500 mb-4">Adjust quantities to send a partial batch - the remainder stays eligible for a later handover.</p>
            <div className="space-y-2">
              {(handoverGrn.grn.items || []).filter(it => remainingQty(it) > 0).map(it => (
                <div key={it.id} className="flex items-center justify-between gap-3">
                  <div className="text-xs">
                    <div>{it.itemName} <span className="text-gray-400 font-mono">({it.itemCode})</span></div>
                    <div className="text-gray-400">Remaining eligible: {remainingQty(it)}</div>
                  </div>
                  <input type="number" className="border rounded px-2 py-1 text-xs w-24" value={handoverGrn.qtys[it.id] ?? ''} onChange={ev => setHandoverGrn(h => ({ ...h, qtys: { ...h.qtys, [it.id]: ev.target.value } }))} />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setHandoverGrn(null)} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
              <button onClick={submitHandover} disabled={savingId===handoverGrn.grn.id} className="px-4 py-2 bg-purple-600 text-white rounded-lg text-sm hover:bg-purple-700 disabled:opacity-50">{savingId===handoverGrn.grn.id ? 'Sending...' : 'Send to IQC'}</button>
            </div>
          </div>
        </div>
      )}

      {confirmIqc && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-5">
            <h3 className="font-bold text-gray-900 mb-1">Confirm Physical Receipt</h3>
            <p className="text-xs text-gray-500 mb-4">Enter what was actually, physically received - a shortfall from what Store sent is flagged as a handover mismatch, not silently accepted.</p>
            <div className="space-y-2">
              {(confirmIqc.iqc.items || []).map(it => (
                <div key={it.id} className="flex items-center justify-between gap-3">
                  <div className="text-xs">
                    <div>{it.itemName} <span className="text-gray-400 font-mono">({it.itemCode})</span></div>
                    <div className="text-gray-400">Store sent: {it.receivedQty}</div>
                  </div>
                  <input type="number" className="border rounded px-2 py-1 text-xs w-24" value={confirmIqc.qtys[it.id] ?? ''} onChange={ev => setConfirmIqc(c => ({ ...c, qtys: { ...c.qtys, [it.id]: ev.target.value } }))} />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setConfirmIqc(null)} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
              <button onClick={submitConfirm} disabled={savingId===confirmIqc.iqc.id} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50">{savingId===confirmIqc.iqc.id ? 'Confirming...' : 'Confirm Receipt'}</button>
            </div>
          </div>
        </div>
      )}

      {reverseId && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5">
            <h3 className="font-bold text-gray-900 mb-1">Reverse GRN</h3>
            <p className="text-xs text-gray-500 mb-4">This can only be undone by a fresh receipt - it does not restore this GRN.</p>
            <label className="block text-xs text-gray-500 mb-1">Reason</label>
            <textarea className="border rounded-lg px-3 py-2 text-sm w-full" rows={3} value={reverseReason} onChange={ev => setReverseReason(ev.target.value)} />
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setReverseId(null)} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
              <button onClick={confirmReverse} disabled={savingId===reverseId} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm hover:bg-red-700 disabled:opacity-50">{savingId===reverseId ? 'Reversing...' : 'Reverse GRN'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- TAB 4: Put-Away ----------
function PutAwayTab({ onDone, onError }) {
  const [pending, setPending] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);
  const [bins, setBins] = useState([]);
  const [binAssign, setBinAssign] = useState({});
  const [saving, setSaving] = useState(false);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try { setPending(await api('/stock-putaway/pending-iqcs')); }
    catch (e) { onError(e); }
    setLoading(false);
  }, [onError]);
  useEffect(() => { fetchList(); }, [fetchList]);

  async function expand(iqc) {
    if (expandedId === iqc.id) { setExpandedId(null); return; }
    setExpandedId(iqc.id);
    try {
      const emptyBins = await api(`/rack-bin/bins/empty/${iqc.grn.warehouseId}`);
      const binList = listOf(emptyBins) || emptyBins || [];
      setBins(binList);
      const assign = {};
      // STORE-009 section 6: pre-fill the suggested bin when it's actually
      // in the empty/available list - still just a default, Store can
      // change it. STORE-008 section 34: qty defaults to remainingPutAwayQty
      // (what's still eligible), not the full acceptedQty.
      (iqc.items || []).filter(it => it.remainingPutAwayQty > 0).forEach(it => {
        const suggestedAvailable = it.suggestedLocation && binList.some(b => b.id === it.suggestedLocation.binId);
        assign[it.id] = { binId: suggestedAvailable ? it.suggestedLocation.binId : '', qty: it.remainingPutAwayQty };
      });
      setBinAssign(assign);
    } catch (e) { onError(e); }
  }

  async function confirmPutaway(iqc) {
    const items = Object.entries(binAssign).filter(([, v]) => v.binId && v.qty > 0);
    if (items.length === 0) { onError(new Error('Select a bin and qty for at least one item')); return; }
    setSaving(true);
    try {
      const itemPayload = items.map(([itemId, v]) => {
        const it = (iqc.items || []).find(i => i.id === itemId);
        // iqcItemId is what lets the backend cross-check this qty against
        // remaining acceptedQty and block an over-put-away attempt -
        // without it the check is silently skipped entirely.
        return { binId: v.binId, iqcItemId: it.id, itemCode: it.itemCode, itemName: it.itemName, uom: it.uom, qty: Number(v.qty), unitCost: 0 };
      });
      const putaway = await api('/stock-putaway', { method: 'POST', body: JSON.stringify({
        grnId: iqc.grnId, iqcId: iqc.id, warehouseId: iqc.grn.warehouseId, items: itemPayload,
      }) });
      await api(`/stock-putaway/${putaway.id}/complete`, { method: 'POST' });
      setExpandedId(null);
      await fetchList();
      onDone();
    } catch (e) { onError(e); }
    setSaving(false);
  }

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-3">
      {pending.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">Nothing waiting for put-away.</div>}
      {pending.map(iqc => (
        <div key={iqc.id} className="bg-white rounded-xl border shadow-sm">
          <button onClick={() => expand(iqc)} className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 text-left">
            <div>
              <span className="font-mono text-green-600 font-bold text-sm">{iqc.iqcNumber}</span>
              <span className="text-xs text-gray-500 ml-3">{iqc.grn?.grnNumber}</span>
              <span className="text-xs text-gray-400 ml-3">{iqc.grn?.warehouse?.name}</span>
              <span className="text-xs text-gray-400 ml-3">Pending {formatAge(iqc.updatedAt)}</span>
            </div>
            <span className="text-xs text-gray-400">{expandedId === iqc.id ? 'Collapse' : 'Put-Away'}</span>
          </button>
          {expandedId === iqc.id && (
            <div className="border-t p-4 space-y-3">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase"><tr>{['Item','Remaining to Place','Suggested','Bin','Qty to Place'].map(h=><th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr></thead>
                <tbody className="divide-y">
                  {(iqc.items || []).filter(it => it.remainingPutAwayQty > 0).map(it => (
                    <tr key={it.id}>
                      <td className="px-3 py-2 text-xs">{it.itemName}</td>
                      <td className="px-3 py-2 text-xs font-bold text-green-600">{it.remainingPutAwayQty}</td>
                      <td className="px-3 py-2 text-xs text-gray-400">{it.suggestedLocation ? `${it.suggestedLocation.rackCode || ''}/${it.suggestedLocation.binCode}` : '-'}</td>
                      <td className="px-3 py-2">
                        <select className="border rounded px-2 py-1 text-xs" value={binAssign[it.id]?.binId || ''} onChange={ev => setBinAssign(prev => ({ ...prev, [it.id]: { ...prev[it.id], binId: ev.target.value } }))}>
                          <option value="">Select bin...</option>
                          {bins.map(b => <option key={b.id} value={b.id}>{b.code}{it.suggestedLocation?.binId === b.id ? ' (suggested)' : ''}</option>)}
                        </select>
                      </td>
                      <td className="px-3 py-2"><input type="number" max={it.remainingPutAwayQty} className="border rounded px-2 py-1 text-xs w-20" value={binAssign[it.id]?.qty ?? ''} onChange={ev => setBinAssign(prev => ({ ...prev, [it.id]: { ...prev[it.id], qty: ev.target.value } }))} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-gray-400">Placing less than the remaining qty leaves the rest eligible for a later put-away batch.</p>
              <button onClick={() => confirmPutaway(iqc)} disabled={saving} className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm hover:bg-green-700 disabled:opacity-50">
                {saving ? 'Confirming...' : 'Confirm Put-Away'}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- TAB 5: Discrepancies (STORE-003/004/005) ----------
function DiscrepanciesTab({ warehouses, onDone, onError }) {
  const [subTab, setSubTab] = useState('Quantity'); // Quantity (short/excess) vs Material (wrong/damage/mismatch)
  const [shortages, setShortages] = useState([]);
  const [discrepancies, setDiscrepancies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [excessForm, setExcessForm] = useState(null); // { id, qty, reason }
  const [segregate, setSegregate] = useState(null); // { id, binId }
  const [bins, setBins] = useState([]);
  const [resolveDirect, setResolveDirect] = useState(null); // { id, resolution, reason }
  const [requestAuth, setRequestAuth] = useState(null); // { id, resolution, reason }

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, d] = await Promise.all([
        api('/store-receiving/shortages?limit=100'),
        api('/grn-discrepancies?limit=100'),
      ]);
      setShortages(listOf(s).filter(r => r.status !== 'RESOLVED' && r.status !== 'APPROVED_SHORT_CLOSURE' && r.status !== 'APPROVED_EXCESS'));
      setDiscrepancies(listOf(d).filter(r => r.status !== 'RESOLVED' && r.status !== 'CANCELLED'));
    } catch (e) { onError(e); }
    setLoading(false);
  }, [onError]);
  useEffect(() => { fetchAll(); }, [fetchAll]);

  async function openSegregate(rec) {
    setSegregate({ id: rec.id, binId: '' });
    try {
      const wid = rec.grn?.warehouseId;
      if (wid) { const b = await api(`/rack-bin/bins/empty/${wid}`); setBins(listOf(b) || b || []); }
    } catch { setBins([]); }
  }

  async function saveExcessApproval() {
    if (!excessForm.qty || Number(excessForm.qty) <= 0) { onError(new Error('Enter a quantity to approve')); return; }
    setBusyId(excessForm.id);
    try {
      await api(`/store-receiving/shortages/${excessForm.id}/approve-excess`, { method: 'POST', body: JSON.stringify({ qty: Number(excessForm.qty), reason: excessForm.reason || 'Approved' }) });
      setExcessForm(null); onDone(); await fetchAll();
    } catch (e) { onError(e); }
    setBusyId(null);
  }

  async function purchaseReview(id, purchaseStatus) {
    setBusyId(id);
    try { await api(`/grn-discrepancies/${id}/purchase-review`, { method: 'POST', body: JSON.stringify({ purchaseStatus }) }); onDone(); await fetchAll(); }
    catch (e) { onError(e); }
    setBusyId(null);
  }

  async function qcReview(id, qcStatus) {
    setBusyId(id);
    try { await api(`/grn-discrepancies/${id}/qc-review`, { method: 'POST', body: JSON.stringify({ qcStatus }) }); onDone(); await fetchAll(); }
    catch (e) { onError(e); }
    setBusyId(null);
  }

  async function saveSegregate() {
    if (!segregate.binId) { onError(new Error('Select a bin')); return; }
    setBusyId(segregate.id);
    try {
      await api(`/grn-discrepancies/${segregate.id}/segregate`, { method: 'POST', body: JSON.stringify({ binId: segregate.binId }) });
      setSegregate(null); onDone(); await fetchAll();
    } catch (e) { onError(e); }
    setBusyId(null);
  }

  async function saveResolveDirect() {
    if (!resolveDirect.reason?.trim()) { onError(new Error('A reason is required')); return; }
    setBusyId(resolveDirect.id);
    try {
      await api(`/grn-discrepancies/${resolveDirect.id}/resolve-direct`, { method: 'POST', body: JSON.stringify({ resolution: resolveDirect.resolution, reason: resolveDirect.reason }) });
      setResolveDirect(null); onDone(); await fetchAll();
    } catch (e) { onError(e); }
    setBusyId(null);
  }

  async function saveRequestAuth() {
    if (!requestAuth.reason?.trim()) { onError(new Error('A reason is required')); return; }
    setBusyId(requestAuth.id);
    try {
      await api(`/grn-discrepancies/${requestAuth.id}/request-resolution`, { method: 'POST', body: JSON.stringify({ resolution: requestAuth.resolution, reason: requestAuth.reason }) });
      setRequestAuth(null); onDone(); await fetchAll();
    } catch (e) { onError(e); }
    setBusyId(null);
  }

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {['Quantity', 'Material'].map(t => (
          <button key={t} onClick={() => setSubTab(t)} className={`px-3 py-1.5 text-xs font-medium rounded-full ${subTab===t ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600'}`}>
            {t === 'Quantity' ? 'Short / Excess' : 'Wrong / Damaged / Mismatch'}
          </button>
        ))}
      </div>

      {subTab === 'Quantity' && (
        <div className="space-y-3">
          {shortages.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">No open short/excess quantity issues.</div>}
          {shortages.map(s => (
            <div key={s.id} className="bg-white rounded-xl border shadow-sm p-4">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-mono text-sm font-bold">{s.discrepancyNumber}</span>
                  <span className={`ml-2 px-2 py-0.5 rounded-full text-xs font-medium ${s.discrepancyType === 'EXCESS' ? 'bg-purple-100 text-purple-700' : 'bg-yellow-100 text-yellow-700'}`}>{s.discrepancyType}</span>
                  <span className="text-xs text-gray-400 ml-3">{s.grnItem?.grn?.grnNumber || s.storeReceivingItem?.storeReceiving?.receivingNumber}</span>
                </div>
                <span className="text-xs text-gray-500">{s.status}</span>
              </div>
              <p className="text-sm text-gray-700 mt-1">{s.itemName} <span className="text-gray-400 font-mono text-xs">({s.itemCode})</span> — expected {s.expectedQty}, received {s.actualQty}</p>
              {s.discrepancyType === 'EXCESS' ? (
                <p className="text-xs text-gray-500 mt-1">Excess {s.excessQty} · approved so far {s.approvedExcessQty} · outstanding {s.outstandingExcessQty}</p>
              ) : (
                <p className="text-xs text-gray-500 mt-1">Short {s.shortQty} · outstanding {s.outstandingQty}</p>
              )}
              {s.discrepancyType === 'EXCESS' && s.outstandingExcessQty > 0 && (
                <button onClick={() => setExcessForm({ id: s.id, qty: '', reason: '' })} className="mt-2 px-3 py-1.5 bg-purple-600 text-white rounded-lg text-xs hover:bg-purple-700">Approve Excess</button>
              )}
            </div>
          ))}
        </div>
      )}

      {subTab === 'Material' && (
        <div className="space-y-3">
          {discrepancies.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">No open material discrepancies.</div>}
          {discrepancies.map(d => (
            <div key={d.id} className="bg-white rounded-xl border shadow-sm p-4">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-mono text-sm font-bold">{d.discrepancyNumber}</span>
                  <span className="ml-2 px-2 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-700">{d.problemType?.replace(/_/g, ' ')}</span>
                  <span className="text-xs text-gray-400 ml-3">{d.grn?.grnNumber}</span>
                </div>
                <span className="text-xs text-gray-500">{d.status}</span>
              </div>
              <p className="text-sm text-gray-700 mt-1">{d.itemName} <span className="text-gray-400 font-mono text-xs">({d.itemCode})</span> — affected {d.affectedQty}</p>
              {d.reason && <p className="text-xs text-gray-500 mt-1">{d.reason}</p>}
              <div className="flex flex-wrap items-center gap-3 mt-2 text-xs">
                <span>Purchase: <b>{d.purchaseStatus}</b></span>
                <span>QC: <b>{d.qcStatus}</b></span>
                {d.holdBinId ? <span className="text-green-600">Segregated to a hold bin</span> : d.status !== 'RESOLVED' && <button onClick={() => openSegregate(d)} className="text-blue-600 hover:underline">Segregate to bin</button>}
              </div>
              <div className="flex flex-wrap gap-2 mt-3">
                {d.purchaseStatus === 'NOTIFIED' && (
                  <>
                    <button disabled={busyId===d.id} onClick={() => purchaseReview(d.id, 'COMMERCIALLY_ACCEPTED')} className="px-3 py-1 bg-gray-100 rounded-lg text-xs hover:bg-gray-200">Purchase: Accept</button>
                    <button disabled={busyId===d.id} onClick={() => purchaseReview(d.id, 'RETURN_REQUIRED')} className="px-3 py-1 bg-gray-100 rounded-lg text-xs hover:bg-gray-200">Purchase: Return</button>
                    <button disabled={busyId===d.id} onClick={() => purchaseReview(d.id, 'REPLACEMENT_REQUIRED')} className="px-3 py-1 bg-gray-100 rounded-lg text-xs hover:bg-gray-200">Purchase: Replace</button>
                  </>
                )}
                {d.qcStatus === 'PENDING' && (
                  <>
                    <button disabled={busyId===d.id} onClick={() => qcReview(d.id, 'ACCEPTED')} className="px-3 py-1 bg-green-50 text-green-700 rounded-lg text-xs hover:bg-green-100">QC: Accept</button>
                    <button disabled={busyId===d.id} onClick={() => qcReview(d.id, 'REJECTED')} className="px-3 py-1 bg-red-50 text-red-700 rounded-lg text-xs hover:bg-red-100">QC: Reject</button>
                  </>
                )}
                {!d.resolutionApprovalRequestId && d.status !== 'RESOLVED' && (
                  <>
                    <button disabled={busyId===d.id} onClick={() => setRequestAuth({ id: d.id, resolution: 'ACCEPT_AUTHORIZED', reason: '' })} className="px-3 py-1 bg-blue-50 text-blue-700 rounded-lg text-xs hover:bg-blue-100">Request Authorized Accept</button>
                    <button disabled={busyId===d.id} onClick={() => setResolveDirect({ id: d.id, resolution: 'RETURN_TO_VENDOR', reason: '' })} className="px-3 py-1 bg-gray-100 rounded-lg text-xs hover:bg-gray-200">Resolve (Return/Replace/Hold/Other)</button>
                  </>
                )}
                {d.resolutionApprovalRequestId && <span className="text-xs text-blue-600">Resolution requested - awaiting approval</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {excessForm && (
        <Modal title="Approve Excess" onClose={() => setExcessForm(null)}>
          <label className="block text-xs text-gray-500 mb-1">Quantity to approve</label>
          <input type="number" className="border rounded-lg px-3 py-2 text-sm w-full mb-3" value={excessForm.qty} onChange={ev => setExcessForm(f => ({ ...f, qty: ev.target.value }))} />
          <label className="block text-xs text-gray-500 mb-1">Reason</label>
          <textarea className="border rounded-lg px-3 py-2 text-sm w-full" rows={2} value={excessForm.reason} onChange={ev => setExcessForm(f => ({ ...f, reason: ev.target.value }))} />
          <ModalActions onCancel={() => setExcessForm(null)} onSave={saveExcessApproval} saving={busyId===excessForm.id} label="Approve" color="purple" />
        </Modal>
      )}

      {segregate && (
        <Modal title="Segregate to Hold Bin" onClose={() => setSegregate(null)}>
          <label className="block text-xs text-gray-500 mb-1">Bin</label>
          <select className="border rounded-lg px-3 py-2 text-sm w-full" value={segregate.binId} onChange={ev => setSegregate(s => ({ ...s, binId: ev.target.value }))}>
            <option value="">Select an empty bin...</option>
            {bins.map(b => <option key={b.id} value={b.id}>{b.code}</option>)}
          </select>
          <ModalActions onCancel={() => setSegregate(null)} onSave={saveSegregate} saving={busyId===segregate.id} label="Segregate" color="blue" />
        </Modal>
      )}

      {resolveDirect && (
        <Modal title="Resolve Discrepancy" onClose={() => setResolveDirect(null)}>
          <label className="block text-xs text-gray-500 mb-1">Resolution</label>
          <select className="border rounded-lg px-3 py-2 text-sm w-full mb-3" value={resolveDirect.resolution} onChange={ev => setResolveDirect(r => ({ ...r, resolution: ev.target.value }))}>
            <option value="RETURN_TO_VENDOR">Return to Vendor</option>
            <option value="REPLACE">Replace</option>
            <option value="HOLD_INVESTIGATION">Hold for Investigation</option>
            <option value="OTHER">Other</option>
          </select>
          <label className="block text-xs text-gray-500 mb-1">Reason</label>
          <textarea className="border rounded-lg px-3 py-2 text-sm w-full" rows={2} value={resolveDirect.reason} onChange={ev => setResolveDirect(r => ({ ...r, reason: ev.target.value }))} />
          <ModalActions onCancel={() => setResolveDirect(null)} onSave={saveResolveDirect} saving={busyId===resolveDirect.id} label="Resolve" color="gray" />
        </Modal>
      )}

      {requestAuth && (
        <Modal title="Request Authorized Resolution" onClose={() => setRequestAuth(null)}>
          <p className="text-xs text-gray-500 mb-3">This sends the material for management approval before it can become usable stock.</p>
          <label className="block text-xs text-gray-500 mb-1">Resolution</label>
          <select className="border rounded-lg px-3 py-2 text-sm w-full mb-3" value={requestAuth.resolution} onChange={ev => setRequestAuth(r => ({ ...r, resolution: ev.target.value }))}>
            <option value="ACCEPT_AUTHORIZED">Accept (Authorized)</option>
            <option value="RECLASSIFY">Reclassify</option>
          </select>
          <label className="block text-xs text-gray-500 mb-1">Reason</label>
          <textarea className="border rounded-lg px-3 py-2 text-sm w-full" rows={2} value={requestAuth.reason} onChange={ev => setRequestAuth(r => ({ ...r, reason: ev.target.value }))} />
          <ModalActions onCancel={() => setRequestAuth(null)} onSave={saveRequestAuth} saving={busyId===requestAuth.id} label="Send for Approval" color="blue" />
        </Modal>
      )}
    </div>
  );
}

function Modal({ title, children, onClose }) {
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5">
        <h3 className="font-bold text-gray-900 mb-3">{title}</h3>
        {children}
      </div>
    </div>
  );
}
function ModalActions({ onCancel, onSave, saving, label, color }) {
  const colors = { purple: 'bg-purple-600 hover:bg-purple-700', blue: 'bg-blue-600 hover:bg-blue-700', gray: 'bg-gray-700 hover:bg-gray-800' };
  return (
    <div className="flex justify-end gap-2 mt-5">
      <button onClick={onCancel} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
      <button onClick={onSave} disabled={saving} className={`px-4 py-2 text-white rounded-lg text-sm disabled:opacity-50 ${colors[color]}`}>{saving ? 'Saving...' : label}</button>
    </div>
  );
}

// ---------- TAB 6: Rejected ----------
function RejectedTab({ onDone, onError }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [disposition, setDisposition] = useState({});
  const [savingId, setSavingId] = useState(null);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const list = listOf(await api('/rejected-stock?limit=50'));
      setRecords(list.filter(r => r.status !== 'CLOSED'));
    } catch (e) { onError(e); }
    setLoading(false);
  }, [onError]);
  useEffect(() => { fetchList(); }, [fetchList]);

  async function saveDisposition(rec, itemId) {
    const value = disposition[itemId];
    if (!value) { onError(new Error('Select a disposition')); return; }
    setSavingId(itemId);
    try {
      await api(`/rejected-stock/${rec.id}/items/${itemId}/dispose`, { method: 'PUT', body: JSON.stringify({ disposition: value }) });
      onDone();
      await fetchList();
    } catch (e) { onError(e); }
    setSavingId(null);
  }

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-3">
      {records.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">No rejected stock pending disposition.</div>}
      {records.map(rec => (
        <div key={rec.id} className="bg-white rounded-xl border shadow-sm p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="font-mono text-red-600 font-bold text-sm">{rec.rejectionNumber}</span>
            <span className="text-xs text-gray-400">{rec.warehouse?.name}</span>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase"><tr>{['Item','Rejected Qty','Disposition','Status',''].map(h=><th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr></thead>
            <tbody className="divide-y">
              {(rec.items || []).map(it => (
                <tr key={it.id}>
                  <td className="px-3 py-2 text-xs">{it.itemName}</td>
                  <td className="px-3 py-2 text-xs font-bold text-red-600">{it.rejectedQty}</td>
                  <td className="px-3 py-2">
                    {it.disposition === 'PENDING' ? (
                      <select className="border rounded px-2 py-1 text-xs" value={disposition[it.id] || ''} onChange={ev => setDisposition(prev => ({ ...prev, [it.id]: ev.target.value }))}>
                        <option value="">Select...</option>
                        <option value="RTV">Return to Vendor</option>
                        <option value="SCRAPPED">Scrapped</option>
                        <option value="REWORK">Rework</option>
                        <option value="ACCEPTED">Accepted (override)</option>
                      </select>
                    ) : it.disposition === 'RTV' ? (
                      <Link href={`/inventory/rtv-requests?rejectedStockItemId=${it.id}`} className="text-xs text-blue-600 hover:underline">RTV - Manage &rarr;</Link>
                    ) : <span className="text-xs text-gray-500">{it.disposition}</span>}
                  </td>
                  <td className="px-3 py-2 text-xs">{it.disposition === 'PENDING' ? <span className="px-2 py-1 rounded-full bg-yellow-100 text-yellow-700 text-xs">Pending</span> : <span className="px-2 py-1 rounded-full bg-gray-100 text-gray-600 text-xs">Dispositioned</span>}</td>
                  <td className="px-3 py-2">
                    {it.disposition === 'PENDING' && (
                      <button onClick={() => saveDisposition(rec, it.id)} disabled={savingId===it.id} className="px-3 py-1 bg-red-600 text-white rounded text-xs hover:bg-red-700 disabled:opacity-50">Save</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

// ---------- TAB 7: Hold (STORE-008) ----------
function HoldTab({ onDone, onError }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reinspect, setReinspect] = useState({});
  const [savingId, setSavingId] = useState(null);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const list = listOf(await api('/hold-stock?limit=50'));
      setRecords(list.filter(r => r.status !== 'CLOSED'));
    } catch (e) { onError(e); }
    setLoading(false);
  }, [onError]);
  useEffect(() => { fetchList(); }, [fetchList]);

  function startReinspect(item) {
    setReinspect(prev => ({ ...prev, [item.id]: { passQty: item.holdQty, failQty: 0, notes: '' } }));
  }

  async function submitReinspect(rec, item) {
    const r = reinspect[item.id];
    if (!r) return;
    const total = Number(r.passQty) + Number(r.failQty);
    if (total <= 0) { onError(new Error('Enter a pass or fail quantity')); return; }
    if (total > item.holdQty) { onError(new Error(`Reinspected qty (${total}) cannot exceed held qty (${item.holdQty})`)); return; }
    setSavingId(item.id);
    try {
      await api(`/hold-stock/${rec.id}/items/${item.id}/reinspect`, {
        method: 'POST',
        body: JSON.stringify({ passQty: Number(r.passQty), failQty: Number(r.failQty), notes: r.notes || undefined }),
      });
      setReinspect(prev => { const n = { ...prev }; delete n[item.id]; return n; });
      onDone();
      await fetchList();
    } catch (e) { onError(e); }
    setSavingId(null);
  }

  if (loading) return <div className="text-center py-12 text-gray-400">Loading...</div>;

  return (
    <div className="space-y-3">
      {records.length === 0 && <div className="text-center py-12 text-gray-400 bg-white rounded-xl border">No hold stock pending reinspection.</div>}
      {records.map(rec => (
        <div key={rec.id} className="bg-white rounded-xl border shadow-sm p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="font-mono text-orange-600 font-bold text-sm">{rec.holdNumber}</span>
            <span className="text-xs text-gray-400">{rec.warehouse?.name}</span>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase"><tr>{['Item', 'Hold Qty', 'Reason', 'Reinspection', ''].map(h => <th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr></thead>
            <tbody className="divide-y">
              {(rec.items || []).map(it => (
                <tr key={it.id}>
                  <td className="px-3 py-2 text-xs">{it.itemName}</td>
                  <td className="px-3 py-2 text-xs font-bold text-orange-600">{it.holdQty}</td>
                  <td className="px-3 py-2 text-xs text-gray-500">{it.holdReason || '-'}</td>
                  <td className="px-3 py-2">
                    {it.reinspectionStatus === 'PENDING' ? (
                      reinspect[it.id] ? (
                        <div className="flex items-center gap-2">
                          <div>
                            <label className="block text-[10px] text-gray-400">Pass</label>
                            <input type="number" className="border rounded px-2 py-1 text-xs w-16" value={reinspect[it.id].passQty} onChange={ev => setReinspect(prev => ({ ...prev, [it.id]: { ...prev[it.id], passQty: ev.target.value } }))} />
                          </div>
                          <div>
                            <label className="block text-[10px] text-gray-400">Fail</label>
                            <input type="number" className="border rounded px-2 py-1 text-xs w-16" value={reinspect[it.id].failQty} onChange={ev => setReinspect(prev => ({ ...prev, [it.id]: { ...prev[it.id], failQty: ev.target.value } }))} />
                          </div>
                        </div>
                      ) : (
                        <span className="px-2 py-1 rounded-full bg-orange-100 text-orange-700 text-xs">Pending decision</span>
                      )
                    ) : (
                      <span className="text-xs text-gray-500">{it.reinspectionStatus} (P{it.reinspectedPassQty}/F{it.reinspectedFailQty})</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {it.reinspectionStatus === 'PENDING' && (
                      reinspect[it.id] ? (
                        <button onClick={() => submitReinspect(rec, it)} disabled={savingId===it.id} className="px-3 py-1 bg-orange-600 text-white rounded text-xs hover:bg-orange-700 disabled:opacity-50">
                          {savingId===it.id ? 'Saving...' : 'Submit'}
                        </button>
                      ) : (
                        <button onClick={() => startReinspect(it)} className="px-3 py-1 border text-orange-600 rounded text-xs hover:bg-orange-50">Reinspect</button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
