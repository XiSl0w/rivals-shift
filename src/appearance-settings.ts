export const sizes = ['Compact', 'Comfortable', 'Spacious'] as const;
type Density = typeof sizes[number];
const accentKey = 'rival-shift-accent';
const densityKey = 'rival-shift-density';
export const hex = /^#[\da-f]{6}$/i;

export function currentDensity() {
  return sizes.find(size => size === localStorage.getItem(densityKey)) ?? 'Comfortable';
}

export function setDensity(size: Density) {
  document.documentElement.dataset.density = size.toLowerCase();
  localStorage.setItem(densityKey, size);
}

export function currentAccent() {
  const color = localStorage.getItem(accentKey) || '';
  return hex.test(color) ? color : '';
}

export function setAccent(color: string) {
  const root = document.documentElement;
  if (!hex.test(color)) {
    delete root.dataset.customAccent;
    root.style.removeProperty('--accent');
    root.style.removeProperty('--accent-rgb');
    root.style.removeProperty('--accent-2-rgb');
    localStorage.removeItem(accentKey);
    return;
  }
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  // Maintain legible text on dark panels, including for black picker values.
  const lightness = (rgb[0] * .21 + rgb[1] * .72 + rgb[2] * .07) / 255;
  const lift = Math.max(.16, .69 - .75 * lightness);
  root.dataset.customAccent = 'true';
  root.style.setProperty('--accent', color);
  root.style.setProperty('--accent-rgb', rgb.join(', '));
  root.style.setProperty('--accent-2-rgb', rgb.map(n => Math.round(n + (255 - n) * lift)).join(', '));
  localStorage.setItem(accentKey, color);
}
