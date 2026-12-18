import {
  SUITS,
  RANKS,
  SEATS,
  STRAINS,
  SUIT_SYMBOLS,
  SEAT_NAMES,
  emptyHands,
  handCardCount,
  totalDealtCards,
  isFullDeal,
  handHcp,
  cardOwnerMap,
  assignCardToSeat,
  removeCardFromSeat,
  dealRandomHands,
  autoFillRemaining,
  rotateHands,
  swapSeats,
  handsToPbn,
  buildContractObject,
  evaluateAuction,
  legalCalls,
  createEmptyPlayTree,
  getPathNodes,
  getPlayedCardsToNode,
  playCardInTree,
  deleteBranchFromNode,
  listAllLines,
  renameLineInTree,
  computePlayState,
  parseHandViewerParams,
  parseAnyDealInput,
  exportToBboLin,
  exportToBboUrl,
  exportToBridgeWinnersCode,
  exportToIntoBridgeUrl,
  exportToPbn,
} from './bridge_core.js';

import {
  randomId,
  createBlankDeal,
  createSampleDeal,
  listSavedDeals,
  saveDealToLibrary,
  deleteDealFromLibrary,
  encodeDealToShareUrl,
  decodeDealFromShareHash,
} from './storage.js';

import { getCardImageUri } from './card_svg.js';
import { EXAMPLE_CATALOG, getExampleById } from './examples.js';
import {
  subscribeAuth,
  signInWithGoogle,
  signInWithEmail,
  signUpWithEmail,
  sendPasswordReset,
  signOutUser,
  friendlyAuthError,
  subscribeCloudDeals,
  saveCloudDeal,
  deleteCloudDeal,
} from './firebase_client.js';

const AUCTION_COLS = ['W', 'N', 'E', 'S'];
const CARD_IMG_PREF_KEY = 'bhs_card_images_v1';

