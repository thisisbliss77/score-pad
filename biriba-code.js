/* Biriba: code extracted from Score Pad (single-file web app)
   Source: Score Pad build published 8 Dec 2026, 17:43 UTC (live artifact = work/index.html).
   Extracted 9 Dec 2026 for reuse in another project. This is NOT a drop-in, runnable file on its own:
   it is the Biriba game module plus the shared helpers it calls, with the remaining host-app
   functions listed below so they can be re-implemented or stubbed.

   INCLUDED
     - Rules engine (two players): two decks + 4 jokers, 11 cards each plus a biribaki (spare hand) each,
       draw from the stock or take the whole discard pile, runs and sets with at most one wild (jokers and
       2s; aces low or high), biribas (melds of 7+), picking up the biribaki, going out, scoring
       (joker 25, 2 20, ace 15, 8-K 10, 3-7 5; biriba and going-out bonuses).
     - Computer players: BB.ai(st, seat, level) with level 'easy' | 'hard'. Easy takes useful discards only
       half the time, never adds a wild to a long meld, and often throws a random dead card.
     - Play screen: BB.view (piles, both sides' melds, hand, buttons), BB.act (taps), end-of-round screen
       (CN.doneLine / CN.detail), BB.undoable (Easy undo).
     - Generic game driver (gmCtx, gmStart, gmNext, gmApply, gmEnd) for reference.
     - CSS: biriba-code.css (the Biriba tint, the shared card/meld/table rules it uses, theme variables).
     Biriba has no Expert, no Tutorial and no computer remarks.

   EXCLUDED
     - Score Pad's score sheet, stats, storage, menus, animations and other games.

   HOW A GAME MODULE PLUGS IN (GMS.biriba; the generic driver is in section 4)
     deal(ctx) -> st         new round state. ctx = {n, dealer, level, round, seats, target, opt}
     turn(st) -> seat | -1   whose move, -1 when the round is over
     ai(st, seat, level)     computer move, level 'easy' | 'hard'
     apply(st, seat, mv)     makes the move, returns {msg, bad, pause}
     score(st) / record(g, st, res, P)   round result, written to the score sheet g
     view(st, P) -> HTML     seat 0's screen; act(a, el, st, P) handles data-pa taps
     doneLine / detail       end-of-round screen text and table; nextLabel the button
   The host keeps one global PL (the game in play): PL.kind = 'biriba', PL.st (round state), PL.seats,
   PL.ctx, PL.ui (selection), PL.hint, PL.undo, PL.alert, PL.phase.

   HOST FUNCTIONS USED BUT NOT INCLUDED (re-implement or stub)
     State / sheet:  PL, G() current game record, touch(id) save, render() whole app, seatsFor(g) seat list,
                     roundsDone(g), rowFor(g, dealerPid) sheet row for this round, setCell(row, pid, colId, v),
                     colId(g, name), scoreCol(g), applyCalc(g), defaultOver(g), VSK (game registry)
     Screen:         playRender() play screen, later(fn, ms) timer tied to PL, framePush(mine) move-replay frames,
                     defaultLogLine, forNames(text), START (screen start registry)
     Seats:          humanSeat(s), multiHuman() pass-and-play
     Hand display:   orderFor(cards) drag-to-reorder order (stub: return cards),
                     isNewCard(c) highlight just-drawn cards (stub: return false),
                     clearNewCards(seat) (stub: no-op)
     Hint:           describeMove(...) plain-English move text; the Easy Hint asks M.ai(st, seat, 'hard')

   SECTIONS
     1. Shared helpers (cards, deck, drawing, buttons, piles, generic meld library MELD)
     2. Biriba engine, computer players, screen and the GMS.biriba module
     3. (none: no Tutorial, Expert or remarks for this game)
     4. Game driver (generic)
     5. Host wiring excerpts (config entries) — in a comment, reference only
*/


