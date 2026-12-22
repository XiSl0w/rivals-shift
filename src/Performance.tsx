import { Activity, ChevronDown, Gamepad2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { RivalShiftApi } from './types';

export function useWindowVisibility() {
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const update = () => {
      document.documentElement.toggleAttribute('data-background', document.hidden);
      setVisible(!document.hidden);
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

type Reader = NonNullable<RivalShiftApi['performanceMetrics']>;

function Diagnostics({ read }: { read: Reader }) {
  const [sample, setSample] = useState<Awaited<ReturnType<Reader>>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    const poll = async (warmup = false) => {
      try {
        const next = await read();
        if (stopped) return;
        if (!warmup) setSample(next);
        setFailed(false);
      } catch { if (!stopped) setFailed(true); }
      if (!stopped) timer = window.setTimeout(poll, 2_000);
    };
    void poll(true);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [read]);
  if (failed) return <p>Could not read app usage. Retrying…</p>;
  if (!sample) return <p>Measuring Rival Shift…</p>;
  return <>
    <dl>
      <div><dt>CPU</dt><dd>{sample.cpu.toFixed(1)}%</dd></div>
      <div><dt>Memory</dt><dd>{Math.round(sample.memoryMiB)} MiB</dd></div>
      <div><dt>Processes</dt><dd>{sample.processes}</dd></div>
    </dl>
    <p>Rival Shift only · Updates every 2 seconds while visible. Memory totals can include shared pages more than once.</p>
  </>;
}

export function Performance({ enabled, running, visible, read, onChange }: {
  enabled: boolean; running: boolean; visible: boolean; read?: Reader; onChange: (enabled: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  return <section className="integration-block performance">
    <div className="integration-heading"><Gamepad2 size={16} /><div><b>Performance</b>
      <span>{!enabled ? 'Gaming Mode is off' : running ? 'Gaming Mode active' : 'Gaming Mode will start with Marvel Rivals'}</span>
    </div><i className={enabled && running ? 'ok' : ''} /></div>
    <label className="toggle-row integration-toggle"><div><b>Automatic Gaming Mode</b>
      <span>Pause automatic profile and favorite refreshes during play. Discord and live searches stay available.</span></div>
      <input type="checkbox" checked={enabled} onChange={event => onChange(event.target.checked)} /><i />
    </label>
    {read && <div className="app-usage">
      <button className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Activity size={14} /> App diagnostics <ChevronDown size={14} />
      </button>
      {open && visible && <Diagnostics read={read} />}
    </div>}
  </section>;
}
