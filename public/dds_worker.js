import { loadDds, Dds, Trump, Direction, Vulnerable } from './dds/api.js';

let ddsPromise = null;

async function getDds() {
  if (!ddsPromise) {
    ddsPromise = loadDds().then((mod) => new Dds(mod));
  }
  return ddsPromise;
}

const SEAT_TO_DIR = {
  N: Direction.North,
  E: Direction.East,
  S: Direction.South,
  W: Direction.West,
};

const STRAIN_TO_TRUMP = {
  S: Trump.Spades,
  H: Trump.Hearts,
  D: Trump.Diamonds,
  C: Trump.Clubs,
  NT: Trump.NoTrump,
};

const VUL_TO_DDS = {
  None: Vulnerable.None,
  Both: Vulnerable.Both,
  NS: Vulnerable.NorthSouth,
  EW: Vulnerable.EastWest,
};

const SUIT_CHAR_TO_NUM = { S: 0, H: 1, D: 2, C: 3 };
const SUIT_NUM_TO_CHAR = ['S', 'H', 'D', 'C'];
const RANK_CHAR_TO_NUM = {
  A: 14, K: 13, Q: 12, J: 11, T: 10,
  9: 9, 8: 8, 7: 7, 6: 6, 5: 5, 4: 4, 3: 3, 2: 2,
};
const RANK_NUM_TO_CHAR = {
  14: 'A', 13: 'K', 12: 'Q', 11: 'J', 10: 'T',
  9: '9', 8: '8', 7: '7', 6: '6', 5: '5', 4: '4', 3: '3', 2: '2',
};

function expandCardScores(ft, { declarerWonSoFar, completedTricks, isDeclarerSideToPlay }) {
  const remainingTricks = 13 - completedTricks;
  const byCard = {};

  for (let i = 0; i < ft.cards; i++) {
    const suitChar = SUIT_NUM_TO_CHAR[ft.suit[i]];
    const rankChar = RANK_NUM_TO_CHAR[ft.rank[i]];
    const sideRemainingTricks = ft.score[i];
    const totalDeclarerTricks = isDeclarerSideToPlay
      ? declarerWonSoFar + sideRemainingTricks
      : declarerWonSoFar + (remainingTricks - sideRemainingTricks);

    if (suitChar && rankChar) {
      byCard[`${suitChar}${rankChar}`] = totalDeclarerTricks;
    }
    const eqMask = ft.equals[i] || 0;
    if (eqMask && suitChar) {
      for (let r = 2; r <= 14; r++) {
        if ((eqMask & (1 << r)) !== 0) {
          const eqChar = RANK_NUM_TO_CHAR[r];
          if (eqChar) byCard[`${suitChar}${eqChar}`] = totalDeclarerTricks;
        }
      }
    }
  }
  return byCard;
}

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  const { id, type } = msg;

  try {
    const dds = await getDds();

    if (type === 'table') {
      const { pbn, dealer, vul } = msg;
      const ddTable = dds.CalcDDTablePBN({ cards: pbn });
      const par = dds.DealerPar(
        ddTable,
        SEAT_TO_DIR[dealer] ?? Direction.North,
        VUL_TO_DDS[vul] ?? Vulnerable.None
      );

      const tricks = {
        N: {
          C: ddTable.resTable[Trump.Clubs][Direction.North],
          D: ddTable.resTable[Trump.Diamonds][Direction.North],
          H: ddTable.resTable[Trump.Hearts][Direction.North],
          S: ddTable.resTable[Trump.Spades][Direction.North],
          NT: ddTable.resTable[Trump.NoTrump][Direction.North],
        },
        S: {
          C: ddTable.resTable[Trump.Clubs][Direction.South],
          D: ddTable.resTable[Trump.Diamonds][Direction.South],
          H: ddTable.resTable[Trump.Hearts][Direction.South],
          S: ddTable.resTable[Trump.Spades][Direction.South],
          NT: ddTable.resTable[Trump.NoTrump][Direction.South],
        },
        E: {
          C: ddTable.resTable[Trump.Clubs][Direction.East],
          D: ddTable.resTable[Trump.Diamonds][Direction.East],
          H: ddTable.resTable[Trump.Hearts][Direction.East],
          S: ddTable.resTable[Trump.Spades][Direction.East],
          NT: ddTable.resTable[Trump.NoTrump][Direction.East],
        },
        W: {
          C: ddTable.resTable[Trump.Clubs][Direction.West],
          D: ddTable.resTable[Trump.Diamonds][Direction.West],
          H: ddTable.resTable[Trump.Hearts][Direction.West],
          S: ddTable.resTable[Trump.Spades][Direction.West],
          NT: ddTable.resTable[Trump.NoTrump][Direction.West],
        },
      };

      self.postMessage({ id, ok: true, type: 'table', tricks, par });
      return;
    }

    if (type === 'position') {
      const {
        remainPbn,
        strain,
        trickLeader,
        currentTrickCards = [], // e.g. ['SA', 'S4']
        declarerWonSoFar = 0,
        completedTricks = 0,
        isDeclarerSideToPlay = false,
      } = msg;

      const currentTrickSuit = [0, 0, 0];
      const currentTrickRank = [0, 0, 0];
      for (let i = 0; i < Math.min(currentTrickCards.length, 3); i++) {
        const c = currentTrickCards[i];
        currentTrickSuit[i] = SUIT_CHAR_TO_NUM[c[0]] ?? 0;
        currentTrickRank[i] = RANK_CHAR_TO_NUM[c[1]] ?? 0;
      }

      const ft = dds.SolveBoardPBN(
        {
          trump: STRAIN_TO_TRUMP[strain],
          first: SEAT_TO_DIR[trickLeader],
          currentTrickSuit,
          currentTrickRank,
          remainCards: remainPbn,
        },
        -1,
        3,
        1
      );

      const cardTricks = expandCardScores(ft, {
        declarerWonSoFar,
        completedTricks,
        isDeclarerSideToPlay,
      });

      self.postMessage({ id, ok: true, type: 'position', cardTricks });
      return;
    }

    throw new Error(`Unknown DDS worker request type: ${type}`);
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err?.message || String(err),
    });
  }
};
