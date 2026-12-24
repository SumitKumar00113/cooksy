import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseRecipeJsonLd } from "../src/recipe-jsonld.ts";

describe("parseRecipeJsonLd", () => {
  it("finds recipes inside @graph and extracts text safely", () => {
    const recipe = parseRecipeJsonLd(
      JSON.stringify({
        "@graph": [
          { "@type": "WebPage", name: "Recipe index" },
          {
            "@type": ["Thing", "https://schema.org/Recipe"],
            name: "<img src=x onerror=alert(1)>",
            recipeIngredient: ["2 cups rice", 42, "Salt to taste"],
            recipeYield: "Serves 4",
          },
        ],
      }),
    );

    assert.deepEqual(recipe, {
      title: "<img src=x onerror=alert(1)>",
      ingredients: ["2 cups rice", "Salt to taste"],
      originalServings: 4,
    });
  });

  it("accepts only clear serving counts and falls back for ranges or unclear lists", () => {
    const recipeFor = (recipeYield: unknown) =>
      parseRecipeJsonLd(
        JSON.stringify({ "@type": "Recipe", recipeYield }),
      )?.originalServings;

    assert.equal(recipeFor(6), 6);
    assert.equal(recipeFor("4-6 servings"), null);
    assert.equal(recipeFor(["Serves 4", "Serves 4"]), 4);
    assert.equal(recipeFor(["4 servings", "6 servings"]), null);
    assert.equal(recipeFor(["4 servings"]), 4);
  });

  it("ignores missing, malformed, and non-recipe JSON-LD", () => {
    assert.equal(parseRecipeJsonLd(""), null);
    assert.equal(parseRecipeJsonLd("{broken"), null);
    assert.equal(parseRecipeJsonLd('{"@type":"WebPage"}'), null);
  });
});
