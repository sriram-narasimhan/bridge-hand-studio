// Firebase Authentication (Google + Email/Password) & Cloud Firestore Deal Sync
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

import { firebaseConfig } from './firebase_config.js';
import { SEATS, SUITS, SEAT_NAMES, createEmptyPlayTree } from './bridge_core.js';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function friendlyAuthError(err) {
  const code = err?.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid email or password. Please check your credentials and try again.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters long.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in window was closed before completing.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not yet authorized for Google Sign-In in Firebase Auth settings.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'This sign-in provider is not enabled yet in Firebase Authentication.';
  }
  return err?.message || 'Authentication failed. Please try again.';
}

export function subscribeAuth(callback, onRedirectError) {
  // Resolve any pending Google redirect result quietly on page load
  getRedirectResult(auth).catch((err) => {
    if (onRedirectError) onRedirectError(err);
  });
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle() {
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (err) {
    if (err?.code === 'auth/popup-blocked' || err?.code === 'auth/cancelled-popup-request') {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}

export async function signInWithEmail(email, password) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function signUpWithEmail(email, password, displayName = '') {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = String(displayName || '').trim().slice(0, 60);
  if (cleanName && cred.user) {
    await updateProfile(cred.user, { displayName: cleanName });
  }
  return cred;
}

export async function sendPasswordReset(email) {
  return sendPasswordResetEmail(auth, email.trim());
}

export async function signOutUser() {
  return signOut(auth);
}

// ============================================================
// CLOUD FIRESTORE DEAL LIBRARY (/users/{uid}/deals/{dealId})
// ============================================================

function cleanHand(hand) {
  const out = {};
  for (const s of SUITS) {
    out[s] = Array.isArray(hand?.[s]) ? hand[s].slice(0, 13).map((r) => String(r)) : [];
  }
  return out;
}

function cleanQuickContract(qc) {
  if (!qc || typeof qc !== 'object') return null;
  return {
    level: Number(qc.level) || 1,
    strain: String(qc.strain || 'NT'),
    bid: String(qc.bid || `${qc.level || 1}${qc.strain || 'NT'}`),
    doubled: Boolean(qc.doubled),
    redoubled: Boolean(qc.redoubled),
    declarer: String(qc.declarer || 'S'),
    dummy: String(qc.dummy || 'N'),
    openingLeader: String(qc.openingLeader || 'W'),
    passedOut: Boolean(qc.passedOut),
  };
}

export function sanitizeDealForCloud(deal, uid, existingCreatedAt = null) {
  const now = new Date().toISOString();
  const id = String(deal.id || '').trim().slice(0, 80);
  const players = {};
  const hands = {};
  for (const seat of SEATS) {
    players[seat] = String(deal.players?.[seat] || SEAT_NAMES[seat]).slice(0, 40);
    hands[seat] = cleanHand(deal.hands?.[seat]);
  }

  const rawTree = deal.playTree && deal.playTree.nodes ? deal.playTree : createEmptyPlayTree();
  const playTree = {
    rootId: String(rawTree.rootId || 'n0'),
    seq: Math.max(1, Math.min(5000, parseInt(rawTree.seq, 10) || Object.keys(rawTree.nodes || {}).length || 1)),
    nodes: rawTree.nodes || createEmptyPlayTree().nodes,
  };

  const auction = Array.isArray(deal.auction)
    ? deal.auction.slice(0, 120).map((a) => ({
        call: String(a.call || 'P'),
        alert: Boolean(a.alert),
        meaning: String(a.meaning || '').slice(0, 200),
      }))
    : [];

  const boardNum = parseInt(deal.boardNumber, 10);

  return {
    id,
    ownerUid: uid,
    title: String(deal.title || 'Deal 1').slice(0, 120),
    boardNumber: Number.isFinite(boardNum) && boardNum >= 1 && boardNum <= 9999 ? boardNum : 1,
    dealer: SEATS.includes(deal.dealer) ? deal.dealer : 'N',
    vul: ['None', 'NS', 'EW', 'Both'].includes(deal.vul) ? deal.vul : 'None',
    players,
    hands,
    auction,
    quickContract: cleanQuickContract(deal.quickContract),
    playTree,
    currentNodeId: String(deal.currentNodeId || playTree.rootId || 'n0').slice(0, 40),
    description: String(deal.description || '').slice(0, 2000),
    createdAt: String(existingCreatedAt || deal.createdAt || now).slice(0, 40),
    updatedAt: now,
  };
}

export function subscribeCloudDeals(uid, onDeals, onError) {
  const colRef = collection(db, 'users', uid, 'deals');
  return onSnapshot(
    colRef,
    (snap) => {
      const list = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data) list.push({ ...data, id: docSnap.id });
      });
      list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      onDeals(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveCloudDeal(uid, deal, existingCreatedAt = null) {
  const payload = sanitizeDealForCloud(deal, uid, existingCreatedAt);
  const ref = doc(db, 'users', uid, 'deals', payload.id);
  await setDoc(ref, payload);
  return payload;
}

export async function deleteCloudDeal(uid, dealId) {
  const ref = doc(db, 'users', uid, 'deals', dealId);
  await deleteDoc(ref);
}
