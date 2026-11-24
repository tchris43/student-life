/* code-composer.js — a small contenteditable block editor for the chat composer.
 *
 * WHY: a plain <textarea> can't show a monospace, visually-distinct code region for
 * PART of its text — styling is uniform. Students want to write code that "looks like
 * code as they type" so it's easier to read. This turns the composer into an ordered
 * list of blocks: prose lines + code blocks. A "+" button inserts a code block; the
 * student clicks into a block to edit it and clicks a prose line to write prose.
 *
 * DATA CONTRACT (the only thing the rest of the app sees):
 *   - getMarkdown()  → prose as-is, each code block wrapped in ``` fences. This is
 *     what gets sent to the server, so the model reads code AS code.
 *   - renderUserContent(el, md) → paints a user bubble from that markdown, SAFELY:
 *     every segment is written via textContent (NEVER innerHTML, NEVER marked on user
 *     input) so there is no XSS surface from student-authored content.
 *
 * FACADE: attach() augments the host <div> with a textarea-compatible surface
 * (.value / .disabled / .placeholder / .focus()) so existing call sites that used to
 * talk to a <textarea> keep working unchanged.
 *
 * SECURITY NOTES (the two boundaries that matter):
 *   1. paste — a rich paste into contenteditable can carry HTML. onPaste drops
 *      text/html and inserts text/plain only.
 *   2. render — renderUserContent only ever assigns textContent. Safe by construction.
 */
