/* Koum Kan: code extracted from Score Pad (single-file web app)
   Source: Score Pad build published 8 Dec 2026, 17:43 UTC (live artifact = work/index.html).
   Extracted 9 Dec 2026 for reuse in another project. This is NOT a drop-in, runnable file on its own:
   it is the Koum Kan game module plus the shared helpers it calls, with the remaining host-app
   functions listed below so they can be re-implemented or stubbed.

   INCLUDED
     - Rules engine: deck (2 decks + 4 jokers), deal, melds (runs/sets, ace low or high, jokers declared
       as exact cards), adding to melds, joker swaps, going out, scoring (2-10 face, J/Q/K 10, A 15, joker 25).
     - Computer players: KK.ai(st, seat, level) with level 'easy' | 'medium' | 'hard'.
     - Καπέλο (buy-back at 100) and chip pot: kkData, kkCost, kkUnder, kkCanBuy, kkBuy, kkMarks, kkPot,
       kkWinner, kkPanelHTML (the score-sheet panel), KK.record / nextAsk / over / matchWinner / finish.
     - Play screen: KK.view (table, piles, melds by player, "Play the joker as…" pop-up, hand, buttons),
       KK.act (taps), KK.idle, doneLine / detail / doneButtons (end-of-round screen), logLine.
     - Tutorial (fixed practice deal that teaches every rule): KT_* data and kt* functions.
     - Easy aids: kkTrackHTML (card tracker), kkGlow (gold glow on the going-out / joker-swap card),
       kkWhy (reason behind a Hint).
     - kkMoment: "Joker!" / "Out!" bursts and sounds.
     - Generic game driver (gmCtx, gmStart, gmNext, gmApply, gmEnd) with the Koum Kan hooks, for reference.
     - CSS: koum-kan-code.css (Koum Kan rules, the shared card/meld/table rules it uses, theme variables).

   EXCLUDED (on purpose, for now)
     - The Expert, Θείο Αντώνη: his AI (KEXP, kkIsExpert, kkExpertMove), his remarks (ANTONIS lines and
       every papouSay(...) call) and the post-game review against him (kkReview*, PL.replay.kkMark).
       All call sites were removed. kkGlow needed one Expert helper (KEXP.lean); it is copied here as kkLean.
     - Score Pad's score sheet, stats, storage, menus, animations and other games.

   HOW A GAME MODULE PLUGS IN (GMS.kumkan, see the contract comment above GMS in section 1)
     prep(ctx, g)            before a round: reads scores from the sheet into ctx
     deal(ctx) -> st         new round state. ctx = {n, dealer, level, round, seats, target, opt}
     turn(st) -> seat | -1   whose move, -1 when the round is over
     ai(st, seat, level)     computer move. Moves: {draw:'stock'|'pile'}, {meld:[ids], as:…}, {add:…}, {swap:…}, {discard:id}
     apply(st, seat, mv)     makes the move, returns {msg, bad, pause, wentOut}
     score(st) / record(g, st, res, P)   round result, written to the score sheet g
     view(st, P) -> HTML     seat 0's screen; act(a, el, st, P) handles data-pa taps
   The host keeps one global PL (the game in play): PL.kind = 'kumkan', PL.st (round state), PL.seats,
   PL.ctx, PL.ui (selection, pop-up), PL.hint, PL.undo, PL.alert, PL.kt (tutorial step), PL.phase.

   HOST FUNCTIONS USED BUT NOT INCLUDED (re-implement or stub)
     State / sheet:  PL, G() current game record, total(g, pid) running score, playerName(g, pid),
                     touch(id) save, ranked(g) standings, roundsDone(g), seatsFor(g) seat list,
                     setCell, cellVal, colId, scoreCol, rowFor, num, applyCalc, defaultOver, VSK (game registry)
     Screen:         render() whole app, playRender() play screen, later(fn, ms) timer tied to PL,
                     refuse(text) "Not allowed" pop-up (included), framePush(mine) move-replay frames,
                     defaultLogLine, forNames(text), START (screen start registry)
     Seats:          humanSeat(s), multiHuman() pass-and-play
     Hand display:   orderFor(cards) drag-to-reorder order (stub: return cards),
                     isNewCard(c) highlight just-drawn cards (stub: return false),
                     clearNewCards(seat) (stub: no-op)
     Hint:           describeMove(...) plain-English move text (see the hint excerpt in section 6)

   SECTIONS
     1. Shared helpers (cards, deck, drawing, buttons, piles, generic meld library MELD)
     2. Koum Kan engine, Καπέλο and the GMS.kumkan module
     3. Tutorial and Easy aids
     4. kkMoment (bursts and sounds)
     5. Game driver (generic, Expert hooks removed)
     6. Host wiring excerpts (config entries, score-sheet button, chips, hint) — in a comment, reference only
*/


