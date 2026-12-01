'use client';
import { useState, useEffect, useCallback } from 'react';
import AppLayout from '@/components/layout/AppLayout';

const API = process.env.NEXT_PUBLIC_API_URL;
function getToken() { if (typeof window !== 'undefined') return localStorage.getItem('erp_token'); }
const fmt = n => n ? `₹${Number(n).toLocaleString('en-IN',{maximumFractionDigits:0})}` : '₹0';
const fmtDate = d => d ? new Date(d).toLocaleDateString('en-IN') : '—';
const fmtDateTime = d => d ? new Date(d).toLocaleString('en-IN') : '—';

const TX_COLORS = {
  IQC_ACCEPT: 'text-green-600', IQC_REJECT: 'text-red-500',
  ISSUE: 'text-orange-600', TRANSFER_IN: 'text-blue-600',
  TRANSFER_OUT: 'text-purple-600', ADJUSTMENT: 'text-yellow-600',
  OPENING: 'text-gray-600',
};
const ABC_COLORS = { A: 'bg-green-100 text-green-700', B: 'bg-yellow-100 text-yellow-700', C: 'bg-gray-100 text-gray-500' };
const TX_TYPES = ['IQC_ACCEPT','IQC_REJECT','ISSUE','TRANSFER_IN','TRANSFER_OUT','ADJUSTMENT','OPENING'];

const TABS = ['Stock Register','Ledger','GRN Register','Issue Register','Transfer Register','Item Card','Batch Movements','Consumption','ABC Analysis'];

// Which backend serves each tab - 'Stock Register' absorbed the old Balance
// Summary tab (richer: search + low-stock highlight) plus the old inv-reports
// Stock Register's % of Total column and totals row, computed client-side so
// no backend change was needed.
const ENDPOINTS = {
  'Stock Register': 'stock-reports/balance-summary',
  'Ledger': 'stock-reports/ledger',
  'GRN Register': 'inventory-reports/grn-register',
  'Issue Register': 'inventory-reports/issue-register',
  'Transfer Register': 'inventory-reports/transfer-register',
  'Batch Movements': 'stock-reports/batch-movements',
  'Consumption': 'stock-reports/consumption',
  'ABC Analysis': 'inventory-reports/abc-analysis',
};

