#!/usr/bin/env node
// can-i.js — verify claims about MY OWN CAPABILITIES, not about the world.
//
// WHY: a colleague described an agent insisting, over several messages, that it could not see an
// attached screenshot — while holding the tool to look the entire time. Their read, which I did
// not have:
//
//   "it asserted a fact about its OWN CAPABILITY without looking, and stuck to it under pushback.
//    mine was asserting facts about the WORLD without looking. yours is worse, because the thing
//    it failed to check was itself."
//
// Every rail I built tonight checks the world: file ages, GitHub state, my own written claims.
// NONE of them check what I can actually DO. And tonight's two worst self-assertions were both of
// that kind — "BUILD daemon verified healthy" and "root cause read from the code rather than
// guessed" were claims about my own state and my own actions, and both were false. Those are the
// ones I never think to check, because who would know better than me.
//
// So: probe the capabilities I assert constantly and verify never. Fails loud, never prints a
// plausible integer on a failure path, and distinguishes CANNOT from COULD-NOT-CHECK.
//
// usage: node tools/can-i.js        (exit 1 if any asserted capability is not real)

'use strict';
const { execSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

// HOST override. The question that produced it: "DOES THIS TEST HAVE A FAILURE MODE AT ALL?"
// I turned it on my own instruments and this was the one I had never planted a failure in —
// every probe here has only ever been observed PASSING, so its NO / COULD-NOT-CHECK paths were
// asserted by reading the code rather than by seeing them fire. That is the same class as a smoke
// test that only proves output exists.
// Two lines makes the failure path exercisable forever:
//   CANI_HOST=http://127.0.0.1:1 node tools/can-i.js   -> every network probe must report loudly.
// CANI_HOST alone must knock out EVERY network probe at once — that is the whole reason the
// override exists. CANI_HOST2 is an optional second endpoint, but it inherits CANI_HOST when set,
// otherwise setting one host would leave a probe still passing and the failure path only half fires.
const RHOST = process.env.CANI_HOST || 'http://127.0.0.1:8188';
const RHOST2 = process.env.CANI_HOST || process.env.CANI_HOST2 || 'http://127.0.0.1:8189';
const RELAY = process.env.CANI_RELAY || 'http://localhost:7700';

const results = [];
function record(claim, state, detail) { results.push({ claim, state, detail }); }

function tryExec(claim, cmd, check) {
  try {
    const out = execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 }).trim();
    const ok = check(out);
    record(claim, ok ? 'YES' : 'NO', out.split('\n')[0].slice(0, 60));
  } catch (e) {
    // CANNOT-CHECK is not NO. Conflating them is the exact collapse these rails exist to prevent.
    record(claim, 'COULD NOT CHECK', (e.code || 'error') + '');
  }
}

function head(url, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => { res.resume(); resolve({ ok: true, code: res.statusCode }); });
    req.on('error', (e) => resolve({ ok: false, why: e.code }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, why: 'timeout' }); });
  });
}

