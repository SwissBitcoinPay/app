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

One line per theme in each section (`Bank card`, `Contacts`, …), its theme in bold first: a change
completes its theme's line, or adds one when the section has none.

Only this Markdown, which the app reads (`src/lib/release-notes/markdown.ts`), and the feature
previews' markers (below); anything else fails the tests:

```md
### New

- **Theme**: what changes, on one line, **bold** where it matters.

### Improved

### Fixed
```

Then run `npm run release-notes`: it writes the notes into the app
(`src/features/release-notes/notes.generated.ts`). A test fails until it is run.

## Feature previews

A notable new feature or improvement, never a fix, also presents itself in a small animated window
after the update (`src/features/feature-previews/`), and its scene shows under its line in What's
new. Its change adds:

- its title and its sentence, in every language, to `featurePreviews.items` of the translations
  (`src/i18n/locales/`), which the window shows: a title as short as possible, one word, three at
  most (`Visa & Mastercard`), the sentence says the rest; 60 characters at most for the title, 160
  for the sentence (`src/__tests__/feature-previews.test.ts`);
- its id in a marker at the end of its theme's line of notes, in every language, in the same
  folder, unseen on GitHub:
  `- **Contacts**: In Send, pick a saved recipient. <!-- preview:contacts -->`. A line may end with
  several markers: What's new then shows each preview's small scene with its title and sentence;
- its id to `next/previews.json`, a JSON array of ids (`^[a-z][a-z0-9-]{0,31}$`), the most
  important first;
- its targets to `PREVIEWS` (`src/features/feature-previews/registry.ts`): the audiences (owner,
  card holder; an employee's device shows none), the layouts (computer, phone) and the platforms
  (web, iOS, Android) where the feature exists, and the screen "Try it" opens (`tillMode` when it
  opens with the account closed: no passkey asked; a setting: its phone's page and its block,
  `/settings/<rubric>?focus=<anchor>`, which a computer shows in its tab);
- its scene to `SCENES` (`src/features/feature-previews/scenes.ts`), drawn in the app with
  Reanimated (`scenes/Scene.tsx`).

`npm run release-notes` writes the ids into the app
(`src/features/feature-previews/releases.generated.ts`). Nothing more at a release: the file moves
with `next/`. An id is never used again, nor removed from a released version: the accounts keep
the ids they saw.

## The GitHub release

The description of a version's GitHub release is its English notes, `en.md` without the previews'
markers, written by the production release when it creates the release to attach the APKs of our
F-Droid repository (`fdroid-publish`, `.github/workflows/release-production.yml`), or when it finds
the release with an empty description. Zapstore shows it as the version's notes
(`docs/zapstore.md`), comments included. A description already written, by hand for example, is
never replaced. The release fails before touching the GitHub release when the version's `en.md` is
missing or empty.

## The stores' notes

Google Play's and the App Store's "What's new" are never written by hand: the production release
has Claude write them from the version's notes (without the previews' markers), in the same 7
languages, within each store's rules, then checks them (length, no Markdown, no other platform's
name) before sending the version for review (`scripts/store-notes.js`, `scripts/store-release.js`).
The release job's log shows them.

## Releasing a version

1. Rename `next/` after the version (`3.0.0/`).
2. Add the version and its date to `RELEASES` (`src/features/release-notes/releases.ts`).
3. Run `npm run release-notes`.
4. The changelog of our F-Droid repository's listing in each store language,
   `fastlane/metadata/android/<locale>/changelogs/<highest versionCode>.txt`
   (`fastlane-changelogs.test.ts` fails until they are there).

A release changes no dependency: in `package.json` and `package-lock.json`, only the version
moves. Expo's patches, like every other package, come with the weekly update
(`npm run deps:update`, `AGENTS.md`).

From 3.0.0 on, a test fails for a version of `package.json` released without its notes.
