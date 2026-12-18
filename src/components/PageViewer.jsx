import { useEffect, useRef, useState } from 'react';

export default function PageViewer({ pdf, page, scale, tags, sel, onSelect, onPatch }) {
  const cv = useRef();
  const [view, setView] = useState([0, 0, 612, 792]);

  useEffect(() => {
    let task, dead = false;
    (async () => {
      const pg = await pdf.getPage(page);
      if (dead) return;
      const vp = pg.getViewport({ scale }), c = cv.current;
      c.width = vp.width; c.height = vp.height;
      setView(pg.view);
      task = pg.render({ canvasContext: c.getContext('2d'), viewport: vp });
      try { await task.promise; } catch { /* cancelled */ }
    })();
    return () => { dead = true; task?.cancel(); };
  }, [pdf, page, scale]);

  const startDrag = (e, t, mode) => {
    if (t.tag !== 'Figure' || t.id !== sel || !onPatch) return;
    e.stopPropagation();
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    const { x0, x1, y0, y1 } = t;
    const onMove = (ev) => {
      const dx = (ev.clientX - sx) / scale, dy = -(ev.clientY - sy) / scale;
      if (mode === 'move') onPatch(t.id, { x0: x0 + dx, x1: x1 + dx, y0: y0 + dy, y1: y1 + dy, status: 'pending' });
      else onPatch(t.id, { x1: Math.max(x0 + 8, x1 + dx), y0: Math.min(y1 - 8, y0 + dy), status: 'pending' });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const w = (view[2] - view[0]) * scale, h = (view[3] - view[1]) * scale;
  return (
    <div className="viewer">
      <div className="pagewrap" style={{ width: w, height: h }}>
        <canvas ref={cv} />
        <div className="ov">
          {tags.map((t) => (
            <div key={t.id} className={`bx ${t.status}${t.id === sel ? ' sel' : ''}${t.tag === 'Figure' && t.id === sel ? ' fig-sel' : ''}`}
              onClick={() => onSelect(t.id)} onPointerDown={(e) => startDrag(e, t, 'move')} title={t.tag}
              style={{ left: (t.x0 - view[0]) * scale - 2, top: (view[3] - t.y1) * scale, width: (t.x1 - t.x0) * scale + 4, height: (t.y1 - t.y0) * scale }}>
              {t.id === sel && <span className="chip">{t.tag}</span>}
              {t.id === sel && t.tag === 'Figure' && <span className="handle" onPointerDown={(e) => startDrag(e, t, 'resize')} title="Drag to resize" />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
