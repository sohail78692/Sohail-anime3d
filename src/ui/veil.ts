import { el } from './dom';

/* ---------- Loading and failure ---------- */
/** The loading screen is written in index.html, so it shows before any script has run. */
export class Veil {
  private root = document.getElementById('veil')!;
  private text = this.root.querySelector('p')!;
  progress(f: number, text: string) { this.root.style.setProperty('--p', Math.round(f * 100) + '%'); this.text.textContent = text; }
  done() { this.root.classList.add('done'); document.body.classList.remove('loading'); }
  fail(title: string, detail: string) {
    this.root.className = 'veil failed'; const box = el('div'), h = el('h2'), p = el('p'); h.textContent = title; p.textContent = detail; p.style.maxWidth = '44ch';
    const b = el('button', 'wide'); b.type = 'button'; b.textContent = 'Reload'; b.onclick = () => location.reload(); box.setAttribute('role', 'alert'); box.append(h, p, b); this.root.replaceChildren(box);
  }
}
