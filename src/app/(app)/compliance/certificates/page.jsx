'use client';
import { useState, useEffect, useRef } from 'react';
import AppLayout from '@/components/layout/AppLayout';

// Certificates & Licenses (Rahul, 2026-12-08): every company letter/
// certificate that can expire (GST, factory license, fire NOC, ISO certs,
// insurance, etc.) in one place, with a visible countdown and a renewal
// flow, backed by document-expiry-reminder.service.ts's daily reminder
// cron on the backend (90/60/30/7 days before expiry, then every 7 days
// once overdue, to the assigned Responsible Person + Super Admin/Admin).
// This page is a dedicated lens on the existing Document Center - "Renew"
// here is the same POST /documents/version used for any document's new
// version, just pre-filled from the certificate being renewed.

const API = process.env.NEXT_PUBLIC_API_URL;
function getToken() { if (typeof window !== 'undefined') return localStorage.getItem('erp_token'); }
const fmtDate = d => d ? new Date(d).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}) : '—';
const toInputDate = d => d ? new Date(d).toISOString().slice(0,10) : '';
const fmtSize = b => !b ? '' : b < 1024 ? b+' B' : b < 1048576 ? (b/1024).toFixed(1)+' KB' : (b/1048576).toFixed(1)+' MB';
const userName = u => u ? `${u.firstName||''} ${u.lastName||''}`.trim() || u.email : null;

const STATUS_CONFIG = {
  EXPIRED:  { label: 'Expired',   color: 'bg-red-100 text-red-700',      dot: 'bg-red-500' },
  CRITICAL: { label: 'Critical',  color: 'bg-red-50 text-red-600',       dot: 'bg-red-400' },
  WARNING:  { label: 'Warning',   color: 'bg-amber-100 text-amber-700',  dot: 'bg-amber-500' },
  UPCOMING: { label: 'Upcoming',  color: 'bg-blue-100 text-blue-700',    dot: 'bg-blue-400' },
  OK:       { label: 'Valid',     color: 'bg-green-100 text-green-700',  dot: 'bg-green-500' },
};
const CATEGORIES = ['COMPLIANCE','PURCHASE','QUALITY','SALES','FINANCE','HR','PRODUCTION','GENERAL'];

const EMPTY_FORM = { title:'', category:'COMPLIANCE', issuingAuthority:'', responsiblePersonId:'', issueDate:'', expiryDate:'', referenceNumber:'', tags:'', description:'' };

