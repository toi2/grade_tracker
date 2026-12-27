# Privacy policy: Grade Tracker Sync (unofficial)

Last updated: 27 December 2026

Grade Tracker Sync copies your grade sheet PDF from BRACU Connect to the [Grade Tracker](https://toi2.github.io/grade_tracker/) in your own browser, when you ask it to. It is a student project and not a BRAC University product.

## What it handles

- **Your grade sheet PDF.** It contains your name, student ID, courses and grades. After you click **Sync from Connect**, the add-on copies this PDF from the Connect tab it opened and passes it to your tracker tab.
- **Two tab numbers and an expiry time.** These are kept in memory so that it knows which tabs are syncing. They are removed when the sync finishes, when either tab is closed, or after 10 minutes, at the latest the next time the add-on checks them, and always when the browser closes.

## What it does not do

- It does not read or keep your password, cookies or sign-in tokens.
- It does not send anything to the developer or to any other company. It makes no network requests of its own.
- It does not store the PDF.
- It has no analytics, ads or tracking, and it does not sell or share data.

If a grade sheet loads before the add-on knows whether you started a sync, it holds a copy in memory for that moment and discards it if you did not.

## After the sync

The tracker reads the PDF in your browser and shows a preview. Only the courses you choose to add are saved, in your browser's storage for the tracker site. Your name and student ID are not saved. You can delete the courses in the tracker, or clear the site's data in your browser.

## Questions

Open an issue at https://github.com/toi2/grade_tracker/issues. Issues are public, so do not include your grades or student ID.
