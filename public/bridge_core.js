// Bridge Hand Studio — Core Engine
// Visual deal editing, PBN/LIN/BBO-URL import & export, auction rules,
// legal card play evaluation, and branching "What-If" Play Tree.

export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];
export const SEATS = ['N', 'E', 'S', 'W'];
export const STRAINS = ['C', 'D', 'H', 'S', 'NT'];
export const SUIT_SYMBOLS = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SEAT_NAMES = { N: 'North', E: 'East', S: 'South', W: 'West' };
export const HCP_VALUES = { A: 4, K: 3, Q: 2, J: 1 };

export function nextSeat(seat) {
  return SEATS[(SEATS.indexOf(seat) + 1) % 4];
}

export function partnerSeat(seat) {
  return SEATS[(SEATS.indexOf(seat) + 2) % 4];
}

export function sideForSeat(seat) {
  return seat === 'N' || seat === 'S' ? 'NS' : 'EW';
}

export function fullDeck() {
  const d = [];
  for (const s of SUITS) {
    for (const r of RANKS) d.push(`${s}${r}`);
  }
  return d;
}

export function emptyHand() {
  return { S: [], H: [], D: [], C: [] };
}

export function emptyHands() {
  return { N: emptyHand(), E: emptyHand(), S: emptyHand(), W: emptyHand() };
}

export function cloneHands(hands) {
  const out = {};
  for (const seat of SEATS) {
    out[seat] = {
      S: [...(hands[seat]?.S || [])],
      H: [...(hands[seat]?.H || [])],
      D: [...(hands[seat]?.D || [])],
      C: [...(hands[seat]?.C || [])],
    };
  }
  return out;
}

export function sortHand(hand) {
  const out = emptyHand();
  for (const s of SUITS) {
    out[s] = [...(hand[s] || [])].sort((a, b) => RANKS.indexOf(a) - RANKS.indexOf(b));
  }
  return out;
}

export function sortCardsList(cards) {
  const grouped = emptyHand();
  for (const c of cards) {
    if (grouped[c[0]]) grouped[c[0]].push(c[1]);
  }
  return sortHand(grouped);
}

export function handCardCount(hand) {
  if (!hand) return 0;
  return SUITS.reduce((sum, s) => sum + (hand[s]?.length || 0), 0);
}

export function totalDealtCards(hands) {
  return SEATS.reduce((sum, seat) => sum + handCardCount(hands[seat]), 0);
}

export function isFullDeal(hands) {
  return SEATS.every((seat) => handCardCount(hands[seat]) === 13);
}

export function handHcp(hand) {
  if (!hand) return 0;
  let total = 0;
  for (const s of SUITS) {
    for (const r of hand[s] || []) total += HCP_VALUES[r] || 0;
  }
  return total;
}

export function cardOwnerMap(hands) {
  const owners = {};
  for (const seat of SEATS) {
    for (const s of SUITS) {
      for (const r of hands[seat]?.[s] || []) {
        owners[`${s}${r}`] = seat;
      }
    }
  }
  return owners;
}

export function remainingDeck(hands) {
  const owners = cardOwnerMap(hands);
  return fullDeck().filter((c) => !owners[c]);
}

export function assignCardToSeat(hands, card, targetSeat) {
  const next = cloneHands(hands);
  const suit = card[0];
  const rank = card[1];

  // Remove card from any seat currently holding it
  for (const seat of SEATS) {
    next[seat][suit] = next[seat][suit].filter((r) => r !== rank);
  }

  if (targetSeat && SEATS.includes(targetSeat)) {
    if (handCardCount(next[targetSeat]) >= 13) {
      return { hands, error: `${SEAT_NAMES[targetSeat]} already has 13 cards.` };
    }
    next[targetSeat][suit].push(rank);
    next[targetSeat][suit].sort((a, b) => RANKS.indexOf(a) - RANKS.indexOf(b));
  }
  return { hands: next, error: null };
}

export function removeCardFromSeat(hands, seat, card) {
  const next = cloneHands(hands);
  const suit = card[0];
  const rank = card[1];
  next[seat][suit] = next[seat][suit].filter((r) => r !== rank);
  return next;
}

export function dealRandomHands() {
  const deck = fullDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return {
    N: sortCardsList(deck.slice(0, 13)),
    E: sortCardsList(deck.slice(13, 26)),
    S: sortCardsList(deck.slice(26, 39)),
    W: sortCardsList(deck.slice(39, 52)),
  };
}

export function autoFillRemaining(hands) {
  const next = cloneHands(hands);
  const pool = remainingDeck(next);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  let idx = 0;
  for (const seat of SEATS) {
    while (handCardCount(next[seat]) < 13 && idx < pool.length) {
      const c = pool[idx++];
      next[seat][c[0]].push(c[1]);
    }
    next[seat] = sortHand(next[seat]);
  }
  return next;
}