export default function InventoryReportsPage() {
  const [activeTab, setActiveTab] = useState('Stock Register');
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);

  // Filters - shared across tabs, only the relevant ones are shown per tab
  const [warehouseId, setWarehouseId] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [txType, setTxType] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [refType, setRefType] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    fetch(`${API}/warehouses?limit=100`, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then(r => r.ok ? r.json() : {}).then(d => { const list = d.data || d; setWarehouses(Array.isArray(list) ? list : []); });
  }, []);

  const fetchReport = useCallback(async () => {
    setLoading(true); setData(null);
    const params = new URLSearchParams({ page, limit: 50 });
    if (warehouseId) params.set('warehouseId', warehouseId);
    if (itemCode) params.set('itemCode', itemCode);
    if (txType) params.set('transactionType', txType);
    if (fromDate) params.set('fromDate', fromDate);
    if (toDate) params.set('toDate', toDate);
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (refType) params.set('referenceType', refType);

    let url = `${API}/${ENDPOINTS[activeTab]}?${params}`;
    if (activeTab === 'Item Card') {
      if (!itemCode) { setLoading(false); return; }
      url = `${API}/stock-reports/item-card/${itemCode}?${params}`;
    }

    const res = await fetch(url, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (res.ok) setData(await res.json());
    setLoading(false);
  }, [activeTab, warehouseId, page]); // eslint-disable-line react-hooks/exhaustive-deps
  // itemCode/txType/fromDate/toDate/search/status/refType are applied only
  // via the Apply button - re-fetching on every keystroke would fire a
  // request per character typed.

  useEffect(() => { fetchReport(); }, [fetchReport]);

  return (
    <AppLayout>
      <div className="p-6 max-w-7xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Inventory Reports</h1>
          <p className="text-gray-500 text-sm mt-1">Stock register, movement ledger, GRN/Issue/Transfer registers, item cards, batches, consumption and ABC analysis</p>
        </div>

        <div className="flex gap-2 mb-6 border-b overflow-x-auto">
          {TABS.map(t => (
            <button key={t} onClick={() => { setActiveTab(t); setPage(1); setData(null); }}
              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${activeTab===t ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
              {t}
            </button>
          ))}
        </div>

        <div className="bg-white rounded-xl border p-4 mb-4 flex gap-3 flex-wrap items-end">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Warehouse</label>
            <select className="border rounded-lg px-3 py-2 text-sm" value={warehouseId} onChange={e => setWarehouseId(e.target.value)}>
              <option value="">All Warehouses</option>
              {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </div>
          {['Ledger','Item Card','Batch Movements','Consumption'].includes(activeTab) && (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Item Code</label>
              <input className="border rounded-lg px-3 py-2 text-sm w-40" placeholder="Item Code" value={itemCode} onChange={e => setItemCode(e.target.value)} />
            </div>
          )}
          {activeTab === 'Stock Register' && (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Search</label>
              <input className="border rounded-lg px-3 py-2 text-sm w-48" placeholder="Item code or name..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
          )}
          {activeTab === 'Ledger' && (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Type</label>
              <select className="border rounded-lg px-3 py-2 text-sm" value={txType} onChange={e => setTxType(e.target.value)}>
                <option value="">All Types</option>
                {TX_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          )}
          {['Ledger','Item Card','Consumption','GRN Register','Issue Register','Transfer Register'].includes(activeTab) && (
            <>
              <div>
                <label className="block text-xs text-gray-500 mb-1">From Date</label>
                <input type="date" className="border rounded-lg px-3 py-2 text-sm" value={fromDate} onChange={e => setFromDate(e.target.value)} />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">To Date</label>
                <input type="date" className="border rounded-lg px-3 py-2 text-sm" value={toDate} onChange={e => setToDate(e.target.value)} />
              </div>
            </>
          )}
          {activeTab === 'GRN Register' && (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Status</label>
              <select className="border rounded-lg px-3 py-2 text-sm" value={status} onChange={e => setStatus(e.target.value)}>
                <option value="">All</option>
                {['DRAFT','SUBMITTED','PARTIALLY_ACCEPTED','ACCEPTED'].map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
          )}
          {activeTab === 'Issue Register' && (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Reference Type</label>
              <select className="border rounded-lg px-3 py-2 text-sm" value={refType} onChange={e => setRefType(e.target.value)}>
                <option value="">All</option>
                {['PRODUCTION','SALES','INTERNAL'].map(r => <option key={r}>{r}</option>)}
              </select>
            </div>
          )}
          <button onClick={() => { setPage(1); fetchReport(); }} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700">Apply</button>
        </div>

        {loading && <div className="text-center py-12 text-gray-400">Generating report...</div>}

        {!loading && data && activeTab === 'Stock Register' && (() => {
          const totalQty = (data.data || []).reduce((s, b) => s + (b.availableQty || 0), 0);
          return (
            <div className="bg-white rounded-xl border shadow-sm">
              <div className="p-4 border-b flex gap-6 flex-wrap">
                <span className="font-semibold text-gray-700">Stock Register</span>
                <span className="text-sm text-gray-500">{data.totalItems} items</span>
                <span className="text-sm font-bold text-blue-700">{fmt(data.totalValue)}</span>
                <span className="text-sm text-gray-500">Total Qty: {totalQty.toLocaleString()}</span>
                <span className="text-sm text-red-500">{data.lowStockItems ?? 0} Low Stock (≤10)</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                    <tr>{['#','Item Code','Item Name','Warehouse','Available Qty','Reserved','UOM','Unit Cost','Stock Value','% of Total'].map(h => <th key={h} className="px-3 py-3 text-left">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.data.map((d, i) => {
                      const stockValue = d.stockValue ?? (d.availableQty * d.unitCost);
                      return (
                        <tr key={d.id || i} className={`hover:bg-gray-50 ${d.availableQty <= 10 ? 'bg-red-50' : ''}`}>
                          <td className="px-3 py-2 text-xs text-gray-400">{i+1}</td>
                          <td className="px-3 py-2 font-mono text-xs text-blue-600 font-bold">{d.itemCode}</td>
                          <td className="px-3 py-2 text-xs">{d.itemName}</td>
                          <td className="px-3 py-2 text-xs text-gray-500">{d.warehouse?.name || d.warehouse}</td>
                          <td className={`px-3 py-2 text-xs font-bold ${d.availableQty <= 10 ? 'text-red-600' : 'text-green-700'}`}>{d.availableQty?.toLocaleString()}</td>
                          <td className="px-3 py-2 text-xs text-gray-400">{d.reservedQty || 0}</td>
                          <td className="px-3 py-2 text-xs text-gray-500">{d.uom || '—'}</td>
                          <td className="px-3 py-2 text-xs">{fmt(d.unitCost)}</td>
                          <td className="px-3 py-2 text-xs font-bold">{fmt(stockValue)}</td>
                          <td className="px-3 py-2 text-xs text-gray-500">{data.totalValue > 0 ? (stockValue/data.totalValue*100).toFixed(1) : 0}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-gray-50 font-bold text-sm">
                    <tr>
                      <td colSpan={4} className="px-3 py-3 text-gray-700">TOTAL</td>
                      <td className="px-3 py-3 text-green-700">{totalQty.toLocaleString()}</td>
                      <td></td><td></td><td></td>
                      <td className="px-3 py-3 text-blue-700">{fmt(data.totalValue)}</td>
                      <td className="px-3 py-3">100%</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          );
        })()}

        {!loading && data && activeTab === 'Ledger' && (
          <div className="bg-white rounded-xl border shadow-sm">
            <div className="p-4 border-b flex justify-between">
              <span className="font-semibold text-gray-700">Stock Ledger — {data.total} movements</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                  <tr>{['Date','Type','Item Code','Item Name','Warehouse','IN Qty','OUT Qty','Balance','Unit Cost','Reference','Remarks'].map(h => <th key={h} className="px-3 py-3 text-left">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y">
                  {data.data.map(m => (
                    <tr key={m.id} className="hover:bg-gray-50">
                      <td className="px-3 py-2 text-xs text-gray-500">{fmtDateTime(m.transactionDate)}</td>
                      <td className={`px-3 py-2 text-xs font-medium ${TX_COLORS[m.transactionType] || 'text-gray-600'}`}>{m.transactionType?.replace(/_/g,' ')}</td>
                      <td className="px-3 py-2 font-mono text-xs text-blue-600">{m.itemCode}</td>
                      <td className="px-3 py-2 text-xs">{m.itemName}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{m.warehouse?.name}</td>
                      <td className="px-3 py-2 text-xs font-bold text-green-600">{m.inQty > 0 ? '+'+m.inQty : '—'}</td>
                      <td className="px-3 py-2 text-xs font-bold text-red-500">{m.outQty > 0 ? '-'+m.outQty : '—'}</td>
                      <td className="px-3 py-2 text-xs font-bold">{m.balanceQty}</td>
                      <td className="px-3 py-2 text-xs">{fmt(m.unitCost)}</td>
                      <td className="px-3 py-2 text-xs font-mono text-gray-500">{m.referenceNumber || '—'}</td>
                      <td className="px-3 py-2 text-xs text-gray-400">{m.remarks || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.totalPages > 1 && (
              <div className="p-4 border-t flex justify-center gap-2">
                <button disabled={page===1} onClick={() => setPage(p=>p-1)} className="px-3 py-1 rounded border text-sm disabled:opacity-40">Prev</button>
                <span className="px-3 py-1 text-sm">{page} of {data.totalPages}</span>
                <button disabled={page===data.totalPages} onClick={() => setPage(p=>p+1)} className="px-3 py-1 rounded border text-sm disabled:opacity-40">Next</button>
              </div>
            )}
          </div>
        )}

        {!loading && data && activeTab === 'GRN Register' && (
          <div className="bg-white rounded-xl border shadow-sm">
            <div className="p-4 border-b flex gap-6">
              <span className="font-semibold text-gray-700">GRN Register</span>
              <span className="text-sm text-gray-500">{data.totalGrns} GRNs</span>
              <span className="text-sm font-bold text-blue-700">{fmt(data.totalValue)}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                  <tr>{['GRN No.','Type','Warehouse','Date','Items','Received','Accepted','Rejected','Value','Status'].map(h => <th key={h} className="px-3 py-3 text-left">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y">
                  {data.data.map((g, i) => (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="px-3 py-2 font-mono text-xs text-blue-600 font-bold">{g.grnNumber}</td>
                      <td className="px-3 py-2 text-xs">{g.grnType}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{g.warehouse}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{fmtDate(g.date)}</td>
                      <td className="px-3 py-2 text-xs">{g.totalItems}</td>
                      <td className="px-3 py-2 text-xs">{g.totalReceivedQty}</td>
                      <td className="px-3 py-2 text-xs font-bold text-green-600">{g.totalAcceptedQty}</td>
                      <td className="px-3 py-2 text-xs text-red-500">{g.totalRejectedQty}</td>
                      <td className="px-3 py-2 text-xs font-bold">{fmt(g.totalValue)}</td>
                      <td className="px-3 py-2"><span className="px-2 py-1 bg-green-100 text-green-700 rounded text-xs">{g.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {!loading && data && activeTab === 'Issue Register' && (
          <div className="bg-white rounded-xl border shadow-sm">
            <div className="p-4 border-b flex gap-6">
              <span className="font-semibold text-gray-700">Issue Register</span>
              <span className="text-sm text-gray-500">{data.totalIssues} issues</span>
              <span className="text-sm text-gray-500">Total Qty: {data.totalQty?.toLocaleString()}</span>
              <span className="text-sm font-bold text-orange-600">{fmt(data.totalValue)}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                  <tr>{['Issue No.','Issued To','Type','Method','Warehouse','Date','Items','Qty','Value'].map(h => <th key={h} className="px-3 py-3 text-left">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y">
                  {data.data.map((iss, i) => (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="px-3 py-2 font-mono text-xs text-blue-600 font-bold">{iss.issueNumber}</td>
                      <td className="px-3 py-2 text-xs">{iss.issuedTo}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{iss.referenceType}</td>
                      <td className="px-3 py-2 text-xs"><span className="px-2 py-1 bg-blue-50 text-blue-600 rounded text-xs">{iss.issueMethod}</span></td>
                      <td className="px-3 py-2 text-xs text-gray-500">{iss.warehouse}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{fmtDate(iss.date)}</td>
                      <td className="px-3 py-2 text-xs">{iss.totalItems}</td>
                      <td className="px-3 py-2 text-xs font-bold text-orange-600">{iss.totalQty?.toLocaleString()}</td>
                      <td className="px-3 py-2 text-xs font-bold">{fmt(iss.totalValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {!loading && data && activeTab === 'Transfer Register' && (
          <div className="bg-white rounded-xl border shadow-sm">
            <div className="p-4 border-b flex gap-6">
              <span className="font-semibold text-gray-700">Transfer Register</span>
              <span className="text-sm text-gray-500">{data.totalTransfers} transfers</span>
              <span className="text-sm font-bold text-purple-600">{fmt(data.totalValue)}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                  <tr>{['Transfer No.','Type','From','To','Date','Items','Qty','Value'].map(h => <th key={h} className="px-3 py-3 text-left">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y">
                  {data.data.map((t, i) => (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="px-3 py-2 font-mono text-xs text-blue-600 font-bold">{t.transferNumber}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{t.transferType?.replace(/_/g,' ')}</td>
                      <td className="px-3 py-2 text-xs">{t.fromWarehouse}</td>
                      <td className="px-3 py-2 text-xs">{t.toWarehouse}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{fmtDate(t.date)}</td>
                      <td className="px-3 py-2 text-xs">{t.totalItems}</td>
                      <td className="px-3 py-2 text-xs font-bold text-purple-600">{t.totalQty?.toLocaleString()}</td>
                      <td className="px-3 py-2 text-xs font-bold">{fmt(t.totalValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {!loading && data && activeTab === 'Item Card' && (
          <div className="space-y-4">
            <div className="grid grid-cols-4 gap-4">
              {[
                { label: 'Total IN', value: data.summary?.totalIn, color: 'bg-green-50 text-green-700' },
                { label: 'Total OUT', value: data.summary?.totalOut, color: 'bg-red-50 text-red-600' },
                { label: 'Net Movement', value: data.summary?.netMovement, color: 'bg-blue-50 text-blue-700' },
                { label: 'Current Balance', value: data.summary?.currentBalance, color: 'bg-gray-50 text-gray-700' },
              ].map(s => (
                <div key={s.label} className={`${s.color} rounded-xl p-4 text-center`}>
                  <div className="text-xl font-bold">{s.value}</div>
                  <div className="text-xs mt-1 opacity-70">{s.label}</div>
                </div>
              ))}
            </div>
            <div className="bg-white rounded-xl border shadow-sm">
              <div className="p-4 border-b font-semibold text-gray-700">Movement History — {data.itemCode}</div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                    <tr>{['Date','Type','Warehouse','IN','OUT','Running Balance','Reference'].map(h => <th key={h} className="px-3 py-3 text-left">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.movements.map(m => (
                      <tr key={m.id} className="hover:bg-gray-50">
                        <td className="px-3 py-2 text-xs text-gray-500">{fmtDate(m.transactionDate)}</td>
                        <td className={`px-3 py-2 text-xs font-medium ${TX_COLORS[m.transactionType] || 'text-gray-600'}`}>{m.transactionType?.replace(/_/g,' ')}</td>
                        <td className="px-3 py-2 text-xs text-gray-500">{m.warehouse?.name}</td>
                        <td className="px-3 py-2 text-xs font-bold text-green-600">{m.inQty > 0 ? '+'+m.inQty : '—'}</td>
                        <td className="px-3 py-2 text-xs font-bold text-red-500">{m.outQty > 0 ? '-'+m.outQty : '—'}</td>
                        <td className="px-3 py-2 text-xs font-bold">{m.runningBalance}</td>
                        <td className="px-3 py-2 text-xs font-mono text-gray-500">{m.referenceNumber || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {!loading && data && activeTab === 'Batch Movements' && (
          <div className="bg-white rounded-xl border shadow-sm">
            <div className="p-4 border-b font-semibold text-gray-700">Batch Movements — {data.total} batches</div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                  <tr>{['Batch No.','Lot No.','Item Code','Item Name','Warehouse','Received','Expiry','Original','Available','Status'].map(h => <th key={h} className="px-3 py-3 text-left">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y">
                  {data.data.map(b => (
                    <tr key={b.id} className="hover:bg-gray-50">
                      <td className="px-3 py-2 font-mono text-xs text-blue-600">{b.batchNumber}</td>
                      <td className="px-3 py-2 font-mono text-xs text-gray-500">{b.lotNumber || '—'}</td>
                      <td className="px-3 py-2 font-mono text-xs">{b.itemCode}</td>
                      <td className="px-3 py-2 text-xs">{b.itemName}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{b.warehouse?.name}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{fmtDate(b.receivedDate)}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{fmtDate(b.expiryDate)}</td>
                      <td className="px-3 py-2 text-xs">{b.originalQty}</td>
                      <td className="px-3 py-2 text-xs font-bold text-green-700">{b.availableQty}</td>
                      <td className="px-3 py-2"><span className={`px-2 py-1 rounded-full text-xs font-medium ${b.status==='ACTIVE' ? 'bg-green-100 text-green-700' : b.status==='EXPIRED' ? 'bg-red-100 text-red-600' : 'bg-gray-100 text-gray-500'}`}>{b.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {!loading && data && activeTab === 'Consumption' && (
          <div className="bg-white rounded-xl border shadow-sm">
            <div className="p-4 border-b flex gap-6">
              <div><span className="font-semibold text-gray-700">Consumption Report</span></div>
              <div className="text-center"><div className="text-lg font-bold text-orange-600">{data.totalItems}</div><div className="text-xs text-gray-500">Items Consumed</div></div>
              <div className="text-center"><div className="text-lg font-bold text-red-600">{fmt(data.totalValue)}</div><div className="text-xs text-gray-500">Total Value</div></div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                  <tr>{['Item Code','Item Name','Issues','Total Qty Issued','Total Value'].map(h => <th key={h} className="px-3 py-3 text-left">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y">
                  {data.data.map((c,i) => (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="px-3 py-2 font-mono text-xs text-blue-600">{c.itemCode}</td>
                      <td className="px-3 py-2 text-xs">{c.itemName}</td>
                      <td className="px-3 py-2 text-xs text-gray-500">{c.transactions}</td>
                      <td className="px-3 py-2 font-bold text-orange-600">{c.totalQty?.toLocaleString()}</td>
                      <td className="px-3 py-2 font-bold">{fmt(c.totalValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {!loading && data && activeTab === 'ABC Analysis' && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-4">
              {[
                { label: 'A Items (Top 70% value)', value: data.aItems, color: 'bg-green-50 text-green-700', desc: 'Critical — tight control' },
                { label: 'B Items (Next 20% value)', value: data.bItems, color: 'bg-yellow-50 text-yellow-700', desc: 'Important — moderate control' },
                { label: 'C Items (Bottom 10% value)', value: data.cItems, color: 'bg-gray-50 text-gray-500', desc: 'Low priority — minimal control' },
              ].map(s => (
                <div key={s.label} className={`${s.color} rounded-xl p-4`}>
                  <div className="text-2xl font-bold">{s.value}</div>
                  <div className="text-sm font-medium mt-1">{s.label}</div>
                  <div className="text-xs mt-1 opacity-70">{s.desc}</div>
                </div>
              ))}
            </div>
            <div className="bg-white rounded-xl border shadow-sm">
              <div className="p-4 border-b font-semibold text-gray-700">ABC Classification — {data.totalItems} items</div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                    <tr>{['#','Class','Item Code','Item Name','Total Qty Issued','Consumption Value','Cumulative %'].map(h => <th key={h} className="px-3 py-3 text-left">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.data.map((d, i) => (
                      <tr key={i} className="hover:bg-gray-50">
                        <td className="px-3 py-2 text-xs text-gray-400">{i+1}</td>
                        <td className="px-3 py-2"><span className={`px-2 py-1 rounded-full text-xs font-bold ${ABC_COLORS[d.abc]}`}>{d.abc}</span></td>
                        <td className="px-3 py-2 font-mono text-xs text-blue-600 font-bold">{d.itemCode}</td>
                        <td className="px-3 py-2 text-xs">{d.itemName}</td>
                        <td className="px-3 py-2 text-xs font-bold">{d.totalQty?.toLocaleString()}</td>
                        <td className="px-3 py-2 text-xs font-bold">{fmt(d.totalValue)}</td>
                        <td className="px-3 py-2 text-xs">{d.cumPercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {!loading && !data && activeTab === 'Item Card' && (
          <div className="bg-gray-50 rounded-xl border-2 border-dashed border-gray-200 p-12 text-center text-gray-400">
            Enter an item code above and click Apply to view item card
          </div>
        )}
      </div>
    </AppLayout>
  );
}
