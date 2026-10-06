// ── Report a bug or idea (2026-09-19) ────────────────────────────────────────
//
// IN ONE LINE: turns any element carrying `data-feedback-open` into a button that
// opens a small box, and POSTs what gets typed to /api/feedback.
//
// WHY A SHARED FILE rather than markup per page: the account menu is copy-pasted
// across three pages (dashboard, faq, professor) and that duplication is exactly
// what caused the menu-gating bug this sits next to. One file, one dialog, and a
// page opts in with a single attribute plus the <script> tag.
//
// WHY IT INJECTS ITS OWN MARKUP AND CSS: adding a dialog to three HTML files means
// three copies to keep in step. The styles are namespaced `sfb-` and compose from
// the su- tokens (summit-ui.css) with literal fallbacks, so a page that has not
// adopted the design system still renders something sane rather than unstyled.
// Per the design system's adoption rule, nothing here redefines an `su-` class.
//
// WHAT IT SENDS: the message, whether the user called it a bug or an idea, and the
// PATH they were on. Not the query string — that can carry a session id, and a bug
// report does not need one. The server attaches their email from auth if they are
// signed in; this file never sends an address, because a client-supplied one on a
// public endpoint is somebody else's inbox.
//
// AUDIT: fails SOFT and says so. A network error or a 5xx shows "that did not
// send" and leaves the text in the box, so nothing typed is lost to a failure. The
// one thing this must never do is swallow a report and say thanks.
//
// AUDIT: everything the user typed is set with textContent / .value, never innerHTML.
// The only innerHTML in this file is the static template below, which contains no
// interpolation.

