import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseIngredient } from "../src/ingredient-parser.ts";

describe("parseIngredient", () => {
  it("parses common recipe ingredient formats without losing source text", () => {
    const cases = [
      {
        line: "1 1/2 cups basmati rice",
        expected: {
          quantity: 1.5,
          unit: "cups",
          name: "basmati rice",
          note: null,
          status: "parsed",
        },
      },
      {
        line: "½ tsp turmeric powder",
        expected: {
          quantity: 0.5,
          unit: "tsp",
          name: "turmeric powder",
          note: null,
          status: "parsed",
        },
      },
      {
        line: "2-3 green chillies, slit",
        expected: {
          quantity: { min: 2, max: 3 },
          unit: null,
          name: "green chillies",
          note: "slit",
          status: "parsed",
        },
      },
      {
        line: "200g paneer, cubed",
        expected: {
          quantity: 200,
          unit: "g",
          name: "paneer",
          note: "cubed",
          status: "parsed",
        },
      },
      {
        line: "1 (400 g) can tomatoes",
        expected: {
          quantity: 1,
          unit: "can",
          name: "tomatoes",
          note: "(400 g)",
          status: "parsed",
        },
      },
      {
        line: "2 tbsp ghee or oil",
        expected: {
          quantity: 2,
          unit: "tbsp",
          name: "ghee or oil",
          note: null,
          status: "parsed",
        },
      },
      {
        line: "A pinch of hing",
        expected: {
          quantity: 1,
          unit: "pinch",
          name: "hing",
          note: null,
          status: "parsed",
        },
      },
      {
        line: "Salt to taste",
        expected: {
          quantity: null,
          unit: null,
          name: "Salt",
          note: "to taste",
          status: "parsed",
        },
      },
      {
        line: "1 inch ginger",
        expected: {
          quantity: 1,
          unit: "inch",
          name: "ginger",
          note: null,
          status: "parsed",
        },
      },
      {
        line: "Juice of half a lemon",
        expected: {
          quantity: 0.5,
          unit: null,
          name: "lemon",
          note: "juice",
          status: "parsed",
        },
      },
    ] as const;

    for (const { line, expected } of cases) {
      assert.deepEqual(parseIngredient(line), { original: line, ...expected }, line);
    }
  });

  it("preserves uncertain and empty lines without inventing fields", () => {
    assert.deepEqual(parseIngredient("mystery seasoning"), {
      original: "mystery seasoning",
      quantity: null,
      unit: null,
      name: "mystery seasoning",
      note: null,
      status: "partial",
    });
    assert.deepEqual(parseIngredient("  "), {
      original: "  ",
      quantity: null,
      unit: null,
      name: null,
      note: null,
      status: "unparsed",
    });
  });

  it("does not mistake an ingredient's g prefix for a unit", () => {
    assert.deepEqual(parseIngredient("2 green chillies"), {
      original: "2 green chillies",
      quantity: 2,
      unit: null,
      name: "green chillies",
      note: null,
      status: "parsed",
    });
  });

  it("parses decimal quantities and common Indian measures", () => {
    assert.deepEqual(parseIngredient("1.5 katoris poha"), {
      original: "1.5 katoris poha",
      quantity: 1.5,
      unit: "katoris",
      name: "poha",
      note: null,
      status: "parsed",
    });
    assert.deepEqual(parseIngredient("1/3 tsp cumin"), {
      original: "1/3 tsp cumin",
      quantity: 1 / 3,
      unit: "tsp",
      name: "cumin",
      note: null,
      status: "parsed",
    });
  });

  it("marks lines with unsupported multiple quantities partial and intact", () => {
    for (const line of [
      "1 cup plus 2 tbsp milk",
      "1 cup (200 g) rice",
      "Two 400 g cans tomatoes",
      "2 onions + 1 for garnish",
    ]) {
      assert.deepEqual(parseIngredient(line), {
        original: line,
        quantity: null,
        unit: null,
        name: line,
        note: null,
        status: "partial",
      });
    }

    assert.deepEqual(parseIngredient("3 to 4 cups water"), {
      original: "3 to 4 cups water",
      quantity: { min: 3, max: 4 },
      unit: "cups",
      name: "water",
      note: null,
      status: "parsed",
    });

    assert.deepEqual(parseIngredient("Oil for deep frying"), {
      original: "Oil for deep frying",
      quantity: null,
      unit: null,
      name: "Oil for deep frying",
      note: null,
      status: "partial",
    });
  });
});
