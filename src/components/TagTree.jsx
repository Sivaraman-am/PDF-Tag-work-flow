import { useEffect, useRef } from 'react';

export default function TagTree({ tags, sel, onSelect }) {
  const selRef = useRef();
  useEffect(() => { selRef.current?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  if (!tags.length) return <aside className="tree"><p className="pad mut">No text or images found. This PDF may be scanned and need OCR first.</p></aside>;
  let last = 0;
  return (
    <aside className="tree">
      {tags.map((t) => {
        const head = t.page !== last ? <div className="pg" key={'p' + t.page}>Page {t.page}</div> : null;
        last = t.page;
        return [head,
          <div key={t.id} ref={t.id === sel ? selRef : null} className={'row' + (t.id === sel ? ' sel' : '')} onClick={() => onSelect(t.id)}>
            <span className="tg">{t.tag}</span>
            <span className="tx">{t.tag === 'Figure' ? (t.alt || 'Image (no alt text)') : t.text.split('\n')[0]}</span>
            <span className={'st ' + t.status} title={t.status} />
          </div>];
      })}
    </aside>
  );
}
