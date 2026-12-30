# Store listing

Text to paste into the Chrome Web Store and Firefox Add-ons forms.

**Files:** run `npm run build:extension`, then upload `dist/grade-tracker-sync-chrome.zip` or `dist/grade-tracker-sync-firefox.zip`. Never upload a `-dev` folder.

**Picture:** `docs/store-screenshot.png` (1280 x 800, made-up courses)

**Category:** Education (Chrome). In Firefox, pick the closest one offered.

**Language:** English

**Website:** https://toi2.github.io/grade_tracker/

**Privacy policy:** https://github.com/toi2/grade_tracker/blob/main/extension/PRIVACY.md

## Short summary

Sends your Connect grade sheet to the Grade Tracker when you ask. Not a BRAC University product.

## Description

Fill in your past semesters in the free Grade Tracker without downloading your grade sheet by hand.

How it works:

1. Open https://toi2.github.io/grade_tracker/, click "Import grades", then "Sync from Connect".
2. Sign in on BRACU Connect's own page if asked, then open your grade sheet.
3. Your semesters appear in a preview in the tracker. Nothing is added until you confirm.

Private by design: it never reads your password, cookies or sign-in tokens, and your grade sheet is not uploaded to any server. It works only on Connect and the Grade Tracker, and only copies a grade sheet after you click Sync.

This is an unofficial, non-profit student project. It is not made or endorsed by BRAC University. It is only useful to BRACU students with a Connect account.

## Single purpose (Chrome)

Copies the user's own grade sheet PDF from BRACU Connect to the Grade Tracker website when the user clicks "Sync from Connect".

## Why each permission is needed (Chrome)

- **storage:** remembers, in session memory only, which two tabs are syncing and when the request expires.
- **Access to connect.bracu.ac.bd:** to copy the grade sheet PDF when the page loads it, and to show a small box that links to the grade sheet page.
- **Access to toi2.github.io/grade_tracker:** to receive the user's click on "Sync from Connect" and hand over the PDF.
- **Remote code:** no. All code is in the package.

## Data use (Chrome)

The grade sheet holds a name, student ID and grades. It is handled only inside the user's browser and is not sent to the developer or anyone else. Describe it that way, and answer the form's questions as it words them.

## Notes for reviewers

Signing in needs a BRAC University student account, so the full flow cannot be tested without one. The source code and automated tests are at https://github.com/toi2/grade_tracker (folder `extension/`). The package is made by `npm run build:extension`, which only fills in the trusted addresses; nothing is minified. Without an account, you can check that clicking "Sync from Connect" opens the Connect sign-in page and that a small box appears on other Connect pages.
