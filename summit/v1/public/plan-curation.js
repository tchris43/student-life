// =====================================================================
// plan-curation.js — the learner-facing plan, grouped by movement and editable (#315).
// =====================================================================
// IN ONE LINE: draws "MOVEMENT 1 — Yet Now Reversal" with its cards as cue → kernel,
// each removable, plus a search box that puts a dropped card back.
//
// Scott's #315, verbatim on what was wrong with the screen this replaces: it showed
// "one 'Session 1 — covering u1_yet_now_spirit_on_seed, u2_first_and_last… and 1 more'
// line that leaks raw unit_ids, followed by a long 'Cards skipped' list explaining every
// rejected leaf, and nothing editable."
//
// WHY IT IS ITS OWN FILE rather than living in the index.html SSE branch that calls it:
// a renderer buried inside a streaming-event handler cannot be driven by a browser test
// without faking an entire design session, and per CLAUDE.md § "Layout claims need a
// browser" a layout claim with no browser behind it is not a claim. Same pattern as
// curriculum-errors.js and session-resume.js. Exposed as window.renderPlanCuration; the
// SSE branch and tests/browser/plan-curation.spec.js call the SAME function.
//
// ==== EVERY STRING HERE IS MODEL-AUTHORED ====
// Cues, kernels and movement titles all come out of the Decomposer. They go in via
// textContent, never innerHTML. There is no exception on this path.
//
// ==== THE "CARDS SKIPPED" SECTION IS DELIBERATELY ABSENT ====
// The server still emits plan.skippedCards and the Architect still emits the drops —
// Scott reads them for QA (#315: "KEEP the architect emitting them"). The learner is
// simply not shown a wall of rejected cards. If you are here to "restore the missing
// section", it was removed on purpose.
// =====================================================================
(function () {
  'use strict';

  function iconBtn(title) {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.textContent = '×';
    b.style.cssText = 'flex:0 0 auto;margin-left:8px;border:none;background:transparent;'
      + 'color:#94a3b8;font-size:1.1em;line-height:1;cursor:pointer;padding:2px 6px;';
    return b;
  }

  // A card's one line. Scott's shape: "Meaning of Jesurun → the upright one".
  function cardText(c) {
    return c.kernel ? c.cue + ' → ' + c.kernel : c.cue;
  }

  /**
   * renderPlanCuration({ box, titleEl, plan, applyEdit })
   *
   * box       — the element to draw into. Cleared on every draw.
   * titleEl   — the heading whose text becomes plan.headline (optional).
   * plan      — a GET /curriculum/plan render (movements, restorable, unmetFlags…).
   * applyEdit — async ({action, leafKey?, unitId?}) → the NEW plan, or null on failure.
   *             Injected rather than fetched here so a test can drive the whole screen
   *             without a server, and so the network shape lives in one place.
   */
  function renderPlanCuration(opts) {
    const box = opts.box;
    const titleEl = opts.titleEl;
    const applyEdit = opts.applyEdit || (async () => null);

    function draw(plan) {
      box.textContent = '';
      if (titleEl && plan.headline) titleEl.textContent = plan.headline;
      const movements = Array.isArray(plan.movements) ? plan.movements : [];

      movements.forEach((m) => {
        const block = document.createElement('div');
        block.className = 'plan-movement';
        block.setAttribute('data-unit-id', m.unit_id);
        block.style.cssText = 'margin:12px 0 0;';

        const head = document.createElement('div');
        head.style.cssText = 'display:flex;align-items:baseline;';
        const h = document.createElement('p');
        h.style.cssText = 'flex:1 1 auto;min-width:0;margin:0;font-weight:600;color:#1e40af;'
          + 'overflow-wrap:anywhere;';
        h.textContent = m.label;
        head.appendChild(h);
        const cutBtn = iconBtn('Remove this movement');
        cutBtn.className = 'plan-cut-movement';
        head.appendChild(cutBtn);
        block.appendChild(head);

        cutBtn.addEventListener('click', async () => {
          // THE DEPENDENCY GUARD, and the reason a naive delete was not shippable.
          // A movement other movements build on cannot go alone — the plan would still
          // teach a movement whose foundation is gone, and NOTHING downstream would say
          // so: a cut unit is marked 'skipped', which the gameplan validator treats as
          // dependency-satisfying. Name them, make the learner confirm, then cut them all.
          // `dependents` is TRANSITIVE and carries its own labels (gameplan-display.js).
          // Both matter: a direct-only list would name one movement and cost two, and a
          // dependent this session does not teach has no entry in `movements` to borrow
          // a name from — it would be announced to the learner as "u4_idol_maker".
          const deps = Array.isArray(m.dependents) ? m.dependents : [];
          if (deps.length) {
            const names = deps.map((d) => d.label || d.unit_id);
            const ok = window.confirm(
              'Other parts of this plan build on "' + m.label + '".\n\n'
              + 'Removing it also removes: ' + names.join(', ') + '.\n\nRemove them all?',
            );
            if (!ok) return;
          }
          cutBtn.disabled = true;
          const next = await applyEdit({ action: 'cut_movement', unitId: m.unit_id });
          if (next) draw(next); else cutBtn.disabled = false;
        });

        const ul = document.createElement('ul');
        ul.style.cssText = 'margin:6px 0 0;padding-left:20px;color:#334;';
        (Array.isArray(m.cards) ? m.cards : []).forEach((c) => {
          const li = document.createElement('li');
          li.className = 'plan-card';
          li.setAttribute('data-leaf-key', c.leaf_key);
          li.style.cssText = 'display:flex;align-items:baseline;margin:2px 0;';
          const txt = document.createElement('span');
          // min-width:0 + overflow-wrap are load-bearing, not decoration: a flex child
          // defaults to min-width:auto and refuses to shrink below its content, so one
          // long kernel would push the row past the viewport and scroll the whole page
          // sideways on a phone.
          txt.style.cssText = 'flex:1 1 auto;min-width:0;overflow-wrap:anywhere;';
          txt.textContent = cardText(c);
          li.appendChild(txt);
          const x = iconBtn('Remove this card');
          x.className = 'plan-cut-card';
          li.appendChild(x);
          ul.appendChild(li);
          x.addEventListener('click', async () => {
            x.disabled = true;
            const next = await applyEdit({ action: 'suppress_card', leafKey: c.leaf_key });
            if (next) draw(next); else x.disabled = false;
          });
        });
        block.appendChild(ul);
        box.appendChild(block);
      });

      // Unmet flags stay loud: a correction that could NOT be filled must never look
      // like it was handled.
      const flags = Array.isArray(plan.unmetFlags) ? plan.unmetFlags : [];
      if (flags.length) {
        const fh = document.createElement('p');
        fh.style.cssText = 'margin:12px 0 4px;font-weight:600;color:#b45309;';
        fh.textContent = 'Not in this material';
        box.appendChild(fh);
        const ful = document.createElement('ul');
        ful.style.cssText = 'margin:0 0 6px;padding-left:20px;color:#334;overflow-wrap:anywhere;';
        flags.forEach((f) => {
          const li = document.createElement('li');
          li.textContent = f.missing + (f.note ? ' — ' + f.note : '');
          ful.appendChild(li);
        });
        box.appendChild(ful);
      }

      drawRestore(plan);
    }

    // THE RESTORE BOX. A deterministic match over the cards this plan already carries —
    // no model call, because restoring is an un-drop, not a generation (Scott: "search +
    // un-drop, no generation"). Generating a brand-new card is out of scope for v1.
    function drawRestore(plan) {
      const pool = Array.isArray(plan.restorable) ? plan.restorable : [];
      if (!pool.length) return;

      const wrap = document.createElement('div');
      wrap.className = 'plan-restore';
      wrap.style.cssText = 'margin:14px 0 0;padding-top:10px;border-top:1px solid #dbeafe;';
      const lbl = document.createElement('label');
      lbl.setAttribute('for', 'plan-restore-search');
      lbl.style.cssText = 'display:block;margin:0 0 6px;color:#667;font-size:0.9em;';
      lbl.textContent = 'Looking for a card that isn’t here? Search for it:';
      const input = document.createElement('input');
      input.type = 'search';
      input.id = 'plan-restore-search';
      input.placeholder = 'e.g. Jesurun';
      // box-sizing matters here for the same reason min-width:0 does above — a
      // width:100% input with padding overflows its parent without it.
      input.style.cssText = 'width:100%;box-sizing:border-box;padding:7px 10px;'
        + 'border:1px solid #bcd7ff;border-radius:8px;font:inherit;';
      const hits = document.createElement('ul');
      hits.className = 'plan-restore-hits';
      hits.style.cssText = 'margin:6px 0 0;padding-left:20px;color:#334;';
      wrap.appendChild(lbl);
      wrap.appendChild(input);
      wrap.appendChild(hits);
      box.appendChild(wrap);

      input.addEventListener('input', () => {
        const q = input.value.trim().toLowerCase();
        hits.textContent = '';
        if (q.length < 2) return;   // one character matches nearly the whole pool
        pool
          .filter((c) => (c.cue + ' ' + (c.kernel || '')).toLowerCase().indexOf(q) !== -1)
          .slice(0, 8)              // a search that returns forty rows is not a search
          .forEach((c) => {
            const li = document.createElement('li');
            li.className = 'plan-restore-hit';
            li.setAttribute('data-leaf-key', c.leaf_key);
            li.style.cssText = 'display:flex;align-items:baseline;margin:2px 0;';
            const t = document.createElement('span');
            t.style.cssText = 'flex:1 1 auto;min-width:0;overflow-wrap:anywhere;';
            t.textContent = cardText(c) + ' (' + c.unit_label + ')';
            const add = document.createElement('button');
            add.type = 'button';
            add.className = 'plan-restore-add';
            add.textContent = 'Add back';
            add.style.cssText = 'flex:0 0 auto;margin-left:8px;border:none;background:transparent;'
              + 'color:#2563eb;font:inherit;cursor:pointer;padding:2px 6px;';
            li.appendChild(t);
            li.appendChild(add);
            hits.appendChild(li);
            add.addEventListener('click', async () => {
              add.disabled = true;
              const next = await applyEdit({ action: 'restore_card', leafKey: c.leaf_key });
              if (next) { input.value = ''; draw(next); } else add.disabled = false;
            });
          });
      });
    }

    draw(opts.plan);
  }

  window.renderPlanCuration = renderPlanCuration;
}());