function loadCardImagesPref() {
  try {
    return window.localStorage.getItem(CARD_IMG_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

function saveCardImagesPref(val) {
  try {
    window.localStorage.setItem(CARD_IMG_PREF_KEY, val ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function overlapForCount(count, isPlay = false) {
  if (isPlay) {
    if (count >= 10) return '-28px';
    if (count >= 8) return '-24px';
    if (count >= 6) return '-19px';
    return '-14px';
  }
  if (count >= 10) return '-26px';
  if (count >= 8) return '-22px';
  if (count >= 6) return '-19px';
  return '-15px';
}

const state = {
  mode: 'library', // 'library' | 'edit' | 'auction' | 'play' | 'export'
  fourColor: true,
  cardImages: loadCardImagesPref(),
  editSeat: 'N',
  editingLineLeafId: null,
  liveDdEnabled: true,
  ddShowTricks: false,
  deal: null,
  savedSnapshot: null,
  isInitialBlank: false,
  user: null,
  authReady: false,
  cloudDeals: [],
  cloudLoading: false,
  cloudError: null,
  ddTableCache: {}, // pbn -> { tricks, par }
  ddPosCache: {}, // posKey -> { cardTricks }
  ddPosPending: null,
};

let unsubCloudDeals = null;

const $app = document.getElementById('app');
const $unsavedPill = document.getElementById('unsaved-pill');
const $modalRoot = document.getElementById('modal-root');
const $authSlot = document.getElementById('auth-slot');

function dealContentSnapshot(deal) {
  if (!deal) return '';
  return JSON.stringify({
    title: deal.title || '',
    boardNumber: deal.boardNumber || 1,
    dealer: deal.dealer || 'N',
    vul: deal.vul || 'None',
    players: deal.players || {},
    hands: deal.hands || {},
    auction: deal.auction || [],
    quickContract: deal.quickContract || null,
    playTree: deal.playTree || null,
    description: deal.description || '',
  });
}

function markDealClean() {
  state.savedSnapshot = dealContentSnapshot(state.deal);
  syncUnsavedIndicator();
}

function isDealDirty() {
  if (!state.deal || state.savedSnapshot === null) return false;
  return dealContentSnapshot(state.deal) !== state.savedSnapshot;
}

function syncUnsavedIndicator() {
  if (!$unsavedPill) return;
  $unsavedPill.classList.toggle('hidden', !isDealDirty());
}

function confirmUnsavedChanges(actionLabel, onProceed) {
  if (!isDealDirty()) {
    onProceed();
    return;
  }

  const dealName = state.deal?.title || 'Current Deal';
  $modalRoot.innerHTML = `
    <div class="modal-backdrop" id="unsaved-backdrop">
      <div class="modal-card" style="max-width:460px;">
        <div class="modal-header">
          <h3 class="card-title">⚠️ Unsaved Changes</h3>
          <button class="modal-close" id="unsaved-close">×</button>
        </div>
        <p style="font-size:13.5px; color:var(--text); margin-top:0;">
          <strong>${esc(dealName)}</strong> has unsaved changes. Before you ${esc(actionLabel)}, what would you like to do?
        </p>
        <div style="display:flex; flex-direction:column; gap:8px; margin-top:16px;">
          <button type="button" id="unsaved-save-continue" class="btn btn-primary" style="width:100%;">
            💾 Save Changes &amp; Continue
          </button>
          <button type="button" id="unsaved-discard" class="btn btn-danger" style="width:100%;">
            Discard Unsaved Changes
          </button>
          <button type="button" id="unsaved-keep-editing" class="btn btn-secondary" style="width:100%;">
            Keep Editing Current Deal
          </button>
        </div>
      </div>
    </div>
  `;

  const close = () => { $modalRoot.innerHTML = ''; };
  document.getElementById('unsaved-close').addEventListener('click', close);
  document.getElementById('unsaved-keep-editing').addEventListener('click', close);
  document.getElementById('unsaved-backdrop').addEventListener('click', (ev) => {
    if (ev.target.id === 'unsaved-backdrop') close();
  });

  document.getElementById('unsaved-discard').addEventListener('click', () => {
    close();
    onProceed();
  });

  document.getElementById('unsaved-save-continue').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Saving…';
    const ok = await persistCurrentDeal();
    if (ok) {
      close();
      onProceed();
    } else {
      btn.disabled = false;
      btn.textContent = '💾 Save Changes & Continue';
    }
  });
}

function isDuplicateDealTitle(title, currentDealId) {
  const norm = String(title || '').trim().toLowerCase();
  if (!norm) return false;
  return getActiveLibraryDeals().some(
    (item) => item.id !== currentDealId && String(item.title || '').trim().toLowerCase() === norm
  );
}

function startNewBlankDeal() {
  confirmUnsavedChanges('start a new blank deal', () => {
    state.deal = createBlankDeal(getAllKnownDealsForNumbering());
    state.isInitialBlank = false;
    state.editSeat = 'N';
    state.editingLineLeafId = null;
    markDealClean();
    switchMode('edit');
  });
}

function getActiveLibraryDeals() {
  return state.user ? state.cloudDeals : listSavedDeals();
}

function getAllKnownDealsForNumbering() {
  const arr = [...state.cloudDeals, ...listSavedDeals()];
  if (state.deal) arr.push(state.deal);
  return arr;
}

async function persistCurrentDeal() {
  if (!state.deal) return false;
  const trimmedTitle = String(state.deal.title || '').trim();
  if (!trimmedTitle) {
    showToast('Deal name cannot be empty. Please enter a title.', 'error');
    return false;
  }
  state.deal.title = trimmedTitle;

  const needsNewId = !state.deal.id || state.deal.id.startsWith('example-') || state.deal.id.startsWith('sample-') || state.deal.id.startsWith('shared-');
  const effectiveId = needsNewId ? null : state.deal.id;
  if (isDuplicateDealTitle(trimmedTitle, effectiveId)) {
    showToast(`A deal named "${trimmedTitle}" already exists. Please use a unique name.`, 'error');
    return false;
  }

  if (state.user) {
    try {
      const existing = state.cloudDeals.find((x) => x.id === state.deal.id);
      if (needsNewId) state.deal.id = randomId('deal');
      const savedDoc = await saveCloudDeal(state.user.uid, state.deal, existing?.createdAt || null);
      state.deal = { ...state.deal, id: savedDoc.id, createdAt: savedDoc.createdAt, updatedAt: savedDoc.updatedAt };
      state.isInitialBlank = false;
      markDealClean();
      showToast(`Saved "${state.deal.title}" to Cloud!`, 'success');
      if (state.mode === 'library' || state.mode === 'export') render();
      return true;
    } catch (err) {
      showToast(`Cloud save failed: ${err.message}`, 'error');
      return false;
    }
  } else {
    state.deal = saveDealToLibrary(state.deal);
    state.isInitialBlank = false;
    markDealClean();
    showToast(`Saved "${state.deal.title}" locally! (Sign in to sync across devices)`, 'success');
    if (state.mode === 'library' || state.mode === 'export') render();
    return true;
  }
}

function renderAuthSlot() {
  if (!$authSlot) return;
  if (!state.user) {
    $authSlot.innerHTML = `<button id="btn-open-auth" class="btn btn-ghost btn-sm" title="Sign in with Google or Email to sync saved deals across devices">👤 Sign In</button>`;
    document.getElementById('btn-open-auth').addEventListener('click', () => openAuthModal('signin'));
    return;
  }
  const label = state.user.displayName || state.user.email || 'Signed In';
  $authSlot.innerHTML = `
    <span class="auth-user-chip" title="Signed in as ${esc(state.user.email || label)} — deals sync to Cloud">
      <span class="auth-user-name">☁️ ${esc(label)}</span>
      <button id="btn-sign-out" class="btn btn-ghost btn-sm">Sign Out</button>
    </span>
  `;
  document.getElementById('btn-sign-out').addEventListener('click', async () => {
    try {
      await signOutUser();
      showToast('Signed out.', 'info');
    } catch (err) {
      showToast(friendlyAuthError(err), 'error');
    }
  });
}

// ============================================================
// UTILITIES
// ============================================================

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg, type = 'info') {
  const c = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  c.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

async function copyText(text, label = 'Copied!') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label, 'success');
  } catch {
    window.prompt('Copy text:', text);
  }
}

function formatCardHtml(card) {
  if (!card || card.length < 2) return '';
  const s = card[0];
  const r = card[1] === 'T' ? '10' : card[1];
  return `<span class="suit-${s}">${SUIT_SYMBOLS[s]}</span>${r}`;
}

function formatCallHtml(call) {
  if (!call) return '';
  if (call === 'P') return '<span class="call-pass">Pass</span>';
  if (call === 'X') return '<span class="call-x">X</span>';
  if (call === 'XX') return '<span class="call-xx">XX</span>';
  const lvl = call[0];
  const st = call.slice(1);
  if (st === 'NT') return `<span>${lvl}NT</span>`;
  return `<span>${lvl}<span class="suit-${st}">${SUIT_SYMBOLS[st]}</span></span>`;
}

function formatContractHtml(contract) {
  if (!contract) return 'No contract set';
  if (contract.passedOut) return '<span class="call-pass">Passed Out</span>';
  const suffix = contract.redoubled ? '<span class="call-xx">XX</span>' : (contract.doubled ? '<span class="call-x">X</span>' : '');
  return `${formatCallHtml(contract.bid)}${suffix} by <strong>${SEAT_NAMES[contract.declarer]}</strong>`;
}

function formatParContractHtml(raw) {
  const m = String(raw || '').trim().match(/^([1-7])(S|H|D|C|N)(x)?-([NESW]{1,2})(-[0-9]+)?$/i);
  if (!m) return esc(raw);
  const lvl = m[1];
  const st = m[2].toUpperCase();
  const dbl = m[3] ? '<span class="call-x">X</span>' : '';
  const side = m[4].toUpperCase();
  const down = m[5] ? ` ${m[5]}` : '';
  const strainHtml = st === 'N' ? 'NT' : `<span class="suit-${st}">${SUIT_SYMBOLS[st]}</span>`;
  return `<strong>${lvl}${strainHtml}${dbl}</strong> ${side}${down}`;
}

function formatDelta(tricks, level) {
  const diff = tricks - (6 + level);
  if (diff === 0) return '=';
  return diff > 0 ? `+${diff}` : `${diff}`;
}

function isSeatVul(seat, vul) {
  if (vul === 'Both') return true;
  if (vul === 'NS') return seat === 'N' || seat === 'S';
  if (vul === 'EW') return seat === 'E' || seat === 'W';
  return false;
}

function renderFeltVulBars(vul, dealer) {
  return SEATS.map((s) => {
    const v = isSeatVul(s, vul);
    const isDlr = dealer === s;
    const cls = `felt-vul-edge felt-edge-${s.toLowerCase()} ${v ? 'is-vul' : ''}`;
    return `<div class="${cls}" title="${SEAT_NAMES[s]}: ${v ? 'Vulnerable' : 'Not Vulnerable'}${isDlr ? ' (Dealer)' : ''}"><span>${s}${isDlr ? '•' : ''}</span></div>`;
  }).join('');
}

function renderMiniFeltVul(boardNumber, vul) {
  return `
    <div class="mini-felt-vul" title="Board ${boardNumber || 1} • Vulnerability: ${vul}">
      <span class="mv-bar mv-n ${isSeatVul('N', vul) ? 'is-vul' : ''}"></span>
      <span class="mv-bar mv-e ${isSeatVul('E', vul) ? 'is-vul' : ''}"></span>
      <span class="mv-bar mv-s ${isSeatVul('S', vul) ? 'is-vul' : ''}"></span>
      <span class="mv-bar mv-w ${isSeatVul('W', vul) ? 'is-vul' : ''}"></span>
      <span>#${boardNumber || 1}</span>
    </div>
  `;
}

function getEffectiveContract(deal) {
  if (deal.quickContract) return deal.quickContract;
  const evalSt = evaluateAuction(deal.dealer, deal.auction);
  return evalSt.complete ? evalSt.contract : null;
}

// ============================================================
// LIVE WASM DOUBLE-DUMMY WORKER
// ============================================================

let ddsWorker = null;
let ddsSeq = 0;
const ddsPendingMap = new Map();

function getDdsWorker() {
  if (!ddsWorker) {
    ddsWorker = new Worker('/dds_worker.js', { type: 'module' });
    ddsWorker.onmessage = (ev) => {
      const msg = ev.data || {};
      const resolve = ddsPendingMap.get(msg.id);
      if (resolve) {
        ddsPendingMap.delete(msg.id);
        resolve(msg);
      }
    };
    ddsWorker.onerror = (err) => {
      for (const [, resolve] of ddsPendingMap) {
        resolve({ ok: false, error: err.message || 'DDS worker error' });
      }
      ddsPendingMap.clear();
    };
  }
  return ddsWorker;
}

function callDdsWorker(payload) {
  const id = ++ddsSeq;
  return new Promise((resolve) => {
    ddsPendingMap.set(id, resolve);
    getDdsWorker().postMessage({ id, ...payload });
  });
}

async function ensureDdTable(deal) {
  if (!isFullDeal(deal.hands)) return;
  const pbn = handsToPbn(deal.hands);
  const key = `${pbn}|${deal.dealer}|${deal.vul}`;
  if (state.ddTableCache[key]) return;
  state.ddTableCache[key] = { loading: true };

  const res = await callDdsWorker({ type: 'table', pbn, dealer: deal.dealer, vul: deal.vul });
  state.ddTableCache[key] = res.ok ? res : { error: res.error || 'Solver error' };
  if (state.mode === 'play' || state.mode === 'auction') render();
}

function getPosCacheKey(deal, contract, playState) {
  const curCards = playState.currentTrick.plays.map((p) => p.card).join(',');
  return `${playState.remainPbn}|${contract.strain}|${playState.currentTrick.leader}|${curCards}|${playState.declarerTricks}`;
}

async function ensureDdPosition(deal, contract, playState) {
  if (!state.liveDdEnabled || !playState.ready || playState.isComplete || !isFullDeal(deal.hands)) return;
  const key = getPosCacheKey(deal, contract, playState);
  if (state.ddPosCache[key] || state.ddPosPending === key) return;

  state.ddPosPending = key;
  const res = await callDdsWorker({
    type: 'position',
    remainPbn: playState.remainPbn,
    strain: contract.strain,
    trickLeader: playState.currentTrick.leader,
    currentTrickCards: playState.currentTrick.plays.map((p) => p.card),
    declarerWonSoFar: playState.declarerTricks,
    completedTricks: playState.completedTricks.length,
    isDeclarerSideToPlay: playState.isDeclarerSideToPlay,
  });

  if (state.ddPosPending === key) state.ddPosPending = null;
  if (res.ok) {
    state.ddPosCache[key] = res.cardTricks;
  } else {
    state.ddPosCache[key] = { _error: res.error };
  }
  if (state.mode === 'play') render();
}

// ============================================================
// RESET PLAY WHEN DEAL/CONTRACT CHANGES
// ============================================================

function resetPlayTree() {
  state.deal.playTree = createEmptyPlayTree();
  state.deal.currentNodeId = state.deal.playTree.rootId;
}

// ============================================================
// RENDER: MODE 1 — VISUAL HAND EDITOR
// ============================================================

function renderEditMode() {
  const d = state.deal;
  const owners = cardOwnerMap(d.hands);
  const dealtTotal = totalDealtCards(d.hands);
  const full = isFullDeal(d.hands);

  const seatButtons = SEATS.map((seat) => {
    const cnt = handCardCount(d.hands[seat]);
    return `
      <button class="seat-sel-btn ${state.editSeat === seat ? 'active' : ''} ${cnt === 13 ? 'full' : ''}" data-pick-seat="${seat}" data-drop-seat="${seat}">
        ${SEAT_NAMES[seat]} (${seat})
        <span class="seat-sel-count">${cnt} / 13 cards • ${handHcp(d.hands[seat])} HCP</span>
      </button>
    `;
  }).join('');

  const deckRows = SUITS.map((suit) => {
    const btns = RANKS.map((rank) => {
      const card = `${suit}${rank}`;
      const owner = owners[card];
      const isMine = owner === state.editSeat;
      const cls = isMine ? 'owned-active' : (owner ? 'owned' : '');
      const titleTip = owner
        ? `In ${SEAT_NAMES[owner]} — click to move/remove or drag onto any seat`
        : `Click to add to ${SEAT_NAMES[state.editSeat]} or drag onto any seat`;

      if (state.cardImages) {
        return `
          <button type="button" class="deck-card-img-btn ${cls}" draggable="true" data-deck-card="${card}" data-drag-card="${card}" title="${titleTip}">
            <img src="${getCardImageUri(card, state.fourColor)}" alt="${card}" />
            ${owner ? `<span class="deck-img-owner-badge">${owner}</span>` : ''}
          </button>
        `;
      }
      return `
        <button type="button" class="deck-card-btn ${cls}" draggable="true" data-deck-card="${card}" data-drag-card="${card}" title="${titleTip}">
          <span class="${isMine ? '' : `suit-${suit}`}">${rank === 'T' ? '10' : rank}</span>
          ${owner ? `<span class="deck-owner-tag">${owner}</span>` : ''}
        </button>
      `;
    }).join('');
    return `
      <div class="deck-suit-row ${state.cardImages ? 'img-row' : ''}">
        <span class="deck-suit-icon suit-${suit}">${SUIT_SYMBOLS[suit]}</span>
        ${btns}
      </div>
    `;
  }).join('');

  const renderEditorHandBox = (seat) => {
    const cnt = handCardCount(d.hands[seat]);
    const hcp = handHcp(d.hands[seat]);
    const isTarget = state.editSeat === seat;
    const displayName = d.players?.[seat] || SEAT_NAMES[seat];
    const seatTag = displayName.toLowerCase() === SEAT_NAMES[seat].toLowerCase()
      ? `${SEAT_NAMES[seat]} (${seat})`
      : `${esc(displayName)} (${seat})`;

    let handBody = '';
    if (state.cardImages) {
      const suitRows = SUITS.map((suit) => {
        const ranks = d.hands[seat][suit] || [];
        if (!ranks.length) {
          return `
            <div class="card-suit-fan-row">
              <span class="hand-suit-sym suit-${suit}">${SUIT_SYMBOLS[suit]}</span>
              <span style="color:#b8b0a1; font-size:13px; margin-left:4px;">—</span>
            </div>
          `;
        }
        const ov = overlapForCount(ranks.length, false);
        const cardsHtml = ranks.map((r) => {
          const card = `${suit}${r}`;
          return `
            <button type="button" class="hand-card-btn editable" style="--card-overlap:${ov};" draggable="true" data-drag-card="${card}" data-drag-from="${seat}" data-remove-seat="${seat}" data-remove-card="${card}" title="Click to remove or drag to another seat / back to deck">
              <img src="${getCardImageUri(card, state.fourColor)}" alt="${card}" />
            </button>
          `;
        }).join('');
        return `
          <div class="card-suit-fan-row has-cards">
            <div class="card-fan-track">${cardsHtml}</div>
          </div>
        `;
      }).join('');
      handBody = `<div class="card-fan-suits">${suitRows}</div>`;
    } else {
      handBody = SUITS.map((suit) => {
        const ranks = d.hands[seat][suit] || [];
        const rankHtml = ranks.length
          ? ranks.map((r) => {
              const card = `${suit}${r}`;
              return `<button type="button" class="hand-rank-rm" draggable="true" data-drag-card="${card}" data-drag-from="${seat}" data-remove-seat="${seat}" data-remove-card="${card}" title="Click to remove or drag to another seat / back to deck">${r === 'T' ? '10' : r}</button>`;
            }).join('')
          : '<span style="color:#b8b0a1; font-size:14px;">—</span>';
        return `
          <div class="hand-suit-row">
            <span class="hand-suit-sym suit-${suit}">${SUIT_SYMBOLS[suit]}</span>
            <span class="hand-suit-ranks">${rankHtml}</span>
          </div>
        `;
      }).join('');
    }

    return `
      <div class="editor-hand-box ${isTarget ? 'active' : ''}" data-focus-seat="${seat}" data-drop-seat="${seat}">
        <div class="editor-hand-top">
          <span>${seatTag}${d.dealer === seat ? ' <span class="pill pill-muted" style="font-size:10px; padding:1px 5px;">D</span>' : ''}</span>
          <span style="display:flex; gap:4px; align-items:center;">
            ${isTarget ? '<span class="pill pill-amber" style="font-size:10px; padding:1px 5px;">Editing</span>' : ''}
            <span class="pill ${cnt === 13 ? 'pill-green' : 'pill-muted'}" style="font-size:10.5px; padding:1px 6px;">${cnt}/13 • ${hcp}</span>
          </span>
        </div>
        ${handBody}
      </div>
    `;
  };

  const nsHcp = handHcp(d.hands.N) + handHcp(d.hands.S);
  const ewHcp = handHcp(d.hands.E) + handHcp(d.hands.W);

  $app.innerHTML = `
    <div class="editor-layout">
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Visual 52-Card Deal Builder</h2>
          <span class="pill ${full ? 'pill-green' : 'pill-amber'}">${dealtTotal} / 52 cards assigned</span>
        </div>

        <div style="margin-bottom:12px;">
          <label for="ed-title">Deal Name / Title</label>
          <input id="ed-title" type="text" maxlength="100" value="${esc(d.title || '')}" placeholder="e.g., Board 4 — Slam Investigation or Endplay Problem" />
          <div id="ed-title-dup-warn" class="${isDuplicateDealTitle(d.title, d.id) ? '' : 'hidden'}" style="color:var(--red); font-size:12px; font-weight:600; margin-top:4px;">
            ⚠️ A saved deal with this name already exists — please choose a unique name before saving.
          </div>
        </div>

        <div class="toolbar-row">
          <button id="ed-random" class="btn btn-secondary btn-sm">🎲 Random Deal</button>
          <button id="ed-autofill" class="btn btn-secondary btn-sm" ${full ? 'disabled' : ''}>✨ Auto-Fill Remaining (${52 - dealtTotal})</button>
          <button id="ed-rotate" class="btn btn-secondary btn-sm">↻ Rotate Clockwise</button>
          <button id="ed-swap-ns" class="btn btn-secondary btn-sm">⇄ Swap N/S</button>
          <button id="ed-clear" class="btn btn-danger btn-sm">Clear All</button>
          ${full ? `<button id="ed-go-auction" class="btn btn-primary btn-sm" style="margin-left:auto;">Next: Auction →</button>` : ''}
        </div>

        <div class="seat-selector-bar">${seatButtons}</div>

        <div class="deck-picker" data-drop-deck="true">
          <div style="font-size:12px; color:var(--text-muted); margin-bottom:2px;">
            <strong>Click</strong> to assign to <strong>${SEAT_NAMES[state.editSeat]}</strong>, or <strong>drag &amp; drop</strong> any card onto a hand (drag back here to remove).
          </div>
          ${deckRows}
        </div>

        <div class="meta-grid">
          <div>
            <label for="ed-dealer">Dealer</label>
            <select id="ed-dealer">
              ${SEATS.map((s) => `<option value="${s}" ${d.dealer === s ? 'selected' : ''}>${SEAT_NAMES[s]}</option>`).join('')}
            </select>
          </div>
          <div>
            <label for="ed-vul">Vulnerability</label>
            <select id="ed-vul">
              ${['None', 'NS', 'EW', 'Both'].map((v) => `<option value="${v}" ${d.vul === v ? 'selected' : ''}>${v}</option>`).join('')}
            </select>
          </div>
          <div>
            <label for="ed-board-num">Board #</label>
            <input id="ed-board-num" type="number" min="1" max="999" value="${d.boardNumber || 1}" />
          </div>
        </div>

        <div class="player-names-grid">
          ${SEATS.map((s) => `
            <div>
              <label for="ed-player-${s}">${SEAT_NAMES[s]} Name</label>
              <input id="ed-player-${s}" type="text" maxlength="32" value="${esc(d.players?.[s] || SEAT_NAMES[s])}" placeholder="${SEAT_NAMES[s]}" />
            </div>
          `).join('')}
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="card-title">4-Hand Preview</h2>
          <span style="font-size:12px; color:var(--text-muted);">Drag cards onto or between hands • Click a card to remove</span>
        </div>
        <div class="compass-4hand">
          <div class="c4-n">${renderEditorHandBox('N')}</div>
          <div class="c4-w">${renderEditorHandBox('W')}</div>
          <div class="c4-center">
            ${renderFeltVulBars(d.vul, d.dealer)}
            <div class="c4-center-board">Board ${d.boardNumber || 1}</div>
            <div class="c4-center-main">Dlr: ${SEAT_NAMES[d.dealer]} • Vul: ${d.vul}</div>
            <div class="c4-center-sub">${dealtTotal}/52 cards</div>
            <div class="c4-center-sub">NS ${nsHcp} • EW ${ewHcp} HCP</div>
          </div>
          <div class="c4-e">${renderEditorHandBox('E')}</div>
          <div class="c4-s">${renderEditorHandBox('S')}</div>
        </div>

        <div style="margin-top:14px; padding-top:12px; border-top:1px solid var(--border);">
          <label for="ed-desc">Deal Notes / Teaching Prompt (optional)</label>
          <textarea id="ed-desc" placeholder="Describe the bidding or declarer-play problem…">${esc(d.description || '')}</textarea>
        </div>
      </section>
    </div>
  `;

  document.getElementById('ed-title').addEventListener('input', (ev) => {
    d.title = ev.target.value;
    const warnEl = document.getElementById('ed-title-dup-warn');
    if (warnEl) warnEl.classList.toggle('hidden', !isDuplicateDealTitle(d.title, d.id));
    syncUnsavedIndicator();
  });

  SEATS.forEach((s) => {
    const inp = document.getElementById(`ed-player-${s}`);
    if (inp) {
      inp.addEventListener('input', (ev) => {
        if (!d.players) d.players = { N: 'North', E: 'East', S: 'South', W: 'West' };
        d.players[s] = ev.target.value || SEAT_NAMES[s];
        syncUnsavedIndicator();
      });
      inp.addEventListener('blur', () => render());
    }
  });

  $app.querySelectorAll('[data-pick-seat]').forEach((b) => {
    b.addEventListener('click', () => { state.editSeat = b.dataset.pickSeat; render(); });
  });
  $app.querySelectorAll('[data-focus-seat]').forEach((box) => {
    box.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-remove-card]')) return;
      state.editSeat = box.dataset.focusSeat;
      render();
    });
  });

  $app.querySelectorAll('[data-deck-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const card = btn.dataset.deckCard;
      const curOwner = owners[card];
      if (curOwner === state.editSeat) {
        d.hands = removeCardFromSeat(d.hands, state.editSeat, card);
      } else {
        const res = assignCardToSeat(d.hands, card, state.editSeat);
        if (res.error) { showToast(res.error, 'error'); return; }
        d.hands = res.hands;
        // Auto-advance to next incomplete seat when current seat hits 13
        if (handCardCount(d.hands[state.editSeat]) === 13) {
          const nextIncomplete = SEATS.find((s) => handCardCount(d.hands[s]) < 13);
          if (nextIncomplete) state.editSeat = nextIncomplete;
        }
      }
      resetPlayTree();
      render();
    });
  });

  $app.querySelectorAll('[data-remove-card]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      d.hands = removeCardFromSeat(d.hands, btn.dataset.removeSeat, btn.dataset.removeCard);
      resetPlayTree();
      render();
    });
  });

  // Drag-and-drop card assignment, moving between hands, and dragging back to deck to unassign
  let activeDrag = null;

  const clearDropHighlights = () => {
    $app.querySelectorAll('.drop-target-hover, .drop-remove-hover').forEach((el) => {
      el.classList.remove('drop-target-hover', 'drop-remove-hover');
    });
  };

  $app.querySelectorAll('[data-drag-card]').forEach((el) => {
    el.addEventListener('dragstart', (ev) => {
      activeDrag = {
        card: el.dataset.dragCard,
        from: el.dataset.dragFrom || null,
      };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', JSON.stringify(activeDrag));
      el.classList.add('is-dragging');
    });
    el.addEventListener('dragend', () => {
      el.classList.remove('is-dragging');
      activeDrag = null;
      clearDropHighlights();
    });
  });

  $app.querySelectorAll('[data-drop-seat]').forEach((zone) => {
    const targetSeat = zone.dataset.dropSeat;
    zone.addEventListener('dragover', (ev) => {
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      zone.classList.add('drop-target-hover');
    });
    zone.addEventListener('dragleave', (ev) => {
      if (!zone.contains(ev.relatedTarget)) {
        zone.classList.remove('drop-target-hover');
      }
    });
    zone.addEventListener('drop', (ev) => {
      ev.preventDefault();
      clearDropHighlights();
      let payload = activeDrag;
      if (!payload) {
        try {
          payload = JSON.parse(ev.dataTransfer.getData('text/plain') || '{}');
        } catch {
          payload = null;
        }
      }
      if (!payload || !payload.card) return;
      if (payload.from === targetSeat) return;

      const res = assignCardToSeat(d.hands, payload.card, targetSeat);
      if (res.error) {
        showToast(res.error, 'error');
        return;
      }
      d.hands = res.hands;
      state.editSeat = targetSeat;
      resetPlayTree();
      render();
    });
  });

  const deckDropZone = $app.querySelector('[data-drop-deck]');
  if (deckDropZone) {
    deckDropZone.addEventListener('dragover', (ev) => {
      if (!activeDrag || !activeDrag.from) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      deckDropZone.classList.add('drop-remove-hover');
    });
    deckDropZone.addEventListener('dragleave', (ev) => {
      if (!deckDropZone.contains(ev.relatedTarget)) {
        deckDropZone.classList.remove('drop-remove-hover');
      }
    });
    deckDropZone.addEventListener('drop', (ev) => {
      ev.preventDefault();
      clearDropHighlights();
      let payload = activeDrag;
      if (!payload) {
        try {
          payload = JSON.parse(ev.dataTransfer.getData('text/plain') || '{}');
        } catch {
          payload = null;
        }
      }
      if (!payload || !payload.card || !payload.from) return;
      d.hands = removeCardFromSeat(d.hands, payload.from, payload.card);
      resetPlayTree();
      render();
    });
  }

  document.getElementById('ed-random').addEventListener('click', () => {
    d.hands = dealRandomHands();
    d.auction = [];
    d.quickContract = null;
    resetPlayTree();
    showToast('Dealt a fresh random 52-card deal!', 'success');
    render();
  });

  document.getElementById('ed-autofill').addEventListener('click', () => {
    d.hands = autoFillRemaining(d.hands);
    resetPlayTree();
    showToast('Auto-filled remaining cards!', 'success');
    render();
  });

  document.getElementById('ed-rotate').addEventListener('click', () => {
    d.hands = rotateHands(d.hands, 1);
    resetPlayTree();
    render();
  });

  document.getElementById('ed-swap-ns').addEventListener('click', () => {
    d.hands = swapSeats(d.hands, 'N', 'S');
    resetPlayTree();
    render();
  });

  document.getElementById('ed-clear').addEventListener('click', () => {
    d.hands = emptyHands();
    d.auction = [];
    d.quickContract = null;
    state.editSeat = 'N';
    resetPlayTree();
    render();
  });

  const goAuc = document.getElementById('ed-go-auction');
  if (goAuc) goAuc.addEventListener('click', () => switchMode('auction'));

  document.getElementById('ed-dealer').addEventListener('change', (ev) => {
    d.dealer = ev.target.value;
    d.auction = [];
    render();
  });
  document.getElementById('ed-vul').addEventListener('change', (ev) => {
    d.vul = ev.target.value;
    render();
  });
  document.getElementById('ed-board-num').addEventListener('change', (ev) => {
    d.boardNumber = Math.max(1, parseInt(ev.target.value, 10) || 1);
    render();
  });
  document.getElementById('ed-desc').addEventListener('input', (ev) => {
    d.description = ev.target.value;
    syncUnsavedIndicator();
  });
}

