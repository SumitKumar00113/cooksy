# PRD: Shop This Recipe widget

Version 0.3 · 24 December 2026

Shop This Recipe is a widget that turns a recipe on a website into an adjustable, shareable shopping list. Version 1 aims to get one real recipe site using it.

## 1. Problems to test

- **Reader (hypothesis):** making a correctly scaled shopping list by hand is tedious.
- **Site owner (hypothesis):** they cannot see which recipes readers intend to cook.

## 2. Users

- **Reader:** wants a correct list in a few taps, with no account.
- **Site owner:** wants easy setup, no broken layout and simple numbers.
- **Operator:** adds pilot sites by hand and fixes failures.

## 3. Build order

| Step | Build | Move on when |
| --- | --- | --- |
| 1. Demo | Widget on a demo page, rule-based parsing, no backend | Several food bloggers have seen it |
| 2. Pilot | Events, AI fallback, site key added by hand | One site has installed it |
| 3. Expand | Publisher self-service and dashboard | Readers use the list |

## 4. Version 1 requirements

| ID | Requirement | Step | Priority |
| --- | --- | --- | --- |
| F1 | Show the button only when Recipe JSON-LD is found | 1 | Must |
| F2 | Open a mobile-friendly, keyboard-usable panel in Shadow DOM | 1 | Must |
| F3 | Split ingredient lines into quantity, unit, name and note | 1 | Must |
| F4 | Scale by servings; offer 1×, 2× and 3× if servings are missing | 1 | Must |
| F5 | Untick pantry items, then copy or share the list | 1 | Must |
| F6 | Add a site, allowed domain and public key manually | 2 | Must |
| F7 | Use AI only for lines the rules cannot parse | 2 | Must |
| F8 | Record views, opens, copies and shares | 2 | Must |
| F9 | Send the site owner a weekly per-recipe report | 2 | Must |
| F10 | Show ingredient groups for the pilot site’s HTML | 2 | Should |

## 5. Rules

- Keep the original ingredient line available. If parsing is uncertain, show it unchanged.
- Never invent a quantity or substitute an ingredient.
- Scale with ordinary code. Do not scale “to taste” items.
- Unticked items never appear in copied or shared text.
- If the service fails, the host page keeps working.

## 6. Technical approach

- **Widget:** TypeScript and Shadow DOM, under 30 KB compressed, loaded asynchronously, usable within 2 seconds on typical 4G.
- **Backend (from step 2):** one Node.js service with PostgreSQL.
- **Endpoints:** get widget configuration, parse ingredients and record events.
- **Security:** HTTPS, domain allowlist, rate limits and a hard AI spending cap. A script can fake a domain, so the allowlist alone is not protection.
- **Privacy:** no accounts or cookies. A temporary ID for each page view links one visit’s events. Review Indian data protection duties before launch.
- **Recipe identity:** site plus page address without tracking parameters.

## 7. Success measures

These are proposed targets for the pilot. Run it for at least 4 weeks and until there are 100 unique opens.

| Measure | Target |
| --- | --- |
| Real sites using it | At least 1 |
| Page views with an open, out of those showing the button | At least 3% |
| Opens that end in a copy or share | At least 40% |
| Lines with quantity, unit and name all correct, on a 200-line test set | At least 90% |
| Lines showing a wrong quantity | 0 on the test set |
| Page views with a widget error | Under 1% |

## 8. Risks

| Risk | Response |
| --- | --- |
| No site installs it | Show the demo before building the backend |
| Readers do not use a list without a cart | Measure copies and shares before adding grocery links |
| Indian ingredient names parse badly | Test on real recipes and fall back to the original line |

## 9. Later, only if readers use the list

- Publisher registration, domain verification, key rotation and dashboard.
- WordPress plugin.
- Grocery links or cart handoff, subject to the grocer’s approval.
- Printed recipe sheet and greeting packed by a willing local shop.
- Savings goals as tracking only, with no money held.

## 10. Open questions

- Which site will pilot it, and what is it built with?
- How many hours a week can be spent building, and is anyone else helping?
