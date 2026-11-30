'use client';
import { useState, useEffect, useCallback, Fragment } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import AppLayout from '@/components/layout/AppLayout';
import CustomFields from '@/components/custom-fields/CustomFields';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline';
import { getUser } from '@/lib/auth';

const API = process.env.NEXT_PUBLIC_API_URL;
function getToken() {
  if (typeof window !== 'undefined') return localStorage.getItem('erp_token');
}

const STATUS_COLORS = {
  DRAFT: 'bg-yellow-100 text-yellow-700',
  VERIFIED: 'bg-blue-100 text-blue-700',
  APPROVED: 'bg-green-100 text-green-700',
  OBSOLETE: 'bg-gray-100 text-gray-500',
};

export default function BomDetailPage() {
  const { id } = useParams();
  const [bom, setBom] = useState(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [approvalRequest, setApprovalRequest] = useState(null);
  const [previewRole, setPreviewRole] = useState('');
  const [previewOverrides, setPreviewOverrides] = useState({});
  const [myVisibility, setMyVisibility] = useState({});
  const [visibilityLoaded, setVisibilityLoaded] = useState(false);
  const [previewChecked, setPreviewChecked] = useState(false);
  const [pageElements, setPageElements] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [form, setForm] = useState({
    sequence: 1, itemType: 'RAW_MATERIAL', section: '', itemCode: '', itemName: '',
    uom: 'PCS', quantity: '', wastagePercent: 0, unitCost: '', isCritical: false, notes: ''
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [stages, setStages] = useState([]);
  const [versions, setVersions] = useState([]);
  const [showVersions, setShowVersions] = useState(false);
  const [routings, setRoutings] = useState([]);
  const [stageNames, setStageNames] = useState({});
  const [generatingStages, setGeneratingStages] = useState(false);
  const [creatingRouting, setCreatingRouting] = useState(false);
  const [setupError, setSetupError] = useState('');

  const fetchChain = useCallback(async () => {
    const [sRes, vRes, rRes] = await Promise.all([
      fetch(`${API}/boms/${id}/stages`, { headers: { Authorization: `Bearer ${getToken()}` } }),
      fetch(`${API}/boms/${id}/history`, { headers: { Authorization: `Bearer ${getToken()}` } }),
      fetch(`${API}/routing`, { headers: { Authorization: `Bearer ${getToken()}` } }),
    ]);
    if (sRes.ok) setStages(await sRes.json());
    if (vRes.ok) setVersions(await vRes.json());
    if (rRes.ok) setRoutings(await rRes.json());
  }, [id]);

  // Best-effort guess at a stage name from a section name (e.g. "LED DRIVER
  // -SMT" -> "SMT") - just a starting point, always editable before
  // generating stages.
  function guessStageName(section) {
    const s = section.toUpperCase();
    if (s.includes('SMT')) return 'SMT';
    if (/\bMI\b/.test(s)) return 'MI';
    if (s.includes('ASSEMBL')) return 'Assembly';
    if (s.includes('PACK')) return 'Packaging';
    return section;
  }

  const [users, setUsers] = useState([]);
  const [currentUserId, setCurrentUserId] = useState('');
  useEffect(() => {
    try {
      const raw = localStorage.getItem('erp_user');
      if (raw) setCurrentUserId(JSON.parse(raw).id || '');
    } catch (e) { /* ignore */ }
  }, []);
  const [showQueryModal, setShowQueryModal] = useState(false);
  const [queryTargetId, setQueryTargetId] = useState('');
  const [queryMessage, setQueryMessage] = useState('');
  const [queryError, setQueryError] = useState('');
  const [resolveDrafts, setResolveDrafts] = useState({});

  function getUserName(userId) {
    if (!userId) return '—';
    // Check the names the BOM itself already resolved for creator/verifier
    // /approver first - works for any viewer regardless of whether they
    // have USER_VIEW permission for the general directory. Fall back to
    // the /users list (used for the person-override picker elsewhere).
    const fromBom = bom?.approvalUserNames?.[userId];
    if (fromBom) return `${fromBom.firstName || ''} ${fromBom.lastName || ''}`.trim() || fromBom.email;
    // The approval chain's own actorNames needs no USER_VIEW permission -
    // works for the creator (usually R&D), who typically lacks it, unlike
    // the /users directory fetch below.
    const fromChain = approvalRequest?.actorNames?.[userId];
    if (fromChain) return `${fromChain.firstName || ''} ${fromChain.lastName || ''}`.trim() || fromChain.email;
    const u = users.find((x) => x.id === userId);
    if (!u) return 'Unknown user';
    return u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email;
  }
  function getUserRole(userId) {
    const fromChain = approvalRequest?.actorNames?.[userId];
    if (fromChain?.role) return fromChain.role.replace(/_/g, ' ');
    const u = users.find((x) => x.id === userId);
    return u?.role ? u.role.replace(/_/g, ' ') : '';
  }

  const fetchBom = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/boms/${id}`, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (res.ok) { setBom(await res.json()); setFetchError(''); }
      else { const d = await res.json().catch(() => ({})); setFetchError(d.message || (res.status === 403 ? 'You do not have permission to view this BOM' : 'BOM not found')); }
    } catch {
      setFetchError('Could not reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetch(`${API}/users`, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setUsers(d?.data || d?.items || d || []));
  }, []);

  // Per-page element visibility, driven by Access Control's Page Elements
  // tab. ?previewRole=X in the URL lets Admin see this page exactly as
  // that role would (buttons hidden/shown accordingly) without needing to
  // actually log in as them - all mutating actions are disabled while
  // previewing, so nothing can happen by accident.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    setPreviewRole(params.get('previewRole') || '');
    setPreviewChecked(true);
  }, []);

  useEffect(() => {
    if (!previewChecked) return;
    const headers = { Authorization: `Bearer ${getToken()}` };
    if (previewRole) {
      // Admin preview from Access Control: needs full override data for the role being previewed
      fetch(`${API}/ui-control/page-elements`, { headers })
        .then((r) => (r.ok ? r.json() : null))
        .then((grouped) => {
          if (grouped) setPageElements(Object.values(grouped).flat().filter((el) => el.page === '/inventory/bom/[id]'));
        })
        .finally(() => setVisibilityLoaded(true));
    } else {
      // Normal use: any logged-in user gets their own resolved visibility
      fetch(`${API}/ui-control/my-page-elements?page=${encodeURIComponent('/inventory/bom/[id]')}`, { headers })
        .then((r) => (r.ok ? r.json() : null))
        .then((map) => { if (map) setMyVisibility(map); })
        .finally(() => setVisibilityLoaded(true));
    }
  }, [previewChecked, previewRole]);

  useEffect(() => {
    if (!previewRole) return;
    function onMsg(e) {
      if (e.origin !== window.location.origin) return;
      if (e.data?.type === 'ERP_PREVIEW_OVERRIDES') setPreviewOverrides(e.data.overrides || {});
    }
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [previewRole]);

  function elementVisible(key) {
    if (!visibilityLoaded) return false; // don't flash restricted data while settings load
    if (previewRole) {
      if (previewOverrides[key] !== undefined) return previewOverrides[key];
      const el = pageElements.find((e) => e.key === key);
      if (!el) return true;
      const override = el.overrides?.find((o) => o.scopeType === 'ROLE' && o.roleName === previewRole);
      return override ? override.isVisible : el.defaultVisible;
    }
    return myVisibility[key] !== undefined ? myVisibility[key] : true;
  }

  async function handleSubmitForApproval() {
    if (!confirm('Submit this BOM for approval? It will go through the configured approval chain before it becomes usable.')) return;
    // On a resubmission (the BOM was previously REJECTED), capture why -
    // this shows up in the approval history alongside the earlier
    // rejection reason, so reviewers can see what changed.
    let remarks;
    if (bom.status === 'REJECTED') {
      remarks = window.prompt('Reason for resubmission (what changed since it was rejected - optional):') || undefined;
    }
    const res = await fetch(`${API}/boms/${id}/submit-for-approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify({ remarks }),
    });
    if (res.ok) { fetchBom(); fetchChain(); }
    else { const d = await res.json(); alert(d.message || 'Failed to submit for approval'); }
  }

  async function handleRaiseQuery() {
    setQueryError('');
    if (!queryTargetId || !queryMessage.trim()) { setQueryError('Select who to ask and enter your question'); return; }
    const res = await fetch(`${API}/boms/queries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify({ bomId: id, raisedToUserId: queryTargetId, message: queryMessage.trim() }),
    });
    const data = await res.json();
    if (res.ok) {
      setShowQueryModal(false); setQueryTargetId(''); setQueryMessage('');
      fetchBom();
    } else {
      setQueryError(Array.isArray(data.message) ? data.message.join(', ') : data.message || 'Failed to raise query');
    }
  }

  async function handleResolveQuery(queryId) {
    const response = resolveDrafts[queryId];
    if (!response || !response.trim()) return;
    const res = await fetch(`${API}/boms/queries/${queryId}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify({ response: response.trim() }),
    });
    if (res.ok) {
      setResolveDrafts((prev) => ({ ...prev, [queryId]: '' }));
      fetchBom();
    } else {
      const d = await res.json();
      alert(d.message || 'Failed to resolve query');
    }
  }

  useEffect(() => { fetchBom(); fetchChain(); }, [fetchBom, fetchChain]);

  // Light polling so a query raised or resolved by someone else shows up
  // here without a manual page reload - this project has no real-time
  // push infrastructure (websockets/SSE), so a periodic quiet refresh in
  // the background is the simplest reliable way to stay current while
  // the page is left open. Runs every 15s, silent (no loading spinner).
  useEffect(() => {
    const interval = setInterval(() => {
      fetch(`${API}/boms/${id}`, { headers: { Authorization: `Bearer ${getToken()}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) setBom(d); });
      fetchChain();
    }, 15000);
    return () => clearInterval(interval);
  }, [id, fetchChain]);

  useEffect(() => {
    if (!bom?.items || Object.keys(stageNames).length > 0) return;
    const sections = [...new Set(bom.items.map(i => i.section).filter(Boolean))];
    if (sections.length === 0) return;
    const guesses = {};
    for (const s of sections) guesses[s] = guessStageName(s);
    setStageNames(guesses);
  }, [bom, stageNames]);

  function openAdd(presetSection) {
    setEditItem(null);
    const nextSeq = bom?.items?.length ? Math.max(...bom.items.map(i => i.sequence)) + 1 : 1;
    setForm({ sequence: nextSeq, itemType: 'RAW_MATERIAL', section: presetSection || '', itemCode: '', itemName: '', uom: 'PCS', quantity: '', wastagePercent: 0, unitCost: '', isCritical: false, notes: '' });
    setError(''); setShowModal(true);
  }

  function openEdit(item) {
    setEditItem(item);
    setForm({
      sequence: item.sequence, itemType: item.itemType, section: item.section || '', itemCode: item.itemCode,
      itemName: item.itemName, uom: item.uom, quantity: item.quantity,
      wastagePercent: item.wastagePercent || 0, unitCost: item.unitCost || '',
      isCritical: item.isCritical, notes: item.notes || ''
    });
    setError(''); setShowModal(true);
  }

  async function handleSave() {
    setSaving(true); setError('');
    const body = { ...form, quantity: parseFloat(form.quantity), wastagePercent: parseFloat(form.wastagePercent) || 0 };
    if (body.unitCost !== '') body.unitCost = parseFloat(body.unitCost); else delete body.unitCost;
    const url = editItem ? `${API}/boms/${id}/items/${editItem.id}` : `${API}/boms/${id}/items`;
    const method = editItem ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` }, body: JSON.stringify(body) });
    const data = await res.json();
    if (res.ok) { setShowModal(false); fetchBom(); }
    else setError(data.message || 'Save failed');
    setSaving(false);
  }

  async function handleRemoveItem(itemId) {
    if (!confirm('Remove this item?')) return;
    await fetch(`${API}/boms/${id}/items/${itemId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${getToken()}` } });
    fetchBom();
  }

  async function handleObsolete() {
    if (!confirm('Mark this BOM as obsolete?')) return;
    await fetch(`${API}/boms/${id}/obsolete`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` } });
    fetchBom();
  }

  async function handleGenerateStages() {
    setGeneratingStages(true); setSetupError('');
    // Group by stage name, not by section - a source file can have several
    // section headers that all belong to the same physical stage (e.g. two
    // separate SMT sections for different boards). Sending each as its own
    // stage would make two requests target the identical generated BOM
    // number and collide; merging them into one stage with multiple
    // `sections` entries is what the backend actually expects.
    const grouped = {};
    for (const section of Object.keys(stageNames)) {
      const stageName = stageNames[section];
      if (!grouped[stageName]) grouped[stageName] = [];
      grouped[stageName].push(section);
    }
    const body = { stages: Object.keys(grouped).map(stageName => ({ stageName, sections: grouped[stageName] })) };
    const res = await fetch(`${API}/boms/${id}/generate-stages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (res.ok) { fetchChain(); }
    else setSetupError(Array.isArray(data.message) ? data.message.join(', ') : data.message || 'Failed to generate stages');
    setGeneratingStages(false);
  }

  async function handleCreateRouting() {
    setCreatingRouting(true); setSetupError('');
    const body = {
      finalProductId: bom.productId,
      routingName: `${bom.product?.name || bom.product?.code} Standard Routing`,
      stages: stages.map(s => ({ stageName: s.bomNumber.split('-').pop(), bomId: s.id })),
    };
    const res = await fetch(`${API}/routing`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (res.ok) { fetchChain(); }
    else setSetupError(Array.isArray(data.message) ? data.message.join(', ') : data.message || 'Failed to create routing');
    setCreatingRouting(false);
  }

  if (loading) return <AppLayout><div className="p-6 text-gray-400">Loading...</div></AppLayout>;
  if (!bom) return <AppLayout><div className="p-6 text-red-500">{fetchError || 'BOM not found'}</div></AppLayout>;

  // Items can be edited while DRAFT as always, or - now - by the creator
  // on a PENDING_APPROVAL BOM specifically while a query on it is open;
  // saving any such edit restarts the approval chain from level 1 on the
  // backend, so every approver reviews the corrected content.
  const hasOpenQueryForEdit = bom.queries?.some((q) => q.status === 'OPEN');
  const canEditItems = bom.status === 'DRAFT' || (bom.status === 'PENDING_APPROVAL' && bom.createdBy === currentUserId && hasOpenQueryForEdit);

  const totalCost = bom.items?.reduce((s, i) => s + (i.totalCost || 0), 0) || 0;

  return (
    <AppLayout>
      <div className="p-6 max-w-7xl mx-auto">
        <div className="flex items-center gap-3 mb-2">
          <Link href="/inventory/bom" className="text-gray-400 hover:text-gray-600 text-sm">← BOMs</Link>
          <span className="text-gray-300">/</span>
          <h1 className="text-2xl font-bold text-gray-900">{bom.bomNumber}</h1>
          <span className={`px-2 py-1 rounded-full text-xs font-medium ${STATUS_COLORS[bom.status]}`}>{bom.status}</span>
        </div>
        <div className="text-gray-500 text-sm mb-6">{bom.product?.code} — {bom.product?.name} · Version {bom.version}</div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          {[
            { label: 'Total Items', value: bom.items?.length || 0 },
            ...(elementVisible('page.bom.column.totalCost') ? [{ label: 'Total BOM Cost', value: totalCost ? `₹${totalCost.toFixed(2)}` : '—' }] : []),
            { label: 'Effective From', value: bom.effectiveFrom ? new Date(bom.effectiveFrom).toLocaleDateString() : '—' },
            { label: 'Approved At', value: bom.approvedAt ? new Date(bom.approvedAt).toLocaleDateString() : '—' },
          ].map(s => (
            <div key={s.label} className="bg-white rounded-lg border p-4">
              <div className="text-sm text-gray-500">{s.label}</div>
              <div className="text-xl font-bold text-gray-800 mt-1">{s.value}</div>
            </div>
          ))}
        </div>

        {bom.bomType === 'MASTER' && (bom.status === 'DRAFT' || stages.length > 0) && (
          <div className="bg-white rounded-xl shadow-sm border-2 border-blue-200 p-5 mb-6">
            <h2 className="font-semibold text-gray-800 mb-1">Set Up Production</h2>
            <p className="text-xs text-gray-500 mb-4">Build out the production routing while this BOM is still in draft — stages and the routing move through Verify/Approve together with the BOM once you&apos;re ready.</p>

            {setupError && <div className="mb-3 bg-red-50 text-red-600 px-3 py-2 rounded text-sm">{setupError}</div>}

            {stages.length === 0 ? (
              bom.status === 'DRAFT' ? (
                <div>
                  <div className="text-sm font-medium text-gray-700 mb-2">Step 1: Name each production stage</div>
                  <div className="space-y-2 mb-3">
                    {Object.keys(stageNames).map(section => (
                      <div key={section} className="flex items-center gap-3">
                        <span className="text-xs text-gray-500 w-56 truncate" title={section}>{section}</span>
                        <span className="text-gray-300">→</span>
                        <input className="border rounded px-2 py-1 text-sm w-40" value={stageNames[section]} onChange={e => setStageNames(prev => ({ ...prev, [section]: e.target.value }))} />
                      </div>
                    ))}
                  </div>
                  <button onClick={handleGenerateStages} disabled={generatingStages || Object.keys(stageNames).length === 0} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50">
                    {generatingStages ? 'Generating...' : 'Generate Production Stages'}
                  </button>
                </div>
              ) : (
                <div className="text-sm text-gray-500">No production stages were set up for this BOM.</div>
              )
            ) : (
              <div>
                <div className="text-sm font-medium text-green-700 mb-2">✓ Step 1 done — {stages.length} stage{stages.length > 1 ? 's' : ''} generated</div>
                <div className="space-y-1 mb-4">
                  {stages.map(s => (
                    <div key={s.id} className="flex items-center justify-between bg-gray-50 rounded px-3 py-2 border text-sm">
                      <span className="font-mono text-blue-600">{s.bomNumber}</span>
                      <span className="text-gray-500">{s._count?.items || 0} items</span>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[s.status] || 'bg-gray-100'}`}>{s.status}</span>
                    </div>
                  ))}
                </div>

                <div>
                  <div>
                    <div className="text-sm font-medium text-gray-700 mb-2">Step 2: Create the production routing</div>
                    <div className="text-xs text-gray-500 mb-3">Stages verify and approve automatically together with this BOM when you use the Verify BOM / Approve BOM buttons above - no separate step needed here.</div>
                    {(() => {
                      const existingRouting = routings.find(r => r.finalProductId === bom.productId || r.finalProduct?.id === bom.productId);
                      if (existingRouting) {
                        return (
                          <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-700">
                            <div className="flex items-center gap-2">
                              <span>✅ Production Routing: <strong>{existingRouting.routingName}</strong> — {existingRouting.stages?.length || stages.length} stage{(existingRouting.stages?.length || stages.length) > 1 ? 's' : ''}</span>
                              <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[bom.status]}`}>{bom.status}</span>
                            </div>
                            <div className="mt-1 font-medium">{stages.map(s => s.bomNumber.split('-').pop()).join(' → ')}</div>
                            <div className="mt-1 text-xs text-green-600">Stages and routing move through Verify/Approve together with this BOM - both are currently {bom.status}.</div>
                          </div>
                        );
                      }
                      return (
                        <div>
                        <button onClick={handleCreateRouting} disabled={creatingRouting} className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-indigo-700 disabled:opacity-50">
                            {creatingRouting ? 'Creating...' : 'Create Production Routing'}
                        </button>
                      </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {versions.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 mb-6">
            <button onClick={() => setShowVersions(v => !v)} className="w-full flex items-center justify-between text-xs font-semibold text-gray-500 uppercase">
              <span>Previous Versions ({versions.length})</span>
              <span className="text-gray-400">{showVersions ? '▾' : '▸'}</span>
            </button>
            {showVersions && (
              <div className="space-y-1 mt-3">
                {versions.map(v => (
                  <Link key={v.id} href={`/inventory/bom/${v.id}`} className="flex items-center justify-between bg-gray-50 rounded px-3 py-2 border text-sm hover:border-blue-300">
                    <span className="font-mono">{v.version}</span>
                    <span className="text-gray-500">{v._count?.items || 0} items</span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[v.status] || 'bg-gray-100'}`}>{v.status}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="bg-white rounded-xl shadow-sm border border-gray-200">
          <div className="p-4 border-b flex justify-between items-center">
            <h2 className="font-semibold text-gray-700">BOM Items</h2>
            <div className="flex gap-2">
              {canEditItems && elementVisible('page.bom.button.addItem') && (
                <button onClick={() => openAdd()} disabled={!!previewRole} className="bg-blue-600 text-white px-3 py-1.5 rounded-lg hover:bg-blue-700 text-sm disabled:opacity-50">+ Add Item</button>
              )}
              {bom.status === 'APPROVED' && elementVisible('page.bom.button.markObsolete') && (
                <button onClick={handleObsolete} disabled={!!previewRole} className="bg-gray-500 text-white px-3 py-1.5 rounded-lg hover:bg-gray-600 text-sm disabled:opacity-50">Mark Obsolete</button>
              )}
            </div>
          </div>

          {bom.status === 'DRAFT' && (
            <div className="px-4 py-2 bg-yellow-50 border-b text-xs text-yellow-700">
              ⚠️ DRAFT — Add all components before approving. Items cannot be modified after approval.
            </div>
          )}
          {bom.status === 'PENDING_APPROVAL' && canEditItems && (
            <div className="px-4 py-2 bg-amber-50 border-b text-xs text-amber-700">
              ✏️ An open query lets you fix items now - saving any change restarts the approval chain from level 1.
            </div>
          )}
          {bom.status === 'APPROVED' && (
            <div className="px-4 py-2 bg-green-50 border-b text-xs text-green-700">
              ✓ APPROVED — This BOM is locked. Clone to create a new version.
            </div>
          )}

          {(() => {
            const showUnitCost = elementVisible('page.bom.column.unitCost');
            const showTotalCost = elementVisible('page.bom.column.totalCost');
            const baseHeaders = ['Seq', 'Type', 'Code', 'Name', 'UOM', 'Qty', 'Eff. Qty'];
            const headers = [
              ...baseHeaders,
              ...(showUnitCost ? ['Unit Cost'] : []),
              ...(showTotalCost ? ['Total Cost'] : []),
              'Actions',
            ];
            const colCount = headers.length;
            return (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-600 text-xs uppercase">
                <tr>{headers.map(h => <th key={h} className="px-3 py-3 text-left">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {!bom.items || bom.items.length === 0 ? (
                  <tr><td colSpan={colCount} className="text-center py-10 text-gray-400">No items yet. Click &quot;+ Add Item&quot; to start.</td></tr>
                ) : (() => {
                  // Group items by section, preserving the order each section first appears in (matches the order sections appeared in the uploaded BOM sheet, if any)
                  const order = [];
                  const groups = {};
                  for (const item of bom.items) {
                    const key = item.section || 'Ungrouped';
                    if (!groups[key]) { groups[key] = []; order.push(key); }
                    groups[key].push(item);
                  }
                  return order.map(section => (
                    <Fragment key={section}>
                      <tr className="bg-blue-50">
                        <td colSpan={colCount - 1} className="px-3 py-2 font-semibold text-blue-800 text-xs uppercase tracking-wide">{section} <span className="text-blue-400 font-normal normal-case">({groups[section].length} items)</span></td>
                        <td className="px-3 py-2">
                          {canEditItems && elementVisible('page.bom.button.addItem') && (
                            <button onClick={() => openAdd(section === 'Ungrouped' ? '' : section)} disabled={!!previewRole} className="text-blue-600 hover:underline text-xs disabled:opacity-50">+ Add</button>
                          )}
                        </td>
                      </tr>
                      {groups[section].map(item => (
                        <tr key={item.id} className="hover:bg-gray-50">
                          <td className="px-3 py-3 text-gray-500">{item.sequence}</td>
                          <td className="px-3 py-3"><span className="px-2 py-0.5 rounded text-xs bg-gray-100 text-gray-600">{item.itemType}</span></td>
                          <td className="px-3 py-3 font-mono text-blue-600">{item.itemCode}</td>
                          <td className="px-3 py-3 font-medium text-gray-900">{item.itemName}</td>
                          <td className="px-3 py-3 text-gray-600">{item.uom}</td>
                          <td className="px-3 py-3 text-gray-800">{item.quantity}</td>
                          <td className="px-3 py-3 text-gray-800 font-medium">{item.effectiveQty?.toFixed(3)}</td>
                          {showUnitCost && <td className="px-3 py-3 text-gray-600">{item.unitCost ? `₹${Number(item.unitCost).toFixed(2)}` : '—'}</td>}
                          {showTotalCost && <td className="px-3 py-3 font-medium text-gray-800">{item.totalCost ? `₹${item.totalCost.toFixed(2)}` : '—'}</td>}
                          <td className="px-3 py-3">
                            {canEditItems && (elementVisible('page.bom.button.editItem') || elementVisible('page.bom.button.removeItem')) && (
                              <div className="flex gap-2">
                                {elementVisible('page.bom.button.editItem') && <button onClick={() => openEdit(item)} disabled={!!previewRole} className="text-blue-600 hover:underline text-xs disabled:opacity-50">Edit</button>}
                                {elementVisible('page.bom.button.removeItem') && <button onClick={() => handleRemoveItem(item.id)} disabled={!!previewRole} className="text-red-500 hover:underline text-xs disabled:opacity-50">Remove</button>}
                              </div>
                            )}
                            {!canEditItems && <span className="text-xs text-gray-400">Locked</span>}
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  ));
                })()}
              </tbody>
              {bom.items && bom.items.length > 0 && showTotalCost && (
                <tfoot className="bg-gray-50">
                  <tr>
                    <td colSpan={colCount - 2} className="px-3 py-3 text-right font-semibold text-gray-700">Total BOM Cost:</td>
                    <td className="px-3 py-3 font-bold text-gray-900">₹{totalCost.toFixed(2)}</td>
                    <td colSpan={1}></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
            );
          })()}
        </div>

        {bom && (
          <div className="mt-4 bg-white rounded-xl shadow-sm border border-gray-200 p-6">
            <CustomFields module="BOM" recordId={bom.id} />
          </div>
        )}

        {showModal && (
          <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl shadow-xl w-full max-w-lg">
              <div className="p-6 border-b flex justify-between items-center">
                <h2 className="text-lg font-bold">{editItem ? 'Edit BOM Item' : 'Add BOM Item'}</h2>
                <button onClick={() => setShowModal(false)} className="text-gray-400 hover:text-gray-600 text-xl">✕</button>
              </div>
              <div className="p-6 space-y-4">
                {error && <div className="bg-red-50 text-red-600 px-4 py-2 rounded text-sm">{error}</div>}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Sequence</label>
                    <input type="number" className="w-full border rounded-lg px-3 py-2 text-sm" value={form.sequence} onChange={e => setForm(f => ({ ...f, sequence: parseInt(e.target.value) }))} />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-sm text-gray-600 mb-1">Section / Stage</label>
                    <input list="bom-sections" className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="e.g. SMT Components (leave blank for Ungrouped)" value={form.section} onChange={e => setForm(f => ({ ...f, section: e.target.value }))} />
                    <datalist id="bom-sections">
                      {[...new Set((bom.items || []).map(i => i.section).filter(Boolean))].map(s => <option key={s} value={s} />)}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Item Type</label>
                    <select className="w-full border rounded-lg px-3 py-2 text-sm" value={form.itemType} onChange={e => setForm(f => ({ ...f, itemType: e.target.value }))}>
                      <option value="RAW_MATERIAL">Raw Material</option>
                      <option value="COMPONENT">Component</option>
                      <option value="SUB_ASSEMBLY">Sub Assembly</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Item Code *</label>
                    <input className="w-full border rounded-lg px-3 py-2 text-sm font-mono" value={form.itemCode} onChange={e => setForm(f => ({ ...f, itemCode: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">UOM *</label>
                    <input className="w-full border rounded-lg px-3 py-2 text-sm" value={form.uom} onChange={e => setForm(f => ({ ...f, uom: e.target.value }))} />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-sm text-gray-600 mb-1">Item Name *</label>
                    <input className="w-full border rounded-lg px-3 py-2 text-sm" value={form.itemName} onChange={e => setForm(f => ({ ...f, itemName: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Quantity *</label>
                    <input type="number" step="0.001" className="w-full border rounded-lg px-3 py-2 text-sm" value={form.quantity} onChange={e => setForm(f => ({ ...f, quantity: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Wastage %</label>
                    <input type="number" step="0.1" className="w-full border rounded-lg px-3 py-2 text-sm" value={form.wastagePercent} onChange={e => setForm(f => ({ ...f, wastagePercent: e.target.value }))} />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">Unit Cost (₹)</label>
                    <input type="number" step="0.01" className="w-full border rounded-lg px-3 py-2 text-sm" value={form.unitCost} onChange={e => setForm(f => ({ ...f, unitCost: e.target.value }))} />
                  </div>
                  <div className="flex items-center gap-2 pt-5">
                    <input type="checkbox" id="isCritical" checked={form.isCritical} onChange={e => setForm(f => ({ ...f, isCritical: e.target.checked }))} />
                    <label htmlFor="isCritical" className="text-sm text-gray-600">Critical Component</label>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-sm text-gray-600 mb-1">Notes</label>
                    <textarea className="w-full border rounded-lg px-3 py-2 text-sm" rows={2} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
                  </div>
                  {form.quantity && (
                    <div className="col-span-2 bg-blue-50 rounded p-3 text-xs text-blue-700">
                      Effective Qty = {(parseFloat(form.quantity) * (1 + (parseFloat(form.wastagePercent) || 0) / 100)).toFixed(3)} {form.uom}
                      {form.unitCost && ` · Total = ₹${(parseFloat(form.quantity) * (1 + (parseFloat(form.wastagePercent) || 0) / 100) * parseFloat(form.unitCost)).toFixed(2)}`}
                    </div>
                  )}
                </div>
              </div>
              <div className="p-6 border-t flex justify-end gap-3">
                <button onClick={() => setShowModal(false)} className="px-4 py-2 border rounded-lg text-sm text-gray-600 hover:bg-gray-50">Cancel</button>
                <button onClick={handleSave} disabled={saving} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50">{saving ? 'Saving...' : editItem ? 'Update Item' : 'Add Item'}</button>
              </div>
            </div>
          </div>
        )}
        {/* Query thread - every question and reply on this BOM, permanently
            recorded, so management can trace back exactly what was asked
            and answered if a complexity ever comes up later. */}
        {bom.queries && bom.queries.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5 mt-6">
            <h2 className="font-semibold text-gray-700 mb-4">Queries &amp; Replies</h2>
            <div className="space-y-3">
              {bom.queries.map((q) => {
                const raisedByName = q.raisedBy ? (q.raisedBy.firstName ? `${q.raisedBy.firstName} ${q.raisedBy.lastName || ''}`.trim() : q.raisedBy.email) : getUserName(q.raisedByUserId);
                const raisedToName = q.raisedTo ? (q.raisedTo.firstName ? `${q.raisedTo.firstName} ${q.raisedTo.lastName || ''}`.trim() : q.raisedTo.email) : getUserName(q.raisedToUserId);
                return (
                  <div key={q.id} className="border rounded-lg p-3">
                    <div className="flex items-center justify-between mb-1">
                      <div className="text-xs text-gray-500">{raisedByName} asked {raisedToName} · {new Date(q.createdAt).toLocaleString()}</div>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${q.status === 'OPEN' ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}`}>{q.status}</span>
                    </div>
                    <div className="text-sm text-gray-800 mb-2">{q.message}</div>
                    {q.response && (
                      <div className="bg-gray-50 rounded p-2 text-sm text-gray-700">
                        <span className="text-xs text-gray-500">Reply: </span>{q.response}
                      </div>
                    )}
                    {q.status === 'OPEN' && (
                      q.raisedToUserId === currentUserId ? (
                        <div className="mt-2 flex gap-2">
                          <input
                            className="flex-1 border rounded px-2 py-1 text-sm"
                            placeholder="Type a reply..."
                            value={resolveDrafts[q.id] || ''}
                            onChange={(e) => setResolveDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                          />
                          <button onClick={() => handleResolveQuery(q.id)} className="bg-blue-600 text-white px-3 py-1 rounded text-sm hover:bg-blue-700">Reply</button>
                        </div>
                      ) : (
                        // Only the person the query was raised to can resolve it
                        // (backend-enforced too) - showing the reply box to
                        // everyone else just invited a confusing permission
                        // error on submit, same bug the Manpower module's
                        // openQueriesForMe filter already avoids.
                        <div className="mt-2 text-xs text-gray-400">Waiting on {raisedToName} to reply</div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {/* Verify / Approve / Raise Query live down here, not at the top
            of the item list, so acting on a BOM means actually scrolling
            through its items, stages, and routing first - not just
            clicking the moment the page loads. */}
        {(bom.status === 'DRAFT' || bom.status === 'REJECTED') && (() => {
          const hasOpenQuery = bom.queries?.some((q) => q.status === 'OPEN');
          const needsRouting = bom.bomType === 'MASTER' && !routings.some((r) => r.finalProductId === bom.productId || r.finalProduct?.id === bom.productId);
          const submitBlockedReason = hasOpenQuery ? 'Resolve the open query first' : needsRouting ? 'Create the production routing first' : (!bom.items || bom.items.length === 0) ? 'Add at least one item first' : '';
          return (
            <div className="bg-white rounded-xl shadow-sm border-2 border-indigo-200 p-5 mt-6 flex items-center justify-between">
              <div className="text-sm text-gray-600">
                You&apos;ve reviewed the items{stages.length > 0 ? ', stages, and routing' : ''} above. Ready to submit for approval?
                {hasOpenQuery && <span className="ml-2 text-amber-600 font-medium">An open query must be resolved first.</span>}
              </div>
              <div className="flex gap-2">
                {elementVisible('page.bom.button.submitForApproval') && (
                  <button
                    onClick={handleSubmitForApproval}
                    disabled={!!submitBlockedReason || !!previewRole}
                    title={submitBlockedReason}
                    className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Submit for Approval
                  </button>
                )}
                {elementVisible('page.bom.button.raiseQuery') && (
                  <button onClick={() => { setShowQueryModal(true); setQueryError(''); }} disabled title="No approval chain yet - submit this BOM for approval first" className="bg-amber-500 text-white px-4 py-2 rounded-lg text-sm hover:bg-amber-600 disabled:opacity-50">Raise Query</button>
                )}
              </div>
            </div>
          );
        })()}
        {bom.status === 'PENDING_APPROVAL' && (
          <div className="bg-white rounded-xl shadow-sm border p-4 mt-6 flex items-center justify-between">
            <span className="text-sm text-gray-600">Spotted something that needs clarifying before you act? You can still raise a query while this is under review.</span>
            {elementVisible('page.bom.button.raiseQuery') && (
              <button onClick={() => { setShowQueryModal(true); setQueryError(''); }} disabled={!!previewRole} className="bg-amber-500 text-white px-4 py-2 rounded-lg text-sm hover:bg-amber-600 disabled:opacity-50">Raise Query</button>
            )}
          </div>
        )}
        {bom.status !== 'DRAFT' && bom.status !== 'OBSOLETE' && (
          <ApprovalTimeline documentType="BOM" documentId={id} queries={bom.queries} onDone={() => { fetchBom(); fetchChain(); }} onLoaded={setApprovalRequest} />
        )}
        {/* Created / Verified / Approved - auto-filled from login, never
            manually typed. Always shown at the bottom of the BOM so the
            full chain of accountability is visible at a glance. */}
        {approvalRequest && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5 mt-6">
            <h2 className="font-semibold text-gray-700 mb-4">Approval Chain</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="border rounded-lg p-3">
                <div className="text-xs text-gray-500 mb-1">Created By</div>
                <div className="text-sm font-medium text-gray-800">{getUserName(bom.createdBy)}</div>
                <div className="text-xs text-gray-400 mt-1">{bom.createdAt ? new Date(bom.createdAt).toLocaleString() : '—'}</div>
              </div>
              {approvalRequest.workflow?.steps?.map((step) => {
                const action = approvalRequest.actions?.find((a) => a.level === step.level);
                const isCurrent = approvalRequest.currentLevel === step.level && approvalRequest.status === 'PENDING';
                const borderClass = action?.action === 'APPROVED' ? 'border-green-200'
                  : action?.action === 'REJECTED' ? 'border-red-200'
                  : isCurrent ? 'border-yellow-300 bg-yellow-50' : '';
                return (
                  <div key={step.id || step.level} className={`border rounded-lg p-3 ${borderClass}`}>
                    <div className="text-xs text-gray-500 mb-1">{step.stepName}</div>
                    <div className={`text-sm font-medium ${action?.action === 'APPROVED' ? 'text-green-700' : action?.action === 'REJECTED' ? 'text-red-700' : 'text-gray-800'}`}>
                      {action ? getUserName(action.actionBy) : isCurrent ? 'Awaiting approval' : 'Pending'}
                    </div>
                    <div className="text-xs text-gray-400 mt-1">{action ? new Date(action.actionDate).toLocaleString() : '—'}</div>
                    {action?.action && <div className={`text-xs mt-1 font-semibold ${action.action === 'APPROVED' ? 'text-green-600' : 'text-red-600'}`}>{action.action}</div>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {showQueryModal && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
            <div className="bg-white rounded-xl shadow-lg w-full max-w-md">
              <div className="p-5 border-b">
                <h2 className="font-semibold text-gray-800">Raise a Query</h2>
                <p className="text-xs text-gray-500 mt-1">Ask the creator or anyone assigned as an approver anywhere in this chain.</p>
              </div>
              <div className="p-5 space-y-3">
                {queryError && <div className="bg-red-50 text-red-600 px-3 py-2 rounded text-sm">{queryError}</div>}
                <div>
                  <label className="block text-sm text-gray-600 mb-1">Ask</label>
                  <select className="w-full border rounded-lg px-3 py-2 text-sm" value={queryTargetId} onChange={(e) => setQueryTargetId(e.target.value)}>
                    <option value="">Select who to ask…</option>
                    {(() => {
                      const seen = new Set();
                      const candidates = [{ id: bom.createdBy, label: 'Creator' }];
                      // Every level of the live approval chain, not just the
                      // old fixed verifier/approver - an unassigned level
                      // (open to any approver) has no single person to ask.
                      for (const step of approvalRequest?.workflow?.steps || []) {
                        if (step.approverUserId && approvalRequest && step.level <= approvalRequest.currentLevel) candidates.push({ id: step.approverUserId, label: getUserRole(step.approverUserId) || step.stepName });
                      }
                      return candidates
                        .filter((c) => c.id && c.id !== currentUserId && !seen.has(c.id) && seen.add(c.id))
                        .map((c) => <option key={c.id} value={c.id}>{getUserName(c.id)} ({c.label})</option>);
                    })()}
                  </select>
                </div>
                <div>
                  <label className="block text-sm text-gray-600 mb-1">Question</label>
                  <textarea className="w-full border rounded-lg px-3 py-2 text-sm" rows={3} value={queryMessage} onChange={(e) => setQueryMessage(e.target.value)} />
                </div>
              </div>
              <div className="p-5 border-t flex justify-end gap-3">
                <button onClick={() => setShowQueryModal(false)} className="px-4 py-2 border rounded-lg text-sm text-gray-600 hover:bg-gray-50">Cancel</button>
                <button onClick={handleRaiseQuery} disabled={!queryTargetId || !queryMessage.trim()} className="px-4 py-2 bg-amber-500 text-white rounded-lg text-sm hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed">Raise Query</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
