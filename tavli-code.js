/* Tavli: code extracted from Score Pad (single-file web app)
   Source: Score Pad build published 8 Dec 2026, 17:43 UTC (live artifact = work/index.html).
   Extracted 9 Dec 2026 for reuse in another project. This is NOT a drop-in, runnable file on its own:
   it is the Tavli game code plus the small shared helpers it calls, with the remaining host-app
   functions listed below so they can be re-implemented or stubbed.

   INCLUDED
     - Rules engine TV: Portes, Plakoto and Fevga (board set-up, legal moves including the "use the most
       dice / the higher die" rules, Fevga's opening and prime limits, Plakoto pins, bearing off, winner
       and double games / mars, pip counts, position score TV.evalPos).
     - Computer players: TV.choose(T, pl, dice, level) with level 'easy' | 'hard' (Easy adds noise and the
       occasional random play, TV.EASY). The cube: the computer doubles / takes from tvWin(seat).
     - Match flow: START.tavli (opening roll, who starts), rolls, your moves, the computer's turn played
       one move at a time (resumable), game end and scoring onto the sheet (tvEnd), the doubling cube,
       two people on one phone (tvTwo).
     - Tutorial: the scripted practice game of Portes plus lessons on Plakoto, Fevga and the cube (TV_TUT, tvTut*).
     - Easy aids: unlimited undo through earlier turns (tvBackPush / tvTakeBack), risk tracker (tvRisk,
       tvTrackText), Hint reasons (tvWhy), number-key moves (tvKeyMoves).
     - Play screen: the SVG board (tvSVG), buttons (tvBtns), VIEW.tavli, ACT.tavli (taps), drag-and-drop
       checkers (tvDragInit), the sideways layout on upright phones (tvOrient).
     - CSS: tavli-code.css (Tavli board and side panel, dice, the shared screen rules it uses, theme variables).

   EXCLUDED (on purpose, for now)
     - The Expert, Κύριος Στέλιος: his AI and background workers (TXP), his remarks (STELIOS lines and every
       papouSay(...) call: cube, take/drop, hits, game and match ends), what he learns about you
       (TXP.learnTurn / learnAnswer) and the post-game "key moments" review against him (tvRevOn,
       tvReviewStart / Note / HTML / Replay, PL.tvReview). All call sites were removed and the computer's
       cube and move choices fall back to the Easy/Hard rules. The Easy risk tracker needed one Expert
       helper (TXP.shots and what it calls); it is copied here as TVS.
       PL.tvMark (points outlined by the review replay) is still read by tvSVG but is now always null.
     - Score Pad's score sheet, stats, storage, menus, animations and other games.

   HOW TAVLI PLUGS IN (Tavli is not a GMS module; it has its own START / VIEW / ACT entries)
     START.tavli(g)     start the next game of the match g (variant from the sheet's next row: tvVariant)
     VIEW.tavli(g)      returns the play screen HTML
     ACT.tavli(a, b)    handles a data-pa tap: a = action name, b = the tapped element
   The host keeps one global PL (the game in play): PL.kind = 'tavli', PL.v (variant), PL.T (position),
   PL.dice / PL.rem (dice rolled / left), PL.L (legal moves), PL.made, PL.sel, PL.turn (0 you, 1 the
   other side), PL.phase ('opening' | 'roll' | 'move' | 'confirm' | 'nomove' | 'offer' | 'cpu' | 'done'),
   PL.cube / PL.cubeOwner, PL.tut (Tutorial), PL.tvBack (undo stack), PL.msg, PL.result, PL.over.
   The match record g: g.vs = {kind, level 'easy'|'hard', me, cpu, teach (Tutorial), next}, g.rounds,
   g.columns (a 'Cube' column is optional).

   HOST FUNCTIONS USED BUT NOT INCLUDED (re-implement or stub)
     State / sheet:  PL, G() current match record, touch(id) save, render() whole app,
                     addRow(g, vals, dealer) adds a sheet row and returns it, setCell(row, pid, colId, v),
                     scoreCol(g) the score column, checkMatch(g) true when the match is over,
                     matchLine(g) "You win the match …" text, playerName(g, pid);
                     roundSumHTML (included) also needs leaders(g), roundScore(g, row, pid), fmt, commas, VSK
     Screen:         playRender() redraws the play screen, later(fn, ms) timer tied to PL,
                     msgHTML() the message line, standHTML(g, turnPid) the score chips,
                     playAct(a, el) the play screen's tap router (tvDragInit calls it to make a dropped move),
                     START / VIEW / ACT registries ({} objects keyed by game kind)
     Browser:        document, window, screen (orientation lock), setTimeout

   SECTIONS
     1. Shared helpers (esc, rnd, cloneState, easyMode, end-of-game summary)
     2. Tavli rules engine and computer players (TV), Easy tracker helper (TVS)
     3. Match flow and computer turns
     4. Tutorial, Easy aids and unlimited undo
     5. Play screen: board, buttons, taps, drag, sideways layout
     6. Host wiring excerpts (config entries, keys, hint, save/restore) — in a comment, reference only
*/


/* ======================================================================
   1. SHARED HELPERS (verbatim from Score Pad)
   ====================================================================== */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function rnd(n) {
    return Math.floor(Math.random() * n);
  }
  function cloneState(st) {
    try {
      return structuredClone(st);
    } catch (e) {
      return JSON.parse(JSON.stringify(st));
    }
  }
  function easyMode() {
    var g = G();
    return !!(g && g.vs && g.vs.level === 'easy');
  }
  function roundSumHTML(g) {
    var last = g.rounds[g.rounds.length - 1];
    if (!last) return '';
    var L = leaders(g);
    return (
      '<table class="rsum"><thead><tr><th></th><th>This ' + esc(VSK[g.vs.kind].unit || 'round') + '</th><th>Total</th></tr></thead><tbody>' +
      L.map(function (x, i) {
        var r = roundScore(g, last, x.pid),
          nm = x.pid === g.vs.me ? (VSK[g.vs.kind].team ? 'Your team' : 'You') : playerName(g, x.pid) || 'Computer';
        return (
          '<tr' + (i === 0 ? ' class="lead"' : '') + '><td class="dl">' + esc(nm) + '</td><td class="rr">' +
          (r > 0 ? '+' : '') + commas(fmt(r)) +
          '</td><td class="rt" data-from="' + (x.t - r) + '" data-to="' + x.t + '">' + commas(fmt(x.t)) + '</td></tr>'
        );
      }).join('') +
      '</tbody></table>'
    );
  }
  function whyHTML(inner) {
    return inner ? '<div class="rwhy"><p class="rwhyh">How it was scored</p>' + inner + '</div>' : '';
  }

