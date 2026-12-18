import { describe, expect, it } from 'vitest';
import { mergeItems, parseAgendaHtml, parseAgendaText } from './agendaItems';
import { buildTitleIndex, lookupTitle } from './tmmisItems';
import { decodePage } from './agendaItemsStore';

const HTML = `
<h2>City Council</h2>
<h3 class="heading">RM2.1 - Call to Order</h3>
<h3 class="heading">EX1.1 - Provincial Changes to Toronto&#8217;s Blue Box Collection</h3>
<p><a href="https://secure.toronto.ca/council/agenda-item.do?item=2027.EX1.1">2027.EX1.1</a></p>
<h3 class="heading">IE9.4 - Winter <em>Road</em>
  Maintenance &amp; Snow Clearing</h3>
<a href="agenda-item.do?item=2026.IE9.4">IE9.4</a>
<h3 class="heading">MM2.1 - (Removed)</h3>
<h4>Vote (Adopt Item)</h4>
<h3 class="heading">EX1.1 - Provincial Changes (repeated in a later section)</h3>
`;

describe('parseAgendaHtml', () => {
  it('reads every item heading, with full IDs from item links', () => {
    expect(parseAgendaHtml(HTML, '2027.CC2')).toEqual([
      { itemId: '2027.RM2.1', itemNumber: 'RM2.1', title: 'Call to Order' },
      { itemId: '2027.EX1.1', itemNumber: 'EX1.1', title: 'Provincial Changes to Toronto’s Blue Box Collection' },
      // Considered at committee the year before the meeting.
      { itemId: '2026.IE9.4', itemNumber: 'IE9.4', title: 'Winter Road Maintenance & Snow Clearing' },
    ]);
  });
});

describe('parseAgendaText', () => {
  it('reads item heading lines from copied page text', () => {
    const text = [
      'Agenda',
      'RM2.1 - Call to Order',
      'EX1.1 - Provincial Changes to Toronto’s Blue Box Collection',
      'EX1.1 was adopted without amendment.',
      'Origin',
      '  MM2.4 – Motion on snow clearing - by Councillor A, seconded by Councillor B',
      'MM2.1 - (Removed)',
    ].join('\n');
    expect(parseAgendaText(text, '2027.CC2')).toEqual([
      { itemId: '2027.RM2.1', itemNumber: 'RM2.1', title: 'Call to Order' },
      { itemId: '2027.EX1.1', itemNumber: 'EX1.1', title: 'Provincial Changes to Toronto’s Blue Box Collection' },
      { itemId: '2027.MM2.4', itemNumber: 'MM2.4', title: 'Motion on snow clearing - by Councillor A, seconded by Councillor B' },
    ]);
  });
});

describe('mergeItems', () => {
  it('appends new items, takes newer titles and keeps known full IDs', () => {
    const agenda = [
      { itemId: '2026.IE9.4', itemNumber: 'IE9.4', title: 'Winter maintenance' },
      { itemId: '2027.RM2.1', itemNumber: 'RM2.1', title: 'Call to Order' },
    ];
    const pasted = [
      { itemId: '2027.IE9.4', itemNumber: 'IE9.4', title: 'Winter maintenance (amended)' },
      { itemId: '2027.MM2.9', itemNumber: 'MM2.9', title: 'Late motion' },
    ];
    expect(mergeItems(agenda, pasted, '2027.CC2')).toEqual([
      { itemId: '2026.IE9.4', itemNumber: 'IE9.4', title: 'Winter maintenance (amended)' },
      { itemId: '2027.RM2.1', itemNumber: 'RM2.1', title: 'Call to Order' },
      { itemId: '2027.MM2.9', itemNumber: 'MM2.9', title: 'Late motion' },
    ]);
  });
});

describe('lookupTitle with pasted items', () => {
  it('matches an item from the year before the meeting by its number', () => {
    const index = buildTitleIndex([], [{
      meetingCode: '2027.CC2',
      items: parseAgendaText('IE9.4 - Winter maintenance', '2027.CC2'),
    }]);
    expect(lookupTitle('2026.IE9.4', index)).toBe('Winter maintenance');
    expect(lookupTitle('2027.IE9.4', index)).toBe('Winter maintenance');
    expect(lookupTitle('2025.IE9.4', index)).toBeNull();
  });
});

describe('decodePage', () => {
  it('reads Windows-1252 pages and UTF-8 ones', () => {
    // "Toronto’s" with the apostrophe as Windows-1252 byte 0x92.
    const cp1252 = new Uint8Array([0x54, 0x6f, 0x72, 0x6f, 0x6e, 0x74, 0x6f, 0x92, 0x73]);
    expect(decodePage(cp1252.buffer)).toBe('Toronto’s');
    expect(decodePage(new TextEncoder().encode('Toronto’s').buffer as ArrayBuffer)).toBe('Toronto’s');
  });
});