(function () {
  'use strict';

  var MAX = 4000;          // matches the server cap and migration 107's CHECK
  var mounted = null;      // the overlay element, built once on first open

  // SIGNED-IN REPORTS CARRY THE SIGN-IN (ruling #102, 2026-10-05). Without an
  // Authorization header the server cannot tell who sent a report, so
  // feedbackLimiter (keyed per user since eff1230) fell back to the shared IP key —
  // a classroom on one campus IP shared five reports — and the reporter's email was
  // never attached. The token comes from the page's own `authedFetch` when it has one
  // (dashboard, professor), else from a Supabase client built the same way the pages
  // build theirs (faq has no authedFetch).
  // AUDIT: any failure to read a session sends the report UNSIGNED rather than not
  // at all — an anonymous bug report is still wanted, and this must never swallow one.
  // AUDIT: the fallback builds a SECOND Supabase client on the page; it only reads
  // the stored session (persistSession is the default), never signs in or out.
  var ownClient = null;
  function readToken() {
    try {
      if (!window.supabase || !window.SUMMIT_SUPABASE) return Promise.resolve(null);
      if (!ownClient) ownClient = window.supabase.createClient(window.SUMMIT_SUPABASE.url, window.SUMMIT_SUPABASE.anonKey);
      return ownClient.auth.getSession().then(function (res) {
        return res && res.data && res.data.session ? res.data.session.access_token : null;
      }, function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  function postFeedback(init) {
    if (typeof window.authedFetch === 'function') return window.authedFetch('/api/feedback', init);
    return readToken().then(function (token) {
      if (token) init.headers.Authorization = 'Bearer ' + token;
      return fetch('/api/feedback', init);
    });
  }

  var CSS = [
    '.sfb-overlay{position:fixed;inset:0;z-index:2000;display:flex;align-items:flex-start;',
    'justify-content:center;padding:var(--su-6,32px) var(--su-4,16px);overflow-y:auto;',
    'background:rgba(15,27,45,.55)}',
    '.sfb-overlay[hidden]{display:none}',
    '.sfb-panel{width:100%;max-width:440px;background:var(--su-bg,#fff);color:var(--su-ink,#0F1B2D);',
    'border:2px solid var(--su-rule,#1A1A3E);border-radius:var(--su-radius,2px);',
    'padding:var(--su-5,24px);font-family:var(--su-sans,system-ui,sans-serif);text-align:left}',
    '.sfb-title{margin:0 0 var(--su-2,8px);font-family:var(--su-serif,Georgia,serif);',
    'font-size:22px;font-weight:600}',
    '.sfb-help{margin:0 0 var(--su-4,16px);font-size:14px;color:var(--su-mid,#4A5568)}',
    '.sfb-kinds{display:flex;gap:var(--su-2,8px);margin-bottom:var(--su-4,16px)}',
    '.sfb-kind{flex:1;min-height:var(--su-tap,44px);font:inherit;font-size:15px;cursor:pointer;',
    'background:var(--su-bg,#fff);color:var(--su-ink,#0F1B2D);',
    'border:1px solid var(--su-line-strong,#7D8FA8);border-radius:var(--su-r-control,6px)}',
    '.sfb-kind[aria-pressed="true"]{background:var(--su-accent,#2A2A52);',
    'color:var(--su-on-accent,#fff);border-color:var(--su-accent,#2A2A52)}',
    '.sfb-box{width:100%;min-height:140px;resize:vertical;font:inherit;font-size:16px;',
    'padding:var(--su-3,12px);color:var(--su-ink,#0F1B2D);background:var(--su-bg,#fff);',
    'border:1px solid var(--su-line-strong,#7D8FA8);border-radius:var(--su-r-control,6px);',
    'box-sizing:border-box}',
    '.sfb-note{margin:var(--su-2,8px) 0 0;font-size:13px;color:var(--su-mute,#68758A)}',
    '.sfb-note.sfb-bad{color:var(--su-gap,#8E2A20)}',
    '.sfb-actions{display:flex;gap:var(--su-2,8px);justify-content:flex-end;margin-top:var(--su-4,16px)}',
    '.sfb-btn{min-height:var(--su-tap,44px);padding:0 var(--su-4,16px);font:inherit;font-size:15px;',
    'cursor:pointer;border-radius:var(--su-r-control,6px);',
    'background:var(--su-accent,#2A2A52);color:var(--su-on-accent,#fff);',
    'border:1px solid var(--su-accent,#2A2A52)}',
    '.sfb-btn[disabled]{opacity:.6;cursor:default}',
    '.sfb-btn.sfb-ghost{background:none;color:var(--su-ink,#0F1B2D);',
    'border-color:var(--su-line-strong,#7D8FA8)}',
    '.sfb-panel :focus-visible{outline:3px solid var(--su-accent,#2A2A52);outline-offset:2px}',
  ].join('');

  var HTML = [
    '<div class="sfb-panel" role="dialog" aria-modal="true" aria-labelledby="sfb-title">',
    '<h2 class="sfb-title" id="sfb-title">Report a bug or idea</h2>',
    '<p class="sfb-help">Tell us what happened, or what you wish Summit did. ',
    'We read every one of these.</p>',
    '<div class="sfb-kinds">',
    '<button type="button" class="sfb-kind" data-kind="bug" aria-pressed="true">Something broke</button>',
    '<button type="button" class="sfb-kind" data-kind="idea" aria-pressed="false">I have an idea</button>',
    '</div>',
    '<textarea class="sfb-box" id="sfb-box" maxlength="4000" ',
    'placeholder="What were you doing, and what happened?"></textarea>',
    '<p class="sfb-note" id="sfb-note"></p>',
    '<div class="sfb-actions">',
    '<button type="button" class="sfb-btn sfb-ghost" id="sfb-cancel">Cancel</button>',
    '<button type="button" class="sfb-btn" id="sfb-send">Send</button>',
    '</div>',
    '</div>',
  ].join('');

  function build() {
    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    var overlay = document.createElement('div');
    overlay.className = 'sfb-overlay';
    overlay.hidden = true;
    overlay.innerHTML = HTML;                      // static template, no interpolation
    document.body.appendChild(overlay);

    var box = overlay.querySelector('#sfb-box');
    var note = overlay.querySelector('#sfb-note');
    var send = overlay.querySelector('#sfb-send');
    var kind = 'bug';

    function setNote(text, bad) {
      note.textContent = text;
      note.classList.toggle('sfb-bad', !!bad);
    }

    function close() {
      overlay.hidden = true;
      setNote('', false);
    }

    // Clicking the backdrop closes; clicking inside the panel must not. The panel
    // is the only child, so a target check is enough.
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });
    overlay.querySelector('#sfb-cancel').addEventListener('click', close);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !overlay.hidden) close();
    });

    Array.prototype.forEach.call(overlay.querySelectorAll('.sfb-kind'), function (btn) {
      btn.addEventListener('click', function () {
        kind = btn.getAttribute('data-kind');
        Array.prototype.forEach.call(overlay.querySelectorAll('.sfb-kind'), function (b) {
          b.setAttribute('aria-pressed', String(b === btn));
        });
      });
    });

    send.addEventListener('click', function () {
      var message = box.value.trim();
      if (!message) {
        setNote('Add a sentence or two first.', true);
        box.focus();
        return;
      }
      send.disabled = true;
      setNote('Sending...', false);
      // Path only — see the header note on query strings.
      postFeedback({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: kind,
          message: message.slice(0, MAX),
          page: location.pathname,
        }),
      })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          setNote('Thanks — that reached us.', false);
          box.value = '';
          setTimeout(close, 1200);
        })
        .catch(function (err) {
          // Deliberately leaves the text in the box. Losing what someone took the
          // trouble to write is worse than making them press Send twice.
          console.warn('[feedback] send failed:', err && err.message);
          setNote('That did not send. Try again in a moment — your text is still here.', true);
        })
        .then(function () { send.disabled = false; });
    });

    return { overlay: overlay, box: box, setNote: setNote };
  }

  function open() {
    if (!mounted) mounted = build();
    mounted.setNote('', false);
    mounted.overlay.hidden = false;
    mounted.box.focus();
  }

  // Delegated, so an element added after load (or hidden and shown again by the
  // menu gate) still works without re-binding.
  document.addEventListener('click', function (e) {
    var trigger = e.target && e.target.closest ? e.target.closest('[data-feedback-open]') : null;
    if (!trigger) return;
    e.preventDefault();
    open();
  });

  window.openFeedbackBox = open;
}());
