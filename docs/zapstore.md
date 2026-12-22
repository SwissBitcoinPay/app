# Zapstore

[Zapstore](https://zapstore.dev) is an Android app store on Nostr. sattle.me's listing there,
[`ch.swissbitcoinpay.checkout`](https://zapstore.dev/apps/ch.swissbitcoinpay.checkout), belongs to
our official Nostr account, which proved to Zapstore that it holds the key our APKs are signed with.

Never give the account's `nsec1…`, the signing key's file or its password to a website, a chat or a
coding agent: a maintainer runs the commands below, on their own computer.

## How a release reaches it

Zapstore's indexer reads this repository's GitHub releases and publishes each new one on our
listing. Our release does nothing for it, waits for nothing from it, and holds no key of it.

- [`zapstore.yaml`](../zapstore.yaml), read on `main`: which releases (`vX.Y.Z`), which APK
  (`arm64-v8a`'s, by the name [`scripts/fdroid-plan.js`](../scripts/fdroid-plan.js) gives it), and
  the listing's name, icon, links and tags.
- The APK is the GitHub release's, signed with our F-Droid key
  ([`fdroid/README.md`](../fdroid/README.md)). Zapstore pins an app to its signing certificate.
- The version's notes are the GitHub release's description
  ([`release-notes/README.md`](../release-notes/README.md)).
- The summary, description and screenshots are the store listing's, in English
  (`fastlane/metadata/android/en-US/`). The indexer does not update them on a claimed listing: see
  [Updating the listing](#updating-the-listing).

## Once, by hand

On macOS or Linux, with [`nak`](https://github.com/fiatjaf/nak) (Nostr keys) and
[`zsp`](https://github.com/zapstore/zsp) (Zapstore's tool): `brew install nak zapstore/tap/zsp`.

### 1. The official Nostr account

1. Create the key:

   ```bash
   SK=$(nak key generate)
   echo "$SK" | nak encode nsec
   echo "$SK" | nak key public | nak encode npub
   unset SK
   ```

   `nsec1…` is the secret key, `npub1…` the public identifier.

2. Keep them in the password manager, entry "Nostr: sattle.me official account": `nsec1…` as the
   password; `npub1…`, the date and "owner of the Zapstore listing" as notes. Close the terminal.
3. Publish the profile, from a new terminal. The first line waits for the `nsec1…`: paste it, then
   Enter (nothing shows). `LIGHTNING_ADDRESS` is the company's, where zaps arrive:

   ```bash
   read -rs NOSTR_SECRET_KEY && export NOSTR_SECRET_KEY
   nak event -k 0 -c '{"name":"sattle.me","about":"Accept bitcoin in your business, without ever handing over your funds.","picture":"https://raw.githubusercontent.com/SwissBitcoinPay/app/main/assets/images/icon.png","website":"https://sattle.me","lud16":"LIGHTNING_ADDRESS"}' relay.damus.io nos.lol relay.primal.net purplepag.es
   unset NOSTR_SECRET_KEY
   ```

4. `https://njump.me/` followed by the `npub1…` shows "sattle.me" and the logo. Otherwise the key
   was not read: do step 3 again.

### 2. The request to Zapstore

The app's first listing, unclaimed, is pinned to the certificate of version 2.7.4: until Zapstore
removes or moves it, it refuses our APKs and our claim. Open an issue on
[zapstore/zapstore](https://github.com/zapstore/zapstore/issues), which starts with two or three
sentences of your own (who you are, what you ask for: issues without them are ignored), then:

```text
Title: Remove the unclaimed listing of ch.swissbitcoinpay.checkout (signing key changed) and allow our npub

- App: ch.swissbitcoinpay.checkout — https://zapstore.dev/apps/ch.swissbitcoinpay.checkout
  (unclaimed, indexed from https://github.com/SwissBitcoinPay/app, stuck at 2.7.4).
- The app is now called sattle.me (v3). Its APKs are signed with a new key, with no signing
  lineage to the old one, so the relay refuses them ("asset certificate does not match this app").
  - Certificate of the listed 2.7.4 APK (SHA-256):
    ace062df00995e4a45d5a59367aa03a2ee6fe3da4a6815fe6efd0aa2b761bafe
  - Certificate of our current releases (3.0.11, asset ch.swissbitcoinpay.checkout_arm64-v8a.apk):
    7af261f29947047c44c257fb0ebae3ece9e489b794ca4357ebac4930d34265a4
- Request: please remove the unclaimed listing (or move it to the new certificate) so that we can
  claim the app with zsp, and allow our publisher key: npub1...
  It is the new official account of sattle.me, with its profile set.
- After the claim, please keep indexing our new GitHub releases under our listing.
- People who have the old app cannot update in place (different signature): they reinstall and
  migrate. Our listing's description explains how.
```

### 3. The claim

Once Zapstore answered, and with `zapstore.yaml` on `main`:

1. Take the F-Droid signing key's file (`.p12`, the one in the secret `FDROID_KEYSTORE`) and its
   password. Keep both in the password manager, entry "Android signing key (F-Droid)", with its
   certificate's fingerprint (`7af261f2…65a4`).
2. In an empty folder (the second line waits for the `nsec1…`):

   ```bash
   mkdir zapstore-claim && cd zapstore-claim
   read -rs SIGN_WITH && export SIGN_WITH
   zsp
   ```

3. Answer the wizard:
   - the APK's address: `https://github.com/SwissBitcoinPay/app`;
   - the signing keystore: the `.p12` file, then its password;
   - "Publish … now?": "Publish now", then approve the preview it opens in the browser. It is not
     asked when Zapstore moved the listing instead of removing it: once the wizard is done,
     [update the listing](#updating-the-listing);
   - "How should new releases … reach Zapstore?": "Let Zapstore publish them for you
     (recommended)".
4. Close the terminal. The [listing](https://zapstore.dev/apps/ch.swissbitcoinpay.checkout) shows
   "sattle.me" and our account, and no longer "Unclaimed app".
5. The proof lasts two years: write its end date in the password manager, with a reminder three
   weeks before it.

## Renewing the proof, every two years

The claim's steps 1 to 3 again, in the proof's last 30 days: before them, `zsp` only says who
claimed the app and when the proof ends. Once it ended, the indexer no longer publishes on our
listing until it is renewed.

## Updating the listing

After a change of `zapstore.yaml` or of the English store listing, once on `main`:

```bash
git clone --depth 1 https://github.com/SwissBitcoinPay/app zapstore-listing && cd zapstore-listing
read -rs SIGN_WITH && export SIGN_WITH
zsp publish --overwrite-release
unset SIGN_WITH
```

`--overwrite-release` publishes the current version again, with the new texts and images; `zsp`
shows them in the browser and waits for an approval before it signs.

## A version is missing

1. The GitHub release has `ch.swissbitcoinpay.checkout_arm64-v8a.apk`: without it, the indexer has
   nothing to publish (`release-production.yml`, `fdroid-publish`).
2. In a clone of `main`, `zsp check` tells which APK it finds, the version listed, the proof's state
   and what to do next. It signs and publishes nothing, and needs no key.
3. To publish the version without waiting for the indexer: the commands of
   [Updating the listing](#updating-the-listing), with `zsp publish` alone.

## Losing a key

- The Nostr account's (or it leaked): while its proof is active, `zsp` makes none for another
  account. Create a new account (step 1), then ask Zapstore to move the listing to it, by an issue
  as in step 2.
- The F-Droid signing key: see [`fdroid/README.md`](../fdroid/README.md), "Losing a key". Zapstore
  refuses APKs signed with a new key until it removes or moves the listing: steps 2 and 3 again,
  with the new certificate.
