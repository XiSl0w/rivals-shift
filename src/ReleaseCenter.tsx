import releases from './releases.json';
import { useEffect, useRef, useState } from 'react';
import { Activity, Gamepad2, ArrowUpRight, ChevronDown, FolderOpen, GripVertical, History, LockKeyhole, Megaphone, Palette, X } from 'lucide-react';
import { version } from '../package.json';
import './release-center.css';

export const appVersion = version;
const [latest, ...history] = releases;
const icons: Record<string, typeof History> = { Activity, Gamepad2, FolderOpen, GripVertical, Palette, LockKeyhole };
const readKey = 'rival-shift.last-read-release';

export function ReleaseSummary({ onOpen }: { onOpen: () => void }) {
  return <div className="integration-block release-summary">
    <div className="integration-heading"><History size={16} /><div><b>What’s new in {latest.version}</b><span>{latest.teaser}</span></div></div>
    <button className="secondary-button compact" onClick={onOpen}>Changelog <ArrowUpRight size={14} /></button>
  </div>;
}

export function useReleaseCenter() {
  const [unread, setUnread] = useState(() => {
    try { return localStorage.getItem(readKey) !== latest.version; } catch { return false; }
  });
  const [open, setOpen] = useState(false);
  function show() {
    setOpen(true);
    setUnread(false);
    try { localStorage.setItem(readKey, latest.version); } catch { /* Private browsing */ }
  }
  return { unread, open, show, close: () => setOpen(false) };
}

export function ReleaseCenter({ state, blocked }: { state: ReturnType<typeof useReleaseCenter>; blocked: boolean }) {
  const { open, unread, show, close } = state;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    node.showModal();
    return () => node.close();
  }, [open]);
  useEffect(() => { if (blocked) close(); }, [blocked]);
  return <>
    <button className="release-trigger" title="What’s new" aria-label="What’s new" aria-haspopup="dialog" onClick={show}>
      <Megaphone size={15} />{unread && <><strong>New</strong><i /></>}
    </button>
    {open && <dialog ref={dialog} className="release-dialog" aria-labelledby="release-heading" onCancel={close}
      onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <article>
        <header><span><Megaphone size={15} /> What’s new · v{latest.version}</span>
          <button aria-label="Close changelog" onClick={close}><X size={17} /></button>
        </header>
        <h2 id="release-heading">{latest.title}</h2>
        {latest.changes?.map(({ icon, title, text }) => {
          const Icon = icons[icon] ?? History;
          return <section key={title}>
          <span><Icon size={17} /></span><div><h3>{title}</h3><p>{text}</p></div>
        </section>; })}
        <h4>Previous releases</h4>
        {history.map(item => <details key={item.version}><summary>
          <b>v{item.version}</b>{item.title}<ChevronDown size={15} />
        </summary><p>{item.teaser}</p>{item.changes?.map(change => <p key={change.title}><b>{change.title}</b> {change.text}</p>)}</details>)}
      </article>
    </dialog>}
  </>;
}