// ============================================================
// RENDER: MODE 2 — AUCTION & QUICK CONTRACT
// ============================================================

function renderAuctionHandBox(deal, seat, activeBidder) {
  const hand = deal.hands[seat];
  const isTurn = activeBidder === seat;
  const displayName = deal.players?.[seat] || SEAT_NAMES[seat];
  const seatTag = displayName.toLowerCase() === SEAT_NAMES[seat].toLowerCase()
    ? `${SEAT_NAMES[seat]} (${seat})`
    : `${esc(displayName)} (${seat})`;

  let bodyHtml = '';
  if (state.cardImages) {
    const suitRows = SUITS.map((s) => {
      const r = hand[s] || [];
      if (!r.length) {
        return `
          <div class="card-suit-fan-row">
            <span class="hand-suit-sym suit-${s}">${SUIT_SYMBOLS[s]}</span>
            <span style="color:#b8b0a1; font-size:13px; margin-left:4px;">—</span>
          </div>
        `;
      }
      const ov = overlapForCount(r.length, false);
      const imgs = r.map((x) => {
        const card = `${s}${x}`;
        return `<span class="auction-card-item" style="--card-overlap:${ov};"><img src="${getCardImageUri(card, state.fourColor)}" alt="${card}" /></span>`;
      }).join('');
      return `
        <div class="card-suit-fan-row has-cards">
          <div class="card-fan-track">${imgs}</div>
        </div>
      `;
    }).join('');
    bodyHtml = `<div class="card-fan-suits">${suitRows}</div>`;
  } else {
    bodyHtml = SUITS.map((s) => {
      const r = hand[s] || [];
      const ranksText = r.length ? r.map((x) => (x === 'T' ? '10' : x)).join(' ') : '—';
      return `
        <div class="hand-suit-row">
          <span class="hand-suit-sym suit-${s}">${SUIT_SYMBOLS[s]}</span>
          <span class="hand-suit-ranks" style="${r.length ? '' : 'color:#b8b0a1; font-weight:400;'}">${ranksText}</span>
        </div>
      `;
    }).join('');
  }

  return `
    <div class="auction-hand-box ${isTurn ? 'active-bidder' : ''}">
      <div class="editor-hand-top">
        <span>${seatTag}${deal.dealer === seat ? ' <span class="pill pill-muted" style="font-size:10px; padding:1px 5px;">D</span>' : ''}</span>
        <span style="display:flex; gap:4px; align-items:center;">
          ${isTurn ? '<span class="pill pill-amber" style="font-size:10.5px; padding:1px 6px;">To Bid</span>' : ''}
          <span style="font-size:11.5px; color:var(--text-muted); font-weight:700;">${handHcp(hand)} HCP</span>
        </span>
      </div>
      ${bodyHtml}
    </div>
  `;
}

