# OSRS Screenshot Gallery

Browse, search and chart your RuneLite screenshots. Drag your screenshot folder
onto the page to get a dashboard (activity calendar, kill count and level progress,
play times, collection log) and a searchable gallery.

**Nothing is uploaded.** The site is a static page. Your browser reads the
screenshots from your own disk and shows them through local object URLs. There's
no server, no account and no analytics.

## Using it

1. In RuneLite, right-click the camera button at the top right of the window and
   choose **Open screenshot folder…**
2. Drag your username folder (or the whole `screenshots` folder) onto the page.

Chrome and Edge remember the folder, so new screenshots appear on the next visit.
Safari and Firefox can't keep folder access. Instead the page keeps a saved copy:
the list of screenshots and their thumbnails, stored in the browser (IndexedDB).
After a reload the dashboard and gallery come straight back; drop the folder
again to see full-size images or pick up new screenshots. *Close* removes the
saved list, and *How it works → Clear cached thumbnails* removes the thumbnails.

Star any screenshot (or press **F** in the viewer) to add it to the **Favorites**
tab. Favorites are kept in this browser and survive reloads and rescans.

## Hosting on GitHub Pages

The site is `docs/`. It has no build step and no dependencies.

1. Push this repo to GitHub.
2. Go to **Settings → Pages → Build and deployment → Deploy from a branch**, and pick `main` and `/docs`.

It will be served at `https://<user>.github.io/<repo>/`. All paths are relative,
so you can also copy `docs/` into another Pages site as a subfolder.

## Optional: an example set

Visitors normally see the drop screen. To show a set of screenshots instead (for
example, your own as a demo):

1. Edit `gallery.config.json` to choose the accounts, and the categories to leave out.
   `Trades` (other players' names) and `bank` are left out by default.
2. Run `npm install && npm run build`. This writes resized WebP files to `docs/media/`
   and a list to `docs/data/manifest.json`, about 50 MB for 350 screenshots.
3. In `docs/index.html`, set `data-manifest="data/manifest.json"`.
4. Remove `docs/data/` and `docs/media/` from `.gitignore`, then commit and push.

Screenshots show chat, nearby players and your inventory. Look through anything
you publish. Visitors can still drop their own folder over the example set.

## Development

```sh
npm run serve     # http://localhost:8080
npm run build     # refresh the example set (incremental)
npm run rebuild   # re-encode everything
```

| File | Purpose |
|---|---|
| `docs/index.html` | Page shell, how-to, dialogs |
| `docs/assets/app.js` | Dashboard charts (plain SVG), gallery, lightbox, URL-hash state |
| `docs/assets/local.js` | Folder drop and pick, remembering the folder, thumbnail generation and cache |
| `docs/assets/parse.js` | RuneLite filename parser, shared with the build script |
| `docs/assets/styles.css` | Styles; chart colours are a colourblind-checked palette |
| `scripts/build.mjs` | Builds the optional example set |

Every view has its own URL, e.g. `#/gallery?acct=YourName&cat=Collection%20Log&q=fang`.
A link to a screenshot (`&shot=<id>`) works for anyone who loads the same files,
because ids come from the account, category and filename.

---

A fan-made tool. Not affiliated with Jagex Ltd. or RuneLite. Old School RuneScape
is a trademark of Jagex Ltd.