export function rotateHands(hands, clockwiseSteps = 1) {
  const next = {};
  for (let i = 0; i < 4; i++) {
    const fromSeat = SEATS[i];
    const toSeat = SEATS[(i + clockwiseSteps + 4) % 4];
    next[toSeat] = sortHand(hands[fromSeat]);
  }
  return next;
}

export function swapSeats(hands, s1, s2) {
  const next = cloneHands(hands);
  const tmp = next[s1];
  next[s1] = next[s2];
  next[s2] = tmp;
  return next;
}

export function handsToPbn(hands) {
  const parts = SEATS.map((seat) =>
    SUITS.map((s) => (hands[seat]?.[s] || []).join('')).join('.')
  );
  return `N:${parts.join(' ')}`;
}

// ============================================================
// AUCTION ENGINE & QUICK CONTRACT
// ============================================================

export function bidValue(call) {
  const m = String(call || '').match(/^([1-7])(C|D|H|S|NT)$/);
  if (!m) return null;
  return (parseInt(m[1], 10) - 1) * 5 + STRAINS.indexOf(m[2]);
}

export function buildContractObject({ level, strain, doubled = false, redoubled = false, declarer }) {
  const bid = `${level}${strain}`;
  const suffix = redoubled ? 'XX' : (doubled ? 'X' : '');
  return {
    passedOut: false,
    bid,
    level,
    strain,
    doubled: Boolean(doubled),
    redoubled: Boolean(redoubled),
    declarer,
    openingLeader: nextSeat(declarer),
    dummy: partnerSeat(declarer),
    display: `${bid}${suffix} by ${SEAT_NAMES[declarer]}`,
    shortDisplay: `${bid}${suffix} ${declarer}`,
  };
}

export function evaluateAuction(dealer, auction = []) {
  const seatIdx = SEATS.indexOf(dealer);
  let lastBid = null;
  let lastBidSeat = null;
  let doubled = false;
  let redoubled = false;
  let trailingPasses = 0;
  const firstBidder = { NS: {}, EW: {} };

  auction.forEach((entry, idx) => {
    const call = entry.call;
    const seat = SEATS[(seatIdx + idx) % 4];
    if (call === 'P') {
      trailingPasses += 1;
    } else if (call === 'X') {
      doubled = true;
      redoubled = false;
      trailingPasses = 0;
    } else if (call === 'XX') {
      redoubled = true;
      trailingPasses = 0;
    } else {
      lastBid = call;
      lastBidSeat = seat;
      doubled = false;
      redoubled = false;
      trailingPasses = 0;
      const strain = call.slice(1);
      const side = sideForSeat(seat);
      if (!firstBidder[side][strain]) firstBidder[side][strain] = seat;
    }
  });

  const passedOut = lastBid === null && trailingPasses >= 4;
  const complete = passedOut || (lastBid !== null && trailingPasses >= 3);
  const nextToBid = complete ? null : SEATS[(seatIdx + auction.length) % 4];

  let contract = null;
  if (complete) {
    if (passedOut) {
      contract = { passedOut: true, display: 'Passed Out', shortDisplay: 'Pass', declarer: null, openingLeader: null, dummy: null };
    } else {
      const side = sideForSeat(lastBidSeat);
      const strain = lastBid.slice(1);
      const declarer = firstBidder[side][strain];
      contract = buildContractObject({
        level: parseInt(lastBid[0], 10),
        strain,
        doubled,
        redoubled,
        declarer,
      });
    }
  }

  return {
    complete,
    passedOut,
    nextSeat: nextToBid,
    lastBid,
    lastBidSeat,
    doubled,
    redoubled,
    contract,
  };
}

export function isLegalCall(dealer, auction, call) {
  const st = evaluateAuction(dealer, auction);
  if (st.complete) return false;
  if (call === 'P') return true;

  const nextSide = sideForSeat(st.nextSeat);
  if (call === 'X') {
    if (!st.lastBid || st.doubled || st.redoubled) return false;
    return sideForSeat(st.lastBidSeat) !== nextSide;
  }
  if (call === 'XX') {
    if (!st.doubled || st.redoubled) return false;
    return sideForSeat(st.lastBidSeat) === nextSide;
  }
  const val = bidValue(call);
  if (val === null) return false;
  if (!st.lastBid) return true;
  return val > bidValue(st.lastBid);
}

export function legalCalls(dealer, auction) {
  const st = evaluateAuction(dealer, auction);
  if (st.complete) return [];
  const calls = ['P'];
  if (isLegalCall(dealer, auction, 'X')) calls.push('X');
  if (isLegalCall(dealer, auction, 'XX')) calls.push('XX');
  for (let lvl = 1; lvl <= 7; lvl++) {
    for (const strain of STRAINS) {
      const c = `${lvl}${strain}`;
      if (isLegalCall(dealer, auction, c)) calls.push(c);
    }
  }
  return calls;
}

// ============================================================
// CARD PLAY ENGINE & BRANCHING "WHAT-IF" PLAY TREE
// ============================================================

