/**
 * Dynamic Nutrition Facts Builder for TrueLabel Create & Edit Food Forms.
 * Supports quick-add statutory/micronutrient presets and arbitrary custom nutrient rows
 * submitted via extraNutritionName[], extraNutritionAmount[], extraNutritionUnit[].
 */
(function () {
  'use strict';

  function initNutritionBuilder(root) {
    if (!root || root.dataset.initialized === 'true') return;
    root.dataset.initialized = 'true';

    var rowsContainer = root.querySelector('[data-extra-nutrition-rows]');
    var emptyNotice = root.querySelector('[data-extra-nutrition-empty]');
    var addBtn = root.querySelector('[data-add-extra-nutrient]');
    var template = root.querySelector('template[data-extra-nutrition-template]');
    var presetBtns = Array.prototype.slice.call(
      root.querySelectorAll('[data-nutrient-preset]'),
    );

    if (!rowsContainer || !template) return;

    function normalizeName(name) {
      return String(name || '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
    }

    function syncEmptyState() {
      var count = rowsContainer.querySelectorAll('[data-extra-nutrition-row]').length;
      if (emptyNotice) {
        emptyNotice.classList.toggle('hidden', count > 0);
      }
      syncPresetHighlights();
    }

    function findExistingRowByName(targetName) {
      var norm = normalizeName(targetName);
      if (!norm) return null;
      var rows = rowsContainer.querySelectorAll('[data-extra-nutrition-row]');
      for (var i = 0; i < rows.length; i++) {
        var nameInput = rows[i].querySelector('input[name="extraNutritionName[]"]');
        if (nameInput && normalizeName(nameInput.value) === norm) {
          return rows[i];
        }
      }
      return null;
    }

    function syncPresetHighlights() {
      presetBtns.forEach(function (btn) {
        var presetName = btn.getAttribute('data-nutrient-preset');
        var exists = Boolean(findExistingRowByName(presetName));
        btn.classList.toggle('tl-btn-emerald-soft', exists);
        btn.classList.toggle('tl-btn-secondary', !exists);
        btn.setAttribute('aria-pressed', exists ? 'true' : 'false');
      });
    }

    function bindRow(row) {
      if (!row || row.dataset.bound === 'true') return;
      row.dataset.bound = 'true';

      var removeBtn = row.querySelector('[data-remove-extra-nutrient]');
      var nameInput = row.querySelector('input[name="extraNutritionName[]"]');

      if (removeBtn) {
        removeBtn.addEventListener('click', function () {
          row.remove();
          syncEmptyState();
        });
      }

      if (nameInput) {
        nameInput.addEventListener('input', syncPresetHighlights);
      }
    }

    function addRow(initialName, initialAmount, initialUnit, focusField) {
      var fragment = template.content.cloneNode(true);
      var row = fragment.querySelector('[data-extra-nutrition-row]');
      if (!row) return null;

      var nameInput = row.querySelector('input[name="extraNutritionName[]"]');
      var amountInput = row.querySelector('input[name="extraNutritionAmount[]"]');
      var unitSelect = row.querySelector('select[name="extraNutritionUnit[]"]');

      if (nameInput && initialName) {
        nameInput.value = initialName;
      }
      if (
        amountInput &&
        initialAmount !== undefined &&
        initialAmount !== null &&
        initialAmount !== ''
      ) {
        amountInput.value = String(initialAmount);
      }
      if (unitSelect && initialUnit) {
        unitSelect.value = initialUnit;
      }

      bindRow(row);
      rowsContainer.appendChild(row);
      syncEmptyState();

      if (focusField === 'amount' && amountInput) {
        amountInput.focus();
      } else if (focusField === 'name' && nameInput) {
        nameInput.focus();
      }
      return row;
    }

    // Bind pre-rendered SSR rows (edit mode or validation recovery)
    rowsContainer.querySelectorAll('[data-extra-nutrition-row]').forEach(bindRow);

    if (addBtn) {
      addBtn.addEventListener('click', function () {
        addRow('', '', 'mg', 'name');
      });
    }

    presetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var presetName = btn.getAttribute('data-nutrient-preset') || '';
        var presetUnit = btn.getAttribute('data-preset-unit') || 'mg';
        var existing = findExistingRowByName(presetName);
        if (existing) {
          var existingAmount = existing.querySelector('input[name="extraNutritionAmount[]"]');
          if (existingAmount) {
            existingAmount.focus();
            existingAmount.select();
          }
          return;
        }
        addRow(presetName, '', presetUnit, 'amount');
      });
    });

    syncEmptyState();
  }

  function boot() {
    document.querySelectorAll('[data-nutrition-builder]').forEach(initNutritionBuilder);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
