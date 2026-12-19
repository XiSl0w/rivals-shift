import { useEffect, useRef, useState } from 'react';
import { ZoomIn } from 'lucide-react';
import { demoApi } from './demo';

const api = window.rivalShift ?? demoApi;
const storageKey = 'rival-shift-zoom';
const min = 75;
const max = 150;
const step = 5;

function currentZoom() {
  return Math.round(api.getZoomFactor() * 100);
}

function applyZoom(value: number) {
  const percent = Math.max(min, Math.min(max, Math.round(value / step) * step));
  api.setZoomFactor(percent / 100);
  localStorage.setItem(storageKey, String(percent));
  window.dispatchEvent(new Event('rival-shift-zoom-changed'));
}

export function initializeZoom() {
  const saved = Number(localStorage.getItem(storageKey));
  applyZoom(saved >= min && saved <= max ? saved : currentZoom());
  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || !event.ctrlKey || event.altKey || event.metaKey) return;
    let next: number;
    switch (event.key) {
      case '+':
      case '=': next = currentZoom() + step; break;
      case '-':
      case '_': next = currentZoom() - step; break;
      case '0': next = 100; break;
      default: return;
    }
    event.preventDefault();
    applyZoom(next);
  });
}

export function ZoomControl() {
  const slider = useRef<HTMLInputElement>(null);
  const [percent, setPercent] = useState(currentZoom);
  useEffect(() => {
    const input = slider.current!;
    const sync = () => setPercent(currentZoom());
    // Native change fires on release, so scaling the window won't move the thumb mid-drag.
    const commit = () => applyZoom(input.valueAsNumber);
    input.addEventListener('change', commit);
    window.addEventListener('rival-shift-zoom-changed', sync);
    return () => {
      input.removeEventListener('change', commit);
      window.removeEventListener('rival-shift-zoom-changed', sync);
    };
  }, []);

  return <section className="integration-block zoom-settings">
    <div className="integration-heading">
      <ZoomIn size={16} />
      <div><b><label htmlFor="app-zoom">App zoom</label></b>
        <span>Ctrl + Plus or Minus to zoom · Ctrl + 0 to reset</span>
      </div>
      <output htmlFor="app-zoom">{percent}%</output>
      <button type="button" className="secondary-button compact" onClick={() => applyZoom(100)}>Reset</button>
    </div>
    <input ref={slider} id="app-zoom" type="range" min={min} max={max} step={step}
      value={percent} aria-valuetext={percent + '%'} onChange={(event) => setPercent(event.currentTarget.valueAsNumber)} />
  </section>;
}
