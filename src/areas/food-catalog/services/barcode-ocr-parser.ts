// Feature F01 & F24: Pure Barcode OCR Normalization & GS1 Check-Digit Parser
// Zero database or HTTP dependencies for fast, deterministic unit testing.

export interface BarcodeCandidate {
  barcode: string;
  format: 'EAN-13' | 'UPC-A' | 'EAN-8' | 'GTIN-14' | 'NUMERIC';
  gs1Valid: boolean;
  score: number;
}

export class BarcodeOcrParser {
  /**
   * Normalize a raw barcode string entered manually or extracted from OCR.
   * Strips whitespace, dashes, dots, and control characters.
   */
  static normalizeBarcode(raw: string | null | undefined): string {
    if (!raw || typeof raw !== 'string') {
      return '';
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      return '';
    }
    // Strip spaces, hyphens, underscores, parentheses, and non-printable chars
    const collapsed = trimmed.replace(/[\s\-_().\u200B-\u200D\uFEFF]+/g, '');
    return collapsed;
  }

  /**
   * Validate a GS1 modulo-10 check digit for EAN-8 (8), UPC-A (12), EAN-13 (13), or GTIN-14 (14).
   */
  static isValidGs1CheckDigit(digits: string): boolean {
    if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) {
      return false;
    }

    const checkDigit = Number(digits[digits.length - 1]);
    let sum = 0;

    // Multiply alternating payload digits from right to left by 3 and 1
    for (let i = digits.length - 2, posFromRight = 0; i >= 0; i--, posFromRight++) {
      const weight = posFromRight % 2 === 0 ? 3 : 1;
      sum += Number(digits[i]) * weight;
    }

