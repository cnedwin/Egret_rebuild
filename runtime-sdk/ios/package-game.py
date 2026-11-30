#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Build and verify a development IPA for one locally provisioned Egret game."""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tempfile
import unicodedata


IOS = Path(__file__).resolve().parent


def digest(path):
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()


def one(folder, pattern):
    matches = list(folder.glob(pattern))
    if len(matches) != 1:
        raise ValueError(f"Expected one {pattern} in {folder}.")
    return matches[0]


def archive_display_name(project, original, target):
    with (project / "project.json").open(encoding="utf-8") as source:
        descriptor = json.load(source)
    with original.open("rb") as source:
        info = plistlib.load(source)
    if "name" not in descriptor:
        return info.get("CFBundleDisplayName", info["CFBundleName"]), False
    name = descriptor["name"]
    if (not isinstance(name, str) or not name.strip() or
            any(unicodedata.category(char) in ("Cc", "Cs", "Zl", "Zp") for char in name)):
        raise ValueError("A supplied project name must be nonempty, single-line Unicode text.")
    # The already built Info.plist contains concrete target values, so Xcode can skip variable expansion.
    info["CFBundleDisplayName"] = name
    target.write_bytes(plistlib.dumps(info, fmt=plistlib.FMT_BINARY))
    return name, True


def verify_rust_notice(app, expected_sha256):
    if digest(app / "rust-library.html") != expected_sha256:
        raise ValueError("The signed Rust library notice differs from the build toolchain copy.")


def verify_app(app, bundle, team, scene, temporary, log, rust_notice_sha, expected_name=None, named_project=False):
    """Match the application, signing certificate and grants to the embedded profile."""
    def output(*args):
        return subprocess.check_output(args, stderr=log)

    with (app / "Info.plist").open("rb") as source:
        info = plistlib.load(source)
    if info["CFBundleIdentifier"] != bundle or info.get("UIFileSharingEnabled"):
        raise ValueError("The application identity or production file-sharing settings differ.")
    if (scene / "orientation.txt").is_file():
        orientation = (scene / "orientation.txt").read_text(encoding="utf-8").strip()
        expected = {"landscape": ["UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"],
                    "portrait": ["UIInterfaceOrientationPortrait"]}
        if orientation not in expected or info.get("UISupportedInterfaceOrientations") != expected[orientation]:
            raise ValueError("The signed game orientation differs from the prepared project.")
    display_name = info.get("CFBundleDisplayName") if named_project else info.get("CFBundleDisplayName", info.get("CFBundleName"))
    if expected_name is not None and display_name != expected_name:
        raise ValueError("The application's signed display name differs from the game project.")
    output("/usr/bin/codesign", "--verify", "--deep", "--strict", app)
    entitlements = plistlib.loads(output("/usr/bin/codesign", "-d", "--entitlements", ":-", app))
    profile = plistlib.loads(output("/usr/bin/security", "cms", "-D", "-i", app / "embedded.mobileprovision"))
    grant = profile["Entitlements"]
    signed_id = entitlements.get("application-identifier", "")
    allowed = grant.get("application-identifier", "")
    matches = allowed == signed_id or (allowed.endswith("*") and signed_id.startswith(allowed[:-1]))
    if not (matches and any(signed_id == prefix + "." + bundle for prefix in profile["ApplicationIdentifierPrefix"])
            and team in profile["TeamIdentifier"] and entitlements.get("com.apple.developer.team-identifier") == team
            and grant.get("get-task-allow") is True and entitlements.get("get-task-allow") is True
            and "iOS" in profile["Platform"] and profile.get("ProvisionedDevices")
            and profile["ExpirationDate"] > datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)):
        raise ValueError("The embedded profile does not grant this application's current iOS development signature.")
    # codesign may succeed without writing a certificate for an ad hoc signature.
    with tempfile.TemporaryDirectory(dir=temporary, prefix="signer-") as certificate_dir:
        prefix = Path(certificate_dir) / "certificate-"
        output("/usr/bin/codesign", "-d", "--extract-certificates=" + str(prefix), app)
        leaf = Path(certificate_dir) / "certificate-0"
        if not leaf.is_file() or leaf.read_bytes() not in profile["DeveloperCertificates"]:
            raise ValueError("The application signing certificate is missing or differs from the profile.")
    if "arm64" not in output("/usr/bin/lipo", "-archs", app / info["CFBundleExecutable"]).decode().split():
        raise ValueError("The signed application has no arm64 device executable.")
    verify_rust_notice(app, rust_notice_sha)
    resources = ["scene.js", "bootstrap.js", "assets.json", "Quad.metal.txt", "World.metal.txt",
                 "LICENSE", "NOTICE", "robust-predicates.LICENSE"]
    if (scene / "network-profile.json").is_file() != (app / "network-profile.json").is_file():
        raise ValueError("The signed game contains an unexpected or missing network profile.")
    if (scene / "network-profile.json").is_file():
        resources.append("network-profile.json")
    if (scene / "frame-rate.txt").is_file() != (app / "frame-rate.txt").is_file():
        raise ValueError("The signed game contains an unexpected or missing frame-rate request.")
    if (scene / "frame-rate.txt").is_file():
        resources.append("frame-rate.txt")
    if (scene / "spine-core-4.3.13.LICENSE").is_file():
        resources.append("spine-core-4.3.13.LICENSE")
    resources.extend(file.name for file in scene.glob("asset-*.data"))
    for name in resources:
        if digest(scene / name) != digest(app / name):
            raise ValueError(f"The signed copy of {name} differs from the prepared game.")
    return {"displayName": display_name, "signedArm64": True, "developmentProfileVerified": True, "preparedFilesVerified": len(resources),
            "rustLibraryNoticeSha256": rust_notice_sha, "sceneSha256": digest(app / "scene.js"), "assetsManifestSha256": digest(app / "assets.json")}