/* ======================================================================
   1. SHARED HELPERS (verbatim from Score Pad, used by Biriba and other games)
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
  function pick(a) {
    return a[rnd(a.length)];
  }
  function refuse(text) {
    if (PL && text) PL.alert = String(text);
  }
  RK[14] = 'A';
  RN[14] = 'ace';
  SU[4] = '\u2605';
  SN[4] = 'stars';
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
  function names(ctx) {
    return ctx.seats.map(function (s, i) {
      return s.name === 'Left' || s.name === 'Right' ? s.name + ' opponent' : s.name;
    });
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
  function meldRow(cards, attrs, label) {
    return (
      '<div class="meld"' +
      (attrs || '') +
      '>' +
      (label ? '<span class="ml">' + esc(label) + '</span>' : '') +
      '<span class="mcards">' +
      cards
        .map(function (c) {
          return showCard(c);
        })
        .join('') +
      '</span></div>'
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
  function twoDecksJokers() {
    var d = deckOf(range(1, 13), [0, 1, 2, 3], 2);
    for (var i = 0; i < 4; i++) d.push(mkCard(0, 5));
    return shuffle(d);
  }
  function isWild(c) {
    return c.r === 0 || c.r === 2;
  }
  function ownMelds(st, seat, P, label) {
    return st.melds[seat].length
      ? st.melds[seat]
          .map(function (m, j) {
            return meldRow(
              m.cards,
              seat === 0 ? ' data-pa="mtarget" data-i="' + j + '" role="button"' : '',
              (label ? label(m) : '') + (m.cards.length >= 7 ? ' ★' : '')
            );
          })
          .join('')
      : '<span class="pempty">' + (seat === 0 ? 'You have no melds' : 'No melds') + '</span>';
  }

/* ======================================================================
   2. BIRIBA ENGINE, COMPUTER PLAYERS, SCREEN AND THE GMS.biriba MODULE
   ====================================================================== */

  // Biriba reuses three of Canasta's methods (GMS.canasta = CN): writing the round to the sheet and the
  // end-of-round text and table. Only those three are copied here.
  var CN = {
    record: function (g, st, res, P) {
      var r = rowFor(g, P.seats[st.dealer].pid);
      [g.vs.me, g.vs.cpu].forEach(function (pid, i) {
        setCell(r, pid, colId(g, 'Bonuses'), res[i].bon);
        setCell(r, pid, colId(g, 'Card points'), res[i].cp);
      });
    },
    doneLine: function (st, res) {
      return (
        (st.outBy === 0
          ? 'You went out. '
          : st.outBy === 1
            ? 'The computer went out. '
            : 'The stock ran out. ') +
        'You score ' +
        (res[0].bon + res[0].cp) +
        '.'
      );
    },
    detail: function (st, res, P) {
      return resTable(
        P,
        res.map(function (x, i) {
          return { name: st.names[i], v: [x.bon, x.cp, x.bon + x.cp] };
        }),
        ['Bonuses', 'Cards', 'Total']
      );
    },
    nextLabel: 'Next hand'
  };
  /* Biriba, two players: runs and sets, one wild per meld, and a spare hand (biribaki) each. */
  var BB_V = function (c) {
    return c.r === 0 ? 25 : c.r === 2 ? 20 : c.r === 1 ? 15 : c.r >= 8 ? 10 : 5;
  };
  var BB_O = {
    wild: isWild,
    maxWild: 1,
    aceBoth: true,
    minRun: 3,
    minSet: 3,
    val: function (c) {
      return BB_V(c);
    }
  };
  function bbKind(cards) {
    if (MELD.isRun(cards, BB_O)) return 'run';
    if (MELD.isSet(cards, BB_O)) return 'set';
    return null;
  }
  var BB = (GMS.biriba = {
    deal: function (ctx) {
      var d = twoDecksJokers();
      var st = {
        n: 2,
        hands: [d.splice(0, 11), d.splice(0, 11)],
        spare: [d.splice(0, 11), d.splice(0, 11)],
        tookSpare: [false, false],
        stock: d.slice(0, -1),
        pile: [d[d.length - 1]],
        melds: [[], []],
        phase: 'draw',
        next: (ctx.dealer + 1) % 2,
        dealer: ctx.dealer,
        names: names(ctx),
        end: false,
        outBy: -1
      };
      st.hands.forEach(BB.sort);
      return st;
    },
    sort: function (h) {
      return h.sort(function (a, b) {
        return (isWild(a) ? 9 : a.s) - (isWild(b) ? 9 : b.s) || a.r - b.r;
      });
    },
    turn: function (st) {
      return st.end ? -1 : st.next;
    },
    biribas: function (st, seat) {
      return st.melds[seat].filter(function (m) {
        return m.cards.length >= 7;
      }).length;
    },
    // Running out: pick up the biribaki if one is left, otherwise go out (needs a biriba).
    empty: function (st, seat) {
      if (st.hands[seat].length) return '';
      if (!st.tookSpare[seat] && st.spare.length) {
        st.hands[seat] = BB.sort(st.spare.shift());
        st.tookSpare[seat] = true;
        return ' ' + (seat === 0 ? 'You pick up' : st.names[seat] + ' picks up') + ' the biribaki.';
      }
      st.end = true;
      st.outBy = seat;
      return ' ' + (seat === 0 ? 'You go out!' : st.names[seat] + ' goes out!');
    },
    leaveOK: function (st, seat, n) {
      return n > 0 || (!st.tookSpare[seat] && st.spare.length) || BB.biribas(st, seat) > 0;
    },
    addOK: function (m, cards) {
      return bbKind(m.cards.concat(cards)) === m.type;
    },
    ai: function (st, seat, level) {
      var h = st.hands[seat],
        top = st.pile[st.pile.length - 1];
      if (st.phase === 'draw') {
        var useful =
          top &&
          (st.melds[seat].some(function (m) {
            return BB.addOK(m, [top]);
          }) ||
            MELD.best(h.concat([top]), BB_O).melds.some(function (m) {
              return m.cards.indexOf(top) >= 0;
            }));
        return useful && (level !== 'easy' || Math.random() < 0.5)
          ? { take: 1 }
          : st.stock.length
            ? { draw: 1 }
            : { take: 1 };
      }
      for (var j = 0; j < st.melds[seat].length; j++)
        for (var i = 0; i < h.length; i++)
          if (!isWild(h[i]) && BB.addOK(st.melds[seat][j], [h[i]]) && BB.leaveOK(st, seat, h.length - 1))
            return { add: [h[i].id], to: j };
      var r = MELD.best(h, BB_O);
      for (var k = 0; k < r.melds.length; k++) {
        var cards = r.melds[k].cards,
          w = cards.filter(isWild);
        if (w.length > 1)
          cards = cards.filter(function (c) {
            return !isWild(c) || c === w[0];
          });
        if (bbKind(cards) && BB.leaveOK(st, seat, h.length - cards.length))
          return {
            meld: cards.map(function (c) {
              return c.id;
            })
          };
      }
      for (j = 0; j < st.melds[seat].length; j++) {
        var m = st.melds[seat][j],
          wc = h.filter(isWild)[0];
        if (
          wc &&
          m.cards.length >= 6 &&
          !m.cards.some(isWild) &&
          BB.addOK(m, [wc]) &&
          BB.leaveOK(st, seat, h.length - 1) &&
          level !== 'easy'
        )
          return { add: [wc.id], to: j };
      }
      if (!h.length) return { done: 1 };
      var dead = r.deadCards.filter(function (c) {
        return !isWild(c);
      });
      if (!dead.length) dead = h.slice();
      dead.sort(function (a, b) {
        return BB_V(a) - BB_V(b);
      });
      return { discard: (level === 'easy' && Math.random() < 0.45 ? pick(dead) : dead[0]).id };
    },
    act: function (a, el, st, P) {
      if (st.phase === 'draw') {
        if (a === 'stock') return { draw: 1 };
        if (a === 'pile' && st.pile.length) return { take: 1 };
        return null;
      }
      if (a === 'card') return selToggle(P, el.dataset.id);
      var sel = selCards(P, st.hands[0]),
        left = st.hands[0].length - sel.length;
      var block = function () {
        refuse('You can’t go out yet: you need the biribaki taken and at least one biriba.');
        return true;
      };
      if (a === 'meld') {
        if (!bbKind(sel)) {
          refuse('That isn’t a run or a set (at most one wild card).');
          return true;
        }
        if (!BB.leaveOK(st, 0, left)) return block();
        return {
          meld: sel.map(function (c) {
            return c.id;
          })
        };
      }
      if (a === 'mtarget') {
        var m = st.melds[0][+el.dataset.i];
        if (!sel.length || !BB.addOK(m, sel)) {
          refuse('Those cards don’t extend that meld.');
          return true;
        }
        if (!BB.leaveOK(st, 0, left)) return block();
        return {
          add: sel.map(function (c) {
            return c.id;
          }),
          to: +el.dataset.i
        };
      }
      if (a === 'discard') {
        if (sel.length !== 1) return null;
        if (!BB.leaveOK(st, 0, left)) return block();
        return { discard: sel[0].id };
      }
    },
    apply: function (st, seat, mv) {
      var h = st.hands[seat],
        who = seat === 0 ? 'You' : st.names[seat];
      if (mv.draw) {
        if (!st.stock.length) {
          st.end = true;
          return { msg: 'The stock is empty.' };
        }
        var c = st.stock.pop();
        h.push(c);
        BB.sort(h);
        st.phase = 'act';
        return { msg: seat === 0 ? 'You draw the ' + nameOf(c) + '.' : who + ' draws.' };
      }
      if (mv.take) {
        var n = st.pile.length;
        h.push.apply(h, st.pile);
        st.pile = [];
        BB.sort(h);
        st.phase = 'act';
        return {
          msg:
            who +
            (seat === 0 ? ' take the pile (' : ' takes the pile (') +
            n +
            (n === 1 ? ' card).' : ' cards).')
        };
      }
      if (mv.meld) {
        var cards = takeIds(h, mv.meld);
        st.melds[seat].push({ type: bbKind(cards), cards: BB.order(cards) });
        return {
          msg:
            who +
            (seat === 0 ? ' meld ' : ' melds ') +
            cards.map(nameOf).join(', ') +
            '.' +
            BB.empty(st, seat),
          pause: 700
        };
      }
      if (mv.add) {
        var m = st.melds[seat][mv.to],
          add = takeIds(h, mv.add);
        m.cards = BB.order(m.cards.concat(add));
        return {
          msg:
            who +
            (seat === 0 ? ' add ' : ' adds ') +
            add.map(nameOf).join(', ') +
            (m.cards.length === 7 ? ' — a biriba!' : '.') +
            BB.empty(st, seat),
          pause: 700
        };
      }
      if (mv.done) {
        BB.empty(st, seat);
        if (!st.end) st.phase = 'act';
        return {};
      }
      if (mv.discard) {
        var d = takeIds(h, [mv.discard])[0];
        st.pile.push(d);
        var msg =
          who + (seat === 0 ? ' discard the ' : ' discards the ') + nameOf(d) + '.' + BB.empty(st, seat);
        if (!st.end && !st.stock.length) {
          st.end = true;
          msg += ' The stock is empty.';
        }
        if (!st.end) {
          st.phase = 'draw';
          st.next = 1 - seat;
        }
        return { msg: msg, pause: 700 };
      }
    },
    order: function (cards) {
      var nat = cards
        .filter(function (c) {
          return !isWild(c);
        })
        .sort(function (a, b) {
          return a.r - b.r;
        });
      return nat.concat(cards.filter(isWild));
    },
    score: function (st) {
      return [0, 1].map(function (i) {
        var bon =
          sum(st.melds[i], function (m) {
            return m.cards.length >= 7 ? (m.cards.some(isWild) ? 100 : 200) : 0;
          }) + (st.outBy === i ? 100 : 0);
        var cp =
          sum(st.melds[i], function (m) {
            return sum(m.cards, BB_V);
          }) - sum(st.hands[i], BB_V);
        return { bon: bon, cp: cp };
      });
    },
    record: CN.record,
    view: function (st, P) {
      var my = BB.turn(st) === 0,
        sel = P.ui.sel || [];
      var out = seatChips(
        P,
        function (i) {
          return (
            st.hands[i].length +
            ' cards · ' +
            BB.biribas(st, i) +
            ' biribas' +
            (st.tookSpare[i] ? ' · has biribaki' : '')
          );
        },
        st.next === 1 ? 1 : -1
      );
      out += pilesHTML(st, my, { pileNote: st.pile.length + ' in pile' });
      out += handButtons(st.hands[0], {
        can: function () {
          return my && st.phase === 'act';
        },
        picked: function (c) {
          return sel.indexOf(c.id) >= 0;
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
      out += note('');
      out +=
        '<p class="tinfo">Your melds' +
        (st.tookSpare[0] ? ' · biribaki taken' : '') +
        '</p><div class="melds">' +
        ownMelds(st, 0, P) +
        '</div>';
      return out + '<p class="tinfo">Computer’s melds</p><div class="melds">' + ownMelds(st, 1, P) + '</div>';
    },
    doneLine: CN.doneLine,
    detail: CN.detail,
    nextLabel: 'Next hand'
  });
  // Easy undo: which of your moves can be taken back (melds and adds that leave you cards).
  BB.undoable = function (st, mv) {
    return !!((mv.meld || mv.add) && st.hands[st.next].length > (mv.meld ? mv.meld.length : mv.add.length));
  };

/* ======================================================================
   4. GAME DRIVER (generic; game-specific Tutorial and Expert hooks removed)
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
          gmApply(who, M.ai(st, who, lv));
        },
        wait != null ? wait : PL.pause || M.delay || 750
      );
      PL.pause = 0;
    }
  }
  function gmApply(seat, mv) {
    var M = GMS[PL.kind];
    if (mv == null) return;
    var logAt = PL.st.log ? PL.st.log.length : 0;
    var h = humanSeat(seat),
      snap = h && M.undoable && M.undoable(PL.st, mv) ? JSON.stringify(PL.st) : null,
      before = h ? snap || JSON.stringify(PL.st) : null,
      prevMsg = PL.msg;
    if (h) clearNewCards(seat);
    var frame = framePush(h);
    var ev = M.apply(PL.st, seat, mv) || {};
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
    touch(g.id);
    render();
    playRender();
  }
  START.gm = function (g) {
    gmStart(g);
  };


/* ======================================================================
   5. HOST WIRING EXCERPTS (reference only)
   ====================================================================== */

/*
  // Score-sheet preset (PRESETS) (index.html lines 6868-6879):
    {
      name: 'Biriba',
      need: [2, 3],
      unit: ['team', 'teams'],
      cols: [
        ['Bonuses', 1],
        ['Card points', 1]
      ],
      note:
        'Bonuses for biribas and going out, plus melded card points, minus cards left in hand. Usually played to 5,000.' +
        TEAM
    },
  // Rules text (RULES) (index.html lines 7205-7211):
    Biriba: [
      '4 players in two partnerships (2 to 6 can play). Two 52-card decks plus 4 jokers (108 cards). Jokers and 2s are wild.',
      'Deal 11 cards each. Set aside two more face-down packets of 11, the biribakia. Turn one card up to start the discard pile. In the full rules its suit becomes the bonus suit (kozi).',
      'Draw from the stock or take the whole discard pile, meld, then discard. Melds are runs of 3 or more in one suit or sets of 3 or more of a rank, with at most one wild card each (many groups allow runs only). A meld of 7 or more is a biriba. Once your team has a biriba, the first of you to run out of cards picks up a biribaki. After that, a player goes out by discarding their last card.',
      'Cards: joker 20, ace 15, 2s and 8 up to king 10, 3 to 7 are 5. Melded cards count for you and cards in hand against you. A biriba is 200 clean or 100 with a wild card, doubled in the bonus suit. A biriba of equal cards is 300 or 150. Going out 100. Not taking your biribaki costs 100.',
      'Play to an agreed target, usually 5,000 (shorter games use 2,000 to 3,500). A team must pass the target to win.'
    ],
  // Game list entry [name, play kind, card-back / icon symbol] (index.html lines 7026-7026):
    ['Biriba', 'biriba', 'meander'],
  // Play-vs-computer registry (VSK) (index.html lines 10012-10012):
    biriba: { gm: 1, name: 'Biriba', targets: [3000, 5000], def: 3000, unit: 'hand' },
  // Beta list (BETA) (index.html lines 10231-10231):
  var BETA = { farkle: 1, hearts: 1, spades: 1, euchre: 1, pinochle: 1, ohhell: 1, wizard: 1, gin: 1, rummy500: 1, canasta: 1, biriba: 1, cribbage: 1, phase10: 1, uno: 1, golf: 1, fivecrowns: 1, mextrain: 1, yahtzee: 1, lostcities: 1, diloti: 1 };
  // Greek computer names (index.html lines 15013-15018):
    var set =
      ['xeri', 'xeri4', 'tavli', 'diloti', 'kumkan', 'biriba'].indexOf(kind) >= 0
        ? 'greek'
        : CPU_NAMES[kind]
          ? kind
          : 'other';
*/