    const computedCheck = (10 - (sum % 10)) % 10;
    return computedCheck === checkDigit;
  }

  /**
   * Identify the barcode symbology label based on digit length.
   */
  static detectFormat(
    digits: string,
  ): 'EAN-13' | 'UPC-A' | 'EAN-8' | 'GTIN-14' | 'NUMERIC' {
    switch (digits.length) {
      case 13:
        return 'EAN-13';
      case 12:
        return 'UPC-A';
      case 8:
        return 'EAN-8';
      case 14:
        return 'GTIN-14';
      default:
        return 'NUMERIC';
    }
  }

  /**
   * Build equivalent barcode representations (e.g. 12-digit UPC-A <-> 13-digit EAN-13 with leading zero)
   * so camera scanners reading UPC-A or EAN-13 padded variants still resolve catalog records.
   */
  static buildEquivalentBarcodes(rawBarcode: string): string[] {
    const clean = this.normalizeBarcode(rawBarcode);
    if (!clean) {
      return [];
    }

    const variants = new Set<string>([clean]);

    if (/^\d+$/.test(clean)) {
      if (clean.length === 12) {
        variants.add(`0${clean}`);
      } else if (clean.length === 13 && clean.startsWith('0')) {
        variants.add(clean.slice(1));
      }
    }

    return Array.from(variants);
  }

  /**
   * Check whether a whitespace/hyphen-grouped digit token looks like a printed barcode
   * (e.g. "7 394376 311482", "0 89470 00138 2", "9638 5074") rather than a date or
   * multi-column nutrition row ("12 08 2026", "100 0 25 12 340").
   */
  private static isPlausibleBarcodeGrouping(token: string): boolean {
    const groups = token.trim().split(/[ -]+/).filter(Boolean);
    if (groups.length <= 1) return true;
    if (groups.length > 4) return false;
    // Middle groups in EAN/UPC/EAN-8 are always >= 3 digits; reject dates/nutrition columns.
    for (let i = 1; i < groups.length - 1; i++) {
      if (groups[i].length < 3) {
        return false;
      }
    }
    const shortGroups = groups.filter((g) => g.length <= 2).length;
    if (shortGroups > 2) return false;
    return true;
  }

  /**
   * Extract and rank candidate retail barcodes (8 to 14 digits) from noisy OCR text.
   * Handles separated EAN/UPC digit groupings such as "7 394376 311482" or "0 89470 00138 2"
   * while rejecting dates, nutrition-table columns, and long garbage digit concatenations.
   */
  static extractBarcodeCandidates(ocrText: string | null | undefined): BarcodeCandidate[] {
    if (!ocrText || typeof ocrText !== 'string') {
      return [];
    }

    const candidateMeta = new Map<
      string,
      { groupedBonus: number; trimmedPenalty: number; contextPenalty: number }
    >();

    const recordCandidate = (
      digits: string,
      groupedBonus: number,
      trimmedPenalty: number,
      contextPenalty: number,
    ) => {
      const prev = candidateMeta.get(digits);
      if (!prev) {
        candidateMeta.set(digits, { groupedBonus, trimmedPenalty, contextPenalty });
      } else {
        candidateMeta.set(digits, {
          groupedBonus: Math.max(prev.groupedBonus, groupedBonus),
          trimmedPenalty: Math.min(prev.trimmedPenalty, trimmedPenalty),
          contextPenalty: Math.min(prev.contextPenalty, contextPenalty),
        });
      }
    };

    const metadataLinePattern =
      /\b(exp|expiry|best\s*before|use\s*by|mfg|lot|batch|kcal|calories|sodium|protein|carb|sugar|tel|fax|phone)\b/i;

    const lines = ocrText.split(/\r?\n/);
    for (const rawLine of lines) {
      // Mask explicit slash/dot dates (e.g. 12/08/2026 or 12.08.2026) so they never become barcode digits
      const line = rawLine.replace(/\b\d{1,4}[./-]\d{1,2}[./-]\d{2,4}\b/g, ' ');
      const hasMetadataContext = metadataLinePattern.test(rawLine);

      // 1. Structured barcode digit groupings separated by single spaces or hyphens (no tabs)
      const groupedMatches = line.match(/(?<!\d)\d+(?:[ -]\d+){1,3}(?!\d)/g) || [];
      for (const match of groupedMatches) {
        if (!this.isPlausibleBarcodeGrouping(match)) {
          continue;
        }
        const digitsOnly = match.replace(/\D/g, '');
        if (digitsOnly.length >= 8 && digitsOnly.length <= 14) {
          recordCandidate(digitsOnly, 15, 0, hasMetadataContext ? 15 : 0);
        } else if (digitsOnly.length >= 15 && digitsOnly.length <= 16) {
          // Handle 1-2 extra edge digits when Tesseract misreads guard bars around EAN-13 / UPC-A
          for (const winLen of [13, 12]) {
            for (let i = 0; i <= digitsOnly.length - winLen; i++) {
              const slice = digitsOnly.slice(i, i + winLen);
              if (this.isValidGs1CheckDigit(slice)) {
                recordCandidate(slice, 0, 15, hasMetadataContext ? 15 : 0);
              }
            }
          }
        }
      }

      // 2. Contiguous digit runs (8-16 digits; trim guard-bar artifacts only for 12/13-digit GS1)
      const contiguous = line.match(/(?<!\d)\d{8,16}(?!\d)/g) || [];
      for (const digits of contiguous) {
        if (digits.length <= 14) {
          recordCandidate(digits, 0, 0, hasMetadataContext ? 15 : 0);
        } else {
          for (const winLen of [13, 12]) {
            for (let i = 0; i <= digits.length - winLen; i++) {
              const slice = digits.slice(i, i + winLen);
              if (this.isValidGs1CheckDigit(slice)) {
                recordCandidate(slice, 0, 15, hasMetadataContext ? 15 : 0);
              }
            }
          }
        }
      }
    }

    const candidates: BarcodeCandidate[] = Array.from(candidateMeta.entries()).map(
      ([digits, meta]) => {
        const gs1Valid = this.isValidGs1CheckDigit(digits);
        const format = this.detectFormat(digits);

        // Rank GS1-valid standard retail barcodes highest (EAN-13 > UPC-A > GTIN-14 > EAN-8)
        let score = gs1Valid ? 110 : 20;
        if (digits.length === 13) score += 30;
        else if (digits.length === 12) score += 25;
        else if (digits.length === 14) score += 15;
        else if (digits.length === 8) score += 10;

        score += meta.groupedBonus;
        score -= meta.trimmedPenalty;
        if (!gs1Valid) {
          score -= meta.contextPenalty;
        }

        return {
          barcode: digits,
          format,
          gs1Valid,
          score,
        };
      },
    );

    return candidates.sort((a, b) => b.score - a.score);
  }
}
