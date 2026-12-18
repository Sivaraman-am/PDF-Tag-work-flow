import { useCallback, useEffect, useState } from 'react';
import pdfjsLib from './lib/pdfjs.js';
import { detectDocument } from './lib/detect.js';
import { extractSavedTags } from './lib/exportTagged.js';
import {
  clearCurrentSession,
  deleteHistoryItem,
  loadCurrentSession,
  loadHistory,
  saveCurrentSession,
  saveToHistory,
} from './lib/storage.js';
import LoginModal from './components/LoginModal.jsx';
import UploadScreen from './components/UploadScreen.jsx';
import TagTree from './components/TagTree.jsx';
import PageViewer from './components/PageViewer.jsx';
import TagEditor from './components/TagEditor.jsx';
import ExportPanel from './components/ExportPanel.jsx';

export default function App() {
  const [authUser, setAuthUser] = useState(() => localStorage.getItem('lazer_siva_user') || '');
  const [file, setFile] = useState(null);       // { bytes, name }
  const [pdf, setPdf] = useState(null);
  const [tags, setTags] = useState([]);
  const [sel, setSel] = useState(null);
  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1.2);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [showExport, setShowExport] = useState(false);
  const [mobileTab, setMobileTab] = useState('viewer');
  const [history, setHistory] = useState([]);

  const refreshHistory = useCallback(async () => {
    setHistory(await loadHistory());
  }, []);

  useEffect(() => {
    if (!authUser) return;
    let cancelled = false;
    (async () => {
      await refreshHistory();
      const saved = await loadCurrentSession();
      if (cancelled || !saved || !saved.bytes) return;
      try {
        setBusy('Restoring last session…');
        const bytes = saved.bytes instanceof Uint8Array ? saved.bytes : new Uint8Array(saved.bytes);
        const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
        if (cancelled) return;
        setFile({ bytes, name: saved.name });
        setPdf(doc);
        setTags(saved.tags || []);
        setSel(saved.sel ?? saved.tags?.[0]?.id ?? null);
        setPage(saved.page || 1);
      } catch (e) {
        console.warn('Could not restore session:', e);
      } finally {
        if (!cancelled) setBusy('');
      }
    })();
    return () => { cancelled = true; };
  }, [authUser, refreshHistory]);

  useEffect(() => {
    if (!authUser || !file || !pdf) return;
    const t = setTimeout(() => {
      saveCurrentSession({ name: file.name, bytes: file.bytes, tags, page, sel });
      saveToHistory({ name: file.name, bytes: file.bytes, tags }).then(refreshHistory);
    }, 400);
    return () => clearTimeout(t);
  }, [authUser, file, pdf, tags, page, sel, refreshHistory]);

  const open = async (f) => {
    setError('');
    try {
      setBusy('Reading PDF…');
      const bytes = new Uint8Array(await f.arrayBuffer());
      const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      setBusy('Checking existing tags…');
      const embedded = await extractSavedTags(bytes);
      const found = embedded || await detectDocument(doc, (p, n) => setBusy(`Detecting tags… page ${p} of ${n}`));
      setFile({ bytes, name: f.name });
      setPdf(doc); setTags(found); setSel(found[0]?.id ?? null); setPage(1);
    } catch (e) {
      console.error(e);
      setError('This file could not be read as a PDF. ' + (e.message || ''));
    } finally { setBusy(''); }
  };

  const openFromHistory = async (item) => {
    setError('');
    try {
      setBusy(`Opening ${item.name}…`);
      const bytes = item.bytes instanceof Uint8Array ? item.bytes : new Uint8Array(item.bytes);
      const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      setFile({ bytes, name: item.name });
      setPdf(doc);
      setTags(item.tags || []);
      setSel(item.tags?.[0]?.id ?? null);
      setPage(1);
    } catch (e) {
      console.error(e);
      setError('Could not open history file. ' + (e.message || ''));
    } finally { setBusy(''); }
  };

  const removeHistory = async (id) => {
    await deleteHistoryItem(id);
    await refreshHistory();
  };

  const handleLogin = (u) => {
    localStorage.setItem('lazer_siva_user', u);
    setAuthUser(u);
  };

  const handleLogout = () => {
    localStorage.removeItem('lazer_siva_user');
    setAuthUser('');
  };

  const patch = (id, p) => setTags((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t)));

  const select = useCallback((id) => {
    setSel(id);
    const t = tags.find((x) => x.id === id);
    if (t) setPage(t.page);
  }, [tags]);

  const nextPending = useCallback((fromId, list = tags) => {
    const i = list.findIndex((t) => t.id === fromId);
    const n = [...list.slice(i + 1), ...list.slice(0, i + 1)].find((t) => t.status === 'pending' && t.id !== fromId);
    if (n) select(n.id);
  }, [tags, select]);

  const mark = (status) => {
    if (sel == null) return;
    patch(sel, { status });
    nextPending(sel, tags.map((t) => (t.id === sel ? { ...t, status } : t)));
  };

  const mergeNext = () => {
    const i = tags.findIndex((t) => t.id === sel);
    const a = tags[i], b = tags[i + 1];
    if (!a || !b || a.page !== b.page) return;
    const merged = { ...a, text: a.text + (a.tag === 'P' ? ' ' : '\n') + b.text, lines: [...a.lines, ...b.lines],
      x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), status: 'pending' };
    setTags(tags.filter((t) => t.id !== b.id).map((t) => (t.id === a.id ? merged : t)));
  };

  const splitTag = (splitIndex) => {
    const t = tags.find((x) => x.id === sel);
    if (!t || !t.lines || t.lines.length < 2) return;
    const idx = Math.max(1, Math.min(splitIndex, t.lines.length - 1));
    const build = (lines, id) => ({
      ...t,
      id,
      lines,
      text: lines.map((l) => l.text).join(t.tag === 'P' ? ' ' : '\n'),
      x0: Math.min(...lines.map((l) => l.x0)),
      x1: Math.max(...lines.map((l) => l.x1)),
      y0: Math.min(...lines.map((l) => l.y0)),
      y1: Math.max(...lines.map((l) => l.y1)),
      last: lines[lines.length - 1].y,
      status: 'pending',
    });
    const nextId = Math.max(0, ...tags.map((x) => x.id)) + 1;
    const first = build(t.lines.slice(0, idx), t.id);
    const second = build(t.lines.slice(idx), nextId);
    setTags((ts) => ts.flatMap((x) => (x.id === t.id ? [first, second] : [x])));
  };

  const acceptAll = () => setTags((ts) => ts.map((t) => (t.status === 'pending' ? { ...t, status: 'accepted' } : t)));
  const reset = () => { clearCurrentSession(); setFile(null); setPdf(null); setTags([]); setSel(null); setShowExport(false); };

  const deleteTag = () => {
    if (sel == null) return;
    const idx = tags.findIndex((t) => t.id === sel);
    const remaining = tags.filter((t) => t.id !== sel);
    setTags(remaining);
    const next = remaining[idx] || remaining[idx - 1] || null;
    setSel(next ? next.id : null);
  };

  const clearPageTags = () => {
    const remaining = tags.filter((t) => t.page !== page);
    setTags(remaining);
    setSel(remaining[0]?.id ?? null);
  };

  const addFigureTag = async () => {
    let w = 595, h = 842;
    try {
      const pg = await pdf.getPage(page);
      const vp = pg.getViewport({ scale: 1 });
      w = vp.width;
      h = vp.height;
    } catch {}
    const nextId = Math.max(0, ...tags.map((t) => t.id)) + 1;
    const newTag = {
      id: nextId,
      page,
      tag: 'Figure',
      text: '',
      alt: '',
      x0: Math.round(w * 0.08),
      y0: Math.round(h * 0.08),
      x1: Math.round(w * 0.92),
      y1: Math.round(h * 0.92),
      status: 'pending',
    };
    setTags((ts) => [...ts, newTag]);
    setSel(nextId);
  };

  useEffect(() => {
    if (!pdf) return;
    const onKey = (e) => {
      if (['TEXTAREA', 'SELECT', 'INPUT'].includes(e.target.tagName)) return;
      const i = tags.findIndex((t) => t.id === sel);
      if (e.key === 'a' || e.key === 'A') mark('accepted');
      else if (e.key === 's' || e.key === 'S') mark('skipped');
      else if (e.key === 'ArrowDown' && tags[i + 1]) { e.preventDefault(); select(tags[i + 1].id); }
      else if (e.key === 'ArrowUp' && tags[i - 1]) { e.preventDefault(); select(tags[i - 1].id); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!authUser) return <LoginModal onSuccess={handleLogin} />;
  if (!pdf) {
    return (
      <UploadScreen
        onFile={open}
        busy={busy}
        error={error}
        history={history}
        onOpenHistory={openFromHistory}
        onDeleteHistory={removeHistory}
        user={authUser}
        onLogout={handleLogout}
      />
    );
  }

  const done = tags.filter((t) => t.status !== 'pending').length;
  const current = tags.find((t) => t.id === sel);

  return (
    <div className="app">
      <header>
        <div className="brand-head">
          <img src="/logo.jpg" alt="Lazer SIVA" className="brand-icon" />
          <h1>Lazer SIVA — PDF Tag Editor</h1>
        </div>
        <span className="mut file">{file.name}</span>
        <button onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="Previous page">‹</button>
        <span>Page {page} / {pdf.numPages}</span>
        <button onClick={() => setPage((p) => Math.min(pdf.numPages, p + 1))} aria-label="Next page">›</button>
        <button onClick={() => setScale((s) => Math.max(0.6, s - 0.2))} aria-label="Zoom out">−</button>
        <span className="mut">{Math.round((scale / 1.2) * 100)}%</span>
        <button onClick={() => setScale((s) => Math.min(3, s + 0.2))} aria-label="Zoom in">+</button>
        <span className="sp" />
        <span className="mut">{done} of {tags.length} reviewed</span>
        <button onClick={acceptAll}>Accept all remaining</button>
        <button className="primary" onClick={() => setShowExport(true)}>Export…</button>
        <button onClick={reset}>New file</button>
        <button onClick={handleLogout} title={`Signed in as ${authUser}`}>Sign out</button>
      </header>
      <div className="bar"><i style={{ width: `${tags.length ? (done / tags.length) * 100 : 0}%` }} /></div>
      <nav className="mobile-tabs" aria-label="Workspace panels">
        <button className={mobileTab === 'tree' ? 'active' : ''} onClick={() => setMobileTab('tree')}>Tags ({tags.length})</button>
        <button className={mobileTab === 'viewer' ? 'active' : ''} onClick={() => setMobileTab('viewer')}>Page</button>
        <button className={mobileTab === 'editor' ? 'active' : ''} onClick={() => setMobileTab('editor')}>Edit</button>
      </nav>
      <main data-mobile-tab={mobileTab}>
        <TagTree tags={tags} sel={sel} onSelect={select} />
        <PageViewer pdf={pdf} page={page} scale={scale} tags={tags.filter((t) => t.page === page)} sel={sel} onSelect={select} onPatch={patch} />
        <TagEditor tag={current} index={tags.findIndex((t) => t.id === sel)} total={tags.length} page={page}
          onPatch={(p) => patch(sel, p)} onAccept={() => mark('accepted')} onSkip={() => mark('skipped')}
          onNext={() => nextPending(sel)} onMerge={mergeNext} onSplit={splitTag}
          onDelete={deleteTag} onClearPage={clearPageTags} onAddFigure={addFigureTag} />
      </main>
      {showExport && <ExportPanel file={file} tags={tags} onClose={() => setShowExport(false)} />}
    </div>
  );
}