/* ======================================================================
   1. SHARED HELPERS (verbatim from Score Pad, used by Koum Kan and other games)
   ====================================================================== */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function rnd(n) {
    return Math.floor(Math.random() * n);
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = rnd(i + 1),
        t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  var SU = ['\u2660', '\u2665', '\u2666', '\u2663'],
    SN = ['spades', 'hearts', 'diamonds', 'clubs'];
  var RK = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' },
    RN = { 1: 'ace', 11: 'jack', 12: 'queen', 13: 'king' };
  function cardName(c) {
    return (RN[c.r] || c.r) + ' of ' + SN[c.s];
  }
  function cardFace(c) {
    return (
      '<span class="cr">' +
      (RK[c.r] || c.r) +
      '<small>' +
      SU[c.s] +
      '</small></span><span class="cs">' +
      SU[c.s] +
      '</span>'
    );
  }

  function cloneState(st) {
    try {
      return structuredClone(st);
    } catch (e) {
      return JSON.parse(JSON.stringify(st));
    }
  }

  var GMS = {};
  var CID = 0;
  function mkCard(r, s, x) {
    var c = { r: r, s: s, id: 'c' + ++CID };
    if (x) for (var k in x) c[k] = x[k];
    return c;
  }
  function deckOf(ranks, suits, copies) {
    var d = [];
    for (var k = 0; k < (copies || 1); k++)
      suits.forEach(function (s) {
        ranks.forEach(function (r) {
          d.push(mkCard(r, s));
        });
      });
    return shuffle(d);
  }
  function range(a, b) {
    var o = [];
    for (var i = a; i <= b; i++) o.push(i);
    return o;
  }
  function sum(a, f) {
    return a.reduce(function (t, x) {
      return t + (f ? f(x) : x);
    }, 0);
  }
  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return i;
    return -1;
  }
  function takeIds(list, ids) {
    var out = [];
    ids.forEach(function (id) {
      var i = byId(list, id);
      if (i >= 0) out.push(list.splice(i, 1)[0]);
    });
    return out;
  }
  function sortHand(h, order) {
    return h.sort(
      order ||
        function (a, b) {
          return a.s - b.s || a.r - b.r;
        }
    );
  }
  function pick(a) {
    return a[rnd(a.length)];
  }

  function names(ctx) {
    return ctx.seats.map(function (s, i) {
      return s.name === 'Left' || s.name === 'Right' ? s.name + ' opponent' : s.name;
    });
  }

  /* Shared drawing */
  RK[14] = 'A';
  RN[14] = 'ace';
  SU[4] = '\u2605';
  SN[4] = 'stars';
  // A jester's face, drawn for jokers: small in the corner, larger with a ruff in the middle.
  var JESTER_SM =
    '<svg class="jst" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 11.2C4.6 8.4 3.6 6.4 1.8 5.4 4.4 5 6.6 6.6 8 9 8.6 6 10 3.6 12 2.4c2 1.2 3.4 3.6 4 6.6 1.4-2.4 3.6-4 6.2-3.6-1.8 1-2.8 3-3.2 5.8z"/><circle cx="1.8" cy="5.4" r="1.3" fill="currentColor"/><circle cx="22.2" cy="5.4" r="1.3" fill="currentColor"/><circle cx="12" cy="1.8" r="1.3" fill="currentColor"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M6.4 11.4c0 4 2.5 6.6 5.6 6.6s5.6-2.6 5.6-6.6"/><circle cx="9.7" cy="13.3" r="1.1" fill="currentColor"/><circle cx="14.3" cy="13.3" r="1.1" fill="currentColor"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M9.3 15.4c1.4 1.5 4 1.5 5.4 0"/></svg>';
  var JESTER_LG =
    '<svg class="jst" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 11.2C4.6 8.4 3.6 6.4 1.8 5.4 4.4 5 6.6 6.6 8 9 8.6 6 10 3.6 12 2.4c2 1.2 3.4 3.6 4 6.6 1.4-2.4 3.6-4 6.2-3.6-1.8 1-2.8 3-3.2 5.8z"/><circle cx="1.8" cy="5.4" r="1.3" fill="currentColor"/><circle cx="22.2" cy="5.4" r="1.3" fill="currentColor"/><circle cx="12" cy="1.8" r="1.3" fill="currentColor"/><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M6.4 11.4c0 4 2.5 6.6 5.6 6.6s5.6-2.6 5.6-6.6"/><circle cx="9.7" cy="13.3" r="0.95" fill="currentColor"/><circle cx="14.3" cy="13.3" r="0.95" fill="currentColor"/><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M9.3 15.4c1.4 1.5 4 1.5 5.4 0"/><path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M6.6 19.6l1.8 1.6 1.8-1.6 1.8 1.6 1.8-1.6 1.8 1.6 1.8-1.6"/></svg>';
  function faceOf(c) {
    if (c.face) return '<span class="cr">' + c.face + '</span><span class="cs">' + (c.sym || '') + '</span>';
    if (c.r === 0)
      return '<span class="cr jk">' + JESTER_SM + '</span><span class="cs jk">' + JESTER_LG + '</span>';
    return cardFace(c);
  }
  function nameOf(c) {
    return c.label || (c.r === 0 ? 'joker' : cardName(c));
  }
  function cardCls(c) {
    return c.cls
      ? ' ' + c.cls
      : c.r === 0
        ? ' joker'
        : c.s === 1 || c.s === 2
          ? ' red'
          : c.s === 4
            ? ' star'
            : '';
  }
  function showCard(c, extra) {
    return (
      '<span class="card' +
      cardCls(c) +
      (extra || '') +
      '"' +
      (c.id ? ' data-fly="' + c.id + '"' : '') +
      ' role="img" aria-label="' +
      esc(nameOf(c)) +
      '">' +
      faceOf(c) +
      '</span>'
    );
  }
  // A hand of buttons. opts: {pa, can(c) -> playable, picked(c), label}
  function handButtons(cards, o) {
    o = o || {};
    cards = orderFor(cards);
    // o.slots: an explicit order of card ids, with null for an empty place kept open.
    if (o.slots) {
      var byId = {};
      cards.forEach(function (c) {
        byId[c.id] = c;
      });
      cards = o.slots.map(function (id) {
        return id == null ? null : byId[id];
      });
    }
    return (
      '<div class="cards hand' +
      (o.picked ? ' sel' : '') +
      '" role="group"' +
      ' aria-label="' +
      esc(o.label || 'Your hand') +
      '">' +
      cards
        .map(function (c) {
          if (!c) return '<span class="card ghostcard handgap" aria-hidden="true"></span>';
          var ok = o.can ? o.can(c) : true,
            on = o.picked ? o.picked(c) : false;
          var hinted = PL && PL.hint && PL.hint.ids && PL.hint.ids.indexOf(c.id) >= 0,
            fresh = PL && isNewCard(c);
          return (
            '<button type="button" class="card' +
            cardCls(c) +
            (on ? ' picked' : '') +
            (o.mark && o.mark(c) ? ' can' : '') +
            (hinted ? ' hinted' : '') +
            (o.glow && o.glow(c) ? ' xglow' : '') +
            (o.better && o.better(c) ? ' xbetter' : '') +
            (fresh ? ' newcard' : '') +
            (ok ? '' : ' off') +
            '" data-pa="' +
            (o.pa || 'card') +
            '" data-id="' +
            c.id +
            '"' +
            (ok ? '' : ' aria-disabled="true"') +
            ' aria-pressed="' +
            on +
            '" aria-label="' +
            esc(nameOf(c)) +
            '">' +
            faceOf(c) +
            '</button>'
          );
        })
        .join('') +
      '</div>'
    );
  }
  function seatChips(P, info, active) {
    return (
      '<div class="seatrow">' +
      P.seats
        .map(function (s, i) {
          if (i === 0) return '';
          return (
            '<div class="seat' +
            (active === i ? ' on' : '') +
            '"><span class="sn">' +
            esc(s.name) +
            '</span><span class="si">' +
            (info ? info(i) : '') +
            '</span></div>'
          );
        })
        .join('') +
      '</div>'
    );
  }
  function btn(pa, label, primary, extra) {
    return (
      '<button type="button" class="btn' +
      (primary ? ' primary' : '') +
      '" data-pa="' +
      pa +
      '"' +
      (extra || '') +
      '>' +
      esc(label) +
      '</button>'
    );
  }
  function btns(list) {
    return '<div class="pbtns">' + list.join('') + '</div>';
  }
  function note(t) {
    return t ? '<p class="note">' + esc(t) + '</p>' : '';
  }
  // Calculation aids (suggested bids, outlines of what fits, running counts) only on Easy.
  function easyMode() {
    var g = G();
    return !!(g && g.vs && g.vs.level === 'easy');
  }
  function resTable(P, rows, heads) {
    return (
      '<div class="sheet"><table class="rtable"><thead><tr><th></th>' +
      heads
        .map(function (h) {
          return '<th>' + esc(h) + '</th>';
        })
        .join('') +
      '</tr></thead><tbody>' +
      rows
        .map(function (r) {
          return (
            '<tr' +
            (r.cls ? ' class="' + r.cls + '"' : '') +
            '><td class="dl">' +
            esc(r.name) +
            '</td>' +
            r.v
              .map(function (v) {
                return '<td>' + esc(String(v)) + '</td>';
              })
              .join('') +
            '</tr>'
          );
        })
        .join('') +
      '</tbody></table></div>'
    );
  }

  function pilesHTML(st, my, o) {
    o = o || {};
    var top = st.pile[st.pile.length - 1],
      canDraw = my && (st.phase === 'draw' || o.up);
    return (
      '<div class="piles">' +
      '<button type="button" class="pilebtn" data-pa="stock"' +
      (canDraw && st.stock.length && !o.up ? '' : ' disabled') +
      '><span class="card back"></span><span>' +
      st.stock.length +
      ' left' +
      (canDraw ? ' · draw' : '') +
      '</span></button>' +
      '<button type="button" class="pilebtn" data-pa="pile"' +
      (canDraw && top && !o.noPile && !(o.noTake && o.noTake(top)) ? '' : ' disabled') +
      '>' +
      (top ? showCard(top) : '<span class="card ghostcard"></span>') +
      '<span>' +
      (top ? (canDraw ? 'take' : 'discard') : 'empty') +
      (o.pileNote ? ' · ' + o.pileNote : '') +
      '</span></button>' +
      '</div>'
    );
  }

  function selToggle(P, id, max) {
    var s = (P.ui.sel = P.ui.sel || []),
      i = s.indexOf(id);
    if (i >= 0) s.splice(i, 1);
    else {
      if (max && s.length >= max) s.shift();
      s.push(id);
    }
    return true;
  }
  function selCards(P, h) {
    var s = P.ui.sel || [];
    return h.filter(function (c) {
      return s.indexOf(c.id) >= 0;
    });
  }

  var MELD = {
    best: function (hand, o) {
      var wild =
          o.wild ||
          function () {
            return false;
          },
        val = o.val;
      var nat = hand.filter(function (c) {
          return !wild(c);
        }),
        wilds = hand.filter(wild);
      nat.sort(function (a, b) {
        return a.s - b.s || a.r - b.r;
      });
      var N = nat.length,
        cores = [],
        minSet = o.minSet || 3,
        minRun = o.minRun || 3,
        W = wilds.length;
      // Sets: any group of same-rank cards, short groups filled with wilds.
      if (o.sets !== false) {
        var byR = {};
        nat.forEach(function (c, i) {
          (byR[c.r] = byR[c.r] || []).push(i);
        });
        Object.keys(byR).forEach(function (r) {
          var idx = byR[r],
            m = idx.length;
          for (var mask = 1; mask < 1 << m; mask++) {
            var pick = [];
            for (var j = 0; j < m; j++) if (mask & (1 << j)) pick.push(idx[j]);
            if (o.setSameSuitOK === false) {
              var ss = {},
                dup = false;
              pick.forEach(function (i) {
                if (ss[nat[i].s]) dup = true;
                ss[nat[i].s] = 1;
              });
              if (dup) continue;
            }
            var need = Math.max(0, minSet - pick.length);
            if (need <= W && (pick.length >= 2 || (need <= W && pick.length + W >= minSet)))
              cores.push({ m: pick, w: need, type: 'set' });
          }
        });
      }
      // Runs: cards of one suit in sequence; gaps filled with wilds.
      if (o.runs !== false) {
        var bySuit = {};
        nat.forEach(function (c, i) {
          (bySuit[c.s] = bySuit[c.s] || []).push(i);
        });
        Object.keys(bySuit).forEach(function (s) {
          var idx = bySuit[s],
            ranks = {};
          idx.forEach(function (i) {
            var r = nat[i].r;
            (ranks[r] = ranks[r] || []).push(i);
            if (o.aceBoth && r === 1) (ranks[14] = ranks[14] || []).push(i);
          });
          var rs = Object.keys(ranks)
            .map(Number)
            .sort(function (a, b) {
              return a - b;
            });
          for (var a = 0; a < rs.length; a++)
            for (var b = a; b < rs.length; b++) {
              var lo = rs[a],
                hi = rs[b],
                gaps = 0,
                members = [],
                used = {};
              for (var r = lo; r <= hi; r++) {
                if (ranks[r]) {
                  var pickI = ranks[r].filter(function (i) {
                    return !used[i];
                  })[0];
                  if (pickI == null) {
                    gaps = 99;
                    break;
                  }
                  used[pickI] = 1;
                  members.push(pickI);
                } else gaps++;
              }
              if (gaps > W) continue;
              var len = hi - lo + 1,
                need = gaps + Math.max(0, minRun - len);
              if (need <= W && members.length >= 1 && (members.length >= 2 || W >= minRun - 1))
                cores.push({ m: members, w: need, type: 'run' });
            }
        });
      }
      var memo = {};
      function go(i, used, w) {
        while (i < N && used & (1 << i)) i++;
        if (i >= N) return { dead: 0, melds: [] };
        var key = used + ':' + w;
        if (memo[key]) return memo[key];
        var r0 = go(i + 1, used | (1 << i), w),
          res = { dead: r0.dead + val(nat[i]), melds: r0.melds, deadCards: [i].concat(r0.deadCards || []) };
        for (var k = 0; k < cores.length; k++) {
          var c = cores[k];
          if (c.m.indexOf(i) < 0 || c.w > w) continue;
          var ok = true,
            mm = used;
          for (var j = 0; j < c.m.length; j++) {
            if (used & (1 << c.m[j])) {
              ok = false;
              break;
            }
            mm |= 1 << c.m[j];
          }
          if (!ok) continue;
          var sub = go(i + 1, mm, w - c.w);
          if (sub.dead < res.dead)
            res = { dead: sub.dead, melds: [c].concat(sub.melds), deadCards: sub.deadCards };
        }
        return (memo[key] = res);
      }
      var r =
        N > 22
          ? {
              dead: sum(nat, val),
              melds: [],
              deadCards: nat.map(function (_, i) {
                return i;
              })
            }
          : go(0, 0, W);
      var used = sum(r.melds, function (m) {
          return m.w;
        }),
        spare = W - used;
      var melds = r.melds.map(function (m) {
        return {
          type: m.type,
          cards: m.m.map(function (i) {
            return nat[i];
          }),
          w: m.w
        };
      });
      // Wilds: spread over the melds that need them; spares join any meld, or count as deadwood with none.
      var wi = 0;
      melds.forEach(function (m) {
        for (var k = 0; k < m.w; k++) m.cards.push(wilds[wi++]);
      });
      var deadWild = [];
      if (spare > 0) {
        if (melds.length) while (wi < W) melds[0].cards.push(wilds[wi++]);
        else while (wi < W) deadWild.push(wilds[wi++]);
      }
      var deadCards = (r.deadCards || [])
        .map(function (i) {
          return nat[i];
        })
        .concat(deadWild);
      return { dead: sum(deadCards, val), melds: melds, deadCards: deadCards };
    },
    // Is this exact group a valid set or run?
    isSet: function (cards, o) {
      var wild =
          o.wild ||
          function () {
            return false;
          },
        nat = cards.filter(function (c) {
          return !wild(c);
        });
      if (cards.length < (o.minSet || 3) || !nat.length) return false;
      if (o.maxWild != null && cards.length - nat.length > o.maxWild) return false;
      return nat.every(function (c) {
        return c.r === nat[0].r;
      });
    },
    isRun: function (cards, o) {
      var wild =
          o.wild ||
          function () {
            return false;
          },
        nat = cards.filter(function (c) {
          return !wild(c);
        });
      if (cards.length < (o.minRun || 3) || !nat.length) return false;
      if (o.maxWild != null && cards.length - nat.length > o.maxWild) return false;
      if (
        !o.anySuit &&
        !nat.every(function (c) {
          return c.s === nat[0].s;
        })
      )
        return false;
      var tryWith = function (rs) {
        rs = rs.slice().sort(function (a, b) {
          return a - b;
        });
        for (var i = 1; i < rs.length; i++) if (rs[i] === rs[i - 1]) return false;
        var span = rs[rs.length - 1] - rs[0] + 1,
          gaps = span - rs.length,
          W = cards.length - nat.length;
        if (gaps > W) return false;
        if (
          o.maxRank &&
          rs[0] + cards.length - 1 > o.maxRank &&
          rs[rs.length - 1] - cards.length + 1 < (o.minRank || 1)
        )
          return false;
        return true;
      };
      var rs = nat.map(function (c) {
        return c.r;
      });
      if (tryWith(rs)) return true;
      if (o.aceBoth)
        return tryWith(
          rs.map(function (r) {
            return r === 1 ? 14 : r;
          })
        );
      return false;
    }
  };


