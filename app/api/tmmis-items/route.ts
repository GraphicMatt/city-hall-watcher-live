import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { isValidTmmisItemId, MAX_TMMIS_IDS_PER_REQUEST as MAX_IDS } from '@/lib/linkCards';
import { lookupTitle } from '@/lib/tmmisItems';

// GET /api/tmmis-items?ids=2026.CC40.1,2026.EX33.1
// → { items: { "2026.CC40.1": "Title…", "2026.EX33.1": null } }
// Titles come from committed files, so they only change on deploy. The CDN
// keeps answers for a day (a deploy clears it); browsers always check back,
// so a title added for a live meeting reaches readers who already asked.
export async function GET(request: NextRequest) {
  const ids = [...new Set(
    (request.nextUrl.searchParams.get('ids') ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(isValidTmmisItemId),
  )];
  if (ids.length === 0) {
    return NextResponse.json({ error: 'ids param required' }, { status: 400 });
  }
  if (ids.length > MAX_IDS) {
    return NextResponse.json({ error: `At most ${MAX_IDS} ids` }, { status: 400 });
  }

  const items: Record<string, string | null> = {};
  for (const id of ids) items[id] = lookupTitle(id);

  return NextResponse.json(
    { items },
    { headers: { 'Cache-Control': 'public, max-age=0, must-revalidate, s-maxage=86400' } },
  );
}