export function createEmptyPlayTree() {
  return {
    rootId: 'n0',
    seq: 1,
    nodes: {
      n0: {
        id: 'n0',
        parentId: null,
        card: null,
        seat: null,
        label: '',
        note: '',
        children: [],
      },
    },
  };
}

export function clonePlayTree(tree) {
  const nodes = {};
  for (const [id, n] of Object.entries(tree.nodes || {})) {
    nodes[id] = { ...n, children: [...(n.children || [])] };
  }
  return { rootId: tree.rootId || 'n0', seq: tree.seq || Object.keys(nodes).length, nodes };
}

export function getPathNodes(tree, nodeId) {
  const path = [];
  let cur = tree?.nodes?.[nodeId];
  const seen = new Set();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    path.push(cur);
    cur = cur.parentId ? tree.nodes[cur.parentId] : null;
  }
  path.reverse();
  return path;
}

export function getPlayedCardsToNode(tree, nodeId) {
  return getPathNodes(tree, nodeId)
    .filter((n) => n.card)
    .map((n) => n.card);
}

export function playCardInTree(tree, currentNodeId, card, seat) {
  const next = clonePlayTree(tree);
  const parent = next.nodes[currentNodeId];
  if (!parent) return { tree: next, nodeId: currentNodeId, branched: false };

  // Reuse existing child if same card was already explored from this node
  for (const childId of parent.children) {
    if (next.nodes[childId]?.card === card) {
      return { tree: next, nodeId: childId, branched: false };
    }
  }

  const branched = parent.children.length > 0;
  const newId = `n${next.seq++}`;
  next.nodes[newId] = {
    id: newId,
    parentId: parent.id,
    card,
    seat,
    label: '',
    note: '',
    children: [],
  };
  parent.children.push(newId);
  return { tree: next, nodeId: newId, branched };
}

export function deleteBranchFromNode(tree, nodeId) {
  if (!tree?.nodes?.[nodeId] || nodeId === tree.rootId) {
    return { tree, fallbackNodeId: tree.rootId };
  }
  const next = clonePlayTree(tree);
  const target = next.nodes[nodeId];
  const parentId = target.parentId;
  if (parentId && next.nodes[parentId]) {
    next.nodes[parentId].children = next.nodes[parentId].children.filter((cid) => cid !== nodeId);
  }
  // Recursively remove subtree
  const stack = [nodeId];
  while (stack.length > 0) {
    const id = stack.pop();
    const n = next.nodes[id];
    if (!n) continue;
    for (const cid of n.children) stack.push(cid);
    delete next.nodes[id];
  }
  return { tree: next, fallbackNodeId: parentId || next.rootId };
}

export function listAllLines(tree) {
  // Returns every root-to-leaf variation so users can jump between saved "What-If" lines
  const lines = [];
  const root = tree?.nodes?.[tree.rootId];
  if (!root) return lines;

  function dfs(node, pathNodes, branchName, labelNodeId) {
    const nextPath = [...pathNodes, node];
    const activeLabel = node.label ? node.label : branchName;
    if (!node.children || node.children.length === 0) {
      const cards = nextPath.filter((n) => n.card).map((n) => n.card);
      lines.push({
        leafId: node.id,
        labelNodeId,
        name: activeLabel || `Line ${lines.length + 1}`,
        cards,
        pathIds: nextPath.map((n) => n.id),
      });
      return;
    }
    const isFork = node.children.length > 1;
    node.children.forEach((cid, idx) => {
      const child = tree.nodes[cid];
      if (!child) return;
      const nextLabelNodeId = isFork ? child.id : labelNodeId;
      const childLabel = child.label || (idx === 0 ? activeLabel : '');
      dfs(child, nextPath, childLabel, nextLabelNodeId);
    });
  }

  const rootLabel = root.label && root.label !== 'Start of Play' ? root.label : '';
  dfs(root, [], rootLabel, root.id);
  return lines;
}

export function renameLineInTree(tree, leafId, newName) {
  const next = clonePlayTree(tree);
  const lines = listAllLines(next);
  const target = lines.find((l) => l.leafId === leafId);
  if (!target) return next;

  const trimmed = String(newName || '').trim().slice(0, 60);
  const ownerId = target.labelNodeId || next.rootId;
  if (next.nodes[ownerId]) {
    next.nodes[ownerId].label = trimmed;
  }
  // Clear any stale labels further down the exact same unbranched tail so the new name always takes effect
  const startIdx = target.pathIds.indexOf(ownerId);
  if (startIdx >= 0) {
    for (let i = startIdx + 1; i < target.pathIds.length; i++) {
      const n = next.nodes[target.pathIds[i]];
      if (n) n.label = '';
    }
  }
  return next;
}

