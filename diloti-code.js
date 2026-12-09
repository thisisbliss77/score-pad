/* Diloti: code extracted from Score Pad (single-file web app)
   Source: Score Pad build published 8 Dec 2026, 17:43 UTC (live artifact = work/index.html).
   Extracted 9 Dec 2026 for reuse in another project. This is NOT a drop-in, runnable file on its own:
   it is the Diloti game module plus the shared helpers it calls, with the remaining host-app
   functions listed below so they can be re-implemented or stubbed.

   INCLUDED
     - Rules engine (two players): 52 cards, 4 on the table, 6 each, re-dealt until the deck is used;
       captures by equal value or by number cards that add up (face cards capture only a matching face
       card), declared builds you must hold the total for, laying a card, xeri for clearing the table,
       last capture takes the rest, scoring (most cards 4, aces 1, 10 of diamonds 2, 2 of clubs 1, xeri 10).
     - Computer players: DL.ai(st, seat, level) with level 'easy' | 'hard'. Easy adds randomness to its
       choice and never builds.
     - Play screen: DL.view (table, builds, captured piles, hand, buttons), DL.act (taps), end-of-round
       screen (doneLine / detail, takenPilesHTML).
     - Generic game driver (gmCtx, gmStart, gmNext, gmApply, gmEnd) for reference.
     - CSS: diloti-code.css (the Diloti tint, the shared card/table rules it uses, theme variables).
     Diloti has no Expert, no Tutorial and no computer remarks.

   EXCLUDED
     - Score Pad's score sheet, stats, storage, menus, animations and other games.

   HOW A GAME MODULE PLUGS IN (GMS.diloti; the generic driver is in section 4)
     deal(ctx) -> st         new round state. ctx = {n, dealer, level, round, seats, target, opt}
     turn(st) -> seat | -1   whose move, -1 when the round is over
     ai(st, seat, level)     computer move, level 'easy' | 'hard'
     apply(st, seat, mv)     makes the move, returns {msg, bad, pause}
     score(st) / record(g, st, res, P)   round result, written to the score sheet g
     view(st, P) -> HTML     seat 0's screen; act(a, el, st, P) handles data-pa taps
     doneLine / detail       end-of-round screen text and table; nextLabel the button
   The host keeps one global PL (the game in play): PL.kind = 'diloti', PL.st (round state), PL.seats,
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
     1. Shared helpers (cards, deck, drawing, buttons, piles)
     2. Diloti engine, computer players, screen and the GMS.diloti module
     3. (none: no Tutorial, Expert or remarks for this game)
     4. Game driver (generic)
     5. Host wiring excerpts (config entries) — in a comment, reference only
*/


