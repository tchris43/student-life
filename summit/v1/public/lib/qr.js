/* qr.js — self-contained QR Code generator (byte mode, ECC level M, versions 1-7).
 *
 * No dependencies, no network. Vendored locally because Summit's deployed pages
 * run under a strict CSP that blocks external CDNs/hosts — an external QR service
 * would be blocked. Algorithm per ISO/IEC 18004 (public domain).
 *
 * Scope: capped at version 7 (up to 124 data bytes) at ECC level M. Versions 1-7
 * at level M all use EQUAL-size Reed-Solomon blocks, which keeps interleaving
 * simple and correct. A ~42-char URL lands at version 3 (29x29) with wide margin.
 * Longer payloads THROW rather than silently emit an unscannable code.
 *
 * Public API (browser global `QR`, also works under Node for the self-test):
 *   QR.generate(text)            -> boolean[][]  (true = dark module)
 *   QR.generateSvg(text, opts)   -> string       (self-contained inline SVG)
 *     opts: { scale=8, quiet=4, dark='#1a1a3e', light='#ffffff' }
 */
(function (root) {
  'use strict';

  // ---- GF(256) log/antilog tables (primitive polynomial 0x11d) ----
  var EXP = new Array(512);
  var LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();
  function gfMul(a, b) { return (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]]; }

  // Reed-Solomon generator polynomial of the given degree (descending coeffs).
  function rsGenerator(degree) {
    var poly = [1];
    for (var d = 0; d < degree; d++) {
      var next = new Array(poly.length + 1).fill(0);
      for (var i = 0; i < poly.length; i++) {
        next[i] ^= poly[i];                       // x * poly[i]
        next[i + 1] ^= gfMul(poly[i], EXP[d]);    // (alpha^d) * poly[i]
      }
      poly = next;
    }
    return poly;
  }

  // Divide (data followed by ecLen zeros) by the generator; return the remainder.
  function rsEncode(data, ecLen) {
    var gen = rsGenerator(ecLen);
    var res = data.slice();
    for (var i = 0; i < ecLen; i++) res.push(0);
    for (var i = 0; i < data.length; i++) {
      var coef = res[i];
      if (coef !== 0) {
        for (var j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], coef);
      }
    }
    return res.slice(data.length); // last ecLen codewords
  }

  // ---- Version tables for ECC level M (versions 1-7; equal-size blocks) ----
  var DATA_CODEWORDS = { 1: 16, 2: 28, 3: 44, 4: 64, 5: 86, 6: 108, 7: 124 };
  var EC_PER_BLOCK   = { 1: 10, 2: 16, 3: 26, 4: 18, 5: 24, 6: 16,  7: 18  };
  var NUM_BLOCKS     = { 1: 1,  2: 1,  3: 1,  4: 2,  5: 2,  6: 4,   7: 4   };
  var ALIGN_POS      = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38] };

  // ---- BCH for the 15-bit format info ----
  var G15 = 0x537;        // 0b10100110111
  var G15_MASK = 0x5412;  // 0b101010000010010
  function bchDigit(v) { var d = 0; while (v !== 0) { d++; v >>>= 1; } return d; }
  function formatBits(maskPattern) {
    // EC level M => 2-bit indicator 00; data = (ecBits << 3) | mask = mask.
    var data = maskPattern & 0x7;
    var d = data << 10;
    while (bchDigit(d) - bchDigit(G15) >= 0) d ^= (G15 << (bchDigit(d) - bchDigit(G15)));
    return ((data << 10) | d) ^ G15_MASK;
  }

  // ---- UTF-8 encode ----
  function utf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c >= 0xd800 && c < 0xdc00) {
        var c2 = str.charCodeAt(++i);
        var cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }

  // ---- Encode payload to interleaved (data + EC) codewords ----
  function encode(text) {
    var data = utf8Bytes(text);
    var version = 0;
    for (var v = 1; v <= 7; v++) {
      // header = 4 (mode) + 8 (char count) bits
      if (4 + 8 + 8 * data.length <= DATA_CODEWORDS[v] * 8) { version = v; break; }
    }
    if (!version) throw new Error('QR: payload too long for version<=7 (' + data.length + ' bytes)');

    var totalData = DATA_CODEWORDS[version];
    var bits = [];
    function put(num, len) { for (var i = len - 1; i >= 0; i--) bits.push((num >>> i) & 1); }

    put(0x4, 4);              // byte mode indicator
    put(data.length, 8);      // char count (8-bit for versions 1-9)
    for (var i = 0; i < data.length; i++) put(data[i], 8);

    var cap = totalData * 8;
    put(0, Math.min(4, cap - bits.length));       // terminator (up to 4 zero bits)
    while (bits.length % 8 !== 0) bits.push(0);    // pad to byte boundary

    var codewords = [];
    for (var i = 0; i < bits.length; i += 8) {
      var b = 0;
      for (var k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
      codewords.push(b);
    }
    var pad = [0xEC, 0x11], pi = 0;
    while (codewords.length < totalData) codewords.push(pad[pi++ % 2]);

    var numBlocks = NUM_BLOCKS[version];
    var perBlock = totalData / numBlocks;
    var ecLen = EC_PER_BLOCK[version];
    var dataBlocks = [], ecBlocks = [];
    for (var bb = 0; bb < numBlocks; bb++) {
      var blk = codewords.slice(bb * perBlock, (bb + 1) * perBlock);
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecLen));
    }
    var out = [];
    for (var i = 0; i < perBlock; i++) for (var bb = 0; bb < numBlocks; bb++) out.push(dataBlocks[bb][i]);
    for (var i = 0; i < ecLen; i++) for (var bb = 0; bb < numBlocks; bb++) out.push(ecBlocks[bb][i]);
    return { version: version, codewords: out };
  }

  // ---- Data-masking predicates ----
  function maskFn(pattern, row, col) {
    switch (pattern) {
      case 0: return (row + col) % 2 === 0;
      case 1: return row % 2 === 0;
      case 2: return col % 3 === 0;
      case 3: return (row + col) % 3 === 0;
      case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
      case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
      case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
      case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
      default: return false;
    }
  }

  // ---- Build a full matrix for one mask pattern ----
  function buildMatrix(version, codewords, maskPattern) {
    var dim = 17 + 4 * version;
    var m = [], reserved = [];
    for (var r = 0; r < dim; r++) { m.push(new Array(dim).fill(null)); reserved.push(new Array(dim).fill(false)); }
    function setFn(r, c, val) { m[r][c] = val; reserved[r][c] = true; }

    // Finder patterns (with their light separator ring) at the three corners.
    function finder(fr, fc) {
      for (var i = -1; i <= 7; i++) for (var j = -1; j <= 7; j++) {
        var rr = fr + i, cc = fc + j;
        if (rr < 0 || rr >= dim || cc < 0 || cc >= dim) continue;
        var dark = (i >= 0 && i <= 6 && (j === 0 || j === 6)) ||
                   (j >= 0 && j <= 6 && (i === 0 || i === 6)) ||
                   (i >= 2 && i <= 4 && j >= 2 && j <= 4);
        setFn(rr, cc, dark);
      }
    }
    finder(0, 0); finder(0, dim - 7); finder(dim - 7, 0);

    // Timing patterns.
    for (var i = 8; i < dim - 8; i++) {
      if (!reserved[6][i]) setFn(6, i, i % 2 === 0);
      if (!reserved[i][6]) setFn(i, 6, i % 2 === 0);
    }

    // Alignment patterns (skip any whose centre overlaps a finder).
    var pos = ALIGN_POS[version];
    for (var a = 0; a < pos.length; a++) for (var b = 0; b < pos.length; b++) {
      var pr = pos[a], pc = pos[b];
      if (reserved[pr][pc]) continue;
      for (var i = -2; i <= 2; i++) for (var j = -2; j <= 2; j++) {
        setFn(pr + i, pc + j, Math.max(Math.abs(i), Math.abs(j)) !== 1);
      }
    }

    // Dark module (always present).
    setFn(4 * version + 9, 8, true);

    // Reserve the 15 format-info cells (two copies) as placeholders so data
    // placement skips them; real bits are written by setFormat() after masking.
    (function reserveFormat() {
      for (var i = 0; i < 15; i++) {
        var r1 = (i < 6) ? i : (i < 8 ? i + 1 : dim - 15 + i);
        if (m[r1][8] === null) { m[r1][8] = false; reserved[r1][8] = true; }
        var c1 = (i < 8) ? dim - i - 1 : (i < 9 ? 15 - i : 15 - i - 1);
        if (m[8][c1] === null) { m[8][c1] = false; reserved[8][c1] = true; }
      }
    })();

    // Zig-zag data placement, masking inline (Arase mapData).
    var inc = -1, row = dim - 1, bitIndex = 7, byteIndex = 0;
    for (var col = dim - 1; col > 0; col -= 2) {
      if (col === 6) col--; // skip the vertical timing column
      while (true) {
        for (var c = 0; c < 2; c++) {
          var cc = col - c;
          if (m[row][cc] === null) {
            var dark = false;
            if (byteIndex < codewords.length) dark = ((codewords[byteIndex] >>> bitIndex) & 1) === 1;
            if (maskFn(maskPattern, row, cc)) dark = !dark;
            m[row][cc] = dark;
            bitIndex--;
            if (bitIndex === -1) { byteIndex++; bitIndex = 7; }
          }
        }
        row += inc;
        if (row < 0 || row >= dim) { row -= inc; inc = -inc; break; }
      }
    }

    // Write the real format-info bits for this mask.
    (function setFormat() {
      var bits = formatBits(maskPattern);
      for (var i = 0; i < 15; i++) {
        var bit = ((bits >> i) & 1) === 1;
        var r1 = (i < 6) ? i : (i < 8 ? i + 1 : dim - 15 + i);
        m[r1][8] = bit;
        var c1 = (i < 8) ? dim - i - 1 : (i < 9 ? 15 - i : 15 - i - 1);
        m[8][c1] = bit;
      }
    })();

    return m;
  }

  // ---- Mask penalty scoring (pick the lowest-penalty mask) ----
  function lostPoint(m) {
    var n = m.length, lost = 0, i, j;
    // Rule 1: runs of >=5 same-colour modules in each row and column.
    for (i = 0; i < n; i++) {
      for (var dir = 0; dir < 2; dir++) {
        var prev = null, run = 0;
        for (j = 0; j < n; j++) {
          var v = dir === 0 ? m[i][j] : m[j][i];
          if (v === prev) run++;
          else { if (run >= 5) lost += 3 + (run - 5); prev = v; run = 1; }
        }
        if (run >= 5) lost += 3 + (run - 5);
      }
    }
    // Rule 2: 2x2 blocks of one colour.
    for (i = 0; i < n - 1; i++) for (j = 0; j < n - 1; j++) {
      var cnt = (m[i][j] ? 1 : 0) + (m[i + 1][j] ? 1 : 0) + (m[i][j + 1] ? 1 : 0) + (m[i + 1][j + 1] ? 1 : 0);
      if (cnt === 0 || cnt === 4) lost += 3;
    }
    // Rule 3: 1:1:3:1:1 finder-like pattern in rows and columns.
    function seq(get, len) {
      for (var k = 0; k < len - 6; k++) {
        if (get(k) && !get(k + 1) && get(k + 2) && get(k + 3) && get(k + 4) && !get(k + 5) && get(k + 6)) lost += 40;
      }
    }
    for (i = 0; i < n; i++) { (function (row) { seq(function (k) { return m[row][k]; }, n); })(i); }
    for (j = 0; j < n; j++) { (function (col) { seq(function (k) { return m[k][col]; }, n); })(j); }
    // Rule 4: overall dark-module ratio deviation from 50%.
    var dark = 0;
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) if (m[i][j]) dark++;
    lost += Math.floor(Math.abs(100 * dark / (n * n) - 50) / 5) * 10;
    return lost;
  }

  function generate(text) {
    var enc = encode(text);
    var best = null, bestPenalty = Infinity;
    for (var mask = 0; mask < 8; mask++) {
      var mm = buildMatrix(enc.version, enc.codewords, mask);
      var p = lostPoint(mm);
      if (p < bestPenalty) { bestPenalty = p; best = mm; }
    }
    return best;
  }

  function generateSvg(text, opts) {
    opts = opts || {};
    var scale = opts.scale || 8;
    var quiet = opts.quiet == null ? 4 : opts.quiet;
    var dark = opts.dark || '#1a1a3e';
    var light = opts.light || '#ffffff';
    var m = generate(text);
    var n = m.length;
    var size = (n + 2 * quiet) * scale;
    var rects = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) {
      if (m[r][c]) rects += '<rect x="' + ((c + quiet) * scale) + '" y="' + ((r + quiet) * scale) + '" width="' + scale + '" height="' + scale + '"/>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges" role="img" aria-label="QR code">' +
      '<rect width="' + size + '" height="' + size + '" fill="' + light + '"/>' +
      '<g fill="' + dark + '">' + rects + '</g></svg>';
  }

  var QR = { generate: generate, generateSvg: generateSvg };
  if (typeof module !== 'undefined' && module.exports) module.exports = QR;
  root.QR = QR;
})(typeof self !== 'undefined' ? self : this);