export function determineTrickWinner(plays, trumpStrain) {
  // plays: [{ seat, card }, ...] length 4
  const ledSuit = plays[0].card[0];
  let best = plays[0];

  for (let i = 1; i < plays.length; i++) {
    const p = plays[i];
    const pSuit = p.card[0];
    const bSuit = best.card[0];
    const pIsTrump = trumpStrain !== 'NT' && pSuit === trumpStrain;
    const bIsTrump = trumpStrain !== 'NT' && bSuit === trumpStrain;

    if (pIsTrump && !bIsTrump) {
      best = p;
    } else if (pSuit === bSuit) {
      if (RANKS.indexOf(p.card[1]) < RANKS.indexOf(best.card[1])) {
        best = p;
      }
    }
  }
  return best.seat;
}

export function computePlayState(initialHands, contract, playedCards = []) {
  const remaining = cloneHands(initialHands);
  const completedTricks = [];
  let nsTricks = 0;
  let ewTricks = 0;

  if (!contract || contract.passedOut || !contract.openingLeader) {
    return {
      ready: false,
      remaining,
      completedTricks: [],
      currentTrick: { number: 1, leader: null, plays: [] },
      toPlay: null,
      legalCards: [],
      nsTricks: 0,
      ewTricks: 0,
      declarerTricks: 0,
      defenseTricks: 0,
      isComplete: false,
      remainPbn: handsToPbn(remaining),
    };
  }

  let trickLeader = contract.openingLeader;
  let curPlays = [];

  for (const card of playedCards) {
    const seat = SEATS[(SEATS.indexOf(trickLeader) + curPlays.length) % 4];
    const suit = card[0];
    const rank = card[1];
    // Remove card from seat's remaining hand
    remaining[seat][suit] = remaining[seat][suit].filter((r) => r !== rank);
    curPlays.push({ seat, card });

    if (curPlays.length === 4) {
      const winner = determineTrickWinner(curPlays, contract.strain);
      const winnerSide = sideForSeat(winner);
      if (winnerSide === 'NS') nsTricks++;
      else ewTricks++;
      completedTricks.push({
        number: completedTricks.length + 1,
        leader: trickLeader,
        plays: curPlays,
        winner,
        winnerSide,
      });
      trickLeader = winner;
      curPlays = [];
    }
  }

  const isComplete = completedTricks.length === 13;
  const toPlay = isComplete ? null : SEATS[(SEATS.indexOf(trickLeader) + curPlays.length) % 4];

  let legalCards = [];
  if (toPlay) {
    const hand = remaining[toPlay];
    const ledSuit = curPlays.length > 0 ? curPlays[0].card[0] : null;
    if (ledSuit && hand[ledSuit].length > 0) {
      legalCards = hand[ledSuit].map((r) => `${ledSuit}${r}`);
    } else {
      for (const s of SUITS) {
        for (const r of hand[s]) legalCards.push(`${s}${r}`);
      }
    }
  }

  const declarerSide = sideForSeat(contract.declarer);
  const declarerTricks = declarerSide === 'NS' ? nsTricks : ewTricks;
  const defenseTricks = declarerSide === 'NS' ? ewTricks : nsTricks;

  return {
    ready: true,
    remaining,
    completedTricks,
    currentTrick: {
      number: completedTricks.length + 1,
      leader: trickLeader,
      plays: curPlays,
    },
    toPlay,
    legalCards,
    nsTricks,
    ewTricks,
    declarerTricks,
    defenseTricks,
    isDeclarerSideToPlay: toPlay ? sideForSeat(toPlay) === declarerSide : false,
    isComplete,
    remainPbn: handsToPbn(remaining),
  };
}

// ============================================================
// IMPORT / EXPORT (PBN, BBO LIN, BBO HAND VIEWER URL)
// ============================================================

export function normalizeVul(val) {
  switch (String(val || '').trim().toLowerCase()) {
    case 'ns': case 'n-s': case 'n/s': case 'n': return 'NS';
    case 'ew': case 'e-w': case 'e/w': case 'e': return 'EW';
    case 'all': case 'both': case 'b': return 'Both';
    default: return 'None';
  }
}

function parseHandChunk(str) {
  const hand = emptyHand();
  const clean = String(str || '').toUpperCase().replace(/10/g, 'T');
  if (clean.includes('.')) {
    const parts = clean.split('.');
    if (parts.length === 4) {
      SUITS.forEach((s, idx) => {
        hand[s] = parts[idx].split('').filter((c) => RANKS.includes(c));
      });
      return sortHand(hand);
    }
  }
  let curSuit = null;
  for (const ch of clean) {
    if (SUITS.includes(ch)) curSuit = ch;
    else if (curSuit && RANKS.includes(ch)) hand[curSuit].push(ch);
  }
  return sortHand(hand);
}

function normalizeCallToken(raw) {
  const s = String(raw || '').trim().toUpperCase().replace(/!$/, '');
  if (s === 'P' || s === 'PASS' || s === '-') return 'P';
  if (s === 'D' || s === 'X' || s === 'DBL') return 'X';
  if (s === 'R' || s === 'XX' || s === 'RDBL') return 'XX';
  const m = s.match(/^([1-7])(C|D|H|S|N|NT)$/);
  if (!m) return null;
  return `${m[1]}${m[2] === 'N' ? 'NT' : m[2]}`;
}

