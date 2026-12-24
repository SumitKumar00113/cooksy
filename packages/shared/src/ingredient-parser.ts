export type IngredientQuantity = number | { min: number; max: number } | null;

export type IngredientParseStatus = "parsed" | "partial" | "unparsed";

export interface ParsedIngredient {
  original: string;
  quantity: IngredientQuantity;
  unit: string | null;
  name: string | null;
  note: string | null;
  status: IngredientParseStatus;
}

const fractionValues: Record<string, number> = {
  "¼": 1 / 4,
  "½": 1 / 2,
  "¾": 3 / 4,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "⅛": 1 / 8,
  "⅜": 3 / 8,
  "⅝": 5 / 8,
  "⅞": 7 / 8,
};

const units = [
  "fluid ounces",
  "tablespoons",
  "tablespoon",
  "teaspoons",
  "teaspoon",
  "kilograms",
  "kilogram",
  "milliliters",
  "millilitres",
  "milliliter",
  "millilitre",
  "liters",
  "litres",
  "liter",
  "litre",
  "handfuls",
  "handful",
  "katoris",
  "katori",
  "glasses",
  "glass",
  "bowls",
  "bowl",
  "cloves",
  "clove",
  "inches",
  "inch",
  "pieces",
  "piece",
  "slices",
  "slice",
  "sprigs",
  "sprig",
  "stalks",
  "stalk",
  "stems",
  "stem",
  "bunches",
  "bunch",
  "packets",
  "packet",
  "cans",
  "can",
  "tins",
  "tin",
  "pinches",
  "pinch",
  "dashes",
  "dash",
  "cups",
  "cup",
  "pounds",
  "pound",
  "ounces",
  "ounce",
  "kg",
  "grams",
  "gram",
  "l",
  "ml",
  "g",
  "oz",
  "lb",
  "tbsps",
  "tbsp",
  "tbs",
  "tsps",
  "tsp",
].sort((a, b) => b.length - a.length);

const fractionPattern = String.raw`(?:\d+\/\d+|\d+(?:\.\d+)?(?:\s+\d+\/\d+|\s*[¼½¾⅓⅔⅛⅜⅝⅞])?|[¼½¾⅓⅔⅛⅜⅝⅞])`;
const amountPattern = new RegExp(
  String.raw`^(${fractionPattern})(?:\s*(?:-|–|to)\s*(${fractionPattern}))?\s*(.*)$`,
  "i",
);

function parseNumber(value: string): number | null {
  const normalized = value.trim().replace(/\s+/g, " ");
  const unicodeFraction = normalized.match(/([¼½¾⅓⅔⅛⅜⅝⅞])$/);
  let whole = normalized;
  let fraction = 0;

  if (unicodeFraction) {
    fraction = fractionValues[unicodeFraction[1]];
    whole = normalized.slice(0, -unicodeFraction[1].length).trim();
  }

  const mixedFraction = whole.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixedFraction) {
    const denominator = Number(mixedFraction[3]);
    if (denominator === 0) return null;
    return Number(mixedFraction[1]) + Number(mixedFraction[2]) / denominator + fraction;
  }

  const simpleFraction = whole.match(/^(\d+)\/(\d+)$/);
  if (simpleFraction) {
    const denominator = Number(simpleFraction[2]);
    if (denominator === 0) return null;
    return Number(simpleFraction[1]) / denominator + fraction;
  }

  if (whole === "") return fraction;
  const number = Number(whole);
  return Number.isFinite(number) ? number + fraction : null;
}

function result(
  original: string,
  values: Omit<ParsedIngredient, "original">,
): ParsedIngredient {
  return { original, ...values };
}

function splitTrailingNote(text: string): { ingredient: string; note: string | null } {
  const commaIndex = text.indexOf(",");
  if (commaIndex < 0) return { ingredient: text.trim(), note: null };
  return {
    ingredient: text.slice(0, commaIndex).trim(),
    note: text.slice(commaIndex + 1).trim() || null,
  };
}

function matchUnit(text: string): { unit: string | null; name: string } {
  const lowerText = text.toLowerCase();
  for (const unit of units) {
    if (!lowerText.startsWith(unit)) continue;
    const afterUnit = text.slice(unit.length);
    if (afterUnit !== "" && !/^\s/.test(afterUnit)) continue;
    return { unit: text.slice(0, unit.length), name: afterUnit.trim() };
  }
  return { unit: null, name: text.trim() };
}

function combineNotes(...notes: Array<string | null>): string | null {
  const combined = notes.filter((note): note is string => note !== null);
  return combined.length > 0 ? combined.join(", ") : null;
}

function partialResult(original: string, note: string | null = null): ParsedIngredient {
  return result(original, {
    quantity: null,
    unit: null,
    name: original.trim() || null,
    note,
    status: original.trim() ? "partial" : "unparsed",
  });
}

function containsQuantity(text: string): boolean {
  return new RegExp(fractionPattern, "i").test(text);
}

export function parseIngredient(original: string): ParsedIngredient {
  const text = original.trim();
  if (!text) {
    return partialResult(original);
  }

  const juiceMatch = text.match(
    /^juice\s+of\s+(?:half|a half|1\s*\/\s*2|½)\s+(?:a\s+)?(.+)$/i,
  );
  if (juiceMatch) {
    return result(original, {
      quantity: 0.5,
      unit: null,
      name: juiceMatch[1].trim(),
      note: "juice",
      status: "parsed",
    });
  }

  const pinchMatch = text.match(/^a\s+(pinch|dash|handful)\s+of\s+(.+)$/i);
  if (pinchMatch) {
    return result(original, {
      quantity: 1,
      unit: pinchMatch[1],
      name: pinchMatch[2].trim(),
      note: null,
      status: "parsed",
    });
  }

  const { ingredient, note: commaNote } = splitTrailingNote(text);
  const tasteMatch = ingredient.match(
    /^(.+?)\s+(to taste|as needed|as required)$/i,
  );
  if (tasteMatch) {
    return result(original, {
      quantity: null,
      unit: null,
      name: tasteMatch[1].trim(),
      note: combineNotes(tasteMatch[2], commaNote),
      status: "parsed",
    });
  }

  const amountMatch = ingredient.match(amountPattern);
  if (!amountMatch) {
    return partialResult(original, commaNote);
  }

  const firstAmount = parseNumber(amountMatch[1]);
  const secondAmount = amountMatch[2] ? parseNumber(amountMatch[2]) : null;
  if (firstAmount === null || (amountMatch[2] && secondAmount === null)) {
    return partialResult(original, commaNote);
  }

  let remainder = amountMatch[3].trim();
  let parentheticalNote: string | null = null;
  const parentheticalMatch = remainder.match(/^\(([^)]+)\)\s*(.*)$/);
  if (parentheticalMatch) {
    parentheticalNote = `(${parentheticalMatch[1].trim()})`;
    remainder = parentheticalMatch[2].trim();
  }

  const { unit, name } = matchUnit(remainder);
  const isPackSize =
    parentheticalNote !== null &&
    /^(?:can|cans|tin|tins)\b/i.test(unit ?? "") &&
    containsQuantity(parentheticalNote);
  if (
    containsQuantity(remainder) ||
    (parentheticalNote !== null && containsQuantity(parentheticalNote) && !isPackSize)
  ) {
    return partialResult(original, commaNote);
  }

  const quantity =
    secondAmount === null
      ? firstAmount
      : { min: firstAmount, max: secondAmount };

  return result(original, {
    quantity,
    unit,
    name: name || null,
    note: combineNotes(parentheticalNote, commaNote),
    status: name ? "parsed" : "partial",
  });
}
