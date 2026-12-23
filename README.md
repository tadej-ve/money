# Money

A small income, expense and balance tracker for a phone. The balance carries over from month to month, so months can end below zero. It is a plain website with no account, server, tracking or outside libraries.

**Your data:** entries are saved only in the browser storage of the phone you use. They are never in this repository. The page's security policy blocks it from contacting any other site. Clearing the browser's data or removing the app deletes them, so use Settings > Back up now and then. Backup files are not encrypted.

## Put it on your phone

Open the site once with internet, then:

- **iPhone (Safari):** Share > Add to Home Screen. Open it from there *before* adding entries, because the home screen app keeps its data separate from Safari.
- **Android (Chrome):** menu > Add to Home screen > Install.

## Change it

| File | What it does |
|---|---|
| `core.js` | Dates, totals, balance, recurring entries, backup checks |
| `app.js` | Screens and saving |
| `style.css`, `theme.js` | Look, and the dark or light choice |
| `sw.js` | Offline copy. Raise the number in `CACHE` with every change, or phones keep the old version |

Try it locally with `python3 -m http.server`, and run the tests with `node --test`. There is no build step.

Fonts: Manrope for text, Sora for numbers (OFL). Icons: Phosphor (MIT). Licences are in `fonts/` and `icons/`.