/* ======================================================================
   2. KOUM KAN ENGINE, ΚΑΠΈΛΟ AND THE GMS.kumkan MODULE
   ====================================================================== */

  /* ---------- Koum Kan ----------
     Two decks with four jokers. Melds are runs (3+ in a suit, ace low or high but not both) and sets (3 or 4 of a rank, no repeated suit).
     A joker in a meld is always declared as an exact card: items are {c: card, r: rank 1-14, s: suit}. */
  function kkVal(c) {
    return c.r === 0 ? 25 : c.r === 1 ? 15 : Math.min(10, c.r);
  }
  function kkWild(c) {
    return c.r === 0;
  }
  function kkPts(h) {
    return sum(h, kkVal);
  }
  // What everyone at the table can see each player collect: the discards they took, the ones they threw
  // and the ones they passed up. Kept as [rank, suit] per seat. (Only the Expert, not included here, reads these;
  // Easy/Medium/Hard ignore them, so kkNote can be kept or removed.)
  function kkNote(st, key, seat, c) {
    if (!c || kkWild(c)) return;
    var o = (st[key] = st[key] || {});
    (o[seat] = o[seat] || []).push([c.r, c.s]);
  }
  // How a card relates to another for melding: 2 = same rank or next in the suit, 1 = two apart in the suit.
  function kkNear(a, r, s) {
    if (r === a[0]) return a[1] === s ? 0 : 2;
    if (s !== a[1]) return 0;
    var d = Math.abs(r - a[0]);
    if (r === 1 || a[0] === 1) d = Math.min(d, Math.abs(14 - (r === 1 ? a[0] : r)));
    return d === 1 ? 2 : d === 2 ? 1 : 0;
  }
  var KK_O = { wild: kkWild, val: kkVal, aceBoth: true, setSameSuitOK: false, minSet: 3, minRun: 3 };
  function kkRank(r) {
    return r === 14 || r === 1 ? 'A' : RK[r] || String(r);
  }
  function kkName(r, s) {
    return (r === 14 || r === 1 ? 'ace' : RN[r] || r) + ' of ' + SN[s];
  }
  // Every way a group of cards can be read as a run.
  function kkRuns(cards) {
    var nat = cards.filter(function (c) {
        return !kkWild(c);
      }),
      jk = cards.filter(kkWild),
      L = cards.length,
      out = [];
    if (
      L < 3 ||
      !nat.length ||
      !nat.every(function (c) {
        return c.s === nat[0].s;
      })
    )
      return out;
    if (
      nat.filter(function (c) {
        return c.r === 1;
      }).length > 1
    )
      return out;
    var s = nat[0].s,
      hasAce = nat.some(function (c) {
        return c.r === 1;
      }),
      seen = {};
    (hasAce ? [1, 14] : [0]).forEach(function (mode) {
      var rs = nat.map(function (c) {
        return c.r === 1 ? mode : c.r;
      });
      if (
        rs.some(function (r, i) {
          return rs.indexOf(r) !== i;
        })
      )
        return;
      var lo = Math.min.apply(null, rs),
        hi = Math.max.apply(null, rs);
      for (var a = Math.max(1, hi - L + 1); a <= Math.min(lo, 14 - L + 1); a++) {
        var b = a + L - 1;
        if (a === 1 && b === 14) continue;
        var items = [],
          ji = 0,
          key = '';
        for (var r = a; r <= b; r++) {
          var i = rs.indexOf(r);
          if (i >= 0) items.push({ c: nat[i], r: r, s: s });
          else {
            items.push({ c: jk[ji++], r: r, s: s });
            key += r + ',';
          }
        }
        if (seen[key]) continue;
        seen[key] = 1;
        out.push({ type: 'run', s: s, lo: a, hi: b, items: items });
      }
    });
    return out;
  }
  // Every way a group can be read as a set: one card of each suit, jokers taking the missing suits.
  function kkSets(cards) {
    var nat = cards.filter(function (c) {
        return !kkWild(c);
      }),
      jk = cards.filter(kkWild),
      out = [];
    if (cards.length < 3 || cards.length > 4 || !nat.length) return out;
    if (
      !nat.every(function (c) {
        return c.r === nat[0].r;
      })
    )
      return out;
    var suits = nat.map(function (c) {
      return c.s;
    });
    if (
      suits.some(function (s, i) {
        return suits.indexOf(s) !== i;
      })
    )
      return out;
    var miss = [0, 1, 2, 3].filter(function (s) {
      return suits.indexOf(s) < 0;
    });
    (function go(k, from, chosen) {
      if (chosen.length === jk.length) {
        out.push({
          type: 'set',
          r: nat[0].r,
          items: nat
            .map(function (c) {
              return { c: c, r: c.r, s: c.s };
            })
            .concat(
              chosen.map(function (s, i) {
                return { c: jk[i], r: nat[0].r, s: s };
              })
            )
        });
        return;
      }
      for (var i = from; i < miss.length; i++) go(k, i + 1, chosen.concat([miss[i]]));
    })(0, 0, []);
    return out;
  }
  function kkInterps(cards) {
    return kkRuns(cards).concat(kkSets(cards));
  }
  function kkDescribe(m) {
    var j = m.items.filter(function (x) {
      return kkWild(x.c);
    });
    var base =
      m.type === 'run'
        ? 'Run ' + kkRank(m.lo) + '–' + kkRank(m.hi) + ' ' + SU[m.s]
        : 'Set of ' + (RN[m.r] ? RN[m.r] + 's' : m.r + 's');
    return (
      base +
      (j.length
        ? ', joker as ' +
          j
            .map(function (x) {
              return kkRank(x.r) + SU[x.s];
            })
            .join(' and ')
        : '')
    );
  }
  // Ways one card can join an existing meld: returns the item it would become.
  function kkAdds(m, c) {
    var out = [];
    if (m.type === 'run') {
      var lowOK = m.lo > 1 && !(m.lo - 1 === 1 && m.hi === 14),
        highOK = m.hi < 14 && !(m.hi + 1 === 14 && m.lo === 1);
      if (kkWild(c)) {
        if (lowOK) out.push({ c: c, r: m.lo - 1, s: m.s, end: 'low' });
        if (highOK) out.push({ c: c, r: m.hi + 1, s: m.s, end: 'high' });
        return out;
      }
      if (c.s !== m.s) return out;
      var lowR = m.lo - 1,
        highR = m.hi + 1;
      if (lowOK && (c.r === lowR || (c.r === 1 && lowR === 1)))
        out.push({ c: c, r: lowR, s: c.s, end: 'low' });
      if (highOK && (c.r === highR || (c.r === 1 && highR === 14)))
        out.push({ c: c, r: highR, s: c.s, end: 'high' });
      return out;
    }
    if (m.items.length >= 4) return out;
    var used = m.items.map(function (x) {
      return x.s;
    });
    if (kkWild(c))
      return [0, 1, 2, 3]
        .filter(function (s) {
          return used.indexOf(s) < 0;
        })
        .map(function (s) {
          return { c: c, r: m.r, s: s };
        });
    if (c.r === m.r && used.indexOf(c.s) < 0) out.push({ c: c, r: c.r, s: c.s });
    return out;
  }
  // A natural card can take back a joker declared as exactly that card.
  function kkSwapIdx(m, c) {
    if (kkWild(c)) return -1;
    for (var i = 0; i < m.items.length; i++) {
      var x = m.items[i];
      if (kkWild(x.c) && x.s === c.s && (x.r === c.r || (c.r === 1 && x.r === 14))) return i;
    }
    return -1;
  }
  function kkPlace(m, it) {
    m.items.push(it);
    if (m.type === 'run') {
      if (it.end === 'low') m.lo = it.r;
      else m.hi = it.r;
    }
    delete it.end;
    kkOrder(m);
  }
  // Sets alternate black and red suits, so a joker's suit is easy to read.
  function kkOrder(m) {
    if (m.type === 'run') {
      m.items.sort(function (a, b) {
        return a.r - b.r;
      });
      return;
    }
    var red = m.items.filter(function (x) {
        return x.s === 1 || x.s === 2;
      }),
      blk = m.items.filter(function (x) {
        return x.s === 0 || x.s === 3;
      });
    var a = red.length > blk.length ? red : blk,
      b = a === red ? blk : red,
      o = [];
    for (var i = 0; i < a.length; i++) {
      o.push(a[i]);
      if (b[i]) o.push(b[i]);
    }
    m.items = o;
  }
  // In the joker pop-up a joker is drawn exactly like the card it would become, with a small jester badge.
  function kkBigCardHTML(x) {
    if (!kkWild(x.c)) return showCard(x.c);
    var red = x.s === 1 || x.s === 2;
    return (
      '<span class="card kj' + (red ? ' red' : '') + '" role="img" aria-label="joker as the ' + esc(kkName(x.r, x.s)) + '">' +
      '<span class="cr">' + kkRank(x.r) + '<small>' + SU[x.s] + '</small></span><span class="cs">' + SU[x.s] + '</span>' +
      '<span class="jkb">' + JESTER_SM + '</span></span>'
    );
  }
  function kkItemHTML(x) {
    if (!kkWild(x.c)) return showCard(x.c);
    var red = x.s === 1 || x.s === 2;
    return (
      '<span class="card joker kj' +
      (red ? ' red' : '') +
      '" role="img" aria-label="joker as the ' +
      esc(kkName(x.r, x.s)) +
      '"><span class="cr">' +
      kkRank(x.r) +
      '<small>' +
      SU[x.s] +
      '</small></span><span class="cs jk">' +
      JESTER_SM +
      '</span></span>'
    );
  }
  function kkCanPlaceJoker(st, hand, j) {
    if (
      st.melds.some(function (m) {
        return kkAdds(m, j).length;
      })
    )
      return true;
    return MELD.best(hand, KK_O).melds.some(function (m) {
      return m.cards.indexOf(j) >= 0;
    });
  }

  // Καπέλο: each player's own price doubles: 2, 4, 8 … chips.
  function kkData(g) {
    g.kk = g.kk || { kap: {}, paid: {} };
    return g.kk;
  }
  function kkCost(g, pid) {
    return Math.pow(2, ((g.kk && g.kk.kap[pid]) || 0) + 1);
  }
  function kkUnder(g) {
    return g.players.filter(function (p) {
      return total(g, p.id) < 100;
    });
  }
  function kkCanBuy(g, pid) {
    return !g.over && total(g, pid) >= 100 && kkUnder(g).length >= 2;
  }
  function kkBuy(g, pid) {
    var under = kkUnder(g);
    if (under.length < 2) return;
    var to = Math.max.apply(
        null,
        under.map(function (p) {
          return total(g, p.id);
        })
      ),
      adj = to - total(g, pid);
    var col =
      g.columns.filter(function (c) {
        return c.name === 'Καπέλο';
      })[0] || scoreCol(g);
    var r =
      g.rounds
        .filter(function (x) {
          return x.s[pid] && Object.keys(x.s[pid]).length;
        })
        .pop() || g.rounds[g.rounds.length - 1];
    if (!r) return;
    setCell(r, pid, col.id, num(cellVal(r, pid, col.id)) + adj);
    var d = kkData(g);
    d.paid[pid] = (d.paid[pid] || 0) + kkCost(g, pid);
    d.kap[pid] = (d.kap[pid] || 0) + 1;
  }
  function kkMarks(g, pid) {
    var n = g.kk && g.kk.kap[pid];
    return n ? ' ' + new Array(n + 1).join('\u2297') : '';
  }
  function kkPot(g) {
    var d = g.kk || { paid: {} };
    return (
      g.players.length +
      sum(Object.keys(d.paid), function (k) {
        return d.paid[k];
      })
    );
  }
  function kkWinner(g) {
    var u = kkUnder(g);
    return u.length === 1 ? u[0].id : null;
  }
  // The panel under the standings on a Koum Kan sheet.
  function kkPanelHTML(g) {
    if (!g.players.length) return '';
    var d = g.kk || { kap: {}, paid: {} },
      u = kkUnder(g),
      w = g.over ? ranked(g)[0].p.id : null;
    var rows = g.players
      .map(function (p) {
        var paid = 1 + (d.paid[p.id] || 0),
          buy = kkCanBuy(g, p.id)
            ? '<button type="button" class="btn small" data-act="kkbuy" data-id="' +
              p.id +
              '">Buy καπέλο · ' +
              kkCost(g, p.id) +
              ' chips</button>'
            : '';
        var state = total(g, p.id) >= 100 ? 'over 100' : 'in';
        return (
          '<div class="kkrow"><span class="kkn">' +
          esc(p.name) +
          '<b>' +
          kkMarks(g, p.id) +
          '</b></span><span class="kks">' +
          (w === p.id ? 'wins the pot' : state) +
          ' · paid ' +
          paid +
          '</span>' +
          buy +
          '</div>'
        );
      })
      .join('');
    var hint =
      !g.over && u.length === 1 && g.players.length > 1
        ? '<p class="note">Only ' + esc(u[0].name) + ' is under 100: end the game to award the pot.</p>'
        : '';
    return (
      '<div class="kkpanel"><div class="kkhead"><span>Pot</span><b>' +
      kkPot(g) +
      ' chips</b><span class="note">1 each to play, plus καπέλα</span></div>' +
      rows +
      hint +
      '</div>'
    );
  }
  var KK = (GMS.kumkan = {
    prep: function (ctx, g) {
      var all = ctx.seats,
        act = all.filter(function (s) {
          return total(g, s.pid) < 100;
        });
      ctx.out0 =
        act.length &&
        !act.some(function (s) {
          return s.human;
        });
      ctx.seats = act;
      ctx.n = act.length;
      ctx.dealer = ((g.vs.d0 || 0) + roundsDone(g)) % Math.max(1, act.length);
      ctx.scores = act.map(function (s) {
        return total(g, s.pid);
      });
      ctx.teach = !!(g.vs.teach && roundsDone(g) === 0 && act.length === 2);
    },
    deal: function (ctx) {
      if (ctx.teach) return ktDeal(ctx);
      var d = deckOf(range(1, 13), [0, 1, 2, 3], 2);
      for (var i = 0; i < 4; i++) d.push(mkCard(0, 5));
      shuffle(d);
      var hands = [];
      for (i = 0; i < ctx.n; i++) hands.push(KK.sort(d.splice(0, 10)));
      return {
        n: ctx.n,
        hands: hands,
        stock: d.slice(0, -1),
        pile: [d[d.length - 1]],
        melds: [],
        melded: hands.map(function () {
          return false;
        }),
        phase: 'draw',
        next: (ctx.dealer + 1) % ctx.n,
        dealer: ctx.dealer,
        names: names(ctx),
        scores: ctx.scores,
        mustPlay: null,
        did: false,
        snap: null,
        end: false,
        winner: -1,
        level: ctx.level,
        out0: ctx.out0
      };
    },
    sort: function (h) {
      return h.sort(function (a, b) {
        return (a.r === 0 ? 99 : a.s * 20 + a.r) - (b.r === 0 ? 99 : b.s * 20 + b.r);
      });
    },
    turn: function (st) {
      return st.end || st.out0 ? -1 : st.next;
    },
    // Your score plus what you'd hold after discarding must stay under 100 on any turn you meld.
    safe: function (st, seat, hand, discard) {
      return st.scores[seat] + kkPts(hand) - (discard ? kkVal(discard) : 0) < 100;
    },
    snapshot: function (st) {
      st.snap = JSON.stringify({
        hands: st.hands,
        stock: st.stock,
        pile: st.pile,
        melds: st.melds,
        melded: st.melded,
        mustPlay: st.mustPlay,
        did: st.did
      });
    },
    undo: function (st) {
      if (!st.snap) return;
      var o = JSON.parse(st.snap);
      for (var k in o) st[k] = o[k];
      KK.snapshot(st);
    },
    // Play a copy of the turn out first: only meld or add if the turn can end under 100.
    planSafe: function (st, seat, level) {
      var cl = JSON.parse(JSON.stringify(st));
      for (var k = 0; k < 40; k++) {
        var mv = KK.ai(cl, seat, level, true);
        if (!mv) return false;
        if (mv.discard) {
          var h = cl.hands[seat],
            d = h.filter(function (c) {
              return c.id === mv.discard;
            })[0];
          return !cl.did || KK.safe(cl, seat, h, d);
        }
        KK.apply(cl, seat, mv);
      }
      return false;
    },
    ai: function (st, seat, level, planning) {
      var h = st.hands[seat],
        top = st.pile[st.pile.length - 1],
        easy = level === 'easy';
      if (st.phase === 'draw') {
        var useful =
          top &&
          (kkWild(top) ||
            (st.melded[seat] &&
              st.melds.some(function (m) {
                return kkAdds(m, top).length;
              })) ||
            MELD.best(h.concat([top]), KK_O).melds.some(function (m) {
              return m.cards.indexOf(top) >= 0;
            }));
        if (top && (st.backs || {})[top.id] >= 2) useful = false;
        return useful && (!easy || Math.random() < 0.6) ? { draw: 'pile' } : { draw: 'stock' };
      }
      // A joker taken back must go out this turn.
      if (st.mustPlay) {
        var J = h.filter(function (c) {
          return c.id === st.mustPlay;
        })[0];
        for (var i = 0; i < st.melds.length; i++) {
          var o = kkAdds(st.melds[i], J);
          if (o.length) return { add: J.id, to: i, pick: 0 };
        }
        var mm = MELD.best(h, KK_O).melds.filter(function (m) {
          return m.cards.indexOf(J) >= 0 && kkInterps(m.cards).length;
        })[0];
        if (mm)
          return {
            meld: mm.cards.map(function (c) {
              return c.id;
            }),
            pick: 0
          };
      }
      var go = planning || st.did || KK.planSafe(st, seat, level);
      var r = MELD.best(h, KK_O),
        melds = go
          ? r.melds.filter(function (m) {
              return kkInterps(m.cards).length;
            })
          : [];
      if (melds.length) {
        var inMelds = sum(melds, function (m) {
          return m.cards.length;
        });
        var first = melds[0];
        if (inMelds >= h.length) {
          // Keep a card back to discard: hold back the smallest meld unless a bigger one can spare a card.
          if (melds.length > 1) {
            melds.sort(function (a, b) {
              return b.cards.length - a.cards.length;
            });
            first = melds[0];
          } else if (first.cards.length > 3) {
            var spare = first.cards.filter(function (c) {
              return (
                !kkWild(c) &&
                kkInterps(
                  first.cards.filter(function (x) {
                    return x !== c;
                  })
                ).length
              );
            })[0];
            if (spare) {
              first = {
                cards: first.cards.filter(function (c) {
                  return c !== spare;
                })
              };
            } else first = null;
          } else first = null;
        }
        if (first) {
          return {
            meld: first.cards.map(function (c) {
              return c.id;
            }),
            pick: 0
          };
        }
      }
      if (st.melded[seat] && go) {
        for (i = 0; i < st.melds.length; i++)
          for (var k = 0; k < h.length; k++) {
            if (h.length < 2) break;
            if (kkSwapIdx(st.melds[i], h[k]) >= 0) {
              var jj = st.melds[i].items[kkSwapIdx(st.melds[i], h[k])].c,
                nh = h
                  .filter(function (c) {
                    return c !== h[k];
                  })
                  .concat([jj]);
              if (kkCanPlaceJoker(st, nh, jj)) return { swap: h[k].id, to: i };
            }
          }
        for (i = 0; i < st.melds.length; i++)
          for (k = 0; k < h.length; k++) {
            if (h.length < 2) break;
            if (kkWild(h[k]) && h.length > 3) continue;
            if (kkAdds(st.melds[i], h[k]).length) return { add: h[k].id, to: i, pick: 0 };
          }
      }
      if (!h.length) return null;
      var cand = h.filter(function (c) {
        return !kkWild(c);
      });
      if (!cand.length && h.length > 1 && st.melded[seat]) {
        for (var mi = 0; mi < st.melds.length; mi++)
          if (kkAdds(st.melds[mi], h[0]).length) return { add: h[0].id, to: mi, pick: 0 };
      }
      if (!cand.length) return { discard: h[0].id };
      var dead = MELD.best(h, KK_O).deadCards.filter(function (c) {
        return !kkWild(c);
      });
      var pool = dead.length ? dead : cand;
      pool.sort(function (a, b) {
        return kkVal(b) - kkVal(a);
      });
      // After melding, throw the card that keeps the hand under the limit.
      if (st.did) {
        var safeOne = cand.slice().sort(function (a, b) {
          return kkVal(b) - kkVal(a);
        })[0];
        if (!KK.safe(st, seat, h, pool[0])) return { discard: safeOne.id };
      }
      return { discard: (easy && !planning && !st.did ? pick(pool) : pool[0]).id };
    },
    // Check a discard against the rules; returns a warning, or '' when it's fine.
    discardProblem: function (st, seat, c) {
      var h = st.hands[seat];
      if (
        st.mustPlay &&
        h.some(function (x) {
          return x.id === st.mustPlay;
        })
      )
        return 'Play the joker you took back before you discard.';
      if (kkWild(c) && h.length > 1 && !KK.jokersStuck(st, seat))
        return 'A joker can only be discarded as your last card.';
      if (st.did && !KK.safe(st, seat, h, c))
        return (
          'You’ve melded this turn, but your ' +
          st.scores[seat] +
          ' plus the ' +
          (kkPts(h) - kkVal(c)) +
          ' left in your hand would reach 100. Meld or add more, or tap Undo.'
        );
      return '';
    },
    act: function (a, el, st, P) {
      if (st.phase === 'draw') {
        if (a === 'stock') return { draw: 'stock' };
        if (a === 'pile') return { draw: 'pile' };
        return null;
      }
      var h = st.hands[0],
        ui = P.ui;
      if (a === 'kkcancel') {
        ui.pending = null;
        ui.popOpts = null;
        return true;
      }
      if (ui.popOpts && a !== 'kkchoice') return null;
      if (a === 'card') return selToggle(P, el.dataset.id);
      if (a === 'kkchoice' && ui.pending) {
        var mv = ui.pending;
        mv.pick = +el.dataset.i;
        ui.pending = null;
        ui.popOpts = null;
        return mv;
      }
      var sel = selCards(P, h);
      if (a === 'meld') {
        if (sel.length < 3) return null;
        if (sel.length >= h.length) {
          refuse('Keep at least one card to discard.');
          return true;
        }
        var it = kkInterps(sel);
        if (!it.length) {
          refuse('That isn’t a run (3 or more in a suit) or a set (3 or 4 of a rank, no suit repeated).');
          return true;
        }
        var m1 = {
          meld: sel.map(function (c) {
            return c.id;
          }),
          pick: 0
        };
        if (!sel.some(kkWild)) return m1;
        ui.pending = m1;
        ui.popOpts = it.map(function (m) {
          return { label: kkDescribe(m), items: m.items };
        });
        return true;
      }
      if (a === 'mtarget') {
        var m = st.melds[+el.dataset.i];
        if (!st.melded[0]) {
          refuse('You need to meld before you can add to melds or take jokers.');
          return true;
        }
        if (sel.length !== 1) {
          refuse('Select one card, then tap the meld.');
          return true;
        }
        var c = sel[0];
        if (h.length < 2) {
          refuse('Keep at least one card to discard.');
          return true;
        }
        var si = kkSwapIdx(m, c);
        if (si >= 0) {
          var jk = m.items[si].c,
            nh = h
              .filter(function (x) {
                return x !== c;
              })
              .concat([jk]);
          if (!kkCanPlaceJoker(st, nh, jk)) {
            refuse('You couldn’t play that joker anywhere this turn, so you can’t take it.');
            return true;
          }
          return { swap: c.id, to: +el.dataset.i };
        }
        var ad = kkAdds(m, c);
        if (!ad.length) {
          refuse('The ' + nameOf(c) + ' doesn’t fit that meld.');
          return true;
        }
        var m2 = { add: c.id, to: +el.dataset.i, pick: 0 };
        if (!kkWild(c)) return m2;
        ui.pending = m2;
        ui.popOpts = ad.map(function (x) {
          return {
            label: 'Joker as the ' + kkName(x.r, x.s),
            items: x.end === 'low' ? [x].concat(m.items) : m.items.concat([x])
          };
        });
        return true;
      }
      if (a === 'discard') {
        if (sel.length !== 1) return null;
        var pr = KK.discardProblem(st, 0, sel[0]);
        if (pr) {
          refuse(pr);
          return true;
        }
        return { discard: sel[0].id };
      }
    },
    apply: function (st, seat, mv) {
      var h = st.hands[seat],
        who = seat === 0 ? 'You' : st.names[seat],
        s3 = seat === 0;
      if (mv.draw) {
        var c;
        if (mv.draw === 'pile') {
          c = st.pile.pop();
          st.backs = st.backs || {};
          st.backs[c.id] = (st.backs[c.id] || 0) + 1;
          // Everyone sees who took which discard.
          st.picked = st.picked || {};
          (st.picked[seat] = st.picked[seat] || []).push(c.id);
          kkNote(st, 'took', seat, c);
        } else {
          // Passing up the top discard says something too.
          if (st.pile.length) kkNote(st, 'passed', seat, st.pile[st.pile.length - 1]);
          if (!st.stock.length) {
            st.reshuffles = (st.reshuffles || 0) + 1;
            if (st.reshuffles > 2 || st.pile.length < 2) {
              st.end = true;
              st.winner = -1;
              return { msg: 'The stock has run out again: the round ends and everyone counts their hand.' };
            }
            var top = st.pile.pop();
            st.stock = shuffle(st.pile);
            st.pile = [top];
          }
          c = st.stock.pop();
        }
        h.push(c);
        KK.sort(h);
        st.phase = 'act';
        st.did = false;
        st.mustPlay = null;
        KK.snapshot(st);
        return {
          msg: s3
            ? 'You ' + (mv.draw === 'pile' ? 'take' : 'draw') + ' the ' + nameOf(c) + '.'
            : who + (mv.draw === 'pile' ? ' takes the ' + nameOf(c) + '.' : ' draws.')
        };
      }
      if (mv.meld) {
        var cards = h.filter(function (x) {
            return mv.meld.indexOf(x.id) >= 0;
          }),
          it = kkInterps(cards)[mv.pick || 0];
        if (!it) return { msg: 'That meld isn’t valid.', bad: 1 };
        takeIds(h, mv.meld);
        var m = { owner: seat, type: it.type, s: it.s, r: it.r, lo: it.lo, hi: it.hi, items: it.items };
        kkOrder(m);
        st.melds.push(m);
        st.melded[seat] = true;
        st.did = true;
        if (mv.meld.indexOf(st.mustPlay) >= 0) st.mustPlay = null;
        return { msg: who + (s3 ? ' meld: ' : ' melds: ') + kkDescribe(m) + '.', pause: 900 };
      }
      if (mv.add) {
        var mm = st.melds[mv.to],
          card = h.filter(function (x) {
            return x.id === mv.add;
          })[0],
          opt = card && kkAdds(mm, card)[mv.pick || 0];
        if (!opt) return { msg: 'That card doesn’t fit.', bad: 1 };
        takeIds(h, [mv.add]);
        kkPlace(mm, opt);
        st.did = true;
        if (mv.add === st.mustPlay) st.mustPlay = null;
        return {
          msg:
            who +
            (s3 ? ' add ' : ' adds ') +
            (kkWild(card) ? 'a joker as the ' + kkName(opt.r, opt.s) : 'the ' + nameOf(card)) +
            ' to ' +
            (mm.owner === seat
              ? s3
                ? 'your'
                : 'its'
              : mm.owner === 0
                ? 'your'
                : st.names[mm.owner] + '’s') +
            ' meld.',
          pause: 800
        };
      }
      if (mv.swap) {
        var m3 = st.melds[mv.to],
          c2 = h.filter(function (x) {
            return x.id === mv.swap;
          })[0],
          idx = kkSwapIdx(m3, c2);
        if (idx < 0) return { msg: 'That card doesn’t match a joker there.', bad: 1 };
        takeIds(h, [mv.swap]);
        var j = m3.items[idx].c;
        m3.items[idx].c = c2;
        h.push(j);
        KK.sort(h);
        st.mustPlay = j.id;
        st.did = true;
        return {
          msg:
            who +
            (s3 ? ' swap in the ' : ' swaps in the ') +
            nameOf(c2) +
            ' and ' +
            (s3 ? 'take' : 'takes') +
            ' the joker' +
            (s3 ? ': play it before you discard.' : '.'),
          pause: 900
        };
      }
      if (mv.discard) {
        var d = h.filter(function (x) {
            return x.id === mv.discard;
          })[0],
          pr = KK.discardProblem(st, seat, d);
        if (pr && seat === 0) return { msg: pr, bad: 1 };
        takeIds(h, [mv.discard]);
        st.pile.push(d);
        kkNote(st, 'tossed', seat, d);
        st.did = false;
        st.mustPlay = null;
        st.snap = null;
        if (!h.length) {
          st.end = true;
          st.winner = seat;
          return {
            msg:
              who +
              (s3 ? ' discard the ' : ' discards the ') +
              nameOf(d) +
              ' and ' +
              (s3 ? 'go out!' : 'goes out!')
          };
        }
        st.phase = 'draw';
        st.next = (seat + 1) % st.n;
        return { msg: who + (s3 ? ' discard the ' : ' discards the ') + nameOf(d) + '.', pause: 700 };
      }
    },
    score: function (st) {
      return {
        pts: st.hands.map(function (h, i) {
          return i === st.winner ? 0 : kkPts(h);
        })
      };
    },
    record: function (g, st, res, P) {
      var r = rowFor(g, P.seats[st.dealer] && P.seats[st.dealer].pid),
        cid = colId(g, 'Points');
      P.seats.forEach(function (s, i) {
        setCell(r, s.pid, cid, res.pts[i]);
      });
      // Busted players may buy a καπέλο while at least two others are still under 100.
      st.busted = P.seats
        .filter(function (s, i) {
          return st.scores[i] < 100 && total(g, s.pid) >= 100;
        })
        .map(function (s) {
          return s.pid;
        });
      st.kkAsk = null;
      var humans = P.seats
        .filter(function (s) {
          return s.human;
        })
        .map(function (s) {
          return s.pid;
        });
      st.busted.forEach(function (pid) {
        if (humans.indexOf(pid) >= 0 || !kkCanBuy(g, pid)) return;
        var n = (g.kk && g.kk.kap[pid]) || 0;
        if (n < 2 || Math.random() < 0.3) kkBuy(g, pid);
      });
      st.kkQueue = st.busted.filter(function (pid) {
        return humans.indexOf(pid) >= 0;
      });
      KK.nextAsk(g, st);
    },
    // Only jokers left and nowhere to put one: the joker rule would leave no legal move, so a joker may be discarded.
    jokersStuck: function (st, seat) {
      var h = st.hands[seat];
      if (!h.every(kkWild)) return false;
      if (!st.melded[seat]) return h.length < 3;
      return !st.melds.some(function (m) {
        return kkAdds(m, h[0]).length;
      });
    },
    nextAsk: function (g, st) {
      st.kkAsk = null;
      while (st.kkQueue && st.kkQueue.length) {
        var pid = st.kkQueue.shift();
        if (kkCanBuy(g, pid)) {
          st.kkAsk = { pid: pid, cost: kkCost(g, pid) };
          return;
        }
      }
    },
    over: function (g, st) {
      return !(st && st.kkAsk) && kkUnder(g).length <= 1;
    },
    matchWinner: function (g) {
      return kkWinner(g);
    },
    view: function (st, P) {
      var my = KK.turn(st) === 0,
        sel = P.ui.sel || [];
      var out = seatChips(
        P,
        function (i) {
          return (
            st.hands[i].length + (st.hands[i].length === 1 ? ' card · ' : ' cards · ') + st.scores[i] + ' pts' + (st.melded[i] ? ' · melded' : '')
          );
        },
        st.next > 0 && !st.end ? st.next : -1
      );
      var kts = st.train && my ? ktStep() : null,
        ktWant = kts && kts.s === 0 ? ktCards(kts) : [];
      var piles = pilesHTML(st, my);
      out += piles;
      if (easyMode() && !P.hide) out += kkTrackHTML(st);
      var glow = easyMode() && my ? kkGlow(st) : {};
      // Melds sit together by player, side by side, wrapping onto more rows as needed.
      var owners = [];
      st.melds.forEach(function (m) {
        if (owners.indexOf(m.owner) < 0) owners.push(m.owner);
      });
      owners.sort(function (a, b) {
        return a - b;
      });
      var meldsHTML =
        '<div class="melds">' +
        (owners.length
          ? owners
              .map(function (o) {
                return (
                  '<div class="kkgroup"><span class="ml">' +
                  esc(o === 0 ? 'You' : st.names[o]) +
                  '</span><div class="kkmelds">' +
                  st.melds
                    .map(function (m, j) {
                      return m.owner !== o
                        ? ''
                        : '<div class="kmeld' + (m.items.length >= 10 ? ' long' : '') + '" data-pa="mtarget" data-i="' +
                            j +
                            '" role="button" aria-label="' +
                            esc(kkDescribe(m)) +
                            '"><span class="mcards">' +
                            m.items.map(kkItemHTML).join('') +
                            '</span></div>';
                    })
                    .join('') +
                  '</div></div>'
                );
              })
              .join('')
          : '<span class="pempty">No melds yet</span>') +
        '</div>';
      if (P.ui.popOpts)
        out +=
          '<div class="kkpop" role="dialog" aria-modal="true" aria-labelledby="kkpop-t"><div class="kkpopbox"><h3 id="kkpop-t">Play the joker as…</h3>' +
          P.ui.popOpts
            .map(function (o, i) {
              return (
                '<button type="button" class="kkopt" data-pa="kkchoice" data-i="' + i + '" aria-label="' + esc(o.label) + '">' +
                '<span class="kkbig">' + o.items.map(kkBigCardHTML).join('') + '</span><span class="kklab">' + esc(o.label) + '</span></button>'
              );
            })
            .join('') +
          '<button type="button" class="btn" data-pa="kkcancel">Cancel</button></div></div>';
      out += handButtons(st.hands[0] || [], {
        can: function () {
          return my && st.phase === 'act';
        },
        picked: function (c) {
          return sel.indexOf(c.id) >= 0;
        },
        mark: function (c) {
          return c.id === st.mustPlay || (ktWant.indexOf(ktCode(c)) >= 0 && st.train);
        },
        glow: function (c) {
          return !!glow[c.id];
        }
      });
      out += btns(
        my && st.phase === 'act'
          ? [
              btn('meld', 'Meld', false, sel.length >= 3 ? '' : ' disabled'),
              btn('discard', 'Discard', true, sel.length === 1 ? '' : ' disabled')
            ]
          : []
      );
      var hp = kkPts(st.hands[0] || []);
      return (
        out +
        note(my && st.mustPlay ? 'Play the outlined joker first.' : '') +
        note('Score ' + st.scores[0] + (easyMode() ? ' · hand ' + hp : '')) +
        meldsHTML
      );
    },
    doneLine: function (st, res, P) {
      return (
        (st.winner < 0
          ? 'Nobody went out.'
          : st.winner === 0
            ? 'You go out!'
            : st.names[st.winner] + ' goes out.') +
        ' You take ' +
        res.pts[0] +
        (res.pts[0] === 1 ? ' point.' : ' points.')
      );
    },
    detail: function (st, res, P) {
      var g = G(),
        out = resTable(
          P,
          P.seats.map(function (s, i) {
            return { name: st.names[i], v: [res.pts[i], total(g, s.pid) + kkMarks(g, s.pid)] };
          }),
          ['This round', 'Total']
        );
      (st.busted || []).forEach(function (pid) {
        if (pid === g.vs.me) return;
        out += note(
          playerName(g, pid) +
            (g.kk && g.kk.kap[pid] && total(g, pid) < 100
              ? ' busts and buys a καπέλο.'
              : ' busts and is out.')
        );
      });
      if (st.kkAsk)
        out +=
          '<p class="note">' +
          (st.kkAsk.pid === g.vs.me && !multiHuman() ? 'You’ve' : esc(playerName(g, st.kkAsk.pid)) + ' has') +
          ' reached ' +
          total(g, st.kkAsk.pid) +
          '. Buy a καπέλο for ' +
          st.kkAsk.cost +
          ' chips to come back in at ' +
          Math.max.apply(
            null,
            kkUnder(g).map(function (p) {
              return total(g, p.id);
            })
          ) +
          '?</p>';
      return out;
    },
    // After the round: answer a καπέλο offer, or let the computers finish once you're out.
    doneButtons: function (st, P) {
      var g = G();
      if (st.kkAsk)
        return [btn('kkyes', 'Buy καπέλο · ' + st.kkAsk.cost + ' chips', true), btn('kkno', 'Bow out')];
      if (
        !PL.over &&
        !PL.seats.some(function (s) {
          return s.human && total(g, s.pid) < 100;
        })
      )
        return [btn('kksim', 'See who wins', true), btn('leave', 'Score sheet')];
      return null;
    },
    // One line for the round log. Cards drawn from the stock stay private, even your own,
    // since in pass-and-play someone else may read the log.
    logLine: function (st, seat, mv, ev) {
      var who = seat === 0 ? 'You' : st.names[seat];
      if (mv.draw === 'stock') return who + (seat === 0 ? ' draw' : ' draws') + ' from the stock.';
      return ev.msg || '';
    },
    idle: function (a, el, st, P) {
      var g = G();
      if (!g || P.phase !== 'done') return false;
      if (a === 'kkyes' && st.kkAsk) {
        kkBuy(g, st.kkAsk.pid);
        P.msg = forNames(
          st.kkAsk.pid === g.vs.me
            ? 'You buy a καπέλο and come back in.'
            : playerName(g, st.kkAsk.pid) + ' buys a καπέλο.'
        );
        KK.nextAsk(g, st);
      } else if (a === 'kkno' && st.kkAsk) {
        P.msg =
          st.kkAsk.pid === g.vs.me ? forNames('You bow out.') : playerName(g, st.kkAsk.pid) + ' bows out.';
        KK.nextAsk(g, st);
      } else if (a === 'kksim') {
        KK.finish(g, P);
      } else return false;
      var over = KK.over(g, st);
      if (over) {
        g.over = true;
        g.endedAt = Date.now();
      }
      P.over = over;
      touch(g.id);
      render();
      return true;
    },
    // You're out: play the computers' remaining rounds straight through.
    finish: function (g, P) {
      for (var guard = 0; guard < 60 && kkUnder(g).length > 1; guard++) {
        var ctx = gmCtx(g);
        KK.prep(ctx, g);
        var st = KK.deal(ctx),
          k = 0;
        st.out0 = false;
        while (KK.turn(st) >= 0 && k++ < 3000) {
          var s = KK.turn(st);
          KK.apply(st, s, KK.ai(st, s, ctx.level));
        }
        KK.record(g, st, KK.score(st), { seats: ctx.seats });
      }
      P.msg = 'The computers play out the rest.';
    },
    nextLabel: 'Next round'
  });


