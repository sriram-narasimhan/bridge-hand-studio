// Built-in Curated Interactive Examples for Bridge Hand Studio
// Every deal is verified for 52 unique cards, legal auctions, and legal What-If play branches.

import {
  emptyHands,
  assignCardToSeat,
  evaluateAuction,
  createEmptyPlayTree,
  playCardInTree,
  renameLineInTree,
  computePlayState,
  getPlayedCardsToNode,
  parseAnyDealInput,
} from './bridge_core.js';

function buildHandsFromPbn(pbnStr) {
  // Format: "N:S.H.D.C S.H.D.C S.H.D.C S.H.D.C"
  const parsed = parseAnyDealInput(`[Deal "${pbnStr}"]`);
  return parsed.hands;
}

function buildTreeWithLines(hands, contract, rootNote, linesSpec) {
  // linesSpec: [{ name, cards: [...], notes?: { [cardIndex1Based]: 'text' } }]
  let tree = createEmptyPlayTree();
  tree.nodes[tree.rootId].note = rootNote || '';

  let firstLeafId = tree.rootId;
  for (let li = 0; li < linesSpec.length; li++) {
    const spec = linesSpec[li];
    let curId = tree.rootId;
    for (let ci = 0; ci < spec.cards.length; ci++) {
      const card = spec.cards[ci];
      const playedSoFar = getPlayedCardsToNode(tree, curId);
      const st = computePlayState(hands, contract, playedSoFar);
      if (!st.legalCards.includes(card)) {
        throw new Error(`Illegal card ${card} at step ${ci + 1} in line "${spec.name}" (toPlay=${st.toPlay}, legal=${st.legalCards.join(',')})`);
      }
      const step = playCardInTree(tree, curId, card, st.toPlay);
      tree = step.tree;
      curId = step.nodeId;
      if (spec.notes && spec.notes[ci + 1]) {
        tree.nodes[curId].note = spec.notes[ci + 1];
      }
    }
    tree = renameLineInTree(tree, curId, spec.name);
    if (li === 0) firstLeafId = curId;
  }

  return { tree, initialNodeId: firstLeafId };
}

