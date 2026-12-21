import { useLayoutEffect, useState } from 'react';
import { LayoutGrid, RotateCcw } from 'lucide-react';

import { currentAccent, currentDensity, hex, setAccent, setDensity, sizes } from './appearance-settings';

export function useAppearance() {
  useLayoutEffect(() => {
    setDensity(currentDensity());
    setAccent(currentAccent());
  }, []);
}

export function AppearanceControls({ preset }: { preset: string }) {
  const [size, changeSize] = useState(currentDensity);
  const [color, changeColor] = useState(() => currentAccent() || preset);
  const [draft, setDraft] = useState(color);
  function update(next: string) {
    changeColor(next || preset);
    setDraft(next || preset);
    setAccent(next);
  }
  return <div className="appearance-options">
    <div className="appearance-option">
      <div><b>Custom accent</b><small>Choose a color or enter a hex code</small></div>
      <div className="appearance-color">
        <input type="color" aria-label="Custom accent color" value={color} onChange={event => update(event.target.value)} />
        <input type="text" aria-label="Accent hex code" spellCheck={false} maxLength={7} value={draft}
          onChange={event => {
            const value = event.target.value;
            const candidate = value.startsWith('#') ? value : '#' + value;
            if (hex.test(candidate)) update(candidate);
            else setDraft(value);
          }}
          onBlur={() => setDraft(color)} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
        <button title="Restore preset accent" aria-label="Restore preset accent" onClick={() => update('')}><RotateCcw size={13} /></button>
      </div>
    </div>
    <div className="appearance-option">
      <div><b>Layout density</b><small>Adjust spacing without changing zoom</small></div>
      <div className="appearance-sizes" role="group" aria-label="Layout density">
        {sizes.map((choice, index) => <button key={choice} type="button" aria-pressed={size === choice}
          onClick={() => { changeSize(choice); setDensity(choice); }}>
          <LayoutGrid size={11 + index * 2} />{choice}
        </button>)}
      </div>
    </div>
  </div>;
}