/* ======================================================================
   3. TUTORIAL AND EASY AIDS
   ====================================================================== */

  /* Koum Kan Tutorial: a fixed practice deal against one computer that walks through every rule.
     Cards are named by rank and suit (7H is the 7 of hearts, JK a joker). Each step is one move; a step
     for you explains what to do first, a step for the computer explains what it did. */
  var KT_INTRO = [
    'Koum Kan',
    'Koum Kan (Καπέλα) uses two standard decks with all four jokers: 108 cards. Jokers are wild. Everyone gets 10 cards and one card is turned up to start the discard pile. The aim each round is to go out: meld your cards and throw your last one. Cards left in your hand count against you, and at 100 points you’re out of the game. This practice deal is the same every time.'
  ];
  var KT_STEPS = [
    { s: 0, mv: { draw: 'pile' }, say: ['Your turn: draw', 'Every turn starts with a draw: the top card of the deck, or the top card of the discard pile. The 7♥ on the pile goes with your 5♥ and 6♥, so tap the discard pile to take it.'] },
    { s: 0, mv: { meld: ['5H', '6H', '7H'] }, say: ['Runs', 'A run is 3 or more cards in a row in one suit. Select the 5♥, 6♥ and 7♥, then tap Meld. An ace can go low (A-2-3) or high (Q-K-A), but a run can’t go round the corner.'] },
    { s: 0, mv: { discard: 'QC' }, say: ['Discard', 'Every turn ends with a discard. Throw a high card that doesn’t fit anything: select the Q♣ and tap Discard. On a turn you meld, your score plus what’s left in your hand must stay under 100.'] },
    { s: 1, mv: { draw: 'stock' } },
    { s: 1, mv: { meld: ['8S', '8D', 'JK'] }, after: ['Sets and jokers', 'The computer laid a set: 3 or 4 of a rank, with no suit repeated, so a set of four is closed. A joker must be declared as an exact card; this one is the 8♥. A joker left in your hand when someone goes out costs 25 points.'] },
    { s: 1, mv: { discard: 'JC' } },
    { s: 0, mv: { draw: 'stock' }, say: ['Draw from the deck', 'The J♣ doesn’t help you, so draw from the deck this time: tap the deck.'] },
    { s: 0, mv: { meld: ['KS', 'KD', 'KC'] }, say: ['Make a set', 'You drew the K♣. Select the K♠, K♦ and K♣ and tap Meld: three kings, all in different suits.'] },
    { s: 0, mv: { discard: '9C' }, say: ['Discard again', 'Throw the 9♣. Once you’ve melded, you may also add cards to any meld on the table, yours or anyone else’s.'] },
    { s: 1, mv: { draw: 'stock' } },
    { s: 1, mv: { discard: '5S' } },
    { s: 0, mv: { draw: 'pile' }, say: ['Take what you need', 'The computer threw the 5♠, which goes with your 3♠ and 4♠. Take it from the pile.'] },
    { s: 0, mv: { meld: ['3S', '4S', '5S'] }, say: ['Another run', 'Meld the 3♠, 4♠ and 5♠.'] },
    { s: 0, mv: { discard: '10D' }, say: ['One card left', 'Throw the 10♦. With one card left, you could go out next turn.'] },
    { s: 1, mv: { draw: 'stock' } },
    { s: 1, mv: { discard: '6C' } },
    { s: 0, mv: { draw: 'stock' }, say: ['Draw', 'Draw from the deck.'] },
    { s: 0, mv: { swap: '8H', to: 'set8' }, say: ['Take back a joker', 'You drew the 8♥: exactly the card the computer’s joker stands for. Once you’ve melded you can swap it in and take the joker. Select the 8♥, then tap the computer’s set of 8s.'] },
    { s: 0, mv: { add: 'JK', to: 'runH' }, say: ['Play the joker', 'A joker you take back must be played before you discard. Select it, tap your heart run, then choose where it goes: as the 4♥ or the 8♥.'] },
    { s: 0, mv: { discard: '2D' }, say: ['Go out', 'Throw your last card, the 2♦, and you go out.'] }
  ];
  var KT_END = [
    ['Scoring', 'When someone goes out, everyone else scores the cards left in their hand: 2 to 10 face value, jacks, queens and kings 10, aces 15, jokers 25. Points are bad. The computer is caught holding 57.'],
    ['100 and the καπέλο', 'At 100 or more you’re out. If at least two others are still under 100, you may buy a καπέλο (⊗): your score drops to the highest score still under 100. Everyone puts 1 chip in the pot to play; your first καπέλο costs 2 chips, the next 4, then 8 and so on. The last player under 100 wins the pot.'],
    ['Real games', 'A real game has 2 to 4 players and goes round after round until only one is left under 100; the deal and the play go to the right. From here on you’re playing normal rounds at Easy, with Hint and Undo to help.']
  ];
  function ktCode(c) {
    return c.r === 0 ? 'JK' : ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[c.r] || String(c.r)) + 'SHDC'[c.s];
  }
  function ktCard(code) {
    if (code === 'JK') return mkCard(0, 5);
    var s = 'SHDC'.indexOf(code.slice(-1)),
      r = code.slice(0, -1);
    return mkCard({ A: 1, J: 11, Q: 12, K: 13 }[r] || +r, s);
  }
  // The practice deal: you lead; the computer deals.
  function ktDeal(ctx) {
    var mine = ['5H', '6H', 'KS', 'KD', 'QC', '9C', '3S', '4S', '2D', '10D'].map(ktCard),
      his = ['8S', '8D', 'JK', 'JC', '5S', 'AC', '9D', '2C', '7C', 'QD'].map(ktCard),
      pile = [ktCard('7H')],
      // Drawn in this order: the computer, you, the computer, the computer, you.
      draws = ['4D', 'KC', '10C', '6C', '8H'].map(ktCard),
      used = {};
    mine.concat(his, pile, draws).forEach(function (c) {
      var k = ktCode(c);
      used[k] = (used[k] || 0) + 1;
    });
    var rest = deckOf(range(1, 13), [0, 1, 2, 3], 2).filter(function (c) {
      var k = ktCode(c);
      if (used[k]) {
        used[k]--;
        return false;
      }
      return true;
    });
    for (var j = 0; j < 4 - 1; j++) rest.push(mkCard(0, 5));
    shuffle(rest);
    var stock = rest.concat(draws.slice().reverse());
    return {
      n: 2,
      hands: [KK.sort(mine), KK.sort(his)],
      stock: stock,
      pile: pile,
      melds: [],
      melded: [false, false],
      phase: 'draw',
      next: 0,
      dealer: 1,
      names: names(ctx),
      scores: ctx.scores,
      mustPlay: null,
      did: false,
      snap: null,
      end: false,
      winner: -1,
      level: 'easy',
      out0: false,
      train: true
    };
  }
  function ktStep() {
    return PL && PL.st && PL.st.train && PL.kt ? KT_STEPS[PL.kt.i] || null : null;
  }
  // The meld a step points to.
  function ktMeld(st, to) {
    for (var i = 0; i < st.melds.length; i++) {
      var m = st.melds[i];
      if (to === 'set8' && m.type === 'set' && m.r === 8) return i;
      if (to === 'runH' && m.type === 'run' && m.s === 1) return i;
    }
    return -1;
  }
  // The cards a step asks you to use (outlined in your hand).
  function ktCards(step) {
    if (!step) return [];
    var mv = step.mv;
    return mv.meld || (mv.discard ? [mv.discard] : mv.swap ? [mv.swap] : mv.add ? [mv.add] : []);
  }
  // Turn a step into a real move against the current table.
  function ktMove(st, step) {
    var mv = step.mv,
      h = st.hands[step.s],
      id = function (code) {
        var c = h.filter(function (x) {
          return ktCode(x) === code;
        })[0];
        return c && c.id;
      };
    if (mv.draw) return { draw: mv.draw };
    if (mv.meld) return { meld: mv.meld.map(id), pick: 0 };
    if (mv.discard) return { discard: id(mv.discard) };
    if (mv.swap) return { swap: id(mv.swap), to: ktMeld(st, mv.to) };
    if (mv.add) return { add: id(mv.add), to: ktMeld(st, mv.to), pick: 0 };
    return null;
  }
  // Does your move match the lesson?
  function ktMatches(st, step, mv) {
    var want = ktMove(st, step);
    if (!want || !mv) return false;
    if (want.draw) return mv.draw === want.draw;
    if (want.meld)
      return (
        mv.meld &&
        mv.meld.length === want.meld.length &&
        want.meld.every(function (x) {
          return mv.meld.indexOf(x) >= 0;
        })
      );
    if (want.discard) return mv.discard === want.discard;
    if (want.swap) return mv.swap === want.swap && mv.to === want.to;
    if (want.add) return mv.add === want.add && mv.to === want.to;
    return false;
  }
  function ktSay(t) {
    if (!t) return;
    PL.alert = { title: t[0], text: t[1], button: 'OK' };
  }
  // Before your move: show the lesson for it once.
  function ktBefore() {
    var st = ktStep();
    if (!st || st.s !== 0 || PL.kt.shown === PL.kt.i || PL.alert) return;
    PL.kt.shown = PL.kt.i;
    ktSay(st.say);
  }
  /* Koum Kan, Easy aids: the card tracker, the gold glow and the reason behind a hint. */
  function kkShort(c) {
    return c.r === 0 ? 'Joker' : (RK[c.r] || c.r) + SU[c.s];
  }
  // Cards each other player took from the pile and hasn't played yet; and how many jokers are unseen.
  function kkTrackHTML(st) {
    var seenJ = st.hands[0].filter(kkWild).length + st.pile.filter(kkWild).length;
    st.melds.forEach(function (m) {
      m.items.forEach(function (x) {
        if (kkWild(x.c)) seenJ++;
      });
    });
    var bits = [];
    for (var o = 1; o < st.n; o++) {
      var pk = (st.picked && st.picked[o]) || [],
        held = st.hands[o].filter(function (c) {
          return pk.indexOf(c.id) >= 0;
        });
      if (held.length) bits.push('<span class="kkt"><b>' + esc(st.names[o]) + '</b> took ' + held.map(kkShort).join(' ') + '</span>');
    }
    return (
      '<div class="kktrack" role="note"><span class="kkt"><b>Jokers unseen:</b> ' + Math.max(0, 4 - seenJ) + '</span>' +
      (bits.length ? bits.join('') : '<span class="kkt muted">Nobody is holding a card from the pile</span>') +
      '</div>'
    );
  }
  // On Easy: the card that goes out this turn, and any card that can take back a joker.
  function kkGlow(st) {
    var out = {},
      h = st.hands[0];
    if (KK.turn(st) !== 0 || st.phase !== 'act') return out;
    if (st.melded[0] && h.length >= 2)
      h.forEach(function (c) {
        st.melds.forEach(function (m) {
          var si = kkSwapIdx(m, c);
          if (si < 0) return;
          var nh = h
            .filter(function (x) {
              return x !== c;
            })
            .concat([m.items[si].c]);
          if (kkCanPlaceJoker(st, nh, m.items[si].c)) out[c.id] = 1;
        });
      });
    var w = kkLean(st);
    for (var k = 0; k < 30; k++) {
      var mv = KK.ai(w, 0, 'hard', true);
      if (!mv || mv.discard) break;
      var ev = KK.apply(w, 0, mv);
      if (ev && ev.bad) break;
    }
    if (w.hands[0].length === 1 && !KK.discardProblem(w, 0, w.hands[0][0])) out[w.hands[0][0].id] = 1;
    return out;
  }
  // Why the hint's move is a good one, in a sentence.
  function kkWhy(st, mv) {
    var h = st.hands[0],
      byId = function (id) {
        return h.filter(function (c) {
          return c.id === id;
        })[0];
      };
    if (!mv) return '';
    if (mv.draw) {
      var top = st.pile[st.pile.length - 1];
      if (mv.draw === 'pile') {
        if (kkWild(top)) return 'A joker can stand in for any card, so it’s always worth taking.';
        var m = MELD.best(h.concat([top]), KK_O).melds.filter(function (x) {
          return x.cards.indexOf(top) >= 0;
        })[0];
        if (m)
          return (
            'It makes a meld with your ' +
            m.cards
              .filter(function (c) {
                return c !== top;
              })
              .map(kkShort)
              .join(' ') +
            '.'
          );
        return 'You can add it to a meld on the table.';
      }
      return top ? 'The ' + kkShort(top) + ' on the pile doesn’t fit your hand, so try your luck with the deck.' : 'There’s nothing on the pile.';
    }
    if (mv.meld) {
      var cs = mv.meld.map(byId).filter(Boolean);
      return 'Laying it down takes ' + kkPts(cs) + ' points out of your hand.';
    }
    if (mv.add) {
      var a = byId(mv.add);
      return a ? 'It fits a meld on the table, so that’s ' + kkVal(a) + ' fewer points in your hand.' : '';
    }
    if (mv.swap) return 'That gets you the joker, which can stand in for any card. Play it before you discard.';
    if (mv.discard) {
      var d = byId(mv.discard);
      if (!d) return '';
      if (h.length === 1) return 'It’s your last card: throw it and you go out!';
      var dead = MELD.best(h, KK_O).deadCards;
      if (dead.indexOf(d) >= 0) return 'It doesn’t fit any meld, and at ' + kkVal(d) + ' points it’s one of the costliest to be caught with.';
      return 'It breaks up the least: your other cards are in or close to melds.';
    }
    return '';
  }
  // The parts of a round's state that a play-out needs (no log, no undo snapshot).
  // Used by kkGlow (Easy). Lifted from the Expert's code so the Easy glow works without him.
  function kkLean(st) {
    return cloneState({
      n: st.n,
      hands: st.hands,
      stock: st.stock,
      pile: st.pile,
      melds: st.melds,
      melded: st.melded,
      phase: st.phase,
      next: st.next,
      dealer: st.dealer,
      names: st.names,
      scores: st.scores,
      mustPlay: st.mustPlay,
      did: st.did,
      end: st.end,
      winner: st.winner,
      backs: st.backs,
      picked: st.picked,
      took: st.took,
      tossed: st.tossed,
      passed: st.passed,
      reshuffles: st.reshuffles,
      level: 'hard'
    });
  }


