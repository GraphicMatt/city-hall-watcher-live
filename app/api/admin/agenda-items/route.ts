import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { isValidMeetingCode, parseAgendaHtml, parseAgendaText, type ReportType } from '@/lib/agendaItems';
import { deleteAgendaItems, fetchReport, listAgendaItemRecords, saveAgendaItems } from '@/lib/agendaItemsStore';
import { clearKvIndex } from '@/lib/tmmisItems';

// A full agenda page is about 1 MB and TMMIS can be slow to send it.
export const maxDuration = 60;

// Pasted page text for a long meeting runs to a few hundred KB.
const MAX_PASTED_CHARS = 5_000_000;

// GET /api/admin/agenda-items → the meetings collected so far, newest first.
export async function GET() {
  const records = await listAgendaItemRecords();
  return NextResponse.json({
    meetings: records.map(r => ({
      meetingCode: r.meetingCode,
      sources: r.sources,
      updatedAt: r.updatedAt,
      count: r.items.length,
    })),
  });
}

// POST /api/admin/agenda-items
//   { meetingCode: "2027.CC2", type: "agenda" | "minutes" }   fetch from TMMIS
//   { meetingCode: "2027.CC2", text: "…" }                    parse pasted page text
export async function POST(request: NextRequest) {
  let body: { meetingCode?: unknown; type?: unknown; text?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const meetingCode = typeof body.meetingCode === 'string' ? body.meetingCode.trim().toUpperCase() : '';
  if (!isValidMeetingCode(meetingCode)) {
    return NextResponse.json({ error: 'Meeting code should look like 2027.CC2' }, { status: 400 });
  }

  if (typeof body.text === 'string') {
    if (body.text.length > MAX_PASTED_CHARS) {
      return NextResponse.json({ error: 'That paste is too long to be one meeting’s page' }, { status: 400 });
    }
    const items = parseAgendaText(body.text, meetingCode);
    if (items.length === 0) {
      return NextResponse.json(
        { error: 'No agenda items found in the pasted text. Copy the whole agenda or minutes page (Select All, then Copy).' },
        { status: 422 },
      );
    }
    const { record, added } = await saveAgendaItems(meetingCode, 'pasted', items);
    clearKvIndex();
    return NextResponse.json({ meetingCode, found: items.length, total: record.items.length, added });
  }

  const type: ReportType = body.type === 'minutes' ? 'minutes' : 'agenda';
  let fetched: Awaited<ReturnType<typeof fetchReport>>;
  try {
    fetched = await fetchReport(meetingCode, type);
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'TimeoutError';
    return NextResponse.json(
      { error: timedOut ? 'The City’s site took too long to answer' : 'Couldn’t reach the City’s site', canPaste: true },
      { status: 502 },
    );
  }
  if (!fetched.ok) {
    const blocked = fetched.status === 403;
    return NextResponse.json(
      {
        error: blocked
          ? 'The City’s site refused the request from the server'
          : `The City’s site answered ${fetched.status}`,
        canPaste: true,
      },
      { status: 502 },
    );
  }

  const items = parseAgendaHtml(fetched.html, meetingCode);
  if (items.length === 0) {
    return NextResponse.json(
      {
        error: type === 'minutes'
          ? 'No agenda items on that page. The minutes may not be posted yet.'
          : 'No agenda items on that page. Check the meeting code, or the agenda may not be posted yet.',
        canPaste: true,
      },
      { status: 422 },
    );
  }
  const { record, added } = await saveAgendaItems(meetingCode, type, items);
  clearKvIndex();
  return NextResponse.json({ meetingCode, found: items.length, total: record.items.length, added });
}

// DELETE /api/admin/agenda-items?meeting=2027.CC2 — e.g. once the meeting's
// committed items file has been deployed.
export async function DELETE(request: NextRequest) {
  const meetingCode = request.nextUrl.searchParams.get('meeting') ?? '';
  if (!isValidMeetingCode(meetingCode)) {
    return NextResponse.json({ error: 'meeting param required' }, { status: 400 });
  }
  await deleteAgendaItems(meetingCode);
  clearKvIndex();
  return NextResponse.json({ ok: true });
}