/* ======================================================================
   2. TAVLI RULES ENGINE AND COMPUTER PLAYERS
   ====================================================================== */

  /* Tavli. Each player numbers the points 1-24 along their own path, bearing off past 1. 25 is the bar, 0 is off.
     Board indexes (0-23) are fixed; the human is player 0, whose point p is index p - 1. */
  var SHOT = [0, 11, 12, 14, 15, 15, 17, 6, 6, 5, 3, 2, 3, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0, 0, 1];
  var TV = {
    abs: function (v, pl, p) {
      return pl === 0 ? p - 1 : v === 'fevga' ? (p + 11) % 24 : 24 - p;
    },
    own: function (v, pl, a) {
      return pl === 0 ? a + 1 : v === 'fevga' ? ((a + 12) % 24) + 1 : 24 - a;
    },
    init: function (v) {
      var T = { v: v, c: [[], []], top: [], bar: [0, 0], off: [0, 0] },
        i;
      for (i = 0; i < 24; i++) {
        T.c[0].push(0);
        T.c[1].push(0);
        T.top.push(-1);
      }
      var setup =
        v === 'portes'
          ? [
              [24, 2],
              [13, 5],
              [8, 3],
              [6, 5]
            ]
          : [[24, 15]];
      [0, 1].forEach(function (pl) {
        setup.forEach(function (s) {
          var a = TV.abs(v, pl, s[0]);
          T.c[pl][a] += s[1];
          T.top[a] = pl;
        });
      });
      return T;
    },
    clone: function (T) {
      return {
        v: T.v,
        c: [T.c[0].slice(), T.c[1].slice()],
        top: T.top.slice(),
        bar: T.bar.slice(),
        off: T.off.slice()
      };
    },
    key: function (T) {
      return (
        T.c[0].join(',') +
        '|' +
        T.c[1].join(',') +
        '|' +
        (T.v === 'plakoto' ? T.top.join(',') : '') +
        '|' +
        T.bar.join(',') +
        '|' +
        T.off.join(',')
      );
    },
    at: function (T, pl, p) {
      return T.c[pl][TV.abs(T.v, pl, p)];
    },
    pinned: function (T, pl, a) {
      return T.v === 'plakoto' && T.c[pl][a] > 0 && T.c[1 - pl][a] > 0 && T.top[a] !== pl;
    },
    canBear: function (T, pl) {
      if (T.bar[pl]) return false;
      for (var p = 7; p <= 24; p++) if (TV.at(T, pl, p)) return false;
      return true;
    },
    passed: function (T, pl) {
      if (T.off[pl]) return true;
      for (var p = 1; p <= 12; p++) if (TV.at(T, pl, p)) return true;
      return false;
    },
    // Fevga: a prime (all six points of a quarter) may not be built in your own starting quarter or in
    // the other player's starting quarter. Primes anywhere else are allowed.
    trapped: function (T, pl) {
      var full = function (lo) {
        for (var p = lo; p < lo + 6; p++) if (!TV.at(T, pl, p)) return false;
        return true;
      };
      return full(19) || full(7);
    },
    single: function (T, pl, d) {
      var out = [],
        v = T.v,
        o = 1 - pl;
      function add(f, t) {
        if (t >= 1) {
          var a = TV.abs(v, pl, t),
            oc = T.c[o][a];
          if (v === 'portes' && oc >= 2) return;
          if (v === 'fevga' && oc >= 1) return;
          if (v === 'plakoto' && (oc >= 2 || (oc === 1 && T.c[pl][a] > 0 && T.top[a] === o))) return;
        }
        var m = { f: f, t: t, d: d };
        if (v === 'fevga' && t >= 1 && TV.trapped(TV.apply(T, pl, m), pl)) return;
        out.push(m);
      }
      if (v === 'portes' && T.bar[pl]) {
        add(25, 25 - d);
        return out;
      }
      var bear = TV.canBear(T, pl);
      for (var p = 24; p >= 1; p--) {
        var a = TV.abs(v, pl, p);
        if (!T.c[pl][a] || TV.pinned(T, pl, a)) continue;
        if (v === 'fevga' && p === 24 && T.c[pl][a] < 15 && !TV.passed(T, pl)) continue;
        var t = p - d;
        if (t >= 1) add(p, t);
        else if (bear) {
          var higher = false;
          if (t < 0)
            for (var q = p + 1; q <= 6; q++)
              if (TV.at(T, pl, q)) {
                higher = true;
                break;
              }
          if (!higher) add(p, 0);
        }
      }
      return out;
    },
    apply: function (T, pl, m) {
      var n = TV.clone(T),
        v = T.v,
        o = 1 - pl;
      if (m.f === 25) n.bar[pl]--;
      else {
        var a = TV.abs(v, pl, m.f);
        n.c[pl][a]--;
        if (n.c[pl][a] === 0) n.top[a] = n.c[o][a] ? o : -1;
      }
      if (m.t === 0) n.off[pl]++;
      else {
        var b = TV.abs(v, pl, m.t);
        if (v === 'portes' && n.c[o][b] === 1) {
          n.c[o][b] = 0;
          n.bar[o]++;
        }
        if (n.c[pl][b] === 0) n.top[b] = pl;
        n.c[pl][b]++;
      }
      return n;
    },
    maxLen: function (T, pl, dice) {
      if (!dice.length || TV.winner(T)) return 0;
      var best = 0,
        tried = {};
      for (var i = 0; i < dice.length; i++) {
        var d = dice[i];
        if (tried[d]) continue;
        tried[d] = 1;
        var rest = dice.slice(0, i).concat(dice.slice(i + 1)),
          ms = TV.single(T, pl, d);
        for (var j = 0; j < ms.length; j++) {
          var n = 1 + TV.maxLen(TV.apply(T, pl, ms[j]), pl, rest);
          if (n > best) best = n;
          if (best === dice.length) return best;
        }
      }
      return best;
    },
    // Moves that keep the most dice playable. With two different dice and only one playable, the higher must be used.
    legal: function (T, pl, dice, need, opening) {
      if (!need) return [];
      var out = [],
        tried = {};
      dice.forEach(function (d, i) {
        if (tried[d]) return;
        tried[d] = 1;
        var rest = dice.slice(0, i).concat(dice.slice(i + 1));
        TV.single(T, pl, d).forEach(function (m) {
          var n = TV.apply(T, pl, m);
          if (TV.winner(n) || 1 + TV.maxLen(n, pl, rest) === need) out.push(m);
        });
      });
      if (
        opening &&
        need === 1 &&
        dice.length === 2 &&
        dice[0] !== dice[1] &&
        !out.some(function (m) {
          return TV.winner(TV.apply(T, pl, m));
        })
      ) {
        var hi = Math.max(dice[0], dice[1]);
        if (
          out.some(function (m) {
            return m.d === hi;
          })
        )
          out = out.filter(function (m) {
            return m.d === hi;
          });
      }
      return out;
    },
    seqs: function (T, pl, dice) {
      var need = TV.maxLen(T, pl, dice),
        res = {},
        seen = {};
      if (!need) return [{ T: T, moves: [] }];
      (function go(S, ds, path) {
        if (path.length === need || (path.length && TV.winner(S))) {
          var k = TV.key(S);
          if (!res[k]) res[k] = { T: S, moves: path };
          return;
        }
        var sk = TV.key(S) + '#' + ds.slice().sort().join('');
        if (seen[sk]) return;
        seen[sk] = 1;
        var tried = {};
        ds.forEach(function (d, i) {
          if (tried[d]) return;
          tried[d] = 1;
          var rest = ds.slice(0, i).concat(ds.slice(i + 1));
          TV.single(S, pl, d).forEach(function (m) {
            go(TV.apply(S, pl, m), rest, path.concat([m]));
          });
        });
      })(T, dice, []);
      var list = Object.keys(res).map(function (k) {
        return res[k];
      });
      if (need === 1 && dice.length === 2 && dice[0] !== dice[1]) {
        var hi = Math.max(dice[0], dice[1]);
        if (
          list.some(function (x) {
            return x.moves[0].d === hi;
          })
        )
          list = list.filter(function (x) {
            return x.moves[0].d === hi;
          });
      }
      return list;
    },
    // {w: winner, pts: 1 or 2, how}. Plakoto: pinning the other side's last checker on its starting point wins double.
    winner: function (T) {
      for (var pl = 0; pl < 2; pl++)
        if (T.off[pl] === 15)
          return { w: pl, pts: T.off[1 - pl] === 0 ? 2 : 1, how: T.off[1 - pl] === 0 ? 'double' : 'off' };
      if (T.v === 'plakoto') {
        for (pl = 0; pl < 2; pl++) {
          var o = 1 - pl,
            a = TV.abs(T.v, o, 24);
          if (T.c[o][a] === 1 && T.c[pl][a] > 0 && T.top[a] === pl) return { w: pl, pts: 2, how: 'mother' };
        }
      }
      return null;
    },
    pip: function (T, pl) {
      var t = T.bar[pl] * 25;
      for (var p = 1; p <= 24; p++) t += TV.at(T, pl, p) * p;
      return t;
    },
    // How likely the other side is to land on pl's lone checker at point p next turn (Portes and Plakoto).
    threat: function (T, pl, p) {
      var o = 1 - pl,
        miss = 1;
      function shoot(dist) {
        if (dist > 0 && dist <= 24 && SHOT[dist]) miss *= 1 - SHOT[dist] / 36;
      }
      if (T.v === 'portes' && T.bar[o]) shoot(p);
      for (var a = 0; a < 24; a++) {
        if (!T.c[o][a] || TV.pinned(T, o, a)) continue;
        shoot(p - TV.own(T.v, pl, a));
      }
      return Math.min(0.75, 1 - miss);
    },
    // bw scales how much lone checkers are feared (1 normally; the Expert's model of you may differ).
    evalPos: function (T, pl, bw) {
      if (bw == null) bw = 1;
      var w = TV.winner(T);
      if (w) return w.w === pl ? 10000 + w.pts * 100 : -10000 - w.pts * 100;
      var v = T.v,
        o = 1 - pl,
        s = TV.pip(T, o) - TV.pip(T, pl) + (T.off[pl] - T.off[o]) * 2,
        run = 0,
        bestRun = 0;
      var race =
        v !== 'fevga' &&
        TV.pip(T, pl) &&
        (function () {
          // No contact left: both sides are past each other.
          var minO = 25,
            maxP = 0;
          for (var a = 0; a < 24; a++) {
            if (T.c[pl][a]) maxP = Math.max(maxP, TV.own(v, pl, a));
            if (T.c[o][a]) minO = Math.min(minO, TV.own(v, pl, a));
          }
          return !T.bar[0] && !T.bar[1] && minO > maxP;
        })();
      for (var p = 1; p <= 24; p++) {
        var a = TV.abs(v, pl, p),
          n = T.c[pl][a],
          on = T.c[o][a];
        if (!n) {
          run = 0;
          continue;
        }
        if (v === 'plakoto' && TV.pinned(T, pl, a)) {
          s -= 22 + (24 - p) * 0.6;
          run = 0;
          continue;
        }
        run++;
        bestRun = Math.max(bestRun, run);
        if (v === 'portes') {
          if (n >= 2) s += p <= 6 ? 5 : p <= 11 ? 3 : 1.5;
          else if (!race) s -= TV.threat(T, pl, p) * (25 - p + 8) * bw;
          if (n > 4) s -= (n - 4) * 1.2;
        } else if (v === 'plakoto') {
          if (on) s += 16 + TV.own(v, o, a) * 0.6;
          if (n >= 2 || on) s += p <= 6 ? 3.5 : 2;
          else if (!race) s -= TV.threat(T, pl, p) * (14 + (24 - p) * 0.5) * bw;
          if (p === 24 && n === 1) s -= TV.threat(T, pl, p) * 160;
          if (p === 24 && n > 1 && n < 15) s += 2;
        } else {
          var q = TV.own(v, o, a),
            behind = 0;
          for (var r = q + 1; r <= 24; r++) behind += TV.at(T, o, r);
          s += 2 + Math.min(behind, 6) * 0.5;
          if (p === 24 && n > 10) s -= (n - 10) * 1.5;
        }
      }
      if (v === 'portes') s += T.bar[o] * 6 - T.bar[pl] * 6;
      s += bestRun >= 3 ? (bestRun - 2) * 3 : 0;
      return s;
    },
    choose: function (T, pl, dice, level) {
      var list = TV.seqs(T, pl, dice);
      if (list.length === 1) return list[0].moves;
      var scored = list.map(function (x) {
        return { x: x, s: TV.evalPos(x.T, pl) + (level === 'easy' ? Math.random() * TV.EASY.noise : 0) };
      });
      scored.sort(function (a, b) {
        return b.s - a.s;
      });
      if (level === 'easy' && Math.random() < TV.EASY.wild) return scored[rnd(scored.length)].x.moves;
      return scored[0].x.moves;
    }
  };
  // How loosely Easy plays Tavli: how much it misjudges positions, and how often it moves at random.
  TV.EASY = { noise: 10, wild: 0.05 };

  // Easy tracker helper: how many of the 36 rolls let pl land on the other side's lone checker at
  // board index a (a hit in Portes, a pin in Plakoto), from position T. Copied from the Expert's code
  // (TXP.ROLLS / dice / shots / reach) because the Easy risk tracker (tvRisk) uses it.
  var TVS = {
    ROLLS: (function () {
      var r = [];
      for (var a = 1; a <= 6; a++) for (var b = a; b <= 6; b++) r.push([a, b, a === b ? 1 : 2]);
      return r;
    })(),
    dice: function (r) {
      return r[0] === r[1] ? [r[0], r[0], r[0], r[0]] : [r[0], r[1]];
    },
    shots: function (T, pl, a) {
      var o = 1 - pl,
        n = 0;
      if (T.v === 'fevga' || T.c[o][a] !== 1 || (T.v === 'plakoto' && T.c[pl][a])) return 0;
      for (var i = 0; i < 21; i++) if (TVS.reach(T, pl, TVS.dice(TVS.ROLLS[i]), a)) n += TVS.ROLLS[i][2];
      return n;
    },
    reach: function (T, pl, dice, a) {
      var seen = {};
      return (function go(S, ds) {
        var k = TV.key(S) + '#' + ds.length;
        if (seen[k]) return false;
        seen[k] = 1;
        var tried = {};
        for (var i = 0; i < ds.length; i++) {
          if (tried[ds[i]]) continue;
          tried[ds[i]] = 1;
          var ms = TV.single(S, pl, ds[i]),
            rest = ds.slice(0, i).concat(ds.slice(i + 1));
          for (var j = 0; j < ms.length; j++) {
            if (ms[j].t > 0 && TV.abs(S.v, pl, ms[j].t) === a) return true;
            if (rest.length && go(TV.apply(S, pl, ms[j]), rest)) return true;
          }
        }
        return false;
      })(T, dice);
    },
  };

