import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { isValidTmmisItemId, MAX_TMMIS_IDS_PER_REQUEST as MAX_IDS } from '@/lib/linkCards';
import { getFileIndex, getKvIndex, lookupTitle } from '@/lib/tmmisItems';

// GET /api/tmmis-items?ids=2026.CC40.1,2026.EX33.1
// → { items: { "2026.CC40.1": "Title…", "2026.EX33.1": null } }
// Items collected from the admin (KV) are checked before the committed files,
// since they're the newer of the two. Those can change at any time, so the CDN
// keeps an answer for only a minute; browsers always check back.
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

  const kvIndex = await getKvIndex();
  const fileIndex = getFileIndex();
  const items: Record<string, string | null> = {};
  for (const id of ids) items[id] = lookupTitle(id, kvIndex) ?? lookupTitle(id, fileIndex);

  return NextResponse.json(
    { items },
    { headers: { 'Cache-Control': 'public, max-age=0, must-revalidate, s-maxage=60' } },
  );
}
