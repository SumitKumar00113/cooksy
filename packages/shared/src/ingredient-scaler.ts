import type { IngredientQuantity, ParsedIngredient } from "./ingredient-parser.ts";

export interface ScaledIngredient {
  quantity: IngredientQuantity;
  text: string;
  scaled: boolean;
}

export interface ServingOption {
  label: string;
  multiplier: number;
  servings: number | null;
}

const fractionGlyphs: Record<string, string> = {
  "1/2": "½",
  "1/3": "⅓",
  "2/3": "⅔",
  "1/4": "¼",
  "3/4": "¾",
  "1/8": "⅛",
  "3/8": "⅜",
  "5/8": "⅝",
  "7/8": "⅞",
};

const unitForms: Record<string, [string, string]> = {
  can: ["can", "cans"],
  cans: ["can", "cans"],
  cup: ["cup", "cups"],
  cups: ["cup", "cups"],
  inch: ["inch", "inches"],
  inches: ["inch", "inches"],
  pinch: ["pinch", "pinches"],
  pinches: ["pinch", "pinches"],
  tablespoon: ["tablespoon", "tablespoons"],
  tablespoons: ["tablespoon", "tablespoons"],
  teaspoon: ["teaspoon", "teaspoons"],
  teaspoons: ["teaspoon", "teaspoons"],
  tin: ["tin", "tins"],
  tins: ["tin", "tins"],
};

function scaleValue(value: number, multiplier: number): number {
  const scaled = value * multiplier;
  if (!Number.isFinite(scaled)) {
    throw new RangeError("Scaled ingredient quantity must be finite");
  }
  return value > 0 && scaled === 0 ? Number.MIN_VALUE : scaled;
}

function scaleQuantity(quantity: IngredientQuantity, multiplier: number): IngredientQuantity {
  if (quantity === null) return null;
  if (typeof quantity === "number") return scaleValue(quantity, multiplier);
  return {
    min: scaleValue(quantity.min, multiplier),
    max: scaleValue(quantity.max, multiplier),
  };
}

function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);

  const whole = Math.floor(value);
  const fraction = value - whole;
  const denominators = [2, 3, 4, 5, 6, 8, 10, 12, 16, 24, 32];
  for (const denominator of denominators) {
    const numerator = Math.round(fraction * denominator);
    if (
      numerator > 0 &&
      Math.abs(fraction - numerator / denominator) < 1e-8
    ) {
      if (numerator === denominator) return String(whole + 1);
      const fractionText =
        fractionGlyphs[`${numerator}/${denominator}`] ??
        `${numerator}/${denominator}`;
      return whole > 0 ? `${whole} ${fractionText}` : fractionText;
    }
  }

  return String(Number(value.toPrecision(8)));
}

function formatQuantity(quantity: IngredientQuantity): string {
  if (quantity === null) return "";
  if (typeof quantity === "number") return formatNumber(quantity);
  return `${formatNumber(quantity.min)}–${formatNumber(quantity.max)}`;
}

function isSingular(quantity: IngredientQuantity): boolean {
  if (typeof quantity === "number") return quantity < 2;
  if (quantity === null) return true;
  return quantity.max < 2;
}

function formatUnit(unit: string | null, quantity: IngredientQuantity): string {
  if (unit === null) return "";
  const forms = unitForms[unit.toLowerCase()];
  if (forms === undefined) return unit;
  return isSingular(quantity) ? forms[0] : forms[1];
}

function formatScaledText(
  ingredient: ParsedIngredient,
  quantity: IngredientQuantity,
): string {
  const amount = formatQuantity(quantity);
  const unit = formatUnit(ingredient.unit, quantity);
  const name = ingredient.name ?? "";
  const pinchPattern = /^a\s+(pinch|dash|handful)\s+of\s+/i;

  if (pinchPattern.test(ingredient.original) && unit !== "") {
    const text = `${amount} ${unit} of ${name}`;
    return ingredient.note ? `${text}, ${ingredient.note}` : text;
  }

  const parentheticalNote = ingredient.note?.match(/^(\([^)]*\))(?:,\s*(.*))?$/);
  if (parentheticalNote) {
    const middle = [parentheticalNote[1], unit].filter(Boolean).join(" ");
    const text = [amount, middle, name].filter(Boolean).join(" ");
    return parentheticalNote[2] ? `${text}, ${parentheticalNote[2]}` : text;
  }

  const text = [amount, unit, name].filter(Boolean).join(" ");
  return ingredient.note ? `${text}, ${ingredient.note}` : text;
}

export function scaleIngredient(
  ingredient: ParsedIngredient,
  multiplier: number,
): ScaledIngredient {
  if (!Number.isFinite(multiplier) || multiplier <= 0) {
    throw new RangeError("Ingredient multiplier must be a positive finite number");
  }

  if (
    ingredient.status !== "parsed" ||
    ingredient.quantity === null ||
    /\bto taste\b/i.test(ingredient.note ?? "")
  ) {
    return {
      quantity: ingredient.quantity,
      text: ingredient.original,
      scaled: false,
    };
  }

  const quantity = scaleQuantity(ingredient.quantity, multiplier);
  return {
    quantity,
    text: multiplier === 1 ? ingredient.original : formatScaledText(ingredient, quantity),
    scaled: multiplier !== 1,
  };
}

export function getServingOptions(
  originalServings?: number | null,
): ServingOption[] {
  if (originalServings !== undefined && originalServings !== null) {
    if (!Number.isFinite(originalServings) || originalServings < 0) {
      throw new RangeError("Original servings must be a non-negative finite number");
    }
  }

  const multipliers = [1, 2, 3];
  if (!originalServings) {
    return multipliers.map((multiplier) => ({
      label: `${multiplier}x`,
      multiplier,
      servings: null,
    }));
  }

  return multipliers.map((multiplier) => {
    const servings = originalServings * multiplier;
    return {
      label: `${servings} servings`,
      multiplier,
      servings,
    };
  });
}
