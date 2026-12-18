import { useEffect, useState } from 'react';
import { TAG_TYPES } from '../lib/detect.js';

export default function TagEditor({ tag, index, total, page, onPatch, onAccept, onSkip, onNext, onMerge, onSplit, onDelete, onClearPage, onAddFigure }) {
  const [splitAt, setSplitAt] = useState(1);

  useEffect(() => {
    if (!tag?.lines || tag.lines.length < 2) { setSplitAt(1); return; }
    let best = 1, maxGap = -1;
    for (let i = 1; i < tag.lines.length; i++) {
      const gap = tag.lines[i - 1].y - tag.lines[i].y;
      if (gap > maxGap) { maxGap = gap; best = i; }
    }
    setSplitAt(best);
  }, [tag?.id, tag?.lines?.length]);

  if (!tag) {
    return (
      <aside className="editor">
        <p className="mut">Select a tag to edit it.</p>
        <div className="btns">
          <button className="primary" onClick={onAddFigure}>+ Add Figure Frame (Page {page})</button>
          <button className="danger" onClick={onClearPage}>Clear Page {page} Tags</button>
        </div>
      </aside>
    );
  }

  const num = (key, val) => {
    const n = parseFloat(val);
    if (!Number.isNaN(n)) onPatch({ [key]: n, status: 'pending' });
  };

  return (
    <aside className="editor">
      <b>Tag {index + 1} of {total}</b> <span className="mut">· page {tag.page} · {tag.status}</span>

      <label htmlFor="type">Tag type</label>
      <select id="type" value={tag.tag} onChange={(e) => onPatch({ tag: e.target.value, status: 'pending' })}>
        {TAG_TYPES.map((t) => <option key={t}>{t}</option>)}
      </select>
      {tag.tag === 'TOCI' && <p className="mut small">This entry is exported as an individual TOCI item. All TOCI entries are grouped under one TOC parent. Detected PDF link annotations overlapping this entry are attached as OBJR objects.</p>}

      {tag.tag === 'Figure' ? (
        <>
          <label htmlFor="alt">Alternative text</label>
          <textarea id="alt" value={tag.alt || ''} onChange={(e) => onPatch({ alt: e.target.value })}
            placeholder="Describe the image for screen-reader users" />
          <label>Figure bounds (pt)</label>
          <div className="bounds">
            <label className="small mut">Left<input type="number" step="1" value={Math.round(tag.x0 * 10) / 10} onChange={(e) => num('x0', e.target.value)} /></label>
            <label className="small mut">Bottom<input type="number" step="1" value={Math.round(tag.y0 * 10) / 10} onChange={(e) => num('y0', e.target.value)} /></label>
            <label className="small mut">Right<input type="number" step="1" value={Math.round(tag.x1 * 10) / 10} onChange={(e) => num('x1', e.target.value)} /></label>
            <label className="small mut">Top<input type="number" step="1" value={Math.round(tag.y1 * 10) / 10} onChange={(e) => num('y1', e.target.value)} /></label>
          </div>
          <p className="mut small">Drag the figure box or its corner handle on the page to adjust bounds.</p>
        </>
      ) : (
        <>
          <label htmlFor="txt">Detected text</label>
          <textarea id="txt" value={tag.text} readOnly />
          <p className="mut small">Text comes from the PDF itself; changing the tag type changes how it is read.</p>
        </>
      )}

      {tag.tag === 'Table' && (
        <label className="check"><input type="checkbox" checked={tag.header !== false} onChange={(e) => onPatch({ header: e.target.checked })} />
          First row is a header</label>
      )}

      {tag.tag !== 'Figure' && tag.lines?.length > 1 && (
        <div className="split-box">
          <label htmlFor="split-line">Split merged {tag.tag === 'P' ? 'paragraph' : 'tag'} before line</label>
          <div className="split-row">
            <select id="split-line" value={splitAt} onChange={(e) => setSplitAt(Number(e.target.value))}>
              {tag.lines.slice(1).map((l, i) => (
                <option key={i + 1} value={i + 1}>Line {i + 2}: {l.text.slice(0, 32)}{l.text.length > 32 ? '…' : ''}</option>
              ))}
            </select>
            <button onClick={() => onSplit(splitAt)} title="Split into two separate tags at this line">Split</button>
          </div>
        </div>
      )}

      <div className="btns">
        <button className="ok" onClick={onAccept}>✓ Accept (A)</button>
        <button className="sk" onClick={onSkip}>✕ Skip (S)</button>
        <button onClick={onNext}>Next pending</button>
        <button onClick={onMerge} title="Join this tag with the one after it on the same page">Merge with next</button>
        <button className="danger" onClick={onDelete} title="Remove this tag">Delete tag</button>
        <button className="primary" onClick={onAddFigure} title="Add a new Figure frame on this page">+ Add Figure</button>
        <button className="danger" onClick={onClearPage} title="Remove all tags on the current page">Clear page tags</button>
      </div>
      <p className="mut small">Skipped tags and tags typed as Artifact are hidden from screen readers. Arrow keys move between tags.</p>
    </aside>
  );
}