/* ======================================================================
   3. MATCH FLOW AND COMPUTER TURNS (Easy / Hard)
   ====================================================================== */

  /* ----- Tavli ----- */
  var TVN = { portes: 'Portes', plakoto: 'Plakoto', fevga: 'Fevga' };
  var TVRULE = {
    portes:
      'Portes (this game) is standard backgammon. Move your checkers around the board by the dice and bear them off once all 15 are in your home quarter. You can’t land on a point held by two or more of the other player’s checkers. Landing on a single one hits it to the bar, and a checker on the bar must come back in before anything else moves.',
    plakoto:
      'Plakoto (this game): all 15 checkers start on your 24 point and move toward your home quarter, as in Portes. There is no hitting: landing on a single opposing checker pins it, and it can’t move until your checker leaves. You can’t land on a point held by two or more opposing checkers. Pinning the other player’s last checker on their starting point wins 2 points.',
    fevga:
      'Fevga (this game): all 15 checkers start on one point, in opposite corners, and both players move in the same direction. There is no hitting: a single checker blocks a point. Your first checker must pass the other player’s starting point before a second may leave yours. You may not block all six points of your own or the other player’s starting quarter.'
  };
  // The sheet's rows rotate Portes, Plakoto and Fevga, so the next row decides the game.
  function tvVariant(g) {
    var cyc = g.cycle && g.cycle.length ? g.cycle : ['Portes', 'Plakoto', 'Fevga'];
    var nm = String(cyc[g.rounds.length % cyc.length] || '').toLowerCase();
    return TVN[nm] ? nm : 'portes';
  }
  /* Two people on one phone: the second player sits in the computer's place (seat 1) and plays from
     the far side of the table; their messages and buttons face them. */
  function tvTwo() {
    var g = G();
    return !!(g && g.vs && g.vs.kind === 'tavli' && g.vs.humans && g.vs.humans.length);
  }
  function tvHuman(pl) {
    return pl === 0 || tvTwo();
  }
  // A name and its verb: "Anna wins", but "You win".
  function tvDo(pl, verb) {
    var n = tvName(pl);
    return n + ' ' + (n === 'You' ? verb.replace(/s$/, '') : verb);
  }
  function tvName(pl) {
    var g = G();
    if (!tvTwo()) return pl === 0 ? 'You' : 'The computer';
    return playerName(g, pl === 0 ? g.vs.me : g.vs.cpu) || (pl === 0 ? 'Player 1' : 'Player 2');
  }
  // The next player's turn, in a two-person game.
  function tvNextTurn() {
    PL.lastTo = null;
    PL.turn = 1 - PL.turn;
    PL.phase = 'roll';
    PL.dice = [];
    PL.rem = [];
    PL.sel = null;
    PL.L = [];
    PL.msg = (PL.msg && /hits|pins/.test(PL.msg) ? PL.msg + ' ' : '') + tvName(PL.turn) + '’s turn.';
    playRender();
  }
  START.tavli = function (g) {
    PL.v = tvVariant(g);
    PL.T = TV.init(PL.v);
    PL.dice = [];
    PL.rem = [];
    PL.sel = null;
    PL.L = [];
    PL.made = [];
    PL.turns = 0;
    PL.lastTo = null;
    PL.result = null;
    PL.cube = 1;
    PL.cubeOwner = -1;
    PL.title = 'Tavli · ' + TVN[PL.v];
    PL.tvMark = null;
    PL.tvBack = [];
    PL.tut = null;
    // A Tutorial match begins with the practice game: always the same dice, and you start.
    if (g.vs.teach && g.rounds.length === 0 && PL.v === 'portes' && !tvTwo()) {
      PL.tut = { i: 0, q: [] };
      TV_TUT.intro.forEach(tvTutSay);
      PL.turn = 0;
      PL.phase = 'roll';
      PL.msg = 'Practice game: tap Roll dice.';
      return;
    }
    if (!g.vs.next || (g.vs.next !== g.vs.me && g.vs.next !== g.vs.cpu)) {
      PL.phase = 'opening';
      PL.turn = -1;
      PL.msg = 'Roll to see who starts.';
      return;
    }
    PL.turn = g.vs.next === g.vs.cpu ? 1 : 0;
    if (tvTwo()) {
      PL.phase = 'roll';
      PL.msg = tvName(PL.turn) + ' won the last game, so ' + (tvName(PL.turn) === 'You' ? 'you start.' : 'starts.');
      return;
    }
    if (PL.turn === 0) {
      PL.phase = 'roll';
      PL.msg = 'You won the last game, so you start.';
    } else {
      PL.phase = 'cpu';
      PL.msg = 'The computer won the last game, so it starts.';
      later(tvCpu, 1000);
    }
  };
  function tvRoll() {
    var a = 1 + rnd(6),
      b = 1 + rnd(6),
      ts = tvTutStep();
    if (ts && ts.s === PL.turn) {
      a = ts.dice[0];
      b = ts.dice[1];
    }
    PL.dice = a === b ? [a, a, a, a] : [a, b];
    PL.rem = PL.dice.slice();
    PL.made = [];
    PL.sel = null;
    PL.rolled = true;
  }
  function tvHumanStart() {
    var pl = PL.turn;
    tvRoll();
    PL.turns++;
    PL.start = TV.clone(PL.T);
    PL.need0 = TV.maxLen(PL.T, pl, PL.rem);
    PL.need = PL.need0;
    var d = PL.dice[0] === PL.dice[1] ? 'double ' + PL.dice[0] + 's' : PL.dice[0] + ' and ' + PL.dice[1];
    if (!PL.need) {
      PL.phase = 'nomove';
      PL.L = [];
      PL.msg = tvName(pl) + ' rolled ' + d + '. No legal moves.';
      tvBackPush();
      return;
    }
    PL.phase = 'move';
    PL.L = TV.legal(PL.T, pl, PL.rem, PL.need, true);
    tvTutFilter();
    tvBackPush();
    var ts = tvTutStep();
    if (ts && ts.say) tvTutSay(ts.say);
    PL.msg =
      tvName(pl) + ' rolled ' +
      d +
      '.' +
      (PL.need < PL.dice.length
        ? ' Only ' + PL.need + (PL.need === 1 ? ' move is' : ' moves are') + ' possible.'
        : '');
  }
  function tvAfterMove(pl, m, before) {
    var T = PL.T,
      note = '';
    if (T.v === 'portes' && T.bar[1 - pl] > before.bar[1 - pl])
      note = tvTwo() ? tvDo(pl, 'hits') + '!' : pl === 0 ? 'Hit!' : 'The computer hits your checker.';
    if (T.v === 'plakoto' && m.t > 0) {
      var a = TV.abs(T.v, pl, m.t);
      if (T.c[1 - pl][a] && !before.c[pl][a])
        note = tvTwo() ? tvDo(pl, 'pins') + ' a checker.' : pl === 0 ? 'Pinned.' : 'The computer pins your checker.';
    }
    return note;
  }
  function tvHumanMove(m) {
    PL.kMove = null;
    var before = PL.T,
      pl = PL.turn;
    PL.T = TV.apply(PL.T, pl, m);
    PL.made.push(m);
    PL.rem.splice(PL.rem.indexOf(m.d), 1);
    PL.need--;
    PL.sel = null;
    PL.msg = tvAfterMove(pl, m, before);
    if (TV.winner(PL.T)) return tvEnd();
    if (PL.need > 0) PL.L = TV.legal(PL.T, pl, PL.rem, PL.need, false);
    tvTutFilter();
    if (PL.need <= 0 || !PL.L.length) {
      PL.phase = 'confirm';
      PL.L = [];
      PL.msg = (PL.msg ? PL.msg + ' ' : '') + 'Tap End turn, or Undo to change your moves.';
    }
  }
  // Chance of winning from here for a seat, from the position score.
  function tvWin(seat) {
    return 1 / (1 + Math.exp(-TV.evalPos(PL.T, seat) / 22));
  }
  function tvCpu() {
    var g = G();
    if (!g) return;
    if (PL.tut) return tvCpuRoll();
    var can = PL.cubeOwner !== 0 && PL.cube < 64,
      p = tvWin(1);
    if (can && p >= (g.vs.level === 'easy' ? 0.78 : 0.7)) {
      PL.phase = 'offer';
      PL.turn = 1;
      PL.sel = null;
      PL.L = [];
      PL.dice = [];
      PL.rem = [];
      PL.msg =
        'The computer doubles to ' + PL.cube * 2 + '. Take or drop?';
      playRender();
      return;
    }
    tvCpuRoll();
  }
  function tvCpuRoll() {
    var g = G();
    if (!g) return;
    // Practice game: wait while a lesson is open.
    if (PL.tut && PL.alert) {
      PL.phase = 'cpu';
      later(tvCpuRoll, 500);
      return;
    }
    PL.phase = 'cpu';
    PL.turn = 1;
    PL.sel = null;
    PL.L = [];
    tvRoll();
    PL.turns++;
    tvCpuPlay(false);
  }
  /* The computer's turn after its roll: work out the play, then make it one move at a time. It's saved
     throughout, so reopening the game mid-turn carries on from the same roll (resume). */
  function tvCpuPlay(resume) {
    var g = G();
    if (!g) return;
    var d = PL.dice[0] === PL.dice[1] ? 'double ' + PL.dice[0] + 's' : PL.dice[0] + ' and ' + PL.dice[1];
    if (!resume) {
      PL.cpuT0 = PL.T;
      PL.cpuSeq = null;
      PL.cpuI = 0;
    }
    if (resume) PL.cpuResumed = PL.dice.slice();
    if (resume && !PL.cpuSeq) {
      // Closed while he was still thinking: think again about the same roll.
      PL.T = PL.cpuT0;
      PL.rem = PL.dice.slice();
    }
    var T0 = PL.cpuT0,
      tok = (PL.cpuTok = {}),
      ts = tvTutStep();
    var go = function (seq, from) {
      if (!PL || PL.cpuTok !== tok || PL.phase !== 'cpu') return;
      PL.thinking = false;
      PL.cpuSeq = seq;
      if (!from) PL.msg = 'The computer rolled ' + d + (seq.length ? '.' : ' and cannot move.');
      playRender();
      var i = from || 0;
      (function step() {
        later(
          function () {
            if (i >= seq.length) {
              tvYourTurn();
              return;
            }
            var m = seq[i++],
              before = PL.T;
            PL.T = TV.apply(PL.T, 1, m);
            PL.cpuI = i;
            PL.rem.splice(PL.rem.indexOf(m.d), 1);
            PL.lastTo = m.t === 0 ? 'off' : TV.abs(PL.v, 1, m.t);
            var note = tvAfterMove(1, m, before);
            if (note) PL.msg = note;
            if (TV.winner(PL.T)) {
              tvEnd();
              return;
            }
            playRender();
            step();
          },
          i === 0 ? 900 : 650
        );
      })();
    };
    if (resume && PL.cpuSeq) return go(PL.cpuSeq, PL.cpuI);
    if (ts) return go(tvTutSeq(T0, ts));
    go(TV.choose(PL.T, 1, PL.dice, g.vs.level));
  }
  function tvYourTurn() {
    PL.turn = 0;
    PL.phase = 'roll';
    PL.dice = [];
    PL.rem = [];
    PL.cpuSeq = null;
    if (PL.tut) tvTutNext();
    PL.msg = (PL.msg && /hits|pins/.test(PL.msg) ? PL.msg + ' ' : '') + 'Your turn.';
    playRender();
  }
  function tvEnd(dropBy) {
    var g = G(),
      w = dropBy != null ? { w: 1 - dropBy, pts: 1, how: 'drop' } : TV.winner(PL.T),
      win = w.w === 0 ? g.vs.me : g.vs.cpu,
      lose = w.w === 0 ? g.vs.cpu : g.vs.me,
      vals = {};
    vals[win] = w.pts * PL.cube;
    var sc = scoreCol(g);
    if (typeof sc.max === 'number' && sc.max < vals[win]) sc.max = 128;
    vals[lose] = 0;
    var trow = addRow(g, vals, '');
    g.vs.next = win;
    var ccol = g.columns.filter(function (c) {
      return c.name === 'Cube';
    })[0];
    if (ccol && PL.cube > 1) setCell(trow, win, ccol.id, PL.cube);
    PL.phase = 'done';
    PL.result = w;
    PL.over = checkMatch(g);
    PL.thinking = false;
    // A double game is Tavli's big moment: a burst over the board (gold for you) and a sound.
    if (w.how === 'double' || w.how === 'mother') {
      var bk = (PL.tvBurst ? PL.tvBurst.k : 0) + 1,
        mineB = w.w === 0 || tvTwo();
      PL.tvBurst = {
        k: bk,
        title: 'Double game!',
        sub: (w.w === 0 && !tvTwo() ? '' : (tvTwo() ? tvName(w.w) : 'Computer') + ' ') + '+' + w.pts * PL.cube,
        mine: mineB
      };
      PL.tvSfx = { k: bk, t: 'xeri' };
    }
    if (PL.tut) {
      TV_TUT.end.forEach(tvTutSay);
      PL.tut.done = true;
    }
    PL.sel = null;
    PL.L = [];
    PL.lastTo = null;
    var who = tvTwo() ? tvDo(w.w, 'wins') : w.w === 0 ? 'You win' : 'The computer wins';
    PL.msg = '';
    PL.resultText =
      w.how === 'drop'
        ? tvTwo()
          ? tvDo(1 - w.w, 'drops') + ' the double: ' + tvDo(w.w, 'wins') + ' this game.'
          : w.w === 0
            ? 'The computer drops the double: you win this game.'
            : 'You drop the double: the computer wins this game.'
        : w.how === 'mother'
          ? who + ' this game by pinning the last checker on its starting point: 2 points.'
          : w.how === 'double'
            ? who +
              ' a double game: 2 points, because ' +
              (tvTwo() ? tvName(1 - w.w) : w.w === 0 ? 'the computer' : 'you') +
              ' had not borne off any checkers.'
            : who + ' this game: 1 point.';
    if (PL.cube > 1)
      PL.resultText +=
        ' The cube was at ' + PL.cube + ', so it counts ' + w.pts * PL.cube + ' points.';
    touch(g.id);
    render();
    playRender();
  }