/* ======================================================================
   4. kkMoment
   ====================================================================== */

  // Going out and joker swaps: a burst (st.burst) and a sound (st.sfx) for the host to show and play.
  function kkMoment(st, seat, mv) {
    st.mv = (st.mv || 0) + 1;
    var nm = seat === 0 ? '' : st.names[seat];
    if (mv.swap) {
      st.burst = { k: st.mv, title: 'Joker!', sub: seat === 0 ? 'Yours to play' : nm, mine: seat === 0 };
      st.sfx = { k: st.mv, t: 'xeri' };
      return;
    }
    if (st.end && st.winner === seat) {
      st.tn = (st.tn || 0) + 1;
      st.burst = { k: st.mv, title: 'Out!', sub: seat === 0 ? 'You went out' : nm, mine: seat === 0 };
      st.sfx = { k: st.mv, t: 'xeri' };
      return;
    }
    if (mv.discard) st.tn = (st.tn || 0) + 1;
    st.sfx = { k: st.mv, t: mv.meld || mv.add ? 'sweep' : 'snap' };
  }


/* ======================================================================
   5. GAME DRIVER (generic; Koum Kan hooks kept, Expert hooks removed)
   ====================================================================== */

  function gmCtx(g) {
    var seats = seatsFor(g),
      n = seats.length,
      done = roundsDone(g);
    if (g.vs.d0 == null) g.vs.d0 = rnd(n);
    return {
      n: n,
      dealer: (g.vs.d0 + done) % n,
      level: g.vs.level,
      round: done,
      seats: seats,
      target: g.vs.target,
      opt: g.vs.opt
    };
  }
  function gmStart(g) {
    var M = GMS[PL.kind],
      ctx = gmCtx(g);
    if (M.prep) M.prep(ctx, g);
    PL.ctx = ctx;
    PL.seats = ctx.seats;
    PL.st = M.deal(ctx);
    PL.phase = 'play';
    PL.ui = {};
    PL.res = null;
    PL.over = false;
    PL.st.humans = ctx.seats
      .map(function (s, i) {
        return s.human ? i : -1;
      })
      .filter(function (i) {
        return i >= 0;
      });
    PL.viewer = PL.st.humans.length ? PL.st.humans[0] : 0;
    PL.cover = null;
    PL.undo = [];
    PL.hint = null;
    PL.title = VSK[PL.kind].name + (M.title ? ' · ' + M.title(PL.st, ctx) : '');
    PL.msg = M.intro ? M.intro(PL.st, ctx) : '';
    if (PL.st.train) {
      PL.kt = { i: 0, shown: -1 };
      PL.alert = { title: KT_INTRO[0], text: KT_INTRO[1], button: 'Start' };
    }
    gmNext(900);
  }
  function gmNext(wait) {
    var M = GMS[PL.kind],
      st = PL.st;
    if (M.turn(st) < 0) {
      gmEnd();
      return;
    }
    var t = M.turn(st),
      human = humanSeat(t);
    if (st.train && human) ktBefore();
    if (st.train && !human && PL.alert) {
      PL.held = true;
      PL.busy = false;
      playRender();
      return;
    }
    PL.busy = !human;
    if (human && PL.viewer !== t) {
      if (multiHuman()) PL.cover = t;
      else PL.viewer = t;
    }
    playRender();
    if (!human) {
      var token = st;
      later(
        function () {
          if (PL.st !== token) return;
          var who = M.turn(st);
          if (who < 0 || humanSeat(who)) {
            gmNext();
            return;
          }
          var lv = VSK[PL.kind].team && PL.seats[who].team === 0 ? 'hard' : PL.ctx.level;
          if (PL.kind === 'kumkan') {
            var tk = st.train && ktStep();
            if (tk && tk.s === who) return gmApply(who, ktMove(st, tk));
          }
          gmApply(who, M.ai(st, who, lv));
        },
        wait != null ? wait : PL.pause || M.delay || 750
      );
      PL.pause = 0;
    }
  }
  function refuse(text) {
    if (PL && text) PL.alert = String(text);
  }
  function gmApply(seat, mv) {
    var M = GMS[PL.kind];
    if (mv == null) return;
    var logAt = PL.st.log ? PL.st.log.length : 0;
    var h = humanSeat(seat),
      snap = h && M.undoable && M.undoable(PL.st, mv) ? JSON.stringify(PL.st) : null,
      before = h ? snap || JSON.stringify(PL.st) : null,
      prevMsg = PL.msg;
    var kt = PL.st.train && ktStep();
    if (kt && h && kt.s === seat && !ktMatches(PL.st, kt, mv)) {
      refuse('In this lesson: ' + kt.say[1].split('. ').slice(-1)[0].replace(/\.$/, '') + '.');
      playRender();
      return;
    }
    if (h) clearNewCards(seat);
    var frame = framePush(h);
    var ev = M.apply(PL.st, seat, mv) || {};
    if (PL.kind === 'kumkan' && !ev.bad) kkMoment(PL.st, seat, mv);
    var ktAfter = null;
    if (kt && kt.s === seat && !ev.bad) {
      PL.kt.i++;
      ktAfter = kt.after || null;
    }
    if (h && ev.msg && (ev.bad || JSON.stringify(PL.st) === before)) {
      PL.msg = prevMsg;
      refuse(ev.msg);
      playRender();
      return;
    }
    if (ev.msg != null) PL.msg = ev.msg;
    if (!ev.bad) {
      var line = (M.logLine || defaultLogLine)(PL.st, seat, mv, ev);
      if (frame) frame.cap = forNames(line || PL.msg || '');
      if (line) {
        (PL.st.log = PL.st.log || []).splice(logAt, 0, line);
        // Who made each move, so the Log can show just the last round of turns.
        // (lines the move itself added count as the same player's).
        var who = (PL.st.logWho = (PL.st.logWho || []).slice(0, logAt)),
          mine = humanSeat(seat) ? 1 : 0;
        while (who.length < logAt) who.push(-1);
        while (who.length < PL.st.log.length) who.push(mine);
      }
    }
    PL.pause = ev.pause || 0;
    if (h) {
      PL.ui = {};
      PL.hint = null;
      if (snap) PL.undo.push(snap);
      else PL.undo = [];
    }
    if (M.turn(PL.st) !== seat) PL.undo = [];
    var g = G();
    if (M.live && g) {
      M.live(g, PL.st, PL);
      touch(g.id);
      render();
    }
    // Tutorial: the computer's move is explained before play goes on.
    if (ktAfter && M.turn(PL.st) >= 0) {
      ktSay(ktAfter);
      PL.held = true;
      playRender();
      return;
    }
    // Someone else went out: stop and tell the player this is their last turn.
    if (ev.wentOut && (!h || multiHuman()) && M.turn(PL.st) >= 0) {
      PL.alert = {
        title: 'Last turn',
        text: PL.seats[seat].name + ' went out. ' + (multiHuman() ? 'Everyone else has' : 'You have') + ' one turn left.'
      };
      PL.held = true;
      playRender();
      return;
    }
    gmNext();
  }
  function gmEnd() {
    var M = GMS[PL.kind],
      g = G(),
      st = PL.st;
    var res = M.score(st, PL.ctx);
    g.vs.lastLog = (st.log || []).slice(-400);
    g.vs.lastWho = (st.logWho || []).slice(-400);
    M.record(g, st, res, PL);
    if (g.calc) applyCalc(g);
    var over = M.over ? M.over(g, st) : defaultOver(g);
    if (over) {
      g.over = true;
      g.endedAt = Date.now();
    }
    PL.res = res;
    PL.phase = 'done';
    PL.over = over;
    PL.busy = false;
    if (st.train) {
      PL.ktEnd = KT_END.slice(1);
      ktSay(KT_END[0]);
    }
    touch(g.id);
    render();
    playRender();
  }
  START.gm = function (g) {
    gmStart(g);
  };