function renderAuctionTable(dealer, vul, auction, activeSeat = null) {
  const dIdx = AUCTION_COLS.indexOf(dealer);
  const cells = [];
  for (let i = 0; i < dIdx; i++) cells.push({ empty: true });
  auction.forEach((e, idx) => cells.push({ e, idx }));
  if (activeSeat) cells.push({ activeSeat });
  while (cells.length % 4 !== 0) cells.push({ empty: true });

  const hdr = AUCTION_COLS.map((s) => `<th class="${isSeatVul(s, vul) ? 'col-vul' : ''}">${SEAT_NAMES[s]}${s === dealer ? ' •' : ''}</th>`).join('');
  const rows = [];
  for (let i = 0; i < cells.length; i += 4) {
    const tds = cells.slice(i, i + 4).map((c) => {
      if (c.empty) return '<td></td>';
      if (c.activeSeat) return `<td style="background:var(--accent-soft); color:var(--accent);">? (${c.activeSeat})</td>`;
      const dot = c.e.alert ? '<span class="alert-dot" title="Alert"></span>' : '';
      const tip = c.e.meaning ? `title="${esc(c.e.meaning)}"` : '';
      return `<td ${tip}>${formatCallHtml(c.e.call)}${dot}</td>`;
    }).join('');
    rows.push(`<tr>${tds}</tr>`);
  }
  return `<table class="auction-table"><thead><tr>${hdr}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function renderAuctionMode() {
  const d = state.deal;
  const evalSt = evaluateAuction(d.dealer, d.auction);
  const contract = getEffectiveContract(d);
  const legal = new Set(legalCalls(d.dealer, d.auction));

  const bidButtons = [];
  for (let lvl = 1; lvl <= 7; lvl++) {
    for (const st of STRAINS) {
      const c = `${lvl}${st}`;
      bidButtons.push(`<button class="bid-btn" data-add-bid="${c}" ${legal.has(c) ? '' : 'disabled'}>${formatCallHtml(c)}</button>`);
    }
  }

  const annotated = d.auction.filter((e) => e.alert || e.meaning);
  const qc = d.quickContract;
  const activeBidder = !evalSt.complete && !d.quickContract ? evalSt.nextSeat : null;

  $app.innerHTML = `
    <div class="auction-layout">
      <div style="display:flex; flex-direction:column; gap:14px;">
        <section class="card">
          <div class="card-header">
            <h3 class="card-title">4-Hand Table</h3>
            ${activeBidder
              ? `<span class="pill pill-amber">Current Turn: ${SEAT_NAMES[activeBidder]} (${activeBidder})</span>`
              : (contract ? `<span class="pill pill-green">${formatContractHtml(contract)}</span>` : '')}
          </div>
          <div class="compass-4hand">
            <div class="c4-n">${renderAuctionHandBox(d, 'N', activeBidder)}</div>
            <div class="c4-w">${renderAuctionHandBox(d, 'W', activeBidder)}</div>
            <div class="c4-center">
              ${renderFeltVulBars(d.vul, d.dealer)}
              <div class="c4-center-board">Board ${d.boardNumber || 1}</div>
              <div class="c4-center-main">Dlr: ${SEAT_NAMES[d.dealer]} • Vul: ${d.vul}</div>
              <div class="c4-center-sub">
                ${activeBidder
                  ? `<strong>${SEAT_NAMES[activeBidder]}</strong> to bid`
                  : (contract ? (contract.passedOut ? 'Passed Out' : `${contract.bid}${contract.redoubled ? 'XX' : (contract.doubled ? 'X' : '')} by ${SEAT_NAMES[contract.declarer]}`) : 'Auction')}
              </div>
            </div>
            <div class="c4-e">${renderAuctionHandBox(d, 'E', activeBidder)}</div>
            <div class="c4-s">${renderAuctionHandBox(d, 'S', activeBidder)}</div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2 class="card-title">Auction (Dealer: ${SEAT_NAMES[d.dealer]} • Vul: ${d.vul})</h2>
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
              ${contract ? `<span class="pill pill-green">${formatContractHtml(contract)}</span>` : `<span class="pill pill-muted">Next: ${SEAT_NAMES[evalSt.nextSeat]}</span>`}
              ${contract && !contract.passedOut && isFullDeal(d.hands) ? `<button id="auc-go-play" class="btn btn-primary btn-sm">Play Hand →</button>` : ''}
            </div>
          </div>

          ${d.quickContract ? `
            <div style="background:var(--amber-bg); color:var(--amber); border-radius:7px; padding:8px 11px; font-size:12.5px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center;">
              <span>Using <strong>Quick Contract</strong> (${formatContractHtml(d.quickContract)}). Add a bid or clear Quick Contract to use a full auction.</span>
              <button id="btn-clear-qc" class="btn btn-secondary btn-xs">Clear</button>
            </div>
          ` : ''}

          ${renderAuctionTable(d.dealer, d.vul, d.auction, activeBidder)}

          <div style="display:flex; gap:7px; margin-top:10px; flex-wrap:wrap;">
            <button id="btn-auc-undo" class="btn btn-secondary btn-sm" ${d.auction.length ? '' : 'disabled'}>↶ Undo Bid</button>
            <button id="btn-auc-passout" class="btn btn-secondary btn-sm" ${evalSt.complete ? 'disabled' : ''}>Pass Out Remainder</button>
            <button id="btn-auc-clear" class="btn btn-danger btn-sm" ${d.auction.length ? '' : 'disabled'}>Clear Auction</button>
          </div>

          ${annotated.length ? `
            <div style="margin-top:10px; padding:9px 11px; background:var(--surface-alt); border:1px solid var(--border); border-radius:7px; font-size:12.5px;">
              <strong>Bid Annotations:</strong>
              ${annotated.map((e) => `<div>${formatCallHtml(e.call)} ${e.alert ? '<span class="pill pill-amber">Alert</span>' : ''} — ${esc(e.meaning)}</div>`).join('')}
            </div>
          ` : ''}
        </section>
      </div>

      <aside style="display:flex; flex-direction:column; gap:14px;">
        <section class="card">
          <div class="card-header">
            <h3 class="card-title">Bidding Box</h3>
            ${!evalSt.complete
              ? `<span style="font-size:12.5px; color:var(--accent); font-weight:700;">For ${SEAT_NAMES[evalSt.nextSeat]}</span>`
              : '<span class="pill pill-green">Complete</span>'}
          </div>

          ${evalSt.complete && contract && !contract.passedOut && isFullDeal(d.hands) ? `
            <div style="background:#edf8f3; border:1px solid #b8dccb; border-radius:8px; padding:10px 12px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <div style="font-size:13px;">
                Final Contract: <strong>${formatContractHtml(contract)}</strong>
              </div>
              <button id="bbox-go-play-banner" class="btn btn-primary btn-sm">▶ Switch to Play →</button>
            </div>
          ` : ''}

          <div style="background:var(--surface-alt); border:1px solid var(--border); border-radius:8px; padding:9px; margin-bottom:10px;">
            <label style="display:flex; align-items:center; gap:6px; cursor:pointer; margin-bottom:6px; color:var(--text);">
              <input type="checkbox" id="auc-alert" /> Alert next call
            </label>
            <input id="auc-meaning" type="text" placeholder="Optional bid explanation / note…" />
          </div>

          <div class="special-bids">
            <button class="bid-btn bid-btn-pass" data-add-bid="P" ${legal.has('P') ? '' : 'disabled'}>Pass</button>
            <button class="bid-btn bid-btn-x" data-add-bid="X" ${legal.has('X') ? '' : 'disabled'}>X</button>
            <button class="bid-btn bid-btn-xx" data-add-bid="XX" ${legal.has('XX') ? '' : 'disabled'}>XX</button>
          </div>
          <div class="bid-grid">${bidButtons.join('')}</div>
        </section>

        <section class="card">
          <div class="card-header">
            <h3 class="card-title" style="font-size:15px;">⚡ Quick Contract Shortcut</h3>
          </div>
          <p style="font-size:12.5px; color:var(--text-muted); margin-top:-4px; margin-bottom:10px;">
            Skip entering the full auction and jump straight into card play:
          </p>
          <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:7px; margin-bottom:8px;">
            <div>
              <label for="qc-level">Level</label>
              <select id="qc-level">${[1,2,3,4,5,6,7].map((n) => `<option value="${n}" ${(qc?.level || 4) === n ? 'selected' : ''}>${n}</option>`).join('')}</select>
            </div>
            <div>
              <label for="qc-strain">Strain</label>
              <select id="qc-strain">${STRAINS.map((st) => `<option value="${st}" ${(qc?.strain || 'S') === st ? 'selected' : ''}>${st === 'NT' ? 'NT' : SUIT_SYMBOLS[st] + ' ' + st}</option>`).join('')}</select>
            </div>
            <div>
              <label for="qc-declarer">Declarer</label>
              <select id="qc-declarer">${SEATS.map((s) => `<option value="${s}" ${(qc?.declarer || 'S') === s ? 'selected' : ''}>${SEAT_NAMES[s]}</option>`).join('')}</select>
            </div>
          </div>
          <div style="display:flex; gap:12px; margin-bottom:10px; font-size:13px;">
            <label style="display:flex; align-items:center; gap:5px; cursor:pointer;"><input type="checkbox" id="qc-dbl" ${qc?.doubled ? 'checked' : ''} /> Doubled (X)</label>
            <label style="display:flex; align-items:center; gap:5px; cursor:pointer;"><input type="checkbox" id="qc-rdbl" ${qc?.redoubled ? 'checked' : ''} /> Redoubled (XX)</label>
          </div>
          <button id="btn-set-qc" class="btn btn-primary" style="width:100%;">Set Contract &amp; Go to Play →</button>
        </section>
      </aside>
    </div>
  `;

  $app.querySelectorAll('[data-add-bid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      d.quickContract = null;
      const alert = document.getElementById('auc-alert')?.checked || false;
      const meaning = document.getElementById('auc-meaning')?.value.trim() || '';
      d.auction.push({ call: btn.dataset.addBid, alert, meaning });
      resetPlayTree();
      render();
    });
  });

  document.getElementById('btn-auc-undo').addEventListener('click', () => {
    d.auction.pop();
    resetPlayTree();
    render();
  });

  document.getElementById('btn-auc-passout').addEventListener('click', () => {
    d.quickContract = null;
    while (!evaluateAuction(d.dealer, d.auction).complete) {
      d.auction.push({ call: 'P', alert: false, meaning: '' });
    }
    resetPlayTree();
    render();
  });

  document.getElementById('btn-auc-clear').addEventListener('click', () => {
    d.auction = [];
    resetPlayTree();
    render();
  });

  const clearQc = document.getElementById('btn-clear-qc');
  if (clearQc) {
    clearQc.addEventListener('click', () => { d.quickContract = null; resetPlayTree(); render(); });
  }

  const goPlay = document.getElementById('auc-go-play');
  if (goPlay) goPlay.addEventListener('click', () => switchMode('play'));
  const bboxGoPlay = document.getElementById('bbox-go-play');
  if (bboxGoPlay) bboxGoPlay.addEventListener('click', () => switchMode('play'));
  const bboxGoPlayBanner = document.getElementById('bbox-go-play-banner');
  if (bboxGoPlayBanner) bboxGoPlayBanner.addEventListener('click', () => switchMode('play'));

  document.getElementById('btn-set-qc').addEventListener('click', () => {
    const level = parseInt(document.getElementById('qc-level').value, 10);
    const strain = document.getElementById('qc-strain').value;
    const declarer = document.getElementById('qc-declarer').value;
    const redoubled = document.getElementById('qc-rdbl').checked;
    const doubled = redoubled ? true : document.getElementById('qc-dbl').checked;
    d.quickContract = buildContractObject({ level, strain, doubled, redoubled, declarer });
    resetPlayTree();
    switchMode('play');
  });
}

// ============================================================
// RENDER: MODE 3 — INTERACTIVE PLAY & WHAT-IF LAB
// ============================================================

function renderDdTableCard(deal, contract) {
  const pbn = handsToPbn(deal.hands);
  const key = `${pbn}|${deal.dealer}|${deal.vul}`;
  const dd = state.ddTableCache[key];

  if (!dd || dd.loading) {
    return `<div class="card" style="font-size:13px; color:var(--text-muted);">📊 Solving makeable contracts &amp; par…</div>`;
  }
  if (dd.error) {
    return `<div class="card" style="font-size:13px; color:var(--red);">DDS error: ${esc(dd.error)}</div>`;
  }

  const strainCols = ['C', 'D', 'H', 'S', 'NT'];
  const seatRows = ['N', 'S', 'E', 'W'];
  const rows = seatRows.map((seat) => {
    const tds = strainCols.map((st) => {
      const tr = dd.tricks[seat][st];
      const active = contract && !contract.passedOut && contract.declarer === seat && contract.strain === st;
      const val = state.ddShowTricks ? String(tr) : (tr >= 7 ? String(tr - 6) : '–');
      return `<td class="${!state.ddShowTricks && tr < 7 ? 'dd-dash' : ''} ${active ? 'dd-active' : ''}" title="${SEAT_NAMES[seat]} in ${st}: ${tr} tricks">${val}</td>`;
    }).join('');
    return `<tr><td class="dd-seat">${seat}</td>${tds}</tr>`;
  }).join('');

  let parText = 'Pass Out (0)';
  if (dd.par) {
    const sc = dd.par.score;
    const sideScore = sc > 0 ? `NS +${sc}` : (sc < 0 ? `EW +${Math.abs(sc)}` : '0');
    const cStr = (dd.par.contracts || []).map(formatParContractHtml).join(' / ');
    parText = cStr ? `<strong>${sideScore}</strong> (${cStr})` : `<strong>${sideScore}</strong>`;
  }

  return `
    <section class="card">
      <div class="card-header" style="margin-bottom:8px;">
        <h3 class="card-title" style="font-size:14.5px;">📊 Makeable Contracts &amp; Par</h3>
        <button id="btn-dd-mode-toggle" class="btn btn-secondary btn-xs">${state.ddShowTricks ? 'Show Levels' : 'Show Tricks'}</button>
      </div>
      <table class="dd-table">
        <thead>
          <tr><th>Seat</th><th><span class="suit-C">♣</span></th><th><span class="suit-D">♦</span></th><th><span class="suit-H">♥</span></th><th><span class="suit-S">♠</span></th><th>NT</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <div style="margin-top:8px; font-size:12.5px;"><strong>Par:</strong> ${parText}</div>
    </section>
  `;
}

function renderPlayTreeHtml(tree, currentNodeId) {
  const pathSet = new Set(getPathNodes(tree, currentNodeId).map((n) => n.id));
  const root = tree.nodes[tree.rootId];
  if (!root || root.children.length === 0) {
    return '<div style="color:var(--text-muted); font-size:12.5px;">Click any highlighted legal card on the table to begin playing. Step back and play a different card at any point to create a new <strong>Line</strong>!</div>';
  }

  const allLines = listAllLines(tree);
  const labelByNodeId = new Map();
  for (const l of allLines) {
    if (!labelByNodeId.has(l.labelNodeId)) labelByNodeId.set(l.labelNodeId, l.name);
  }

  function renderSubtree(nodeId, depthIndex) {
    const node = tree.nodes[nodeId];
    if (!node) return '';

    const trickGroups = [];
    let currentGroup = null;

    // Linear run until a fork or leaf, grouping cards into one row per trick
    let cur = node;
    let step = depthIndex;
    let forkNode = null;
    let forkStep = step;

    while (cur) {
      const trickNum = Math.floor((step - 1) / 4) + 1;
      const isCont = (step - 1) % 4 !== 0;
      const isCur = cur.id === currentNodeId;
      const onPath = pathSet.has(cur.id);
      const cls = isCur ? 'current' : (onPath ? 'on-path' : '');
      const noteMark = cur.note ? ' 📝' : '';
      const chipHtml = `<button class="tree-node-chip ${cls}" data-jump-node="${cur.id}" title="Trick ${trickNum} — ${SEAT_NAMES[cur.seat]} plays ${cur.card}${cur.note ? ': ' + cur.note : ''}">${cur.seat}:${formatCardHtml(cur.card)}${noteMark}</button>`;

      if (!currentGroup || currentGroup.trickNum !== trickNum) {
        currentGroup = { trickNum, isCont, chips: [] };
        trickGroups.push(currentGroup);
      }
      currentGroup.chips.push(chipHtml);

      if (cur.children.length === 0) break;
      if (cur.children.length === 1) {
        cur = tree.nodes[cur.children[0]];
        step++;
      } else {
        forkNode = cur;
        forkStep = step;
        break;
      }
    }

    let html = trickGroups.map((g) => `
      <div class="tree-trick-row">
        <span class="tree-trick-label">T${g.trickNum}${g.isCont ? '…' : ''}:</span>
        <span class="tree-trick-chips">${g.chips.join('')}</span>
      </div>
    `).join('');

    if (forkNode) {
      forkNode.children.forEach((cid, idx) => {
        const child = tree.nodes[cid];
        const bLabel = child.label || labelByNodeId.get(cid) || `Line ${idx + 1}`;
        html += `
          <div class="tree-branch-group">
            <div class="tree-branch-header"><span class="tree-branch-tag">${esc(bLabel)}</span></div>
            ${renderSubtree(cid, forkStep + 1)}
          </div>
        `;
      });
    }

    return html;
  }

  if (root.children.length === 1) {
    return renderSubtree(root.children[0], 1);
  }
  return root.children.map((cid, idx) => {
    const child = tree.nodes[cid];
    const bLabel = child.label || labelByNodeId.get(cid) || `Line ${idx + 1}`;
    return `
      <div class="tree-branch-group" style="margin-left:0;">
        <div class="tree-branch-header"><span class="tree-branch-tag">${esc(bLabel)}</span></div>
        ${renderSubtree(cid, 1)}
      </div>
    `;
  }).join('');
}

function renderPlayMode() {
  const d = state.deal;

  if (!isFullDeal(d.hands)) {
    $app.innerHTML = `
      <div class="card" style="text-align:center; padding:42px 20px;">
        <h2 style="margin-top:0;">Finish Dealing All 52 Cards First</h2>
        <p style="color:var(--text-muted);">Currently ${totalDealtCards(d.hands)} / 52 cards are assigned. Head to <strong>Edit Deal</strong> or click Auto-Fill below.</p>
        <div style="display:flex; gap:8px; justify-content:center; margin-top:12px;">
          <button id="play-go-edit" class="btn btn-secondary">Go to Deal Editor</button>
          <button id="play-quick-autofill" class="btn btn-primary">✨ Auto-Fill Remaining Cards</button>
        </div>
      </div>
    `;
    document.getElementById('play-go-edit').addEventListener('click', () => switchMode('edit'));
    document.getElementById('play-quick-autofill').addEventListener('click', () => {
      d.hands = autoFillRemaining(d.hands);
      render();
    });
    return;
  }

  const contract = getEffectiveContract(d);
  if (!contract || contract.passedOut) {
    $app.innerHTML = `
      <div class="card" style="text-align:center; padding:42px 20px;">
        <h2 style="margin-top:0;">${contract?.passedOut ? 'Hand Was Passed Out' : 'Set a Contract to Begin Play'}</h2>
        <p style="color:var(--text-muted);">Complete an auction or pick a Quick Contract (e.g. 4♠ by South) in <strong>Auction</strong>.</p>
        <button id="play-go-auction" class="btn btn-primary">Go to Auction &amp; Quick Contract →</button>
      </div>
    `;
    document.getElementById('play-go-auction').addEventListener('click', () => switchMode('auction'));
    return;
  }

  // Trigger Makeable/Par DD table solve in background
  ensureDdTable(d);

  const playedCards = getPlayedCardsToNode(d.playTree, d.currentNodeId);
  const playState = computePlayState(d.hands, contract, playedCards);
  const legalSet = new Set(playState.legalCards);

  // Trigger Live Mid-Play DD solve for current position
  const posKey = getPosCacheKey(d, contract, playState);
  const ddCardTricks = state.liveDdEnabled ? state.ddPosCache[posKey] : null;
  if (state.liveDdEnabled && !ddCardTricks && !playState.isComplete) {
    ensureDdPosition(d, contract, playState);
  }

  // Determine optimal trick outcome for the side currently to play (for green/red DD card coloring)
  let bestOutcomeForSide = null;
  if (ddCardTricks && !ddCardTricks._error) {
    const vals = playState.legalCards.map((c) => ddCardTricks[c]).filter((v) => v != null);
    if (vals.length > 0) {
      bestOutcomeForSide = playState.isDeclarerSideToPlay
        ? Math.max(...vals) // Declarer wants MAX declarer tricks
        : Math.min(...vals); // Defense wants MIN declarer tricks
    }
  }

  const renderTableSeat = (seat) => {
    const isActive = playState.toPlay === seat;
    const roleTag = seat === contract.declarer
      ? '<span class="pill pill-green" style="font-size:10.5px; padding:1px 6px;">Declarer</span>'
      : (seat === contract.dummy ? '<span class="pill pill-blue" style="font-size:10.5px; padding:1px 6px;">Dummy</span>' : '');
    const hand = playState.remaining[seat];

    const suitRows = SUITS.map((suit) => {
      const ranks = hand[suit] || [];
      if (state.cardImages) {
        if (!ranks.length) {
          return `<div class="play-suit-row"><span class="play-suit-icon suit-${suit}">${SUIT_SYMBOLS[suit]}</span><span style="color:#bfb8aa; font-size:12px;">—</span></div>`;
        }
        const ov = overlapForCount(ranks.length, true);
        const imgs = ranks.map((r) => {
          const card = `${suit}${r}`;
          const isLegal = isActive && legalSet.has(card);
          const dimCls = isActive && !isLegal ? 'dim' : '';
          let ddHtml = '';
          if (isLegal && ddCardTricks && !ddCardTricks._error && ddCardTricks[card] != null) {
            const tr = ddCardTricks[card];
            const delta = formatDelta(tr, contract.level);
            const isOpt = tr === bestOutcomeForSide;
            const diffFromOpt = Math.abs(tr - bestOutcomeForSide);
            const bCls = isOpt ? 'dd-opt' : (diffFromOpt === 1 ? 'dd-mid' : 'dd-bad');
            ddHtml = `<span class="dd-badge-img ${bCls}" title="Double-dummy result: ${tr} tricks for declarer (${delta})">${delta}</span>`;
          }
          return `
            <button type="button" class="play-card-img-btn ${isLegal ? 'legal' : ''} ${dimCls}" style="--card-overlap:${ov};" ${isLegal ? `data-play-card="${card}"` : 'disabled'} title="${isLegal ? `Play ${SUIT_SYMBOLS[suit]}${r === 'T' ? '10' : r}` : ''}">
              <img src="${getCardImageUri(card, state.fourColor)}" alt="${card}" />
              ${ddHtml}
            </button>
          `;
        }).join('');
        return `<div class="play-card-fan">${imgs}</div>`;
      }

      const btns = ranks.length
        ? ranks.map((r) => {
            const card = `${suit}${r}`;
            const isLegal = isActive && legalSet.has(card);
            const dimCls = isActive && !isLegal ? 'dim' : '';
            let ddHtml = '';
            if (isLegal && ddCardTricks && !ddCardTricks._error && ddCardTricks[card] != null) {
              const tr = ddCardTricks[card];
              const delta = formatDelta(tr, contract.level);
              const isOpt = tr === bestOutcomeForSide;
              const diffFromOpt = Math.abs(tr - bestOutcomeForSide);
              const bCls = isOpt ? 'dd-opt' : (diffFromOpt === 1 ? 'dd-mid' : 'dd-bad');
              ddHtml = `<span class="dd-badge ${bCls}" title="Double-dummy result: ${tr} tricks for declarer (${delta})">${delta}</span>`;
            }
            return `<button class="play-card-btn ${isLegal ? 'legal' : ''} ${dimCls}" ${isLegal ? `data-play-card="${card}"` : 'disabled'}>${r === 'T' ? '10' : r}${ddHtml}</button>`;
          }).join('')
        : '<span style="color:#bfb8aa; font-size:12px;">—</span>';
      return `<div class="play-suit-row"><span class="play-suit-icon suit-${suit}">${SUIT_SYMBOLS[suit]}</span>${btns}</div>`;
    }).join('');

    return `
      <div class="play-hand ${isActive ? 'to-play' : ''}">
        <div class="play-hand-hdr">
          <span>${esc(d.players?.[seat] || SEAT_NAMES[seat])} (${seat}) ${roleTag}</span>
          ${isActive ? '<span class="pill pill-amber" style="font-size:10.5px; padding:1px 6px;">To Play</span>' : ''}
        </div>
        ${suitRows}
      </div>
    `;
  };

  // Current trick cards placed in their N/E/S/W slots on the felt
  // If currentTrick has 0 plays and there is a just-completed trick, show the completed trick briefly with winner badge!
  const showingCompletedTrick = playState.currentTrick.plays.length === 0 && playState.completedTricks.length > 0;
  const displayTrick = showingCompletedTrick
    ? playState.completedTricks[playState.completedTricks.length - 1]
    : playState.currentTrick;

  const slotCards = { N: '', E: '', S: '', W: '' };
  for (const p of displayTrick.plays) {
    slotCards[p.seat] = state.cardImages
      ? `<img class="trick-card-img" src="${getCardImageUri(p.card, state.fourColor)}" alt="${p.card}" />`
      : `<div class="trick-card">${formatCardHtml(p.card)}</div>`;
  }

  const targetTricks = 6 + contract.level;
  const curNode = d.playTree.nodes[d.currentNodeId];
  const hasParent = Boolean(curNode?.parentId);
  const hasNextChild = Boolean(curNode?.children?.length > 0);
  const allLines = listAllLines(d.playTree);
  const activePathIds = new Set(getPathNodes(d.playTree, d.currentNodeId).map((n) => n.id));

  const linesHtml = allLines.map((line, idx) => {
    const lineState = computePlayState(d.hands, contract, line.cards);
    const isActiveLine = line.pathIds.includes(d.currentNodeId);
    const isEditing = state.editingLineLeafId === line.leafId;
    const summary = lineState.isComplete
      ? `${formatDelta(lineState.declarerTricks, contract.level)} (${lineState.declarerTricks} tr)`
      : `${line.cards.length} cards (${lineState.declarerTricks}-${lineState.defenseTricks})`;

    if (isEditing) {
      return `
        <div class="line-pill-row ${isActiveLine ? 'active' : ''}">
          <div class="line-rename-row">
            <input type="text" class="line-rename-input" id="line-rename-field" maxlength="60" value="${esc(line.name)}" placeholder="Scenario name…" />
            <button type="button" class="btn btn-primary btn-xs" id="btn-save-line-name" data-save-line="${line.leafId}">Save</button>
            <button type="button" class="btn btn-secondary btn-xs" id="btn-cancel-line-name">Cancel</button>
          </div>
        </div>
      `;
    }

    return `
      <div class="line-pill-row ${isActiveLine ? 'active' : ''}" data-select-line="${line.leafId}">
        <div>
          <strong style="font-size:13px;" data-dblclick-rename="${line.leafId}" title="Double-click or click Rename to edit name">${esc(line.name)}</strong>
          <span style="font-size:12px; color:var(--text-muted); margin-left:6px;">${summary}</span>
        </div>
        <div style="display:flex; gap:4px;">
          <button type="button" class="btn btn-secondary btn-xs" data-rename-line="${line.leafId}" title="Rename this line / What-If scenario">✎ Rename</button>
          ${allLines.length > 1 && idx > 0 ? `<button type="button" class="btn btn-danger btn-xs" data-delete-line="${line.leafId}" title="Delete this branch">×</button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  $app.innerHTML = `
    <div class="play-studio-layout">
      <div style="display:flex; flex-direction:column; gap:14px;">
        <section class="table-stage">
          <div class="table-top-bar">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="pill pill-green" style="font-size:13.5px;">${formatContractHtml(contract)}</span>
              <span class="pill ${d.vul === 'None' ? 'pill-muted' : 'pill-red'}">Vul: ${d.vul}</span>
              <span class="pill pill-blue">Declarer: ${playState.declarerTricks} / ${targetTricks}</span>
              <span class="pill pill-muted">Defense: ${playState.defenseTricks}</span>
              ${playState.isComplete ? `<span class="pill ${playState.declarerTricks >= targetTricks ? 'pill-green' : 'pill-red'}">Final: ${formatDelta(playState.declarerTricks, contract.level)}</span>` : ''}
            </div>
            <div style="display:flex; gap:6px; align-items:center;">
              <button id="btn-toggle-live-dd" class="btn ${state.liveDdEnabled ? 'btn-toggle-on' : 'btn-secondary'} btn-sm">
                📊 Live DD: ${state.liveDdEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div class="compass-play">
            <div class="cp-n">${renderTableSeat('N')}</div>
            <div class="cp-w">${renderTableSeat('W')}</div>
            <div class="cp-felt felt-box">
              ${renderFeltVulBars(d.vul, d.dealer)}
              <div class="felt-slot-n">${slotCards.N}</div>
              <div class="felt-slot-w">${slotCards.W}</div>
              <div class="felt-slot-c">
                ${playState.isComplete
                  ? `<strong>Hand Complete</strong><br/>${formatDelta(playState.declarerTricks, contract.level)} (${playState.declarerTricks} tricks)`
                  : (showingCompletedTrick
                      ? `<div>Trick ${displayTrick.number} won by<br/><strong>${SEAT_NAMES[displayTrick.winner]}</strong></div>`
                      : `<div>Trick ${playState.currentTrick.number}</div><div><strong>${SEAT_NAMES[playState.toPlay]}</strong> to play</div>`)}
              </div>
              <div class="felt-slot-e">${slotCards.E}</div>
              <div class="felt-slot-s">${slotCards.S}</div>
            </div>
            <div class="cp-e">${renderTableSeat('E')}</div>
            <div class="cp-s">${renderTableSeat('S')}</div>
          </div>

          <div class="transport-bar">
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button id="btn-play-start" class="btn btn-secondary btn-sm" ${hasParent ? '' : 'disabled'}>⏮ Start</button>
              <button id="btn-play-back" class="btn btn-secondary btn-sm" ${hasParent ? '' : 'disabled'}>◀ Back 1 Card</button>
              <button id="btn-play-fwd" class="btn btn-secondary btn-sm" ${hasNextChild ? '' : 'disabled'}>▶ Forward</button>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button id="btn-dd-autoplay" class="btn btn-primary btn-sm" ${playState.isComplete || !ddCardTricks || ddCardTricks._error ? 'disabled' : ''} title="Play an optimal Double-Dummy card for the active seat">
                ⚡ Play Optimal (DD)
              </button>
              <button id="btn-play-reset" class="btn btn-danger btn-sm" ${d.playTree.nodes[d.playTree.rootId].children.length ? '' : 'disabled'}>Reset All Lines</button>
            </div>
          </div>
        </section>

        ${renderDdTableCard(d, contract)}
      </div>

      <aside style="display:flex; flex-direction:column; gap:14px;">
        <section class="card">
          <div class="card-header" style="margin-bottom:8px;">
            <h3 class="card-title">🌿 What-If Lines (${allLines.length})</h3>
            <span style="font-size:11.5px; color:var(--text-muted);">Step back &amp; play a different card to branch</span>
          </div>
          <div class="line-pill-list">${linesHtml}</div>

          <label style="margin-top:8px;">Interactive Play Tree (click any card to jump)</label>
          <div class="play-tree-box">${renderPlayTreeHtml(d.playTree, d.currentNodeId)}</div>
        </section>

        <section class="card">
          <div class="card-header" style="margin-bottom:8px;">
            <h3 class="card-title" style="font-size:14.5px;">📝 Commentary at Current Position</h3>
            <span class="pill pill-muted">${curNode?.card ? `After ${curNode.seat}: ${curNode.card}` : 'Start of Play'}</span>
          </div>
          <textarea id="node-note-input" placeholder="Add teaching commentary or What-If explanation at this card…">${esc(curNode?.note || '')}</textarea>
        </section>

        ${d.auction.length ? `
          <section class="card">
            <div class="card-header" style="margin-bottom:8px;">
              <h3 class="card-title" style="font-size:14.5px;">Auction Summary</h3>
            </div>
            ${renderAuctionTable(d.dealer, d.vul, d.auction)}
          </section>
        ` : ''}
      </aside>
    </div>
  `;

  // Bind play events
  $app.querySelectorAll('[data-play-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const card = btn.dataset.playCard;
      const res = playCardInTree(d.playTree, d.currentNodeId, card, playState.toPlay);
      d.playTree = res.tree;
      d.currentNodeId = res.nodeId;
      if (res.branched) {
        showToast(`Created new What-If branch with ${card}!`, 'success');
      }
      render();
    });
  });

  document.getElementById('btn-toggle-live-dd').addEventListener('click', () => {
    state.liveDdEnabled = !state.liveDdEnabled;
    render();
  });

  document.getElementById('btn-play-start').addEventListener('click', () => {
    d.currentNodeId = d.playTree.rootId;
    render();
  });

  document.getElementById('btn-play-back').addEventListener('click', () => {
    if (curNode?.parentId) {
      d.currentNodeId = curNode.parentId;
      render();
    }
  });

  document.getElementById('btn-play-fwd').addEventListener('click', () => {
    if (curNode?.children?.length > 0) {
      d.currentNodeId = curNode.children[0];
      render();
    }
  });

  document.getElementById('btn-dd-autoplay').addEventListener('click', () => {
    if (!ddCardTricks || ddCardTricks._error || bestOutcomeForSide == null) return;
    const bestCard = playState.legalCards.find((c) => ddCardTricks[c] === bestOutcomeForSide);
    if (!bestCard) return;
    const res = playCardInTree(d.playTree, d.currentNodeId, bestCard, playState.toPlay);
    d.playTree = res.tree;
    d.currentNodeId = res.nodeId;
    render();
  });

  document.getElementById('btn-play-reset').addEventListener('click', () => {
    if (!confirm('Clear all played cards and What-If branches?')) return;
    resetPlayTree();
    render();
  });

  $app.querySelectorAll('[data-jump-node]').forEach((btn) => {
    btn.addEventListener('click', () => {
      d.currentNodeId = btn.dataset.jumpNode;
      render();
    });
  });

  $app.querySelectorAll('[data-select-line]').forEach((row) => {
    row.addEventListener('click', (ev) => {
      if (ev.target.closest('button') || ev.target.closest('input')) return;
      state.editingLineLeafId = null;
      d.currentNodeId = row.dataset.selectLine;
      render();
    });
  });

  $app.querySelectorAll('[data-rename-line]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      state.editingLineLeafId = btn.dataset.renameLine;
      render();
    });
  });

  $app.querySelectorAll('[data-dblclick-rename]').forEach((el) => {
    el.addEventListener('dblclick', (ev) => {
      ev.stopPropagation();
      state.editingLineLeafId = el.dataset.dblclickRename;
      render();
    });
  });

  const renameField = document.getElementById('line-rename-field');
  if (renameField) {
    renameField.focus();
    renameField.select();
    const commitRename = () => {
      const leafId = document.getElementById('btn-save-line-name')?.dataset.saveLine;
      if (leafId) {
        d.playTree = renameLineInTree(d.playTree, leafId, renameField.value);
      }
      state.editingLineLeafId = null;
      render();
    };
    renameField.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        commitRename();
      } else if (ev.key === 'Escape') {
        state.editingLineLeafId = null;
        render();
      }
    });
    document.getElementById('btn-save-line-name')?.addEventListener('click', commitRename);
    document.getElementById('btn-cancel-line-name')?.addEventListener('click', () => {
      state.editingLineLeafId = null;
      render();
    });
  }

  $app.querySelectorAll('[data-delete-line]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      // Find the fork root for this leaf
      const path = getPathNodes(d.playTree, btn.dataset.deleteLine);
      let branchStartId = btn.dataset.deleteLine;
      for (let i = path.length - 1; i >= 1; i--) {
        const parent = d.playTree.nodes[path[i].parentId];
        if (parent && parent.children.length > 1) {
          branchStartId = path[i].id;
          break;
        }
      }
      const res = deleteBranchFromNode(d.playTree, branchStartId);
      d.playTree = res.tree;
      if (!d.playTree.nodes[d.currentNodeId]) d.currentNodeId = res.fallbackNodeId;
      showToast('Deleted What-If branch.', 'info');
      render();
    });
  });

  document.getElementById('node-note-input').addEventListener('input', (ev) => {
    if (d.playTree.nodes[d.currentNodeId]) {
      d.playTree.nodes[d.currentNodeId].note = ev.target.value;
      syncUnsavedIndicator();
    }
  });

  const ddToggle = document.getElementById('btn-dd-mode-toggle');
  if (ddToggle) {
    ddToggle.addEventListener('click', () => {
      state.ddShowTricks = !state.ddShowTricks;
      render();
    });
  }
}

// ============================================================
// RENDER: MODE 1 — LIBRARY (SAVED DEALS & EXAMPLES)
// ============================================================

function targetModeForDeal(deal) {
  if (!isFullDeal(deal.hands)) return 'edit';
  const c = getEffectiveContract(deal);
  return c && !c.passedOut ? 'play' : 'auction';
}

function renderLibraryMode() {
  const d = state.deal;
  const isSignedIn = Boolean(state.user);
  const localDeals = listSavedDeals();
  const saved = getActiveLibraryDeals();
  const cloudIds = new Set(state.cloudDeals.map((x) => x.id));
  const unsyncedLocalDeals = isSignedIn ? localDeals.filter((x) => !cloudIds.has(x.id)) : [];

  const savedHtml = state.cloudLoading && isSignedIn && saved.length === 0
    ? '<div style="text-align:center; padding:26px; color:var(--text-muted); font-size:13.5px;">☁️ Loading your cloud deals…</div>'
    : saved.length === 0
      ? `<div style="text-align:center; padding:26px; color:var(--text-muted); font-size:13.5px;">No saved deals yet. Click <strong>+ Blank Deal</strong> or <strong>🎲 Random Deal</strong> to create one, then click <strong>💾 Save Deal</strong> to save it ${isSignedIn ? 'to your cloud library' : 'here'}.</div>`
      : saved.map((item) => {
        const c = getEffectiveContract(item);
        const linesCount = listAllLines(item.playTree || createEmptyPlayTree()).length;
        const isCurrent = item.id === d.id;
        return `
          <div class="lib-item ${isCurrent ? 'current' : ''}">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:6px;">
              <div>
                <div style="font-weight:800; font-size:14.5px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                  ${esc(item.title)}
                  ${isCurrent ? '<span class="pill pill-green" style="font-size:10.5px;">Current Deal</span>' : ''}
                </div>
                <div style="font-size:12px; color:var(--text-muted);">
                  Board #${item.boardNumber || 1} • Vul: ${item.vul} • ${c ? formatContractHtml(c) : 'No contract'} • ${linesCount} line${linesCount === 1 ? '' : 's'}
                </div>
              </div>
              <button class="btn btn-danger btn-xs" data-del-deal="${item.id}">Delete</button>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button class="btn btn-primary btn-xs" data-load-deal="${item.id}">Open in Studio</button>
              <button class="btn btn-secondary btn-xs" data-export-deal="${item.id}">🔗 Share / Export</button>
              <button class="btn btn-secondary btn-xs" data-copy-deal-url="${item.id}">Copy Link</button>
            </div>
          </div>
        `;
      }).join('');

  $app.innerHTML = `
    <div class="library-grid">
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">${isSignedIn ? '☁️ Cloud Deals Library' : '📚 Saved Deals Library (Local)'}</h2>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button id="lib-new-empty" class="btn btn-secondary btn-sm">+ Blank Deal</button>
            <button id="lib-new-random" class="btn btn-secondary btn-sm">🎲 Random Deal</button>
            <button id="lib-import-btn" class="btn btn-secondary btn-sm">📥 Import</button>
            <button id="lib-save-current" class="btn btn-primary btn-sm">💾 Save Current</button>
          </div>
        </div>

        ${isSignedIn ? `
          <div class="cloud-banner">
            <span>☁️ Synced to your account (<strong>${esc(state.user.displayName || state.user.email)}</strong>) — access your saved deals from any device.</span>
            ${unsyncedLocalDeals.length > 0 ? `<button id="btn-sync-local-cloud" class="btn btn-primary btn-xs">☁️ Import ${unsyncedLocalDeals.length} Local Deal${unsyncedLocalDeals.length === 1 ? '' : 's'} to Cloud</button>` : ''}
          </div>
          ${state.cloudError ? `<div class="auth-error">Cloud sync notice: ${esc(state.cloudError)}</div>` : ''}
        ` : `
          <div class="cloud-banner">
            <span>Saved locally in this browser. Sign in with <strong>Google</strong> or <strong>Email</strong> to access your deals anywhere.</span>
            <button id="btn-lib-signin" class="btn btn-primary btn-xs">👤 Sign In to Sync</button>
          </div>
        `}

        ${savedHtml}
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="card-title">🎯 Built-in Interactive Examples</h2>
          <a href="/instructions.html#examples" target="_blank" class="btn btn-secondary btn-xs">View in Instructions ↗</a>
        </div>
        <p style="font-size:12.5px; color:var(--text-muted); margin-top:-4px; margin-bottom:10px;">
          Load any double-dummy verified teaching deal directly into the Studio:
        </p>
        <div class="examples-grid">
          ${EXAMPLE_CATALOG.map((ex) => `
            <div class="example-card">
              <div>
                <div class="example-card-meta">
                  <span class="pill pill-green" style="font-size:10.5px;">${esc(ex.category)}</span>
                  <span class="pill pill-muted" style="font-size:10.5px;">${esc(ex.tag)}</span>
                </div>
                <div class="example-card-title" style="font-size:13.5px;">${esc(ex.title)}</div>
                <p class="example-card-desc" style="font-size:12px !important;">${esc(ex.subtitle)}</p>
              </div>
              <div class="example-card-actions">
                <button type="button" class="btn btn-primary btn-xs" data-load-example="${ex.id}">Load in Studio →</button>
              </div>
            </div>
          `).join('')}
        </div>
      </section>
    </div>
  `;

  document.getElementById('lib-save-current').addEventListener('click', persistCurrentDeal);
  document.getElementById('lib-import-btn').addEventListener('click', () => {
    confirmUnsavedChanges('import another deal', openImportModal);
  });

  const libSignIn = document.getElementById('btn-lib-signin');
  if (libSignIn) libSignIn.addEventListener('click', () => openAuthModal('signin'));

  const syncLocalBtn = document.getElementById('btn-sync-local-cloud');
  if (syncLocalBtn) {
    syncLocalBtn.addEventListener('click', async () => {
      syncLocalBtn.disabled = true;
      syncLocalBtn.textContent = 'Importing…';
      let ok = 0;
      for (const item of unsyncedLocalDeals) {
        try {
          await saveCloudDeal(state.user.uid, item, item.createdAt || null);
          ok++;
        } catch {
          // continue importing remaining
        }
      }
      showToast(`Imported ${ok} local deal${ok === 1 ? '' : 's'} into your Cloud Library!`, 'success');
      render();
    });
  }

  document.getElementById('lib-new-empty').addEventListener('click', startNewBlankDeal);

  document.getElementById('lib-new-random').addEventListener('click', () => {
    confirmUnsavedChanges('create a new random deal', () => {
      state.deal = {
        ...createBlankDeal(getAllKnownDealsForNumbering()),
        hands: dealRandomHands(),
      };
      state.editSeat = 'N';
      state.editingLineLeafId = null;
      // Random deal starts unsaved so user is reminded to save if they want to keep it
      state.savedSnapshot = '';
      switchMode('edit');
    });
  });

  $app.querySelectorAll('[data-load-example]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ex = getExampleById(btn.dataset.loadExample);
      if (!ex) return;
      confirmUnsavedChanges(`load "${ex.title}"`, () => {
        state.deal = ex.build();
        state.editSeat = 'N';
        state.editingLineLeafId = null;
        markDealClean();
        showToast(`Loaded example: ${ex.title}`, 'success');
        switchMode(ex.startMode || 'play');
      });
    });
  });

  $app.querySelectorAll('[data-load-deal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = saved.find((x) => x.id === btn.dataset.loadDeal);
      if (!found) return;
      if (found.id === state.deal?.id) {
        switchMode(targetModeForDeal(state.deal));
        return;
      }
      confirmUnsavedChanges(`open "${found.title}"`, () => {
        state.deal = JSON.parse(JSON.stringify(found));
        state.editingLineLeafId = null;
        markDealClean();
        switchMode(targetModeForDeal(state.deal));
      });
    });
  });

  $app.querySelectorAll('[data-export-deal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = saved.find((x) => x.id === btn.dataset.exportDeal);
      if (!found) return;
      if (found.id === state.deal?.id) {
        switchMode('export');
        return;
      }
      confirmUnsavedChanges(`open "${found.title}" for export`, () => {
        state.deal = JSON.parse(JSON.stringify(found));
        state.editingLineLeafId = null;
        markDealClean();
        switchMode('export');
      });
    });
  });

  $app.querySelectorAll('[data-copy-deal-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = saved.find((x) => x.id === btn.dataset.copyDealUrl);
      if (found) copyText(encodeDealToShareUrl(found), 'Copied shareable Studio link!');
    });
  });

  $app.querySelectorAll('[data-del-deal]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this saved deal?')) return;
      const targetId = btn.dataset.delDeal;
      if (state.user) {
        try {
          await deleteCloudDeal(state.user.uid, targetId);
          showToast('Deleted deal from Cloud Library.', 'info');
        } catch (err) {
          showToast(`Delete failed: ${err.message}`, 'error');
        }
      } else {
        deleteDealFromLibrary(targetId);
        showToast('Deleted saved deal.', 'info');
        render();
      }
    });
  });
}

// ============================================================
// RENDER: MODE 5 — SHARE & EXPORT
// ============================================================

function renderExportMode() {
  const d = state.deal;
  const contract = getEffectiveContract(d);
  const activePathNodes = getPathNodes(d.playTree, d.currentNodeId).filter((n) => n.card);
  const activeCards = activePathNodes.map((n) => n.card);
  const allLines = listAllLines(d.playTree);
  const activeLine = allLines.find((l) => l.pathIds.includes(d.currentNodeId)) || allLines[0] || { name: 'Line 1', cards: [], leafId: d.playTree.rootId };
  const full = isFullDeal(d.hands);

  const shareUrl = encodeDealToShareUrl(d);
  const bwCode = full ? exportToBridgeWinnersCode({ ...d, contract }, activeCards) : '';
  const intoBridgeUrl = full ? exportToIntoBridgeUrl({ ...d, contract }, activeCards) : '';
  const bboUrl = full ? exportToBboUrl({ ...d, contract }, activeCards) : '';
  const linStr = full ? exportToBboLin({ ...d, contract }, activeCards) : '';
  const pbnStr = full ? exportToPbn({ ...d, contract }, activeCards) : '';

  let activePlaySummary = 'No cards played yet (start of play)';
  if (activePathNodes.length > 0) {
    const chunks = [];
    for (let i = 0; i < activePathNodes.length; i += 4) {
      const trickNum = Math.floor(i / 4) + 1;
      const trickStr = activePathNodes
        .slice(i, i + 4)
        .map((n) => `${n.seat}:${formatCardHtml(n.card)}`)
        .join(' ');
      chunks.push(`<strong>T${trickNum}:</strong> ${trickStr}`);
    }
    activePlaySummary = chunks.join(' &nbsp;•&nbsp; ');
  }

  let trickScoreBadge = '';
  if (full && contract && !contract.passedOut) {
    const pst = computePlayState(d.hands, contract, activeCards);
    trickScoreBadge = `<span class="pill pill-blue">${activeCards.length} card${activeCards.length === 1 ? '' : 's'} played • Decl ${pst.declarerTricks}–${pst.defenseTricks} Def</span>`;
  }

  const miniHandsHtml = SEATS.map((seat) => {
    const hand = d.hands[seat];
    const suitsStr = SUITS.map((s) => {
      const r = hand[s] || [];
      return `<span class="suit-${s}">${SUIT_SYMBOLS[s]}</span>${r.length ? r.map((x) => (x === 'T' ? '10' : x)).join('') : '—'}`;
    }).join(' ');
    return `<div><strong>${seat}:</strong> ${suitsStr}</div>`;
  }).join('');

  $app.innerHTML = `
    <div class="library-grid">
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">📋 Deal &amp; Line Being Exported</h2>
          <button id="exp-save-deal" class="btn btn-primary btn-sm">💾 Save Deal</button>
        </div>

        <div class="export-context-box" style="margin-bottom:0;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
            <div style="display:flex; gap:10px; align-items:center;">
              ${renderMiniFeltVul(d.boardNumber, d.vul)}
              <div>
                <div style="font-size:11px; text-transform:uppercase; letter-spacing:0.06em; color:var(--accent); font-weight:800;">Currently Exporting</div>
                <div style="font-size:15.5px; font-weight:800; margin-top:2px;">${esc(d.title || 'Deal 1')}</div>
                <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">
                  Board #${d.boardNumber || 1} • Dealer: ${SEAT_NAMES[d.dealer]} • <span class="${d.vul === 'None' ? '' : 'suit-H'}" style="font-weight:700;">Vul: ${d.vul}</span> • ${contract ? formatContractHtml(contract) : 'No contract set'}
                </div>
              </div>
            </div>
            <div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">
              <span class="pill pill-green">🌿 ${esc(activeLine.name)}</span>
              ${trickScoreBadge}
            </div>
          </div>

          ${allLines.length > 1 ? `
            <div style="margin-top:10px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <label for="exp-select-line" style="margin:0; white-space:nowrap;">Line to export (BW / IntoBridge / BBO / LIN / PBN):</label>
              <select id="exp-select-line" style="width:auto; min-width:190px; padding:4px 8px; font-size:12.5px;">
                ${allLines.map((l) => `<option value="${l.leafId}" ${l.leafId === activeLine.leafId ? 'selected' : ''}>${esc(l.name)} (${l.cards.length} cards)</option>`).join('')}
              </select>
            </div>
          ` : ''}

          <div class="export-mini-hands">${miniHandsHtml}</div>
          <div class="export-play-seq">
            <strong>Exported Play Sequence (${esc(activeLine.name)}):</strong> ${activePlaySummary}
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="card-title">🔗 Share &amp; Export Formats</h2>
        </div>

        <div style="margin-bottom:14px;">
          <label>Studio Shareable Link (includes all ${allLines.length} What-If line${allLines.length === 1 ? '' : 's'} &amp; notes)</label>
          <div style="display:flex; gap:6px;">
            <input type="text" readonly value="${esc(shareUrl)}" />
            <button id="exp-copy-studio" class="btn btn-primary btn-sm">Copy</button>
          </div>
        </div>

        ${full ? `
          <div style="margin-bottom:14px;">
            <label>Bridge Winners Article Embed Code (${esc(activeLine.name)}) — paste directly into a Bridge Winners article</label>
            <textarea readonly style="font-family:ui-monospace,monospace; font-size:12px; min-height:66px;">${esc(bwCode)}</textarea>
            <button id="exp-copy-bw" class="btn btn-primary btn-xs" style="margin-top:5px;">Copy Bridge Winners Code</button>
          </div>

          <div style="margin-bottom:14px;">
            <label>IntoBridge Hand Viewer URL (${esc(activeLine.name)})</label>
            <div style="display:flex; gap:6px;">
              <input type="text" readonly value="${esc(intoBridgeUrl)}" />
              <button id="exp-copy-ib" class="btn btn-primary btn-sm">Copy</button>
              <a href="${esc(intoBridgeUrl)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Open ↗</a>
            </div>
          </div>

          <div style="margin-bottom:14px;">
            <label>BBO Hand Viewer URL (${esc(activeLine.name)})</label>
            <div style="display:flex; gap:6px;">
              <input type="text" readonly value="${esc(bboUrl)}" />
              <button id="exp-copy-bbo" class="btn btn-primary btn-sm">Copy</button>
              <a href="${esc(bboUrl)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Open ↗</a>
            </div>
          </div>

          <div style="margin-bottom:14px;">
            <label>BBO LIN String (${esc(activeLine.name)})</label>
            <textarea readonly style="font-family:ui-monospace,monospace; font-size:12px;">${esc(linStr)}</textarea>
            <button id="exp-copy-lin" class="btn btn-primary btn-xs" style="margin-top:5px;">Copy LIN</button>
          </div>

          <div>
            <label>Standard PBN (${esc(activeLine.name)})</label>
            <textarea readonly style="font-family:ui-monospace,monospace; font-size:12px; min-height:110px;">${esc(pbnStr)}</textarea>
            <div style="display:flex; gap:6px; margin-top:5px;">
              <button id="exp-copy-pbn" class="btn btn-primary btn-xs">Copy PBN</button>
              <button id="exp-dl-pbn" class="btn btn-secondary btn-xs">⬇ Download .pbn</button>
            </div>
          </div>
        ` : `<div style="font-size:13px; color:var(--amber);">Finish assigning all 52 cards in <strong>Edit Deal</strong> to export Bridge Winners, IntoBridge, BBO, LIN, or PBN.</div>`}
      </section>
    </div>
  `;

  document.getElementById('exp-save-deal').addEventListener('click', persistCurrentDeal);

  const expSelectLine = document.getElementById('exp-select-line');
  if (expSelectLine) {
    expSelectLine.addEventListener('change', (ev) => {
      d.currentNodeId = ev.target.value;
      render();
    });
  }

  document.getElementById('exp-copy-studio').addEventListener('click', () => copyText(shareUrl, 'Copied Studio share link!'));
  if (full) {
    document.getElementById('exp-copy-bw').addEventListener('click', () => copyText(bwCode, 'Copied Bridge Winners embed code!'));
    document.getElementById('exp-copy-ib').addEventListener('click', () => copyText(intoBridgeUrl, 'Copied IntoBridge Hand Viewer URL!'));
    document.getElementById('exp-copy-bbo').addEventListener('click', () => copyText(bboUrl, 'Copied BBO Hand Viewer URL!'));
    document.getElementById('exp-copy-lin').addEventListener('click', () => copyText(linStr, 'Copied LIN string!'));
    document.getElementById('exp-copy-pbn').addEventListener('click', () => copyText(pbnStr, 'Copied PBN!'));
    document.getElementById('exp-dl-pbn').addEventListener('click', () => {
      const blob = new Blob([pbnStr], { type: 'text/plain;charset=utf-8' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = `${(d.title || 'deal').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pbn`;
      a.click();
      URL.revokeObjectURL(u);
    });
  }
}

// ============================================================
// IMPORT MODAL (PBN / LIN / BBO URL)
// ============================================================

function buildDealFromParsed(parsed, hashPlayIndex = null) {
  let tree = createEmptyPlayTree();
  const evalSt = evaluateAuction(parsed.dealer, parsed.auction || []);
  const full = isFullDeal(parsed.hands);
  const canPlay = full && evalSt.complete && evalSt.contract && !evalSt.contract.passedOut;

  const linesSpec = Array.isArray(parsed.playLines) && parsed.playLines.length > 0
    ? parsed.playLines
    : (parsed.playCards?.length ? [{ name: '', cards: parsed.playCards, notes: {} }] : []);

  let firstLinePathIds = [tree.rootId];

  if (canPlay && linesSpec.length > 0) {
    linesSpec.forEach((line, idx) => {
      let curId = tree.rootId;
      const pathIds = [tree.rootId];
      let playSt = computePlayState(parsed.hands, evalSt.contract, []);
      for (let ci = 0; ci < line.cards.length; ci++) {
        const c = line.cards[ci];
        if (!playSt.legalCards.includes(c)) break;
        const step = playCardInTree(tree, curId, c, playSt.toPlay);
        tree = step.tree;
        curId = step.nodeId;
        pathIds.push(curId);
        if (line.notes && line.notes[ci + 1]) {
          tree.nodes[curId].note = line.notes[ci + 1];
        }
        playSt = computePlayState(parsed.hands, evalSt.contract, getPlayedCardsToNode(tree, curId));
      }
      if (line.name) {
        tree = renameLineInTree(tree, curId, line.name);
      }
      if (idx === 0) firstLinePathIds = pathIds;
    });
  }

  let initialNodeId = tree.rootId;
  if (hashPlayIndex !== null && Number.isFinite(hashPlayIndex) && hashPlayIndex >= 0) {
    const clamped = Math.min(hashPlayIndex, firstLinePathIds.length - 1);
    initialNodeId = firstLinePathIds[clamped];
  } else if (firstLinePathIds.length > 1) {
    // Default to start of play so user can step forward through Trick 1 (and click any card in Play Tree)
    initialNodeId = tree.rootId;
  }

  const deal = {
    id: randomId('deal'),
    title: parsed.title || 'Imported Deal',
    boardNumber: parsed.boardNumber || 1,
    dealer: parsed.dealer || 'N',
    vul: parsed.vul || 'None',
    players: parsed.players || { N: 'North', E: 'East', S: 'South', W: 'West' },
    hands: parsed.hands,
    auction: parsed.auction || [],
    quickContract: null,
    playTree: tree,
    currentNodeId: initialNodeId,
    description: '',
  };

  const targetMode = !full ? 'edit' : (canPlay ? 'play' : 'auction');
  return { deal, targetMode };
}

function openImportModal() {
  $modalRoot.innerHTML = `
    <div class="modal-backdrop" id="imp-backdrop">
      <div class="modal-card">
        <div class="modal-header">
          <h3 class="card-title">📥 Import Deal (PBN, BBO LIN, or BBO URL)</h3>
          <button class="modal-close" id="imp-close">×</button>
        </div>
        <p style="font-size:13px; color:var(--text-muted); margin-top:0;">
          Paste a <strong>BBO Hand Viewer URL</strong> (or just its <code>?lin=...</code> / <code>?n=...</code> parameters), a raw <strong>LIN</strong> string (<code>md|...|</code>), or a <strong>PBN</strong> block (<code>[Deal "N:..."]</code>). Tip: you can also append any Hand Viewer query string directly to this app’s URL!
        </p>
        <textarea id="imp-text" style="min-height:130px; font-family:ui-monospace,monospace; font-size:12px;" placeholder="https://www.bridgebase.com/tools/handviewer.html?lin=... or PBN/LIN text"></textarea>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
          <button id="imp-cancel" class="btn btn-secondary btn-sm">Cancel</button>
          <button id="imp-submit" class="btn btn-primary btn-sm">Import into Studio</button>
        </div>
      </div>
    </div>
  `;

  const close = () => { $modalRoot.innerHTML = ''; };
  document.getElementById('imp-close').addEventListener('click', close);
  document.getElementById('imp-cancel').addEventListener('click', close);
  document.getElementById('imp-backdrop').addEventListener('click', (ev) => {
    if (ev.target.id === 'imp-backdrop') close();
  });

  document.getElementById('imp-submit').addEventListener('click', () => {
    try {
      const raw = document.getElementById('imp-text').value;
      const parsed = parseAnyDealInput(raw);
      let hashIdx = null;
      const hm = String(raw || '').match(/#(\d+)\s*$/);
      if (hm) hashIdx = parseInt(hm[1], 10);

      const { deal, targetMode } = buildDealFromParsed(parsed, hashIdx);
      state.deal = deal;
      state.editingLineLeafId = null;
      markDealClean();
      close();
      showToast('Deal imported successfully!', 'success');
      switchMode(targetMode);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// ============================================================
// FEEDBACK / BUG REPORT MODAL
// ============================================================

const FEEDBACK_EMAIL = 'nsriram71@gmail.com';

function openFeedbackModal() {
  $modalRoot.innerHTML = `
    <div class="modal-backdrop" id="fb-backdrop">
      <div class="modal-card">
        <div class="modal-header">
          <h3 class="card-title">✉️ Send Feedback or Bug Report</h3>
          <button class="modal-close" id="fb-close">×</button>
        </div>
        <p style="font-size:13px; color:var(--text-muted); margin-top:0;">
          Report a bug, share feedback, or request a feature—messages are sent to
          <a href="mailto:${FEEDBACK_EMAIL}" style="color:var(--accent); font-weight:700;">${FEEDBACK_EMAIL}</a>.
        </p>

        <div style="display:grid; grid-template-columns:160px 1fr; gap:10px; margin-bottom:10px;">
          <div>
            <label for="fb-type">Type</label>
            <select id="fb-type">
              <option value="Bug Report">Bug Report</option>
              <option value="Feature Request">Feature Request</option>
              <option value="Feedback">General Feedback</option>
            </select>
          </div>
          <div>
            <label for="fb-subject">Summary</label>
            <input id="fb-subject" type="text" maxlength="120" placeholder="Short summary of the bug or idea…" />
          </div>
        </div>

        <div style="margin-bottom:10px;">
          <label for="fb-body">Details</label>
          <textarea id="fb-body" style="min-height:115px;" placeholder="What happened, or what feature would you like to see?"></textarea>
        </div>

        <label style="display:flex; align-items:center; gap:7px; cursor:pointer; font-size:12.5px; color:var(--text); margin-bottom:14px;">
          <input type="checkbox" id="fb-include-deal" checked />
          Include current deal link &amp; tab context (helpful for reproducing bugs)
        </label>

        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <button id="fb-copy" class="btn btn-secondary btn-sm" title="Copy formatted email text to clipboard">📋 Copy Message</button>
          <div style="display:flex; gap:7px; flex-wrap:wrap;">
            <button id="fb-gmail" class="btn btn-secondary btn-sm">Open in Gmail ↗</button>
            <button id="fb-mailto" class="btn btn-primary btn-sm">📧 Open Email App</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const close = () => { $modalRoot.innerHTML = ''; };
  document.getElementById('fb-close').addEventListener('click', close);
  document.getElementById('fb-backdrop').addEventListener('click', (ev) => {
    if (ev.target.id === 'fb-backdrop') close();
  });

  const buildPayload = () => {
    const type = document.getElementById('fb-type').value;
    const summary = document.getElementById('fb-subject').value.trim();
    const details = document.getElementById('fb-body').value.trim();
    const includeDeal = document.getElementById('fb-include-deal').checked;

    const subject = summary
      ? `[Bridge Hand Studio] ${type}: ${summary}`
      : `[Bridge Hand Studio] ${type}`;

    const lines = [
      `Type: ${type}`,
      '',
      details || '(Write your details here)',
    ];

    if (includeDeal && state.deal) {
      lines.push(
        '',
        '--- Diagnostic Context ---',
        `Deal Title: ${state.deal.title || 'Untitled'}`,
        `Current View: ${state.mode}`,
        `Card Images: ${state.cardImages ? 'ON' : 'OFF'} | 4-Color: ${state.fourColor ? 'ON' : 'OFF'}`,
        `Deal Link: ${encodeDealToShareUrl(state.deal)}`
      );
    }

    return { subject, body: lines.join('\n') };
  };

  document.getElementById('fb-mailto').addEventListener('click', () => {
    const { subject, body } = buildPayload();
    const href = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.location.href = href;
    showToast(`Opened email draft to ${FEEDBACK_EMAIL}`, 'success');
  });

  document.getElementById('fb-gmail').addEventListener('click', () => {
    const { subject, body } = buildPayload();
    const url = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(FEEDBACK_EMAIL)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.open(url, '_blank', 'noopener');
    showToast(`Opened Gmail compose to ${FEEDBACK_EMAIL}`, 'success');
  });

  document.getElementById('fb-copy').addEventListener('click', () => {
    const { subject, body } = buildPayload();
    copyText(`To: ${FEEDBACK_EMAIL}\nSubject: ${subject}\n\n${body}`, `Copied feedback email for ${FEEDBACK_EMAIL}!`);
  });
}

// ============================================================
// SIGN-IN / ACCOUNT MODAL (GOOGLE & EMAIL/PASSWORD)
// ============================================================

function openAuthModal(initialTab = 'signin') {
  let tab = initialTab; // 'signin' | 'signup'

  const renderModal = (errMsg = '', infoMsg = '') => {
    $modalRoot.innerHTML = `
      <div class="modal-backdrop" id="auth-backdrop">
        <div class="modal-card" style="max-width:440px;">
          <div class="modal-header">
            <h3 class="card-title">👤 Sign In to Bridge Hand Studio</h3>
            <button class="modal-close" id="auth-close">×</button>
          </div>
          <p style="font-size:13px; color:var(--text-muted); margin-top:0;">
            Sign in with Google or Email so your saved deals and What-If scenarios sync across all your devices.
          </p>

          ${errMsg ? `<div class="auth-error">${esc(errMsg)}</div>` : ''}
          ${infoMsg ? `<div class="cloud-banner" style="margin-bottom:10px;">${esc(infoMsg)}</div>` : ''}

          <button type="button" id="auth-google-btn" class="btn btn-google">
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
            </svg>
            Continue with Google
          </button>

          <div class="auth-divider">or with email &amp; password</div>

          <div class="auth-tabs">
            <button type="button" class="auth-tab-btn ${tab === 'signin' ? 'active' : ''}" data-auth-tab="signin">Sign In</button>
            <button type="button" class="auth-tab-btn ${tab === 'signup' ? 'active' : ''}" data-auth-tab="signup">Create Account</button>
          </div>

          <form id="auth-email-form">
            ${tab === 'signup' ? `
              <div style="margin-bottom:9px;">
                <label for="auth-name">Display Name (optional)</label>
                <input id="auth-name" type="text" maxlength="60" placeholder="e.g., Sriram" />
              </div>
            ` : ''}
            <div style="margin-bottom:9px;">
              <label for="auth-email">Email Address</label>
              <input id="auth-email" type="email" required autocomplete="email" placeholder="you@example.com" style="width:100%; padding:7px 10px; border:1px solid var(--border-strong); border-radius:7px; font-size:13.5px;" />
            </div>
            <div style="margin-bottom:12px;">
              <label for="auth-pass">Password</label>
              <input id="auth-pass" type="password" required minlength="6" autocomplete="${tab === 'signup' ? 'new-password' : 'current-password'}" placeholder="${tab === 'signup' ? 'At least 6 characters' : 'Your password'}" style="width:100%; padding:7px 10px; border:1px solid var(--border-strong); border-radius:7px; font-size:13.5px;" />
            </div>

            <button type="submit" id="auth-submit-btn" class="btn btn-primary" style="width:100%;">
              ${tab === 'signup' ? 'Create Account' : 'Sign In with Email'}
            </button>
          </form>

          ${tab === 'signin' ? `
            <div style="text-align:right; margin-top:8px;">
              <button type="button" id="auth-reset-btn" style="background:none; border:none; color:var(--accent); font-size:12.5px; font-weight:600; cursor:pointer; padding:0;">
                Forgot password?
              </button>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    const close = () => { $modalRoot.innerHTML = ''; };
    document.getElementById('auth-close').addEventListener('click', close);
    document.getElementById('auth-backdrop').addEventListener('click', (ev) => {
      if (ev.target.id === 'auth-backdrop') close();
    });

    $modalRoot.querySelectorAll('[data-auth-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        tab = b.dataset.authTab;
        renderModal();
      });
    });

    document.getElementById('auth-google-btn').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const res = await signInWithGoogle();
        if (res) {
          close();
          showToast(`Signed in as ${res.user.displayName || res.user.email}!`, 'success');
        }
      } catch (err) {
        renderModal(friendlyAuthError(err));
      }
    });

    document.getElementById('auth-email-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const email = document.getElementById('auth-email').value.trim();
      const password = document.getElementById('auth-pass').value;
      const name = document.getElementById('auth-name')?.value || '';
      const submitBtn = document.getElementById('auth-submit-btn');
      submitBtn.disabled = true;
      submitBtn.textContent = tab === 'signup' ? 'Creating account…' : 'Signing in…';
      try {
        if (tab === 'signup') {
          const cred = await signUpWithEmail(email, password, name);
          close();
          showToast(`Welcome, ${cred.user.displayName || cred.user.email}!`, 'success');
        } else {
          const cred = await signInWithEmail(email, password);
          close();
          showToast(`Signed in as ${cred.user.displayName || cred.user.email}!`, 'success');
        }
      } catch (err) {
        renderModal(friendlyAuthError(err));
      }
    });

    const resetBtn = document.getElementById('auth-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        const email = document.getElementById('auth-email')?.value.trim();
        if (!email) {
          renderModal('Enter your email address above first, then click Forgot password.');
          return;
        }
        try {
          await sendPasswordReset(email);
          renderModal('', `Password reset email sent to ${email}.`);
        } catch (err) {
          renderModal(friendlyAuthError(err));
        }
      });
    }
  };

  renderModal();
}