/* ======================================================================
   4. TUTORIAL, EASY AIDS AND UNLIMITED UNDO
   ====================================================================== */

  /* ---------- Tavli: Tutorial and Easy aids ---------- */
  // The practice game (Portes). Moves are [from, to] in the mover's own point numbers (25 the bar, 0 off).
  // A step for you gives its lesson after you roll; a step for the computer explains after it has moved.
  // pos jumps ahead to a set position (checkers per point; the rest are borne off).
  var TV_TUT = {
    intro: [
      ['Welcome to Tavli', 'Tavli is Greek backgammon for two: 15 checkers each and two dice. A match rotates three games, Portes, Plakoto and Fevga, and the first to reach the target (3, 5 or 7 points) wins. This practice game is Portes, the one closest to standard backgammon. It’s the same every time.'],
      ['The board', 'You have the light checkers. You move them round toward your home quarter, the six points at the bottom right, and the computer moves the other way, toward its home quarter at the top right. Follow the lessons: the checker to move has a yellow ring.']
    ],
    steps: [
      { s: 0, dice: [3, 1], mv: [[8, 5], [6, 5]], say: ['Make a point', 'You rolled 3 and 1. Each die moves one checker that many points: two checkers, or one checker twice. Move the ringed checker 3 points, then the next one 1 point, so both land together. Tap a checker, then the outlined place, or drag it. Then tap End turn.'] },
      { s: 1, dice: [6, 4], mv: [[24, 18], [13, 9]], after: ['Points and blots', 'Two or more of your checkers on a point make it yours: the computer can’t land there. A checker on its own is a blot, and it can be hit. The computer has just left two blots.'] },
      { s: 0, dice: [6, 1], mv: [[13, 7], [8, 7]], say: ['Hit!', 'Land on a blot and you hit it: it goes to the bar in the middle. Move the ringed checker 6 to hit the computer’s blot, then cover your checker with the 1 so it isn’t left alone.'] },
      { s: 1, dice: [4, 3], mv: [[25, 21], [13, 10]], after: ['The bar', 'A hit checker must come back in before its owner moves anything else. It enters in the other player’s home quarter: the computer’s 4 brought it in on your 4 point, and it used the 3 elsewhere.'] },
      { s: 0, dice: [2, 2], mv: [[6, 4], [6, 4], [24, 22], [24, 22]], say: ['Doubles', 'A double gives four moves of that number. Hit the checker that just came in, using two checkers so the point is yours, then move your two back checkers.'] },
      { s: 1, dice: [6, 6], mv: [], after: ['Blocked', 'The computer’s checker on the bar needs an open point in your home quarter. A 6 would land on a point you hold, so its double 6 can’t come in, and nothing else may move while it waits. Its whole turn is lost.'] },
      {
        s: 0,
        dice: [6, 3],
        mv: [[6, 0], [3, 0]],
        pos: [{ 6: 1, 5: 2, 4: 2, 3: 1, 2: 1, 1: 1 }, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2 }],
        jump: ['Skip ahead', 'Let’s skip to the end of a game. All your checkers are in your home quarter, so you can bear them off: take them off the board into the tray on the right. The first to bear off all 15 wins.'],
        say: ['Bearing off', 'A die bears off a checker from the point it names, counting from the tray: your 6 and your 3. Tap the ringed checker, then the tray.']
      },
      { s: 1, dice: [2, 1], mv: [[2, 0], [1, 0]], after: ['A race', 'The computer is bearing off too. Once the checkers have passed each other nobody can be hit: it’s a race.'] },
      { s: 0, dice: [6, 6], mv: [[5, 0], [5, 0], [4, 0], [4, 0]], say: ['Higher than you need', 'Nothing is left on your 6 point. When no checker sits where a die points, you must move one from further back; if there isn’t one, the die bears off from your highest point instead. So each 6 bears off your highest checker: four of them.'] },
      { s: 1, dice: [4, 1], mv: [[4, 0], [1, 0]], after: ['Nearly there', 'The computer bore off two more. You have two checkers left.'] },
      { s: 0, dice: [2, 1], mv: [[2, 0], [1, 0]], say: ['Win the game', 'Bear off your last two checkers to win.'] }
    ],
    end: [
      ['Scoring', 'You win 1 point. If the computer hadn’t borne off a single checker, it would have been a double game (mars): 2 points.'],
      ['The cube', 'Before you roll, you may double the game’s value. The other player either takes, and the game counts double (only they may double next), or drops and loses the game at its value so far. Double when you’re well ahead.'],
      ['Plakoto', 'In Plakoto all 15 checkers start on your 24 point. There’s no hitting: landing on a lone opposing checker pins it, and it can’t move until you leave. Pinning the other side’s last checker on its starting point (the mother) wins a double game.'],
      ['Fevga', 'In Fevga the players start in opposite corners and move the same way round. A single checker holds a point. Your first checker must pass the other player’s starting point before a second may leave yours, and you may not block all six points of your starting quarter or of the other player’s.'],
      ['Real games', 'A real match plays Portes, Plakoto and Fevga in turn until someone reaches the target; the rules of the game being played are in the menu. From here on you’re playing real games at Easy, with Hint, Undo and the pip count to help.']
    ]
  };
  function tvTutStep() {
    return PL && PL.kind === 'tavli' && PL.tut && !PL.tut.done ? TV_TUT.steps[PL.tut.i] || null : null;
  }
  function tvTutSay(t) {
    PL.tut.q.push({ title: 'Tutorial · ' + t[0], text: t[1], button: 'Got it' });
  }
  // Only the move the lesson asks for can be made.
  function tvTutFilter() {
    var ts = tvTutStep();
    if (!ts || ts.s !== 0) return;
    var nx = ts.mv[PL.made.length];
    PL.L = PL.L.filter(function (m) {
      return nx && m.f === nx[0] && m.t === nx[1];
    });
  }
  // The computer's scripted moves, as real moves for the dice rolled.
  function tvTutSeq(T, ts) {
    var rem = PL.dice.slice(),
      need = TV.maxLen(T, 1, rem),
      out = [];
    ts.mv.forEach(function (x, j) {
      var m = TV.legal(T, 1, rem, need - j, j === 0).filter(function (m) {
        return m.f === x[0] && m.t === x[1];
      })[0];
      if (!m) return;
      out.push(m);
      T = TV.apply(T, 1, m);
      rem.splice(rem.indexOf(m.d), 1);
    });
    return out;
  }
  function tvTutPos(pos) {
    var T = TV.init('portes');
    for (var a = 0; a < 24; a++) {
      T.c[0][a] = T.c[1][a] = 0;
      T.top[a] = -1;
    }
    [0, 1].forEach(function (pl) {
      var n = 0;
      Object.keys(pos[pl]).forEach(function (p) {
        var a = TV.abs('portes', pl, +p);
        T.c[pl][a] += pos[pl][p];
        T.top[a] = pl;
        n += pos[pl][p];
      });
      T.off[pl] = 15 - n;
      T.bar[pl] = 0;
    });
    return T;
  }
  // After the computer's step: its lesson, then on to your next step (jumping ahead if it says so).
  function tvTutNext() {
    var ts = tvTutStep();
    if (!ts || ts.s !== 1) return;
    if (ts.after) tvTutSay(ts.after);
    PL.tut.i++;
    var nx = tvTutStep();
    if (nx && nx.pos) {
      PL.T = tvTutPos(nx.pos);
      PL.lastTo = null;
      if (nx.jump) tvTutSay(nx.jump);
    }
  }
  // Called on every draw of the play screen: the next lesson, when nothing else is on screen.
  function tvLesson() {
    if (!PL || PL.kind !== 'tavli' || !PL.tut || PL.inReplay || PL.alert || PL.replay) return;
    if (PL.tut.q.length) PL.alert = PL.tut.q.shift();
  }
  function tvMovesText(moves) {
    return moves
      .map(function (m) {
        return (m.f === 25 ? 'bar' : m.f) + '/' + (m.t === 0 ? 'off' : m.t);
      })
      .join(' ');
  }
  function tvRollText(dice) {
    return dice[0] + '–' + dice[1];
  }
  /* Easy: unlimited undo. Each of your turns is kept as it was just after the roll, so Undo can go back
     through your turns one at a time, even after the computer has played. */
  var TVBACK = ['T', 'dice', 'rem', 'made', 'need', 'need0', 'start', 'phase', 'turn', 'cube', 'cubeOwner', 'turns', 'msg', 'L'];
  function tvBackPush() {
    var g = G();
    if (!g || g.vs.level !== 'easy' || tvTwo() || PL.turn !== 0 || PL.tut) return;
    var o = {};
    TVBACK.forEach(function (k) {
      o[k] = PL[k];
    });
    (PL.tvBack = PL.tvBack || []).push(cloneState(o));
    if (PL.tvBack.length > 200) PL.tvBack.shift();
  }
  function tvInTurn() {
    var b = PL.tvBack || [],
      top = b[b.length - 1];
    return !!(top && top.turns === PL.turns && (PL.phase === 'move' || PL.phase === 'confirm' || PL.phase === 'nomove'));
  }
  function tvCanTakeBack() {
    if (!PL || PL.kind !== 'tavli' || PL.turn !== 0 || PL.thinking || PL.replay || PL.tut) return false;
    if (['roll', 'move', 'confirm', 'nomove'].indexOf(PL.phase) < 0) return false;
    if (PL.made && PL.made.length && PL.phase !== 'nomove') return true;
    var n = (PL.tvBack || []).length;
    return tvInTurn() ? n > 1 : n > 0;
  }
  function tvTakeBack() {
    if (!tvCanTakeBack()) return;
    if (PL.made && PL.made.length && PL.phase !== 'nomove') return ACT.tavli('undo');
    if (tvInTurn()) PL.tvBack.pop();
    var e = cloneState(PL.tvBack[PL.tvBack.length - 1]);
    TVBACK.forEach(function (k) {
      PL[k] = e[k];
    });
    PL.sel = null;
    PL.lastTo = null;
    PL.hint = null;
    PL.offerTo = null;
    PL.msg = 'Turn taken back: ' + (PL.phase === 'nomove' ? 'no legal moves with this roll.' : 'play this roll again.');
    playRender();
  }
  // Does this move hit (Portes) or pin (Plakoto) a checker?
  function tvHits(T, pl, m) {
    if (m.t <= 0 || T.v === 'fevga') return false;
    var a = TV.abs(T.v, pl, m.t);
    return T.c[1 - pl][a] === 1 && (T.v === 'portes' || !T.c[pl][a]);
  }
  // Easy tracker: your lone checkers the computer could hit or pin next roll, with its odds.
  function tvRisk(T) {
    if (T.v === 'fevga') return null;
    var k = TV.key(T);
    if (PL.tvRiskKey === k) return PL.tvRiskVal;
    var out = [];
    for (var a = 0; a < 24; a++) if (T.c[0][a] === 1 && !TV.pinned(T, 0, a)) {
      var n = TVS.shots(T, 1, a);
      if (n) out.push({ p: TV.own(T.v, 0, a), n: n });
    }
    out.sort(function (x, y) {
      return y.n - x.n || y.p - x.p;
    });
    PL.tvRiskKey = k;
    PL.tvRiskVal = out;
    return out;
  }
  function tvTrackText(T) {
    var t = 'Pips: you ' + TV.pip(T, 0) + ', computer ' + TV.pip(T, 1) + '.',
      r = tvRisk(T);
    if (!r) return t;
    var hitWord = T.v === 'plakoto' ? 'pinned' : 'hit';
    return (
      t +
      (r.length
        ? ' Could be ' + hitWord + ': ' + r
            .slice(0, 3)
            .map(function (x) {
              return 'your ' + x.p + ' (' + x.n + '/36)';
            })
            .join(', ') + '.'
        : ' No lone checker of yours can be ' + hitWord + '.')
    );
  }
  // Easy hint: the move Hard would make, and why.
  function tvWhy(S, R, moves) {
    var v = S.v,
      why = [],
      w = TV.winner(R);
    if (w) return w.how === 'mother' ? 'It pins the computer’s last checker on its starting point: a double game.' : 'It bears off your last checkers and wins the game.';
    var hits = 0,
      T = S;
    moves.forEach(function (m) {
      if (tvHits(T, 0, m)) hits++;
      T = TV.apply(T, 0, m);
    });
    if (hits) why.push(v === 'portes' ? 'It hits the computer’s lone checker, sending it back to the bar.' : 'It pins the computer’s lone checker, so it can’t move until you leave.');
    var off = R.off[0] - S.off[0];
    if (off) why.push('It bears off ' + (off === 1 ? 'a checker.' : off + ' checkers.'));
    var made = 0;
    for (var a = 0; a < 24; a++) if (R.c[0][a] >= (v === 'fevga' ? 1 : 2) && S.c[0][a] < (v === 'fevga' ? 1 : 2)) made++;
    if (made && !off) why.push(v === 'fevga' ? 'It takes ' + (made === 1 ? 'a new point' : made + ' new points') + ' that block the computer.' : 'It makes ' + (made === 1 ? 'a point' : made + ' points') + ': two checkers together are safe and block the computer.');
    if (v !== 'fevga') {
      var r = tvRisk(R);
      if (r && !r.length) why.push('It leaves nothing the computer can ' + (v === 'plakoto' ? 'pin.' : 'hit.'));
      else if (r && r.length) why.push('Its most exposed checker can be ' + (v === 'plakoto' ? 'pinned' : 'hit') + ' by ' + r[0].n + ' of the computer’s 36 rolls.');
    }
    if (!why.length) why.push('It keeps your checkers best placed for the rolls to come.');
    return why.slice(0, 2).join(' ');
  }
  // The moves a number key can pick: one per checker and place, highest checker first.
  function tvKeyMoves() {
    var seen = {},
      out = [];
    PL.L.forEach(function (m) {
      var k = m.f + '/' + m.t;
      if (!seen[k]) {
        seen[k] = 1;
        out.push(m);
      }
    });
    return out.sort(function (a, b) {
      return b.f - a.f || b.t - a.t;
    });
  }