def package(args):
    if not args.bundle_id or not re.fullmatch(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+", args.bundle_id):
        raise ValueError("Supply your provisioned reverse-DNS bundle ID with --bundle-id or EGRET_BUNDLE_ID.")
    if not args.team_id or not re.fullmatch(r"[A-Z0-9]{10}", args.team_id):
        raise ValueError("Supply your existing signing team with --team-id or APPLE_TEAM_ID.")
    project, esbuild, out = args.project.absolute(), args.esbuild.absolute(), args.out.absolute()
    if not project.is_dir() or not esbuild.is_dir():
        raise ValueError("Supply an existing game project directory and installed esbuild directory.")
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        out.mkdir(mode=0o700)
    except FileExistsError:
        raise ValueError(f"Use a new output directory. Existing output was preserved at {out}.") from None

    scene, build, archive, exported = (out / name for name in ("scene", "build", "Game.xcarchive", "export"))
    options = out / "ExportOptions.plist"
    options.write_bytes(plistlib.dumps({"method": "debugging", "destination": "export", "signingStyle": "automatic",
                                        "teamID": args.team_id, "manageAppVersionAndBuildNumber": False,
                                        "thinning": "<none>"}))
    env = dict(os.environ, APPLE_TEAM_ID=args.team_id, EGRET_BUNDLE_ID=args.bundle_id, EGRET_QA_RECEIPT="OFF",
               EGRET_ALLOW_PROVISIONING_UPDATES="0", EGRET_IOS_DERIVED_DATA=str(out / "DerivedData"),
               RUSTUP_AUTO_INSTALL="0", RUSTUP_TOOLCHAIN="1.100.0")
    def step(name, command):
        logfile = out / (name + ".log")
        with logfile.open("xb") as log:
            result = subprocess.run(command, cwd=IOS.parent.parent, env=env, stdout=log, stderr=subprocess.STDOUT)
        if result.returncode:
            raise ValueError(f"{name} failed ({result.returncode}). See {logfile}. Retry in a new output directory.")

    prepare = ["node", IOS / "prepare.mjs", "--project", project, "--esbuild", esbuild, "--out", scene]
    if args.network:
        prepare.extend(["--network", args.network.resolve(strict=True)])
    step("prepare", prepare)
    step("build", ["/bin/bash", IOS / "build.sh", "device", build, scene])
    built_info = build / "device/product/EgretPlayer.app/Info.plist"
    archive_info = out / "GameInfo.plist"
    name, named = archive_display_name(project, built_info, archive_info)
    env.pop("EGRET_IOS_ARCHIVE_INFO_PLIST", None)
    if named:
        env["EGRET_IOS_ARCHIVE_INFO_PLIST"] = str(archive_info)
    step("package", ["/bin/bash", IOS / "package-device.sh", build / "device/EgretIosPlayer.xcodeproj",
                     archive, exported, options])
    ipa = one(exported, "*.ipa")
    with tempfile.TemporaryDirectory(dir=out, prefix=".verify-") as work, (out / "verify.log").open("xb") as log:
        scratch = Path(work)
        try:
            archived_app = one(archive / "Products/Applications", "*.app")
            rust_notice_sha = digest(build / "device/rust-library.html")
            archive_proof = verify_app(archived_app, args.bundle_id, args.team_id, scene, scratch, log, rust_notice_sha, name, named)
            subprocess.run(["/usr/bin/ditto", "-x", "-k", ipa, scratch], stdout=log, stderr=log, check=True)
            package_proof = verify_app(one(scratch / "Payload", "*.app"), args.bundle_id, args.team_id, scene, scratch, log, rust_notice_sha, name, named)
        except (OSError, ValueError, KeyError, plistlib.InvalidFileException, subprocess.CalledProcessError) as error:
            log.write((str(error) + "\n").encode("utf-8"))
            raise ValueError(f"Verification failed. See {out / 'verify.log'}. The archive and IPA were preserved.") from error
    receipt = {"method": "xcodebuild -exportArchive", "distribution": "debugging", "destination": "export",
               "bundleIdentifier": args.bundle_id, "displayName": name, "archive": archive.relative_to(out).as_posix(),
               "ipa": ipa.relative_to(out).as_posix(), "ipaBytes": ipa.stat().st_size, "ipaSha256": digest(ipa),
               "archivedApp": archive_proof, "exportedApp": package_proof}
    pending = out / ".package-receipt.tmp"
    pending.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    pending.replace(out / "package-receipt.json")
    print(ipa)
    print(out / "package-receipt.json")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("project", "out", "esbuild"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--network", type=Path, help="Explicit TLS origin profile; omit for an offline game.")
    parser.add_argument("--bundle-id", default=os.environ.get("EGRET_BUNDLE_ID"))
    parser.add_argument("--team-id", default=os.environ.get("APPLE_TEAM_ID"))
    os.umask(0o077)
    try:
        package(parser.parse_args())
    except (OSError, ValueError, KeyError, plistlib.InvalidFileException, subprocess.CalledProcessError) as error:
        sys.exit(str(error))


if __name__ == "__main__":
    main()