export default function CertificatesPage() {
  const [items, setItems] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [showForm, setShowForm] = useState(false);   // create or renew
  const [renewTarget, setRenewTarget] = useState(null); // doc being renewed, or null for a brand-new certificate
  const [form, setForm] = useState(EMPTY_FORM);
  const [selectedFile, setSelectedFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const fileRef = useRef();

  const [editTarget, setEditTarget] = useState(null); // metadata-only edit, no new file
  const [editForm, setEditForm] = useState(EMPTY_FORM);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  async function fetchAll() {
    if (!getToken()) { setLoading(false); return; }
    setLoading(true);
    try {
      const [dRes, uRes] = await Promise.all([
        fetch(`${API}/documents/expiring`, { headers: { Authorization: `Bearer ${getToken()}` } }),
        fetch(`${API}/users?limit=200`, { headers: { Authorization: `Bearer ${getToken()}` } }),
      ]);
      if (dRes.ok) { const d = await dRes.json(); setItems(Array.isArray(d) ? d : d.data || []); }
      if (uRes.ok) { const d = await uRes.json(); setUsers(d.data || d || []); }
    } catch {
      // A network hiccup must not leave the page stuck on "Loading..." forever.
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchAll(); }, []);

  const counts = items.reduce((acc, i) => { acc[i.status] = (acc[i.status]||0)+1; return acc; }, {});
  const filtered = statusFilter === 'ALL' ? items : items.filter(i => i.status === statusFilter);

  function openNewForm() {
    setRenewTarget(null); setForm(EMPTY_FORM); setSelectedFile(null); setFormError(''); setShowForm(true);
  }
  function openRenewForm(doc) {
    setRenewTarget(doc);
    setForm({
      title: doc.title, category: doc.category, issuingAuthority: doc.issuingAuthority || '',
      responsiblePersonId: doc.responsiblePerson?.id || '', issueDate: '', expiryDate: '',
      referenceNumber: doc.referenceNumber || '', tags: '', description: '',
    });
    setSelectedFile(null); setFormError(''); setShowForm(true);
  }

  function handleFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10*1024*1024) { setFormError('File too large. Max 10MB.'); return; }
    setSelectedFile(file);
    if (!form.title) setForm(f => ({ ...f, title: file.name.replace(/\.[^.]+$/, '') }));
    setFormError('');
  }

  async function handleSave() {
    if (!selectedFile) { setFormError('Select the certificate/letter file'); return; }
    if (!form.title) { setFormError('Enter a title'); return; }
    if (!form.expiryDate) { setFormError('Expiry date is required — that is what drives the reminders'); return; }
    setSaving(true); setFormError('');

    const reader = new FileReader();
    reader.onload = async (e) => {
      const base64 = e.target.result.split(',')[1];
      const body = {
        title: form.title, category: form.category,
        fileName: selectedFile.name, fileSize: selectedFile.size,
        fileData: base64, mimeType: selectedFile.type || 'application/octet-stream',
        issuingAuthority: form.issuingAuthority || undefined,
        responsiblePersonId: form.responsiblePersonId || undefined,
        issueDate: form.issueDate || undefined,
        expiryDate: form.expiryDate || undefined,
        referenceNumber: form.referenceNumber || undefined,
        tags: form.tags || undefined,
        description: form.description || undefined,
        ...(renewTarget ? { parentDocId: renewTarget.id } : {}),
      };
      const url = renewTarget ? `${API}/documents/version` : `${API}/documents`;
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` }, body: JSON.stringify(body) });
      const data = await res.json();
      if (res.ok) { setShowForm(false); setSelectedFile(null); setForm(EMPTY_FORM); fetchAll(); }
      else setFormError(Array.isArray(data.message) ? data.message.join(', ') : data.message || 'Save failed');
      setSaving(false);
    };
    reader.readAsDataURL(selectedFile);
  }

  function openEdit(doc) {
    setEditTarget(doc);
    setEditForm({
      title: doc.title, category: doc.category, issuingAuthority: doc.issuingAuthority || '',
      responsiblePersonId: doc.responsiblePerson?.id || '', issueDate: toInputDate(doc.issueDate),
      expiryDate: toInputDate(doc.expiryDate), referenceNumber: doc.referenceNumber || '', tags: '', description: '',
    });
    setEditError('');
  }

  async function handleEditSave() {
    if (!editForm.title) { setEditError('Enter a title'); return; }
    if (!editForm.expiryDate) { setEditError('Expiry date is required — that is what drives the reminders'); return; }
    setEditSaving(true); setEditError('');
    const body = {
      title: editForm.title, category: editForm.category,
      issuingAuthority: editForm.issuingAuthority || undefined,
      responsiblePersonId: editForm.responsiblePersonId || undefined,
      issueDate: editForm.issueDate || undefined,
      expiryDate: editForm.expiryDate || undefined,
      tags: editForm.tags || undefined,
      description: editForm.description || undefined,
    };
    const res = await fetch(`${API}/documents/${editTarget.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` }, body: JSON.stringify(body) });
    const data = await res.json();
    if (res.ok) { setEditTarget(null); fetchAll(); }
    else setEditError(Array.isArray(data.message) ? data.message.join(', ') : data.message || 'Update failed');
    setEditSaving(false);
  }

  async function handleDownload(id, fileName) {
    const res = await fetch(`${API}/documents/${id}/download`, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (res.ok) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = fileName; a.click();
      URL.revokeObjectURL(url);
    }
  }

  return (
    <AppLayout>
      <div className="p-6 max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Certificates & Licenses</h1>
            <p className="text-gray-500 text-sm mt-1">Track every company letter, license and certificate — renew before it expires</p>
          </div>
          <button onClick={openNewForm} className="bg-teal-600 text-white px-4 py-2 rounded-lg hover:bg-teal-700 font-medium text-sm">+ Add Certificate</button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
          {Object.entries(STATUS_CONFIG).map(([key, cfg]) => (
            <button key={key} onClick={() => setStatusFilter(statusFilter === key ? 'ALL' : key)}
              className={`rounded-xl p-4 text-center border-2 transition ${statusFilter===key ? 'border-teal-500' : 'border-transparent'} ${cfg.color}`}>
              <div className="text-2xl font-bold">{counts[key] || 0}</div>
              <div className="text-xs mt-1 font-medium">{cfg.label}</div>
            </button>
          ))}
        </div>

        <div className="bg-white rounded-xl shadow-sm border">
          <div className="p-4 border-b flex items-center justify-between flex-wrap gap-2">
            <span className="text-sm text-gray-500">{filtered.length} of {items.length} certificate{items.length!==1?'s':''}{statusFilter!=='ALL' && <> · filtered by <b>{STATUS_CONFIG[statusFilter].label}</b> <button onClick={()=>setStatusFilter('ALL')} className="text-teal-600 underline ml-1">clear</button></>}</span>
          </div>

          {loading ? <div className="text-center py-10 text-gray-400">Loading...</div>
          : filtered.length === 0 ? (
            <div className="text-center py-16">
              <div className="text-4xl mb-3">📜</div>
              <div className="text-gray-500">{items.length===0 ? 'No certificates tracked yet. Add your first one — GST, factory license, fire NOC, ISO cert, insurance...' : 'Nothing in this filter.'}</div>
            </div>
          ) : (
            <div className="divide-y">
              {filtered.map(doc => {
                const cfg = STATUS_CONFIG[doc.status] || STATUS_CONFIG.OK;
                return (
                  <div key={doc.id} className="p-4 hover:bg-gray-50">
                    <div className="flex items-center justify-between flex-wrap gap-3">
                      <div className="flex items-center gap-3 flex-1 min-w-[260px]">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${cfg.dot}`} />
                        <div className="flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs text-gray-400">{doc.documentNumber}</span>
                            <span className={`px-2 py-0.5 rounded text-xs font-medium ${cfg.color}`}>{cfg.label}</span>
                            {doc.category && <span className="text-xs text-gray-400">{doc.category}</span>}
                          </div>
                          <div className="font-medium text-gray-800 text-sm mt-0.5">{doc.title}</div>
                          <div className="flex items-center gap-3 mt-0.5 text-xs text-gray-400 flex-wrap">
                            <span>Expires {fmtDate(doc.expiryDate)} ({doc.daysRemaining < 0 ? `${Math.abs(doc.daysRemaining)}d overdue` : `${doc.daysRemaining}d left`})</span>
                            {doc.issuingAuthority && <span>· {doc.issuingAuthority}</span>}
                            {doc.responsiblePerson ? <span>· Responsible: {userName(doc.responsiblePerson)}</span> : <span className="text-amber-600">· No responsible person assigned</span>}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button onClick={() => handleDownload(doc.id, doc.fileName)} className="px-3 py-1 text-xs bg-teal-600 text-white rounded hover:bg-teal-700">⬇ Download</button>
                        <button onClick={() => openRenewForm(doc)} className="px-3 py-1 text-xs bg-indigo-600 text-white rounded hover:bg-indigo-700">↻ Renew</button>
                        <button onClick={() => openEdit(doc)} className="px-3 py-1 text-xs border rounded hover:bg-gray-50">Edit</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ADD / RENEW MODAL */}
        {showForm && (
          <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-screen overflow-y-auto">
              <div className="p-6 border-b flex justify-between">
                <h2 className="text-lg font-bold text-teal-700">{renewTarget ? `Renew: ${renewTarget.title}` : 'Add Certificate / License'}</h2>
                <button onClick={() => setShowForm(false)} className="text-gray-400 text-xl">✕</button>
              </div>
              <div className="p-6 space-y-4">
                {formError && <div className="bg-red-50 text-red-600 px-3 py-2 rounded text-sm">{formError}</div>}
                <div>
                  <label className="block text-sm text-gray-600 mb-1">File * (max 10MB)</label>
                  <div onClick={() => fileRef.current?.click()} className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer hover:bg-gray-50 ${selectedFile?'border-teal-400 bg-teal-50':'border-gray-300'}`}>
                    {selectedFile ? (
                      <div><div className="text-2xl mb-1">📄</div><div className="font-medium text-sm">{selectedFile.name}</div><div className="text-xs text-gray-500">{fmtSize(selectedFile.size)}</div></div>
                    ) : (
                      <div><div className="text-3xl mb-2">📤</div><div className="text-sm text-gray-500">Click to select the scanned certificate/letter</div><div className="text-xs text-gray-400 mt-1">PDF, Image, Excel, Word — max 10MB</div></div>
                    )}
                  </div>
                  <input ref={fileRef} type="file" className="hidden" accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.doc,.docx" onChange={handleFileSelect} />
                </div>
                <div><label className="block text-sm text-gray-600 mb-1">Title *</label><input className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="e.g. Factory License, Fire NOC, ISO 9001 Certificate" value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="block text-sm text-gray-600 mb-1">Category</label>
                    <select className="w-full border rounded-lg px-3 py-2 text-sm" value={form.category} onChange={e=>setForm(f=>({...f,category:e.target.value}))}>
                      {CATEGORIES.map(c=><option key={c}>{c}</option>)}
                    </select>
                  </div>
                  <div><label className="block text-sm text-gray-600 mb-1">Issuing Authority</label><input className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="e.g. GST Dept, DISH" value={form.issuingAuthority} onChange={e=>setForm(f=>({...f,issuingAuthority:e.target.value}))} /></div>
                  <div><label className="block text-sm text-gray-600 mb-1">Issue Date</label><input type="date" className="w-full border rounded-lg px-3 py-2 text-sm" value={form.issueDate} onChange={e=>setForm(f=>({...f,issueDate:e.target.value}))} /></div>
                  <div><label className="block text-sm text-gray-600 mb-1">Expiry Date *</label><input type="date" className="w-full border rounded-lg px-3 py-2 text-sm" value={form.expiryDate} onChange={e=>setForm(f=>({...f,expiryDate:e.target.value}))} /></div>
                  <div className="col-span-2"><label className="block text-sm text-gray-600 mb-1">Responsible Person</label>
                    <select className="w-full border rounded-lg px-3 py-2 text-sm" value={form.responsiblePersonId} onChange={e=>setForm(f=>({...f,responsiblePersonId:e.target.value}))}>
                      <option value="">— Select (reminders also always go to Super Admin/Admin) —</option>
                      {users.map(u=><option key={u.id} value={u.id}>{userName(u)}</option>)}
                    </select>
                  </div>
                </div>
                <div><label className="block text-sm text-gray-600 mb-1">Description</label><textarea className="w-full border rounded-lg px-3 py-2 text-sm" rows={2} value={form.description} onChange={e=>setForm(f=>({...f,description:e.target.value}))} /></div>
                <p className="text-xs text-gray-400">Reminders fire 90 / 60 / 30 / 7 days before expiry, and every 7 days if it lapses, until renewed.</p>
              </div>
              <div className="p-6 border-t flex justify-end gap-3">
                <button onClick={() => setShowForm(false)} className="px-4 py-2 border rounded-lg text-sm">Cancel</button>
                <button onClick={handleSave} disabled={saving} className="px-4 py-2 bg-teal-600 text-white rounded-lg text-sm disabled:opacity-50">{saving ? 'Saving...' : renewTarget ? 'Save Renewal' : 'Add Certificate'}</button>
              </div>
            </div>
          </div>
        )}

        {/* EDIT MODAL - metadata only, no new file */}
        {editTarget && (
          <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-screen overflow-y-auto">
              <div className="p-6 border-b flex justify-between">
                <h2 className="text-lg font-bold text-teal-700">Edit Details</h2>
                <button onClick={() => setEditTarget(null)} className="text-gray-400 text-xl">✕</button>
              </div>
              <div className="p-6 space-y-4">
                {editError && <div className="bg-red-50 text-red-600 px-3 py-2 rounded text-sm">{editError}</div>}
                <p className="text-xs text-gray-400">To upload a renewed file, close this and use Renew instead. This only fixes details on the current file.</p>
                <div><label className="block text-sm text-gray-600 mb-1">Title *</label><input className="w-full border rounded-lg px-3 py-2 text-sm" value={editForm.title} onChange={e=>setEditForm(f=>({...f,title:e.target.value}))} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="block text-sm text-gray-600 mb-1">Category</label>
                    <select className="w-full border rounded-lg px-3 py-2 text-sm" value={editForm.category} onChange={e=>setEditForm(f=>({...f,category:e.target.value}))}>
                      {CATEGORIES.map(c=><option key={c}>{c}</option>)}
                    </select>
                  </div>
                  <div><label className="block text-sm text-gray-600 mb-1">Issuing Authority</label><input className="w-full border rounded-lg px-3 py-2 text-sm" value={editForm.issuingAuthority} onChange={e=>setEditForm(f=>({...f,issuingAuthority:e.target.value}))} /></div>
                  <div><label className="block text-sm text-gray-600 mb-1">Issue Date</label><input type="date" className="w-full border rounded-lg px-3 py-2 text-sm" value={editForm.issueDate} onChange={e=>setEditForm(f=>({...f,issueDate:e.target.value}))} /></div>
                  <div><label className="block text-sm text-gray-600 mb-1">Expiry Date *</label><input type="date" className="w-full border rounded-lg px-3 py-2 text-sm" value={editForm.expiryDate} onChange={e=>setEditForm(f=>({...f,expiryDate:e.target.value}))} /></div>
                  <div className="col-span-2"><label className="block text-sm text-gray-600 mb-1">Responsible Person</label>
                    <select className="w-full border rounded-lg px-3 py-2 text-sm" value={editForm.responsiblePersonId} onChange={e=>setEditForm(f=>({...f,responsiblePersonId:e.target.value}))}>
                      <option value="">— Select (reminders also always go to Super Admin/Admin) —</option>
                      {users.map(u=><option key={u.id} value={u.id}>{userName(u)}</option>)}
                    </select>
                  </div>
                </div>
                <div><label className="block text-sm text-gray-600 mb-1">Description</label><textarea className="w-full border rounded-lg px-3 py-2 text-sm" rows={2} value={editForm.description} onChange={e=>setEditForm(f=>({...f,description:e.target.value}))} /></div>
                <p className="text-xs text-amber-600">Changing the expiry date resets reminders for this certificate — all thresholds will fire again against the new date.</p>
              </div>
              <div className="p-6 border-t flex justify-end gap-3">
                <button onClick={() => setEditTarget(null)} className="px-4 py-2 border rounded-lg text-sm">Cancel</button>
                <button onClick={handleEditSave} disabled={editSaving} className="px-4 py-2 bg-teal-600 text-white rounded-lg text-sm disabled:opacity-50">{editSaving ? 'Saving...' : 'Save Changes'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