/* ======================================================================
   5. PLAY SCREEN: BOARD, BUTTONS, TAPS, DRAG, SIDEWAYS LAYOUT
   ====================================================================== */

  function tvSVG() {
    var T = PL.T,
      s = [],
      a,
      k,
      me = PL.turn === 1 ? 1 : 0,
      human = tvHuman(PL.turn) && PL.turn >= 0 && PL.phase === 'move';
    var srcs = {},
      tgts = {},
      glows = {},
      marks = {},
      // Easy: a gold glow on a checker that can hit (Portes) or pin (Plakoto) right now.
      gl = human && easyMode() && !tvTwo() && !PL.tut;
    if (human)
      PL.L.forEach(function (m) {
        var sk = m.f === 25 ? 'bar' : TV.abs(T.v, me, m.f);
        srcs[sk] = 1;
        if (gl && tvHits(T, me, m)) glows[sk] = 1;
        if (PL.sel === m.f && (!PL.kMove || (PL.kMove.f === m.f && PL.kMove.t === m.t))) tgts[m.t === 0 ? 'off' : TV.abs(T.v, me, m.t)] = 1;
      });
    // Key moments replay: the better play's points are outlined.
    (PL.tvMark || []).forEach(function (x) {
      if (x[0] !== 25) marks[TV.abs(T.v, 0, x[0])] = 1;
      marks[x[1] === 0 ? 'off' : TV.abs(T.v, 0, x[1])] = 1;
    });
    var cx = function (a) {
      return a < 6
        ? 254 + (5 - a) * 36 + 18
        : a < 12
          ? 10 + (11 - a) * 36 + 18
          : a < 18
            ? 10 + (a - 12) * 36 + 18
            : 254 + (a - 18) * 36 + 18;
    };
    s.push('<rect class="tb-frame" x="0" y="0" width="520" height="430" rx="12"/>');
    s.push(
      '<rect class="tb-felt" x="10" y="10" width="216" height="410"/><rect class="tb-felt" x="254" y="10" width="216" height="410"/>'
    );
    s.push(
      '<rect class="tb-tray' +
        (tgts.off ? ' tb-tgtf' : '') +
        (marks.off ? ' tb-mark' : '') +
        '" x="478" y="10" width="34" height="410" rx="4"/>'
    );
    for (a = 0; a < 24; a++) {
      var x = cx(a),
        top = a >= 12;
      s.push(
        '<polygon class="tb-p' +
          (a % 2) +
          (tgts[a] ? ' tb-tgt' : '') +
          (marks[a] ? ' tb-mark' : '') +
          '" points="' +
          (x - 18) +
          ',' +
          (top ? 10 : 420) +
          ' ' +
          (x + 18) +
          ',' +
          (top ? 10 : 420) +
          ' ' +
          x +
          ',' +
          (top ? 178 : 252) +
          '"/>'
      );
    }
    function checker(x, y, pl, cls, label) {
      return (
        '<circle class="ck ck' +
        pl +
        (cls || '') +
        '" cx="' +
        x +
        '" cy="' +
        y +
        '" r="16"/><circle class="ckin ck' +
        pl +
        'i" cx="' +
        x +
        '" cy="' +
        y +
        '" r="10"/>' +
        (label
          ? // Counts face the player whose turn it is (in a two-person game); 6 and 9 are underlined.
            '<g' + (tvTwo() && PL.turn === 1 ? ' transform="rotate(180 ' + x + ' ' + y + ')"' : '') + '><text class="ckn ck' + pl + 't" x="' + x + '" y="' + (y + 5) + '">' + label + '</text>' +
            (label === 6 || label === 9 ? '<line class="ckn-u ck' + pl + 'u" x1="' + (x - 4) + '" y1="' + (y + 8) + '" x2="' + (x + 4) + '" y2="' + (y + 8) + '"/>' : '') +
            '</g>'
          : '')
      );
    }
    for (a = 0; a < 24; a++) {
      var list = [],
        c0 = T.c[0][a],
        c1 = T.c[1][a];
      if (c0 && c1) {
        var under = T.top[a] === 0 ? 1 : 0;
        list.push(under);
        for (k = 0; k < T.c[1 - under][a]; k++) list.push(1 - under);
      } else for (k = 0; k < c0 + c1; k++) list.push(c0 ? 0 : 1);
      var n = list.length,
        xx = cx(a),
        up = a >= 12,
        vis = Math.min(n, 5);
      for (k = 0; k < vis; k++) {
        var y = up ? 27 + k * 32 : 403 - k * 32,
          isTop = k === vis - 1,
          cls = '';
        var ring = '';
        if (isTop && list[k] === me && human && srcs[a]) {
          ring = PL.sel === TV.own(T.v, me, a) ? ' tb-sel' : ' tb-can';
          if (glows[a]) s.push('<circle class="tb-glow" cx="' + xx + '" cy="' + y + '" r="24"/>');
        }
        if (isTop && PL.lastTo === a) cls += ' tb-last';
        if (k === 0 && n > 1 && list[0] !== list[1]) cls += ' tb-pin';
        s.push(checker(xx, y, list[k], cls, isTop && n > 5 ? n : ''));
        if (ring) s.push('<circle class="tb-ring' + ring + '" cx="' + xx + '" cy="' + y + '" r="19"/>');
      }
      // Where the chosen checker can go: a ghost checker in a yellow ring on each place.
      if (tgts[a]) {
        var gk = Math.min(n, 5);
        s.push('<circle class="tb-dest" cx="' + xx + '" cy="' + (up ? 27 + gk * 32 : 403 - gk * 32) + '" r="16"/>');
      }
    }
    [0, 1].forEach(function (pl) {
      var n = T.bar[pl];
      if (!n) return;
      var ring = pl === me && human && srcs.bar ? (PL.sel === 25 ? ' tb-sel' : ' tb-can') : '';
      if (ring && glows.bar) s.push('<circle class="tb-glow" cx="240" cy="' + (pl === 0 ? 270 : 160) + '" r="24"/>');
      s.push(checker(240, pl === 0 ? 270 : 160, pl, '', n > 1 ? n : ''));
      if (ring) s.push('<circle class="tb-ring' + ring + '" cx="240" cy="' + (pl === 0 ? 270 : 160) + '" r="19"/>');
    });
    for (k = 0; k < T.off[0]; k++)
      s.push('<rect class="ck0" x="481" y="' + (412 - k * 9) + '" width="28" height="7" rx="2"/>');
    for (k = 0; k < T.off[1]; k++)
      s.push('<rect class="ck1" x="481" y="' + (11 + k * 9) + '" width="28" height="7" rx="2"/>');
    if (tgts.off) s.push('<circle class="tb-dest" cx="495" cy="215" r="15"/>');
    if (PL.dice.length) {
      var small = PL.dice.length === 4,
        sz = small ? 28 : 34,
        gap = 8;
      var w = PL.dice.length * sz + (PL.dice.length - 1) * gap,
        x0 = (PL.turn === 1 ? 118 : 362) - w / 2,
        y0 = 215 - sz / 2;
      var P = {
        1: [[0.5, 0.5]],
        2: [
          [0.27, 0.27],
          [0.73, 0.73]
        ],
        3: [
          [0.27, 0.27],
          [0.5, 0.5],
          [0.73, 0.73]
        ],
        4: [
          [0.27, 0.27],
          [0.73, 0.27],
          [0.27, 0.73],
          [0.73, 0.73]
        ],
        5: [
          [0.27, 0.27],
          [0.73, 0.27],
          [0.5, 0.5],
          [0.27, 0.73],
          [0.73, 0.73]
        ],
        6: [
          [0.27, 0.25],
          [0.73, 0.25],
          [0.27, 0.5],
          [0.73, 0.5],
          [0.27, 0.75],
          [0.73, 0.75]
        ]
      };
      // Dice already played are faded.
      var shown = PL.dice.slice(),
        usedFlags = shown.map(function () {
          return false;
        }),
        pool = PL.rem.slice();
      shown.forEach(function (d, i) {
        var j = pool.indexOf(d);
        if (j >= 0) pool.splice(j, 1);
        else usedFlags[i] = true;
      });
      shown.forEach(function (d, i) {
        var dx = x0 + i * (sz + gap);
        s.push(
          '<g class="' +
            (usedFlags[i] ? 'tdie used' : 'tdie') +
            (PL.rolled ? ' roll' : '') +
            '"><rect x="' +
            dx +
            '" y="' +
            y0 +
            '" width="' +
            sz +
            '" height="' +
            sz +
            '" rx="6"/>' +
            P[d]
              .map(function (p) {
                return (
                  '<circle cx="' +
                  (dx + p[0] * sz) +
                  '" cy="' +
                  (y0 + p[1] * sz) +
                  '" r="' +
                  sz * 0.085 +
                  '"/>'
                );
              })
              .join('') +
            '</g>'
        );
      });
    }
    if (human) {
      for (a = 0; a < 24; a++) {
        var tx = cx(a);
        s.push(
          '<rect class="tb-hit" role="button" aria-label="Point ' +
            (a + 1) +
            ', ' +
            T.c[me][a] +
            (tvTwo() ? ' of ' + tvName(me) + '’s checkers' : ' of your checkers') +
            (srcs[a] ? ', can move from here' : '') +
            (tgts[a] ? ', can move here' : '') +
            '" data-pt="' +
            a +
            '" x="' +
            (tx - 18) +
            '" y="' +
            (a >= 12 ? 10 : 215) +
            '" width="36" height="205"/>'
        );
      }
      s.push(
        '<rect class="tb-hit" data-pt="bar" x="226" y="10" width="28" height="410"/><rect class="tb-hit" data-pt="off" x="474" y="10" width="42" height="410"/>'
      );
    }
    return (
      '<svg class="tboard" viewBox="0 0 520 430" role="img" aria-label="Tavli board. You have the light checkers, ' +
      T.off[0] +
      ' borne off; the computer has ' +
      T.off[1] +
      ' borne off.">' +
      s.join('') +
      '</svg>'
    );
  }
  function tvBtns(pl) {
    var mine = PL.turn === pl;
    if (PL.phase === 'opening') return '<button type="button" class="btn primary" data-pa="opening">Roll to start</button>';
    if (PL.phase === 'offer')
      return PL.offerTo === pl
        ? '<button type="button" class="btn primary" data-pa="take">Take (cube ' + PL.cube * 2 + ')</button><button type="button" class="btn" data-pa="drop">Drop (lose ' + PL.cube + ')</button>'
        : '';
    if (!mine) return '';
    if (PL.phase === 'roll')
      return (
        '<button type="button" class="btn primary" data-pa="roll">Roll dice</button>' +
        (PL.cubeOwner !== 1 - pl && PL.cube < 64 ? '<button type="button" class="btn" data-pa="double">Double to ' + PL.cube * 2 + '</button>' : '')
      );
    if (PL.phase === 'nomove') return '<button type="button" class="btn primary" data-pa="pass">Pass</button>';
    if (PL.phase === 'move' && PL.made.length) return '<button type="button" class="btn" data-pa="undo">Undo</button>';
    if (PL.phase === 'confirm')
      return '<button type="button" class="btn" data-pa="undo">Undo</button><button type="button" class="btn primary" data-pa="endturn">End turn</button>';
    return '';
  }
  VIEW.tavli = function (g) {
    var T = PL.T,
      turnPid = PL.phase === 'done' || PL.phase === 'opening' ? null : PL.turn === 0 ? g.vs.me : g.vs.cpu;
    var out = standHTML(g, turnPid) + msgHTML() + tvSVG();
    // The cube is only mentioned once it has been turned; pip counts are an Easy-only aid.
    var tvNote =
      (PL.cube > 1
        ? 'Cube ' + PL.cube + (PL.cubeOwner >= 0 ? (tvTwo() ? ' (' + tvName(PL.cubeOwner) + '’s). ' : PL.cubeOwner === 0 ? ' (yours). ' : ' (computer’s). ') : '. ')
        : '') +
      (tvTwo()
        ? 'Pips: ' + tvName(0) + ' ' + TV.pip(T, 0) + ', ' + tvName(1) + ' ' + TV.pip(T, 1) + '.'
        : easyMode() && !PL.tut
          ? tvTrackText(T)
          : '');
    var tvEasy = easyMode() && !tvTwo() && !PL.tut;
    out += '<p class="note tvnote' + (tvEasy ? ' tveasy' : '') + '">' + esc(tvNote) + '</p>';
    if (PL.phase === 'done') {
      return (
        out +
        '<div class="presult rcard"><h3>' +
        esc(PL.over ? matchLine(g) : 'Game scored.') +
        '</h3>' +
        roundSumHTML(g) +
        whyHTML('<p class="note">' + esc(PL.resultText) + '</p>') +
        '<div class="pbtns">' +
        (PL.over
          ? '<button type="button" class="btn primary" data-pa="finish">See final scores</button>'
          : '<button type="button" class="btn primary" data-pa="again">Next game: ' +
            esc(TVN[tvVariant(g)]) +
            '</button><button type="button" class="btn" data-pa="leave">Score sheet</button>') +
        '</div></div>'
      );
    }
    // Two people facing each other: each has their own message and buttons, the far one upside down.
    if (tvTwo()) {
      var side = function (pl) {
        var b2 = tvBtns(pl);
        return '<div class="tvside s' + pl + (pl === 0 ? ' tvs0' : '') + (b2 ? ' act' : '') + '"><p class="pmsg">' + esc(PL.msg || '') + '</p><div class="pbtns">' + b2 + '</div></div>';
      };
      return standHTML(g, turnPid) + side(1) + tvSVG() + '<p class="note tvnote">' + tvNote + '</p>' + side(0);
    }
    var btns = '';
    if (PL.phase === 'opening')
      btns = '<button type="button" class="btn primary" data-pa="opening">Roll to start</button>';
    if (PL.phase === 'roll')
      btns =
        '<button type="button" class="btn primary" data-pa="roll">Roll dice</button>' +
        (PL.cubeOwner !== 1 && PL.cube < 64 && !PL.tut
          ? '<button type="button" class="btn" data-pa="double">Double to ' + PL.cube * 2 + '</button>'
          : '');
    if (PL.phase === 'offer')
      btns =
        '<button type="button" class="btn primary" data-pa="take">Take (cube ' +
        PL.cube * 2 +
        ')</button><button type="button" class="btn" data-pa="drop">Drop (lose ' +
        PL.cube +
        ')</button>';
    if (PL.phase === 'nomove')
      btns = '<button type="button" class="btn primary" data-pa="pass">Pass</button>';
    if (PL.phase === 'move' && PL.made.length)
      btns = '<button type="button" class="btn" data-pa="undo">Undo</button>';
    if (PL.phase === 'confirm')
      btns =
        '<button type="button" class="btn" data-pa="undo">Undo</button><button type="button" class="btn primary" data-pa="endturn">End turn</button>';
    out += '<div class="pbtns">' + btns + '</div>';
    return out;
  };
  ACT.tavli = function (a, b) {
    var g = G();
    if (a === 'opening' && PL.phase === 'opening') {
      var x, y;
      do {
        x = 1 + rnd(6);
        y = 1 + rnd(6);
      } while (x === y);
      PL.turn = x > y ? 0 : 1;
      PL.msg = tvTwo()
        ? tvName(0) + ' rolled ' + x + ', ' + tvName(1) + ' rolled ' + y + '. ' + tvDo(PL.turn, 'starts') + '.'
        : 'You rolled ' + x + ', the computer rolled ' + y + '. ' + (PL.turn === 0 ? 'You start.' : 'The computer starts.');
      if (PL.turn === 0 || tvTwo()) PL.phase = 'roll';
      else {
        PL.phase = 'cpu';
        later(tvCpu, 1300);
      }
      playRender();
      return;
    }
    if (PL.phase === 'offer' && tvTwo()) {
      // The player who was offered the double answers; then the doubler rolls.
      if (a === 'take') {
        PL.cube *= 2;
        PL.cubeOwner = PL.offerTo;
        PL.msg = tvDo(PL.offerTo, 'takes') + ': the cube is at ' + PL.cube + '.';
        PL.offerTo = null;
        tvHumanStart();
        playRender();
        return;
      }
      if (a === 'drop') {
        var dropper = PL.offerTo;
        PL.offerTo = null;
        tvEnd(dropper);
        return;
      }
      return;
    }
    if (PL.phase === 'offer') {
      if (a === 'take') {
        PL.cube *= 2;
        PL.cubeOwner = 0;
        PL.msg = 'You take: the cube is at ' + PL.cube + ' and it’s yours.';
        tvCpuRoll();
        return;
      }
      if (a === 'drop') {
        tvEnd(0);
        return;
      }
      return;
    }
    if (!tvHuman(PL.turn)) return;
    if (tvTwo() && a === 'double' && PL.phase === 'roll' && PL.cubeOwner !== 1 - PL.turn && PL.cube < 64) {
      PL.phase = 'offer';
      PL.offerTo = 1 - PL.turn;
      PL.msg =
        tvDo(PL.turn, 'doubles') + ' to ' + PL.cube * 2 + '. ' + tvName(PL.offerTo) + ', take or drop?';
      playRender();
      return;
    }
    if (a === 'double' && PL.phase === 'roll' && PL.cubeOwner !== 1 && PL.cube < 64 && !PL.tut) {
      var pc = tvWin(1);
      if (pc >= (g.vs.level === 'easy' ? 0.15 : 0.25)) {
        PL.cube *= 2;
        PL.cubeOwner = 1;
        PL.msg = 'The computer takes: the cube is at ' + PL.cube + ' and it’s the computer’s.';
        playRender();
      } else tvEnd(1);
      return;
    }
    if (a === 'roll' && PL.phase === 'roll') {
      tvHumanStart();
      playRender();
      return;
    }
    if (a === 'pass' && PL.phase === 'nomove') {
      PL.dice = [];
      PL.rem = [];
      if (tvTwo()) return tvNextTurn();
      tvCpu();
      return;
    }
    if (a === 'undo' && (PL.phase === 'move' || PL.phase === 'confirm') && PL.made.length) {
      PL.T = TV.clone(PL.start);
      PL.rem = PL.dice.slice();
      PL.made = [];
      PL.need = PL.need0;
      PL.sel = null;
      PL.L = TV.legal(PL.T, PL.turn, PL.rem, PL.need, true);
      tvTutFilter();
      PL.phase = 'move';
      PL.msg = 'Moves undone.';
      playRender();
      return;
    }
    if (a === 'endturn' && PL.phase === 'confirm') {
      PL.lastTo = null;
      if (tvTwo()) return tvNextTurn();
      if (PL.tut) PL.tut.i++;
      tvCpu();
      return;
    }
    if (a === 'point' && PL.phase === 'move') {
      PL.kMove = null;
      var key = b,
        own = key === 'bar' ? 25 : key === 'off' ? 0 : TV.own(PL.v, PL.turn, +key);
      if (PL.sel != null && key !== 'bar') {
        var ms = PL.L.filter(function (m) {
          return m.f === PL.sel && m.t === own;
        });
        if (ms.length) {
          ms.sort(function (p, q) {
            return p.d - q.d;
          });
          tvHumanMove(ms[0]);
          playRender();
          return;
        }
      }
      if (
        key !== 'off' &&
        PL.L.some(function (m) {
          return m.f === own;
        })
      ) {
        PL.sel = PL.sel === own ? null : own;
        // One place to go: move straight away.
        var dests = {};
        PL.L.forEach(function (m) {
          if (m.f === own) dests[m.t] = m;
        });
        var keys = Object.keys(dests);
        if (
          PL.sel != null &&
          keys.length === 1 &&
          PL.rem.every(function (d) {
            return d === PL.rem[0];
          })
        ) {
          tvHumanMove(dests[keys[0]]);
        }
      } else PL.sel = null;
      playRender();
    }
  };
  // Tavli: a checker can also be dragged to where it should go. Picking it up selects it (showing where
  // it can go); letting go on one of those places moves it there.
  var TVD = null,
    tvDragEnded = 0,
    tvDragWired = false;
  function tvDragInit(el) {
    var clearGhosts = function () {
      if (tvDragInit.clear) tvDragInit.clear();
    };
    el.addEventListener('pointerdown', function (e) {
      if (!PL || PL.kind !== 'tavli' || PL.phase !== 'move' || !tvHuman(PL.turn) || e.button) return;
      var h = e.target.closest && e.target.closest('[data-pt]');
      if (!h || h.dataset.pt === 'off') return;
      var key = h.dataset.pt,
        own = key === 'bar' ? 25 : TV.own(PL.v, PL.turn, +key);
      if (!PL.L.some(function (m) { return m.f === own; })) return;
      var bd = el.querySelector('.tboard');
      clearGhosts();
      TVD = { key: key, own: own, x0: e.clientX, y0: e.clientY, on: false, id: e.pointerId, bd: bd, size: bd ? (bd.getBoundingClientRect().width / 520) * 32 : 32 };
    });
    if (tvDragWired) return;
    tvDragWired = true;
    var clearGhosts = function () {
      [].slice.call(document.querySelectorAll('.tvghost')).forEach(function (x) {
        x.remove();
      });
    };
    tvDragInit.clear = clearGhosts;
    var stop = function () {
      clearGhosts();
      TVD = null;
    };
    document.addEventListener('pointermove', function (e) {
      if (!TVD) return;
      if (!TVD.on) {
        if (Math.hypot(e.clientX - TVD.x0, e.clientY - TVD.y0) < 8) return;
        TVD.on = true;
        PL.sel = TVD.own;
        // Only the board's insides are redrawn (to show where it can go): the board itself holds on to
        // the finger, so letting go is always heard, wherever it happens.
        // Nothing under the finger is removed (the phone would stop telling us about it): the places it
        // can go are added to the board as it is, and its ring is made the chosen one.
        var bd = TVD.bd;
        if (bd && bd.isConnected) {
          var tmp = document.createElement('div');
          tmp.innerHTML = tvSVG();
          var fresh = tmp.firstChild,
            firstHit = bd.querySelector('.tb-hit');
          if (fresh) {
            [].slice.call(fresh.querySelectorAll('.tb-dest')).forEach(function (c) {
              bd.insertBefore(c, firstHit);
            });
            var oldR = bd.querySelectorAll('.tb-ring'),
              newR = fresh.querySelectorAll('.tb-ring');
            for (var i = 0; i < oldR.length && i < newR.length; i++) oldR[i].setAttribute('class', newR[i].getAttribute('class'));
          }
        } else playRender();
        var gh = document.createElement('div'),
          sz = Math.max(24, TVD.size);
        gh.className = 'tvghost p' + PL.turn;
        gh.style.width = gh.style.height = sz + 'px';
        document.body.appendChild(gh);
        TVD.ghost = gh;
      }
      TVD.ghost.style.left = e.clientX + 'px';
      TVD.ghost.style.top = e.clientY + 'px';
    });
    document.addEventListener('pointerup', function (e) {
      if (!TVD) return;
      var d = TVD;
      stop();
      if (!d.on || !PL || PL.kind !== 'tavli') return;
      tvDragEnded = Date.now();
      var under = document.elementFromPoint(e.clientX, e.clientY),
        h = under && under.closest && under.closest('[data-pt]');
      if (h && h.dataset.pt !== d.key && PL.phase === 'move' && PL.sel === d.own) {
        var own2 = h.dataset.pt === 'off' ? 0 : h.dataset.pt === 'bar' ? -1 : TV.own(PL.v, PL.turn, +h.dataset.pt);
        if (PL.L.some(function (m) { return m.f === d.own && m.t === own2; })) return playAct('point', h.dataset.pt);
      }
      PL.sel = null;
      playRender();
    });
    document.addEventListener('pointercancel', function () {
      if (!TVD) return;
      var on = TVD.on;
      stop();
      if (on && PL && PL.kind === 'tavli') {
        PL.sel = null;
        playRender();
      }
    });
    // Phones would take a drag on the board for a scroll and cancel it: while a checker is held, they're told not to.
    document.addEventListener(
      'touchmove',
      function (e) {
        if (TVD) e.preventDefault();
      },
      { passive: false }
    );
    // A safety net: any touch or click that ends without a drag finishing clears a leftover copy.
    ['touchend', 'touchcancel', 'mouseup'].forEach(function (t) {
      document.addEventListener(t, function () {
        setTimeout(function () {
          if (!TVD) clearGhosts();
        }, 0);
      });
    });
  }
  // Tavli is played sideways: on an upright phone that can't be locked to landscape, the whole play
  // screen is turned a quarter turn, and the game is laid out for the sideways size.
  function tvRotated() {
    return document.documentElement.classList.contains('tvrot');
  }
  function scrW() {
    return tvRotated() ? window.innerHeight : window.innerWidth;
  }
  function scrH() {
    return tvRotated() ? window.innerWidth : window.innerHeight;
  }
  function tvOrient() {
    var de = document.documentElement,
      on = !!(PL && PL.kind === 'tavli');
    if (on && !PL.orientTried) {
      PL.orientTried = true;
      // Where the browser allows it (the installed app on Android, say), lock the screen to landscape.
      try {
        if (screen.orientation && screen.orientation.lock)
          screen.orientation.lock('landscape').then(function () {
            tvOrient();
          }, function () {});
      } catch (e) {}
    }
    de.classList.toggle('tvrot', on && window.innerHeight > window.innerWidth);
  }

