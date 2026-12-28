import React, { useEffect, useState } from 'react';

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-c21-src="${src}"]`);
    if (existing) { resolve(); return; }
    const script = document.createElement('script'); script.src = src; script.defer = true; script.dataset.c21Src = src;
    script.onload = resolve; script.onerror = reject; document.body.appendChild(script);
  });
}

export default function App() {
  const [markup, setMarkup] = useState('');
  const [error, setError] = useState('');
  const isLogin = window.location.pathname.startsWith('/login');
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch(isLogin ? '/login.html' : '/dashboard.html', { cache: 'no-store' });
        if (!response.ok) throw new Error(`Unable to load application interface (${response.status}).`);
        const html = await response.text();
        if (active) setMarkup(html);
      } catch (e) { if (active) setError(e.message); }
    })();
    return () => { active = false; };
  }, [isLogin]);
  useEffect(() => {
    if (!markup) return;
    let cancelled = false;
    (async () => {
      try {
        if (!window.jQuery) await loadScript('https://code.jquery.com/jquery-3.7.1.min.js');
        if (!isLogin && !window.Quill) await loadScript('https://cdn.jsdelivr.net/npm/quill@2.0.3/dist/quill.js');
        if (!cancelled) await loadScript(isLogin ? '/assets/js/login.js' : '/assets/js/app.js');
      } catch (e) { if (!cancelled) setError(`Application scripts could not be loaded: ${e.message}`); }
    })();
    return () => { cancelled = true; };
  }, [markup, isLogin]);
  if (error) return <main className="boot-error"><h1>C21 Creative Desk</h1><p>{error}</p><button onClick={() => location.reload()}>Reload</button></main>;
  if (!markup) return <main className="boot-loading">C21 MASTERS · CREATIVE DESK<br/><span>Loading workspace…</span></main>;
  return <div id="c21-legacy-root" dangerouslySetInnerHTML={{ __html: markup }} />;
}
