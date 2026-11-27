import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

async function api(path, options) {
  const response = await fetch('/api' + path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

const active = doc => doc.status === 'queued' || doc.status === 'extracting';
const label = field => field.replaceAll('_', ' ');
const format = value => value == null ? 'No extracted value' : String(value);

function App() {
  const [docs, setDocs] = useState([]);
  const [id, setId] = useState(() => new URLSearchParams(location.search).get('document'));
  const [version, setVersion] = useState(null);
  const [detail, setDetail] = useState(null);
  const [progress, setProgress] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = docs.find(doc => doc.id === id);
  useEffect(() => {
    const url = new URL(location.href);
    if (id) url.searchParams.set('document', id);
    else url.searchParams.delete('document');
    history.replaceState(null, '', url);
  }, [id]);
  const refresh = useCallback(async () => {
    const list = await api('/documents');
    const counts = await Promise.all(list.map(async doc => [doc.id, await api(`/documents/${doc.id}/progress`)]));
    const document = id ? await api(`/documents/${id}${version ? '/versions/' + version : ''}`) : null;
    setDocs(list);
    setProgress(Object.fromEntries(counts));
    setDetail(document);
  }, [id, version]);
  useEffect(() => { refresh().catch(error => setError(error.message)); }, [refresh]);
  const processing = docs.some(active);
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => refresh().catch(error => setError(error.message)), 2000);
    return () => clearInterval(timer);
  }, [processing, refresh]);

  async function action(run) {
    setBusy(true);
    setError('');
    try { await run(); await refresh(); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  function upload(event, revision = false) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form);
    action(async () => {
      const doc = await api(revision ? `/documents/${id}/versions` : '/documents', { method: 'POST', body });
      form.reset();
      setVersion(null);
      setId(doc.id);
    });
  }

  function review(value, decision, form) {
    const body = decision === 'approved' ? { decision }
      : { decision, correctedValue: form.get('correctedValue'), note: form.get('note') || undefined };
    action(() => api(`/values/${value.id}/review`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }));
  }

  const shown = detail?.id === id && (version === null || detail.version === version) ? detail : null;
  return <main>
    <header><h1>Document review</h1><button onClick={() => action(async () => {})} disabled={busy}>Refresh</button></header>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="layout">
      <aside>
        <h2>Documents</h2>
        {docs.map(doc => <button className="document" aria-pressed={doc.id === id} key={doc.id} onClick={() => { setId(doc.id); setVersion(null); }}>
          <strong>{doc.title}</strong><span>v{doc.version} · {doc.status} · {progress[doc.id]?.pending ?? 0} pending</span>
          {doc.status === 'extracted' && <span>{progress[doc.id]?.approved} approved · {progress[doc.id]?.corrected} corrected · {progress[doc.id]?.carriedOver} carried over</span>}
        </button>)}
        <form className="upload" onSubmit={event => upload(event)}>
          <h2>Upload PDF</h2>
          <label>Document type<select name="type"><option value="invoice">Invoice</option><option value="lease">Lease</option><option value="market_report">Market report</option></select></label>
          <label>PDF file<input name="file" type="file" accept="application/pdf,.pdf" required /></label>
          <button disabled={busy}>Upload</button>
        </form>
      </aside>
      <section aria-label="Document details">
        {!shown && <p>{id ? 'Loading document…' : 'Select a document to review its fields.'}</p>}
        {shown && <>
          <h2>{shown.title}</h2>
          <p role="status">Version {shown.version} · {shown.status}</p>
          {selected && <label>View version <select value={version ?? ''} onChange={event => setVersion(Number(event.target.value) || null)}>
            <option value="">Current (v{selected.version})</option>
            {Array.from({length: selected.version - 1}, (_, index) => <option key={index + 1} value={index + 1}>v{index + 1}</option>)}
          </select></label>}
          {!version && !active(shown) && <form className="upload" onSubmit={event => upload(event, true)}>
            <label>Revised PDF<input name="file" type="file" accept="application/pdf,.pdf" required /></label><button disabled={busy}>Upload revision</button>
          </form>}
          {shown.error && <p className="error">{shown.error}</p>}
          {!version && shown.status === 'failed' && <button disabled={busy} onClick={() => action(() => api(`/documents/${id}/retry`, {method:'POST'}))}>Retry extraction</button>}
          {[...shown.values].sort((a,b) => Number(Boolean(a.review)) - Number(Boolean(b.review))).map(value => <article key={value.id}>
            <div className="field-title"><h3>{label(value.field)}</h3><span className="status">{value.review?.carriedFrom ? 'Carried over' : value.review?.decision ?? 'Pending'}</span></div>
            <div className="evidence"><div><strong>{format(value.value)}</strong>{value.gapReason && <p>{value.gapReason}</p>}</div>
              {value.evidence && <blockquote>{value.evidence}</blockquote>}</div>
            {value.review?.decision === 'corrected' && <p>Corrected to {format(value.review.correctedValue)}{value.review.note && ` · ${value.review.note}`}</p>}
            {value.previous && !value.review?.carriedFrom && <div className="previous">
              <strong>Previous version</strong><p>{format(value.previous.value)} · {value.previous.review?.decision ?? 'pending'}</p>
              {value.previous.review?.decision === 'corrected' && <p>Corrected to {format(value.previous.review.correctedValue)}{value.previous.review.note && ` · ${value.previous.review.note}`}</p>}
              {value.previous.evidence && <blockquote>{value.previous.evidence}</blockquote>}
            </div>}
            {!value.review && !version && <>
              {value.value != null && <button disabled={busy} onClick={() => review(value, 'approved')}>Approve</button>}
              <details><summary>Correct value</summary><form onSubmit={event => { event.preventDefault(); review(value, 'corrected', new FormData(event.currentTarget)); }}>
                <label>Corrected value<input name="correctedValue" required /></label>
                <label>Note<input name="note" /></label>
                <button disabled={busy}>Save correction</button>
              </form></details>
            </>}
          </article>)}
        </>}
      </section>
    </div>
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
