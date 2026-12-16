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

## Feature previews

A notable new feature or improvement, never a fix, also presents itself in a small animated window
after the update (`src/features/feature-previews/`). Its change adds, with its line of notes:

- its id to `next/previews.json`, a JSON array of ids (`^[a-z][a-z0-9-]{0,31}$`), the most
  important first;
- its targets to `PREVIEWS` (`src/features/feature-previews/registry.ts`): the audiences (owner,
  employee, card holder), the layouts (computer, phone) and the platforms (web, iOS, Android) where
  the feature exists, and the screen "Try it" opens;
- its scene to `SCENES` (`src/features/feature-previews/scenes.ts`), drawn in the app with
  Reanimated (`scenes/Scene.tsx`), and its texts in every language (`featurePreviews.items.<id>`).

`npm run release-notes` writes the ids into the app
(`src/features/feature-previews/releases.generated.ts`). Nothing more at a release: the file moves
with `next/`. An id is never used again, nor removed from a released version: the accounts keep
the ids they saw.

## The GitHub release

The description of a version's GitHub release is its English notes, `en.md` as it is, written by
the production release when it creates the release (`fdroid-publish`,
`.github/workflows/release-production.yml`), or when it finds the release with an empty
description. A description already written, by hand for example, is never replaced. The release
fails before touching the GitHub release when the version's `en.md` is missing or empty.

## The stores' notes

Google Play's and the App Store's "What's new" are never written by hand: the production release
has Claude write them from the version's notes, in the same 7 languages, within each store's rules,
then checks them (length, no Markdown, no other platform's name) before sending the version for
review (`scripts/store-notes.js`, `scripts/store-release.js`). The release job's log shows them.

## Releasing a version

1. Expo's patches, in a commit of their own: `npm run doctor:latest` checks the packages against
   the versions Expo's servers recommend today (the CI checks them against the installed `expo`'s
   list only). When it names packages, run `npx expo install --fix`, pin each version exactly,
   then `EXPO_OFFLINE=1 npx expo install --fix` (the installed `expo`'s list, which the CI
   checks); `npm ls --all`, `npm run doctor` and `npm run check` pass.
2. Rename `next/` after the version (`3.0.0/`).
3. Add the version and its date to `RELEASES` (`src/features/release-notes/releases.ts`).
4. Run `npm run release-notes`.
5. F-Droid: in `fdroid/metadata/ch.swissbitcoinpay.checkout.yml`, each build's `versionName`,
   `versionCode` and `commit` for the version, `CurrentVersion` and `CurrentVersionCode`, and its
   changelog in each store language,
   `fastlane/metadata/android/<locale>/changelogs/<highest versionCode>.txt`
   (`fdroid-recipe.test.ts` and `fastlane-changelogs.test.ts` fail until they are there).

From 3.0.0 on, a test fails for a version of `package.json` released without its notes.
