(() => {
const trackingParameters = new Set([
    "fbclid",
    "gclid",
    "dclid",
    "gbraid",
    "wbraid",
    "msclkid",
    "mc_cid",
    "mc_eid",
    "_ga",
    "_gl",
]);
function normalizeRecipeUrl(value) {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password) {
        throw new TypeError("Recipe URL must use HTTP or HTTPS without credentials.");
    }
    for (const key of [...url.searchParams.keys()]) {
        const normalizedKey = key.toLowerCase();
        if (normalizedKey.startsWith("utm_") || trackingParameters.has(normalizedKey)) {
            url.searchParams.delete(key);
        }
    }
    url.hash = "";
    return url.toString();
}

const fractionValues = {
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
const fractionPattern = String.raw `(?:\d+\/\d+|\d+(?:\.\d+)?(?:\s+\d+\/\d+|\s*[¼½¾⅓⅔⅛⅜⅝⅞])?|[¼½¾⅓⅔⅛⅜⅝⅞])`;
const amountPattern = new RegExp(String.raw `^(${fractionPattern})(?:\s*(?:-|–|to)\s*(${fractionPattern}))?\s*(.*)$`, "i");
function parseNumber(value) {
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
        if (denominator === 0)
            return null;
        return Number(mixedFraction[1]) + Number(mixedFraction[2]) / denominator + fraction;
    }
    const simpleFraction = whole.match(/^(\d+)\/(\d+)$/);
    if (simpleFraction) {
        const denominator = Number(simpleFraction[2]);
        if (denominator === 0)
            return null;
        return Number(simpleFraction[1]) / denominator + fraction;
    }
    if (whole === "")
        return fraction;
    const number = Number(whole);
    return Number.isFinite(number) ? number + fraction : null;
}
function result(original, values) {
    return { original, ...values };
}
function splitTrailingNote(text) {
    const commaIndex = text.indexOf(",");
    if (commaIndex < 0)
        return { ingredient: text.trim(), note: null };
    return {
        ingredient: text.slice(0, commaIndex).trim(),
        note: text.slice(commaIndex + 1).trim() || null,
    };
}
function matchUnit(text) {
    const lowerText = text.toLowerCase();
    for (const unit of units) {
        if (!lowerText.startsWith(unit))
            continue;
        const afterUnit = text.slice(unit.length);
        if (afterUnit !== "" && !/^\s/.test(afterUnit))
            continue;
        return { unit: text.slice(0, unit.length), name: afterUnit.trim() };
    }
    return { unit: null, name: text.trim() };
}
function combineNotes(...notes) {
    const combined = notes.filter((note) => note !== null);
    return combined.length > 0 ? combined.join(", ") : null;
}
function partialResult(original, note = null) {
    return result(original, {
        quantity: null,
        unit: null,
        name: original.trim() || null,
        note,
        status: original.trim() ? "partial" : "unparsed",
    });
}
function containsQuantity(text) {
    return new RegExp(fractionPattern, "i").test(text);
}
function parseIngredient(original) {
    const text = original.trim();
    if (!text) {
        return partialResult(original);
    }
    const juiceMatch = text.match(/^juice\s+of\s+(?:half|a half|1\s*\/\s*2|½)\s+(?:a\s+)?(.+)$/i);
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
    const tasteMatch = ingredient.match(/^(.+?)\s+(to taste|as needed|as required)$/i);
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
    let parentheticalNote = null;
    const parentheticalMatch = remainder.match(/^\(([^)]+)\)\s*(.*)$/);
    if (parentheticalMatch) {
        parentheticalNote = `(${parentheticalMatch[1].trim()})`;
        remainder = parentheticalMatch[2].trim();
    }
    const { unit, name } = matchUnit(remainder);
    const isPackSize = parentheticalNote !== null &&
        /^(?:can|cans|tin|tins)\b/i.test(unit ?? "") &&
        containsQuantity(parentheticalNote);
    if (containsQuantity(remainder) ||
        (parentheticalNote !== null && containsQuantity(parentheticalNote) && !isPackSize)) {
        return partialResult(original, commaNote);
    }
    const quantity = secondAmount === null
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

const fractionGlyphs = {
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
const unitForms = {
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
function scaleValue(value, multiplier) {
    const scaled = value * multiplier;
    if (!Number.isFinite(scaled)) {
        throw new RangeError("Scaled ingredient quantity must be finite");
    }
    return value > 0 && scaled === 0 ? Number.MIN_VALUE : scaled;
}
function scaleQuantity(quantity, multiplier) {
    if (quantity === null)
        return null;
    if (typeof quantity === "number")
        return scaleValue(quantity, multiplier);
    return {
        min: scaleValue(quantity.min, multiplier),
        max: scaleValue(quantity.max, multiplier),
    };
}
function formatNumber(value) {
    if (Number.isInteger(value))
        return String(value);
    const whole = Math.floor(value);
    const fraction = value - whole;
    const denominators = [2, 3, 4, 5, 6, 8, 10, 12, 16, 24, 32];
    for (const denominator of denominators) {
        const numerator = Math.round(fraction * denominator);
        if (numerator > 0 &&
            Math.abs(fraction - numerator / denominator) < 1e-8) {
            if (numerator === denominator)
                return String(whole + 1);
            const fractionText = fractionGlyphs[`${numerator}/${denominator}`] ??
                `${numerator}/${denominator}`;
            return whole > 0 ? `${whole} ${fractionText}` : fractionText;
        }
    }
    return String(Number(value.toPrecision(8)));
}
function formatQuantity(quantity) {
    if (quantity === null)
        return "";
    if (typeof quantity === "number")
        return formatNumber(quantity);
    return `${formatNumber(quantity.min)}–${formatNumber(quantity.max)}`;
}
function isSingular(quantity) {
    if (typeof quantity === "number")
        return quantity < 2;
    if (quantity === null)
        return true;
    return quantity.max < 2;
}
function formatUnit(unit, quantity) {
    if (unit === null)
        return "";
    const forms = unitForms[unit.toLowerCase()];
    if (forms === undefined)
        return unit;
    return isSingular(quantity) ? forms[0] : forms[1];
}
function formatScaledText(ingredient, quantity) {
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
function scaleIngredient(ingredient, multiplier) {
    if (!Number.isFinite(multiplier) || multiplier <= 0) {
        throw new RangeError("Ingredient multiplier must be a positive finite number");
    }
    if (ingredient.status !== "parsed" ||
        ingredient.quantity === null ||
        /\bto taste\b/i.test(ingredient.note ?? "")) {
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
function getServingOptions(originalServings) {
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

function asRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? value
        : null;
}
function servingCount(value) {
    if (typeof value === "number") {
        return Number.isFinite(value) && value > 0 ? value : null;
    }
    if (typeof value === "string") {
        const match = value
            .trim()
            .match(/^(?:serves?\s+)?(\d+(?:\.\d+)?)\s*(?:servings?)?$/i);
        if (!match)
            return null;
        const servings = Number(match[1]);
        return Number.isFinite(servings) && servings > 0 ? servings : null;
    }
    if (Array.isArray(value) && value.length > 0) {
        const parsed = value.map(servingCount);
        if (parsed.some((servings) => servings === null))
            return null;
        const first = parsed[0];
        return parsed.every((servings) => servings === first) ? first : null;
    }
    return null;
}
function isRecipeType(value) {
    const types = Array.isArray(value) ? value : [value];
    return types.some((type) => typeof type === "string" &&
        type.split(/[\/#]/).pop()?.toLowerCase() === "recipe");
}
function findRecipe(value, visited) {
    if (Array.isArray(value)) {
        for (const item of value) {
            const recipe = findRecipe(item, visited);
            if (recipe)
                return recipe;
        }
        return null;
    }
    const record = asRecord(value);
    if (!record || visited.has(record))
        return null;
    visited.add(record);
    if (isRecipeType(record["@type"])) {
        const title = typeof record.name === "string" && record.name.trim()
            ? record.name.trim()
            : "Recipe";
        const ingredients = Array.isArray(record.recipeIngredient)
            ? record.recipeIngredient.filter((line) => typeof line === "string" && line.trim().length > 0)
            : [];
        return {
            title,
            ingredients,
            originalServings: servingCount(record.recipeYield),
        };
    }
    return findRecipe(record["@graph"], visited);
}
function parseRecipeJsonLd(source) {
    let value;
    try {
        value = JSON.parse(source);
    }
    catch {
        return null;
    }
    return findRecipe(value, new Set());
}

function createWidgetAnalytics(script, pageUrl, fetcher = globalThis.fetch) {
    if (!script)
        return null;
    const siteKey = script.getAttribute("data-site-key")?.trim();
    if (!siteKey)
        return null;
    const publicKey = siteKey;
    let baseUrl;
    let recipeUrl;
    let pageViewId;
    try {
        baseUrl = new URL(script.getAttribute("data-api-url") || new URL(script.src, pageUrl).origin);
        if (!["http:", "https:"].includes(baseUrl.protocol)) {
            throw new TypeError("Unsupported API URL protocol.");
        }
        if (baseUrl.username || baseUrl.password) {
            throw new TypeError("API URL must not contain credentials.");
        }
        recipeUrl = normalizeRecipeUrl(pageUrl);
        pageViewId = globalThis.crypto.randomUUID();
    }
    catch {
        console.warn("[Cooksy] Analytics is unavailable; the widget remains usable.");
        return null;
    }
    let warned = false;
    let configurationUnavailable = false;
    const warn = () => {
        if (warned)
            return;
        warned = true;
        console.warn("[Cooksy] Analytics is unavailable; the widget remains usable.");
    };
    let configRequest;
    function getConfiguration() {
        if (!configRequest) {
            configRequest = Promise.resolve()
                .then(() => fetcher(new URL("/v1/widgets/config", baseUrl), {
                headers: { "x-site-key": publicKey },
                credentials: "omit",
                referrerPolicy: "no-referrer",
                cache: "no-store",
                signal: AbortSignal.timeout(2_000),
            }))
                .then(async (response) => {
                if (!response.ok)
                    throw new Error("Widget config request failed.");
                const config = await response.json();
                if (typeof config !== "object" || config === null) {
                    throw new Error("Widget config response is invalid.");
                }
                return {
                    enabled: "enabled" in config && config.enabled === true,
                    orderingEnabled: "orderingEnabled" in config && config.orderingEnabled === true,
                };
            })
                .catch(() => {
                configurationUnavailable = true;
                warn();
                return { enabled: false, orderingEnabled: false };
            });
        }
        return configRequest;
    }
    async function send(type) {
        if (!(await getConfiguration()).enabled)
            return;
        try {
            const response = await fetcher(new URL("/v1/events", baseUrl), {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    "x-site-key": publicKey,
                },
                credentials: "omit",
                referrerPolicy: "no-referrer",
                body: JSON.stringify({
                    eventId: globalThis.crypto.randomUUID(),
                    pageViewId,
                    recipeUrl,
                    type,
                    time: new Date().toISOString(),
                }),
                keepalive: true,
                signal: AbortSignal.timeout(2_000),
            });
            if (!response.ok)
                throw new Error("Widget event request failed.");
        }
        catch {
            warn();
        }
    }
    async function submitOrder(order) {
        if (!(await getConfiguration()).orderingEnabled) {
            throw new Error("Ordering is unavailable for this site.");
        }
        const response = await fetcher(new URL("/v1/orders", baseUrl), {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-site-key": publicKey,
            },
            credentials: "omit",
            referrerPolicy: "no-referrer",
            cache: "no-store",
            body: JSON.stringify(order),
            signal: AbortSignal.timeout(10_000),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) {
            const error = typeof result === "object" &&
                result !== null &&
                "error" in result &&
                typeof result.error === "string"
                ? result.error
                : "The order could not be submitted.";
            throw new Error(error);
        }
        if (typeof result !== "object" ||
            result === null ||
            !("orderPath" in result) ||
            typeof result.orderPath !== "string") {
            throw new Error("The order response is invalid.");
        }
        return { orderUrl: new URL(result.orderPath, baseUrl).href };
    }
    const analytics = {
        track: (type) => void send(type),
        isOrderingEnabled: async () => (await getConfiguration()).orderingEnabled,
        getOrderingAvailability: async () => {
            const config = await getConfiguration();
            if (configurationUnavailable)
                return "unavailable";
            return config.orderingEnabled ? "enabled" : "disabled";
        },
        submitOrder,
    };
    analytics.track("widget_view");
    return analytics;
}

const widgetStyles = `
  :host {
    all: initial;
    color: #23312a;
    font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    position: fixed;
    inset: auto 20px 20px auto;
    z-index: 2147483000;
  }
  *, *::before, *::after { box-sizing: border-box; }
  [hidden] { display: none !important; }
  button, select { font: inherit; }
  button { cursor: pointer; }
  button:focus-visible, select:focus-visible, input:focus-visible, textarea:focus-visible {
    outline: 3px solid #d65b37;
    outline-offset: 3px;
  }
  .trigger {
    border: 0;
    border-radius: 999px;
    background: #254637;
    box-shadow: 0 8px 26px rgb(22 43 33 / 22%);
    color: #fffdf7;
    font-weight: 700;
    min-height: 52px;
    padding: 0 23px;
    pointer-events: auto;
    transition: background-color 140ms ease, transform 140ms ease;
  }
  .trigger:hover { background: #183728; transform: translateY(-2px); }
  .backdrop {
    background: rgb(20 31 25 / 44%);
    inset: 0;
    position: fixed;
    pointer-events: auto;
  }
  .panel {
    background: #fffdf7;
    border: 1px solid #e8e5dc;
    border-radius: 20px;
    box-shadow: 0 24px 80px rgb(22 43 33 / 28%);
    display: flex;
    flex-direction: column;
    inset: auto 20px 20px auto;
    max-height: min(760px, calc(100dvh - 40px));
    overflow: hidden;
    pointer-events: auto;
    position: fixed;
    width: min(440px, calc(100vw - 40px));
  }
  .panel-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .head {
    align-items: flex-start;
    border-bottom: 1px solid #e9e5db;
    display: flex;
    gap: 16px;
    justify-content: space-between;
    padding: 22px 24px 18px;
  }
  .eyebrow {
    color: #617567;
    font-size: 11px;
    font-weight: 750;
    letter-spacing: .13em;
    margin: 0 0 5px;
    text-transform: uppercase;
  }
  .title {
    color: #1d3428;
    font: 600 26px/1.15 Georgia, "Times New Roman", serif;
    margin: 0;
    overflow-wrap: anywhere;
  }
  .close {
    align-items: center;
    background: transparent;
    border: 1px solid #d8ded8;
    border-radius: 50%;
    color: #254637;
    display: inline-flex;
    flex: 0 0 42px;
    font-size: 14px;
    height: 42px;
    justify-content: center;
    padding: 0;
    width: 42px;
  }
  .close:hover { background: #edf1eb; }
  .settings { padding: 16px 24px 8px; }
  .settings label {
    color: #42584a;
    display: block;
    font-size: 13px;
    font-weight: 700;
    margin-bottom: 7px;
  }
  .servings {
    background: #f4f3ec;
    border: 1px solid #d8ded8;
    border-radius: 10px;
    color: #23312a;
    min-height: 44px;
    padding: 0 12px;
    width: 100%;
  }
  .review-note {
    color: #77512d;
    font-size: 13px;
    margin: 10px 0 0;
  }
  .list {
    display: grid;
    gap: 8px;
    list-style: none;
    margin: 0;
    overflow: visible;
    padding: 10px 24px 20px;
  }
  .item {
    align-items: flex-start;
    background: #f6f5ef;
    border: 1px solid #ebe9e0;
    border-radius: 12px;
    display: flex;
    gap: 12px;
    min-height: 50px;
    padding: 12px;
  }
  .checkbox {
    accent-color: #254637;
    flex: 0 0 18px;
    height: 18px;
    margin: 2px 0 0;
    width: 18px;
  }
  .item-copy { color: #263b2e; flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .not-adjusted {
    color: #9c4c2c;
    display: block;
    font-size: 11px;
    font-weight: 750;
    letter-spacing: .045em;
    margin: 2px 0 0;
    text-transform: uppercase;
  }
  .empty {
    color: #617567;
    font-size: 14px;
    margin: 0;
    padding: 20px 24px;
  }
  .actions {
    border-top: 1px solid #e9e5db;
    display: grid;
    gap: 10px;
    grid-template-columns: 1fr 1fr;
    padding: 16px 24px 20px;
  }
  .action {
    border: 1px solid #254637;
    border-radius: 10px;
    font-weight: 700;
    min-height: 48px;
    padding: 0 12px;
  }
  .copy { background: #254637; color: #fffdf7; }
  .share { background: transparent; color: #254637; }
  .action:hover:not(:disabled) { filter: brightness(.94); }
  .action:disabled { cursor: not-allowed; opacity: .48; }
  .order-button {
    background: #254637;
    color: #fffdf7;
    grid-column: 1 / -1;
  }
  .order-form {
    border-top: 1px solid #e9e5db;
    display: grid;
    gap: 12px;
    padding: 16px 24px;
  }
  .order-form label {
    color: #42584a;
    display: grid;
    font-size: 13px;
    font-weight: 700;
    gap: 6px;
  }
  .order-form input:not([type="checkbox"]), .order-form textarea {
    background: #fff;
    border: 1px solid #cbd2c9;
    border-radius: 9px;
    color: #23312a;
    font: inherit;
    min-height: 44px;
    padding: 9px 11px;
    width: 100%;
  }
  .order-form textarea { min-height: 84px; resize: vertical; }
  .consent-label {
    align-items: flex-start;
    display: flex !important;
    font-weight: 500 !important;
    gap: 10px !important;
  }
  .consent-label input { flex: 0 0 18px; height: 18px; margin: 3px 0 0; width: 18px; }
  .order-submit {
    background: #254637;
    border: 1px solid #254637;
    border-radius: 10px;
    color: #fffdf7;
    font-weight: 700;
    min-height: 48px;
    padding: 0 14px;
  }
  .order-message { color: #254637; font-size: 13px; margin: 0; }
  .order-message[role="alert"] { color: #a13727; }
  .order-link-row { display: flex; gap: 8px; }
  .order-link-row input { min-width: 0; }
  .message {
    color: #254637;
    font-size: 13px;
    margin: 0;
    min-height: 22px;
    padding: 0 24px 10px;
  }
  .message[role="alert"] { color: #a13727; }
  @media (max-width: 600px) {
    :host { inset: auto 12px 12px auto; }
    .trigger { min-height: 50px; padding: 0 19px; }
    .panel {
      border: 0;
      border-radius: 0;
      inset: 0;
      max-height: 100dvh;
      width: 100vw;
    }
    .head { padding: max(20px, env(safe-area-inset-top)) 20px 16px; }
    .settings { padding: 14px 20px 6px; }
    .list { padding: 8px 20px 18px; }
    .actions { padding: 14px 20px max(16px, env(safe-area-inset-bottom)); }
    .message { padding: 0 20px 8px; }
    .order-form { padding: 14px 20px; }
    .order-link-row { align-items: stretch; flex-direction: column; }
  }
  @media (prefers-reduced-motion: reduce) {
    .trigger { transition: none; }
  }
`;
function createElement(tag, className) {
    const element = document.createElement(tag);
    if (className)
        element.className = className;
    return element;
}
function findRecipeOnPage() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
        const recipe = parseRecipeJsonLd(script.textContent ?? "");
        if (recipe)
            return recipe;
    }
    return null;
}
function reportWidgetError(error) {
    console.error("[Cooksy] The recipe widget could not start.", error);
}
function mountWidget(recipe, analytics) {
    const host = createElement("div");
    host.setAttribute("data-cooksy-widget", "");
    const shadow = host.attachShadow({ mode: "open" });
    const style = createElement("style");
    style.textContent = widgetStyles;
    const trigger = createElement("button", "trigger");
    trigger.type = "button";
    trigger.textContent = "Shop this recipe";
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", "cooksy-shopping-panel");
    const backdrop = createElement("div", "backdrop");
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.hidden = true;
    const panel = createElement("section", "panel");
    panel.id = "cooksy-shopping-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "cooksy-recipe-title");
    panel.setAttribute("aria-hidden", "true");
    panel.hidden = true;
    const head = createElement("header", "head");
    const headingGroup = createElement("div");
    const eyebrow = createElement("p", "eyebrow");
    eyebrow.textContent = "Cooksy · shopping list";
    const title = createElement("h2", "title");
    title.id = "cooksy-recipe-title";
    title.textContent = recipe.title;
    headingGroup.append(eyebrow, title);
    const closeButton = createElement("button", "close");
    closeButton.type = "button";
    closeButton.textContent = "×";
    closeButton.setAttribute("aria-label", "Close shopping list");
    head.append(headingGroup, closeButton);
    const settings = createElement("div", "settings");
    const servingsLabel = createElement("label");
    servingsLabel.htmlFor = "cooksy-servings";
    servingsLabel.textContent = "Adjust servings";
    const servingsSelect = createElement("select", "servings");
    servingsSelect.id = "cooksy-servings";
    servingsSelect.setAttribute("aria-label", "Recipe servings");
    const servingOptions = getServingOptions(recipe.originalServings);
    servingOptions.forEach((serving, index) => {
        const option = createElement("option");
        option.value = String(index);
        option.textContent = serving.label;
        servingsSelect.append(option);
    });
    settings.append(servingsLabel, servingsSelect);
    const reviewNote = createElement("p", "review-note");
    reviewNote.textContent = "Check each item marked not adjusted before shopping.";
    reviewNote.hidden = true;
    settings.append(reviewNote);
    const list = createElement("ul", "list");
    list.setAttribute("aria-label", "Recipe ingredients");
    const emptyMessage = createElement("p", "empty");
    emptyMessage.textContent = "No ingredient lines were found in this recipe.";
    emptyMessage.hidden = recipe.ingredients.length > 0;
    const panelBody = createElement("div", "panel-body");
    const message = createElement("p", "message");
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");
    const actions = createElement("footer", "actions");
    const copyButton = createElement("button", "action copy");
    copyButton.type = "button";
    copyButton.textContent = "Copy ticked items";
    const shareButton = createElement("button", "action share");
    shareButton.type = "button";
    shareButton.textContent = "Share list";
    const orderButton = createElement("button", "action order-button");
    orderButton.type = "button";
    orderButton.textContent = "Order ingredients";
    orderButton.hidden = true;
    actions.append(copyButton, shareButton, orderButton);
    const orderForm = createElement("form", "order-form");
    orderForm.hidden = true;
    const formHeading = createElement("p", "eyebrow");
    formHeading.textContent = "Request from a local shop";
    const nameInput = createElement("input");
    nameInput.type = "text";
    nameInput.autocomplete = "name";
    nameInput.maxLength = 120;
    nameInput.required = true;
    const nameLabel = createElement("label");
    nameLabel.textContent = "Your name";
    nameLabel.append(nameInput);
    const phoneInput = createElement("input");
    phoneInput.type = "tel";
    phoneInput.autocomplete = "tel";
    phoneInput.maxLength = 32;
    phoneInput.required = true;
    const phoneLabel = createElement("label");
    phoneLabel.textContent = "Phone";
    phoneLabel.append(phoneInput);
    const addressInput = createElement("textarea");
    addressInput.autocomplete = "street-address";
    addressInput.maxLength = 500;
    addressInput.required = true;
    const addressLabel = createElement("label");
    addressLabel.textContent = "Delivery address";
    addressLabel.append(addressInput);
    const consentInput = createElement("input");
    consentInput.type = "checkbox";
    consentInput.required = true;
    const consentLabel = createElement("label", "consent-label");
    consentLabel.append(consentInput, document.createTextNode("I agree to share my name, phone and address with this shop for this order."));
    const submitOrderButton = createElement("button", "order-submit");
    submitOrderButton.type = "submit";
    submitOrderButton.textContent = "Send order request";
    const orderMessage = createElement("p", "order-message");
    orderMessage.setAttribute("role", "status");
    orderMessage.setAttribute("aria-live", "polite");
    const orderLinkRow = createElement("div", "order-link-row");
    orderLinkRow.hidden = true;
    const orderLinkInput = createElement("input");
    orderLinkInput.type = "url";
    orderLinkInput.readOnly = true;
    orderLinkInput.setAttribute("aria-label", "Private order link");
    const copyOrderLinkButton = createElement("button", "order-submit");
    copyOrderLinkButton.type = "button";
    copyOrderLinkButton.textContent = "Copy link";
    orderLinkRow.append(orderLinkInput, copyOrderLinkButton);
    orderForm.append(formHeading, nameLabel, phoneLabel, addressLabel, consentLabel, submitOrderButton, orderMessage, orderLinkRow);
    panelBody.append(settings, list, emptyMessage, orderForm, message);
    panel.append(head, panelBody, actions);
    shadow.append(style, backdrop, trigger, panel);
    document.body.append(host);
    const entries = recipe.ingredients.map((line) => ({
        parsed: parseIngredient(line),
        checked: true,
    }));
    let selectedIndex = 0;
    let pendingOrderCredentials;
    if (analytics) {
        orderButton.hidden = false;
        orderButton.disabled = true;
        orderButton.textContent = "Checking shop…";
        void analytics.getOrderingAvailability().then((availability) => {
            orderButton.disabled = false;
            if (availability === "enabled") {
                orderButton.hidden = false;
                orderButton.textContent = "Order ingredients";
            }
            else {
                orderButton.hidden = true;
                if (availability === "unavailable") {
                    setMessage("Ordering is unavailable right now. You can still copy or share your list.", true);
                }
            }
        });
    }
    function selectedServing() {
        return servingOptions[selectedIndex];
    }
    function setMessage(text, isError = false) {
        message.textContent = text;
        message.setAttribute("role", isError ? "alert" : "status");
    }
    function isNotAdjusted(entry) {
        return (selectedServing().multiplier !== 1 &&
            (entry.parsed.status !== "parsed" ||
                entry.parsed.quantity === null ||
                /\bto taste\b/i.test(entry.parsed.note ?? "")));
    }
    function updateActions() {
        const hasCheckedItems = entries.some((entry) => entry.checked);
        copyButton.disabled = !hasCheckedItems;
        shareButton.disabled = !hasCheckedItems;
    }
    function renderIngredients() {
        list.replaceChildren();
        reviewNote.hidden = selectedServing().multiplier === 1;
        for (const entry of entries) {
            const item = createElement("li", "item");
            const checkbox = createElement("input", "checkbox");
            checkbox.type = "checkbox";
            checkbox.checked = entry.checked;
            checkbox.setAttribute("aria-label", `Include ${entry.parsed.original} in shopping list`);
            const copy = createElement("span", "item-copy");
            const scaled = scaleIngredient(entry.parsed, selectedServing().multiplier);
            copy.textContent = scaled.text;
            if (isNotAdjusted(entry)) {
                const status = createElement("span", "not-adjusted");
                status.textContent = "not adjusted";
                copy.append(status);
            }
            checkbox.addEventListener("change", () => {
                entry.checked = checkbox.checked;
                updateActions();
            });
            item.append(checkbox, copy);
            list.append(item);
        }
        updateActions();
    }
    function closePanel() {
        panel.hidden = true;
        panel.setAttribute("aria-hidden", "true");
        backdrop.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
        trigger.focus();
    }
    function setOrderMessage(text, isError = false) {
        orderMessage.textContent = text;
        orderMessage.setAttribute("role", isError ? "alert" : "status");
    }
    function openPanel() {
        panel.hidden = false;
        panel.setAttribute("aria-hidden", "false");
        backdrop.hidden = false;
        trigger.setAttribute("aria-expanded", "true");
        closeButton.focus();
    }
    function buildListText() {
        const chosen = entries.filter((entry) => entry.checked);
        if (chosen.length === 0)
            return null;
        const lines = chosen.map((entry) => {
            const text = scaleIngredient(entry.parsed, selectedServing().multiplier).text;
            return isNotAdjusted(entry) ? `not adjusted — ${text}` : text;
        });
        return `${recipe.title}\nServings: ${selectedServing().label}\n\n${lines
            .map((line) => `• ${line}`)
            .join("\n")}`;
    }
    async function copyList() {
        const text = buildListText();
        if (!text) {
            setMessage("Tick at least one ingredient to make your list.");
            return;
        }
        try {
            if (!navigator.clipboard?.writeText) {
                throw new Error("Clipboard access is unavailable in this browser.");
            }
            await navigator.clipboard.writeText(text);
            analytics?.track("list_copied");
            setMessage("Shopping list copied.");
        }
        catch (error) {
            console.error("[Cooksy] Could not copy the shopping list.", error);
            setMessage("Could not copy the list. Check clipboard access and try again.", true);
        }
    }
    async function shareList() {
        if (typeof navigator.share !== "function") {
            await copyList();
            return;
        }
        const text = buildListText();
        if (!text) {
            setMessage("Tick at least one ingredient to make your list.");
            return;
        }
        try {
            await navigator.share({ title: recipe.title, text });
            analytics?.track("list_shared");
            setMessage("Shopping list shared.");
        }
        catch (error) {
            if (typeof error === "object" &&
                error !== null &&
                "name" in error &&
                error.name === "AbortError") {
                return;
            }
            console.error("[Cooksy] Could not share the shopping list.", error);
            setMessage("Could not share the list. Try copying it instead.", true);
        }
    }
    async function submitOrder(event) {
        event.preventDefault();
        const chosen = entries.filter((entry) => entry.checked);
        if (chosen.length === 0) {
            setOrderMessage("Tick at least one ingredient to order.", true);
            return;
        }
        if (!analytics) {
            setOrderMessage("Ordering is unavailable. You can still copy or share your list.", true);
            return;
        }
        submitOrderButton.disabled = true;
        setOrderMessage("Sending your request…");
        try {
            if (!pendingOrderCredentials) {
                const privateBytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
                pendingOrderCredentials = {
                    submissionKey: globalThis.crypto.randomUUID(),
                    privateToken: Array.from(privateBytes, (byte) => byte.toString(16).padStart(2, "0")).join(""),
                };
            }
            const payload = {
                ...pendingOrderCredentials,
                name: nameInput.value,
                phone: phoneInput.value,
                address: addressInput.value,
                shareConsent: true,
                recipeUrl: location.href,
                recipeName: recipe.title,
                servings: selectedServing().label,
                ingredients: chosen.map((entry) => ({
                    text: scaleIngredient(entry.parsed, selectedServing().multiplier).text,
                    notAdjusted: isNotAdjusted(entry),
                })),
            };
            const { orderUrl } = await analytics.submitOrder(payload);
            orderLinkInput.value = orderUrl;
            pendingOrderCredentials = undefined;
            orderLinkRow.hidden = false;
            nameInput.disabled = true;
            phoneInput.disabled = true;
            addressInput.disabled = true;
            consentInput.disabled = true;
            submitOrderButton.hidden = true;
            setOrderMessage("Request sent. Save this private link to check or update your order.");
        }
        catch (error) {
            setOrderMessage(`${error instanceof Error ? error.message : "The order could not be submitted."} You can still copy or share your list.`, true);
        }
        finally {
            submitOrderButton.disabled = false;
        }
    }
    trigger.addEventListener("click", () => {
        analytics?.track("widget_open");
        openPanel();
    });
    closeButton.addEventListener("click", closePanel);
    backdrop.addEventListener("click", closePanel);
    servingsSelect.addEventListener("change", () => {
        try {
            const nextIndex = Number(servingsSelect.value);
            if (!Number.isInteger(nextIndex) || !servingOptions[nextIndex]) {
                throw new RangeError("Invalid serving selection.");
            }
            selectedIndex = nextIndex;
            setMessage("");
            renderIngredients();
        }
        catch (error) {
            console.error("[Cooksy] Could not adjust servings.", error);
            setMessage("Could not adjust servings. Please try again.", true);
        }
    });
    copyButton.addEventListener("click", () => void copyList());
    shareButton.addEventListener("click", () => void shareList());
    orderButton.addEventListener("click", () => {
        orderForm.hidden = !orderForm.hidden;
        if (!orderForm.hidden) {
            panelBody.scrollTop = panelBody.scrollHeight;
            nameInput.focus();
        }
    });
    orderForm.addEventListener("submit", (event) => void submitOrder(event));
    copyOrderLinkButton.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(orderLinkInput.value);
            setOrderMessage("Private order link copied. Keep it safe.");
        }
        catch (error) {
            console.error("[Cooksy] Could not copy the private order link.", error);
            setOrderMessage("Could not copy the link. Select and copy it manually.", true);
        }
    });
    panel.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !panel.hidden) {
            event.preventDefault();
            closePanel();
            return;
        }
        if (event.key !== "Tab" || panel.hidden)
            return;
        const focusable = Array.from(panel.querySelectorAll('button:not(:disabled), select:not(:disabled), input:not(:disabled), textarea:not(:disabled)')).filter((element) => !element.closest("[hidden]"));
        if (focusable.length === 0)
            return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && shadow.activeElement === first) {
            event.preventDefault();
            last.focus();
        }
        else if (!event.shiftKey && shadow.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });
    renderIngredients();
}
function startWidget() {
    if (typeof document === "undefined" || !document.documentElement)
        return;
    const widgetScript = document.currentScript instanceof HTMLScriptElement
        ? document.currentScript
        : document.querySelector("script[data-site-key]");
    let observer = null;
    const tryMount = () => {
        try {
            if (document.querySelector("[data-cooksy-widget]")) {
                observer?.disconnect();
                return;
            }
            const recipe = findRecipeOnPage();
            if (!recipe || !document.body)
                return;
            observer?.disconnect();
            mountWidget(recipe, createWidgetAnalytics(widgetScript, location.href));
        }
        catch (error) {
            observer?.disconnect();
            reportWidgetError(error);
        }
    };
    const initialize = () => {
        tryMount();
        if (document.querySelector("[data-cooksy-widget]"))
            return;
        try {
            observer = new MutationObserver(tryMount);
            observer.observe(document.documentElement, {
                childList: true,
                subtree: true,
            });
        }
        catch (error) {
            reportWidgetError(error);
        }
    };
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initialize, { once: true });
    }
    else {
        initialize();
    }
}
startWidget();

})();
