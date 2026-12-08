/**
 * TrueLabel Public Camera & Photo Barcode Scanner
 * Combines:
 *  1) Zero-dependency local 1D scanline decoder (TrueLabelBarcodeDecoder: EAN-13/UPC-A/EAN-8/Code-128)
 *  2) Browser-native BarcodeDetector when available
 *  3) Tesseract.js OCR printed-digit fallback (cropped digit band + full frame)
 * Locks and persists each completed scan so results remain visible without overwriting.
 */
(function () {
  'use strict';

  var TESSERACT_CDN =
    'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  var RECENT_SCANS_KEY = 'truelabel_recent_scans_v1';
  var ACTIVE_SCAN_KEY = 'truelabel_active_scan_v1';
  var OCR_LOOP_INTERVAL_MS = 950;
  var BARCODE_LOOP_INTERVAL_MS = 180;
  var COOLDOWN_MS = 3000;

  var els = {
    statusDot: document.getElementById('scanner-status-dot'),
    statusText: document.getElementById('scanner-status-text'),
    engineMode: document.getElementById('scanner-engine-mode'),
    cameraSelect: document.getElementById('scanner-camera-select'),
    chamber: document.getElementById('scanner-chamber'),
    video: document.getElementById('scanner-video'),
    uploadPreview: document.getElementById('scanner-upload-preview'),
    standby: document.getElementById('scanner-standby'),
    reticle: document.getElementById('scanner-reticle'),
    reticleBox: document.getElementById('scanner-reticle-box'),
    reticleHint: document.getElementById('scanner-reticle-hint'),
    liveHudDot: document.getElementById('scanner-live-hud-dot'),
    liveHudText: document.getElementById('scanner-live-hud-text'),
    startBtn: document.getElementById('scanner-start-btn'),
    rescanBtn: document.getElementById('scanner-rescan-btn'),
    captureBtn: document.getElementById('scanner-capture-btn'),
    torchBtn: document.getElementById('scanner-torch-btn'),
    stopBtn: document.getElementById('scanner-stop-btn'),
    fileInput: document.getElementById('scanner-file-input'),
    cameraAlert: document.getElementById('scanner-camera-alert'),
    ocrEngineBadge: document.getElementById('ocr-engine-badge'),
    ocrConfidenceBadge: document.getElementById('ocr-confidence-badge'),
    ocrRawOutput: document.getElementById('ocr-raw-output'),
    ocrParsedOutput: document.getElementById('ocr-parsed-output'),
    candidatesWrap: document.getElementById('ocr-candidates-wrap'),
    candidatesList: document.getElementById('ocr-candidates-list'),
    roiCanvas: document.getElementById('scanner-roi-canvas'),
    fullCanvas: document.getElementById('scanner-full-canvas'),
    manualForm: document.getElementById('scanner-manual-form'),
    barcodeInput: document.getElementById('scanner-barcode-input'),
    autoRedirect: document.getElementById('scanner-auto-redirect'),
    resultPanel: document.getElementById('scanner-result-panel'),
    resultEmpty: document.getElementById('scanner-result-empty'),
    resultLoading: document.getElementById('scanner-result-loading'),
    resultContent: document.getElementById('scanner-result-content'),
    recentWrap: document.getElementById('scanner-recent-wrap'),
    recentList: document.getElementById('scanner-recent-list'),
    clearRecentBtn: document.getElementById('scanner-clear-recent'),
  };

  if (!els.video || !els.barcodeInput) return;

  var state = {
    stream: null,
    isScanning: false,
    scanLocked: false,
    lastSource: '',
    frameTick: 0,
    torchOn: false,
    ocrWorker: null,
    ocrLoadingPromise: null,
    ocrBusy: false,
    ocrFailed: false,
    barcodeDetector: null,
    ocrTimer: null,
    barcodeTimer: null,
    lastLookupCode: '',
    lastLookupAt: 0,
    redirectTimer: null,
    currentEngineLabel: '',
  };

  function getEngineMode() {
    return els.engineMode ? els.engineMode.value || 'auto' : 'auto';
  }

  function shouldUseBarcodeBars() {
    return getEngineMode() !== 'ocr';
  }

  function shouldUseOcr() {
    return getEngineMode() !== 'barcode';
  }

  // --- Pure Barcode Extraction & GS1 Validation ---

  function normalizeBarcode(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().replace(/[\s\-_().\u200B-\u200D\uFEFF]+/g, '');
  }

  function isValidGs1CheckDigit(digits) {
    if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) {
      return false;
    }
    var checkDigit = Number(digits.charAt(digits.length - 1));
    var sum = 0;
    for (var i = digits.length - 2, pos = 0; i >= 0; i--, pos++) {
      var weight = pos % 2 === 0 ? 3 : 1;
      sum += Number(digits.charAt(i)) * weight;
    }
    var computed = (10 - (sum % 10)) % 10;
    return computed === checkDigit;
  }

  function detectFormat(digits) {
    if (digits.length === 13) return 'EAN-13';
    if (digits.length === 12) return 'UPC-A';
    if (digits.length === 8) return 'EAN-8';
    if (digits.length === 14) return 'GTIN-14';
    return 'NUMERIC';
  }

  function extractBarcodeCandidates(ocrText) {
    if (!ocrText || typeof ocrText !== 'string') return [];
    var seen = new Set();
    var lines = ocrText.split(/\r?\n/);

    lines.forEach(function (line) {
      var grouped = line.match(/\d(?:[\d \t-]{5,22}\d)/g) || [];
      grouped.forEach(function (m) {
        var digitsOnly = m.replace(/\D/g, '');
        if (digitsOnly.length >= 8 && digitsOnly.length <= 14) {
          seen.add(digitsOnly);
        } else if (digitsOnly.length > 14) {
          [13, 12, 8].forEach(function (winLen) {
            for (var i = 0; i <= digitsOnly.length - winLen; i++) {
              var slice = digitsOnly.slice(i, i + winLen);
              if (isValidGs1CheckDigit(slice)) {
                seen.add(slice);
              }
            }
          });
        }
      });

      var contiguous = line.match(/\d{8,14}/g) || [];
      contiguous.forEach(function (d) {
        seen.add(d);
      });
    });

    var candidates = [];
    seen.forEach(function (digits) {
      var gs1Valid = isValidGs1CheckDigit(digits);
      var format = detectFormat(digits);
      var score = gs1Valid ? 100 : 20;
      if (digits.length === 13) score += 30;
      else if (digits.length === 12) score += 25;
      else if (digits.length === 8) score += 15;
      else if (digits.length === 14) score += 10;
      candidates.push({
        barcode: digits,
        format: format,
        gs1Valid: gs1Valid,
        score: score,
      });
    });

    return candidates.sort(function (a, b) {
      return b.score - a.score;
    });
  }

  // --- UI Helpers ---

  function setStatus(label, tone) {
    if (els.statusText) els.statusText.textContent = label;
    if (els.statusDot) {
      var colorClass = 'bg-slate-400';
      if (tone === 'active') colorClass = 'bg-emerald-500 animate-pulse';
      else if (tone === 'locked') colorClass = 'bg-emerald-600';
      else if (tone === 'busy') colorClass = 'bg-amber-500 animate-pulse';
      else if (tone === 'error') colorClass = 'bg-rose-500';
      els.statusDot.className = 'w-2.5 h-2.5 rounded-full ' + colorClass;
    }
  }

  function activeScanHudLabel() {
    var mode = getEngineMode();
    if (mode === 'barcode') return 'Barcode bar scan';
    if (mode === 'ocr') return 'OCR digit scan';
    return 'Barcode + OCR scan';
  }

  function setReticleState(mode, hudLabel, hintText) {
    if (!els.reticleBox) return;
    els.reticleBox.classList.remove('is-scanning', 'is-locked', 'is-ocr-pulse');

    if (mode === 'scanning') {
      els.reticleBox.classList.add('is-scanning');
      if (els.liveHudDot) {
        els.liveHudDot.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-ping';
      }
      if (els.liveHudText) {
        els.liveHudText.textContent = hudLabel || activeScanHudLabel();
      }
      if (els.reticleHint) {
        els.reticleHint.textContent =
          hintText || 'Hold barcode steady inside the frame';
      }
    } else if (mode === 'locked') {
      els.reticleBox.classList.add('is-locked');
      if (els.liveHudDot) {
        els.liveHudDot.className = 'w-2 h-2 rounded-full bg-emerald-400';
      }
      if (els.liveHudText) {
        els.liveHudText.textContent = hudLabel || 'Scan locked';
      }
      if (els.reticleHint) {
        els.reticleHint.textContent =
          hintText || 'Result held. Click "Scan next barcode" for another item.';
      }
    } else {
      if (els.liveHudDot) {
        els.liveHudDot.className = 'w-2 h-2 rounded-full bg-slate-400';
      }
      if (els.liveHudText) {
        els.liveHudText.textContent = hudLabel || 'Standby';
      }
    }
  }

  function pulseOcrReticle() {
    if (!els.reticleBox || state.scanLocked) return;
    els.reticleBox.classList.remove('is-ocr-pulse');
    void els.reticleBox.offsetWidth;
    els.reticleBox.classList.add('is-ocr-pulse');
  }

  function showCameraAlert(message) {
    if (!els.cameraAlert) return;
    if (!message) {
      els.cameraAlert.classList.add('hidden');
      els.cameraAlert.textContent = '';
      return;
    }
    els.cameraAlert.textContent = message;
    els.cameraAlert.classList.remove('hidden');
  }

  function updateTorchButtonUi() {
    if (!els.torchBtn) return;
    var span = els.torchBtn.querySelector('span');
    if (span) span.textContent = state.torchOn ? 'Torch on' : 'Torch';
    if (state.torchOn) {
      els.torchBtn.classList.add(
        'border-amber-500',
        'bg-amber-50',
        'dark:bg-amber-950/50',
        'text-amber-800',
        'dark:text-amber-200',
      );
    } else {
      els.torchBtn.classList.remove(
        'border-amber-500',
        'bg-amber-50',
        'dark:bg-amber-950/50',
        'text-amber-800',
        'dark:text-amber-200',
      );
    }
  }

  function setPrimaryScanButtonMode(mode) {
    // mode: 'standby' | 'live' | 'locked'
    if (mode === 'live') {
      if (els.startBtn) els.startBtn.classList.add('hidden');
      if (els.rescanBtn) els.rescanBtn.classList.add('hidden');
      if (els.captureBtn) {
        els.captureBtn.classList.remove('hidden');
        els.captureBtn.disabled = false;
      }
      if (els.stopBtn) els.stopBtn.classList.remove('hidden');
    } else if (mode === 'locked') {
      if (els.startBtn) els.startBtn.classList.add('hidden');
      if (els.rescanBtn) els.rescanBtn.classList.remove('hidden');
      if (els.captureBtn) {
        els.captureBtn.classList.add('hidden');
        els.captureBtn.disabled = true;
      }
      if (els.stopBtn) els.stopBtn.classList.add('hidden');
      if (els.torchBtn) els.torchBtn.classList.add('hidden');
    } else {
      if (els.startBtn) els.startBtn.classList.remove('hidden');
      if (els.rescanBtn) els.rescanBtn.classList.add('hidden');
      if (els.captureBtn) {
        els.captureBtn.classList.add('hidden');
        els.captureBtn.disabled = true;
      }
      if (els.stopBtn) els.stopBtn.classList.add('hidden');
      if (els.torchBtn) els.torchBtn.classList.add('hidden');
    }
  }

  function updateTelemetry(engineLabel, confidence, rawText, parsedBarcode, candidates) {
    state.currentEngineLabel = engineLabel || state.currentEngineLabel;
    if (els.ocrEngineBadge) els.ocrEngineBadge.textContent = engineLabel || 'Idle';
    if (els.ocrConfidenceBadge) {
      els.ocrConfidenceBadge.textContent =
        typeof confidence === 'number' && !isNaN(confidence)
          ? 'Confidence: ' + Math.round(confidence) + '%'
          : 'Confidence: --';
    }
    if (els.ocrRawOutput) {
      var cleanRaw = (rawText || '').replace(/\s+/g, ' ').trim();
      els.ocrRawOutput.textContent = cleanRaw || 'No digits read yet';
    }
    if (els.ocrParsedOutput) {
      if (parsedBarcode) {
        var gs1 = isValidGs1CheckDigit(parsedBarcode) ? ' (GS1 valid)' : '';
        els.ocrParsedOutput.textContent = parsedBarcode + gs1;
      } else {
        els.ocrParsedOutput.textContent = '--';
      }
    }

    if (els.candidatesWrap && els.candidatesList) {
      els.candidatesList.innerHTML = '';
      if (candidates && candidates.length > 0) {
        els.candidatesWrap.classList.remove('hidden');
        candidates.slice(0, 5).forEach(function (cand) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className =
            'min-h-[36px] px-2.5 py-1 rounded-md border text-xs font-mono font-bold transition-colors ' +
            (cand.gs1Valid
              ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200');
          btn.textContent =
            cand.barcode +
            ' (' +
            cand.format +
            (cand.gs1Valid ? ', valid' : '') +
            ')';
          btn.addEventListener('click', function () {
            els.barcodeInput.value = cand.barcode;
            lookupBarcode(cand.barcode, { force: true, source: state.lastSource || 'manual' });
          });
          els.candidatesList.appendChild(btn);
        });
      } else {
        els.candidatesWrap.classList.add('hidden');
      }
    }
  }

  function triggerHapticFeedback() {
    if (navigator && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(35);
      } catch (e) {}
    }
  }

  function syncUrlBarcode(barcode) {
    if (!window.history || typeof window.history.replaceState !== 'function') return;
    try {
      var url = new URL(window.location.href);
      if (barcode) {
        url.searchParams.set('barcode', barcode);
      } else {
        url.searchParams.delete('barcode');
      }
      url.searchParams.delete('error');
      window.history.replaceState(null, '', url.pathname + url.search);
    } catch (e) {}
  }

  // --- Canvas Drawing (White Quiet Zone) & Contrast Preprocessing ---

  function drawPaddedWhiteCanvas(source, sx, sy, sw, sh, targetCanvas, dw, dh, pad) {
    var margin = typeof pad === 'number' ? pad : 24;
    var w = dw + margin * 2;
    var h = dh + margin * 2;
    targetCanvas.width = w;
    targetCanvas.height = h;
    var ctx = targetCanvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, sx, sy, sw, sh, margin, margin, dw, dh);
    return { canvas: targetCanvas, ctx: ctx, width: w, height: h };
  }

  function applyBarcodeContrastPreprocess(ctx, width, height) {
    var imgData = ctx.getImageData(0, 0, width, height);
    var data = imgData.data;
    var contrast = 1.65;
    var intercept = 128 * (1 - contrast);

    for (var i = 0; i < data.length; i += 4) {
      var alpha = data[i + 3] / 255;
      var r = data[i] * alpha + 255 * (1 - alpha);
      var g = data[i + 1] * alpha + 255 * (1 - alpha);
      var b = data[i + 2] * alpha + 255 * (1 - alpha);
      var lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      var adjusted = lum * contrast + intercept;
      if (adjusted < 0) adjusted = 0;
      else if (adjusted > 255) adjusted = 255;
      data[i] = adjusted;
      data[i + 1] = adjusted;
      data[i + 2] = adjusted;
      data[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  }

  function captureVideoRoiFrame() {
    var video = els.video;
    if (!video || !video.videoWidth || !video.videoHeight || !els.roiCanvas) return null;

    var vw = video.videoWidth;
    var vh = video.videoHeight;

    // Match the centered optical reticle proportions (~84% width, ~44% height)
    var sx = Math.floor(vw * 0.08);
    var sy = Math.floor(vh * 0.28);
    var sw = Math.floor(vw * 0.84);
    var sh = Math.floor(vh * 0.44);

    var scale = sw < 640 ? 2 : 1.35;
    var dw = Math.round(sw * scale);
    var dh = Math.round(sh * scale);

    return drawPaddedWhiteCanvas(video, sx, sy, sw, sh, els.roiCanvas, dw, dh, 24);
  }

  function captureVideoWideFrame() {
    var video = els.video;
    if (!video || !video.videoWidth || !video.videoHeight || !els.fullCanvas) return null;

    var vw = video.videoWidth;
    var vh = video.videoHeight;
    var sx = Math.floor(vw * 0.05);
    var sy = Math.floor(vh * 0.14);
    var sw = Math.floor(vw * 0.9);
    var sh = Math.floor(vh * 0.72);

    var dw = Math.min(1600, Math.round(sw * 1.15));
    var dh = Math.min(1200, Math.round(sh * 1.15));

    return drawPaddedWhiteCanvas(video, sx, sy, sw, sh, els.fullCanvas, dw, dh, 24);
  }

  function captureSnapshotDataUrlFromVideo() {
    var video = els.video;
    if (!video || !video.videoWidth || !video.videoHeight) return '';
    try {
      var snapCanvas = document.createElement('canvas');
      var maxW = 1280;
      var scale = Math.min(1, maxW / video.videoWidth);
      snapCanvas.width = Math.round(video.videoWidth * scale);
      snapCanvas.height = Math.round(video.videoHeight * scale);
      var ctx = snapCanvas.getContext('2d');
      ctx.drawImage(video, 0, 0, snapCanvas.width, snapCanvas.height);
      return snapCanvas.toDataURL('image/jpeg', 0.86);
    } catch (e) {
      return '';
    }
  }

  function createLowerDigitBandCanvas(sourceCanvas) {
    if (!sourceCanvas || sourceCanvas.width < 40 || sourceCanvas.height < 40) return null;
    var crop = document.createElement('canvas');
    var sy = Math.floor(sourceCanvas.height * 0.48);
    var sh = Math.max(24, sourceCanvas.height - sy);
    var pad = 16;
    crop.width = sourceCanvas.width + pad * 2;
    crop.height = sh + pad * 2;
    var ctx = crop.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, crop.width, crop.height);
    ctx.drawImage(
      sourceCanvas,
      0,
      sy,
      sourceCanvas.width,
      sh,
      pad,
      pad,
      sourceCanvas.width,
      sh,
    );
    applyBarcodeContrastPreprocess(ctx, crop.width, crop.height);
    return crop;
  }

  // --- Tesseract.js Lazy Loader ---

  function loadScriptOnce(src) {
    return new Promise(function (resolve, reject) {
      if (window.Tesseract) {
        resolve(window.Tesseract);
        return;
      }
      var existing = document.querySelector('script[data-truelabel-tesseract]');
      if (existing) {
        existing.addEventListener('load', function () {
          resolve(window.Tesseract);
        });
        existing.addEventListener('error', reject);
        return;
      }
      var script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.setAttribute('data-truelabel-tesseract', 'true');
      script.onload = function () {
        resolve(window.Tesseract);
      };
      script.onerror = function () {
        reject(new Error('Could not load Tesseract OCR library. Local barcode bar scanning remains active.'));
      };
      document.head.appendChild(script);
    });
  }

  function ensureOcrWorker() {
    if (state.ocrWorker) {
      return Promise.resolve(state.ocrWorker);
    }
    if (state.ocrLoadingPromise) {
      return state.ocrLoadingPromise;
    }

    if (els.ocrEngineBadge && !shouldUseBarcodeBars()) {
      els.ocrEngineBadge.textContent = 'Loading Tesseract OCR...';
    }

    state.ocrLoadingPromise = loadScriptOnce(TESSERACT_CDN)
      .then(function (Tesseract) {
        if (!Tesseract || typeof Tesseract.createWorker !== 'function') {
          throw new Error('OCR engine failed to initialize.');
        }
        return Tesseract.createWorker('eng', 1, {
          logger: function (m) {
            if (m && m.status && els.ocrEngineBadge && state.ocrLoadingPromise && !state.scanLocked) {
              var pct = typeof m.progress === 'number' ? ' ' + Math.round(m.progress * 100) + '%' : '';
              els.ocrEngineBadge.textContent = m.status + pct;
            }
          },
        });
      })
      .then(function (worker) {
        return worker
          .setParameters({
            tessedit_char_whitelist: '0123456789',
            tessedit_pageseg_mode: '7',
          })
          .then(function () {
            state.ocrWorker = worker;
            state.ocrLoadingPromise = null;
            state.ocrFailed = false;
            return worker;
          });
      })
      .catch(function (err) {
        state.ocrLoadingPromise = null;
        state.ocrFailed = true;
        throw err;
      });

    return state.ocrLoadingPromise;
  }

  function runOcrOnCanvas(canvas, psmMode) {
    return ensureOcrWorker().then(function (worker) {
      return worker
        .setParameters({
          tessedit_char_whitelist: '0123456789',
          tessedit_pageseg_mode: psmMode || '7',
        })
        .then(function () {
          return worker.recognize(canvas);
        });
    });
  }

  // --- Barcode Bar Decoders (Pure-JS Scanline + Native BarcodeDetector) ---

  function initBarcodeDetector() {
    if (state.barcodeDetector) return state.barcodeDetector;
    if ('BarcodeDetector' in window) {
      try {
        state.barcodeDetector = new window.BarcodeDetector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'],
        });
      } catch (e) {
        state.barcodeDetector = null;
      }
    }
    return state.barcodeDetector;
  }

  function runLocalBarcodeDecoder(ctx, width, height) {
    if (!shouldUseBarcodeBars()) return null;
    if (!window.TrueLabelBarcodeDecoder || typeof window.TrueLabelBarcodeDecoder.decodeFromImageData !== 'function') {
      return null;
    }
    try {
      var imgData = ctx.getImageData(0, 0, width, height);
      var hit = window.TrueLabelBarcodeDecoder.decodeFromImageData(imgData);
      if (hit && hit.barcode) {
        return {
          barcode: hit.barcode,
          format: hit.format || detectFormat(hit.barcode),
          gs1Valid: Boolean(hit.gs1Valid),
          engine: 'Local Barcode (' + (hit.format || '1D') + ')',
        };
      }
    } catch (e) {}
    return null;
  }

  function runNativeBarcodeDetect(source) {
    if (!shouldUseBarcodeBars()) {
      return Promise.resolve(null);
    }
    var detector = initBarcodeDetector();
    if (!detector) return Promise.resolve(null);

    return detector
      .detect(source)
      .then(function (codes) {
        if (!codes || codes.length === 0) return null;
        for (var i = 0; i < codes.length; i++) {
          var norm = normalizeBarcode(codes[i].rawValue || '');
          if (norm.length >= 6) {
            return {
              barcode: norm,
              format: detectFormat(norm),
              gs1Valid: isValidGs1CheckDigit(norm),
              engine: 'Native BarcodeDetector',
            };
          }
        }
        return null;
      })
      .catch(function () {
        return null;
      });
  }

  function detectBarcodeBarsFromCanvas(frame) {
    if (!shouldUseBarcodeBars() || !frame) {
      return Promise.resolve(null);
    }
    var localHit = runLocalBarcodeDecoder(frame.ctx, frame.width, frame.height);
    if (localHit) {
      return Promise.resolve(localHit);
    }
    return runNativeBarcodeDetect(frame.canvas);
  }

  // --- Camera Lifecycle & Scan Lock ---

  function pickPreferredRearCamera(videoInputs) {
    for (var i = 0; i < videoInputs.length; i++) {
      var lbl = (videoInputs[i].label || '').toLowerCase();
      if (
        lbl.indexOf('back') !== -1 ||
        lbl.indexOf('rear') !== -1 ||
        lbl.indexOf('environment') !== -1
      ) {
        return videoInputs[i].deviceId;
      }
    }
    return '';
  }

  function populateCameraList() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return Promise.resolve();
    }
    return navigator.mediaDevices.enumerateDevices().then(function (devices) {
      var videoInputs = devices.filter(function (d) {
        return d.kind === 'videoinput';
      });
      if (!els.cameraSelect || videoInputs.length <= 1) return;

      var currentVal = els.cameraSelect.value;
      els.cameraSelect.innerHTML = '';
      videoInputs.forEach(function (dev, idx) {
        var opt = document.createElement('option');
        opt.value = dev.deviceId;
        opt.textContent = dev.label || 'Camera ' + (idx + 1);
        els.cameraSelect.appendChild(opt);
      });
      if (currentVal) {
        els.cameraSelect.value = currentVal;
      } else {
        var rearId = pickPreferredRearCamera(videoInputs);
        if (rearId) els.cameraSelect.value = rearId;
      }
      els.cameraSelect.classList.remove('hidden');
    });
  }

  function stopCamera(options) {
    var preserveSnapshot = Boolean(options && options.preserveSnapshot);
    var lockedBarcode = options && options.lockedBarcode ? options.lockedBarcode : '';

    state.isScanning = false;
    state.torchOn = false;
    updateTorchButtonUi();

    if (state.ocrTimer) {
      window.clearTimeout(state.ocrTimer);
      state.ocrTimer = null;
    }
    if (state.barcodeTimer) {
      window.clearTimeout(state.barcodeTimer);
      state.barcodeTimer = null;
    }

    if (state.stream) {
      state.stream.getTracks().forEach(function (track) {
        try {
          track.stop();
        } catch (e) {}
      });
      state.stream = null;
    }

    if (els.video) {
      els.video.srcObject = null;
      els.video.classList.add('hidden');
    }

    if (preserveSnapshot) {
      if (els.reticle) els.reticle.classList.remove('hidden');
      setReticleState(
        'locked',
        lockedBarcode ? 'Locked: ' + lockedBarcode : 'Scan locked',
        'Scan held. Inspect the result or scan another barcode.',
      );
      setPrimaryScanButtonMode('locked');
      setStatus(
        lockedBarcode ? 'Barcode locked: ' + lockedBarcode : 'Barcode locked',
        'locked',
      );
    } else {
      if (els.reticle) els.reticle.classList.add('hidden');
      setReticleState('idle');
      if (els.standby && els.uploadPreview && els.uploadPreview.classList.contains('hidden')) {
        els.standby.classList.remove('hidden');
      }
      setPrimaryScanButtonMode(state.scanLocked ? 'locked' : 'standby');
      if (!state.scanLocked) {
        setStatus('Camera standby', 'idle');
      }
    }
  }

  function scheduleBarcodeLoop() {
    if (!state.isScanning || state.scanLocked) return;
    state.barcodeTimer = window.setTimeout(function () {
      if (!state.isScanning || state.scanLocked || els.video.readyState < 2 || !shouldUseBarcodeBars()) {
        scheduleBarcodeLoop();
        return;
      }

      state.frameTick += 1;
      var roiFrame = captureVideoRoiFrame();
      detectBarcodeBarsFromCanvas(roiFrame)
        .then(function (hit) {
          if (hit) return hit;
          // Every 3rd tick, scan a wider crop to catch vertical bottle/can barcodes
          if (state.frameTick % 3 === 0) {
            return detectBarcodeBarsFromCanvas(captureVideoWideFrame());
          }
          return null;
        })
        .then(function (hit) {
          if (hit && state.isScanning && !state.scanLocked) {
            handleDetectedBarcode(hit.barcode, hit.engine, 99, hit.barcode, [
              {
                barcode: hit.barcode,
                format: hit.format,
                gs1Valid: hit.gs1Valid,
                score: hit.gs1Valid ? 140 : 110,
              },
            ]);
          }
        })
        .finally(function () {
          if (state.isScanning && !state.scanLocked) {
            scheduleBarcodeLoop();
          }
        });
    }, BARCODE_LOOP_INTERVAL_MS);
  }

  function scheduleOcrLoop() {
    if (!state.isScanning || state.scanLocked) return;
    state.ocrTimer = window.setTimeout(function () {
      if (
        !state.isScanning ||
        state.scanLocked ||
        state.ocrBusy ||
        els.video.readyState < 2 ||
        !shouldUseOcr()
      ) {
        scheduleOcrLoop();
        return;
      }

      var frame = captureVideoRoiFrame();
      if (!frame) {
        scheduleOcrLoop();
        return;
      }

      var digitBand = createLowerDigitBandCanvas(frame.canvas);
      applyBarcodeContrastPreprocess(frame.ctx, frame.width, frame.height);

      state.ocrBusy = true;
      pulseOcrReticle();

      runOcrOnCanvas(digitBand || frame.canvas, '7')
        .then(function (result) {
          if (!state.isScanning || state.scanLocked) return null;
          var text = result && result.data ? result.data.text : '';
          var conf = result && result.data ? result.data.confidence : null;
          var candidates = extractBarcodeCandidates(text);

          if (candidates.length === 0 && digitBand) {
            return runOcrOnCanvas(frame.canvas, '6');
          }
          return { data: { text: text, confidence: conf } };
        })
        .then(function (result) {
          if (!state.isScanning || state.scanLocked || !result) return;
          var text = result && result.data ? result.data.text : '';
          var conf = result && result.data ? result.data.confidence : null;
          var candidates = extractBarcodeCandidates(text);
          var best = candidates.length > 0 ? candidates[0] : null;

          updateTelemetry(
            'Tesseract OCR (Live)',
            conf,
            text,
            best ? best.barcode : '',
            candidates,
          );

          var highConfDigits =
            best &&
            (best.gs1Valid ||
              (typeof conf === 'number' && conf >= 74 && best.barcode.length >= 12));

          if (highConfDigits) {
            handleDetectedBarcode(
              best.barcode,
              'Tesseract OCR (Live)',
              conf,
              text,
              candidates,
            );
          }
        })
        .catch(function (err) {
          if (!shouldUseBarcodeBars()) {
            showCameraAlert(err && err.message ? err.message : 'OCR processing paused.');
          } else if (els.ocrEngineBadge && !state.scanLocked) {
            els.ocrEngineBadge.textContent = 'Local Barcode Active (OCR offline)';
          }
        })
        .finally(function () {
          state.ocrBusy = false;
          if (state.isScanning && !state.scanLocked) {
            scheduleOcrLoop();
          }
        });
    }, OCR_LOOP_INTERVAL_MS);
  }

  function startCamera(deviceId) {
    showCameraAlert('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showCameraAlert(
        'Live camera access is unavailable in this browser context (HTTPS or localhost is required). Drop, paste, or upload a barcode photo, or enter digits manually.',
      );
      setStatus('Camera unavailable', 'error');
      return;
    }

    state.scanLocked = false;
    state.frameTick = 0;
    stopCamera();
    if (els.uploadPreview) {
      els.uploadPreview.removeAttribute('src');
      els.uploadPreview.classList.add('hidden');
    }
    if (els.standby) els.standby.classList.add('hidden');
    setStatus('Requesting camera permission...', 'busy');

    var constraints = {
      audio: false,
      video: deviceId
        ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
        : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    };

    navigator.mediaDevices
      .getUserMedia(constraints)
      .then(function (stream) {
        state.stream = stream;
        state.isScanning = true;
        state.lastSource = 'camera';
        els.video.srcObject = stream;
        els.video.classList.remove('hidden');
        if (els.reticle) els.reticle.classList.remove('hidden');
        setReticleState('scanning', activeScanHudLabel());
        setPrimaryScanButtonMode('live');

        var track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          var caps = track.getCapabilities();
          if (caps && caps.torch && els.torchBtn) {
            els.torchBtn.classList.remove('hidden');
          }
          if (
            caps &&
            Array.isArray(caps.focusMode) &&
            caps.focusMode.indexOf('continuous') !== -1 &&
            typeof track.applyConstraints === 'function'
          ) {
            track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {});
          }
        }

        populateCameraList();
        return els.video.play();
      })
      .then(function () {
        setStatus(
          getEngineMode() === 'barcode'
            ? 'Scanning barcode bars...'
            : 'Scanning barcode + OCR...',
          'active',
        );

        if (shouldUseOcr()) {
          ensureOcrWorker().catch(function (err) {
            if (!shouldUseBarcodeBars()) {
              showCameraAlert(
                err && err.message
                  ? err.message
                  : 'Could not start OCR engine. Enter barcode digits manually.',
              );
            } else if (els.ocrEngineBadge && !state.scanLocked) {
              els.ocrEngineBadge.textContent = 'Local Barcode Active (OCR offline)';
            }
          });
        } else if (els.ocrEngineBadge) {
          els.ocrEngineBadge.textContent = 'Local Barcode (Instant)';
        }

        scheduleBarcodeLoop();
        scheduleOcrLoop();
      })
      .catch(function (err) {
        stopCamera();
        var msg =
          err && err.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access in your browser settings, upload a barcode photo, or enter the digits manually.'
            : 'Could not access your camera (' +
              (err && err.message ? err.message : 'unavailable') +
              '). You can still upload a barcode photo or enter digits manually.';
        showCameraAlert(msg);
        setStatus('Camera blocked', 'error');
      });
  }

  function captureSingleOcrFrame() {
    if (!state.isScanning || els.video.readyState < 2) return;
    var frame = captureVideoRoiFrame();
    if (!frame) return;

    setStatus('Analyzing frame...', 'busy');
    pulseOcrReticle();
    els.captureBtn.disabled = true;

    detectBarcodeBarsFromCanvas(frame)
      .then(function (barHit) {
        if (barHit) return barHit;
        return detectBarcodeBarsFromCanvas(captureVideoWideFrame());
      })
      .then(function (barHit) {
        if (barHit) {
          handleDetectedBarcode(barHit.barcode, barHit.engine + ' (Snap)', 99, barHit.barcode, [
            {
              barcode: barHit.barcode,
              format: barHit.format,
              gs1Valid: barHit.gs1Valid,
              score: barHit.gs1Valid ? 140 : 110,
            },
          ]);
          return;
        }

        if (!shouldUseOcr()) {
          showCameraAlert('Could not read barcode bars in that frame. Hold steady or switch to Auto: Barcode + OCR.');
          return;
        }

        var digitBand = createLowerDigitBandCanvas(frame.canvas);
        applyBarcodeContrastPreprocess(frame.ctx, frame.width, frame.height);

        return Promise.all([
          digitBand ? runOcrOnCanvas(digitBand, '7') : Promise.resolve(null),
          runOcrOnCanvas(frame.canvas, '6'),
        ]).then(function (ocrResults) {
          var combinedText = ocrResults
            .map(function (r) {
              return r && r.data && r.data.text ? r.data.text : '';
            })
            .filter(Boolean)
            .join('\n');
          var conf = ocrResults.reduce(function (best, r) {
            var c = r && r.data && typeof r.data.confidence === 'number' ? r.data.confidence : null;
            if (c === null) return best;
            return best === null ? c : Math.max(best, c);
          }, null);

          var candidates = extractBarcodeCandidates(combinedText);
          var chosen = candidates.length > 0 ? candidates[0].barcode : '';

          if (chosen) {
            handleDetectedBarcode(
              chosen,
              'Tesseract OCR (Snap)',
              conf,
              combinedText,
              candidates,
            );
          } else {
            updateTelemetry('Tesseract OCR (Snap)', conf, combinedText, '', candidates);
            showCameraAlert('No 8–14 digit barcode was detected in that frame. Move closer or adjust lighting and try again.');
          }
        });
      })
      .catch(function (err) {
        showCameraAlert(err && err.message ? err.message : 'Frame capture failed.');
      })
      .finally(function () {
        if (state.isScanning && !state.scanLocked) {
          setStatus('Scanning barcode + OCR...', 'active');
          if (els.captureBtn) els.captureBtn.disabled = false;
        }
      });
  }

  // --- Uploaded / Dropped / Pasted Photo Barcode + OCR ---

  function handleUploadedImage(file) {
    if (!file) return;
    state.scanLocked = false;
    state.lastSource = 'photo';
    stopCamera();
    showCameraAlert('');
    setStatus('Reading barcode from photo...', 'busy');

    var objectUrl = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      if (els.standby) els.standby.classList.add('hidden');
      if (els.uploadPreview) {
        els.uploadPreview.src = objectUrl;
        els.uploadPreview.classList.remove('hidden');
      }
      if (els.reticle) els.reticle.classList.remove('hidden');
      setReticleState('scanning', 'Decoding photo...', 'Analyzing barcode bars and digits...');

      var maxDim = 2000;
      var srcW = img.naturalWidth || img.width || 640;
      var srcH = img.naturalHeight || img.height || 360;
      var scale = Math.min(2, maxDim / Math.max(srcW, srcH));
      var dw = Math.max(360, Math.round(srcW * scale));
      var dh = Math.max(200, Math.round(srcH * scale));

      var frame = drawPaddedWhiteCanvas(
        img,
        0,
        0,
        srcW,
        srcH,
        els.fullCanvas,
        dw,
        dh,
        28,
      );

      // Step 1: Full image bar decoding; if missed on a wide phone photo, retry zoomed center crop
      detectBarcodeBarsFromCanvas(frame)
        .then(function (barHit) {
          if (barHit) return barHit;
          if (srcW >= 800 && srcH >= 600) {
            var cropW = Math.floor(srcW * 0.62);
            var cropH = Math.floor(srcH * 0.56);
            var cropX = Math.floor((srcW - cropW) * 0.5);
            var cropY = Math.floor((srcH - cropH) * 0.5);
            var zScale = Math.min(2, maxDim / Math.max(cropW, cropH));
            var zoomFrame = drawPaddedWhiteCanvas(
              img,
              cropX,
              cropY,
              cropW,
              cropH,
              els.roiCanvas,
              Math.round(cropW * zScale),
              Math.round(cropH * zScale),
              28,
            );
            return detectBarcodeBarsFromCanvas(zoomFrame);
          }
          return null;
        })
        .then(function (barHit) {
          if (barHit) {
            var cand = [
              {
                barcode: barHit.barcode,
                format: barHit.format,
                gs1Valid: barHit.gs1Valid,
                score: barHit.gs1Valid ? 140 : 110,
              },
            ];
            state.scanLocked = true;
            updateTelemetry(barHit.engine + ' (Photo)', 99, barHit.barcode, barHit.barcode, cand);
            setStatus('Barcode locked: ' + barHit.barcode, 'locked');
            setReticleState(
              'locked',
              'Locked: ' + barHit.barcode,
              'Photo scan held. Inspect the result or scan another barcode.',
            );
            setPrimaryScanButtonMode('locked');
            els.barcodeInput.value = barHit.barcode;
            triggerHapticFeedback();
            lookupBarcode(barHit.barcode, {
              force: true,
              source: 'photo',
              engineLabel: barHit.engine + ' (Photo)',
            });
            return;
          }

          if (!shouldUseOcr()) {
            setStatus('No barcode bars decoded in photo', 'error');
            if (els.reticle) els.reticle.classList.add('hidden');
            setReticleState('idle');
            showCameraAlert(
              'Could not decode barcode stripes in this photo. Switch mode to "Auto: Barcode + OCR" or enter the digits manually.',
            );
            return;
          }

          // Step 2: OCR fallback (white-backed image + lower digit band & full frame)
          setStatus('Running OCR fallback on photo...', 'busy');
          var digitBand = createLowerDigitBandCanvas(frame.canvas);
          applyBarcodeContrastPreprocess(frame.ctx, frame.width, frame.height);

          return Promise.all([
            runOcrOnCanvas(frame.canvas, '6'),
            digitBand ? runOcrOnCanvas(digitBand, '7') : Promise.resolve(null),
          ]).then(function (results) {
            var combinedText = results
              .map(function (r) {
                return r && r.data && r.data.text ? r.data.text : '';
              })
              .filter(Boolean)
              .join('\n');
            var conf = results.reduce(function (best, r) {
              var c = r && r.data && typeof r.data.confidence === 'number' ? r.data.confidence : null;
              if (c === null) return best;
              return best === null ? c : Math.max(best, c);
            }, null);

            var candidates = extractBarcodeCandidates(combinedText);
            if (candidates.length === 0) {
              return runOcrOnCanvas(frame.canvas, '11').then(function (sparseRes) {
                var sparseText = sparseRes && sparseRes.data ? sparseRes.data.text : '';
                var sparseConf = sparseRes && sparseRes.data ? sparseRes.data.confidence : conf;
                var sparseCandidates = extractBarcodeCandidates(sparseText);
                var chosenSparse = sparseCandidates.length > 0 ? sparseCandidates[0].barcode : '';
                updateTelemetry('Tesseract OCR (Photo)', sparseConf, sparseText, chosenSparse, sparseCandidates);
                return chosenSparse;
              });
            }

            var chosen = candidates[0].barcode;
            updateTelemetry('Tesseract OCR (Photo)', conf, combinedText, chosen, candidates);
            return chosen;
          }).then(function (chosen) {
            if (chosen) {
              state.scanLocked = true;
              setStatus('Barcode locked: ' + chosen, 'locked');
              setReticleState(
                'locked',
                'Locked: ' + chosen,
                'Photo scan held. Inspect the result or scan another barcode.',
              );
              setPrimaryScanButtonMode('locked');
              els.barcodeInput.value = chosen;
              triggerHapticFeedback();
              lookupBarcode(chosen, {
                force: true,
                source: 'photo',
                engineLabel: 'Tesseract OCR (Photo)',
              });
            } else {
              setStatus('No barcode digits found in photo', 'error');
              if (els.reticle) els.reticle.classList.add('hidden');
              setReticleState('idle');
              showCameraAlert(
                'Could not isolate a barcode or 8–14 digit number in this photo. Try cropping closer to the barcode or type the digits manually.',
              );
            }
          });
        })
        .catch(function (err) {
          setStatus('Photo scan error', 'error');
          showCameraAlert(err && err.message ? err.message : 'Failed to process uploaded photo.');
        })
        .finally(function () {
          URL.revokeObjectURL(objectUrl);
          if (els.fileInput) els.fileInput.value = '';
        });
    };
    img.onerror = function () {
      URL.revokeObjectURL(objectUrl);
      if (els.fileInput) els.fileInput.value = '';
      setStatus('Invalid image file', 'error');
      showCameraAlert('Could not read the selected image file.');
    };
    img.src = objectUrl;
  }

  // --- Detection Handling & Catalog API Lookup ---

  function handleDetectedBarcode(barcode, engineLabel, confidence, rawText, candidates) {
    if (state.scanLocked) return;

    var snapshotUrl = captureSnapshotDataUrlFromVideo();
    state.scanLocked = true;
    state.lastSource = 'camera';

    if (snapshotUrl && els.uploadPreview) {
      els.uploadPreview.src = snapshotUrl;
      els.uploadPreview.classList.remove('hidden');
    }

    updateTelemetry(engineLabel, confidence, rawText, barcode, candidates);
    stopCamera({ preserveSnapshot: true, lockedBarcode: barcode });
    els.barcodeInput.value = barcode;
    triggerHapticFeedback();
    lookupBarcode(barcode, {
      force: true,
      source: 'camera',
      engineLabel: engineLabel,
    });
  }

  function lookupBarcode(rawCode, opts) {
    var clean = normalizeBarcode(rawCode);
    if (!clean) return;

    var now = Date.now();
    if (
      (!opts || !opts.force) &&
      clean === state.lastLookupCode &&
      now - state.lastLookupAt < COOLDOWN_MS
    ) {
      return;
    }

    var engineLabel =
      (opts && opts.engineLabel) || state.currentEngineLabel || 'Manual lookup';
    state.lastLookupCode = clean;
    state.lastLookupAt = now;
    if (opts && opts.source) {
      state.lastSource = opts.source;
    }

    if (state.redirectTimer) {
      window.clearTimeout(state.redirectTimer);
      state.redirectTimer = null;
    }

    if (els.resultEmpty) els.resultEmpty.classList.add('hidden');
    if (els.resultContent) els.resultContent.classList.add('hidden');
    if (els.resultLoading) els.resultLoading.classList.remove('hidden');

    fetch('/catalog/api/barcode/' + encodeURIComponent(clean), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    })
      .then(function (res) {
        if (!res.ok) throw new Error('Catalog lookup failed');
        return res.json();
      })
      .then(function (data) {
        state.scanLocked = true;
        syncUrlBarcode(data.barcode || clean);
        saveActiveScan(data, engineLabel);
        renderLookupResult(data, engineLabel);
        saveRecentScan(data);

        if (data.found && els.autoRedirect && els.autoRedirect.checked && data.lookupUrl) {
          state.redirectTimer = window.setTimeout(function () {
            window.location.href = data.lookupUrl;
          }, 900);
        }
      })
      .catch(function () {
        if (els.resultLoading) els.resultLoading.classList.add('hidden');
        if (els.resultContent) {
          els.resultContent.innerHTML = '';
          var errBox = document.createElement('div');
          errBox.className =
            'p-4 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 space-y-2';
          var errTitle = document.createElement('div');
          errTitle.className = 'font-bold';
          errTitle.textContent = 'Lookup service unavailable';
          var errMsg = document.createElement('p');
          errMsg.textContent =
            'Could not reach the catalog lookup API for barcode ' +
            clean +
            '. Use "Check code" to open the direct lookup route.';
          errBox.appendChild(errTitle);
          errBox.appendChild(errMsg);
          els.resultContent.appendChild(errBox);
          els.resultContent.classList.remove('hidden');
        }
      });
  }

  function clearActiveScan(options) {
    var restartCamera = Boolean(options && options.restartCamera);
    state.scanLocked = false;
    state.lastLookupCode = '';
    state.lastLookupAt = 0;
    state.currentEngineLabel = '';

    if (state.redirectTimer) {
      window.clearTimeout(state.redirectTimer);
      state.redirectTimer = null;
    }

    try {
      window.sessionStorage.removeItem(ACTIVE_SCAN_KEY);
    } catch (e) {}

    syncUrlBarcode('');
    showCameraAlert('');

    if (els.barcodeInput) els.barcodeInput.value = '';
    if (els.uploadPreview) {
      els.uploadPreview.removeAttribute('src');
      els.uploadPreview.classList.add('hidden');
    }

    updateTelemetry('Idle', null, 'Waiting for frame or photo', '', []);

    if (els.resultContent) {
      els.resultContent.innerHTML = '';
      els.resultContent.classList.add('hidden');
    }
    if (els.resultLoading) els.resultLoading.classList.add('hidden');
    if (els.resultEmpty) els.resultEmpty.classList.remove('hidden');

    if (restartCamera) {
      startCamera(els.cameraSelect ? els.cameraSelect.value : '');
    } else {
      stopCamera();
      if (els.standby) els.standby.classList.remove('hidden');
      setPrimaryScanButtonMode('standby');
      setStatus('Camera standby', 'idle');
    }
  }

  function buildResultFooterControls() {
    var utilityRow = document.createElement('div');
    utilityRow.className =
      'flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800';

    var scanNextBtn = document.createElement('button');
    scanNextBtn.type = 'button';
    scanNextBtn.className =
      'min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors';
    scanNextBtn.textContent = 'Scan next barcode';
    scanNextBtn.addEventListener('click', function () {
      clearActiveScan({ restartCamera: state.lastSource === 'camera' });
    });

    var clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className =
      'min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors';
    clearBtn.textContent = 'Clear result';
    clearBtn.addEventListener('click', function () {
      clearActiveScan({ restartCamera: false });
    });

    utilityRow.appendChild(scanNextBtn);
    utilityRow.appendChild(clearBtn);
    return utilityRow;
  }

  function renderLookupResult(data, engineLabel) {
    if (els.resultLoading) els.resultLoading.classList.add('hidden');
    if (els.resultEmpty) els.resultEmpty.classList.add('hidden');
    if (!els.resultContent) return;
    els.resultContent.innerHTML = '';

    var scannedCode = (data && (data.barcode || data.scannedBarcode)) || '';
    var formatLabel = (data && data.format) || detectFormat(scannedCode);
    var gs1Valid = Boolean(data && data.gs1Valid);

    if (data && data.found && data.product) {
      var prod = data.product;
      var score = Math.round(Number(prod.qualityScore || 0));
      var scoreTierClass =
        score >= 80
          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
          : score >= 60
            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
            : 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800';

      var topRow = document.createElement('div');
      topRow.className = 'flex items-start justify-between gap-3';

      var titleWrap = document.createElement('div');
      titleWrap.className = 'min-w-0';

      var badgeRow = document.createElement('div');
      badgeRow.className = 'flex flex-wrap items-center gap-2 mb-1.5';

      var matchBadge = document.createElement('span');
      matchBadge.className =
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-800 dark:text-emerald-300';
      var dot = document.createElement('span');
      dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400';
      var matchText = document.createElement('span');
      matchText.textContent = 'Matched catalog record';
      matchBadge.appendChild(dot);
      matchBadge.appendChild(matchText);
      badgeRow.appendChild(matchBadge);

      if (engineLabel) {
        var sourceChip = document.createElement('span');
        sourceChip.className =
          'px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300';
        sourceChip.textContent = engineLabel;
        badgeRow.appendChild(sourceChip);
      }

      var h3 = document.createElement('h3');
      h3.className = 'text-lg font-black text-slate-950 dark:text-white leading-tight';
      h3.textContent = prod.name;

      var brandLine = document.createElement('p');
      brandLine.className = 'text-xs text-slate-600 dark:text-slate-300 mt-0.5';
      brandLine.textContent = prod.brand + ' (' + prod.category + ')';

      titleWrap.appendChild(badgeRow);
      titleWrap.appendChild(h3);
      titleWrap.appendChild(brandLine);

      var scoreSeal = document.createElement('div');
      scoreSeal.className =
        'shrink-0 px-3 py-2 rounded-lg border text-center ' + scoreTierClass;
      var scoreNum = document.createElement('div');
      scoreNum.className = 'font-mono text-xl font-black leading-none tabular-nums';
      scoreNum.textContent = String(score);
      var scoreSub = document.createElement('div');
      scoreSub.className = 'font-mono text-[10px] font-bold mt-0.5';
      scoreSub.textContent = '/100';
      scoreSeal.appendChild(scoreNum);
      scoreSeal.appendChild(scoreSub);

      topRow.appendChild(titleWrap);
      topRow.appendChild(scoreSeal);
      els.resultContent.appendChild(topRow);

      if (Array.isArray(prod.dietaryTags) && prod.dietaryTags.length > 0) {
        var tagsWrap = document.createElement('div');
        tagsWrap.className = 'flex flex-wrap gap-1.5';
        prod.dietaryTags.slice(0, 4).forEach(function (tag) {
          var tagEl = document.createElement('span');
          tagEl.className =
            'px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300';
          tagEl.textContent = tag;
          tagsWrap.appendChild(tagEl);
        });
        els.resultContent.appendChild(tagsWrap);
      }

      if (prod.status === 'banned') {
        var banAlert = document.createElement('div');
        banAlert.className =
          'p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-xs font-semibold text-rose-900 dark:text-rose-200';
        banAlert.textContent =
          'Regulatory ban active: ' + (prod.banReason || 'Do not consume.');
        els.resultContent.appendChild(banAlert);
      }

      if (data.userConflict && data.userConflict.hasConflicts) {
        var conflictBox = document.createElement('div');
        conflictBox.className =
          'p-3 rounded-lg border text-xs font-semibold ' +
          (data.userConflict.hasAllergenConflict
            ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
            : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200');
        var matched = (data.userConflict.matchedAllergies || []).join(', ');
        conflictBox.textContent = data.userConflict.hasAllergenConflict
          ? 'Allergen conflict for your profile: ' + matched
          : 'Dietary or nutrition warning against your saved profile.';
        els.resultContent.appendChild(conflictBox);
      }

      var meta = document.createElement('div');
      meta.className =
        'grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs';

      var codeCell = document.createElement('div');
      var codeLabel = document.createElement('div');
      codeLabel.className = 'text-[11px] text-slate-500 dark:text-slate-400';
      codeLabel.textContent = 'Barcode (' + formatLabel + ')';
      var codeVal = document.createElement('div');
      codeVal.className = 'font-mono font-bold text-slate-900 dark:text-slate-100';
      codeVal.textContent = prod.barcode;
      codeCell.appendChild(codeLabel);
      codeCell.appendChild(codeVal);

      var servingCell = document.createElement('div');
      var servingLabel = document.createElement('div');
      servingLabel.className = 'text-[11px] text-slate-500 dark:text-slate-400';
      servingLabel.textContent = 'Serving & ingredients';
      var servingVal = document.createElement('div');
      servingVal.className = 'font-semibold text-slate-900 dark:text-slate-100';
      servingVal.textContent =
        prod.servingSize + ' ' + prod.servingUnit + ' (' + prod.ingredientCount + ' listed)';
      servingCell.appendChild(servingLabel);
      servingCell.appendChild(servingVal);

      meta.appendChild(codeCell);
      meta.appendChild(servingCell);
      els.resultContent.appendChild(meta);

      var actions = document.createElement('div');
      actions.className = 'flex flex-col gap-2 pt-1';

      var primaryLink = document.createElement('a');
      primaryLink.href = data.lookupUrl || data.detailUrl;
      primaryLink.className =
        'min-h-[44px] w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold transition-colors shadow-sm';
      primaryLink.textContent = 'Open food catalog dossier';

      var secondaryLink = document.createElement('a');
      secondaryLink.href = data.catalogSearchUrl || '/catalog';
      secondaryLink.className =
        'min-h-[44px] w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors';
      secondaryLink.textContent = 'View in food catalog search';

      actions.appendChild(primaryLink);
      actions.appendChild(secondaryLink);
      els.resultContent.appendChild(actions);

      if (els.autoRedirect && els.autoRedirect.checked) {
        var autoNotice = document.createElement('p');
        autoNotice.className =
          'text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 text-center';
        autoNotice.textContent = 'Opening food catalog dossier...';
        els.resultContent.appendChild(autoNotice);
      }

      els.resultContent.appendChild(buildResultFooterControls());
    } else {
      // Formal, structured "No product matched" notice
      var missHeader = document.createElement('div');
      missHeader.className = 'flex items-start justify-between gap-3';

      var missHeadingWrap = document.createElement('div');
      missHeadingWrap.className = 'space-y-1';

      var missPill = document.createElement('div');
      missPill.className =
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-[11px] font-bold text-amber-800 dark:text-amber-300';
      var missDot = document.createElement('span');
      missDot.className = 'w-1.5 h-1.5 rounded-full bg-amber-600 dark:bg-amber-400';
      var missPillText = document.createElement('span');
      missPillText.textContent = 'No product matched';
      missPill.appendChild(missDot);
      missPill.appendChild(missPillText);

      var missTitle = document.createElement('h3');
      missTitle.className = 'text-lg font-black text-slate-950 dark:text-white leading-tight';
      missTitle.textContent = 'No matching food in catalog';

      missHeadingWrap.appendChild(missPill);
      missHeadingWrap.appendChild(missTitle);
      missHeader.appendChild(missHeadingWrap);
      els.resultContent.appendChild(missHeader);

      var missBody = document.createElement('p');
      missBody.className = 'text-xs text-slate-600 dark:text-slate-300 leading-relaxed';
      missBody.textContent =
        'No food product matched barcode ' +
        (scannedCode || '--') +
        ' in the TrueLabel catalog. Review the captured code below or search by brand and product name.';
      els.resultContent.appendChild(missBody);

      var verifyBox = document.createElement('div');
      verifyBox.className =
        'grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs';

      var scannedCell = document.createElement('div');
      var scannedLbl = document.createElement('div');
      scannedLbl.className = 'text-[11px] text-slate-500 dark:text-slate-400';
      scannedLbl.textContent = 'Scanned barcode';
      var scannedVal = document.createElement('div');
      scannedVal.className = 'font-mono font-bold text-slate-900 dark:text-slate-100 break-all';
      scannedVal.textContent = scannedCode || '--';
      scannedCell.appendChild(scannedLbl);
      scannedCell.appendChild(scannedVal);

      var checkCell = document.createElement('div');
      var checkLbl = document.createElement('div');
      checkLbl.className = 'text-[11px] text-slate-500 dark:text-slate-400';
      checkLbl.textContent = 'Verification (' + formatLabel + ')';
      var checkVal = document.createElement('div');
      checkVal.className =
        'font-semibold ' +
        (gs1Valid
          ? 'text-emerald-700 dark:text-emerald-400'
          : 'text-amber-700 dark:text-amber-300');
      checkVal.textContent = gs1Valid
        ? 'Valid check digit (not yet indexed)'
        : 'Check digit unverified (verify digits)';
      checkCell.appendChild(checkLbl);
      checkCell.appendChild(checkVal);

      verifyBox.appendChild(scannedCell);
      verifyBox.appendChild(checkCell);
      els.resultContent.appendChild(verifyBox);

      var missActions = document.createElement('div');
      missActions.className = 'flex flex-col gap-2 pt-1';

      var editDigitsBtn = document.createElement('button');
      editDigitsBtn.type = 'button';
      editDigitsBtn.className =
        'min-h-[44px] w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-slate-200 dark:text-slate-900 text-white text-xs font-bold transition-colors';
      editDigitsBtn.textContent = 'Edit barcode digits in lookup';
      editDigitsBtn.addEventListener('click', function () {
        if (els.barcodeInput) {
          els.barcodeInput.focus();
          els.barcodeInput.select();
        }
      });

      var notFoundLink = document.createElement('a');
      notFoundLink.href = (data && data.lookupUrl) || '/catalog';
      notFoundLink.className =
        'min-h-[44px] w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors';
      notFoundLink.textContent = 'Open barcode lookup page';

      var browseLink = document.createElement('a');
      browseLink.href = '/catalog';
      browseLink.className =
        'min-h-[44px] w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold transition-colors';
      browseLink.textContent = 'Search catalog by name';

      missActions.appendChild(editDigitsBtn);
      missActions.appendChild(notFoundLink);
      missActions.appendChild(browseLink);
      els.resultContent.appendChild(missActions);

      els.resultContent.appendChild(buildResultFooterControls());
    }

    els.resultContent.classList.remove('hidden');
  }

  // --- Session Active Scan Persistence & History ---

  function saveActiveScan(data, engineLabel) {
    if (!data || !data.barcode) return;
    try {
      window.sessionStorage.setItem(
        ACTIVE_SCAN_KEY,
        JSON.stringify({
          barcode: data.barcode,
          engineLabel: engineLabel || '',
          data: data,
          savedAt: Date.now(),
        }),
      );
    } catch (e) {}
  }

  function loadActiveScan() {
    try {
      var raw = window.sessionStorage.getItem(ACTIVE_SCAN_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && parsed.barcode && parsed.data ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function loadRecentScans() {
    try {
      var raw = window.sessionStorage.getItem(RECENT_SCANS_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function renderRecentScans() {
    if (!els.recentWrap || !els.recentList) return;
    var list = loadRecentScans();
    els.recentList.innerHTML = '';
    if (list.length === 0) {
      els.recentWrap.classList.add('hidden');
      return;
    }
    els.recentWrap.classList.remove('hidden');
    list.forEach(function (item) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className =
        'w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 hover:border-emerald-600 dark:hover:border-emerald-500 text-left flex items-center justify-between gap-2 text-xs transition-colors';
      row.addEventListener('click', function () {
        els.barcodeInput.value = item.barcode;
        lookupBarcode(item.barcode, { force: true, source: 'manual', engineLabel: 'Recent scan' });
      });

      var left = document.createElement('div');
      left.className = 'min-w-0';
      var title = document.createElement('div');
      title.className = 'font-bold text-slate-900 dark:text-slate-100 truncate';
      title.textContent = item.label;
      var code = document.createElement('div');
      code.className = 'font-mono text-[11px] text-slate-500 dark:text-slate-400';
      code.textContent = item.barcode;
      left.appendChild(title);
      left.appendChild(code);

      var badge = document.createElement('span');
      badge.className =
        'shrink-0 px-2 py-0.5 rounded font-mono text-[11px] font-bold ' +
        (item.found
          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
          : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300');
      badge.textContent = item.found ? 'Matched' : 'No match';

      row.appendChild(left);
      row.appendChild(badge);
      els.recentList.appendChild(row);
    });
  }

  function saveRecentScan(data) {
    if (!data || !data.barcode) return;
    var list = loadRecentScans().filter(function (entry) {
      return entry && entry.barcode !== data.barcode;
    });
    list.unshift({
      barcode: data.barcode,
      found: Boolean(data.found),
      label:
        data.found && data.product
          ? data.product.brand + ' ' + data.product.name
          : 'No product matched',
      href: data.lookupUrl || '/catalog/barcode/' + encodeURIComponent(data.barcode),
    });
    if (list.length > 6) list = list.slice(0, 6);
    try {
      window.sessionStorage.setItem(RECENT_SCANS_KEY, JSON.stringify(list));
    } catch (e) {}
    renderRecentScans();
  }

  // --- Event Wiring ---

  if (els.startBtn) {
    els.startBtn.addEventListener('click', function () {
      startCamera(els.cameraSelect ? els.cameraSelect.value : '');
    });
  }

  if (els.rescanBtn) {
    els.rescanBtn.addEventListener('click', function () {
      clearActiveScan({ restartCamera: state.lastSource === 'camera' });
    });
  }

  if (els.stopBtn) {
    els.stopBtn.addEventListener('click', function () {
      stopCamera();
    });
  }

  if (els.captureBtn) {
    els.captureBtn.addEventListener('click', captureSingleOcrFrame);
  }

  if (els.engineMode) {
    els.engineMode.addEventListener('change', function () {
      if (state.isScanning && !state.scanLocked) {
        setReticleState('scanning', activeScanHudLabel());
        if (shouldUseOcr()) {
          ensureOcrWorker().catch(function () {});
        }
      }
    });
  }

  if (els.cameraSelect) {
    els.cameraSelect.addEventListener('change', function () {
      if (state.isScanning) {
        startCamera(els.cameraSelect.value);
      }
    });
  }

  if (els.torchBtn) {
    els.torchBtn.addEventListener('click', function () {
      if (!state.stream) return;
      var track = state.stream.getVideoTracks()[0];
      if (!track || typeof track.applyConstraints !== 'function') return;
      state.torchOn = !state.torchOn;
      updateTorchButtonUi();
      track
        .applyConstraints({ advanced: [{ torch: state.torchOn }] })
        .catch(function () {
          state.torchOn = false;
          updateTorchButtonUi();
        });
    });
  }

  if (els.fileInput) {
    els.fileInput.addEventListener('change', function (event) {
      var files = event.target && event.target.files;
      if (files && files[0]) {
        handleUploadedImage(files[0]);
      }
    });
  }

  // Drag & drop image onto the viewfinder chamber
  if (els.chamber) {
    els.chamber.addEventListener('dragover', function (event) {
      event.preventDefault();
      els.chamber.classList.add('ring-2', 'ring-emerald-500');
    });
    els.chamber.addEventListener('dragleave', function () {
      els.chamber.classList.remove('ring-2', 'ring-emerald-500');
    });
    els.chamber.addEventListener('drop', function (event) {
      event.preventDefault();
      els.chamber.classList.remove('ring-2', 'ring-emerald-500');
      var files = event.dataTransfer && event.dataTransfer.files;
      if (files && files[0] && files[0].type && files[0].type.indexOf('image/') === 0) {
        handleUploadedImage(files[0]);
      }
    });
  }

  // Clipboard image paste support
  document.addEventListener('paste', function (event) {
    var clipboardData = event.clipboardData;
    if (!clipboardData || !clipboardData.items) return;
    for (var i = 0; i < clipboardData.items.length; i++) {
      var item = clipboardData.items[i];
      if (item && item.type && item.type.indexOf('image/') === 0) {
        var file = item.getAsFile();
        if (file) {
          event.preventDefault();
          handleUploadedImage(file);
          return;
        }
      }
    }
  });

  if (els.manualForm) {
    els.manualForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var code = normalizeBarcode(els.barcodeInput.value);
      if (!code) {
        showCameraAlert('Enter or scan a barcode number first.');
        return;
      }
      showCameraAlert('');
      els.barcodeInput.value = code;
      lookupBarcode(code, { force: true, source: 'manual', engineLabel: 'Manual lookup' });
    });
  }

  document.querySelectorAll('[data-sample-barcode]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var code = btn.getAttribute('data-sample-barcode');
      if (!code) return;
      showCameraAlert('');
      els.barcodeInput.value = code;
      lookupBarcode(code, { force: true, source: 'manual', engineLabel: 'Sample barcode' });
    });
  });

  if (els.clearRecentBtn) {
    els.clearRecentBtn.addEventListener('click', function () {
      try {
        window.sessionStorage.removeItem(RECENT_SCANS_KEY);
      } catch (e) {}
      renderRecentScans();
    });
  }

  window.addEventListener('beforeunload', function () {
    if (state.stream) {
      state.stream.getTracks().forEach(function (track) {
        try {
          track.stop();
        } catch (e) {}
      });
    }
    if (state.ocrWorker && typeof state.ocrWorker.terminate === 'function') {
      try {
        state.ocrWorker.terminate();
      } catch (e) {}
    }
  });

  // Initial hydration: URL ?barcode=... first, otherwise restore last held session scan
  renderRecentScans();
  if (els.barcodeInput.value && normalizeBarcode(els.barcodeInput.value)) {
    lookupBarcode(els.barcodeInput.value, {
      force: true,
      source: 'manual',
      engineLabel: 'URL lookup',
    });
  } else {
    var savedScan = loadActiveScan();
    if (savedScan) {
      state.scanLocked = true;
      state.lastLookupCode = savedScan.barcode;
      els.barcodeInput.value = savedScan.barcode;
      updateTelemetry(
        savedScan.engineLabel || 'Saved scan',
        null,
        savedScan.barcode,
        savedScan.barcode,
        [],
      );
      setStatus('Scan held: ' + savedScan.barcode, 'locked');
      renderLookupResult(savedScan.data, savedScan.engineLabel || 'Saved scan');
    }
  }
})();