/* ======================================================================
   1. SHARED HELPERS (verbatim from Score Pad, used by Diloti and other games)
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
  function takenPilesHTML(caps, names, special, val) {
    var sorted = function (a) {
      return a.slice().sort(function (x, y) {
        return x.s - y.s || x.r - y.r;
      });
    };
    return (
      '<details class="takenall"><summary>Show the piles you both took</summary>' +
      '<p class="tkkey">' +
      (val ? '<span class="tkpt">1</span> card points' : '') +
      (special ? (val ? ' · ' : '') + '<span class="tkx"></span> made a xeri' : '') +
      '</p>' +
      caps
        .map(function (cs, i) {
          return (
            '<div class="tkp"><span class="ml">' + esc(names[i]) + ' · ' + cs.length + (cs.length === 1 ? ' card' : ' cards') +
            '</span><span class="tkcards">' +
            sorted(cs)
              .map(function (c) {
                var pts = val ? val(c) : 0,
                  x = special && special(i, c);
                return (
                  '<span class="card' + (c.s === 1 || c.s === 2 ? ' red' : '') + (x ? ' xeri' : '') +
                  '" role="img" aria-label="' + esc(cardName(c) + (pts ? ', ' + pts + (pts === 1 ? ' point' : ' points') : '') + (x ? ', made a xeri' : '')) + '">' +
                  cardFace(c) + (pts ? '<b class="tkpt">' + pts + '</b>' : '') + '</span>'
                );
              })
              .join('') +
            '</span></div>'
          );
        })
        .join('') +
      '</details>'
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
  function sortHand(h, order) {
    return h.sort(
      order ||
        function (a, b) {
          return a.s - b.s || a.r - b.r;
        }
    );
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
  function easyMode() {
    var g = G();
    return !!(g && g.vs && g.vs.level === 'easy');
  }
  function names(ctx) {
    return ctx.seats.map(function (s, i) {
      return s.name === 'Left' || s.name === 'Right' ? s.name + ' opponent' : s.name;
    });
  }

/* ======================================================================
   2. DILOTI ENGINE, COMPUTER PLAYERS, SCREEN AND THE GMS.diloti MODULE
   ====================================================================== */

  /* ---------- Diloti ---------- */
  // Table items are single cards, or builds: {build: true, v, cards, owner, id}.
  function dlVal(c) {
    return (c.r === 1 ? 1 : 0) + (c.r === 10 && c.s === 2 ? 2 : 0) + (c.r === 2 && c.s === 3 ? 1 : 0);
  }
  function dlNum(c) {
    return !c.build && c.r <= 10;
  }
  function dlItemVal(x) {
    return x.build ? sum(x.cards, dlVal) : dlVal(x);
  }
  function dlCount(items) {
    return sum(items, function (x) {
      return x.build ? x.cards.length : 1;
    });
  }
  // What a played card takes: builds of its value, cards of its rank, and (for ace to 10) groups of single cards adding up to it.
  function dlCapture(table, c) {
    if (c.r > 10)
      return table.filter(function (x) {
        return !x.build && x.r === c.r;
      });
    var builds = table.filter(function (x) {
      return x.build && x.v === c.r;
    });
    var nums = table.filter(dlNum),
      n = nums.length,
      groups = [];
    for (var m = 1; m < 1 << n; m++) {
      var s = 0;
      for (var i = 0; i < n; i++) if (m & (1 << i)) s += nums[i].r;
      if (s === c.r) groups.push(m);
    }
    var best = 0,
      bestCount = 0;
    (function go(used, k, count) {
      if (count > bestCount) {
        bestCount = count;
        best = used;
      }
      for (var j = k; j < groups.length; j++)
        if (!(groups[j] & used)) {
          var g = groups[j],
            cnt = 0;
          for (var b = 0; b < n; b++) if (g & (1 << b)) cnt++;
          go(used | g, j + 1, count + cnt);
        }
    })(0, 0, 0);
    return builds.concat(
      nums.filter(function (o, i) {
        return best & (1 << i);
      })
    );
  }
  // A build is legal when the card plus the chosen single cards add up to a value (up to 10) you hold another card of.
  function dlBuildVal(st, seat, c, items) {
    if (
      !c ||
      c.r > 10 ||
      !items.length ||
      items.some(function (x) {
        return !dlNum(x);
      })
    )
      return 0;
    var v =
      c.r +
      sum(items, function (x) {
        return x.r;
      });
    if (v > 10) return 0;
    return st.hands[seat].some(function (h) {
      return h !== c && h.r === v;
    })
      ? v
      : 0;
  }
  var DL = (GMS.diloti = {
    deal: function (ctx) {
      var d = deckOf(range(1, 13), [0, 1, 2, 3]),
        st = {
          n: 2,
          deck: d,
          hands: [[], []],
          table: d.splice(0, 4),
          caps: [[], []],
          xeri: [0, 0],
          last: -1,
          next: (ctx.dealer + 1) % 2,
          dealer: ctx.dealer,
          names: names(ctx),
          end: false
        };
      DL.dealHands(st);
      return st;
    },
    dealHands: function (st) {
      for (var i = 0; i < 6; i++) {
        st.hands[0].push(st.deck.pop());
        st.hands[1].push(st.deck.pop());
      }
      st.hands.forEach(function (h) {
        sortHand(h, function (a, b) {
          return a.r - b.r || a.s - b.s;
        });
      });
    },
    turn: function (st) {
      return st.end ? -1 : st.next;
    },
    ownsBuild: function (st, seat) {
      return st.table.some(function (x) {
        return x.build && x.owner === seat;
      });
    },
    // With a build of your own on the table you can’t just lay a card down, unless every card would.
    mayTrail: function (st, seat) {
      return (
        !DL.ownsBuild(st, seat) ||
        !st.hands[seat].some(function (c) {
          return dlCapture(st.table, c).length;
        })
      );
    },
    builds: function (st, seat) {
      var out = [],
        singles = st.table.filter(dlNum),
        n = singles.length;
      st.hands[seat].forEach(function (c) {
        if (c.r > 10) return;
        for (var m = 1; m < 1 << n; m++) {
          var items = singles.filter(function (_, i) {
              return m & (1 << i);
            }),
            v = dlBuildVal(st, seat, c, items);
          if (v) out.push({ c: c, items: items, v: v });
        }
      });
      return out;
    },
    ai: function (st, seat, level) {
      var h = st.hands[seat],
        best = null,
        trail = DL.mayTrail(st, seat);
      h.forEach(function (c) {
        var cap = dlCapture(st.table, c),
          v;
        if (cap.length)
          v =
            sum(cap, dlItemVal) +
            dlVal(c) +
            (dlCount(cap) + 1) * 0.2 +
            (cap.length === st.table.length ? 10 : 0);
        else if (!trail) return;
        else v = -(dlVal(c) + (st.table.length === 0 ? 3 : 0)) - (dlNum(c) ? 0.05 * (11 - c.r) : 0.3);
        if (level === 'easy') v += Math.random() * 3;
        if (!best || v > best.v) best = { v: v, mv: { play: c.id } };
      });
      if (level !== 'easy')
        DL.builds(st, seat).forEach(function (b) {
          var keeper = h.filter(function (x) {
            return x !== b.c && x.r === b.v;
          })[0];
          var v =
            (sum(b.items, dlVal) + dlVal(b.c) + dlVal(keeper) + (b.items.length + 2) * 0.2) * 0.65 - 0.3;
          if (!best || v > best.v)
            best = {
              v: v,
              mv: {
                build: b.c.id,
                items: b.items.map(function (x) {
                  return x.id;
                })
              }
            };
        });
      return best ? best.mv : { play: h[0].id };
    },
    act: function (a, el, st, P) {
      var ui = P.ui,
        c = st.hands[0].filter(function (x) {
          return x.id === ui.card;
        })[0];
      if (a === 'card') {
        ui.card = ui.card === el.dataset.id ? null : el.dataset.id;
        ui.tsel = [];
        return true;
      }
      if (a === 'tcard' && c) {
        var t = (ui.tsel = ui.tsel || []),
          i = t.indexOf(el.dataset.id);
        if (i >= 0) t.splice(i, 1);
        else t.push(el.dataset.id);
        return true;
      }
      if (a === 'dplay' && c) {
        if (!dlCapture(st.table, c).length && !DL.mayTrail(st, 0)) {
          refuse('You have a build on the table: capture it or play a card that takes something.');
          return true;
        }
        return { play: c.id };
      }
      if (a === 'dbuild' && c) {
        var items = st.table.filter(function (x) {
          return (ui.tsel || []).indexOf(x.id) >= 0;
        });
        if (!dlBuildVal(st, 0, c, items)) {
          P.msg =
            'Pick table cards that add up, with your card, to a value you hold another card of (10 at most).';
          return true;
        }
        return {
          build: c.id,
          items: items.map(function (x) {
            return x.id;
          })
        };
      }
    },
    apply: function (st, seat, mv) {
      var who = seat === 0 ? 'You' : st.names[seat],
        m;
      if (mv.build) {
        var c = takeIds(st.hands[seat], [mv.build])[0],
          items = st.table.filter(function (x) {
            return mv.items.indexOf(x.id) >= 0;
          });
        var v =
          c.r +
          sum(items, function (x) {
            return x.r;
          });
        st.table = st.table.filter(function (x) {
          return items.indexOf(x) < 0;
        });
        st.table.push({ build: true, v: v, cards: items.concat([c]), owner: seat, id: 'b' + ++CID });
        m = who + (seat === 0 ? ' build ' : ' builds ') + v + ' with the ' + nameOf(c) + '.';
      } else {
        var card = takeIds(st.hands[seat], [mv.play])[0],
          cap = dlCapture(st.table, card);
        if (cap.length) {
          var clear = cap.length === st.table.length,
            taken = [];
          cap.forEach(function (x) {
            taken = taken.concat(x.build ? x.cards : [x]);
          });
          st.table = st.table.filter(function (x) {
            return cap.indexOf(x) < 0;
          });
          st.caps[seat] = st.caps[seat].concat(taken, [card]);
          st.last = seat;
          if (clear) st.xeri[seat]++;
          m =
            who +
            (seat === 0 ? ' take ' : ' takes ') +
            taken.length +
            (taken.length === 1 ? ' card' : ' cards') +
            ' with the ' +
            nameOf(card) +
            '.' +
            (clear ? ' Xeri! +10.' : '');
        } else {
          st.table.push(card);
          m = seat === 0 ? '' : who + ' plays the ' + nameOf(card) + '.';
        }
      }
      st.next = 1 - seat;
      if (!st.hands[0].length && !st.hands[1].length) {
        if (st.deck.length) {
          DL.dealHands(st);
          m += ' New hands.';
        } else {
          if (st.table.length) {
            var to = st.last >= 0 ? st.last : st.dealer,
              rest = [];
            st.table.forEach(function (x) {
              rest = rest.concat(x.build ? x.cards : [x]);
            });
            st.caps[to] = st.caps[to].concat(rest);
            m += (rest.length === 1 ? ' The last card goes to ' : ' The last ' + rest.length + ' go to ') + (to === 0 ? 'you' : 'the computer') + '.';
            st.table = [];
          }
          st.end = true;
        }
      }
      return { msg: m, pause: 1100 };
    },
    score: function (st) {
      var n = [st.caps[0].length, st.caps[1].length];
      return [0, 1].map(function (i) {
        var most = n[i] > n[1 - i] ? 4 : 0,
          pts = sum(st.caps[i], dlVal);
        return {
          cards: n[i],
          most: most,
          pts: pts,
          xeri: st.xeri[i] * 10,
          total: most + pts + st.xeri[i] * 10
        };
      });
    },
    record: function (g, st, res, P) {
      var r = rowFor(g, P.seats[st.dealer].pid),
        cid = scoreCol(g).id;
      setCell(r, g.vs.me, cid, res[0].total);
      setCell(r, g.vs.cpu, cid, res[1].total);
      var xc = g.columns.filter(function (c) {
        return c.name === 'Xeris';
      })[0];
      if (xc) {
        setCell(r, g.vs.me, xc.id, st.xeri[0]);
        setCell(r, g.vs.cpu, xc.id, st.xeri[1]);
      }
    },
    view: function (st, P) {
      var my = DL.turn(st) === 0,
        ui = P.ui,
        c =
          my &&
          st.hands[0].filter(function (x) {
            return x.id === ui.card;
          })[0],
        tsel = ui.tsel || [];
      var out = seatChips(
        P,
        function (i) {
          return (
            st.hands[i].length +
            ' in hand · ' +
            st.caps[i].length +
            ' taken' +
            (st.xeri[i] ? ' · ' + st.xeri[i] + ' xeri' : '')
          );
        },
        st.next === 1 && !st.end ? 1 : -1
      );
      var mine =
        '<div class="seatrow"><div class="seat' + (my ? ' on' : '') + '"><span class="sn">You</span><span class="si">' +
        st.hands[0].length + ' in hand · ' + st.caps[0].length + ' taken' + (st.xeri[0] ? ' · ' + st.xeri[0] + ' xeri' : '') +
        '</span></div></div>';
      out +=
        '<div class="xtable"><div class="cards dtable">' +
        (st.table.length
          ? st.table
              .map(function (x) {
                if (x.build)
                  return (
                    '<div class="dbuild"><span class="mcards">' +
                    x.cards
                      .map(function (y) {
                        return showCard(y);
                      })
                      .join('') +
                    '</span><span>Build ' +
                    x.v +
                    (x.owner === 0 ? ' (yours)' : ' (computer’s)') +
                    '</span></div>'
                  );
                if (c && c.r <= 10 && dlNum(x))
                  return (
                    '<button type="button" class="card' +
                    cardCls(x) +
                    (tsel.indexOf(x.id) >= 0 ? ' picked' : '') +
                    '" data-pa="tcard" data-id="' +
                    x.id +
                    '" aria-pressed="' +
                    (tsel.indexOf(x.id) >= 0) +
                    '" aria-label="' +
                    esc(nameOf(x)) +
                    '">' +
                    faceOf(x) +
                    '</button>'
                  );
                return showCard(x);
              })
              .join('')
          : '<span class="pempty">The table is empty</span>') +
        '</div>' +
        note(st.deck.length + ' cards left to deal.') +
        '</div>';
      out += mine;
      out += handButtons(st.hands[0], {
        can: function () {
          return my;
        },
        picked: function (x) {
          return x === c;
        },
        mark: function (x) {
          return my && easyMode() && dlCapture(st.table, x).length > 0;
        }
      });
      if (c) {
        var items = st.table.filter(function (x) {
            return tsel.indexOf(x.id) >= 0;
          }),
          bv = dlBuildVal(st, 0, c, items),
          cap = dlCapture(st.table, c);
        out += btns([
          btn(
            'dplay',
            cap.length
              ? 'Capture ' + dlCount(cap) + (dlCount(cap) === 1 ? ' card' : ' cards')
              : 'Lay it down',
            true
          ),
          btn('dbuild', bv ? 'Build ' + bv : 'Build', false, bv ? '' : ' disabled')
        ]);
        return out + note('');
      }
      return out + note('');
    },
    doneLine: function (st, res) {
      return 'Deal scored: you ' + res[0].total + ', the computer ' + res[1].total + '.';
    },
    detail: function (st, res, P) {
      var rows = [
        ['Cards taken', 'cards'],
        ['Most cards', 'most'],
        ['Card points', 'pts'],
        ['Xeri', 'xeri']
      ];
      return (
        '<div class="sheet"><table class="rtable"><thead><tr><th></th><th>You</th><th>' + esc(P.seats[1].name) + '</th></tr></thead><tbody>' +
        rows
          .map(function (r) {
            return (
              '<tr' +
              (r[1] === 'total' ? ' class="rt"' : '') +
              '><td class="dl">' +
              r[0] +
              '</td><td>' +
              res[0][r[1]] +
              '</td><td>' +
              res[1][r[1]] +
              '</td></tr>'
            );
          })
          .join('') +
        '</tbody></table></div>'
      ) + takenPilesHTML(st.caps, ['You', P.seats[1].name], null, dlVal);
    },
    nextLabel: 'Next deal'
  });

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
  // Score-sheet preset (PRESETS) (index.html lines 6890-6899):
    {
      name: 'Diloti',
      need: [2, 2],
      unit: ['player or team', 'players or teams'],
      cols: [
        ['Points', 1, '', undefined, 0],
        ['Xeris', 0, '', 20, 0]
      ],
      note: '11 points a deal: most cards 4, each ace 1, the 10 of diamonds 2, the 2 of clubs 1. Each xeri adds 10. First to 61.'
    },
  // Rules text (RULES) (index.html lines 7229-7235):
    Diloti: [
      '2 players, or 4 in partnerships. Standard 52-card deck.',
      'Deal 6 cards each and 4 face up on the table. Deal 6 more each whenever hands run out, until the deck is used.',
      'Each turn play one card to capture, declare or lay. Capture a table card of the same value, or number cards that add up to it. Face cards capture only a matching face card. Declare by building a pile to a total you hold in your hand, to capture later. Clearing the whole table in one play is a xeri.',
      'Most cards 4, each ace 1, the 10 of diamonds 2, the 2 of clubs 1. That makes 11 a deal. Each xeri adds 10.',
      'First to 61 wins (121 for a longer game). If both pass it on the same deal, the higher score wins.'
    ],
  // Game list entry [name, play kind, card-back / icon symbol] (index.html lines 7028-7028):
    ['Diloti', 'diloti', 'pluscard'],
  // Play-vs-computer registry (VSK) (index.html lines 10077-10077):
    diloti: { gm: 1, name: 'Diloti', targets: [31, 61], def: 61, unit: 'deal' }
  // Beta list (BETA) (index.html lines 10231-10231):
  var BETA = { farkle: 1, hearts: 1, spades: 1, euchre: 1, pinochle: 1, ohhell: 1, wizard: 1, gin: 1, rummy500: 1, canasta: 1, biriba: 1, cribbage: 1, phase10: 1, uno: 1, golf: 1, fivecrowns: 1, mextrain: 1, yahtzee: 1, lostcities: 1, diloti: 1 };
  // Greek computer names (index.html lines 15013-15018):
    var set =
      ['xeri', 'xeri4', 'tavli', 'diloti', 'kumkan', 'biriba'].indexOf(kind) >= 0
        ? 'greek'
        : CPU_NAMES[kind]
          ? kind
          : 'other';
  // Stats label for the per-game highlight count (index.html lines 27291-27291):
      Diloti: 'Xeris',
  // Stats: how it is counted (index.html lines 27416-27416):
      if ((name === 'Xeri' || name === 'Diloti') && c.Xeris) n += num(cellVal(r, pid, c.Xeris));
  // Chip settlement (CHIPRULE) (index.html lines 27787-27788):
    Diloti:
      'The loser of each deal pays 1 chip, and each xeri wins 1 chip from the other side. Record xeris in the Xeris column.'
  // Chip settlement (net calculation) (index.html lines 27926-27954):
      case 'Diloti': {
        var xc = colOf('Xeris'),
          pc2 = scoreCol(g).id;
        g.rounds.forEach(function (r) {
          var v = full(r, pc2);
          if (
            v.some(function (x) {
              return typeof x !== 'number';
            })
          )
            return;
          var mx = Math.max.apply(null, v),
            ws = ids.filter(function (id, k) {
              return v[k] === mx;
            });
          if (ws.length === 1)
            ids.forEach(function (id) {
              pay(id, ws[0], 1);
            });
          if (xc)
            ids.forEach(function (id) {
              var x = num(cellVal(r, id, xc));
              ids.forEach(function (o) {
                if (o !== id) pay(o, id, x);
              });
            });
        });
        break;
      }
*/