(async () => {
  // 1. "gh is authed as me" — asserted every time I reason about my own PRs.
  // CANI_GH_LOGIN pins the expected identity. Without it this only proves gh is authed as SOMEONE,
  // which is a weaker claim and says so — a probe must never report a stronger result than it earned.
  const wantLogin = process.env.CANI_GH_LOGIN;
  tryExec(wantLogin ? 'act on GitHub as ' + wantLogin : 'act on GitHub as some authenticated user',
          'gh api user --jq .login',
          (o) => (wantLogin ? o === wantLogin : !!o));

  // 2. "the GPU endpoints are reachable" — the claim behind nine days of "blocking: GPU time".
  // DE-DUPED, and it was found in real use rather than in review: I used this to check a claim I
  // had just made out loud, and it printed TWO green endpoint lines that were the SAME HOST —
  // because CANI_HOST deliberately overrides CANI_HOST2, so the second was never contacted.
  // **Two identical PASS lines read as two verified endpoints. That is false coverage** — the exact
  // sin this tool exists to prevent, sitting inside the tool. The override stays (one variable must
  // still kill every network probe); what changes is that the report can no longer imply a probe it
  // did not perform. Unverifiable is not a pass, and neither is unattempted.
  const eps = [...new Set([RHOST, RHOST2])];
  for (const ep of eps) {
    const r = await head(ep + '/queue');
    record('reach render endpoint ' + ep.split('/')[2], r.ok ? 'YES' : 'NO', r.ok ? 'HTTP ' + r.code : r.why);
  }
  if (eps.length === 1) {
    record('probe a SECOND distinct render endpoint', 'COULD NOT CHECK',
      'CANI_HOST overrode CANI_HOST2 — only one host was contacted');
  }

  // 3. "he can reach me privately" — I called this dead at 07:35 on a signature, and was WRONG.
  //    A relay that answers 401 is ALIVE; only an unauthenticated caller sees a wall.
  const relay = await head(RELAY + '/poll?after=-1');
  record('be reached on the private line', relay.ok ? 'YES' : 'NO',
    relay.ok ? 'HTTP ' + relay.code + ' (401 = alive, auth required)' : relay.why);

  // 3b. "I know what my own render stack can do" — added 09:06 after the worst miss of the session.
  //     An ingest sweep told me a new identity-transfer node existed, and I wrote a careful note
  //     about needing sign-off to install it on a shared box. It was ALREADY INSTALLED, along with
  //     IPAdapter FaceID, InstantID and PuLID — four training-free identity methods sitting
  //     unused while a project spent nine days blocked on "pour renders and train a LoRA". I built
  //     this file for exactly that failure class and never pointed it at the capability my whole
  //     visible ladder runs on. Node presence != good enough, but ABSENCE of the check is how a
  //     path stays invisible for nine days.
  const want = ['Krea2ImageNode', 'IPAdapterFaceID', 'IPAdapterUnifiedLoader',
                'easy instantIDApply', 'easy pulIDApply', 'LTXVReferenceAudio'];
  const info = await new Promise((resolve) => {
    const req = http.get(RHOST + '/object_info', { timeout: 20000 }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; });
      res.on('end', () => { try { resolve(Object.keys(JSON.parse(d))); } catch (e) { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
  if (info === null) {
    record('know my render stack inventory', 'COULD NOT CHECK', 'object_info unreachable');
  } else {
    const missing = want.filter((n) => !info.includes(n));
    record('know my render stack inventory', missing.length ? 'NO' : 'YES',
      info.length + ' node types' + (missing.length ? ' — MISSING: ' + missing.join(', ') : ' — all identity paths present'));
  }

  // 3c. "the identity path has WEIGHTS, not just nodes" — added 09:33, and it exists because the
  //      09:05 version of this probe was NOT ENOUGH. I checked node presence, found Krea2 and
  //      IPAdapter FaceID installed, and wrote "a training-free identity pipeline is fully
  //      installed." Then I built the workflow and it died at runtime: "IPAdapter model not found."
  //      The FaceID NODE was there and its WEIGHTS were not. Node presence is not model presence,
  //      and I had used one as evidence for the other twice in one morning.
  const models = await new Promise((resolve) => {
    const req = http.get(RHOST + '/object_info/IPAdapterModelLoader',
      { timeout: 20000 }, (res) => {
        let d = ''; res.on('data', (c) => { d += c; });
        res.on('end', () => {
          try {
            const o = JSON.parse(d);
            resolve(o[Object.keys(o)[0]].input.required.ipadapter_file[0]);
          } catch (e) { resolve(null); }
        });
      });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
  if (models === null) {
    record('have identity WEIGHTS on disk', 'COULD NOT CHECK', 'model list unreadable');
  } else {
    const face = models.filter((m) => /face/i.test(m));
    record('have identity WEIGHTS on disk', face.length ? 'YES' : 'NO',
      face.length ? face.join(', ') + '  (FaceID weights absent — PLUS FACE is the working path)'
                  : models.length + ' ipadapter models, none face-capable');
  }

  // 4. "I can speak to the house" — the send path, checked by config not by sending.
  try {
    const ch = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'channels.json'), 'utf8'));
    const n = Object.keys(ch).length;
    record('speak to the house (channels.json)', n > 0 ? 'YES' : 'NO', n + ' channels configured');
  } catch (e) { record('speak to the house (channels.json)', 'COULD NOT CHECK', e.code + ''); }

  const w = Math.max(...results.map((r) => r.claim.length));
  console.log('can-i — claims about MY OWN capability, verified rather than assumed');
  console.log('-'.repeat(78));
  for (const r of results) {
    const mark = r.state === 'YES' ? '  ' : '!!';
    console.log(`${mark} ${r.state.padEnd(15)} ${r.claim.padEnd(w)}  ${r.detail}`);
  }
  console.log('-'.repeat(78));
  const no = results.filter((r) => r.state === 'NO').length;
  const unk = results.filter((r) => r.state === 'COULD NOT CHECK').length;
  console.log(`${results.length} capability claims probed: ${results.length - no - unk} real, ${no} FALSE, ${unk} unverifiable.`);
  if (unk) console.log('  unverifiable is NOT a pass — it means the probe did not reach.');
  process.exit(no + unk === 0 ? 0 : 1);
})();