export function parseHandViewerParams(searchParams) {
  const params = searchParams instanceof URLSearchParams
    ? searchParams
    : new URLSearchParams(String(searchParams || '').replace(/^\?/, ''));

  const linParam = params.get('lin');
  if (linParam) {
    let decoded = linParam;
    try {
      // Handle double-encoded LIN params safely
      if (decoded.includes('%7C') || decoded.includes('%7c')) {
        decoded = decodeURIComponent(decoded);
      }
    } catch {
      // keep raw
    }
    const parsed = parseLinString(decoded);
    const titleOverride = params.get('t');
    if (titleOverride) parsed.title = titleOverride.trim();
    const bParam = parseInt(params.get('b'), 10);
    if (Number.isFinite(bParam) && bParam > 0) parsed.boardNumber = bParam;
    return parsed;
  }

  const hasHandParam = ['n', 'e', 's', 'w'].some((k) => Boolean(params.get(k)));
  if (!hasHandParam) return null;

  const hands = emptyHands();
  let count = 0;
  for (const [param, seat] of [['n', 'N'], ['e', 'E'], ['s', 'S'], ['w', 'W']]) {
    const val = params.get(param);
    if (val) {
      hands[seat] = parseHandChunk(val);
      count++;
    }
  }
  if (count >= 3) {
    const rem = remainingDeck(hands);
    for (const seat of SEATS) {
      if (handCardCount(hands[seat]) === 0 && rem.length === 13) {
        hands[seat] = sortCardsList(rem);
      }
    }
  }

  const players = {
    N: (params.get('nn') || '').trim() || 'North',
    E: (params.get('en') || '').trim() || 'East',
    S: (params.get('sn') || '').trim() || 'South',
    W: (params.get('wn') || '').trim() || 'West',
  };

  const rawDealer = (params.get('d') || 'N').trim().toUpperCase();
  const dealer = SEATS.includes(rawDealer) ? rawDealer : 'N';
  const vul = normalizeVul(params.get('v'));
  const bParam = parseInt(params.get('b'), 10);
  const boardNumber = Number.isFinite(bParam) && bParam > 0 ? bParam : 1;

  // Parse auction string `a=` supporting inline parenthesized annotations like 1s(5+ spades)p2n(Jacoby)
  const auction = [];
  const aStr = params.get('a') || '';
  let idx = 0;
  while (idx < aStr.length) {
    const ch = aStr[idx];
    if (/\s|-/.test(ch)) {
      idx++;
      continue;
    }
    if (ch === '(') {
      const end = aStr.indexOf(')', idx + 1);
      if (end > idx) {
        const note = aStr.slice(idx + 1, end).trim();
        if (auction.length > 0 && note) {
          auction[auction.length - 1].alert = true;
          auction[auction.length - 1].meaning = note;
        }
        idx = end + 1;
        continue;
      }
      break;
    }
    const slice = aStr.slice(idx);
    const m = slice.match(/^([1-7](?:nt|[cdhsn])|xx|p|d|r|x)/i);
    if (m) {
      const c = normalizeCallToken(m[1]);
      if (c) auction.push({ call: c, alert: false, meaning: '' });
      idx += m[1].length;
    } else {
      idx++;
    }
  }

  // Parse one or more `p=` parameters (supports multiple BHP-style lines + optional parenthesized notes)
  const parsePlayParam = (pRaw) => {
    const cards = [];
    const notes = {}; // 1-based card index -> note string
    let lineName = '';
    let s = String(pRaw || '');
    // Optional BHP line name prefix in brackets or parentheses at start
    let i = 0;
    while (i < s.length) {
      if (/\s/.test(s[i])) { i++; continue; }
      if (s[i] === '(') {
        const end = s.indexOf(')', i + 1);
        if (end > i) {
          const text = s.slice(i + 1, end).trim();
          if (cards.length === 0 && !lineName) lineName = text;
          else if (cards.length > 0 && text) notes[cards.length] = text;
          i = end + 1;
          continue;
        }
        break;
      }
      if (i + 1 < s.length) {
        let suit = s[i].toUpperCase();
        let rank = s[i + 1].toUpperCase();
        if (rank === '1' && s[i + 2] === '0') {
          rank = 'T';
          i += 1;
        }
        if (SUITS.includes(suit) && RANKS.includes(rank)) {
          cards.push(`${suit}${rank}`);
          i += 2;
          continue;
        }
      }
      i++;
    }
    return { name: lineName, cards, notes };
  };

  const pParams = params.getAll('p').filter((v) => v && v.trim());
  const playLines = pParams.map(parsePlayParam).filter((pl) => pl.cards.length > 0);
  const playCards = playLines[0]?.cards || [];

  return {
    title: (params.get('t') || '').trim() || 'Imported Hand',
    boardNumber,
    dealer,
    vul,
    hands,
    players,
    auction,
    playCards,
    playLines,
  };
}

