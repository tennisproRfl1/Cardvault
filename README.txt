CARDVAULT — FIRST WORKING PROTOTYPE
===================================

What is included
- Apple-inspired responsive interface designed for iPhone.
- Collection dashboard with total EUR estimate, unique cards, copies and sets.
- Live card search using the TCGdex public API.
- Card detail lookups and Cardmarket EUR trend/average pricing when supplied by the API.
- Add cards, increase quantities, remove cards, record condition.
- Local collection storage in this browser.
- Single-card and binder-page photo capture/preview.
- JSON backup export.
- Installable PWA manifest and service worker.

Important current limitations
- The scanner currently captures and previews photos; it does NOT automatically recognize cards.
- Binder photos are not yet split into individual cards.
- Condition is user-entered and does not change the market price in this prototype.
- The price shown is a database reference, not a guaranteed sale price or an appraisal. Some cards/variants have no price data.
- TCGdex is a third-party service. The app is not affiliated with or endorsed by Pokémon, Nintendo, Creatures, GAME FREAK or TCGdex.
- Data is stored only in the browser's local storage. Clearing browser data can remove the collection; export backups regularly.
- Price data licensing/usage terms and the exact marketplace match must be reviewed before public distribution.

How to run
1. Upload the contents of this folder to a static HTTPS host (for example, a private GitHub Pages repository or another static host).
2. Open the hosted HTTPS URL in Safari on the iPhone.
3. Use Share > Add to Home Screen.
4. Launch CardVault from its new Home Screen icon.

Camera capture and service-worker installation require HTTPS (or localhost).
Do not open index.html as a file and expect Add to Home Screen/PWA features to work.

API
TCGdex REST API: https://tcgdex.dev/rest
Card object and pricing: https://tcgdex.dev/reference/card
Search endpoint: https://tcgdex.dev/rest/cards

No API key is embedded. The app calls TCGdex directly from the browser.
