import { DOMAIN } from '../lib/site';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { friendly } from '../lib/api';
import { toWavChunks } from '../lib/wav';
import { MAX_SPEAK_SECONDS, mmss } from '../lib/stories';
import { Sheet } from './common';
import { canRecord } from './WritingHelp';

type Phase = 'ready' | 'starting' | 'recording' | 'writing' | 'error';

/**
 * Speak for up to 5 minutes and get the words (Memories in Talk, 0052). One big button to start and stop; the website
 * writes it down in pieces of under a minute with the same speech model as 🎤 Speak, then hands the words back to the
 * reply box to check and send. The recording is never uploaded or kept: it lives in this page's memory until the
 * words come back, then it's dropped.
 */
export function VoiceAnswer({ title, sub, onText, onClose }: { title: string; sub?: string; onText: (text: string) => void; onClose: () => void }) {
  const { api } = useStore();
  const [phase, setPhase] = useState<Phase>('ready');
  const [secs, setSecs] = useState(0);
  const [err, setErr] = useState('');
  const [piece, setPiece] = useState<[number, number]>([0, 0]);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number>();
  const t0 = useRef(0);
  const gone = useRef(false);   // closed: drop any words still on their way
  const stopAll = () => { window.clearInterval(timer.current); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => () => { gone.current = true; try { rec.current?.stop(); } catch { /* stopped */ } stopAll(); chunks.current = []; }, []);

  async function start() {
    setErr('');
    if (!canRecord()) { setErr('This browser can’t record. Try Chrome on Android or Safari on iPhone.'); return; }
    setPhase('starting'); chunks.current = []; setSecs(0);
    try { stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
    catch { setErr(`Please allow the microphone for ${DOMAIN} (tap the lock or ⓘ beside the address), then try again.`); setPhase('ready'); return; }
    const r = new MediaRecorder(stream.current);
    rec.current = r;
    r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    r.onstop = () => { stopAll(); const b = new Blob(chunks.current, { type: r.mimeType || 'audio/webm' }); chunks.current = []; if (!gone.current) write(b); };
    r.start(1000);
    t0.current = Date.now();
    timer.current = window.setInterval(() => { const s = (Date.now() - t0.current) / 1000; setSecs(s); if (s >= MAX_SPEAK_SECONDS) stop(); }, 250);
    setPhase('recording');
  }
  function stop() { window.clearInterval(timer.current); if (rec.current && rec.current.state !== 'inactive') rec.current.stop(); }

  async function write(b: Blob) {
    if (b.size < 3000) { setErr('I didn’t hear anything. Tap the big button and speak.'); setPhase('ready'); return; }
    setPhase('writing');
    try {
      const parts = await toWavChunks(b);
      const words: string[] = [];
      for (let i = 0; i < parts.length; i++) {
        if (gone.current) return;
        setPiece([i + 1, parts.length]); const r = await api.speakToText(parts[i]); if (r.text.trim()) words.push(r.text.trim());
      }
      if (gone.current) return;
      if (!words.length) { setErr('I couldn’t make out any words. Try again somewhere quieter.'); setPhase('ready'); return; }
      onText(words.join('\n\n')); onClose();
    } catch (e) { if (gone.current) return; setErr(`${friendly(e)} Your recording wasn’t kept; please try again, or type instead.`); setPhase('error'); }
  }

  const live = phase === 'recording' || phase === 'starting';
  return (
    <Sheet title={title} sub={sub || 'Speak for up to 5 minutes, in any language. The words appear in your reply to check before you send. Your voice isn’t kept.'}
      onClose={() => { if (live) stop(); onClose(); }} footer={<button className="btn" onClick={() => { if (live) stop(); onClose(); }}>Cancel</button>}>
      {phase === 'writing' ? (
        <div className="rec-stage"><div className="spinner" aria-hidden="true" /><p className="note" aria-live="polite">Writing it down{piece[1] > 1 ? ` (${piece[0]} of ${piece[1]})` : ''}…</p></div>
      ) : (
        <div className="rec-stage">
          <button type="button" className={`rec-big${live ? ' on' : ''}`} onClick={live ? stop : start} disabled={phase === 'starting'} aria-label={live ? 'Stop and write it down' : 'Start speaking'}>
            {live ? <span className="rec-square" /> : <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>}
          </button>
          <p className="rec-time" aria-live="polite">{live ? <><span className="rec-dot" /> {mmss(secs)} <small>of 5:00</small></> : 'Tap to start'}</p>
          <p className="note">{live ? 'Tap the square when you’ve finished. I’ll write it down.' : 'Find a quiet spot and hold the phone near your mouth.'}</p>
        </div>
      )}
      {err && <p className="status err">{err}</p>}
    </Sheet>
  );
}
