#!/usr/bin/env bash
# Reads our F-Droid repository's site as a client reads it, before it is deployed, with
# fdroidserver's own code at FDROIDSERVER_COMMIT (scripts/fdroid-pins.sh). Fails unless:
# - entry.jar and index-v1.jar verify, each signed once, by the repository's certificate
#   (FDROID_REPO_PUBKEY), and hold the entry.json and index-v1.json published beside them;
# - index-v2.json has the SHA-256 and size entry.json gives;
# - both indexes are for fdroid/config.yml's repo_url, list the app alone, with the versionCodes
#   given, and none of them as "Beta", which clients do not offer by default;
# - each version's APK is in repo/ with its indexes' SHA-256 and size, verifies, and is signed by
#   the F-Droid signing certificate (FDROID_SIGNING_CERT_SHA256), as its indexes say.
#
# Usage, as root in debian:trixie-slim, without any key:
#   scripts/fdroid-verify.sh <site directory> <versionCode>...
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "Usage: $0 <site directory> <versionCode>..." >&2
  exit 2
fi
SITE="$(cd "$1" && pwd)"
shift
SOURCE="$(cd "$(dirname "$0")/.." && pwd)"
if ! [[ "${FDROID_REPO_PUBKEY:-}" =~ ^30([0-9a-f]{2})+$ ]]; then
  echo "FDROID_REPO_PUBKEY is not a certificate in hex." >&2
  exit 2
fi
if ! [[ "${FDROID_SIGNING_CERT_SHA256:-}" =~ ^[0-9a-f]{64}$ ]]; then
  echo "FDROID_SIGNING_CERT_SHA256 is not a SHA-256 certificate fingerprint." >&2
  exit 2
fi

# shellcheck source=scripts/fdroid-pins.sh
source "$SOURCE/scripts/fdroid-pins.sh"
install_fdroidserver

cd "$(mktemp -d)"
python3 - "$SITE/repo" "$SOURCE/fdroid/config.yml" "$@" <<'PYTHON'
import hashlib
import json
import os
import sys
import zipfile
from binascii import unhexlify

import yaml
from fdroidserver import common, index

APP_ID = "ch.swissbitcoinpay.checkout"
repo, config_file, *codes = sys.argv[1:]
expected = sorted(int(code) for code in codes)
with open(config_file, encoding="utf-8") as f:
    repo_url = yaml.safe_load(f)["repo_url"]
fingerprint = hashlib.sha256(unhexlify(os.environ["FDROID_REPO_PUBKEY"])).hexdigest().upper()
signer = os.environ["FDROID_SIGNING_CERT_SHA256"]
common.config = common.read_config()


def published(name):
    """The path, SHA-256 and size of a file of repo/, by its name in an index."""
    path = os.path.join(repo, name.lstrip("/"))
    with open(path, "rb") as f:
        data = f.read()
    return path, hashlib.sha256(data).hexdigest(), len(data)


def signed_index(jar_name, allow_deprecated):
    """The data of an index JAR, which the repository's certificate must have signed."""
    path = os.path.join(repo, jar_name)
    data, _key, used = index.get_index_from_jar(path, fingerprint, allow_deprecated)
    json_name = jar_name.removesuffix(".jar") + ".json"
    with zipfile.ZipFile(path) as jar, open(os.path.join(repo, json_name), "rb") as f:
        if jar.read(json_name) != f.read():
            sys.exit(f"{jar_name} does not hold the {json_name} published beside it.")
    print(f"{jar_name}: signed by {used}.")
    return data


entry = signed_index("entry.jar", False)
v1 = signed_index("index-v1.jar", True)
if entry["index"]["name"] != "/index-v2.json":
    sys.exit(f"entry.json names {entry['index']['name']}, not /index-v2.json.")
_path, sha256, size = published("/index-v2.json")
if (sha256, size) != (entry["index"]["sha256"], entry["index"]["size"]):
    sys.exit("index-v2.json is not the file entry.json describes.")
with open(os.path.join(repo, "index-v2.json"), encoding="utf-8") as f:
    v2 = json.load(f)

for name, data in (("index-v1", v1), ("index-v2", v2)):
    if data["repo"]["address"] != repo_url:
        sys.exit(f"{name} is for {data['repo']['address']}, not {repo_url}.")
    if list(data["packages"]) != [APP_ID]:
        sys.exit(f"{name} lists {list(data['packages'])}, not {APP_ID} alone.")

versions = list(v2["packages"][APP_ID]["versions"].values())
packages = v1["packages"][APP_ID]
for name, found in (
    ("index-v2", sorted(version["manifest"]["versionCode"] for version in versions)),
    ("index-v1", sorted(package["versionCode"] for package in packages)),
):
    if found != expected:
        sys.exit(f"{name} lists the versionCodes {found}, not {expected}.")

for version in versions:
    code = version["manifest"]["versionCode"]
    if version.get("releaseChannels"):
        sys.exit(f"{code} is in the release channels {version['releaseChannels']}.")
    if version["manifest"]["signer"]["sha256"] != [signer]:
        sys.exit(f"index-v2 gives {code} the signers {version['manifest']['signer']['sha256']}.")
    path, sha256, size = published(version["file"]["name"])
    if (sha256, size) != (version["file"]["sha256"], version["file"]["size"]):
        sys.exit(f"{path} is not the file index-v2 describes.")
    if not common.verify_apk_signature(path):
        sys.exit(f"{path}: its signature does not verify.")
    used = common.apk_signer_fingerprint(path)
    if used != signer:
        sys.exit(f"{path}: signed by {used}, not by {signer}.")
    print(f"{os.path.basename(path)}: versionCode {code}, {size} bytes, signed by {used}.")
for package in packages:
    _path, sha256, size = published(package["apkName"])
    if package["hashType"] != "sha256" or (sha256, size) != (package["hash"], package["size"]):
        sys.exit(f"{package['apkName']} is not the file index-v1 describes.")
    if package["signer"] != signer:
        sys.exit(f"index-v1 gives {package['apkName']} the signer {package['signer']}.")
print(f"{repo_url}: {APP_ID} {', '.join(map(str, expected))}, as a client reads them.")
PYTHON
