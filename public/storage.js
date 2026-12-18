// Local Library & Shareable URL Persistence (Firebase-ready adapter)
// Swapping in Firestore Cloud Save later only requires replacing the async store methods here.

import {
  emptyHands,
  createEmptyPlayTree,
  buildContractObject,
  playCardInTree,
  parseAnyDealInput,
} from './bridge_core.js';

const LIBRARY_KEY = 'bhs_saved_deals_v1';

export function randomId(prefix = 'deal') {
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  return `${prefix}-${Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function getNextDealNumber(extraDeals = []) {
  let maxNum = 0;
  const all = [...listSavedDeals(), ...(Array.isArray(extraDeals) ? extraDeals : [])];
  for (const item of all) {
    if (!item) continue;
    if (typeof item.title === 'string') {
      const m = item.title.trim().match(/^Deal\s+#?(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }
  }
  return maxNum + 1;
}

export function createBlankDeal(extraDeals = []) {
  const num = getNextDealNumber(extraDeals);
  return {
    id: randomId('deal'),
    title: `Deal ${num}`,
    boardNumber: num,
    dealer: 'N',
    vul: 'None',
    players: { N: 'North', E: 'East', S: 'South', W: 'West' },
    hands: emptyHands(),
    auction: [],
    quickContract: null,
    playTree: createEmptyPlayTree(),
    currentNodeId: 'n0',
    description: '',
    updatedAt: new Date().toISOString(),
  };
}

export function createSampleDeal() {
  // Classic declarer-play hand: 4♠ by South with an interesting opening lead & trump/finesse decision
  const parsed = parseAnyDealInput(
    'pn|South,West,North,East|md|1SAQJT4HK83DA74CK5,S75HQT95DQJ92CJ93,SK982HA64DK85CAQ2,S63HJ72DT63CT8764|sv|o|mb|1S|mb|p|mb|2N|an|Jacoby 2NT (4+ spades, GF)|mb|p|mb|3N|an|Balanced, 13-15|mb|p|mb|4S|mb|p|mb|p|mb|p|pc|DQ|'
  );
  let tree = createEmptyPlayTree();
  let curId = tree.rootId;
  tree.nodes[curId].note = 'West leads ♦Q against 4♠ by South. Try clicking cards to play—or step back and try a What-If line!';
  // Seed trick 1 lead (DQ) so play view immediately feels alive
  const step1 = playCardInTree(tree, curId, 'DQ', 'W');
  tree = step1.tree;
  tree.nodes[step1.nodeId].note = 'Opening lead: ♦Q (top of touching honors).';

  return {
    id: 'sample-1',
    title: 'Sample Deal — 4♠ by South (Try What-If Play)',
    boardNumber: 1,
    dealer: 'S',
    vul: 'None',
    players: { N: 'North', E: 'East', S: 'South', W: 'West' },
    hands: parsed.hands,
    auction: parsed.auction,
    quickContract: null,
    playTree: tree,
    currentNodeId: step1.nodeId,
    description: 'Try toggling Live Double-Dummy to see exact trick outcomes on every legal card, or step back and branch a What-If variation.',
    updatedAt: new Date().toISOString(),
  };
}

export function listSavedDeals() {
  try {
    const raw = window.localStorage.getItem(LIBRARY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveDealToLibrary(deal) {
  const list = listSavedDeals();
  const id = deal.id && deal.id !== 'sample-1' ? deal.id : randomId('deal');
  const record = {
    ...deal,
    id,
    updatedAt: new Date().toISOString(),
  };
  const idx = list.findIndex((d) => d.id === id);
  if (idx >= 0) list[idx] = record;
  else list.unshift(record);
  window.localStorage.setItem(LIBRARY_KEY, JSON.stringify(list.slice(0, 100)));
  return record;
}

export function deleteDealFromLibrary(id) {
  const next = listSavedDeals().filter((d) => d.id !== id);
  window.localStorage.setItem(LIBRARY_KEY, JSON.stringify(next));
  return next;
}

// Encode/decode compact shareable URL hash (#d=...) containing full deal + auction + all What-If branches
export function encodeDealToShareUrl(deal) {
  const compact = {
    v: 1,
    t: deal.title,
    b: deal.boardNumber,
    d: deal.dealer,
    vu: deal.vul,
    pl: deal.players,
    h: deal.hands,
    a: deal.auction,
    qc: deal.quickContract
      ? {
          level: deal.quickContract.level,
          strain: deal.quickContract.strain,
          doubled: deal.quickContract.doubled,
          redoubled: deal.quickContract.redoubled,
          declarer: deal.quickContract.declarer,
        }
      : null,
    pt: deal.playTree,
    cn: deal.currentNodeId,
    ds: deal.description || '',
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${window.location.origin}${window.location.pathname}#d=${b64}`;
}

export function decodeDealFromShareHash(hashStr) {
  const m = String(hashStr || '').match(/^#?d=([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  try {
    let b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const json = new TextDecoder().decode(bytes);
    const c = JSON.parse(json);
    if (!c || !c.h) return null;

    return {
      id: randomId('shared'),
      title: c.t || 'Shared Bridge Deal',
      boardNumber: c.b || 1,
      dealer: c.d || 'N',
      vul: c.vu || 'None',
      players: c.pl || { N: 'North', E: 'East', S: 'South', W: 'West' },
      hands: c.h,
      auction: c.a || [],
      quickContract: c.qc ? buildContractObject(c.qc) : null,
      playTree: c.pt || createEmptyPlayTree(),
      currentNodeId: c.cn || 'n0',
      description: c.ds || '',
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}