export function parseAnyDealInput(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) throw new Error('Paste a PBN deal, BBO LIN string, or BBO Hand Viewer URL.');

  // 0. Bridge Winners {handviewer ...} embed code
  const bwMatch = raw.match(/^\{handviewer\s+([^}]+)\}$/i);
  if (bwMatch) {
    const parsed = parseHandViewerParams(bwMatch[1].trim());
    if (parsed) return parsed;
  }

  // 1. Full URL or bare query string (?lin=... or ?n=...&s=...)
  if (/^https?:\/\//i.test(raw)) {
    const url = new URL(raw);
    const parsed = parseHandViewerParams(url.searchParams);
    if (parsed) return parsed;
  } else if (/^\??(?:lin|n|e|s|w)=/i.test(raw) && raw.includes('=')) {
    const parsed = parseHandViewerParams(raw);
    if (parsed) return parsed;
  }

  // 2. BBO LIN string
  if (raw.includes('md|')) {
    return parseLinString(raw);
  }

  // 3. PBN format
  if (raw.includes('[Deal ')) {
    return parsePbnString(raw);
  }

  throw new Error('Unrecognized format. Paste a PBN block ([Deal "N:..."]), BBO LIN (md|...|), or BBO Hand Viewer URL.');
}

function parseLinString(lin) {
  const tokens = lin.split('|');
  const hands = emptyHands();
  let dealer = 'N';
  let vul = 'None';
  const players = { N: 'North', E: 'East', S: 'South', W: 'West' };
  const auction = [];
  const playCards = [];
  let title = 'Imported LIN Deal';

  const linDealerMap = { 1: 'S', 2: 'W', 3: 'N', 4: 'E' };

  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const tag = tokens[i].trim().toLowerCase();
    const val = tokens[i + 1];

    if (tag === 'pn') {
      const names = val.split(',');
      if (names[0]) players.S = names[0].trim();
      if (names[1]) players.W = names[1].trim();
      if (names[2]) players.N = names[2].trim();
      if (names[3]) players.E = names[3].trim();
    } else if (tag === 'ah') {
      title = val.trim() || title;
    } else if (tag === 'sv') {
      vul = normalizeVul(val);
    } else if (tag === 'md') {
      dealer = linDealerMap[val[0]] || 'N';
      const parts = val.slice(1).split(',');
      const order = ['S', 'W', 'N', 'E'];
      order.forEach((seat, idx) => {
        if (parts[idx] && parts[idx].trim()) {
          hands[seat] = parseHandChunk(parts[idx]);
        }
      });
      if (handCardCount(hands.E) === 0) {
        const rem = remainingDeck(hands);
        if (rem.length === 13) hands.E = sortCardsList(rem);
      }
    } else if (tag === 'mb') {
      const alerted = val.includes('!');
      const call = normalizeCallToken(val);
      if (call) auction.push({ call, alert: alerted, meaning: '' });
    } else if (tag === 'an') {
      if (auction.length > 0) {
        auction[auction.length - 1].alert = true;
        auction[auction.length - 1].meaning = val.trim();
      }
    } else if (tag === 'pc') {
      const c = val.trim().toUpperCase().replace('10', 'T');
      if (c.length === 2 && SUITS.includes(c[0]) && RANKS.includes(c[1])) {
        playCards.push(c);
      }
    }
  }

  return { title, dealer, vul, hands, players, auction, playCards };
}

