# Grade Tracker Sync for BRACU Connect (unofficial)

An optional browser add-on for the [Grade Tracker](https://toi2.github.io/grade_tracker/). It saves you downloading your grade sheet PDF and choosing it by hand. It is a student project, not a BRAC University product. Firefox users can get it from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/grade-tracker-sync-for-bracu/), where it is called "Grade Tracker Sync for BRACU". It is not in the Chrome Web Store, so Chrome and Brave users load it by hand.

## What it does

1. In the tracker you click **Import grades**, then **Sync from Connect**.
2. The add-on opens your grade sheet page on Connect in a new tab.
3. You sign in on Connect's own page if asked. If you land somewhere else, such as the dashboard, a small box in the corner links to your grade sheet.
4. When Connect loads your grade sheet, the add-on takes a copy of that PDF, gives it to the tracker tab and brings that tab forward.
5. The tracker shows the usual preview. Nothing is added until you click **Add to tracker**.

It does not click or type anything on Connect for you. A sync you have started is forgotten after 10 minutes, after one PDF, or when either tab is closed. It only follows the Connect tab it opened, so do not switch to another one.

## Permissions

| Permission | Why |
|---|---|
| Run on `connect.bracu.ac.bd` | To notice the grade sheet PDF when Connect loads it, and to show the box with the link |
| Run on `toi2.github.io/grade_tracker/` | To receive your click on **Sync from Connect** (under **Import grades**) and hand the PDF back |
| Storage | To remember, in memory only, which two tabs are syncing and until when |

Your browser may word the first two as "access your data for" those sites. The add-on has no permission to read cookies or passwords, to watch your web traffic, or to run on other sites. The development builds can also run on `localhost` and `127.0.0.1`.

## Privacy

- It never reads, keeps or sends your password, cookies or sign-in tokens.
- On Connect it looks at the address of the page's requests only to find the grade sheet one, and reads only that answer's PDF. When you have not started a sync it keeps nothing.
- The PDF is held in memory only while it is passed to the tracker tab. It is never written to storage.
- It makes no network requests of its own, loads no outside code and has no analytics.

One technical detail: on a Connect page that has just loaded, if the grade sheet arrives before the add-on knows whether you started a sync, it holds a copy for that moment and throws it away if you did not.

## Install

### Firefox (128 or newer, on a computer)

1. Open [Grade Tracker Sync for BRACU](https://addons.mozilla.org/firefox/addon/grade-tracker-sync-for-bracu/) on Firefox Add-ons.
2. Click **Add to Firefox** and accept.
3. Reload the tracker.

If nothing happens on Connect, open `about:addons`, choose the add-on and check under **Permissions** that both sites are allowed.

### Chrome (111 or newer) and Brave

These need the add-on built and loaded by hand. First download this project (on [GitHub](https://github.com/toi2/grade_tracker), **Code**, then **Download ZIP**, and unzip it). Then, in the project folder, build it (needs [Node.js](https://nodejs.org/) 22.2 or newer; nothing else to install):

```
npm run build:extension
```

This makes `dist/chrome` and `dist/firefox`, with a zip of each. In Chrome:

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose the `dist/chrome` folder.
4. Reload the tracker.

Brave works the same way, from `brave://extensions`. The add-on has been used with the real Connect site in Brave; Chrome itself has not been tried yet.

## Developing

`dist/firefox-dev` and `dist/chrome-dev` also work with a tracker started by `npm start` (`http://localhost:8000` or `http://127.0.0.1:8000`). Do not give these to anyone else.

To try your own build in Firefox:

1. Run `npm run build:extension`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on**.
4. Choose `dist/firefox/manifest.json` (or the one in `dist/firefox-dev`).
5. Reload the tracker.

A temporary add-on is removed when Firefox closes; load it again next time.

The scripts in this folder cannot be loaded as they are: the build writes the trusted addresses into them.

| File | What it does |
|---|---|
| `hook.js` | Runs inside Connect's page and copies the grade sheet response |
| `connect.js` | Shows the box on Connect and passes the PDF on |
| `tracker.js` | Talks to the tracker page |
| `background.js` | Remembers the pending sync and checks every message |
