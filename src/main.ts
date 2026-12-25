import './ui/style.css';

// The loading screen is plain HTML. Let the browser paint it before the 3D code is read.
const painted = new Promise<void>((ok) => { requestAnimationFrame(() => setTimeout(ok)); setTimeout(ok, 300); });
void painted.then(() => import('./app')).then((m) => m.boot()).catch((e) => { console.error(e); const p = document.querySelector('#veil p'); if (p) p.textContent = 'The viewer did not load. Check the connection and reload the page.'; });
