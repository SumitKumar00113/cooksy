import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseIngredient } from "../src/ingredient-parser.ts";
import { getServingOptions, scaleIngredient } from "../src/ingredient-scaler.ts";

describe("scaleIngredient", () => {
  it("scales both ends of a range and formats it readably", () => {
    const ingredient = parseIngredient("2-3 cups water");

    assert.deepEqual(scaleIngredient(ingredient, 2), {
      quantity: { min: 4, max: 6 },
      text: "4–6 cups water",
      scaled: true,
    });
  });

  it("leaves partial, unparsed, and to-taste lines unchanged", () => {
    const lines = [
      parseIngredient("1 cup plus 2 tbsp milk"),
      parseIngredient(""),
      parseIngredient("Salt to taste"),
    ];

    for (const ingredient of lines) {
      assert.equal(scaleIngredient(ingredient, 3).text, ingredient.original);
      assert.equal(scaleIngredient(ingredient, 3).scaled, false);
    }
  });

  it("scales the can count and retains the package size", () => {
    const ingredient = parseIngredient("1 (400 g) can tomatoes");

    assert.deepEqual(scaleIngredient(ingredient, 2), {
      quantity: 2,
      text: "2 (400 g) cans tomatoes",
      scaled: true,
    });
  });

  it("calculates every target from the original parsed quantity", () => {
    const ingredient = parseIngredient("2 cups rice");
    const toSixServings = scaleIngredient(ingredient, 6 / 4);
    const backToFourServings = scaleIngredient(ingredient, 4 / 4);

    assert.deepEqual(
      [toSixServings.quantity, backToFourServings.quantity],
      [3, 2],
    );
    assert.equal(backToFourServings.text, "2 cups rice");
  });

  it("formats common fractions and keeps small positive amounts above zero", () => {
    const fraction = parseIngredient("1/3 tsp cumin");
    const smallAmount = parseIngredient("0.00001 g saffron");

    assert.equal(scaleIngredient(fraction, 1.5).text, "½ tsp cumin");
    assert.equal(scaleIngredient(smallAmount, 0.1).text, "0.000001 g saffron");
  });

  it("offers 1x, 2x, and 3x when original servings are missing or zero", () => {
    const expected = [
      { label: "1x", multiplier: 1, servings: null },
      { label: "2x", multiplier: 2, servings: null },
      { label: "3x", multiplier: 3, servings: null },
    ];

    assert.deepEqual(getServingOptions(), expected);
    assert.deepEqual(getServingOptions(0), expected);
  });
});
