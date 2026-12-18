'use client';

import { useEffect, useState } from 'react';
import { adminCard, adminCardLabel } from './AdminShell';

// Collects a meeting's agenda items so posts linking to them get titled link
// cards. Run it on the agenda before a meeting, and on the minutes after.
// Items are saved to KV and show up on the site within a minute; no deploy.

interface MeetingSummary {
  meetingCode: string;
  sources: string[];
  updatedAt: string;
  count: number;
}

const inputCls =
  'text-sm px-3 py-2 border border-[#d0d0c8] dark:border-[#333] rounded-lg bg-[#fafaf8] dark:bg-[#111] text-[#1a1a1a] dark:text-[#e8e8e0] placeholder-[#aaa] outline-none focus:border-[#888] dark:focus:border-[#666] transition-colors w-full';
const buttonCls =
  'text-sm font-medium px-3 py-2 rounded-lg border border-[#d0d0c8] dark:border-[#333] text-[#1a1a1a] dark:text-[#e8e8e0] hover:bg-[#f0f0ea] dark:hover:bg-[#222] transition-colors disabled:opacity-50';

function reportUrl(meetingCode: string, type: 'agenda' | 'minutes') {
  return `https://secure.toronto.ca/council/report.do?meeting=${encodeURIComponent(meetingCode)}&type=${type}`;
}

// "…report.do?meeting=2027.CC2&type=minutes" → "2027.CC2"
export function meetingCodeFromUrl(url: string | undefined): string {
  if (!url) return '';
  const m = /[?&]meeting=(\d{4}\.[A-Z]{2,4}\d{1,3})\b/i.exec(url);
  return m ? m[1]!.toUpperCase() : '';
}

export default function AdminAgendaItems({ suggestedMeetingCode = '' }: { suggestedMeetingCode?: string }) {
  // Untouched, the field follows the current session's meeting.
  const [typedCode, setTypedCode] = useState<string | null>(null);
  const meetingCode = typedCode ?? suggestedMeetingCode;
  const [meetings, setMeetings] = useState<MeetingSummary[]>([]);
  const [busy, setBusy] = useState<'agenda' | 'minutes' | 'paste' | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');

  useEffect(() => {
    void loadMeetings();
  }, []);

  async function loadMeetings() {
    try {
      const r = await fetch('/api/admin/agenda-items');
      if (r.ok) setMeetings(((await r.json()) as { meetings: MeetingSummary[] }).meetings);
    } catch {
      // The list is a convenience; collecting still works without it.
    }
  }

  async function collect(payload: { type: 'agenda' | 'minutes' } | { text: string }) {
    const kind = 'text' in payload ? 'paste' : payload.type;
    setBusy(kind);
    setResult(null);
    setError(null);
    try {
      const r = await fetch('/api/admin/agenda-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingCode: meetingCode.trim(), ...payload }),
      });
      const data = await r.json();
      if (!r.ok) {
        setError(data.error ?? 'Something went wrong');
        if (data.canPaste) setPasteOpen(true);
        return;
      }
      setResult(`${data.meetingCode}: found ${data.found} items, ${data.added} new (${data.total} saved).`);
      if (kind === 'paste') setPasteText('');
      await loadMeetings();
    } catch {
      setError('Network error — try again.');
    } finally {
      setBusy(null);
    }
  }

  async function remove(code: string) {
    if (!confirm(`Remove the collected items for ${code}? Committed item files aren’t affected.`)) return;
    await fetch(`/api/admin/agenda-items?meeting=${encodeURIComponent(code)}`, { method: 'DELETE' });
    await loadMeetings();
  }

  const code = meetingCode.trim().toUpperCase();
  const validCode = /^\d{4}\.[A-Z]{2,4}\d{1,3}$/.test(code);

  return (
    <div className={adminCard}>
      <p className={`${adminCardLabel} mb-2`}>Agenda items</p>
      <p className="text-xs text-[#888] dark:text-[#555] mb-3">
        Titles the link cards for a meeting’s agenda items. Collect the agenda before the meeting
        and the minutes once they’re posted.
      </p>

      <label htmlFor="agenda-items-code" className="text-xs text-[#666] dark:text-[#777] mb-1 block">
        Meeting code
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="agenda-items-code"
          className={`${inputCls} flex-1 min-w-[8rem]`}
          value={meetingCode}
          onChange={e => setTypedCode(e.target.value)}
          placeholder="e.g. 2027.CC2"
        />
        <button className={buttonCls} disabled={!validCode || busy !== null} onClick={() => collect({ type: 'agenda' })}>
          {busy === 'agenda' ? 'Collecting…' : 'Collect agenda'}
        </button>
        <button className={buttonCls} disabled={!validCode || busy !== null} onClick={() => collect({ type: 'minutes' })}>
          {busy === 'minutes' ? 'Collecting…' : 'Collect minutes'}
        </button>
      </div>
      {validCode && (
        <p className="text-xs text-[#aaa] dark:text-[#555] mt-1.5">
          <a href={reportUrl(code, 'agenda')} target="_blank" rel="noopener noreferrer" className="underline hover:text-[#333] dark:hover:text-[#ccc]">Agenda</a>
          {' · '}
          <a href={reportUrl(code, 'minutes')} target="_blank" rel="noopener noreferrer" className="underline hover:text-[#333] dark:hover:text-[#ccc]">Minutes</a>
        </p>
      )}

      {result && <p className="text-xs text-[#2a7a3a] dark:text-[#4caf6a] mt-3">{result}</p>}
      {error && <p className="text-xs text-[#c0392b] dark:text-[#f08080] mt-3">⚠ {error}</p>}

      <div className="mt-3">
        <button
          onClick={() => setPasteOpen(v => !v)}
          className="text-xs text-[#888] hover:text-[#333] dark:hover:text-[#ccc] transition-colors"
        >
          Paste the page instead {pasteOpen ? '▲' : '▼'}
        </button>
        {pasteOpen && (
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-xs text-[#888] dark:text-[#555]">
              If the City’s site refuses the server, open the agenda or minutes link above, press
              Select All and Copy, and paste here.
            </p>
            <textarea
              className={`${inputCls} h-28 font-mono text-xs`}
              value={pasteText}
              onChange={e => setPasteText(e.target.value)}
              placeholder="RM2.1 - Call to Order&#10;EX1.1 - Provincial Changes to Toronto’s Blue Box Collection…"
            />
            <button
              className={`${buttonCls} self-start`}
              disabled={!validCode || !pasteText.trim() || busy !== null}
              onClick={() => collect({ text: pasteText })}
            >
              {busy === 'paste' ? 'Saving…' : 'Save pasted items'}
            </button>
          </div>
        )}
      </div>

      {meetings.length > 0 && (
        <ul className="mt-4 pt-3 border-t border-[#f0f0ea] dark:border-[#222] flex flex-col gap-1.5">
          {meetings.map(m => (
            <li key={m.meetingCode} className="flex items-center justify-between gap-3 text-xs">
              <span className="text-[#1a1a1a] dark:text-[#e8e8e0]">
                <span className="font-medium">{m.meetingCode}</span>
                <span className="text-[#888] dark:text-[#666]">
                  {' '}· {m.count} items from {m.sources.join(' + ')} ·{' '}
                  {new Date(m.updatedAt).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
              </span>
              <button onClick={() => remove(m.meetingCode)} className="text-[#aaa] hover:text-[#c0392b] dark:hover:text-[#f08080] transition-colors">
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