export const EXAMPLE_CATALOG = [
  {
    id: 'holdup-3nt',
    category: 'Declarer Play',
    tag: '2 What-If Lines',
    startMode: 'play',
    title: 'The Classic Hold-Up Play (3NT by South)',
    subtitle: 'Duck twice in spades to cut defenders’ communication before finessing diamonds.',
    summary: 'West leads ♠K against 3NT. Compare winning ♠A at trick 1 vs. holding up twice so East runs out of spades before winning ♦K.',
    build() {
      const hands = buildHandsFromPbn(
        'N:843.AJ6.QJT84.A5 75.9843.K63.9874 A62.KQ5.A92.K632 KQJT9.T72.75.QJT'
      );
      const dealer = 'S';
      const vul = 'None';
      const auction = [
        { call: '1NT', alert: false, meaning: '15–17 balanced' },
        { call: 'P', alert: false, meaning: '' },
        { call: '3NT', alert: false, meaning: 'To play' },
        { call: 'P', alert: false, meaning: '' },
        { call: 'P', alert: false, meaning: '' },
        { call: 'P', alert: false, meaning: '' },
      ];
      const contract = evaluateAuction(dealer, auction).contract;
      const { tree } = buildTreeWithLines(
        hands,
        contract,
        'West leads ♠K from ♠KQJT9. Compare the two What-If lines: winning ♠A at trick 1 vs. holding up twice!',
        [
          {
            name: 'Hold Up Twice (Makes!)',
            cards: [
              'SK', 'S3', 'S7', 'S2',
              'SQ', 'S4', 'S5', 'S6',
              'SJ', 'S8', 'H3', 'SA',
              'DA', 'D5', 'D4', 'D3',
              'D9', 'D7', 'DQ', 'DK',
            ],
            notes: {
              1: 'Opening lead: ♠K (top of a 5-card sequence).',
              4: 'Key play #1: Duck ♠A! West has 5 spades, East has only 2.',
              8: 'Key play #2: Duck again! Now East is completely out of spades.',
              12: 'Win the third spade safely—East is now void in spades.',
              20: 'East wins ♦K, but has NO spades left to reach West’s winners. 3NT rolls home!',
            },
          },
          {
            name: 'Win Trick 1 (Down 1)',
            cards: [
              'SK', 'S3', 'S5', 'SA',
              'DA', 'D5', 'D4', 'D3',
              'D9', 'D7', 'DQ', 'DK',
              'S7', 'S2', 'S9', 'S4',
            ],
            notes: {
              4: 'Mistake: Winning ♠A at trick 1 leaves East with a spade to return.',
              12: 'East wins ♦K and still holds ♠7!',
              13: 'East leads ♠7 right to West’s ♠QJT9—defense cashes 4 spades + ♦K for -1!',
            },
          },
        ]
      );
      // Start at trick 1 after opening lead SQ (node n1) so user immediately faces the decision!
      const leadNodeId = tree.nodes[tree.rootId].children[0];
      return {
        id: 'example-holdup-3nt',
        title: 'The Classic Hold-Up Play (3NT by South)',
        boardNumber: 1,
        dealer,
        vul,
        players: { N: 'North', E: 'East', S: 'South', W: 'West' },
        hands,
        auction,
        quickContract: null,
        playTree: tree,
        currentNodeId: leadNodeId,
        description: 'West leads ♠Q against 3NT. Toggle Live DD or compare the two What-If lines to see why ducking twice secures the contract.',
      };
    },
  },
  {
    id: 'trump-safety-6s',
    category: 'Slam & Safety Play',
    tag: '2 What-If Lines',
    startMode: 'play',
    title: 'Trump Safety Play vs. 4-0 Split (6♠ by South)',
    subtitle: 'Cash the right top honor first to guard against East holding all four missing trumps.',
    summary: 'In 6♠ with ♠AK982 opposite ♠Q764, check why cashing ♠A first reveals a 4-0 split in time to finesse East’s ♠JT53.',
    build() {
      const hands = buildHandsFromPbn(
        'N:AK54.AK5.A84.KQ3 JT63.974.T75.J84 Q9872.Q62.632.A5 .JT83.KQJ9.T9762'
      );
      const dealer = 'S';
      const vul = 'NS';
      const auction = [
        { call: '1S', alert: false, meaning: '5+ spades' },
        { call: 'P', alert: false, meaning: '' },
        { call: '2NT', alert: true, meaning: 'Jacoby 2NT — 4+ spades, game-forcing' },
        { call: 'P', alert: false, meaning: '' },
        { call: '4NT', alert: true, meaning: 'RKCB 1430' },
        { call: 'P', alert: false, meaning: '' },
        { call: '5H', alert: true, meaning: '2 keycards without ♠Q' },
        { call: 'P', alert: false, meaning: '' },
        { call: '6S', alert: false, meaning: 'Small slam' },
        { call: 'P', alert: false, meaning: '' },
        { call: 'P', alert: false, meaning: '' },
        { call: 'P', alert: false, meaning: '' },
      ];
      const contract = evaluateAuction(dealer, auction).contract;
      const { tree } = buildTreeWithLines(
        hands,
        contract,
        'West leads ♦K against 6♠. You have 1 unavoidable diamond loser—so you MUST hold trump losers to zero! Which top spade should you cash first?',
        [
          {
            name: 'Cash ♠A First (Safety Play — Makes!)',
            cards: [
              'DK', 'DA', 'D5', 'D2',
              'SA', 'S3', 'S2', 'C2',
              'S4', 'S6', 'S7', 'C6',
              'CA', 'C7', 'C3', 'C4',
              'H2', 'H3', 'HA', 'H4',
              'S5', 'ST', 'SQ', 'C9',
              'S8', 'H8', 'SK', 'SJ',
            ],
            notes: {
              1: 'West leads ♦K. After pitching one diamond on ♣KQ, you still have 1 diamond loser—so you cannot afford a trump loser.',
              5: 'Textbook safety play: Cash ♠A from the shorter holding first! West shows out, revealing East’s ♠JT63.',
              11: 'Lead low from North and finesse East’s ♠JT with South’s ♠7!',
              23: 'Return to dummy and lead ♠5 through East’s ♠JT — zero trump losers, 6♠ makes!',
            },
          },
          {
            name: 'Cash ♠Q First (Down 1)',
            cards: [
              'DK', 'DA', 'D5', 'D2',
              'C3', 'C4', 'CA', 'C2',
              'SQ', 'C6', 'S4', 'S3',
            ],
            notes: {
              9: 'Mistake: Cashing ♠Q from South first! Once West shows out, South only has ♠987 left over East’s ♠JT6—East is now guaranteed a trump trick for -1!',
            },
          },
        ]
      );
      const leadNodeId = tree.nodes[tree.rootId].children[0];
      return {
        id: 'example-trump-safety-6s',
        title: 'Trump Safety Play vs. 4-0 Split (6♠ by South)',
        boardNumber: 2,
        dealer,
        vul,
        players: { N: 'North', E: 'East', S: 'South', W: 'West' },
        hands,
        auction,
        quickContract: null,
        playTree: tree,
        currentNodeId: leadNodeId,
        description: 'Classic slam safety play: see how cashing the Ace from the longer trump hand guards against a 4-0 split in East.',
      };
    },
  },
  {
    id: 'endplay-4s',
    category: 'Endplay & Throw-In',
    tag: '2 What-If Lines',
    startMode: 'play',
    title: 'Elimination & Throw-In (4♠ by South)',
    subtitle: 'Strip hearts and diamonds, then throw East in to break clubs or concede a ruff-and-sluff.',
    summary: 'In 4♠, you face a club guess with ♣AJ9 opposite ♣K74 (missing ♣Q). Eliminate red suits and force the defense to play clubs for you!',
    build() {
      const hands = buildHandsFromPbn(
        'N:KJ64.A84.A94.K74 85.KQJ9.KT83.QT2 AQT93.652.Q62.A9 72.T73.J75.J8653'
      );
      const dealer = 'S';
      const vul = 'EW';
      const auction = [
        { call: '1S', alert: false, meaning: '5+ spades' },
        { call: 'P', alert: false, meaning: '' },
        { call: '3S', alert: false, meaning: 'Limit raise' },
        { call: 'P', alert: false, meaning: '' },
        { call: '4S', alert: false, meaning: 'Game' },
        { call: 'P', alert: false, meaning: '' },
        { call: 'P', alert: false, meaning: '' },
        { call: 'P', alert: false, meaning: '' },
      ];
      const contract = evaluateAuction(dealer, auction).contract;
      const { tree } = buildTreeWithLines(
        hands,
        contract,
        'West leads ♥3 against 4♠. Touch diamonds yourself and you lose 2 hearts + 2 diamonds (-1). Instead, strip clubs and throw East in with a heart!',
        [
          {
            name: 'Strip Clubs & Endplay East (Makes!)',
            cards: [
              'H3', 'HA', 'H9', 'H2',
              'S4', 'S5', 'SA', 'S2',
              'S3', 'S7', 'SJ', 'S8',
              'C4', 'C2', 'CA', 'C3',
              'C9', 'C5', 'CK', 'CT',
              'C7', 'CQ', 'S9', 'C6',
              'H5', 'H7', 'H4', 'HJ',
            ],
            notes: {
              1: 'West leads ♥3; dummy wins ♥A.',
              12: 'Trumps are drawn in 2 rounds.',
              23: 'All clubs are eliminated by ruffing the 3rd round in South!',
              28: 'Exit a heart! East wins ♥J and ♥Q, then is endplayed: leading a diamond gives South’s ♦Q a free trick, and leading a heart concedes a ruff-and-sluff!',
            },
          },
          {
            name: 'Lead Diamonds Yourself (Down 1)',
            cards: [
              'H3', 'HA', 'H9', 'H2',
              'S4', 'S5', 'SA', 'S2',
              'D2', 'D5', 'D9', 'DT',
            ],
            notes: {
              9: 'Mistake: Breaking the frozen diamond suit yourself! East wins ♦T, still holds ♦K, and West holds ♦J—defense takes 2 diamonds + 2 hearts for -1!',
            },
          },
        ]
      );
      const leadNodeId = tree.nodes[tree.rootId].children[0];
      return {
        id: 'example-endplay-4s',
        title: 'Elimination & Throw-In (4♠ by South)',
        boardNumber: 3,
        dealer,
        vul,
        players: { N: 'North', E: 'East', S: 'South', W: 'West' },
        hands,
        auction,
        quickContract: null,
        playTree: tree,
        currentNodeId: leadNodeId,
        description: 'Draw trumps, eliminate diamonds, and throw East in with the third diamond to force a favorable return.',
      };
    },
  },
  {
    id: 'defensive-duck-3nt',
    category: 'Defense',
    tag: '2 What-If Lines',
    startMode: 'play',
    title: 'Defense: Strand Dummy’s Clubs (3NT by South)',
    subtitle: 'East must duck ♣A twice to sever dummy’s only entry to a long running club suit.',
    summary: 'Dummy holds ♣KQJ95 with zero side entries, and South holds ♣82. Watch Live DD from East’s seat as East ducks twice to defeat 3NT!',
    build() {
      const hands = buildHandsFromPbn(
        'N:963.754.872.KQJ9 QT5.K96.KT64.A74 AJ4.AQ83.AQ9.852 K872.JT2.J53.T63'
      );
      const dealer = 'S';
      const vul = 'Both';
      const auction = [
        { call: '1NT', alert: false, meaning: '15–17 NT' },
        { call: 'P', alert: false, meaning: '' },
        { call: '2NT', alert: false, meaning: 'Invitational' },
        { call: 'P', alert: false, meaning: '' },
        { call: '3NT', alert: false, meaning: 'Accepts with 17 HCP' },
        { call: 'P', alert: false, meaning: '' },
        { call: 'P', alert: false, meaning: '' },
        { call: 'P', alert: false, meaning: '' },
      ];
      const contract = evaluateAuction(dealer, auction).contract;
      const { tree } = buildTreeWithLines(
        hands,
        contract,
        'West leads ♠2 against 3NT. South wins ♠J and immediately attacks dummy’s clubs—what should East do with ♣A74?',
        [
          {
            name: 'East Ducks Twice (Defeats 3NT!)',
            cards: [
              'S2', 'S3', 'SQ', 'SA',
              'C2', 'C3', 'CJ', 'C4',
              'CK', 'C7', 'C5', 'C6',
              'C9', 'CA', 'C8', 'CT',
            ],
            notes: {
              4: 'South wins ♠A and starts clubs right away.',
              8: 'Great defense #1: East smoothly ducks ♣A!',
              10: 'Great defense #2: East ducks a second time—now South has only one club left.',
              14: 'East wins the third club cleanly, leaving dummy’s ♣Q stranded forever!',
            },
          },
          {
            name: 'East Wins ♣A Too Early (3NT Makes)',
            cards: [
              'S2', 'S3', 'SQ', 'SA',
              'C2', 'C3', 'CJ', 'CA',
            ],
            notes: {
              8: 'Mistake: Taking ♣A on round 1 gives South two club entries (♣8 and ♣5) to enjoy all of dummy’s clubs!',
            },
          },
        ]
      );
      // Position right before East's club decision (after C2, C3, CJ) -> 7th card
      const path = [];
      let cur = tree.nodes[tree.rootId];
      for (let i = 0; i < 7 && cur.children.length; i++) {
        cur = tree.nodes[cur.children[0]];
        path.push(cur.id);
      }
      return {
        id: 'example-defensive-duck-3nt',
        title: 'Defense: Strand Dummy’s Clubs (3NT by South)',
        boardNumber: 4,
        dealer,
        vul,
        players: { N: 'North', E: 'East', S: 'South', W: 'West' },
        hands,
        auction,
        quickContract: null,
        playTree: tree,
        currentNodeId: cur.id,
        description: 'Step into East’s shoes on trick 2! Notice how Live DD shows green on low clubs (ducking) and red on ♣A.',
      };
    },
  },
  {
    id: 'bidding-workshop',
    category: 'Auction Practice',
    tag: 'Starts at Auction',
    startMode: 'auction',
    title: 'Slam Bidding Workshop (Start at Auction)',
    subtitle: 'Full 52-card deal with a 32-HCP North–South slam hand ready for bidding & alerts.',
    summary: 'Opens directly in 2. Auction with North to deal. Practice entering a slam auction with alerts, then jump to Play to verify against Double-Dummy Par!',
    build() {
      const hands = buildHandsFromPbn(
        'N:AKQ74.K6.AQ83.A4 83.J9853.952.QT8 JT952.AQ4.KJ7.K6 6.T72.T64.J97532'
      );
      return {
        id: 'example-bidding-workshop',
        title: 'Slam Bidding Workshop (Start at Auction)',
        boardNumber: 5,
        dealer: 'N',
        vul: 'NS',
        players: { N: 'North', E: 'East', S: 'South', W: 'West' },
        hands,
        auction: [],
        quickContract: null,
        playTree: createEmptyPlayTree(),
        currentNodeId: 'n0',
        description: 'Can North–South bid the grand slam (7♠ or 7NT)? Enter your partnership’s auction with alerts, then check Play & Makeable Contracts!',
      };
    },
  },
  {
    id: 'partial-deal-builder',
    category: 'Deal Builder',
    tag: 'Drag & Drop / Auto-Fill',
    startMode: 'edit',
    title: 'Deal Builder Starter (26/52 Cards Dealt)',
    subtitle: 'North and South hands pre-loaded—drag cards to East/West or click Auto-Fill Remaining.',
    summary: 'Opens in 1. Edit Deal with North–South already dealt so you can try dragging cards onto East/West or testing Auto-Fill Remaining.',
    build() {
      let hands = emptyHands();
      const northCards = ['SA', 'SK', 'S9', 'S4', 'HA', 'H8', 'H3', 'DK', 'D7', 'D2', 'CA', 'C9', 'C5'];
      const southCards = ['SQ', 'SJ', 'S7', 'S5', 'S2', 'HK', 'HQ', 'H6', 'DA', 'D8', 'D4', 'CK', 'C6'];
      for (const c of northCards) hands = assignCardToSeat(hands, c, 'N').hands;
      for (const c of southCards) hands = assignCardToSeat(hands, c, 'S').hands;
      return {
        id: 'example-partial-deal-builder',
        title: 'Deal Builder Starter (26/52 Cards Dealt)',
        boardNumber: 6,
        dealer: 'N',
        vul: 'None',
        players: { N: 'North', E: 'East', S: 'South', W: 'West' },
        hands,
        auction: [],
        quickContract: null,
        playTree: createEmptyPlayTree(),
        currentNodeId: 'n0',
        description: 'North and South are dealt (26/52 cards). Drag cards from the deck into East and West, or click ✨ Auto-Fill Remaining (26).',
      };
    },
  },
];

export function getExampleById(id) {
  return EXAMPLE_CATALOG.find((ex) => ex.id === id) || null;
}
