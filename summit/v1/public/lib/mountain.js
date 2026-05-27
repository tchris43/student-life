// summit/v1/public/lib/mountain.js
// Reusable Summit mountain SVG component (Day 5 of projects feature).
//
// Renders the Summit mountain motif (same shape as favicon) with two
// configurable behaviors:
//   - Functional ascending: fillPercent (0-100) controls how much of the
//     mountain is "climbed" — bottom fills up as the learner completes
//     curriculum sessions
//   - Per-project tint: each project gets a stable color from its UUID,
//     drawn on the flag at the peak
//
// Usage in any HTML page:
//   <script src="/lib/mountain.js"></script>
//   ...
//   container.innerHTML = mountainSVG({ fillPercent: 40, flagColor: '#e85d4a', size: 'medium' });
//
// The component is intentionally framework-free vanilla JS — Summit's
// frontend is plain HTML + inline JS, no React/Vue/etc.

(function () {
  'use strict';

  // Palette for per-project flag tints. Hash project_id → index.
  // Chosen for: distinguishable from each other, all readable on
  // light backgrounds, none clashing too hard with the Summit navy.
  const MOUNTAIN_TINTS = [
    '#e85d4a', // Summit red (default — matches brand)
    '#4a90e2', // sky blue
    '#f5a623', // amber
    '#7ed321', // leaf green
    '#bd10e0', // purple
    '#50e3c2', // teal
    '#d0021b', // deep red
    '#9013fe', // violet
  ];

  // Stable hash of a project_id → palette index. Same project always
  // gets the same color across page loads / sessions / devices.
  function projectTint(projectId) {
    if (!projectId || typeof projectId !== 'string') return MOUNTAIN_TINTS[0];
    let hash = 0;
    for (let i = 0; i < projectId.length; i++) {
      hash = (hash * 31 + projectId.charCodeAt(i)) >>> 0;
    }
    return MOUNTAIN_TINTS[hash % MOUNTAIN_TINTS.length];
  }

  // Renders the mountain SVG as a string of markup. Caller inserts via
  // innerHTML or builds a Node from the string.
  //
  // Options:
  //   fillPercent : 0-100 (default 0). Controls how much of the inner
  //                 mountain is filled. 0 = empty outline only;
  //                 100 = full mountain to peak.
  //   flagColor   : hex string for the flag (default Summit red).
  //                 Use projectTint(projectId) for per-project consistency.
  //   size        : 'small' (28px), 'medium' (64px), 'large' (200px).
  //                 Custom number also accepted.
  //   ariaLabel   : accessibility label (default 'Summit mountain').
  function mountainSVG(options) {
    const opts = options || {};
    const fillPercent = Math.max(0, Math.min(100, Number(opts.fillPercent) || 0));
    const flagColor = opts.flagColor || '#e85d4a';
    const ariaLabel = opts.ariaLabel || 'Summit mountain';

    let dimension;
    if (typeof opts.size === 'number') {
      dimension = opts.size;
    } else if (opts.size === 'medium') {
      dimension = 64;
    } else if (opts.size === 'large') {
      dimension = 200;
    } else {
      dimension = 28;
    }

    // ClipPath ID needs to be unique within the page so multiple mountain
    // SVGs don't share clip rectangles (would cause all to fill identically).
    const clipId = 'mtn-clip-' + Math.random().toString(36).slice(2, 11);

    // Clip rectangle Y coordinate: starts at 24 (base, no fill) when
    // fillPercent=0, descends to 0 (top, full fill) when fillPercent=100.
    // The clipped area is what gets rendered visible.
    const fillY = 24 - (24 * fillPercent / 100);
    const fillHeight = 24 - fillY;

    return [
      '<svg viewBox="0 0 28 28" width="' + dimension + '" height="' + dimension + '"',
      ' xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + ariaLabel + '">',
      '<defs>',
        '<clipPath id="' + clipId + '">',
          '<rect x="0" y="' + fillY + '" width="28" height="' + fillHeight + '"/>',
        '</clipPath>',
      '</defs>',
      // Outline: always visible at low opacity, shows the WHOLE mountain
      // even when fillPercent=0 so the silhouette is recognizable.
      '<polygon points="14,4 26,24 2,24" fill="#8a8ab0" opacity="0.22"/>',
      // Filled portion: clipped to fillPercent. Uses two-layer mountain
      // for visual depth (matches favicon design).
      '<g clip-path="url(#' + clipId + ')">',
        '<polygon points="14,4 26,24 2,24" fill="#8a8ab0" opacity="0.75"/>',
        '<polygon points="14,4 20,24 8,24" fill="#c0c0d8"/>',
      '</g>',
      // Snow cap (always visible at peak — visual anchor regardless of fill)
      '<polygon points="14,4 17,10 11,10" fill="#ffffff"/>',
      // Flagpole
      '<line x1="14" y1="4" x2="14" y2="1" stroke="#ffffff" stroke-width="0.8"/>',
      // Flag — tinted per project
      '<polygon points="14,1 19,2.5 14,4" fill="' + flagColor + '"/>',
      '</svg>',
    ].join('');
  }

  // Expose globals — caller loads via <script src="/lib/mountain.js"></script>
  window.mountainSVG = mountainSVG;
  window.projectTint = projectTint;
})();
