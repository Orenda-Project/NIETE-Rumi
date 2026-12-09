/**
 * bd-lbqlym — the REAL TrainingVideo on its own, for the throttled-3G before/after (run.mjs). ?mode=orig plays today's
 * plain MP4; ?mode=hls gives it the HLS playlist (and the 360p / original fallbacks). The URLs come from bench-server.cjs.
 * Local only: nothing here ships.
 */
import { createRoot } from 'react-dom/client';
import '@/index.css';
import i18n from '@/i18n/config';
import { TrainingVideo } from '@/portal/components/TrainingVideo';

const mode = new URLSearchParams(location.search).get('mode') === 'hls' ? 'hls' : 'orig';

// The real shell (App.tsx) sets the document direction from the language; this page has no shell, so do the same.
document.documentElement.setAttribute('dir', i18n.language === 'ur' ? 'rtl' : 'ltr');

async function start() {
  const info = await (await fetch('/bench/info')).json();
  createRoot(document.getElementById('root') as HTMLElement).render(
    <TrainingVideo
      testId="bv"
      src={info.orig}
      hls={mode === 'hls' ? info.hls : null}
      fallback360={mode === 'hls' ? info.f360 : null}
    />,
  );
}
void start();