function parsePbnString(pbn) {
  const tags = {};
  const auctionLines = [];
  const playLines = [];
  let section = null;

  for (const rawLine of pbn.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('%')) continue;
    const m = line.match(/^\[(\w+)\s+"([^"]*)"\]$/);
    if (m) {
      const k = m[1].toLowerCase();
      tags[k] = m[2];
      section = k === 'auction' ? 'auction' : (k === 'play' ? 'play' : null);
      continue;
    }
    if (section === 'auction') auctionLines.push(line);
    else if (section === 'play') playLines.push(line);
  }

  const dealStr = tags.deal || '';
  const dm = dealStr.match(/^([NESW]):(.+)$/i);
  if (!dm) throw new Error('Invalid PBN [Deal] tag.');
  const firstIdx = SEATS.indexOf(dm[1].toUpperCase());
  const parts = dm[2].trim().split(/\s+/);
  if (parts.length !== 4) throw new Error('PBN [Deal] must contain 4 hands.');

  const hands = emptyHands();
  for (let i = 0; i < 4; i++) {
    const seat = SEATS[(firstIdx + i) % 4];
    hands[seat] = parseHandChunk(parts[i]);
  }

  const rawDealer = (tags.dealer || 'N').toUpperCase();
  const dealer = SEATS.includes(rawDealer) ? rawDealer : 'N';
  const vul = normalizeVul(tags.vulnerable);
  const auction = [];
  for (const tok of auctionLines.join(' ').split(/\s+/)) {
    if (!tok || tok === '*' || tok.startsWith('=')) continue;
    const c = normalizeCallToken(tok);
    if (c) auction.push({ call: c, alert: false, meaning: '' });
  }

  // Parse PBN play matrix (columns correspond to Play leader, LHO, partner, RHO)
  const playCards = [];
  if (playLines.length > 0 && tags.play) {
    const evalSt = evaluateAuction(dealer, auction);
    if (evalSt.complete && evalSt.contract && !evalSt.contract.passedOut) {
      const pbnStartSeat = tags.play.toUpperCase();
      let trickLeader = evalSt.contract.openingLeader;
      for (const line of playLines) {
        const cols = line.split(/\s+/).filter((t) => t && t !== '*' && t !== '-');
        if (cols.length === 0) continue;
        // Reorder from PBN column order (starting at pbnStartSeat) to trick play order (starting at trickLeader)
        const offset = (SEATS.indexOf(trickLeader) - SEATS.indexOf(pbnStartSeat) + 4) % 4;
        const ordered = [];
        for (let i = 0; i < cols.length; i++) {
          const card = cols[(offset + i) % cols.length]?.toUpperCase().replace('10', 'T');
          if (card && card.length === 2 && SUITS.includes(card[0]) && RANKS.includes(card[1])) {
            ordered.push({ seat: SEATS[(SEATS.indexOf(trickLeader) + i) % 4], card });
            playCards.push(card);
          }
        }
        if (ordered.length === 4) {
          trickLeader = determineTrickWinner(ordered, evalSt.contract.strain);
        }
      }
    }
  }

  return {
    title: tags.event || (tags.board ? `Board ${tags.board}` : 'Imported PBN Deal'),
    dealer,
    vul,
    hands,
    players: {
      N: tags.north || 'North',
      E: tags.east || 'East',
      S: tags.south || 'South',
      W: tags.west || 'West',
    },
    auction,
    playCards,
  };
}

export function exportToBboLin({ title, dealer, vul, hands, players, auction, contract }, playedCards = []) {
  const dealerDigit = { S: '1', W: '2', N: '3', E: '4' }[dealer] || '3';
  const vulCode = { None: 'o', NS: 'n', EW: 'e', Both: 'b' }[vul] || 'o';
  const linHand = (seat) => SUITS.map((s) => `${s}${(hands[seat]?.[s] || []).join('')}`).join('');

  const parts = [
    `pn|${players?.S || 'South'},${players?.W || 'West'},${players?.N || 'North'},${players?.E || 'East'}`,
    `st|`,
    `md|${dealerDigit}${linHand('S')},${linHand('W')},${linHand('N')},`,
    `rh|`,
    `ah|${(title || 'Board 1').replace(/\|/g, ' ')}`,
    `sv|${vulCode}`,
  ];

  // If auction exists, emit auction; if Quick Contract was used without auction, synthesize a minimal auction
  let calls = auction || [];
  if (calls.length === 0 && contract && !contract.passedOut) {
    calls = [];
    let cur = dealer;
    while (cur !== contract.declarer) {
      calls.push({ call: 'P', alert: false, meaning: '' });
      cur = nextSeat(cur);
    }
    calls.push({ call: contract.bid, alert: false, meaning: '' });
    if (contract.doubled || contract.redoubled) {
      calls.push({ call: 'X', alert: false, meaning: '' });
      if (contract.redoubled) calls.push({ call: 'XX', alert: false, meaning: '' });
    }
    calls.push({ call: 'P' }, { call: 'P' }, { call: 'P' });
  }

  for (const e of calls) {
    const c = e.call === 'P' ? 'p' : (e.call === 'X' ? 'd' : (e.call === 'XX' ? 'r' : e.call.replace('NT', 'N')));
    parts.push(`mb|${c}${e.alert ? '!' : ''}`);
    if (e.meaning) parts.push(`an|${e.meaning.replace(/\|/g, ' ')}`);
  }

  for (const card of playedCards) {
    parts.push(`pc|${card}`);
  }
  parts.push('pg||');
  return parts.join('|');
}

