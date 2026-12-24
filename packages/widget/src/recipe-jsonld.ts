export interface RecipeData {
  title: string;
  ingredients: string[];
  originalServings: number | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function servingCount(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  if (typeof value === "string") {
    const match = value
      .trim()
      .match(/^(?:serves?\s+)?(\d+(?:\.\d+)?)\s*(?:servings?)?$/i);
    if (!match) return null;
    const servings = Number(match[1]);
    return Number.isFinite(servings) && servings > 0 ? servings : null;
  }

  if (Array.isArray(value) && value.length > 0) {
    const parsed = value.map(servingCount);
    if (parsed.some((servings) => servings === null)) return null;
    const first = parsed[0];
    return parsed.every((servings) => servings === first) ? first : null;
  }

  return null;
}

function isRecipeType(value: unknown): boolean {
  const types = Array.isArray(value) ? value : [value];
  return types.some(
    (type) =>
      typeof type === "string" &&
      type.split(/[\/#]/).pop()?.toLowerCase() === "recipe",
  );
}

function findRecipe(value: unknown, visited: Set<object>): RecipeData | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const recipe = findRecipe(item, visited);
      if (recipe) return recipe;
    }
    return null;
  }

  const record = asRecord(value);
  if (!record || visited.has(record)) return null;
  visited.add(record);

  if (isRecipeType(record["@type"])) {
    const title =
      typeof record.name === "string" && record.name.trim()
        ? record.name.trim()
        : "Recipe";
    const ingredients = Array.isArray(record.recipeIngredient)
      ? record.recipeIngredient.filter(
          (line): line is string =>
            typeof line === "string" && line.trim().length > 0,
        )
      : [];
    return {
      title,
      ingredients,
      originalServings: servingCount(record.recipeYield),
    };
  }

  return findRecipe(record["@graph"], visited);
}

export function parseRecipeJsonLd(source: string): RecipeData | null {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return null;
  }
  return findRecipe(value, new Set());
}
