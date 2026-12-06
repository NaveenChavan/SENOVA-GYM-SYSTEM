#!/usr/bin/env node
/**
 * Static guard check (D-06).
 *
 * Scans main.js and verifies three things without running Electron:
 *   1. every ipcMain.on/handle channel is in exactly one list in
 *      backend/writeChannels.js (a new unwrapped handler cannot slip in),
 *   2. every guarded channel's handler calls guardWrite("<action>") before it
 *      reads input, replies, awaits or returns anything,
 *   3. every listed channel is actually registered.
 *
 * Run standalone: `node scripts/check-ipc-guards.js` (CI runs this too).
 */
const fs = require("fs");
const path = require("path");
const { GUARDED_CHANNELS, UNGUARDED_CHANNELS } = require("../backend/writeChannels.js");
const { KIOSK_ACTIONS } = require("../backend/guard.js");

// Handler registrations in main.js always start at column 0.
const HANDLER_START = /^ipcMain\.(on|handle)\(\s*["']([^"']+)["']/gm;

function splitHandlers(source) {
  const starts = [];
  let match;
  HANDLER_START.lastIndex = 0;
  while ((match = HANDLER_START.exec(source))) {
    starts.push({ index: match.index, channel: match[2] });
  }
  return starts.map((start, i) => ({
    channel: start.channel,
    code: source.slice(start.index, i + 1 < starts.length ? starts[i + 1].index : source.length),
  }));
}

// Comments are stripped before ordering checks so a stray "return" in prose
// cannot make a correctly-guarded handler look unsafe. `//` after ":" is kept
// (URLs such as https:// are not comments).
function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/gm, "$1");
}

function firstControlIndex(code) {
  const patterns = [/\bevent\.reply\s*\(/, /\bevent\.sender\b/, /\breturn\b/, /\bawait\b/];
  let first = -1;
  for (const pattern of patterns) {
    const match = pattern.exec(code);
    if (match && (first === -1 || match.index < first)) first = match.index;
  }
  return first;
}

/**
 * Returns [] when everything is classified and guarded, otherwise a list of
 * { channel, kind } where kind is:
 *   missing-guard | guard-too-late | unclassified | in-both-lists | missing-handler
 */
function analyzeIpcSource(source, { guarded = GUARDED_CHANNELS, unguarded = UNGUARDED_CHANNELS } = {}) {
  const problems = [];
  const guardedChannels = Object.keys(guarded);
  const unguardedSet = new Set(unguarded);
  const inBoth = new Set(guardedChannels.filter((channel) => unguardedSet.has(channel)));
  for (const channel of inBoth) problems.push({ channel, kind: "in-both-lists" });

  const blocks = splitHandlers(source);
  const seen = new Set();

  for (const block of blocks) {
    seen.add(block.channel);
    if (inBoth.has(block.channel)) continue;

    const action = guarded[block.channel];
    if (!action) {
      if (!unguardedSet.has(block.channel)) problems.push({ channel: block.channel, kind: "unclassified" });
      continue;
    }

    const code = stripComments(block.code);
    const eventArgument = KIOSK_ACTIONS.has(action) ? ", event" : "";
    const guardIndex = code.indexOf(`guardWrite("${action}"${eventArgument})`);
    if (guardIndex === -1) {
      problems.push({ channel: block.channel, kind: "missing-guard" });
      continue;
    }
    const controlIndex = firstControlIndex(code);
    if (controlIndex !== -1 && guardIndex > controlIndex) {
      problems.push({ channel: block.channel, kind: "guard-too-late" });
    }
  }

  const listed = new Set([...guardedChannels, ...unguarded]);
  for (const channel of listed) {
    if (inBoth.has(channel)) continue;
    if (!seen.has(channel)) problems.push({ channel, kind: "missing-handler" });
  }

  return problems;
}

function main() {
  const mainPath = path.join(__dirname, "..", "main.js");
  const source = fs.readFileSync(mainPath, "utf8");
  const problems = analyzeIpcSource(source);
  const handlers = splitHandlers(source);

  if (problems.length) {
    console.error("[ipc-guards] FAILED:");
    for (const p of problems) console.error(`  - ${p.channel}: ${p.kind}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `[ipc-guards] OK — ${handlers.length} handlers (${Object.keys(GUARDED_CHANNELS).length} guarded, ${UNGUARDED_CHANNELS.length} unguarded).`,
  );
}

if (require.main === module) main();

module.exports = { splitHandlers, analyzeIpcSource };