/* ======================================================================
   6. HOST WIRING EXCERPTS (reference only)
   ====================================================================== */

/*
  // Score-sheet preset (PRESETS) (index.html lines 6900-6911):
    {
      name: 'Tavli',
      need: [2, 2],
      cols: [
        ['Points', 1, '', 128, 0],
        ['Cube', 0, '', 64, 1]
      ],
      noDealer: true,
      head: 'Game',
      cycle: ['Portes', 'Plakoto', 'Fevga'],
      note: 'One row per game, rotating Portes, Plakoto and Fevga. A win is 1 point, a double win 2, times the doubling cube. Play to 3, 5 or 7.'
    }
  // Rules text (RULES) (index.html lines 7236-7242):
    Tavli: [
      '2 players. A backgammon board, 15 checkers each and two dice. Tavli is a match of three games played in rotation: Portes, Plakoto and Fevga.',
      'No deal. Each player rolls one die and the higher roll starts the first game. After that the winner of each game starts the next.',
      'Portes is standard backgammon without the doubling cube: single checkers can be hit and sent to the bar. In Plakoto a single checker is pinned in place instead of hit. In Fevga both players move in the same direction, there is no hitting, one checker blocks a point, and you may not block all six points of your own or the other player’s starting quarter.',
      'A win is 1 point. A double win, where the loser has not borne off a single checker, is 2 points. Both are multiplied by the doubling cube: before rolling, a player may offer to double the stake; the other takes (and owns the cube) or drops and loses the game at the current stake.',
      'Play to 3, 5 or 7 points.'
    ]
  // Game list entry [name, play kind, symbol] (index.html lines 7030-7030):
    ['Tavli', 'tavli', 'board'],
  // Play-vs-computer registry (VSK) (index.html lines 9982-9982):
    tavli: { name: 'Tavli', targets: [3, 5, 7], def: 5, unit: 'game', tunit: ' points' },
  // Two people on one phone: no computer seat (index.html lines 10475-10475):
    if (k === 'tavli' && hn > 1) nc = 0;
  // Tutorial note (TUTORS) (index.html lines 10534-10534):
    tavli: 'A practice game of Portes that walks you through every rule, with lessons on Plakoto, Fevga and the cube, then normal games at Easy.'
  // Tavli is always two seats (index.html lines 10686-10686):
    if (k === 'tavli') return 2;
  // openPlay: wiring the drag and the sideways layout (index.html lines 10734-10735):
    dragInit(el);
    tvDragInit(el);
  // openPlay (continued) (index.html lines 10749-10751):
    tvOrient();
    applyScale();
    if (!restoreLive(g)) START[PL.kind](g);
  // playKeys: number keys pick a move, Enter plays it (index.html lines 10778-10802):
    // Tavli: a number key picks one of the moves (highest checker first) and shows where it goes; Enter plays it.
    if (PL.kind === 'tavli' && !PL.inReplay && !pop && PL.phase === 'move' && tvHuman(PL.turn)) {
      if (/^[1-9]$/.test(k)) {
        var km = tvKeyMoves()[+k - 1];
        if (!km) return;
        e.preventDefault();
        PL.sel = km.f;
        PL.kMove = km;
        playRender();
        return true;
      }
      if (
        k === 'Enter' &&
        PL.kMove &&
        PL.L.some(function (m) {
          return m.f === PL.kMove.f && m.t === PL.kMove.t && m.d === PL.kMove.d;
        })
      ) {
        e.preventDefault();
        var kmv = PL.kMove;
        PL.kMove = null;
        tvHumanMove(kmv);
        playRender();
        return true;
      }
  // closePlay: undo the sideways turn (index.html lines 10855-10861):
    if (PL.kind === 'tavli') {
      document.documentElement.classList.remove('tvrot');
      try {
        if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
      } catch (e) {}
      setTimeout(applyScale, 0);
    }
  // playAct: Undo goes through Tavli's own take-back (index.html lines 10930-10930):
    if (a === 'takeback') return PL.kind === 'tavli' ? tvTakeBack() : takeBack();
  // Move-replay frames: which PL fields a Tavli frame keeps (index.html lines 11284-11284):
    tavli: ['T', 'dice', 'rem', 'sel', 'L', 'made', 'cube', 'cubeOwner', 'turn', 'need', 'phase', 'lastTo', 'turns', 'tvMark']
  // playRender: the rules panel shows the current variant's rules (index.html lines 11498-11498):
      tvR = PL.kind === 'tavli' && PL.v && R && TVRULE[PL.v] ? (R = R.slice(), (R[2] = TVRULE[PL.v]), 1) : 0,
  // playRender: Easy Undo button (index.html lines 11514-11514):
      canTake = !canGm && g.vs.level === 'easy' && (PL.kind === 'tavli' ? tvCanTakeBack() : mine && takeBackFrame()),
  // playRender: lessons after each draw (index.html lines 11613-11613):
    tvLesson();
  // Sounds and bursts read PL.tvSfx / PL.tvBurst (index.html lines 12188-12188):
    var e = PL && !PL.inReplay && (PL.st ? PL.st.sfx : PL.tvSfx);
  // Burst check (index.html lines 12979-12979):
    var b = PL && !PL.inReplay && (PL.st ? PL.st.burst : PL.tvBurst);
  // Greek computer names (index.html lines 15013-15018):
    var set =
      ['xeri', 'xeri4', 'tavli', 'diloti', 'kumkan', 'biriba'].indexOf(kind) >= 0
        ? 'greek'
        : CPU_NAMES[kind]
          ? kind
          : 'other';
  // Layout: Tavli wants the wide layout (index.html lines 26125-26125):
    if (PL && PL.kind === 'tavli' && W >= 1.2 * H) return 'wide';
  // Layout: the tvwide class (index.html lines 26136-26136):
    de.classList.toggle('tvwide', !!(PL && PL.kind === 'tavli') && m !== 'phone' && m !== 'tall');
  // isMyTurn (index.html lines 26452-26457):
    if (PL.kind === 'tavli')
      return (
        (tvHuman(PL.turn) && PL.turn >= 0 && ['roll', 'move', 'confirm', 'nomove'].indexOf(PL.phase) >= 0) ||
        PL.phase === 'offer' ||
        PL.phase === 'opening'
      );
  // saveLive: what is saved mid-game (tvReview / tvUnjudged / tvOfferP are the Expert's and can be dropped) (index.html lines 26727-26755):
    } else if (PL.kind === 'tavli') {
      if (PL.phase === 'opening') return;
      d = {
        v: PL.v,
        T: PL.T,
        dice: PL.dice,
        rem: PL.rem,
        L: PL.L,
        made: PL.made,
        turns: PL.turns,
        phase: PL.phase,
        turn: PL.turn,
        cube: PL.cube,
        cubeOwner: PL.cubeOwner,
        start: PL.start,
        need0: PL.need0,
        need: PL.need,
        title: PL.title,
        msg: PL.msg,
        offerTo: PL.offerTo,
        tvReview: PL.tvReview,
        tvUnjudged: PL.tvUnjudged,
        tvBack: PL.tvBack,
        tut: PL.tut,
        tvOfferP: PL.tvOfferP,
        cpuT0: PL.cpuT0,
        cpuSeq: PL.cpuSeq,
        cpuI: PL.cpuI
      };
  // restoreLive (index.html lines 26846-26861):
    if (PL.kind === 'tavli') {
      for (var k in d) PL[k] = d[k];
      PL.sel = null;
      PL.lastTo = null;
      PL.result = null;
      PL.msg = d.msg || '';
      PL.welcome = true;
      if (PL.phase === 'offer' && !tvTwo() && PL.turn !== 1) PL.phase = 'roll';
      PL.thinking = false;
      // Reopened during the computer's turn: it carries on (from the same roll, if it had rolled).
      if (PL.phase === 'cpu' && !tvTwo())
        later(function () {
          if (PL.dice && PL.dice.length && PL.cpuT0) tvCpuPlay(true);
          else tvCpu();
        }, 700);
      return true;
  // hintFor (Easy Hint) (index.html lines 26921-26954):
    if (PL.kind === 'tavli') {
      if (PL.phase === 'offer')
        return {
          text:
            tvWin(0) >= 0.25
              ? 'Take the double: you still have a fair chance.'
              : 'Drop: you’re very likely to lose this game.'
        };
      if (PL.phase === 'roll')
        return {
          text:
            PL.cubeOwner !== 1 && tvWin(0) >= 0.72
              ? 'You’re well ahead: consider doubling before you roll.'
              : 'Roll the dice.'
        };
      if (PL.phase === 'move' && PL.rem.length) {
        var tsh = tvTutStep();
        if (tsh && tsh.s === 0) {
          var nx = tsh.mv[PL.made.length];
          if (nx) return { text: 'Move the ringed checker ' + (nx[1] === 0 ? 'off the board.' : 'to the outlined point.') };
        }
        var list = TV.seqs(PL.T, 0, PL.rem),
          best = null;
        list.forEach(function (x) {
          var v = TV.evalPos(x.T, 0);
          if (!best || v > best.v) best = { v: v, x: x };
        });
        if (best && best.x.moves.length)
          return {
            text: 'Play ' + tvMovesText(best.x.moves) + ' (from/to, in your point numbers).',
            why: tvWhy(PL.T, best.x.T, best.x.moves)
          };
      }
      return { text: PL.phase === 'confirm' ? 'Your moves are done: end your turn.' : 'No hint here.' };
  // Stats label for the per-game highlight count (index.html lines 27295-27295):
      Tavli: 'Double wins',
  // Stats: games won double (index.html lines 27428-27428):
      if (name === 'Tavli' && nv(r, pid, sc) === 2) n++;
  // wideColumns: sideways column order (index.html lines 26212-26221):
    // Tavli sideways: the title sits at the top of the column beside the board, never over it.
    if (document.documentElement.classList.contains('tvwide')) {
      var tt = wrap.querySelector(':scope > .ptitle');
      if (tt) side.insertBefore(tt, side.firstChild);
    }
    // Two-person Tavli: both players' panels go to the bottom of the column, the far player's
    // (upside down) above the near player's.
    var far = side.querySelector(':scope > .tvside.s1'),
      near = side.querySelector(':scope > .tvside.s0');
    if (far && near) side.insertBefore(far, near);
  // Chip settlement (CHIPRULE) (index.html lines 27776-27777):
    Tavli:
      'Each game pays its points times the doubling cube: 1 for a win, 2 for a double win. Put the cube’s value in the Cube column (blank counts as 1).',
  // Chip settlement (net calculation) (index.html lines 27870-27893):
      case 'Tavli': {
        var pc = scoreCol(g).id,
          cc = colOf('Cube');
        g.rounds.forEach(function (r) {
          var w = ids.filter(function (id) {
            return num(cellVal(r, id, pc)) > 0;
          })[0];
          if (!w) return;
          // Points from games played here already include the cube; a hand-entered Cube still multiplies.
          var cube = cc && !g.vs
            ? Math.max.apply(
                null,
                ids
                  .map(function (id) {
                    return num(cellVal(r, id, cc));
                  })
                  .concat([1])
              )
            : 1;
          ids.forEach(function (id) {
            if (id !== w) pay(id, w, num(cellVal(r, w, pc)) * cube);
          });
        });
        break;
*/