/* ======================================================================
   6. HOST WIRING EXCERPTS (reference only)
   ====================================================================== */

/*
  // Score-sheet preset (in PRESETS):
    {
      name: 'Koum Kan',
      need: [2, 4],
      cols: [
        ['Points', 1, '', undefined, 0],
        ['Καπέλο', 1]
      ],
      low: true,
      note: 'Enter the points left in each hand; whoever goes out scores 0. At 100 you’re out, unless at least two others are still under 100 and you buy a καπέλο: your score drops to the highest score still under 100. Each player’s καπέλο costs 2 chips, then 4, then 8. The last player under 100 wins the pot.'
    },

  // Game list entry [name, play kind, card-back / icon symbol]:
    ['Koum Kan', 'kumkan', 'kapelo'],

  // Rules text shown in the app:
    'Koum Kan': [
      '2 to 4 players. Two standard decks with both jokers from each: 108 cards. Jokers are wild.',
      'Deal 10 cards each, dealing to the right, and turn one card face up beside the deck to start the discard pile. Play goes to the right.',
      'Draw one card, from the deck or the top of the discard pile, then meld if you like, then discard. Runs are 3 or more in a row in one suit; an ace can go low (A-2-3) or high (Q-K-A) but a run can’t wrap round or use both. Sets are 3 or 4 of a rank with no suit repeated, so a set of four is closed. A joker must be declared as an exact card: its suit in a set, its place in a run. Once you’ve melded you may add to any meld, yours or anyone else’s, and swap a card for a joker declared as exactly that card; that joker must then be played in a meld before you discard. A joker can only be discarded as your very last card. When you meld or add, your score plus what’s left in your hand after discarding must stay under 100.',
      'Go out by discarding your last card. Everyone else scores the cards left in their hand: 2 to 10 face value, jacks, queens and kings 10, aces 15, jokers 25. Points are bad.',
      'At 100 or more you’re out. If at least two others are still under 100 you may buy a καπέλο (⊗): your score drops to the highest score still under 100. Everyone puts 1 chip in the pot to play; a player’s first καπέλο costs 2 chips, the next 4, then 8 and so on. The last player under 100 wins the pot.'
    ],

  // Play-vs-computer registry (VSK): 2-4 players, 1-3 computers, default 2.
    kumkan: {
      gm: 1,
      name: 'Koum Kan',
      unit: 'round',
      cpus: [1, 3, 2],
      sub: function () {
        return 'Out at 100';
      }
    },

  // Tutorial: one human + one computer.
    // The Koum Kan Tutorial's practice deal is for you and one computer.
    if (ui.vsLevel === 'learn' && k === 'kumkan') {
      nc = 1;
      hn = 1;
      extra = [];
    }

  // Tutorial note (TUTORS):
    kumkan: 'A practice deal against one computer that walks you through every rule, then normal rounds at Easy.',

  // Score-sheet button that buys a καπέλο:
    if (act === 'kkbuy') {
      var kg = cur();
      if (kg && kkCanBuy(kg, b.dataset.id)) {
        kkBuy(kg, b.dataset.id);
        touch(kg.id);
        render();
      }
      return;

  // Stats label for the per-game highlight count, and how it is counted:
      'Koum Kan': 'Καπέλα',
    if (name === 'Koum Kan') n = (g.kk && g.kk.kap[pid]) || 0;

  // Chip settlement (CHIPRULE + net calculation):
    'Koum Kan':
      'Everyone puts 1 chip in the pot; καπέλα cost 2, 4, 8 and so on. The last player under 100 takes the pot.',
      case 'Koum Kan': {
        var d = g.kk || { paid: {} };
        ids.forEach(function (id) {
          net[id] -= 1 + (d.paid[id] || 0);
        });
        if (g.over) net[R[0].p.id] += kkPot(g);
        break;

  // Pass-and-play seat rotation (ROT): which state fields are per-seat arrays / seat indexes.
    kumkan: {
      arr: ['hands', 'names', 'melded', 'scores'],
      idx: ['next', 'dealer', 'winner'],
      owner: ['melds']
    }
*/

