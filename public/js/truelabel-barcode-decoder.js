/**
 * TrueLabel Pure-JS 1D Barcode Scanline Decoder (Zero External Dependencies)
 * Decodes EAN-13, UPC-A, EAN-8, and Code-128 (B/C) directly from Canvas ImageData
 * across all browsers (Safari, Firefox, Brave, Chrome) without requiring BarcodeDetector or network.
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

  var EAN_L_RUNS = EAN_L_CODES.map(bitstringToRuns);
  var EAN_G_RUNS = EAN_G_CODES.map(bitstringToRuns);
  var EAN_R_RUNS = EAN_R_CODES.map(bitstringToRuns);
  var CODE128_RUNS = CODE128_PATTERNS.map(bitstringToRuns);

  function isValidGs1CheckDigit(digits) {
    if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) return false;
    var checkDigit = Number(digits.charAt(digits.length - 1));
    var sum = 0;
    for (var i = digits.length - 2, pos = 0; i >= 0; i--, pos++) {
      sum += Number(digits.charAt(i)) * (pos % 2 === 0 ? 3 : 1);
    }
    return (10 - (sum % 10)) % 10 === checkDigit;
  }

  function hasQuietZones(runs, barFlags, startBarIdx, endBarIdx, modWidth) {
    var minQuiet = Math.max(2, modWidth * 2.2);
    if (startBarIdx > 0) {
      if (barFlags[startBarIdx - 1] || runs[startBarIdx - 1] < minQuiet) {
        return false;
      }
    }
    var afterIdx = endBarIdx + 1;
    if (afterIdx < runs.length) {
      if (barFlags[afterIdx] || runs[afterIdx] < minQuiet) {
        return false;
      }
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

  function matchEanDigit(runs, offset, tables) {
    var bestDigit = -1;
    var bestParity = '';
    var bestErr = 99;
    for (var t = 0; t < tables.length; t++) {
      var tbl = tables[t];
      for (var d = 0; d < 10; d++) {
        var dist = patternDistance(runs, offset, tbl.runs[d], 7);
        if (dist.avgErr < bestErr && dist.maxErr <= 0.165) {
          bestErr = dist.avgErr;
          bestDigit = d;
          bestParity = tbl.parity;
        }
      }
    }
    if (bestDigit === -1 || bestErr > 0.36) return null;
    return { digit: bestDigit, parity: bestParity, err: bestErr };
  }

  function checkUniformGuard(runs, offset, count, expectedMod) {
    var sum = 0;
    for (var i = 0; i < count; i++) sum += runs[offset + i];
    var unit = sum / count;
    if (unit < 0.8) return false;
    if (expectedMod > 0 && (unit < expectedMod * 0.55 || unit > expectedMod * 1.9)) {
      return false;
    }
    for (var j = 0; j < count; j++) {
      var r = runs[offset + j];
      if (r < unit * 0.45 || r > unit * 1.75) return false;
    }
    return true;
  }

  function decodeEanRuns(runs, barFlags, startOffset) {
    // Try EAN-13 / UPC-A (59 runs: 3 + 24 + 5 + 24 + 3)
    if (startOffset + 59 <= runs.length) {
      if (checkUniformGuard(runs, startOffset, 3, 0)) {
        var guardMod = (runs[startOffset] + runs[startOffset + 1] + runs[startOffset + 2]) / 3;
        if (hasQuietZones(runs, barFlags, startOffset, startOffset + 58, guardMod)) {
          var pos = startOffset + 3;
          var leftDigits = [];
          var lg = '';
          var validLeft = true;
          var leftTables = [
            { parity: 'L', runs: EAN_L_RUNS },
            { parity: 'G', runs: EAN_G_RUNS },
          ];
          for (var i = 0; i < 6; i++) {
            var m = matchEanDigit(runs, pos, leftTables);
            if (!m) {
              validLeft = false;
              break;
            }
            leftDigits.push(m.digit);
            lg += m.parity;
            pos += 4;
          }
          if (validLeft) {
            var firstDigit = EAN13_PARITY.indexOf(lg);
            if (firstDigit !== -1 && checkUniformGuard(runs, pos, 5, guardMod)) {
              pos += 5;
              var rightDigits = [];
              var validRight = true;
              var rightTables = [{ parity: 'R', runs: EAN_R_RUNS }];
              for (var j = 0; j < 6; j++) {
                var mr = matchEanDigit(runs, pos, rightTables);
                if (!mr) {
                  validRight = false;
                  break;
                }
                rightDigits.push(mr.digit);
                pos += 4;
              }
              if (validRight && checkUniformGuard(runs, pos, 3, guardMod)) {
                var code13 = String(firstDigit) + leftDigits.join('') + rightDigits.join('');
                if (isValidGs1CheckDigit(code13)) {
                  return {
                    barcode: code13,
                    format: 'EAN-13',
                    gs1Valid: true,
                  };
                }
              }
            }
          }
        }
      }
    }

    // Try EAN-8 (43 runs: 3 + 16 + 5 + 16 + 3)
    if (startOffset + 43 <= runs.length) {
      if (checkUniformGuard(runs, startOffset, 3, 0)) {
        var guard8 = (runs[startOffset] + runs[startOffset + 1] + runs[startOffset + 2]) / 3;
        if (hasQuietZones(runs, barFlags, startOffset, startOffset + 42, guard8)) {
          var pos8 = startOffset + 3;
          var left8 = [];
          var okL8 = true;
          var tblL8 = [{ parity: 'L', runs: EAN_L_RUNS }];
          for (var a = 0; a < 4; a++) {
            var m8 = matchEanDigit(runs, pos8, tblL8);
            if (!m8) {
              okL8 = false;
              break;
            }
            left8.push(m8.digit);
            pos8 += 4;
          }
          if (okL8 && checkUniformGuard(runs, pos8, 5, guard8)) {
            pos8 += 5;
            var right8 = [];
            var okR8 = true;
            var tblR8 = [{ parity: 'R', runs: EAN_R_RUNS }];
            for (var b = 0; b < 4; b++) {
              var mr8 = matchEanDigit(runs, pos8, tblR8);
              if (!mr8) {
                okR8 = false;
                break;
              }
              right8.push(mr8.digit);
              pos8 += 4;
            }
            if (okR8 && checkUniformGuard(runs, pos8, 3, guard8)) {
              var code8 = left8.join('') + right8.join('');
              if (isValidGs1CheckDigit(code8)) {
                return {
                  barcode: code8,
                  format: 'EAN-8',
                  gs1Valid: true,
                };
              }
            }
          }
        }
      }
    }

    return null;
  }

  function matchCode128Symbol(runs, offset) {
    if (offset + 6 > runs.length) return -1;
    var bestSym = -1;
    var bestErr = 99;
    for (var s = 0; s <= 105; s++) {
      var dist = patternDistance(runs, offset, CODE128_RUNS[s], 11);
      if (dist.avgErr < bestErr && dist.maxErr <= 0.14) {
        bestErr = dist.avgErr;
        bestSym = s;
      }
    }
    return bestErr <= 0.32 ? bestSym : -1;
  }

  function decodeCode128Runs(runs, barFlags, startOffset) {
    if (startOffset + 25 > runs.length) return null;
    // Match Start B (104) or Start C (105)
    var dB = patternDistance(runs, startOffset, CODE128_RUNS[104], 11);
    var dC = patternDistance(runs, startOffset, CODE128_RUNS[105], 11);
    var startSym = -1;
    if (dB.avgErr <= 0.33 && dB.maxErr <= 0.13 && dB.avgErr <= dC.avgErr) {
      startSym = 104;
    } else if (dC.avgErr <= 0.33 && dC.maxErr <= 0.13) {
      startSym = 105;
    }
    if (startSym === -1) return null;

    var startModWidth = (startSym === 104 ? dB.total : dC.total) / 11;
    var pos = startOffset + 6;
    var syms = [];
    var foundStop = false;

    while (pos + 7 <= runs.length && syms.length < 40) {
      var dStop = patternDistance(runs, pos, CODE128_RUNS[106], 13);
      var stopModWidth = dStop.total / 13;
      if (
        syms.length >= 2 &&
        dStop.avgErr <= 0.32 &&
        dStop.maxErr <= 0.14 &&
        stopModWidth > startModWidth * 0.45 &&
        stopModWidth < startModWidth * 2.1 &&
        hasQuietZones(runs, barFlags, startOffset, pos + 6, startModWidth)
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

      var sym = matchCode128Symbol(runs, pos);
      if (sym === -1) break;
      syms.push(sym);
      pos += 6;
    }

    if (!foundStop || syms.length < 2) return null;
    var dataSyms = syms.slice(0, syms.length - 1);

    var mode = startSym === 105 ? 'C' : 'B';
    var out = '';
    for (var k = 0; k < dataSyms.length; k++) {
      var val = dataSyms[k];
      if (val === 99 && mode === 'B') {
        mode = 'C';
      } else if (val === 100 && mode === 'C') {
        mode = 'B';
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
    };
  }

  function extractRunsFromThresholdedRow(lumRow, len, thresholdRow, invert) {
    var runs = [];
    var barFlags = [];
    var curIsBar = invert ? lumRow[0] > thresholdRow[0] : lumRow[0] < thresholdRow[0];
    var curLen = 1;
    for (var i = 1; i < len; i++) {
      var isBar = invert ? lumRow[i] > thresholdRow[i] : lumRow[i] < thresholdRow[i];
      if (isBar === curIsBar) {
        curLen++;
      } else {
        runs.push(curLen);
        barFlags.push(curIsBar);
        curIsBar = isBar;
        curLen = 1;
      }
    }
    runs.push(curLen);
    barFlags.push(curIsBar);
    return { runs: runs, barFlags: barFlags };
  }

  function computeLocalThresholds(lumRow, len, localWeight) {
    var minL = 255;
    var maxL = 0;
    var prefix = new Float32Array(len + 1);
    for (var i = 0; i < len; i++) {
      var v = lumRow[i];
      if (v < minL) minL = v;
      if (v > maxL) maxL = v;
      prefix[i + 1] = prefix[i] + v;
    }
    if (maxL - minL < 18) return null;

    var globalMid = (minL + maxL) * 0.5;
    var lw = typeof localWeight === 'number' ? localWeight : 0.65;
    var gw = 1 - lw;
    var halfWin = Math.max(16, Math.floor(len / 14));
    var thresholds = new Float32Array(len);
    for (var x = 0; x < len; x++) {
      var a = x - halfWin;
      if (a < 0) a = 0;
      var b = x + halfWin + 1;
      if (b > len) b = len;
      var localMean = (prefix[b] - prefix[a]) / (b - a);
      thresholds[x] = localMean * lw + globalMid * gw;
    }
    return thresholds;
  }

  function tryDecodeWithThresholds(lumRow, len, thresholds) {
    for (var pass = 0; pass < 2; pass++) {
      var invert = pass === 1;
      var encoded = extractRunsFromThresholdedRow(lumRow, len, thresholds, invert);
      var runs = encoded.runs;
      var barFlags = encoded.barFlags;
      if (runs.length < 30) continue;

      // Forward scan (left to right)
      for (var i = 0; i < runs.length; i++) {
        if (!barFlags[i]) continue;
        if (i > 0 && runs[i - 1] < 2) continue;
        var res128 = decodeCode128Runs(runs, barFlags, i);
        if (res128) return res128;
        var resEan = decodeEanRuns(runs, barFlags, i);
        if (resEan) return resEan;
      }

      // Reverse scan (right to left for 180-degree upside-down barcodes)
      var revRuns = runs.slice().reverse();
      var revBars = barFlags.slice().reverse();
      for (var r = 0; r < revRuns.length; r++) {
        if (!revBars[r]) continue;
        if (r > 0 && revRuns[r - 1] < 2) continue;
        var rev128 = decodeCode128Runs(revRuns, revBars, r);
        if (rev128) return rev128;
        var revEan = decodeEanRuns(revRuns, revBars, r);
        if (revEan) return revEan;
      }
    }
    return null;
  }

  function scanRowArray(lumRow, len) {
    var primaryThresholds = computeLocalThresholds(lumRow, len, 0.65);
    if (!primaryThresholds) return null;

    var hit = tryDecodeWithThresholds(lumRow, len, primaryThresholds);
    if (hit) return hit;

    // Fallback for uneven lighting / curved package shadows & glare
    var shadowThresholds = computeLocalThresholds(lumRow, len, 0.86);
    if (shadowThresholds) {
      return tryDecodeWithThresholds(lumRow, len, shadowThresholds);
    }

    return null;
  }

  function pixelLumWhiteBg(data, idx) {
    var alpha = data[idx + 3] / 255;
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

  /**
   * Decode a 1D barcode from RGBA ImageData (canvas.getContext('2d').getImageData(...)).
   * Supports horizontal, 180-degree inverted, 90-degree vertical, and slight-tilt orientations.
   */
  function decodeFromImageData(imageData, options) {
    if (!imageData || !imageData.data || !imageData.width || !imageData.height) {
      return null;
    }
    var data = imageData.data;
    var w = imageData.width;
    var h = imageData.height;
    var checkVertical = !options || options.checkVertical !== false;

    // 1. Horizontal 3-row smoothed scanlines across 6%..94% height
    var rowCount = Math.min(35, h);
    var lumH = new Float32Array(w);
    var votes = Object.create(null);
    var hitMap = Object.create(null);

    for (var s = 0; s < rowCount; s++) {
      var frac = 0.06 + (0.88 * s) / Math.max(1, rowCount - 1);
      var y = Math.min(h - 1, Math.max(0, Math.floor(h * frac)));
      fillSmoothedHorizontalRow(data, w, h, y, lumH);
      var hit = scanRowArray(lumH, w);
      if (hit) {
        votes[hit.barcode] = (votes[hit.barcode] || 0) + 1;
        hitMap[hit.barcode] = hit;
        if (votes[hit.barcode] >= 2) {
          return hit;
        }
      }
    }

    var keys = Object.keys(votes);
    if (keys.length > 0) {
      keys.sort(function (a, b) {
        return votes[b] - votes[a];
      });
      return hitMap[keys[0]];
    }

    // 2. Slight-tilt diagonal scanlines around center bands for hand-held photos
    var tiltOffsets = [-0.16, -0.08, 0.08, 0.16];
    var centerFracs = [0.35, 0.5, 0.65];
    for (var cf = 0; cf < centerFracs.length; cf++) {
      for (var to = 0; to < tiltOffsets.length; to++) {
        var baseY = h * centerFracs[cf];
        var spanY = h * tiltOffsets[to];
        for (var tx = 0; tx < w; tx++) {
          var tFrac = tx / Math.max(1, w - 1);
          var ty = Math.min(h - 1, Math.max(0, Math.round(baseY + (tFrac - 0.5) * spanY)));
          lumH[tx] = pixelLumWhiteBg(data, (ty * w + tx) * 4);
        }
        var tHit = scanRowArray(lumH, w);
        if (tHit) return tHit;
      }
    }

    // 3. Vertical orientation (90 degrees rotated, e.g. side of bottle/package)
    if (checkVertical) {
      var colCount = Math.min(21, w);
      var lumV = new Float32Array(h);
      for (var c = 0; c < colCount; c++) {
        var xFrac = 0.08 + (0.84 * c) / Math.max(1, colCount - 1);
        var colX = Math.min(w - 1, Math.max(0, Math.floor(w * xFrac)));
        fillSmoothedVerticalCol(data, w, h, colX, lumV);
        var vHit = scanRowArray(lumV, h);
        if (vHit) return vHit;
      }
    }

    return null;
  }

  return {
    decodeFromImageData: decodeFromImageData,
    scanRowArray: scanRowArray,
    isValidGs1CheckDigit: isValidGs1CheckDigit,
  };
});