(function (global) {
  'use strict';

  // ---- block DOM ----------------------------------------------------------
  function isBlock(n) { return n && n.classList && (n.classList.contains('cmp-line') || n.classList.contains('cmp-code')); }
  function isCode(n)  { return n && n.classList && n.classList.contains('cmp-code'); }
  function isProse(n) { return n && n.classList && n.classList.contains('cmp-line'); }

  // ---- fence parsing (shared by serialize + safe render) ------------------
  // Split markdown on lines that are exactly ```. Tolerant of an odd fence count
  // (a literal ``` typed as prose): the trailing segment is just treated as code.
  function splitFences(md) {
    const lines = (typeof md === 'string' ? md : '').split('\n');
    const parts = [];
    let inCode = false, buf = [];
    const flush = (code) => { parts.push({ isCode: code, text: buf.join('\n') }); buf = []; };
    for (const ln of lines) {
      if (ln.trim() === '```') { flush(inCode); inCode = !inCode; }
      else buf.push(ln);
    }
    flush(inCode);
    // Drop empty prose segments (between fences / at the ends); keep code segments.
    return parts.filter((p) => p.isCode || p.text.trim() !== '');
  }

  // Render a user-authored message into `el`. XSS-safe: textContent only.
  function renderUserContent(el, markdown) {
    while (el.firstChild) el.removeChild(el.firstChild);
    const parts = splitFences(markdown);
    if (!parts.length) { el.textContent = typeof markdown === 'string' ? markdown : ''; return; }
    for (const p of parts) {
      if (p.isCode) {
        const pre = document.createElement('pre'); pre.className = 'user-code';
        const code = document.createElement('code'); code.textContent = p.text;
        pre.appendChild(code); el.appendChild(pre);
      } else {
        const d = document.createElement('div'); d.className = 'user-text'; d.textContent = p.text;
        el.appendChild(d);
      }
    }
  }

  // A touch-only device with no hover: treated as a phone keyboard with no Shift key.
  // AUDIT: a tablet with a keyboard attached usually reports hover:none too, so there
  // Enter adds a line and Send sends. Accepted: it never loses text, only costs a tap.
  function isPhone() {
    try { return !!(global.matchMedia && global.matchMedia('(hover: none) and (pointer: coarse)').matches); }
    catch (e) { return false; }
  }
  // The one hint line both pages show under the box, so the rule is stated in one place.
  function enterHint() {
    return isPhone() ? 'Tap Send to send · Enter for a new line' : 'Enter to send · Shift+Enter for a new line';
  }

  // ---- attach the editor to a host div ------------------------------------
  function attach(root, opts) {
    opts = opts || {};
    // Preserve any disabled/placeholder state a caller set on the host BEFORE attach
    // ran (e.g. the no-API-key setup path), so attach order can't clobber it.
    const preDisabled = root.disabled === true;
    const prePlaceholder = (typeof root.placeholder === 'string' && root.placeholder) ? root.placeholder : (opts.placeholder || '');
    root.classList.add('composer');
    root.innerHTML = '';
    const state = { placeholder: prePlaceholder, lastBlock: null, disabled: false };

    // Placeholder overlay (contenteditable has no native placeholder, and :empty is
    // unreliable once the browser injects a stray <br>). An absolute overlay dodges both.
    const ph = document.createElement('div');
    ph.className = 'cmp-placeholder';
    root.appendChild(ph);

    function newProse() {
      const d = document.createElement('div');
      d.className = 'cmp-line';
      d.setAttribute('contenteditable', state.disabled ? 'false' : 'true');
      return d;
    }
    function newCode() {
      const p = document.createElement('pre');
      p.className = 'cmp-code';
      p.setAttribute('contenteditable', state.disabled ? 'false' : 'true');
      return p;
    }
    function blocks() { return Array.prototype.filter.call(root.children, isBlock); }

    function focusEnd(node) {
      if (!node) return;
      node.focus();
      try {
        const r = document.createRange(); r.selectNodeContents(node); r.collapse(false);
        const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      } catch (e) { /* selection can throw on detached nodes — non-fatal */ }
      state.lastBlock = node;
    }

    // Insert a plain-text string at the caret (used by code-block Enter + paste).
    function insertTextAtCaret(text) {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const r = sel.getRangeAt(0);
      r.deleteContents();
      const tn = document.createTextNode(text);
      r.insertNode(tn);
      r.setStartAfter(tn); r.collapse(true);
      sel.removeAllRanges(); sel.addRange(r);
    }

    // Placeholder shows ONLY when the composer is pristine (a single empty prose
    // line). Not isEmpty(): an empty code block serializes to '' too, but it's a
    // visible dark block the placeholder text must not overlap.
    function isPristine() {
      const bs = blocks();
      return bs.length === 1 && isProse(bs[0]) && bs[0].textContent === '';
    }
    function syncPlaceholder() {
      ph.textContent = state.placeholder;
      ph.style.display = isPristine() ? '' : 'none';
    }

    // ---- serialize --------------------------------------------------------
    // A block's text WITH its line breaks (2026-11-24, L47). textContent drops them on
    // WebKit (Safari, every iPhone browser): there a new line is a nested <div> or a
    // <br>, not a "\n", so "1. 13" / "2. CS111" was sent as "1. 132. CS111" and scored
    // as 132. Chromium/Firefox insert "\n" text, which this keeps as-is.
    // AUDIT: only <br> and block children (div/p) count as a break. Another element a
    // browser invents for a new line would be read inline again — re-run the WebKit
    // test in tests/browser/answer-line-breaks-lost.spec.js after any browser upgrade.
    function blockText(node) {
      let out = '';
      for (const c of node.childNodes) {
        if (c.nodeType === 3) { out += c.nodeValue; continue; }
        if (c.nodeType !== 1) continue;
        const tag = c.nodeName;
        if (tag === 'BR') { out += '\n'; continue; }
        const isLineBlock = tag === 'DIV' || tag === 'P';
        if (isLineBlock && out !== '' && !out.endsWith('\n')) out += '\n';
        out += blockText(c);
      }
      return out;
    }
    function getMarkdown() {
      const out = [];
      for (const b of blocks()) {
        const t = blockText(b);
        if (isCode(b)) { if (t.trim() !== '') out.push('```\n' + t.replace(/\n+$/, '') + '\n```'); }
        else { if (t.trim() !== '') out.push(t); }
      }
      return out.join('\n\n');
    }
    function isEmpty() { return getMarkdown().trim() === ''; }

    function setMarkdown(md) {
      blocks().forEach((b) => b.remove());
      const parts = splitFences(md);
      let last = null;
      if (!parts.length) {
        last = newProse(); root.appendChild(last);
      } else {
        for (const part of parts) {
          const node = part.isCode ? newCode() : newProse();
          node.textContent = part.text;
          root.appendChild(node);
          last = node;
        }
        // Always end on a prose line so there's a place to click out to.
        if (!isProse(last)) { last = newProse(); root.appendChild(last); }
      }
      state.lastBlock = last;
      syncPlaceholder();
    }
    function clear() { setMarkdown(''); }

    function setDisabled(v) {
      state.disabled = !!v;
      blocks().forEach((b) => b.setAttribute('contenteditable', v ? 'false' : 'true'));
      root.classList.toggle('cmp-disabled', !!v);
      if (opts.plusButton) opts.plusButton.disabled = !!v;
    }

    // ---- the + button: insert a code block --------------------------------
    function insertCodeBlock() {
      if (state.disabled) return;
      const ref = (state.lastBlock && root.contains(state.lastBlock)) ? state.lastBlock : blocks().slice(-1)[0];
      const code = newCode();
      if (ref) ref.after(code); else root.appendChild(code);
      // Guarantee a prose line after the code block (mobile: a 0-height trailing
      // region is near-impossible to tap, so we always leave one to escape into).
      if (!isProse(code.nextSibling)) { const p = newProse(); code.after(p); }
      focusEnd(code);
      syncPlaceholder();
    }

    // ---- events -----------------------------------------------------------
    root.addEventListener('keydown', (e) => {
      const block = e.target.closest && e.target.closest('.cmp-line, .cmp-code');
      if (!block) return;
      if (isProse(block)) {
        // opts.enterSends — OPTIONAL predicate. When it returns false, Enter falls
        // through to the browser default (a newline) instead of sending. Added
        // 2026-07-29 for the transfer-problem close: a reflex Enter mid-thought was
        // shipping a half-written answer as the learner's final, unaided response,
        // which is graded the instant it lands and cannot be taken back. On that one
        // turn the caller turns Enter-send off and requires the Submit button.
        // Absent (every other caller, every other turn) → unchanged behavior.
        // ENTER RULE (Taylor 2026-11-24, L48): Enter sends, Shift+Enter adds a line,
        // everywhere — the closing problem included, so callers no longer pass
        // enterSends. Enter must never silently do nothing: when opts.canSend says
        // a send isn't allowed right now (a reply is in flight), Enter adds the line
        // and opts.onEnterBlocked shows why. A phone has no Shift key, so there
        // Enter always adds a line and the Send button sends [ASSUMED].
        // `return` below = browser-default newline.
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          if (isPhone()) return;
          if (opts.enterSends && opts.enterSends() === false) return;
          if (opts.canSend && opts.canSend() === false) {
            if (opts.onEnterBlocked) opts.onEnterBlocked();
            return;
          }
          e.preventDefault();
          if (opts.onEnterSend) opts.onEnterSend();
        }
        // Shift+Enter → browser-default newline: "\n" on Chromium/Firefox, a nested
        // <div>/<br> on WebKit. blockText() reads both as a line break (L47).
      } else { // code block
        if (e.key === 'Enter') { e.preventDefault(); insertTextAtCaret('\n'); }
        // Tab indents INSIDE a code block instead of moving focus out of the
        // composer (Taylor 2026-07-29: "Tab should indent inside the block; should
        // feel like a real IDE"). Two spaces, not \t — the block is contenteditable
        // and a literal tab renders at an unpredictable width, while the serialized
        // text goes to a model that reads spaces fine.
        // Shift+Tab is deliberately left as the browser default (focus out), so the
        // keyboard-only escape route from the composer still exists — trapping BOTH
        // directions would make the composer a keyboard dead end.
        // AUDIT: contenteditable, so this must go through insertTextAtCaret (the same
        // helper Enter and paste use); there is no selectionStart/value to splice.
        else if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); insertTextAtCaret('  '); }
        else if (e.key === 'Backspace' && block.textContent === '' && blocks().length > 1) {
          // Backspace out of an empty code block.
          e.preventDefault();
          const prev = block.previousSibling;
          block.remove();
          focusEnd(isBlock(prev) ? prev : blocks().slice(-1)[0]);
          syncPlaceholder();
        }
      }
    });

    root.addEventListener('paste', (e) => {
      e.preventDefault();
      const cd = e.clipboardData || global.clipboardData;
      const text = cd ? cd.getData('text/plain') : '';
      insertTextAtCaret(text);
      syncPlaceholder();
    });

    root.addEventListener('input', syncPlaceholder);
    root.addEventListener('focusin', (e) => {
      const b = e.target.closest && e.target.closest('.cmp-line, .cmp-code');
      if (b) state.lastBlock = b;
    });

    // ---- + button: menu (multiple actions) OR standalone insert -----------
    // The built-in "Code block" action is always present. A page can pass
    // `extraMenuItems` (e.g. Upload files) to turn the button into a menu; with no
    // extras the button just inserts a code block directly (probe's standalone case).
    if (opts.plusButton) {
      const CODE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>';
      const items = [];
      if (Array.isArray(opts.extraMenuItems)) items.push.apply(items, opts.extraMenuItems);
      items.push({ label: 'Code block', sub: 'Type code that renders as a block', iconSvg: CODE_ICON, onClick: insertCodeBlock });

      // Always present a menu (never insert on the raw click) so pressing "+"
      // offers the option rather than doing it automatically — even when Code
      // block is the only item (probe's standalone button).
      const wrap = opts.plusButton.parentNode;
      const menu = document.createElement('div');
      menu.className = 'cmp-menu';
      menu.style.display = 'none';
      const closeMenu = () => { menu.style.display = 'none'; document.removeEventListener('click', onOutside, true); };
      const onOutside = (ev) => {
        if (menu.contains(ev.target)) return;
        if (ev.target === opts.plusButton || opts.plusButton.contains(ev.target)) return;
        closeMenu();
      };
      for (const it of items) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cmp-menu-item';
        // iconSvg is trusted (module/page constant, never user input); label/sub via textContent.
        b.innerHTML = '<span class="cmp-menu-icon">' + (it.iconSvg || '') + '</span>'
          + '<span class="cmp-menu-text"><span class="cmp-menu-label"></span>'
          + (it.sub ? '<span class="cmp-menu-sub"></span>' : '') + '</span>';
        b.querySelector('.cmp-menu-label').textContent = it.label || '';
        if (it.sub) b.querySelector('.cmp-menu-sub').textContent = it.sub;
        b.addEventListener('click', (e) => { e.preventDefault(); closeMenu(); it.onClick(); });
        menu.appendChild(b);
      }
      if (wrap) wrap.appendChild(menu);
      opts.plusButton.addEventListener('click', (e) => {
        e.preventDefault();
        if (state.disabled) return;
        if (menu.style.display === 'none') { menu.style.display = ''; setTimeout(() => document.addEventListener('click', onOutside, true), 0); }
        else closeMenu();
      });
    }

    // ---- textarea-compatible facade --------------------------------------
    Object.defineProperty(root, 'value', { get: getMarkdown, set: (v) => setMarkdown(v == null ? '' : String(v)), configurable: true });
    Object.defineProperty(root, 'disabled', { get: () => state.disabled, set: (v) => setDisabled(v), configurable: true });
    Object.defineProperty(root, 'placeholder', { get: () => state.placeholder, set: (v) => { state.placeholder = v == null ? '' : String(v); syncPlaceholder(); }, configurable: true });
    root.focus = function () {
      const b = (state.lastBlock && root.contains(state.lastBlock)) ? state.lastBlock : blocks()[0];
      focusEnd(b);
    };

    // seed one empty prose line, then re-apply any pre-attach disabled state
    setMarkdown('');
    if (preDisabled) setDisabled(true);
    return root;
  }

  global.CodeComposer = { attach: attach, renderUserContent: renderUserContent, isPhone: isPhone, enterHint: enterHint };
})(window);
