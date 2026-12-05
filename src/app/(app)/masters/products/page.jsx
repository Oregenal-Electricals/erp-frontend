'use client';
import { useState, useEffect, useCallback } from 'react';
import AppLayout from '@/components/layout/AppLayout';
import CustomFields from '@/components/custom-fields/CustomFields';
import DeleteRequestModal from '@/components/DeleteRequestModal';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline';

const API = process.env.NEXT_PUBLIC_API_URL;
function getToken() {
  if (typeof window !== 'undefined') return localStorage.getItem('erp_token');
}

const PRODUCT_TYPES = ['FINISHED_GOOD', 'SEMI_FINISHED', 'BY_PRODUCT'];
const GST_RATES = [0, 5, 12, 18, 28];

export default function ProductsPage() {
  const [products, setProducts] = useState([]);
  const [stats, setStats] = useState(null);
  const [categories, setCategories] = useState([]);
  const [uoms, setUoms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [productType, setProductType] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [showModal, setShowModal] = useState(false);
  const [viewApproval, setViewApproval] = useState(null);
  const [editProduct, setEditProduct] = useState(null);
  const [form, setForm] = useState({
    code: '', name: '', description: '', productType: 'FINISHED_GOOD',
    categoryId: '', uomId: '', hsnCode: '', gstRate: 18,
    brand: '', model: '', revision: '', drawingNumber: '',
    minOrderQty: '', leadTimeDays: '', specifications: '',
    minStockLevel: '', maxStockLevel: '', reorderQty: '',
    hourlyTarget: '', dailyTarget: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);

  const fetchStats = useCallback(async () => {
    const res = await fetch(`${API}/products/stats`, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (res.ok) setStats(await res.json());
  }, []);

  const fetchDropdowns = useCallback(async () => {
    const [catRes, uomRes] = await Promise.all([
      fetch(`${API}/items/categories?limit=100`, { headers: { Authorization: `Bearer ${getToken()}` } }),
      fetch(`${API}/items/uom?limit=100`, { headers: { Authorization: `Bearer ${getToken()}` } }),
    ]);
    if (catRes.ok) { const d = await catRes.json(); setCategories(Array.isArray(d) ? d : (d.data || [])); }
    if (uomRes.ok) { const d = await uomRes.json(); setUoms(Array.isArray(d) ? d : (d.data || [])); }
  }, []);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, limit: 20 });
      if (search) params.set('search', search);
      if (productType) params.set('productType', productType);
      const res = await fetch(`${API}/products?${params}`, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (res.ok) {
        const d = await res.json();
        setProducts(d.data);
        setTotalPages(d.totalPages);
        setTotal(d.total);
      }
    } catch {
      // A network hiccup must not leave the page stuck on "Loading..." forever.
    } finally {
      setLoading(false);
    }
  }, [page, search, productType]);

  useEffect(() => { fetchStats(); fetchDropdowns(); }, [fetchStats, fetchDropdowns]);
  useEffect(() => { fetchProducts(); }, [fetchProducts]);

  // Supports being linked straight to a product's approval status from the
  // My Approvals inbox (?viewApproval=<id>) without waiting on the full
  // product list to load first.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const id = params.get('viewApproval');
    if (!id) return;
    (async () => {
      const res = await fetch(`${API}/products/${id}`, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (res.ok) setViewApproval(await res.json());
    })();
  }, []);

  function resetForm() {
    return {
      code: '', name: '', description: '', productType: 'FINISHED_GOOD',
      categoryId: '', uomId: '', hsnCode: '', gstRate: 18,
      brand: '', model: '', revision: '', drawingNumber: '',
      minOrderQty: '', leadTimeDays: '', specifications: '',
      minStockLevel: '', maxStockLevel: '', reorderQty: '',
      hourlyTarget: '', dailyTarget: '',
    };
  }

  function openCreate() {
    setEditProduct(null);
    setForm(resetForm());
    setError('');
    setShowModal(true);
  }

  function openEdit(p) {
    setEditProduct(p);
    setForm({
      code: p.code, name: p.name, description: p.description || '',
      productType: p.productType, categoryId: p.categoryId || '',
      uomId: p.uomId || '', hsnCode: p.hsnCode || '', gstRate: p.gstRate ?? 18,
      brand: p.brand || '', model: p.model || '', revision: p.revision || '',
      drawingNumber: p.drawingNumber || '', minOrderQty: p.minOrderQty || '',
      leadTimeDays: p.leadTimeDays || '',
      specifications: p.specifications ? JSON.stringify(p.specifications, null, 2) : '',
      minStockLevel: p.minStockLevel ?? '', maxStockLevel: p.maxStockLevel ?? '', reorderQty: p.reorderQty ?? '',
      hourlyTarget: p.hourlyTarget ?? '', dailyTarget: p.dailyTarget ?? '',
    });
    setError('');
    setShowModal(true);
  }

  async function handleSave() {
    setSaving(true); setError('');
    const body = { ...form };
    if (editProduct) delete body.code; // UpdateProductDto doesn't accept code (immutable) - forbidNonWhitelisted rejects it if present
    if (body.minOrderQty) body.minOrderQty = parseFloat(body.minOrderQty);
    else delete body.minOrderQty;
    if (body.leadTimeDays) body.leadTimeDays = parseInt(body.leadTimeDays);
    else delete body.leadTimeDays;
    // 0 is a legitimate threshold (e.g. "alert only once this item is
    // fully out of stock") - only an empty field omits the key, same
    // "empty vs 0" distinction already used for hourlyTarget/dailyTarget
    // below.
    if (body.minStockLevel !== '') body.minStockLevel = parseFloat(body.minStockLevel); else delete body.minStockLevel;
    if (body.maxStockLevel !== '') body.maxStockLevel = parseFloat(body.maxStockLevel); else delete body.maxStockLevel;
    if (body.reorderQty !== '') body.reorderQty = parseFloat(body.reorderQty); else delete body.reorderQty;
    if (body.gstRate !== '') body.gstRate = parseFloat(body.gstRate);
    if (body.specifications) {
      try { body.specifications = JSON.parse(body.specifications); }
      catch { body.specifications = {}; }
    } else delete body.specifications;
    if (!body.categoryId) delete body.categoryId;
    if (!body.uomId) delete body.uomId;
    // 0 is a legitimate target value (not "unset") - only an empty field
    // omits the key, matching the backend's own "undefined means don't
    // touch this field" vs "0 means zero" distinction (ProductService.
    // assertCanSetTargets checks `=== undefined`, not falsy).
    if (body.hourlyTarget !== '') body.hourlyTarget = parseFloat(body.hourlyTarget); else delete body.hourlyTarget;
    if (body.dailyTarget !== '') body.dailyTarget = parseFloat(body.dailyTarget); else delete body.dailyTarget;

    const url = editProduct ? `${API}/products/${editProduct.id}` : `${API}/products`;
    const method = editProduct ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (res.ok) { setShowModal(false); fetchProducts(); fetchStats(); }
    else setError(data.message || 'Save failed');
    setSaving(false);
  }

  async function handleDeleteRequestDone(result) {
    setDeleteTarget(null);
    if (result.pendingApproval) alert(result.message || 'Submitted for approval');
    fetchProducts(); fetchStats();
  }

  const typeColor = {
    FINISHED_GOOD: 'bg-blue-100 text-blue-700',
    SEMI_FINISHED: 'bg-purple-100 text-purple-700',
    BY_PRODUCT: 'bg-orange-100 text-orange-700',
  };

  return (
    <AppLayout>
      <div className="p-6 max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Product Master</h1>
            <p className="text-gray-500 text-sm mt-1">Finished goods, semi-finished and by-products</p>
          </div>
          <button onClick={openCreate} className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 font-medium">+ Add Product</button>
        </div>

        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
            {[
              { label: 'Total', value: stats.total, color: 'bg-gray-50' },
              { label: 'Active', value: stats.active, color: 'bg-green-50' },
              { label: 'Finished Goods', value: stats.finished, color: 'bg-blue-50' },
              { label: 'Semi-Finished', value: stats.semiFin, color: 'bg-purple-50' },
              { label: 'By-Products', value: stats.byProduct, color: 'bg-orange-50' },
            ].map(s => (
              <div key={s.label} className={`${s.color} rounded-lg p-4 text-center`}>
                <div className="text-2xl font-bold text-gray-800">{s.value}</div>
                <div className="text-xs text-gray-500 mt-1">{s.label}</div>
              </div>
            ))}
          </div>
        )}

        <div className="bg-white rounded-xl shadow-sm border border-gray-200">
          <div className="p-4 border-b flex gap-3 flex-wrap">
            <input
              className="border rounded-lg px-3 py-2 text-sm flex-1 min-w-48"
              placeholder="Search name, code, HSN, brand..."
              value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
            />
            <select className="border rounded-lg px-3 py-2 text-sm" value={productType} onChange={e => { setProductType(e.target.value); setPage(1); }}>
              <option value="">All Types</option>
              {PRODUCT_TYPES.map(t => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
            </select>
            <span className="text-sm text-gray-500 self-center">{total} products</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-600 text-xs uppercase">
                <tr>
                  {['Code', 'Name', 'Type', 'HSN', 'GST%', 'Brand', 'Revision', 'UOM', 'Status', 'Actions'].map(h => (
                    <th key={h} className="px-4 py-3 text-left">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr><td colSpan={11} className="text-center py-10 text-gray-400">Loading...</td></tr>
                ) : products.length === 0 ? (
                  <tr><td colSpan={11} className="text-center py-10 text-gray-400">No products found</td></tr>
                ) : products.map(p => (
                  <tr key={p.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-mono font-medium text-blue-600">{p.code}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{p.name}</div>
                      {p.drawingNumber && <div className="text-xs text-gray-400">DWG: {p.drawingNumber}</div>}
                    </td>
                    <td className="px-4 py-3"><span className={`px-2 py-1 rounded-full text-xs font-medium ${typeColor[p.productType] || 'bg-gray-100'}`}>{p.productType.replace('_', ' ')}</span></td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-600">{p.hsnCode || '—'}</td>
                    <td className="px-4 py-3 text-gray-600">{p.gstRate ?? '—'}%</td>
                    <td className="px-4 py-3 text-gray-600">{p.brand || '—'}</td>
                    <td className="px-4 py-3 text-gray-600">{p.revision || '—'}</td>
                    <td className="px-4 py-3 text-gray-600">{p.uom?.code || '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${p.isActive ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                          {p.isActive ? 'Active' : 'Inactive'}
                        </span>
                        {p.status && (
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            p.status === 'APPROVED' ? 'bg-green-50 text-green-600' :
                            p.status === 'PENDING_APPROVAL' ? 'bg-yellow-50 text-yellow-700' :
                            p.status === 'REJECTED' ? 'bg-red-50 text-red-600' : 'bg-gray-50 text-gray-500'
                          }`}>{p.status.replace('_', ' ')}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <button onClick={() => openEdit(p)} className="text-blue-600 hover:underline text-xs">Edit</button>
                        {p.status && p.status !== 'DRAFT' && <button onClick={() => setViewApproval(p)} className="text-indigo-600 hover:underline text-xs">View Approval</button>}
                        {p.isActive && <button onClick={() => setDeleteTarget(p)} className="text-red-500 hover:underline text-xs">Deactivate</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="p-4 border-t flex justify-center gap-2">
              <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="px-3 py-1 rounded border text-sm disabled:opacity-40">Prev</button>
              <span className="px-3 py-1 text-sm text-gray-600">Page {page} of {totalPages}</span>
              <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)} className="px-3 py-1 rounded border text-sm disabled:opacity-40">Next</button>
            </div>
          )}
        </div>

        {showModal && (
          <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
              <div className="p-6 border-b flex justify-between items-center sticky top-0 bg-white">
                <h2 className="text-lg font-bold">{editProduct ? 'Edit Product' : 'Add Product'}</h2>
                <button onClick={() => setShowModal(false)} className="text-gray-400 hover:text-gray-600 text-xl">✕</button>
              </div>
              <div className="p-6 space-y-5">
                {error && <div className="bg-red-50 text-red-600 px-4 py-2 rounded text-sm">{error}</div>}

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Code *</label>
                    <input className="w-full border rounded-lg px-3 py-2 text-sm" value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value }))} disabled={!!editProduct} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Product Type</label>
                    <select className="w-full border rounded-lg px-3 py-2 text-sm" value={form.productType} onChange={e => setForm(f => ({ ...f, productType: e.target.value }))}>
                      {PRODUCT_TYPES.map(t => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-sm text-gray-600 mb-1">Name *</label>
                    <input className="w-full border rounded-lg px-3 py-2 text-sm" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-sm text-gray-600 mb-1">Description</label>
                    <textarea className="w-full border rounded-lg px-3 py-2 text-sm" rows={2} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Category</label>
                    <select className="w-full border rounded-lg px-3 py-2 text-sm" value={form.categoryId} onChange={e => setForm(f => ({ ...f, categoryId: e.target.value }))}>
                      <option value="">— Select —</option>
                      {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">UOM</label>
                    <select className="w-full border rounded-lg px-3 py-2 text-sm" value={form.uomId} onChange={e => setForm(f => ({ ...f, uomId: e.target.value }))}>
                      <option value="">— Select —</option>
                      {uoms.map(u => <option key={u.id} value={u.id}>{u.code} - {u.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">HSN Code</label>
                    <input className="w-full border rounded-lg px-3 py-2 text-sm font-mono" value={form.hsnCode} onChange={e => setForm(f => ({ ...f, hsnCode: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">GST Rate (%)</label>
                    <select className="w-full border rounded-lg px-3 py-2 text-sm" value={form.gstRate} onChange={e => setForm(f => ({ ...f, gstRate: e.target.value }))}>
                      {GST_RATES.map(r => <option key={r} value={r}>{r}%</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Brand</label>
                    <input className="w-full border rounded-lg px-3 py-2 text-sm" value={form.brand} onChange={e => setForm(f => ({ ...f, brand: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Model</label>
                    <input className="w-full border rounded-lg px-3 py-2 text-sm" value={form.model} onChange={e => setForm(f => ({ ...f, model: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Revision</label>
                    <input className="w-full border rounded-lg px-3 py-2 text-sm" value={form.revision} onChange={e => setForm(f => ({ ...f, revision: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Drawing Number</label>
                    <input className="w-full border rounded-lg px-3 py-2 text-sm" value={form.drawingNumber} onChange={e => setForm(f => ({ ...f, drawingNumber: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Min Order Qty</label>
                    <input type="number" className="w-full border rounded-lg px-3 py-2 text-sm" value={form.minOrderQty} onChange={e => setForm(f => ({ ...f, minOrderQty: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Lead Time (days)</label>
                    <input type="number" className="w-full border rounded-lg px-3 py-2 text-sm" value={form.leadTimeDays} onChange={e => setForm(f => ({ ...f, leadTimeDays: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Min Stock Level</label>
                    <input type="number" className="w-full border rounded-lg px-3 py-2 text-sm" value={form.minStockLevel} onChange={e => setForm(f => ({ ...f, minStockLevel: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Max Stock Level</label>
                    <input type="number" className="w-full border rounded-lg px-3 py-2 text-sm" value={form.maxStockLevel} onChange={e => setForm(f => ({ ...f, maxStockLevel: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Reorder Qty</label>
                    <input type="number" className="w-full border rounded-lg px-3 py-2 text-sm" value={form.reorderQty} onChange={e => setForm(f => ({ ...f, reorderQty: e.target.value }))} />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-sm text-gray-600 mb-1">Specifications (JSON)</label>
                    <textarea className="w-full border rounded-lg px-3 py-2 text-sm font-mono" rows={3} placeholder='{"voltage":"230V","current":"32A"}' value={form.specifications} onChange={e => setForm(f => ({ ...f, specifications: e.target.value }))} />
                  </div>
                  <div className="col-span-2 pt-2 border-t">
                    <div className="text-xs font-semibold text-gray-500 mb-2">PRODUCTION TARGETS (requires separate Production Target permission)</div>
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Hourly Target</label>
                    <input type="number" step="0.01" min="0" className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="Units/hour" value={form.hourlyTarget} onChange={e => setForm(f => ({ ...f, hourlyTarget: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Daily Target</label>
                    <input type="number" step="0.01" min="0" className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="Units/day" value={form.dailyTarget} onChange={e => setForm(f => ({ ...f, dailyTarget: e.target.value }))} />
                  </div>
                </div>
              </div>
              {editProduct && (
                <div className="px-6 pb-2">
                  <CustomFields module="PRODUCT" recordId={editProduct.id} />
                </div>
              )}
              <div className="p-6 border-t flex justify-end gap-3 sticky bottom-0 bg-white">
                <button onClick={() => setShowModal(false)} className="px-4 py-2 border rounded-lg text-sm text-gray-600 hover:bg-gray-50">Cancel</button>
                <button onClick={handleSave} disabled={saving} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50">
                  {saving ? 'Saving...' : editProduct ? 'Update Product' : 'Create Product'}
                </button>
              </div>
            </div>
          </div>
        )}

        {deleteTarget && (
          <DeleteRequestModal
            tableName="products"
            recordId={deleteTarget.id}
            recordLabel={`${deleteTarget.code} - ${deleteTarget.name}`}
            onClose={() => setDeleteTarget(null)}
            onDone={handleDeleteRequestDone}
          />
        )}

        {viewApproval && (
          <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-screen overflow-y-auto">
              <div className="p-6 border-b flex justify-between sticky top-0 bg-white">
                <h2 className="text-lg font-bold">{viewApproval.code} - {viewApproval.name}</h2>
                <button onClick={() => setViewApproval(null)} className="text-gray-400 text-xl">✕</button>
              </div>
              <div className="p-6">
                <ApprovalTimeline documentType="PRODUCT" documentId={viewApproval.id} onDone={() => { fetchProducts(); fetchStats(); }} />
              </div>
              <div className="p-6 border-t flex justify-end sticky bottom-0 bg-white">
                <button onClick={() => setViewApproval(null)} className="px-4 py-2 border rounded-lg text-sm">Close</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