export function exportToHandViewerParams({ boardNumber, dealer, vul, hands, players, auction, contract }, playedCards = [], { encodeForUrl = true } = {}) {
  const parts = [];
  for (const seat of SEATS) {
    const hand = hands[seat] || {};
    const hStr = SUITS
      .map((s) => ((hand[s] || []).length ? `${s.toLowerCase()}${hand[s].join('').toLowerCase()}` : ''))
      .join('');
    if (hStr) parts.push(`${seat.toLowerCase()}=${hStr}`);
  }

  for (const seat of SEATS) {
    const nm = (players?.[seat] || '').trim();
    if (nm && nm.toLowerCase() !== SEAT_NAMES[seat].toLowerCase()) {
      const safeNm = nm.replace(/[&{}]/g, ' ').trim();
      parts.push(`${seat.toLowerCase()}n=${encodeForUrl ? encodeURIComponent(safeNm) : safeNm}`);
    }
  }

  if (boardNumber) parts.push(`b=${boardNumber}`);
  parts.push(`d=${(dealer || 'N').toLowerCase()}`);
  const vulMap = { None: 'o', NS: 'n', EW: 'e', Both: 'b' };
  parts.push(`v=${vulMap[vul] || 'o'}`);

  let calls = auction || [];
  if (calls.length === 0 && contract && !contract.passedOut) {
    calls = [];
    let cur = dealer;
    while (cur !== contract.declarer) {
      calls.push({ call: 'P', alert: false, meaning: '' });
      cur = nextSeat(cur);
    }
    calls.push({ call: contract.bid, alert: false, meaning: '' });
    if (contract.doubled || contract.redoubled) {
      calls.push({ call: 'X', alert: false, meaning: '' });
      if (contract.redoubled) calls.push({ call: 'XX', alert: false, meaning: '' });
    }
    calls.push({ call: 'P' }, { call: 'P' }, { call: 'P' });
  }

  if (calls.length > 0) {
    const aStr = calls.map((e) => {
      const c = e.call === 'P' ? 'p' : (e.call === 'X' ? 'd' : (e.call === 'XX' ? 'r' : e.call.replace('NT', 'n').toLowerCase()));
      const cleanMeaning = (e.meaning || '').replace(/[()&{}]/g, '').replace(/[–—]/g, '-').trim();
      const note = cleanMeaning ? `(${encodeForUrl ? encodeURIComponent(cleanMeaning) : cleanMeaning})` : '';
      return `${c}${note}`;
    }).join('');
    parts.push(`a=${aStr}`);
  }

  if (playedCards && playedCards.length > 0) {
    parts.push(`p=${playedCards.map((c) => c.toLowerCase()).join('')}`);
  }

  return parts.join('&');
}

export function exportToBridgeWinnersCode(dealState, playedCards = []) {
  return `{handviewer ${exportToHandViewerParams(dealState, playedCards, { encodeForUrl: false })}}`;
}

export function exportToIntoBridgeUrl(dealState, playedCards = []) {
  const lin = exportToBboLin(dealState, playedCards);
  return `https://play.intobridge.com/hand?lin=${encodeURIComponent(lin)}`;
}

export function exportToBboUrl(dealState, playedCards = []) {
  const lin = exportToBboLin(dealState, playedCards);
  return `https://www.bridgebase.com/tools/handviewer.html?lin=${encodeURIComponent(lin)}`;
}

export function exportToPbn({ title, dealer, vul, hands, players, auction, contract }, playedCards = []) {
  const pbnVul = vul === 'Both' ? 'All' : vul;
  const lines = [
    '% PBN 2.1',
    `[Event "${(title || 'Bridge Hand Studio').replace(/"/g, "'")}"]`,
    `[Dealer "${dealer}"]`,
    `[Vulnerable "${pbnVul}"]`,
    `[North "${players?.N || 'North'}"]`,
    `[East "${players?.E || 'East'}"]`,
    `[South "${players?.S || 'South'}"]`,
    `[West "${players?.W || 'West'}"]`,
    `[Deal "${handsToPbn(hands)}"]`,
  ];

  if (contract) {
    if (contract.passedOut) {
      lines.push('[Contract "Pass"]');
    } else {
      const suffix = contract.redoubled ? 'XX' : (contract.doubled ? 'X' : '');
      lines.push(`[Declarer "${contract.declarer}"]`);
      lines.push(`[Contract "${contract.bid}${suffix}"]`);
    }
  }

  if (auction && auction.length > 0) {
    lines.push(`[Auction "${dealer}"]`);
    const tokens = auction.map((e) => (e.call === 'P' ? 'Pass' : e.call));
    for (let i = 0; i < tokens.length; i += 4) {
      lines.push(tokens.slice(i, i + 4).join(' '));
    }
  }

  if (contract && !contract.passedOut && playedCards.length > 0) {
    lines.push(`[Play "${contract.openingLeader}"]`);
    const st = computePlayState(hands, contract, playedCards);
    const leaderOrder = [
      contract.openingLeader,
      nextSeat(contract.openingLeader),
      partnerSeat(contract.openingLeader),
      nextSeat(partnerSeat(contract.openingLeader)),
    ];
    for (const tr of st.completedTricks) {
      const bySeat = {};
      tr.plays.forEach((p) => { bySeat[p.seat] = p.card; });
      lines.push(leaderOrder.map((s) => bySeat[s] || '-').join(' '));
    }
    if (st.currentTrick.plays.length > 0) {
      const bySeat = {};
      st.currentTrick.plays.forEach((p) => { bySeat[p.seat] = p.card; });
      lines.push(leaderOrder.map((s) => bySeat[s] || '-').join(' '));
    }
  }

  return lines.join('\n') + '\n';
}
