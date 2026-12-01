'use client';
import { useState, useEffect, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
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
function listOf(d) { return Array.isArray(d) ? d : (d?.data || []); }

const TABS = ['Rejected Stock', 'RTV'];

export default function RejectedPage() {
  return (
    <Suspense fallback={null}>
      <RejectedPageInner />
    </Suspense>
  );
}

function RejectedPageInner() {
  const params = useSearchParams();
  const [activeTab, setActiveTab] = useState(params.get('tab') === 'rtv' ? 'RTV' : 'Rejected Stock');
  const [rtvPrefillItemId, setRtvPrefillItemId] = useState(params.get('rejectedStockItemId') || '');

  function goToRtv(itemId) {
    setRtvPrefillItemId(itemId);
    setActiveTab('RTV');
  }

  return (
    <AppLayout>
      <div className="p-6 max-w-7xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Rejected Stock</h1>
          <p className="text-gray-500 text-sm mt-1">Quarantine, disposition and Return-to-Vendor management for IQC rejected goods — one screen, follow the chain.</p>
        </div>

        <div className="flex gap-2 mb-6 border-b overflow-x-auto">
          {TABS.map(t => (
            <button key={t} onClick={() => setActiveTab(t)}
              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${activeTab===t ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
              {t}
            </button>
          ))}
        </div>

        {activeTab === 'Rejected Stock' && <RejectedStockTab onRequestRtv={goToRtv} />}
        {activeTab === 'RTV' && <RtvTab prefillItemId={rtvPrefillItemId} />}
      </div>
    </AppLayout>
  );
}

// ============================= Rejected Stock =============================
// Quarantine + disposition management for IQC-rejected goods.

const STATUS_COLORS = {
  QUARANTINED: 'bg-red-100 text-red-700',
  PARTIALLY_DISPOSITIONED: 'bg-yellow-100 text-yellow-700',
  CLOSED: 'bg-gray-100 text-gray-600',
};

const DISP_COLORS = {
  PENDING: 'bg-orange-100 text-orange-700',
  RTV: 'bg-blue-100 text-blue-700',
  SCRAPPED: 'bg-gray-100 text-gray-500',
  REWORK: 'bg-purple-100 text-purple-700',
  ACCEPTED: 'bg-green-100 text-green-700',
};

const DISPOSITIONS = ['RTV', 'SCRAPPED', 'REWORK', 'ACCEPTED'];

function RejectedStockTab({ onRequestRtv }) {
  const [records, setRecords] = useState([]);
  const [stats, setStats] = useState(null);
  const [approvedIqcs, setApprovedIqcs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [expandedId, setExpandedId] = useState(null);
  const [showDisposeModal, setShowDisposeModal] = useState(null);
  const [disposeForm, setDisposeForm] = useState({ disposition: 'RTV', dispositionNotes: '', dispositionBy: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [createMsg, setCreateMsg] = useState('');

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
    const params = new URLSearchParams({ page, limit: 20 });
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    const [recRes, statsRes, iqcRes] = await Promise.all([
      fetch(`${API}/rejected-stock?${params}`, { headers: { Authorization: `Bearer ${getToken()}` } }),
      fetch(`${API}/rejected-stock/stats`, { headers: { Authorization: `Bearer ${getToken()}` } }),
      fetch(`${API}/iqc?status=APPROVED&limit=100`, { headers: { Authorization: `Bearer ${getToken()}` } }),
    ]);
    if (recRes.ok) { const d = await recRes.json(); setRecords(d.data); setTotalPages(d.totalPages); setTotal(d.total); }
    if (statsRes.ok) setStats(await statsRes.json());
    if (iqcRes.ok) { const d = await iqcRes.json(); setApprovedIqcs(d.data?.filter(i => i._count?.items > 0) || []); }
    } catch {
    // A network hiccup on any one of these must not leave the page
    // stuck on "Loading..." forever (same failure mode fixed for CAPA).
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  async function handleCreateFromIqc(iqcId) {
    setSaving(true); setCreateMsg('');
    const res = await fetch(`${API}/rejected-stock/from-iqc/${iqcId}`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` } });
    const data = await res.json();
    if (res.ok) { setCreateMsg(`Created ${data.rejectionNumber}`); fetchAll(); }
    else setCreateMsg(data.message || 'Failed');
    setSaving(false);
  }

  async function handleDispose(recId, itemId) {
    setSaving(true); setError('');
    const res = await fetch(`${API}/rejected-stock/${recId}/items/${itemId}/dispose`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify(disposeForm),
    });
    const data = await res.json();
    if (res.ok) {
      setShowDisposeModal(null);
      // Update expanded record
      setRecords(prev => prev.map(r => r.id === recId ? { ...r, items: data.items, status: data.status } : r));
      fetchAll();
    } else setError(data.message || 'Failed');
    setSaving(false);
  }

  async function handleClose(id) {
    const res = await fetch(`${API}/rejected-stock/${id}/close`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` } });
    if (res.ok) fetchAll();
    else { const d = await res.json(); alert(d.message); }
  }

  async function handleExpand(id) {
    if (expandedId === id) { setExpandedId(null); return; }
    setExpandedId(id);
    const res = await fetch(`${API}/rejected-stock/${id}`, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (res.ok) {
      const data = await res.json();
      setRecords(prev => prev.map(r => r.id === id ? { ...r, items: data.items } : r));
    }
  }

  return (
    <>
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          {[
            { label: 'Total Records', value: stats.total, color: 'bg-gray-50' },
            { label: 'Quarantined', value: stats.quarantined, color: 'bg-red-50' },
            { label: 'Closed', value: stats.closed, color: 'bg-green-50' },
            { label: 'Total Rejected Qty', value: stats.totalRejectedQty, color: 'bg-orange-50' },
          ].map(s => (
            <div key={s.label} className={`${s.color} rounded-lg p-4 text-center`}>
              <div className="text-xl font-bold text-gray-800">{s.value}</div>
              <div className="text-xs text-gray-500 mt-1">{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {approvedIqcs.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6">
          <div className="text-sm font-semibold text-red-800 mb-2">⚠️ IQC Approved with rejections — Create quarantine records</div>
          {createMsg && <div className="text-xs text-green-600 mb-2">{createMsg}</div>}
          <div className="space-y-2">
            {approvedIqcs.map(iqc => (
              <div key={iqc.id} className="flex items-center justify-between bg-white rounded p-3 border">
                <div>
                  <span className="font-mono text-sm font-bold text-blue-600">{iqc.iqcNumber}</span>
                  <span className="ml-3 text-xs text-gray-500">GRN: {iqc.grn?.grnNumber}</span>
                </div>
                <button onClick={() => handleCreateFromIqc(iqc.id)} disabled={saving} className="px-3 py-1 text-xs bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-50">
                  Create Quarantine Record
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {stats?.byDisposition?.length > 0 && (
        <div className="bg-white rounded-xl border p-4 mb-6 flex gap-4 flex-wrap">
          <span className="text-xs font-semibold text-gray-500 self-center">DISPOSITION SUMMARY:</span>
          {stats.byDisposition.map(d => (
            <div key={d.disposition} className={`px-3 py-2 rounded-lg text-xs font-medium ${DISP_COLORS[d.disposition]}`}>
              {d.disposition}: {d._count} items · qty={d._sum.rejectedQty}
            </div>
          ))}
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-gray-200">
        <div className="p-4 border-b flex gap-3">
          <input className="border rounded-lg px-3 py-2 text-sm flex-1" placeholder="Search rejection number..." value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
          <select className="border rounded-lg px-3 py-2 text-sm" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All Status</option>
            {Object.keys(STATUS_COLORS).map(s => <option key={s}>{s}</option>)}
          </select>
          <span className="text-sm text-gray-500 self-center">{total} records</span>
        </div>

        <div className="space-y-0">
          {loading ? (
            <div className="text-center py-10 text-gray-400">Loading...</div>
          ) : records.length === 0 ? (
            <div className="text-center py-10 text-gray-400">No rejected stock records</div>
          ) : records.map(rec => (
            <div key={rec.id} className="border-b last:border-b-0">
              <div className="p-4 flex items-center justify-between cursor-pointer hover:bg-gray-50" onClick={() => handleExpand(rec.id)}>
                <div className="flex items-center gap-4">
                  <span className="font-mono font-bold text-red-600">{rec.rejectionNumber}</span>
                  <span className="font-mono text-xs text-gray-400">IQC: {rec.iqc?.iqcNumber}</span>
                  <span className="font-mono text-xs text-gray-400">GRN: {rec.grn?.grnNumber}</span>
                  <span className="text-xs text-gray-500">{rec.warehouse?.name}</span>
                  <span className={`px-2 py-1 rounded-full text-xs font-medium ${STATUS_COLORS[rec.status]}`}>{rec.status?.replace(/_/g,' ')}</span>
                  <span className="text-xs text-gray-500">{rec._count?.items || rec.items?.length || 0} items · qty={rec.totalRejectedQty}</span>
                </div>
                <div className="flex items-center gap-3">
                  {rec.status !== 'CLOSED' && (
                    <button onClick={e => { e.stopPropagation(); handleClose(rec.id); }} className="px-2 py-1 text-xs bg-gray-600 text-white rounded hover:bg-gray-700">Close</button>
                  )}
                  <span className="text-gray-400 text-xs">{expandedId === rec.id ? '▲' : '▼'}</span>
                </div>
              </div>

              {expandedId === rec.id && rec.items && (
                <div className="px-4 pb-4 bg-red-50 border-t">
                  <table className="w-full text-xs mt-3">
                    <thead className="bg-white text-gray-500 uppercase">
                      <tr>{['Item Code','Item Name','UOM','Rejected Qty','Reason','Disposition','Vendor Window','Action'].map(h => <th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-red-100">
                      {rec.items.map(item => (
                        <tr key={item.id} className="bg-white">
                          <td className="px-3 py-2 font-mono text-red-600">{item.itemCode}</td>
                          <td className="px-3 py-2">{item.itemName}</td>
                          <td className="px-3 py-2 text-gray-500">{item.uom}</td>
                          <td className="px-3 py-2 font-bold text-red-600">{item.rejectedQty}</td>
                          <td className="px-3 py-2 text-gray-600">{item.rejectionReason || '—'}</td>
                          <td className="px-3 py-2"><span className={`px-2 py-1 rounded-full text-xs font-medium ${DISP_COLORS[item.disposition]}`}>{item.disposition}</span></td>
                          <td className="px-3 py-2">
                            {item.disposition === 'RTV' && item.vendorPickupDeadline ? (
                              item.disposalEligible ? (
                                <span className="px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700">Window passed — eligible to scrap</span>
                              ) : (
                                <span className="text-xs text-gray-500">Vendor has until {new Date(item.vendorPickupDeadline).toLocaleDateString()}</span>
                              )
                            ) : <span className="text-xs text-gray-300">—</span>}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              {item.disposition === 'RTV' && (
                                <button onClick={() => onRequestRtv(item.id)} className="text-xs text-blue-600 hover:underline">Manage RTV &rarr;</button>
                              )}
                              {(item.disposition === 'PENDING' || item.disposition === 'RTV') && rec.status !== 'CLOSED' && (
                                <button onClick={() => { setShowDisposeModal({ recId: rec.id, itemId: item.id }); setDisposeForm({ disposition: item.disposition === 'RTV' ? 'SCRAPPED' : 'RTV', dispositionNotes: '', dispositionBy: '' }); setError(''); }} className="px-2 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-700">{item.disposition === 'RTV' ? 'Re-disposition' : 'Dispose'}</button>
                              )}
                              {item.disposition !== 'PENDING' && item.disposition !== 'RTV' && (
                                <span className="text-xs text-gray-400">{item.dispositionBy || '—'}</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {showDisposeModal && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md">
            <div className="p-6 border-b flex justify-between">
              <h2 className="text-lg font-bold text-red-700">Disposition Decision</h2>
              <button onClick={() => setShowDisposeModal(null)} className="text-gray-400 text-xl">✕</button>
            </div>
            <div className="p-6 space-y-4">
              {error && <div className="bg-red-50 text-red-600 px-3 py-2 rounded text-sm">{error}</div>}
              <div>
                <label className="block text-sm text-gray-600 mb-1">Disposition *</label>
                <div className="grid grid-cols-2 gap-2">
                  {DISPOSITIONS.map(d => (
                    <button key={d} onClick={() => setDisposeForm(f => ({ ...f, disposition: d }))}
                      className={`px-3 py-2 rounded-lg text-sm font-medium border-2 ${disposeForm.disposition === d ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                      {d === 'RTV' ? 'Return to Vendor' : d === 'SCRAPPED' ? 'Scrap' : d === 'REWORK' ? 'Rework' : 'Accept (Deviation)'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Disposition By</label>
                <input className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="Name of approver" value={disposeForm.dispositionBy} onChange={e => setDisposeForm(f => ({ ...f, dispositionBy: e.target.value }))} />
              </div>
              <div>
                <label className="block text-sm text-gray-600 mb-1">Notes</label>
                <textarea className="w-full border rounded-lg px-3 py-2 text-sm" rows={2} value={disposeForm.dispositionNotes} onChange={e => setDisposeForm(f => ({ ...f, dispositionNotes: e.target.value }))} />
              </div>
            </div>
            <div className="p-6 border-t flex justify-end gap-3">
              <button onClick={() => setShowDisposeModal(null)} className="px-4 py-2 border rounded-lg text-sm">Cancel</button>
              <button onClick={() => handleDispose(showDisposeModal.recId, showDisposeModal.itemId)} disabled={saving} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm disabled:opacity-50">{saving ? 'Saving...' : 'Confirm Disposition'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ============================= RTV (Return to Vendor) =============================
// Rejected material stays in plant custody until actual Gate-Out - preparing
// an RTV never makes it disappear early. This picks up where a "RTV" disposition
// on the Rejected Stock tab leaves off: Purchase authorization -> prepare -> Gate-Out.

function RtvTab({ prefillItemId }) {
  const [pending, setPending] = useState([]);
  const [readyForGateOut, setReadyForGateOut] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  const [requestQty, setRequestQty] = useState('');
  const [requestReason, setRequestReason] = useState('IQC_FAILED');
  const [approveForm, setApproveForm] = useState({});
  const [prepareForm, setPrepareForm] = useState({});
  const [gateOutForm, setGateOutForm] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, r] = await Promise.all([api('/rtv/pending'), api('/rtv/ready-for-gate-out')]);
      setPending(listOf(p)); setReadyForGateOut(listOf(r));
    } catch (e) { /* silent */ }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  function notify(msg) { setToast(msg); setTimeout(() => setToast(''), 4000); }
  function fail(e) { setError(e.message || 'Something went wrong'); setTimeout(() => setError(''), 6000); }

  async function submitRequest() {
    if (!requestQty || Number(requestQty) <= 0) { fail(new Error('Enter the RTV qty')); return; }
    setBusy(true);
    try {
      await api('/rtv', { method: 'POST', body: JSON.stringify({ rejectedStockItemId: prefillItemId, requestedQty: Number(requestQty), reason: requestReason }) });
      notify('RTV requested - waiting on Purchase authorization.');
      setRequestQty('');
      await load();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function decide(id, action, requestedQty) {
    setBusy(true);
    try {
      const entered = approveForm[id];
      const body = { action };
      if (action === 'AUTHORIZED') body.approvedQty = entered ? Number(entered) : requestedQty;
      await api(`/rtv/${id}/decide`, { method: 'POST', body: JSON.stringify(body) });
      notify(action === 'AUTHORIZED' ? 'RTV authorized' : 'RTV rejected');
      await load();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function prepare(id) {
    const qty = prepareForm[id];
    if (!qty) { fail(new Error('Enter the qty actually picked')); return; }
    setBusy(true);
    try {
      await api(`/rtv/${id}/prepare`, { method: 'POST', body: JSON.stringify({ preparedQty: Number(qty) }) });
      notify('RTV prepared - ready for Gate-Out');
      await load();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function gateOut(id) {
    const form = gateOutForm[id] || {};
    if (!form.qty) { fail(new Error('Enter the Gate-Out qty')); return; }
    setBusy(true);
    try {
      await api(`/rtv/${id}/gate-out`, { method: 'POST', body: JSON.stringify({ qty: Number(form.qty), vehicleNumber: form.vehicleNumber, challanNumber: form.challanNumber }) });
      notify('Gate-Out confirmed');
      await load();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function cancel(id) {
    setBusy(true);
    try { await api(`/rtv/${id}/cancel`, { method: 'POST' }); notify('RTV cancelled'); await load(); }
    catch (e) { fail(e); }
    setBusy(false);
  }

  return (
    <>
      <p className="text-gray-500 text-xs mb-4">Rejected material stays in plant custody until actual Gate-Out — preparing an RTV never makes it disappear early.</p>

      {toast && <div className="mb-4 text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-4 py-2">{toast}</div>}
      {error && <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2">{error}</div>}

      {prefillItemId && (
        <div className="bg-white rounded-xl border shadow-sm p-4 mb-6">
          <div className="font-semibold text-gray-700 mb-2">Request Return to Vendor</div>
          <div className="flex gap-2 items-end flex-wrap">
            <input type="number" placeholder="Qty to return" className="border rounded px-2 py-1 text-xs w-32" value={requestQty} onChange={e => setRequestQty(e.target.value)} />
            <select className="border rounded px-2 py-1 text-xs" value={requestReason} onChange={e => setRequestReason(e.target.value)}>
              <option value="IQC_FAILED">IQC Failed</option>
              <option value="WRONG_SPECIFICATION">Wrong Specification</option>
              <option value="DAMAGE">Damage</option>
              <option value="WRONG_MATERIAL">Wrong Material</option>
              <option value="SUPPLIER_QUALITY_REJECTION">Supplier Quality Rejection</option>
              <option value="EXCESS_MATERIAL_RETURN">Excess Material Return</option>
              <option value="OTHER">Other</option>
            </select>
            <button onClick={submitRequest} disabled={busy} className="px-3 py-1 bg-blue-600 text-white rounded text-xs hover:bg-blue-700 disabled:opacity-50">Request RTV</button>
          </div>
        </div>
      )}

      {loading && <div className="text-center py-8 text-gray-400">Loading...</div>}

      <div className="mb-6">
        <div className="font-semibold text-gray-700 mb-2">Pending Purchase Authorization</div>
        {!loading && pending.length === 0 && <div className="text-center py-6 text-gray-400 bg-white rounded-xl border">Nothing pending.</div>}
        <div className="space-y-3">
          {pending.map(r => (
            <div key={r.id} className="bg-white rounded-xl border shadow-sm p-4">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <span className="font-mono text-blue-600 font-bold text-sm">{r.rtvNumber}</span>
                  <span className="text-gray-600 ml-2">{r.itemName} ({r.itemCode})</span>
                </div>
                <span className="text-xs text-gray-400">{r.vendor?.name}</span>
              </div>
              <div className="text-xs text-gray-500 mb-2">Requested {r.requestedQty} {r.uom} - reason: {r.reason} - by {r.requestedBy?.firstName} {r.requestedBy?.lastName}</div>
              <div className="flex gap-2 items-end flex-wrap">
                <input type="number" placeholder={`Approve qty (max ${r.requestedQty})`} className="border rounded px-2 py-1 text-xs w-40" value={approveForm[r.id] || ''} onChange={e => setApproveForm(prev => ({ ...prev, [r.id]: e.target.value }))} />
                <button onClick={() => decide(r.id, 'AUTHORIZED', r.requestedQty)} disabled={busy} className="px-3 py-1 bg-green-600 text-white rounded text-xs hover:bg-green-700 disabled:opacity-50">Authorize</button>
                <button onClick={() => decide(r.id, 'REJECTED')} disabled={busy} className="px-3 py-1 bg-red-600 text-white rounded text-xs hover:bg-red-700 disabled:opacity-50">Reject</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="font-semibold text-gray-700 mb-2">Preparation / Gate-Out</div>
        {!loading && readyForGateOut.length === 0 && <div className="text-center py-6 text-gray-400 bg-white rounded-xl border">Nothing ready.</div>}
        <div className="space-y-3">
          {readyForGateOut.map(r => (
            <div key={r.id} className="bg-white rounded-xl border shadow-sm p-4">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <span className="font-mono text-blue-600 font-bold text-sm">{r.rtvNumber}</span>
                  <span className="text-gray-600 ml-2">{r.itemName} ({r.itemCode})</span>
                  <span className={`ml-2 text-xs px-2 py-0.5 rounded-full ${r.status === 'PARTIALLY_GATE_OUT' ? 'bg-yellow-100 text-yellow-700' : 'bg-blue-100 text-blue-700'}`}>{r.status}</span>
                </div>
                <span className="text-xs text-gray-400">{r.vendor?.name}</span>
              </div>
              <div className="text-xs text-gray-500 mb-2">Approved {r.approvedQty} - Prepared {r.preparedQty} - Gated Out {r.gateOutQty}</div>
              {r.status !== 'PARTIALLY_GATE_OUT' && r.preparedQty === 0 && (
                <div className="flex gap-2 items-end flex-wrap mb-2">
                  <input type="number" placeholder={`Physically picked qty (max ${r.approvedQty})`} className="border rounded px-2 py-1 text-xs w-56" value={prepareForm[r.id] || ''} onChange={e => setPrepareForm(prev => ({ ...prev, [r.id]: e.target.value }))} />
                  <button onClick={() => prepare(r.id)} disabled={busy} className="px-3 py-1 bg-gray-700 text-white rounded text-xs hover:bg-gray-800 disabled:opacity-50">Confirm Picked</button>
                </div>
              )}
              {r.preparedQty > 0 && r.gateOutQty < r.preparedQty && (
                <div className="flex gap-2 items-end flex-wrap">
                  <input type="number" placeholder={`Gate-Out qty (max ${r.preparedQty - r.gateOutQty})`} className="border rounded px-2 py-1 text-xs w-48" value={gateOutForm[r.id]?.qty || ''} onChange={e => setGateOutForm(prev => ({ ...prev, [r.id]: { ...prev[r.id], qty: e.target.value } }))} />
                  <input placeholder="Vehicle no." className="border rounded px-2 py-1 text-xs w-28" value={gateOutForm[r.id]?.vehicleNumber || ''} onChange={e => setGateOutForm(prev => ({ ...prev, [r.id]: { ...prev[r.id], vehicleNumber: e.target.value } }))} />
                  <input placeholder="Challan no." className="border rounded px-2 py-1 text-xs w-28" value={gateOutForm[r.id]?.challanNumber || ''} onChange={e => setGateOutForm(prev => ({ ...prev, [r.id]: { ...prev[r.id], challanNumber: e.target.value } }))} />
                  <button onClick={() => gateOut(r.id)} disabled={busy} className="px-3 py-1 bg-green-600 text-white rounded text-xs hover:bg-green-700 disabled:opacity-50">Confirm Gate-Out</button>
                </div>
              )}
              <button onClick={() => cancel(r.id)} disabled={busy} className="mt-2 px-3 py-1 bg-red-50 text-red-700 border border-red-200 rounded text-xs hover:bg-red-100 disabled:opacity-50">Cancel remaining</button>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