// ============================================================
// MAIN RENDER & BOOTSTRAP
// ============================================================

function switchMode(nextMode) {
  state.mode = nextMode;
  document.querySelectorAll('#mode-tabs .mode-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === nextMode);
  });
  render();
}

function render() {
  if (!state.deal) return;
  syncUnsavedIndicator();
  if (state.mode === 'library') renderLibraryMode();
  else if (state.mode === 'edit') renderEditMode();
  else if (state.mode === 'auction') renderAuctionMode();
  else if (state.mode === 'play') renderPlayMode();
  else renderExportMode();
}

document.querySelectorAll('#mode-tabs .mode-tab').forEach((btn) => {
  btn.addEventListener('click', () => switchMode(btn.dataset.mode));
});

document.getElementById('btn-new-blank-deal')?.addEventListener('click', startNewBlankDeal);

const $cardImgToggleBtn = document.getElementById('btn-toggle-card-images');
function syncCardImgToggleBtn() {
  if (!$cardImgToggleBtn) return;
  $cardImgToggleBtn.textContent = `🃏 Card Images: ${state.cardImages ? 'ON' : 'OFF'}`;
  $cardImgToggleBtn.classList.toggle('btn-light', state.cardImages);
  $cardImgToggleBtn.classList.toggle('btn-ghost', !state.cardImages);
}
syncCardImgToggleBtn();