/* Hint (Easy): how the Hint button uses kkWhy.
    if (VSK[PL.kind].gm) {
      M = GMS[PL.kind];
      seat = M.turn(PL.st);
      st = JSON.parse(JSON.stringify(PL.st));
      mv = M.ai(st, seat, 'hard');
      if (PL.st.train && ktStep() && ktStep().s === seat) mv = ktMove(PL.st, ktStep());
      hand = (PL.st.hands && PL.st.hands[seat]) || [];
      var ids = [],
        t = describeMove(mv, PL.st, seat, hand, nm, ids);
      if (PL.kind === 'kumkan' && seat === 0 && mv) {
        // Melded into a corner: every card you could throw would leave you at 100 or more.
        if (mv.discard && PL.st.did) {
          var dcard = hand.filter(function (c) {
            return c.id === mv.discard;
          })[0];
          if (dcard && KK.discardProblem(PL.st, 0, dcard))
            return { text: 'Tap Undo to take back this turn’s melds.', ids: [], why: 'Whatever you throw now would leave you at 100 or more, so hold your cards back this turn instead.' };
        }
        var why = kkWhy(PL.st, mv);
        if (why) return { text: t, ids: ids, why: why };
      }
      if (PL.kind === 'xeri4' && seat === 0 && mv && mv.card != null) {
        var c4 = hand.filter(function (x) {
          return x.id === mv.card;
        })[0];
        if (c4) return { text: t, ids: ids, why: xWhy(PL.st, c4) };
      }
      return { text: t, ids: ids };
*/
