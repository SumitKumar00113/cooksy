# PRD: Shop This Recipe widget

Version 0.4 · 25 December 2026

Shop This Recipe is a widget that turns a recipe on a website into an adjustable, shareable shopping list. Version 1 aims to get one real recipe site using it.

## 1. Problems to test

- **Reader (hypothesis):** making a correctly scaled shopping list by hand is tedious.
- **Site owner (hypothesis):** they cannot see which recipes readers intend to cook.

## 2. Users

- **Reader:** wants a correct list in a few taps, with no account.
- **Site owner:** wants easy setup, no broken layout and simple numbers.
- **Operator:** adds pilot sites by hand and fixes failures.

## 3. Build order

| Phase | Build | Move on when |
| --- | --- | --- |
| 1. Demo | Widget on a demo page, rule-based parsing, no backend | Several food bloggers have seen it |
| 2. Pilot | Events, AI fallback, site key added by hand | One site has installed it |
| 3. Local-shop ordering | Private, test-shop order flow using the widget and existing API | The order lifecycle and access controls pass PostgreSQL integration tests |
| 4. Expand | Publisher self-service and dashboard | Readers use the list |

## 4. Version 1 requirements

| ID | Requirement | Phase | Priority |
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
| F11 | Enable ordering per site and add one test shop per site with a command | 3 | Must |
| F12 | Let readers submit their name, phone, address, explicit sharing consent, and only their ticked ingredients | 3 | Must |
| F13 | Give the shop a private page to price or reject new orders, and give each reader a private order link to accept or reject the price | 3 | Must |
| F14 | Enforce the order status transitions on the server and let the shop mark accepted orders delivered | 3 | Must |
| F15 | Print an order sheet with a greeting, recipe name, servings, ingredients, a recipe QR code, and website name | 3 | Must |
| F16 | Keep only hashes of private link tokens; omit personal details and tokens from analytics and logs; validate, rate-limit, and deduplicate orders | 3 | Must |
| F17 | Keep copy and share working when ordering is disabled or unavailable | 3 | Must |
| F18 | Verify the order flow, invalid status changes, duplicate submissions, and cross-shop access with PostgreSQL integration tests | 3 | Must |
| F19 | Let readers copy their private order link and see order status and rupee price; let the operator delete an order’s personal details by command | 3 | Must |

### Phase 3: local-shop order flow

1. The reader opens an enabled widget, enters their name, phone, and address,
   agrees to share those details with the shop, and submits the order. Only
   ticked ingredients are included. Items that were not scaled retain a
   “not adjusted” label for the shop. The order saves a snapshot of its
   recipe name, servings, website name, and selected ingredients. After
   submission, the reader sees a “Copy link” button for the private order
   link.
2. The shop opens its private page to see new orders, then sets a total price
   or rejects an order.
3. The reader’s private order page shows the current status and price in
   rupees. The reader can accept a priced order or cancel an order while it
   is `requested` or `priced`; rejecting the price sets it to `cancelled`.
4. The shop marks an accepted order as delivered.
5. The shop can print a sheet with a greeting, recipe name, servings,
   ingredients, a QR code to the recipe, and the website name.

The server permits only these status transitions:

| Current status | Allowed next status |
| --- | --- |
| `requested` | `priced`, `rejected`, `cancelled` |
| `priced` | `accepted`, `cancelled` |
| `accepted` | `delivered` |
| `rejected`, `cancelled`, `delivered` | None |

Use one test shop per site, configured by a command. Protect shop pages and
individual order links with long, random private links, storing only token
hashes; place tokens in URL fragments so they are not sent in requests or
referrers, and scope shop access to its own orders. Private pages must set
no-referrer and noindex protections. Render all user-entered text as plain
text. Provide a command to delete an order’s personal details. Do not add
payment processing, SMS, WhatsApp APIs, or user accounts. Ordering is shown
only when enabled for the site. Ordering failures must not prevent copying or
sharing a list.

## 5. Rules

- Keep the original ingredient line available. If parsing is uncertain, show it unchanged.
- Never invent a quantity or substitute an ingredient.
- Scale with ordinary code. Do not scale “to taste” items.
- Unticked items never appear in copied or shared text.
- Keep order names, phone numbers, addresses, and private links out of analytics and logs.
- If the service fails, the host page keeps working.

## 6. Technical approach

- **Widget:** TypeScript and Shadow DOM, under 30 KB compressed, loaded asynchronously, usable within 2 seconds on typical 4G.
- **Backend (from phase 2):** one Node.js service with PostgreSQL; extend the existing `apps/api` for ordering rather than adding a service.
- **Endpoints:** get widget configuration, parse ingredients, record events, and support the order lifecycle and private shop/order pages.
- **Security:** HTTPS, domain allowlist, rate limits and a hard AI spending cap. A script can fake a domain, so the allowlist alone is not protection.
- **Privacy:** no accounts or cookies. A temporary ID for each page view links one visit’s events. Review Indian data protection duties before launch.
- **Recipe identity:** site plus page address without tracking parameters.
- **Dependencies:** use `qrcode-generator` 1.4.4 for printed QR codes; ask for approval before adding any other dependency.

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
| A private order link is disclosed or guessed | Use long random links, scope shop access, and test cross-shop denial |

## 9. Later, only if readers use the list

- Publisher registration, domain verification, key rotation and dashboard.
- WordPress plugin.
- Grocery links or cart handoff, subject to the grocer’s approval.
- Savings goals as tracking only, with no money held.

## 10. Open questions

- Which site will pilot it, and what is it built with?
- How many hours a week can be spent building, and is anyone else helping?
