# Release notes

What the app shows in **What's new**, opened from the version number (next to the logo on a
computer, at the bottom of Settings on a phone). One folder per version, one Markdown file per
language: `fr.md` (the source), `en.md`, `de.md`, `it.md`, `es.md`, `pt.md`, `fi.md`. Swiss German
is German in Swiss spelling, written by the app.

- `next/`: the version being made. Shown in the staging app only, as "Next version".
- `3.0.0/`, …: the released versions, shown from the version that released them on.

## Writing

For users, in their words: what they can do, see or no longer suffer from. Never a pull request's
title, a file or a technical term. The app's own labels, as the app writes them.

Only this Markdown, which the app reads (`src/lib/release-notes/markdown.ts`); anything else fails
the tests:

```md
### New

- One change, on one line, **bold** where it matters.

### Improved

### Fixed
```

Then run `npm run release-notes`: it writes the notes into the app
(`src/features/release-notes/notes.generated.ts`). A test fails until it is run.

## The stores' notes

What Google Play and the App Store show for a version, sent with it for review by the production
release (`scripts/store-release.js`): in each version's folder, `google-play/<language>.txt` and
`app-store/<language>.txt`, in the same 7 languages. Written from the version's notes, in the same
words, within each store's rules (`scripts/store-notes.js`; the tests fail otherwise):

- plain text, no Markdown: `New`, `Improved`, `Fixed` on their own line, then one `• ` line per
  change;
- Google Play: at most 500 characters per language, only what the Android app changes, never the
  name of another platform (iPhone, iPad, App Store…);
- App Store: at most 4000 characters, only what the iPhone and iPad app changes, never the name of
  another platform (Android, Google, F-Droid…);
- what the store's reviewers allow: no price, no promotion, no call to action.

## Releasing a version

1. Rename `next/` after the version (`3.0.0/`).
2. Add the version and its date to `RELEASES` (`src/features/release-notes/releases.ts`).
3. Run `npm run release-notes`.
4. Write the version's stores' notes (above).
5. F-Droid: in `fdroid/metadata/ch.swissbitcoinpay.checkout.yml`, each build's `versionName`,
   `versionCode` and `commit` for the version, `CurrentVersion` and `CurrentVersionCode`, and its
   changelog in each store language,
   `fastlane/metadata/android/<locale>/changelogs/<highest versionCode>.txt`
   (`fdroid-recipe.test.ts` and `fastlane-changelogs.test.ts` fail until they are there).

From 3.0.0 on, a test fails for a version of `package.json` released without its notes; from
3.0.1 on, without its stores' notes.
