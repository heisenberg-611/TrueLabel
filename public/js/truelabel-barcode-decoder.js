/**
 * TrueLabel Pure-JS 1D Barcode Scanline Decoder & OCR Candidate Parser (Zero External Dependencies)
 * - Decodes EAN-13, UPC-A, EAN-8, and Code-128 (A/B/C) directly from Canvas ImageData
 *   across all browsers (Safari, Firefox, Brave, Chrome) without requiring BarcodeDetector or network.
 * - Uses edge-to-similar-edge (T1/T2) + normalized run matching for ink-spread/blur resilience,
 *   module-width continuity checks, quiet-zone enforcement, and multi-scanline consensus.
 * - Optimized with reusable TypedArray buffers and integer luminance fast paths for low-config devices.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TrueLabelBarcodeDecoder = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EAN_L_CODES = [
    '0001101', '0011001', '0010011', '0111101', '0100011',
    '0110001', '0101111', '0111011', '0110111', '0001011',
  ];
  var EAN_G_CODES = [
    '0100111', '0110011', '0011011', '0100001', '0011101',
    '0111001', '0000101', '0010001', '0001001', '0010111',
  ];
  var EAN_R_CODES = [
    '1110010', '1100110', '1101100', '1000010', '1011100',
    '1001110', '1010000', '1000100', '1001000', '1110100',
  ];
  var EAN13_PARITY = [
    'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
    'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
  ];

  var CODE128_PATTERNS = [
    '11011001100', '11001101100', '11001100110', '10010011000', '10010001100',
    '10001001100', '10011001000', '10011000100', '10001100100', '11001001000',
    '11001000100', '11000100100', '10110011100', '10011011100', '10011001110',
    '10111001100', '10011101100', '10011100110', '11001110010', '11001011100',
    '11001001110', '11011100100', '11001110100', '11101101110', '11101001100',
    '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
    '11011011000', '11011000110', '11000110110', '10100011000', '10001011000',
    '10001000110', '10110001000', '10001101000', '10001100010', '11010001000',
    '11000101000', '11000100010', '10110111000', '10110001110', '10001101110',
    '10111011000', '10111000110', '10001110110', '11101110110', '11010001110',
    '11000101110', '11011101000', '11011100010', '11011101110', '11101011000',
    '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
    '11101111010', '11001000010', '11110001010', '10100110000', '10100001100',
    '10010110000', '10010000110', '10000101100', '10000100110', '10110010000',
    '10110000100', '10011010000', '10011000010', '10000110100', '10000110010',
    '11000010010', '11001010000', '11110111010', '11000010100', '10001111010',
    '10100111100', '10010111100', '10010011110', '10111100100', '10011110100',
    '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
    '11011110110', '11110110110', '10101111000', '10100011110', '10001011110',
    '10111101000', '10111100010', '11110101000', '11110100010', '10111011110',
    '10111101110', '11101011110', '11110101110', '11010000100', '11010010000',
    '11010011100', '1100011101011',
  ];

  function bitstringToRuns(bits) {
    var runs = [];
    var i = 0;
    while (i < bits.length) {
      var ch = bits.charAt(i);
      var j = i + 1;
      while (j < bits.length && bits.charAt(j) === ch) j++;
      runs.push(j - i);
      i = j;
    }
    return runs;
  }

  function buildEanEntry(runs) {
    return {
      runs: runs,
      t1: (runs[0] + runs[1]) / 7,
      t2: (runs[1] + runs[2]) / 7,
    };
  }

  var EAN_L_RUNS = EAN_L_CODES.map(bitstringToRuns);
  var EAN_G_RUNS = EAN_G_CODES.map(bitstringToRuns);
  var EAN_R_RUNS = EAN_R_CODES.map(bitstringToRuns);
  var EAN_L_META = EAN_L_RUNS.map(buildEanEntry);
  var EAN_G_META = EAN_G_RUNS.map(buildEanEntry);
  var EAN_R_META = EAN_R_RUNS.map(buildEanEntry);
  var CODE128_RUNS = CODE128_PATTERNS.map(bitstringToRuns);

  // Reusable TypedArray scratch buffers to avoid GC pressure on low-config devices
  var workBuf = {
    len: 0,
    lum: null,
    prefix: null,
    thresholds: null,
    runs: null,
    barFlags: null,
  };

  function ensureWorkBuffers(len) {
    if (workBuf.len < len) {
      workBuf.len = len;
      workBuf.lum = new Float32Array(len);
      workBuf.prefix = new Float32Array(len + 1);
      workBuf.thresholds = new Float32Array(len);
      workBuf.runs = new Int32Array(len);
      workBuf.barFlags = new Uint8Array(len);
    }
    return workBuf;
  }

  // --- Shared Normalization, GS1 Validation, & OCR Candidate Parser ---

  function normalizeBarcode(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().replace(/[\s\-_().\u200B-\u200D\uFEFF]+/g, '');
  }

  function isValidGs1CheckDigit(digits) {
    if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) return false;
    var checkDigit = Number(digits.charAt(digits.length - 1));
    var sum = 0;
    for (var i = digits.length - 2, pos = 0; i >= 0; i--, pos++) {
      sum += Number(digits.charAt(i)) * (pos % 2 === 0 ? 3 : 1);
    }
    return (10 - (sum % 10)) % 10 === checkDigit;
  }

  function detectFormat(digits) {
    if (!digits) return 'NUMERIC';
    if (digits.length === 13) return 'EAN-13';
    if (digits.length === 12) return 'UPC-A';
    if (digits.length === 8) return 'EAN-8';
    if (digits.length === 14) return 'GTIN-14';
    return 'NUMERIC';
  }

  function isPlausibleBarcodeGrouping(token) {
    var groups = token.trim().split(/[ -]+/).filter(Boolean);
    if (groups.length <= 1) return true;
    if (groups.length > 4) return false;
    for (var i = 1; i < groups.length - 1; i++) {
      if (groups[i].length < 3) return false;
    }
    var shortGroups = 0;
    for (var j = 0; j < groups.length; j++) {
      if (groups[j].length <= 2) shortGroups++;
    }
    return shortGroups <= 2;
  }

  function extractBarcodeCandidates(ocrText) {
    if (!ocrText || typeof ocrText !== 'string') return [];

    var candidateMeta = Object.create(null);

    function recordCandidate(digits, groupedBonus, trimmedPenalty, contextPenalty) {
      var prev = candidateMeta[digits];
      if (!prev) {
        candidateMeta[digits] = {
          groupedBonus: groupedBonus,
          trimmedPenalty: trimmedPenalty,
          contextPenalty: contextPenalty,
        };
      } else {
        if (groupedBonus > prev.groupedBonus) prev.groupedBonus = groupedBonus;
        if (trimmedPenalty < prev.trimmedPenalty) prev.trimmedPenalty = trimmedPenalty;
        if (contextPenalty < prev.contextPenalty) prev.contextPenalty = contextPenalty;
      }
    }

    var metadataLinePattern =
      /\b(exp|expiry|best\s*before|use\s*by|mfg|lot|batch|kcal|calories|sodium|protein|carb|sugar|tel|fax|phone)\b/i;

    var lines = ocrText.split(/\r?\n/);
    for (var l = 0; l < lines.length; l++) {
      var rawLine = lines[l];
      // Mask explicit slash/dot dates (e.g. 12/08/2026 or 12.08.2026)
      var line = rawLine.replace(/\b\d{1,4}[./-]\d{1,2}[./-]\d{2,4}\b/g, ' ');
      var hasMeta = metadataLinePattern.test(rawLine);
      var ctxPen = hasMeta ? 15 : 0;

      // Browser-safe (no lookbehind) structured digit groupings separated by single space or hyphen
      var groupedMatches = line.match(/\b\d+(?:[ -]\d+){1,3}\b/g) || [];
      for (var g = 0; g < groupedMatches.length; g++) {
        var match = groupedMatches[g];
        if (!isPlausibleBarcodeGrouping(match)) continue;
        var digitsOnly = match.replace(/\D/g, '');
        if (digitsOnly.length >= 8 && digitsOnly.length <= 14) {
          recordCandidate(digitsOnly, 15, 0, ctxPen);
        } else if (digitsOnly.length >= 15 && digitsOnly.length <= 16) {
          var wins = [13, 12];
          for (var w = 0; w < wins.length; w++) {
            var winLen = wins[w];
            for (var i = 0; i <= digitsOnly.length - winLen; i++) {
              var slice = digitsOnly.slice(i, i + winLen);
              if (isValidGs1CheckDigit(slice)) {
                recordCandidate(slice, 0, 15, ctxPen);
              }
            }
          }
        }
      }

      var contiguous = line.match(/\b\d{8,16}\b/g) || [];
      for (var c = 0; c < contiguous.length; c++) {
        var digits = contiguous[c];
        if (digits.length <= 14) {
          recordCandidate(digits, 0, 0, ctxPen);
        } else {
          var cWins = [13, 12];
          for (var cw = 0; cw < cWins.length; cw++) {
            var cLen = cWins[cw];
            for (var ci = 0; ci <= digits.length - cLen; ci++) {
              var cSlice = digits.slice(ci, ci + cLen);
              if (isValidGs1CheckDigit(cSlice)) {
                recordCandidate(cSlice, 0, 15, ctxPen);
              }
            }
          }
        }
      }
    }

    var keys = Object.keys(candidateMeta);
    var candidates = [];
    for (var k = 0; k < keys.length; k++) {
      var code = keys[k];
      var meta = candidateMeta[code];
      var gs1Valid = isValidGs1CheckDigit(code);
      var format = detectFormat(code);
      var score = gs1Valid ? 110 : 20;
      if (code.length === 13) score += 30;
      else if (code.length === 12) score += 25;
      else if (code.length === 14) score += 15;
      else if (code.length === 8) score += 10;

      score += meta.groupedBonus;
      score -= meta.trimmedPenalty;
      if (!gs1Valid) score -= meta.contextPenalty;

      candidates.push({
        barcode: code,
        format: format,
        gs1Valid: gs1Valid,
        score: score,
      });
    }

    return candidates.sort(function (a, b) {
      return b.score - a.score;
    });
  }

  // --- Pure-JS 1D Scanline Decoder ---

  function hasQuietZones(runs, barFlags, runCount, startBarIdx, endBarIdx, modWidth) {
    var minQuiet = Math.max(3, modWidth * 3.5);
    if (startBarIdx <= 0) return false;
    if (barFlags[startBarIdx - 1] || runs[startBarIdx - 1] < minQuiet) {
      return false;
    }
    var afterIdx = endBarIdx + 1;
    if (afterIdx >= runCount) return false;
    if (barFlags[afterIdx] || runs[afterIdx] < minQuiet) {
      return false;
    }
    return true;
  }

  function patternDistance(runs, offset, patternRuns, moduleCount) {
    var total = 0;
    var len = patternRuns.length;
    for (var k = 0; k < len; k++) {
      total += runs[offset + k];
    }
    if (total <= 0) return { avgErr: 99, maxErr: 99, total: 0 };

    var totalErr = 0;
    var maxErr = 0;
    for (var m = 0; m < len; m++) {
      var actualNorm = runs[offset + m] / total;
      var expectedNorm = patternRuns[m] / moduleCount;
      var diff = Math.abs(actualNorm - expectedNorm);
      totalErr += diff;
      if (diff > maxErr) maxErr = diff;
    }
    return { avgErr: totalErr, maxErr: maxErr, total: total };
  }

  function matchEanDigit(runs, offset, tables, expectedDigitW) {
    var r0 = runs[offset];
    var r1 = runs[offset + 1];
    var r2 = runs[offset + 2];
    var r3 = runs[offset + 3];
    var total = r0 + r1 + r2 + r3;
    if (total <= 0) return null;
    if (expectedDigitW > 0 && (total < expectedDigitW * 0.62 || total > expectedDigitW * 1.58)) {
      return null;
    }

    var n0 = r0 / total;
    var n1 = r1 / total;
    var n2 = r2 / total;
    var n3 = r3 / total;
    var t1 = n0 + n1;
    var t2 = n1 + n2;

    var bestDigit = -1;
    var bestParity = '';
    var bestScore = 99;
    var bestAvgErr = 99;

    for (var t = 0; t < tables.length; t++) {
      var tbl = tables[t];
      var meta = tbl.meta;
      for (var d = 0; d < 10; d++) {
        var entry = meta[d];
        var tErr = Math.abs(t1 - entry.t1) + Math.abs(t2 - entry.t2);
        if (tErr > 0.17) continue;

        var pr = entry.runs;
        var e0 = Math.abs(n0 - pr[0] / 7);
        var e1 = Math.abs(n1 - pr[1] / 7);
        var e2 = Math.abs(n2 - pr[2] / 7);
        var e3 = Math.abs(n3 - pr[3] / 7);
        var maxErr = e0;
        if (e1 > maxErr) maxErr = e1;
        if (e2 > maxErr) maxErr = e2;
        if (e3 > maxErr) maxErr = e3;
        if (maxErr > 0.15) continue;

        var avgErr = e0 + e1 + e2 + e3;
        if (avgErr > 0.31) continue;

        var combined = avgErr * 0.65 + tErr * 0.55;
        if (combined < bestScore) {
          bestScore = combined;
          bestAvgErr = avgErr;
          bestDigit = d;
          bestParity = tbl.parity;
        }
      }
    }

    if (bestDigit === -1) return null;
    return { digit: bestDigit, parity: bestParity, err: bestAvgErr, width: total };
  }

  function checkUniformGuard(runs, offset, count, expectedMod) {
    var sum = 0;
    for (var i = 0; i < count; i++) sum += runs[offset + i];
    var unit = sum / count;
    if (unit < 0.8) return false;
    if (expectedMod > 0 && (unit < expectedMod * 0.56 || unit > expectedMod * 1.85)) {
      return false;
    }
    for (var j = 0; j < count; j++) {
      var r = runs[offset + j];
      if (r < unit * 0.45 || r > unit * 1.75) return false;
    }
    return true;
  }

  var EAN_LEFT_TABLES = [
    { parity: 'L', meta: EAN_L_META },
    { parity: 'G', meta: EAN_G_META },
  ];
  var EAN_LEFT_L_ONLY = [{ parity: 'L', meta: EAN_L_META }];
  var EAN_RIGHT_TABLES = [{ parity: 'R', meta: EAN_R_META }];

  function decodeEanRuns(runs, barFlags, runCount, startOffset) {
    // Try EAN-13 / UPC-A (59 runs: 3 + 24 + 5 + 24 + 3)
    if (startOffset + 59 <= runCount) {
      if (checkUniformGuard(runs, startOffset, 3, 0)) {
        var guardMod = (runs[startOffset] + runs[startOffset + 1] + runs[startOffset + 2]) / 3;
        if (hasQuietZones(runs, barFlags, runCount, startOffset, startOffset + 58, guardMod)) {
          var pos = startOffset + 3;
          var expectedW = guardMod * 7;
          var leftDigits = '';
          var lg = '';
          var errSum = 0;
          var validLeft = true;
          for (var i = 0; i < 6; i++) {
            var m = matchEanDigit(runs, pos, EAN_LEFT_TABLES, expectedW);
            if (!m) {
              validLeft = false;
              break;
            }
            leftDigits += String(m.digit);
            lg += m.parity;
            errSum += m.err;
            expectedW = expectedW * 0.6 + m.width * 0.4;
            pos += 4;
          }
          if (validLeft) {
            var firstDigit = EAN13_PARITY.indexOf(lg);
            if (firstDigit !== -1 && checkUniformGuard(runs, pos, 5, expectedW / 7)) {
              var centerMod = (runs[pos] + runs[pos + 1] + runs[pos + 2] + runs[pos + 3] + runs[pos + 4]) / 5;
              expectedW = (expectedW + centerMod * 7) * 0.5;
              pos += 5;
              var rightDigits = '';
              var validRight = true;
              for (var j = 0; j < 6; j++) {
                var mr = matchEanDigit(runs, pos, EAN_RIGHT_TABLES, expectedW);
                if (!mr) {
                  validRight = false;
                  break;
                }
                rightDigits += String(mr.digit);
                errSum += mr.err;
                expectedW = expectedW * 0.6 + mr.width * 0.4;
                pos += 4;
              }
              if (validRight && checkUniformGuard(runs, pos, 3, expectedW / 7)) {
                var code13 = String(firstDigit) + leftDigits + rightDigits;
                if (isValidGs1CheckDigit(code13)) {
                  return {
                    barcode: code13,
                    format: 'EAN-13',
                    gs1Valid: true,
                    err: errSum / 12,
                  };
                }
              }
            }
          }
        }
      }
    }

    // Try EAN-8 (43 runs: 3 + 16 + 5 + 16 + 3)
    if (startOffset + 43 <= runCount) {
      if (checkUniformGuard(runs, startOffset, 3, 0)) {
        var guard8 = (runs[startOffset] + runs[startOffset + 1] + runs[startOffset + 2]) / 3;
        if (hasQuietZones(runs, barFlags, runCount, startOffset, startOffset + 42, guard8)) {
          var pos8 = startOffset + 3;
          var expectedW8 = guard8 * 7;
          var left8 = '';
          var errSum8 = 0;
          var okL8 = true;
          for (var a = 0; a < 4; a++) {
            var m8 = matchEanDigit(runs, pos8, EAN_LEFT_L_ONLY, expectedW8);
            if (!m8) {
              okL8 = false;
              break;
            }
            left8 += String(m8.digit);
            errSum8 += m8.err;
            expectedW8 = expectedW8 * 0.6 + m8.width * 0.4;
            pos8 += 4;
          }
          if (okL8 && checkUniformGuard(runs, pos8, 5, expectedW8 / 7)) {
            var centerMod8 = (runs[pos8] + runs[pos8 + 1] + runs[pos8 + 2] + runs[pos8 + 3] + runs[pos8 + 4]) / 5;
            expectedW8 = (expectedW8 + centerMod8 * 7) * 0.5;
            pos8 += 5;
            var right8 = '';
            var okR8 = true;
            for (var b = 0; b < 4; b++) {
              var mr8 = matchEanDigit(runs, pos8, EAN_RIGHT_TABLES, expectedW8);
              if (!mr8) {
                okR8 = false;
                break;
              }
              right8 += String(mr8.digit);
              errSum8 += mr8.err;
              expectedW8 = expectedW8 * 0.6 + mr8.width * 0.4;
              pos8 += 4;
            }
            if (okR8 && checkUniformGuard(runs, pos8, 3, expectedW8 / 7)) {
              var code8 = left8 + right8;
              if (isValidGs1CheckDigit(code8)) {
                return {
                  barcode: code8,
                  format: 'EAN-8',
                  gs1Valid: true,
                  err: errSum8 / 8,
                };
              }
            }
          }
        }
      }
    }

    return null;
  }

  function matchCode128Symbol(runs, offset, runCount, expectedModWidth) {
    if (offset + 6 > runCount) return null;
    var symTotal = 0;
    for (var k = 0; k < 6; k++) symTotal += runs[offset + k];
    var symMod = symTotal / 11;
    if (expectedModWidth > 0 && (symMod < expectedModWidth * 0.6 || symMod > expectedModWidth * 1.6)) {
      return null;
    }

    var bestSym = -1;
    var bestErr = 99;
    for (var s = 0; s <= 105; s++) {
      var pat = CODE128_RUNS[s];
      var totalErr = 0;
      var maxErr = 0;
      for (var m = 0; m < 6; m++) {
        var diff = Math.abs(runs[offset + m] / symTotal - pat[m] / 11);
        totalErr += diff;
        if (diff > maxErr) maxErr = diff;
      }
      if (maxErr <= 0.13 && totalErr < bestErr) {
        bestErr = totalErr;
        bestSym = s;
      }
    }
    if (bestSym === -1 || bestErr > 0.29) return null;
    return { sym: bestSym, modWidth: symMod, err: bestErr };
  }

  function decodeCode128Runs(runs, barFlags, runCount, startOffset) {
    if (startOffset + 31 > runCount) return null;
    if (startOffset <= 0 || barFlags[startOffset - 1]) return null;

    // Match Start A (103), Start B (104), or Start C (105)
    var dA = patternDistance(runs, startOffset, CODE128_RUNS[103], 11);
    var dB = patternDistance(runs, startOffset, CODE128_RUNS[104], 11);
    var dC = patternDistance(runs, startOffset, CODE128_RUNS[105], 11);

    var startSym = -1;
    var bestStartErr = 0.31;
    var startTotal = 0;
    var candidatesStart = [
      { sym: 104, dist: dB },
      { sym: 105, dist: dC },
      { sym: 103, dist: dA },
    ];
    for (var cs = 0; cs < candidatesStart.length; cs++) {
      var cand = candidatesStart[cs];
      if (cand.dist.avgErr <= bestStartErr && cand.dist.maxErr <= 0.125) {
        bestStartErr = cand.dist.avgErr;
        startSym = cand.sym;
        startTotal = cand.dist.total;
      }
    }
    if (startSym === -1) return null;

    var curModWidth = startTotal / 11;
    // Enforce left quiet zone BEFORE decoding payload symbols (huge CPU savings + stops interior noise)
    if (runs[startOffset - 1] < Math.max(3, curModWidth * 3.5)) {
      return null;
    }

    var pos = startOffset + 6;
    var syms = [];
    var errSum = bestStartErr;
    var foundStop = false;

    while (pos + 7 <= runCount && syms.length < 40) {
      if (syms.length >= 4) {
        var dStop = patternDistance(runs, pos, CODE128_RUNS[106], 13);
        var stopModWidth = dStop.total / 13;
        if (
          dStop.avgErr <= 0.29 &&
          dStop.maxErr <= 0.13 &&
          stopModWidth > curModWidth * 0.55 &&
          stopModWidth < curModWidth * 1.8 &&
          hasQuietZones(runs, barFlags, runCount, startOffset, pos + 6, curModWidth)
        ) {
          var candidateCheckSym = syms[syms.length - 1];
          var checkWithoutLast = startSym;
          for (var c = 0; c < syms.length - 1; c++) {
            checkWithoutLast += syms[c] * (c + 1);
          }
          if (checkWithoutLast % 103 === candidateCheckSym) {
            foundStop = true;
            break;
          }
        }
      }

      var symMatch = matchCode128Symbol(runs, pos, runCount, curModWidth);
      if (!symMatch) break;
      syms.push(symMatch.sym);
      errSum += symMatch.err;
      curModWidth = curModWidth * 0.65 + symMatch.modWidth * 0.35;
      pos += 6;
    }

    if (!foundStop || syms.length < 4) return null;
    var dataSyms = syms.slice(0, syms.length - 1);

    var mode = startSym === 105 ? 'C' : startSym === 103 ? 'A' : 'B';
    var out = '';
    for (var k = 0; k < dataSyms.length; k++) {
      var val = dataSyms[k];
      if (val === 99 && mode !== 'C') {
        mode = 'C';
      } else if (val === 100 && mode !== 'B') {
        mode = 'B';
      } else if (val === 101 && mode !== 'A') {
        mode = 'A';
      } else if (val >= 103) {
        // Control symbol
      } else if (mode === 'C') {
        if (val >= 0 && val <= 99) {
          out += val < 10 ? '0' + String(val) : String(val);
        }
      } else {
        if (val >= 0 && val <= 94) {
          out += String.fromCharCode(val + 32);
        }
      }
    }

    var clean = out.trim();
    if (!/^\d{6,20}$/.test(clean)) return null;
    return {
      barcode: clean,
      format: 'CODE-128',
      gs1Valid: isValidGs1CheckDigit(clean),
      err: errSum / (syms.length + 1),
    };
  }

  function extractRunsIntoBuffers(lumRow, len, thresholds, invert, runs, barFlags) {
    var count = 0;
    var curIsBar = invert ? (lumRow[0] > thresholds[0] ? 1 : 0) : (lumRow[0] < thresholds[0] ? 1 : 0);
    var curLen = 1;
    for (var i = 1; i < len; i++) {
      var isBar = invert ? (lumRow[i] > thresholds[i] ? 1 : 0) : (lumRow[i] < thresholds[i] ? 1 : 0);
      if (isBar === curIsBar) {
        curLen++;
      } else {
        runs[count] = curLen;
        barFlags[count] = curIsBar;
        count++;
        curIsBar = isBar;
        curLen = 1;
      }
    }
    runs[count] = curLen;
    barFlags[count] = curIsBar;
    count++;
    return count;
  }

  function fillThresholdsFromPrefix(prefix, len, globalMid, localWeight, thresholdsOut) {
    var lw = localWeight;
    var gw = 1 - lw;
    var halfWin = Math.max(16, Math.floor(len / 14));
    for (var x = 0; x < len; x++) {
      var a = x - halfWin;
      if (a < 0) a = 0;
      var b = x + halfWin + 1;
      if (b > len) b = len;
      var localMean = (prefix[b] - prefix[a]) / (b - a);
      thresholdsOut[x] = localMean * lw + globalMid * gw;
    }
  }

  function tryDecodeWithThresholds(lumRow, len, buf) {
    var runs = buf.runs;
    var barFlags = buf.barFlags;
    var thresholds = buf.thresholds;

    for (var pass = 0; pass < 2; pass++) {
      var invert = pass === 1;
      var runCount = extractRunsIntoBuffers(lumRow, len, thresholds, invert, runs, barFlags);
      if (runCount < 35) continue;

      // Forward scan (left to right): check EAN first (O(1) guard), then Code-128
      for (var i = 1; i < runCount; i++) {
        if (!barFlags[i] || runs[i - 1] < 3) continue;
        var resEan = decodeEanRuns(runs, barFlags, runCount, i);
        if (resEan) return resEan;
        var res128 = decodeCode128Runs(runs, barFlags, runCount, i);
        if (res128) return res128;
      }

      // Reverse scan in-place (right to left for 180-degree upside-down barcodes)
      for (var l = 0, r = runCount - 1; l < r; l++, r--) {
        var tmpR = runs[l];
        runs[l] = runs[r];
        runs[r] = tmpR;
        var tmpB = barFlags[l];
        barFlags[l] = barFlags[r];
        barFlags[r] = tmpB;
      }
      for (var j = 1; j < runCount; j++) {
        if (!barFlags[j] || runs[j - 1] < 3) continue;
        var revEan = decodeEanRuns(runs, barFlags, runCount, j);
        if (revEan) return revEan;
        var rev128 = decodeCode128Runs(runs, barFlags, runCount, j);
        if (rev128) return rev128;
      }
    }
    return null;
  }

  function scanRowArrayWithBuf(lumRow, len, buf) {
    var minL = 255;
    var maxL = 0;
    var prefix = buf.prefix;
    prefix[0] = 0;
    for (var i = 0; i < len; i++) {
      var v = lumRow[i];
      if (v < minL) minL = v;
      if (v > maxL) maxL = v;
      prefix[i + 1] = prefix[i] + v;
    }
    if (maxL - minL < 18) return null;

    var globalMid = (minL + maxL) * 0.5;
    fillThresholdsFromPrefix(prefix, len, globalMid, 0.65, buf.thresholds);
    var hit = tryDecodeWithThresholds(lumRow, len, buf);
    if (hit) return hit;

    // Fallback for uneven lighting / curved package shadows & glare (reusing prefix!)
    fillThresholdsFromPrefix(prefix, len, globalMid, 0.86, buf.thresholds);
    return tryDecodeWithThresholds(lumRow, len, buf);
  }

  function scanRowArray(lumRow, len) {
    var buf = ensureWorkBuffers(len);
    var hit = scanRowArrayWithBuf(lumRow, len, buf);
    if (!hit) return null;
    return {
      barcode: hit.barcode,
      format: hit.format,
      gs1Valid: hit.gs1Valid,
    };
  }

  function pixelLumWhiteBg(data, idx) {
    var a = data[idx + 3];
    if (a === 255) {
      return (data[idx] * 54 + data[idx + 1] * 183 + data[idx + 2] * 19) >> 8;
    }
    if (a === 0) return 255;
    var alpha = a / 255;
    var r = data[idx] * alpha + 255 * (1 - alpha);
    var g = data[idx + 1] * alpha + 255 * (1 - alpha);
    var b = data[idx + 2] * alpha + 255 * (1 - alpha);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function fillSmoothedHorizontalRow(data, w, h, y, lumOut) {
    var yPrev = y > 0 ? y - 1 : y;
    var yNext = y + 1 < h ? y + 1 : y;
    var base0 = yPrev * w * 4;
    var base1 = y * w * 4;
    var base2 = yNext * w * 4;
    for (var x = 0; x < w; x++) {
      var off = x * 4;
      lumOut[x] =
        (pixelLumWhiteBg(data, base0 + off) +
          pixelLumWhiteBg(data, base1 + off) +
          pixelLumWhiteBg(data, base2 + off)) /
        3;
    }
  }

  function fillSmoothedVerticalCol(data, w, h, colX, lumOut) {
    var xPrev = colX > 0 ? colX - 1 : colX;
    var xNext = colX + 1 < w ? colX + 1 : colX;
    for (var yy = 0; yy < h; yy++) {
      var rowBase = yy * w * 4;
      lumOut[yy] =
        (pixelLumWhiteBg(data, rowBase + xPrev * 4) +
          pixelLumWhiteBg(data, rowBase + colX * 4) +
          pixelLumWhiteBg(data, rowBase + xNext * 4)) /
        3;
    }
  }

  function recordVote(tracker, hit) {
    var code = hit.barcode;
    tracker.votes[code] = (tracker.votes[code] || 0) + 1;
    tracker.hitMap[code] = hit;
    if (tracker.bestErr[code] === undefined || hit.err < tracker.bestErr[code]) {
      tracker.bestErr[code] = hit.err;
    }
    if (hit.gs1Valid && tracker.votes[code] >= 2) {
      return true;
    }
    if (!hit.gs1Valid && tracker.votes[code] >= 3) {
      return true;
    }
    return false;
  }

  function pickConsensusWinner(tracker, allowSingleGs1Crisp) {
    var keys = Object.keys(tracker.votes);
    if (keys.length === 0) return null;

    keys.sort(function (a, b) {
      var ga = tracker.hitMap[a].gs1Valid ? 1 : 0;
      var gb = tracker.hitMap[b].gs1Valid ? 1 : 0;
      if (ga !== gb) return gb - ga;
      var diff = tracker.votes[b] - tracker.votes[a];
      if (diff !== 0) return diff;
      return tracker.bestErr[a] - tracker.bestErr[b];
    });

    var topCode = keys[0];
    var topHit = tracker.hitMap[topCode];
    var voteCount = tracker.votes[topCode];
    var minErr = tracker.bestErr[topCode];

    if (voteCount >= 2) {
      return {
        barcode: topHit.barcode,
        format: topHit.format,
        gs1Valid: topHit.gs1Valid,
        votes: voteCount,
        avgErr: minErr,
      };
    }

    // Single-scanline hit is accepted ONLY for GS1-valid EAN barcodes with ultra-low pattern error
    if (allowSingleGs1Crisp && topHit.gs1Valid && minErr <= 0.11) {
      return {
        barcode: topHit.barcode,
        format: topHit.format,
        gs1Valid: topHit.gs1Valid,
        votes: voteCount,
        avgErr: minErr,
      };
    }

    return null;
  }

  /**
   * Decode a 1D barcode from RGBA ImageData with consensus & quality metadata.
   */
  function decodeWithMeta(imageData, options) {
    if (!imageData || !imageData.data || !imageData.width || !imageData.height) {
      return null;
    }
    var data = imageData.data;
    var w = imageData.width;
    var h = imageData.height;
    var fastMode = Boolean(options && options.fastMode);
    var checkVertical = !options || options.checkVertical !== false;
    var includeTilt = !options || options.includeTilt !== false;

    var maxDim = w > h ? w : h;
    var buf = ensureWorkBuffers(maxDim);
    var lumH = buf.lum;
    var tracker = {
      votes: Object.create(null),
      bestErr: Object.create(null),
      hitMap: Object.create(null),
    };

    // 1. Horizontal 3-row smoothed scanlines across 6%..94% height
    var rowCount = Math.min(fastMode ? 19 : 31, h);
    for (var s = 0; s < rowCount; s++) {
      var frac = 0.06 + (0.88 * s) / Math.max(1, rowCount - 1);
      var y = Math.min(h - 1, Math.max(0, Math.floor(h * frac)));
      fillSmoothedHorizontalRow(data, w, h, y, lumH);
      var hit = scanRowArrayWithBuf(lumH, w, buf);
      if (hit && recordVote(tracker, hit)) {
        return pickConsensusWinner(tracker, true);
      }
    }

    var hWinner = pickConsensusWinner(tracker, !fastMode);
    if (hWinner) return hWinner;

    // 2. Slight-tilt diagonal scanlines around center bands for hand-held photos
    if (includeTilt) {
      var tiltOffsets = fastMode ? [-0.12, 0.12] : [-0.16, -0.08, 0.08, 0.16];
      var centerFracs = fastMode ? [0.42, 0.58] : [0.35, 0.5, 0.65];
      for (var cf = 0; cf < centerFracs.length; cf++) {
        for (var to = 0; to < tiltOffsets.length; to++) {
          var baseY = h * centerFracs[cf];
          var spanY = h * tiltOffsets[to];
          for (var tx = 0; tx < w; tx++) {
            var tFrac = tx / Math.max(1, w - 1);
            var ty = Math.min(h - 1, Math.max(0, Math.round(baseY + (tFrac - 0.5) * spanY)));
            lumH[tx] = pixelLumWhiteBg(data, (ty * w + tx) * 4);
          }
          var tHit = scanRowArrayWithBuf(lumH, w, buf);
          if (tHit && recordVote(tracker, tHit)) {
            return pickConsensusWinner(tracker, true);
          }
        }
      }
      var tWinner = pickConsensusWinner(tracker, true);
      if (tWinner) return tWinner;
    }

    // 3. Vertical orientation (90 degrees rotated, e.g. side of bottle/package)
    if (checkVertical) {
      var colCount = Math.min(fastMode ? 13 : 21, w);
      var lumV = buf.lum;
      for (var c = 0; c < colCount; c++) {
        var xFrac = 0.08 + (0.84 * c) / Math.max(1, colCount - 1);
        var colX = Math.min(w - 1, Math.max(0, Math.floor(w * xFrac)));
        fillSmoothedVerticalCol(data, w, h, colX, lumV);
        var vHit = scanRowArrayWithBuf(lumV, h, buf);
        if (vHit && recordVote(tracker, vHit)) {
          return pickConsensusWinner(tracker, true);
        }
      }
      var vWinner = pickConsensusWinner(tracker, true);
      if (vWinner) return vWinner;
    }

    return null;
  }

  /**
   * Decode a 1D barcode from RGBA ImageData (returns { barcode, format, gs1Valid } or null).
   */
  function decodeFromImageData(imageData, options) {
    var meta = decodeWithMeta(imageData, options);
    if (!meta) return null;
    return {
      barcode: meta.barcode,
      format: meta.format,
      gs1Valid: meta.gs1Valid,
    };
  }

  /**
   * Multi-frame temporal consensus tracker to eliminate single-frame barcode & OCR misreads.
   */
  function createConsensusTracker(options) {
    var barWindowMs = (options && options.barWindowMs) || 2400;
    var ocrWindowMs = (options && options.ocrWindowMs) || 4500;
    var history = [];

    function reset() {
      history = [];
    }

    function push(detection, nowTs) {
      if (!detection || !detection.barcode) {
        return { shouldLock: false, count: 0, required: 2, barcode: '' };
      }
      var now = typeof nowTs === 'number' ? nowTs : Date.now();
      var code = normalizeBarcode(detection.barcode);
      if (!code) {
        return { shouldLock: false, count: 0, required: 2, barcode: '' };
      }

      var isOcr = Boolean(detection.isOcr);
      var gs1Valid = Boolean(detection.gs1Valid);
      var votes = typeof detection.votes === 'number' ? detection.votes : 1;
      var avgErr = typeof detection.avgErr === 'number' ? detection.avgErr : 0.2;
      var ttl = isOcr ? ocrWindowMs : barWindowMs;

      history = history.filter(function (entry) {
        var entryTtl = entry.isOcr ? ocrWindowMs : barWindowMs;
        return now - entry.ts <= entryTtl;
      });

      history.push({
        barcode: code,
        isOcr: isOcr,
        gs1Valid: gs1Valid,
        votes: votes,
        ts: now,
      });

      var count = 0;
      var highVoteCount = 0;
      for (var i = 0; i < history.length; i++) {
        if (history[i].barcode === code && now - history[i].ts <= ttl) {
          count++;
          if (history[i].votes >= 3) highVoteCount++;
        }
      }

      if (isOcr) {
        if (!gs1Valid) {
          return { shouldLock: false, count: count, required: 0, barcode: code };
        }
        var requiredOcr = code.length >= 12 ? 2 : 3;
        return {
          shouldLock: count >= requiredOcr,
          count: count,
          required: requiredOcr,
          barcode: code,
        };
      }

      // Optical bar decoding: allow instant 1-frame lock only for crisp >=4-scanline GS1 EAN-13/UPC-A
      if (gs1Valid && code.length >= 12 && votes >= 4 && avgErr <= 0.09) {
        return { shouldLock: true, count: count, required: 1, barcode: code };
      }

      if (gs1Valid) {
        return { shouldLock: count >= 2, count: count, required: 2, barcode: code };
      }

      // Non-GS1 (e.g. Code-128 catalog ID): require 3 reads or 2 high-vote (>=3 scanlines) reads
      var requiredNonGs1 = highVoteCount >= 2 ? 2 : 3;
      return {
        shouldLock: count >= requiredNonGs1 || highVoteCount >= 2,
        count: count,
        required: requiredNonGs1,
        barcode: code,
      };
    }

    return {
      push: push,
      reset: reset,
    };
  }

  return {
    decodeFromImageData: decodeFromImageData,
    decodeWithMeta: decodeWithMeta,
    scanRowArray: scanRowArray,
    isValidGs1CheckDigit: isValidGs1CheckDigit,
    normalizeBarcode: normalizeBarcode,
    detectFormat: detectFormat,
    extractBarcodeCandidates: extractBarcodeCandidates,
    createConsensusTracker: createConsensusTracker,
  };
});