$cardImgToggleBtn.addEventListener('click', () => {
  state.cardImages = !state.cardImages;
  saveCardImagesPref(state.cardImages);
  syncCardImgToggleBtn();
  render();
});

const $fourColorToggleBtn = document.getElementById('btn-toggle-colors');
function syncFourColorToggleBtn() {
  if (!$fourColorToggleBtn) return;
  $fourColorToggleBtn.textContent = `4-Color: ${state.fourColor ? 'ON' : 'OFF'}`;
  $fourColorToggleBtn.classList.toggle('btn-light', state.fourColor);
  $fourColorToggleBtn.classList.toggle('btn-ghost', !state.fourColor);
}
syncFourColorToggleBtn();

$fourColorToggleBtn?.addEventListener('click', () => {
  state.fourColor = !state.fourColor;
  document.body.classList.toggle('four-color', state.fourColor);
  syncFourColorToggleBtn();
  if (state.cardImages) render();
});

document.getElementById('btn-open-import').addEventListener('click', () => {
  confirmUnsavedChanges('import another deal', openImportModal);
});
document.getElementById('btn-open-feedback').addEventListener('click', openFeedbackModal);

document.getElementById('btn-quick-save').addEventListener('click', persistCurrentDeal);

document.getElementById('btn-quick-share').addEventListener('click', () => {
  copyText(encodeDealToShareUrl(state.deal), 'Copied shareable Studio link (with all What-If lines)!');
});

