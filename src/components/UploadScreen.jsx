import { useRef, useState } from 'react';

export default function UploadScreen({ onFile, busy, error, history = [], onOpenHistory, onDeleteHistory, user, onLogout }) {
  const input = useRef();
  const [over, setOver] = useState(false);
  const pick = (f) => { if (f) onFile(f); };

  return (
    <div className="upload">
      <div className="upload-brand">
        <img src="/logo.jpg" alt="Lazer SIVA" className="brand-logo" />
        <div className="sp">
          <h1>Lazer SIVA — PDF Tag Editor</h1>
          {user && <span className="mut small">Signed in as <b>{user}</b></span>}
        </div>
        {onLogout && <button onClick={onLogout} className="small">Sign out</button>}
      </div>
      <p className="mut">Upload a born-digital PDF. Headings, paragraphs, lists, tables, images and likely Table of Contents entries are detected automatically. TOC entries can be reviewed individually as TOCI tags; detected page links can be associated with TOCI using OBJR.
        You review and fix the tags, then export an accessible tagged PDF. Everything runs in your browser; the file is never uploaded.</p>
      <div className={'drop' + (over ? ' over' : '')}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}>
        <input ref={input} type="file" accept="application/pdf" hidden onChange={(e) => pick(e.target.files[0])} />
        {busy ? <p role="status">{busy}</p> : (
          <>
            <p>Drop a PDF here</p>
            <button className="primary" onClick={() => input.current.click()}>Choose PDF</button>
          </>
        )}
      </div>
      {error && <p className="err" role="alert">{error}</p>}

      {history.length > 0 && (
        <div className="history-box">
          <h3>Recent Local History</h3>
          <div className="history-list">
            {history.map((item) => (
              <div key={item.id} className="history-item">
                <div className="history-info" onClick={() => onOpenHistory(item)}>
                  <b>{item.name}</b>
                  <span className="mut small">
                    {item.doneCount}/{item.tagCount} reviewed · {new Date(item.updatedAt).toLocaleString()}
                  </span>
                </div>
                <div className="history-actions">
                  <button className="primary small" onClick={() => onOpenHistory(item)}>Open</button>
                  <button className="danger small" onClick={() => onDeleteHistory(item.id)} aria-label={`Remove ${item.name} from history`}>✕</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
