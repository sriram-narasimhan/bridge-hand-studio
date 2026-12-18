# Bridge Hand Studio

A modern, clean, simplified web app for creating bridge deals visually, recording auctions, stepping through card play, exploring **What-If** lines of play, and running a live **in-browser WebAssembly Double-Dummy Solver** (`bridge-dds`, Apache-2.0).

## Features

- **1. Visual 52-Card Deal Builder:**
  - Click or **drag & drop** cards from the 52-card deck onto North/East/South/West, drag cards between hands, or drag back to the deck to unassign.
  - Classic 4-hand compass layout with live card counts, HCP, dealer dot, and red vulnerability edge indicators on the center felt.
  - Shortcuts for Random Deal, Auto-Fill Remaining, Rotate Clockwise, Swap N/S, custom player names, sequential deal titles (`Deal 1`, `Deal 2`, …), and notes.
- **2. Auction Builder & Quick Contract Shortcut:**
  - Full bidding box with alerts, bid explanations, active-bidder hand highlighting, Undo / Pass Out Remainder, and a 1-click **Switch to Play** button as soon as the auction finishes.
  - Optional **Quick Contract Shortcut** to jump straight into declarer play without entering a full auction.
- **3. Interactive Card Play & What-If Branching Lab:**
  - Emerald felt trick table with compass-positioned played cards, red vulnerability strips, and green active-hand highlighting.
  - Branch unlimited What-If lines (`Line 1`, `Line 2`, …) by stepping back and playing alternative cards, with inline scenario renaming, trick-per-row Interactive Play Tree, and per-card commentary.
  - **Live Mid-Play Double-Dummy Solver (WASM Web Worker):** Exact trick outcomes (`=`, `+1`, `-1`) on every legal card at any trick, 1-click **Play Optimal (DD)**, and full **Makeable Contracts & Par** table.
- **4. Library, Import & Export:**
  - Save deals locally (ready for Cloud Firestore + Google/Email Auth sync), load 6 double-dummy verified **Interactive Examples**, and view the active deal & exported play sequence at a glance.
  - Export **Studio Shareable Links** (all What-If branches), **Bridge Winners `{handviewer ...}` embed codes**, **IntoBridge Hand Viewer URLs**, **BBO Hand Viewer URLs**, **LIN**, and **PBN**.
  - Import via modal OR by appending any BBO Hand Viewer / Bridge Hand Player query string (`?lin=...` or `?n=...&s=...&a=...&p=...#4`) directly to the app URL.
- **Display & Help Options:**
  - Optional **Card Images** mode (SVG playing cards) and **4-Color Deck** toggle across Deal Builder, Auction, and Play.
  - Built-in **Instructions** guide (`/instructions.html`) and **Feedback / Bug Report** modal.

## Local Preview

```bash
node dev_server.mjs
```

Then open http://127.0.0.1:5050.