function init() {
  const params = new URLSearchParams(window.location.search);
  const exampleId = params.get('example');
  const ex = exampleId ? getExampleById(exampleId) : null;

  if (ex) {
    state.deal = ex.build();
    markDealClean();
    if (window.history?.replaceState) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    showToast(`Loaded example: ${ex.title}`, 'success');
    switchMode(ex.startMode || 'play');
    return;
  }

  // Support appending BBO Hand Viewer / BHP URL parameters directly to Bridge Hand Studio URL
  // e.g. /?lin=... or /?n=...&s=...&e=...&w=...&d=s&v=n&a=1sp3sp4sppp&p=dq...#4
  try {
    const parsedFromUrl = parseHandViewerParams(params);
    if (parsedFromUrl) {
      let hashIdx = null;
      const hm = String(window.location.hash || '').match(/^#(\d+)$/);
      if (hm) hashIdx = parseInt(hm[1], 10);
      const { deal, targetMode } = buildDealFromParsed(parsedFromUrl, hashIdx);
      state.deal = deal;
      markDealClean();
      showToast(`Loaded hand from URL parameters!`, 'success');
      switchMode(targetMode);
      return;
    }
  } catch (err) {
    showToast(`Could not parse URL parameters: ${err.message}`, 'error');
  }

  const fromHash = decodeDealFromShareHash(window.location.hash);
  if (fromHash) {
    state.deal = fromHash;
    markDealClean();
    showToast('Loaded shared deal from link!', 'success');
    switchMode(targetModeForDeal(state.deal));
  } else {
    state.deal = createBlankDeal(getAllKnownDealsForNumbering());
    state.isInitialBlank = true;
    markDealClean();
    switchMode('library');
  }
}

function initAuthSync() {
  renderAuthSlot();
  subscribeAuth(
    (user) => {
      state.user = user || null;
      state.authReady = true;
      state.cloudError = null;
      renderAuthSlot();

      if (unsubCloudDeals) {
        unsubCloudDeals();
        unsubCloudDeals = null;
      }

      if (user) {
        state.cloudLoading = true;
        if (state.mode === 'library') render();
        unsubCloudDeals = subscribeCloudDeals(
          user.uid,
          (deals) => {
            state.cloudDeals = deals;
            state.cloudLoading = false;
            state.cloudError = null;
            // If user is still on the untouched startup blank deal, advance its default Deal N past loaded cloud deals
            if (state.isInitialBlank && state.deal && !isDealDirty() && totalDealtCards(state.deal.hands) === 0) {
              const fresh = createBlankDeal(deals);
              state.deal.title = fresh.title;
              state.deal.boardNumber = fresh.boardNumber;
              markDealClean();
            }
            if (state.mode === 'library' || state.mode === 'edit') render();
          },
          (err) => {
            state.cloudLoading = false;
            state.cloudError = err?.message || 'Unable to sync with Cloud Firestore.';
            if (state.mode === 'library') render();
          }
        );
      } else {
        state.cloudDeals = [];
        state.cloudLoading = false;
        if (state.mode === 'library') render();
      }
    },
    (redirectErr) => {
      if (redirectErr) showToast(friendlyAuthError(redirectErr), 'error');
    }
  );
}

initAuthSync();
init();
