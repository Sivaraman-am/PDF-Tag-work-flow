import { useState } from 'react';
import { exportTaggedPdf, tagsToJson, tagsToCsv, downloadBlob } from '../lib/exportTagged.js';

export default function ExportPanel({ file, tags, onClose }) {
  const base = file.name.replace(/\.pdf$/i, '');
  const [lang, setLang] = useState('en-US');
  const [title, setTitle] = useState(base);
  const [onlyAccepted, setOnlyAccepted] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = tags.filter((t) => t.status === 'pending').length;

  const pdf = async () => {
    setBusy(true); setMsg('Building tagged PDF…');
    try {
      const { bytes, stats } = await exportTaggedPdf(file.bytes, tags, { lang, title, onlyAccepted });
      const cleanTitle = title.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\.pdf$/i, '');
      const outName = cleanTitle && cleanTitle !== base ? `${cleanTitle}.pdf` : `${base}-tagged.pdf`;
      downloadBlob(bytes, outName, 'application/pdf');
      setMsg(`Done: ${stats.tags} tags, ${stats.contentLinks} content links, ${stats.artifacts} artifacts.`);
    } catch (e) { console.error(e); setMsg('Export failed: ' + (e.message || e)); }
    setBusy(false);
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Export">
      <div className="card">
        <h2>Export</h2>
        <label htmlFor="ttl">Document title</label>
        <input id="ttl" value={title} onChange={(e) => setTitle(e.target.value)} />
        <p className="mut small" style={{ marginTop: 4 }}>Sets the PDF metadata title for screen readers &amp; PDF viewers (and the download filename when changed).</p>
        <label htmlFor="lng">Language (BCP 47)</label>
        <input id="lng" value={lang} onChange={(e) => setLang(e.target.value)} />
        <label className="check"><input type="checkbox" checked={onlyAccepted} onChange={(e) => setOnlyAccepted(e.target.checked)} />
          Only export accepted tags (pending ones become artifacts)</label>
        {pending > 0 && <p className="mut small">{pending} tags are still pending. They are exported as detected unless the box above is ticked.</p>}
        <div className="btns">
          <button className="primary" disabled={busy} onClick={pdf}>Download tagged PDF</button>
          <button onClick={() => downloadBlob(tagsToJson(tags), `${base}-tags.json`, 'application/json')}>Tags (JSON)</button>
          <button onClick={() => downloadBlob(tagsToCsv(tags), `${base}-tags.csv`, 'text/csv')}>Tags (CSV)</button>
        </div>
        {msg && <p role="status">{msg}</p>}
        <div className="btns"><button onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}
