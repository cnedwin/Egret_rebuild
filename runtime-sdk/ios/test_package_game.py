# SPDX-License-Identifier: Apache-2.0
import datetime
import hashlib
import importlib.util
import json
import os
import pathlib
import plistlib
import subprocess
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch


IOS = pathlib.Path(__file__).resolve().parent


class DevelopmentPackageTests(unittest.TestCase):
    def test_compiled_library_identity(self):
        spec = importlib.util.spec_from_file_location("game_package", IOS / "package-game.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        expected = {"Quad.metallib": hashlib.sha256(b"quad").hexdigest()}
        library = self.root / "Quad.metallib"
        for content in (None, b"other"):
            if content:
                library.write_bytes(content)
            with self.assertRaisesRegex(ValueError, "Metal"):
                module.verify_metal(self.root, expected)
        library.write_bytes(b"quad")
        self.assertEqual(module.verify_metal(self.root, expected), 1)
        (self.root / "Old.metallib").write_bytes(b"stale")
        with self.assertRaisesRegex(ValueError, "Metal"):
            module.verify_metal(self.root, expected)

    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="egret package ")
        self.addCleanup(temporary.cleanup)
        self.root = pathlib.Path(temporary.name)
        self.project = self.root / "Game Project.xcodeproj"
        self.project.mkdir()
        self.options = self.root / "ExportOptions.plist"
        self.options.write_bytes(plistlib.dumps({"method": "debugging", "destination": "export"}))
        self.archive = self.root / "Game Archive.xcarchive"
        self.export = self.root / "Game Export"
        self.calls = self.root / "xcode-calls.jsonl"
        self.env = dict(os.environ, APPLE_TEAM_ID="EXAMPLE123",
                        EGRET_ALLOW_PROVISIONING_UPDATES="0", CALLS=str(self.calls))
        self.env["PATH"] = str(self.root) + os.pathsep + self.env["PATH"]
        stub = self.root / "xcodebuild"
        stub.write_text("#!" + sys.executable + "\n" + """
import json, os, pathlib, sys
args = sys.argv[1:]
with open(os.environ["CALLS"], "a") as stream:
    stream.write(json.dumps(args) + "\\n")
if args[0] == "archive":
    pathlib.Path(args[args.index("-archivePath") + 1]).mkdir()
elif args[0] == "-exportArchive":
    if os.environ.get("XCODE_EXPORT_REFUSAL"):
        print("assigned export refusal", file=sys.stderr)
        sys.exit(70)
    out = pathlib.Path(args[args.index("-exportPath") + 1])
    out.mkdir()
    (out / "Small Game.ipa").write_bytes(b"isolated export transport")
else:
    sys.exit(91)
""")
        stub.chmod(0o700)

    def wrapper(self):
        return subprocess.run(["/bin/bash", str(IOS / "package-device.sh"), str(self.project),
                               str(self.archive), str(self.export), str(self.options)],
                              env=self.env, capture_output=True, text=True)

    def test_shell_default_archives_and_exports_without_provisioning_updates(self):
        result = self.wrapper()
        self.assertEqual(result.returncode, 0, result.stderr)
        calls = [json.loads(line) for line in self.calls.read_text().splitlines()]
        self.assertEqual([args[0] for args in calls], ["archive", "-exportArchive"])
        self.assertTrue(all("-allowProvisioningUpdates" not in args for args in calls))
        digest = hashlib.sha256((self.export / "Small Game.ipa").read_bytes()).hexdigest()
        self.assertIn(digest + "  Small Game.ipa", (self.export / "SHA256SUMS.txt").read_text())

    def test_organizer_archive_never_exports_or_uploads(self):
        self.env["XCODE_EXPORT_REFUSAL"] = "yes"
        result = subprocess.run(["/bin/bash", str(IOS / "package-device.sh"), str(self.project),
                                 str(self.archive), "--archive-only"], env=self.env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        calls = [json.loads(line) for line in self.calls.read_text().splitlines()]
        self.assertEqual([args[0] for args in calls], ["archive"])
        self.assertIn("Release", calls[0])
        self.assertNotIn("-allowProvisioningUpdates", calls[0])
        self.assertTrue(self.archive.is_dir())
        self.assertFalse(self.export.exists())

    def test_release_identity_requires_icon_and_checks_emitted_metadata(self):
        spec = importlib.util.spec_from_file_location("game_package", IOS / "package-game.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        args = SimpleNamespace(format="archive", team_id="EXAMPLE123", display_name="山海 & 海岸",
                               version="2.1.0", build_number=42, orientation="portrait",
                               bundle_id="dev.test.adventure", app_icon=None)
        with self.assertRaisesRegex(ValueError, "icon"):
            module.validate_options(args)
        args.app_icon = self.root / "icon.png"
        module.validate_options(args)
        module.stage_metadata(args, self.project)
        settings = (self.project / "app-settings.xml").read_bytes()
        fields = plistlib.loads(b'<plist version="1.0"><dict>' + settings + b'</dict></plist>')
        self.assertEqual(fields["CFBundleDisplayName"], args.display_name)
        app = self.root / "Player.app"
        app.mkdir()
        (self.project / "Assets.xcassets").mkdir()
        info = dict(fields, CFBundleIdentifier=args.bundle_id, UISupportedInterfaceOrientations=[
            "UIInterfaceOrientationPortrait"], CFBundleIcons={"CFBundlePrimaryIcon": {"CFBundleIconName": "AppIcon"}})
        (app / "Info.plist").write_bytes(plistlib.dumps(info))
        def verify():
            return module.verify_identity(app, args.bundle_id, self.project, args.display_name, True,
                                          args.version, args.build_number)
        with self.assertRaisesRegex(ValueError, "icon"):
            verify()
        (app / "Assets.car").write_bytes(b"fixture")
        self.assertEqual(verify()[1], args.display_name)
        # The reason for the location is the prepared one, and only a game that asks has any.
        (self.project / "purposes.xml").write_text(
            "<key>NSLocationWhenInUseUsageDescription</key><string>Storms &amp; tides near you 附近</string>\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "location"):
            verify()
        said = {**info, "NSLocationWhenInUseUsageDescription": "Storms & tides near you 附近"}
        (app / "Info.plist").write_bytes(plistlib.dumps(said))
        verify()
        (self.project / "purposes.xml").unlink()
        with self.assertRaisesRegex(ValueError, "location"):
            verify()
        (app / "Info.plist").write_bytes(plistlib.dumps(info))
        args.build_number = 43
        with self.assertRaisesRegex(ValueError, "build number"):
            verify()
        args.orientation = "landscape"
        with self.assertRaisesRegex(ValueError, "orientation"):
            module.stage_metadata(args, self.project)
        args.display_name = "$(PRODUCT_NAME)"
        with self.assertRaisesRegex(ValueError, "display name"):
            module.validate_options(args)

    def test_shell_only_adds_updates_when_requested_and_retains_export_failure(self):
        self.env.update(EGRET_ALLOW_PROVISIONING_UPDATES="1", XCODE_EXPORT_REFUSAL="yes")
        result = self.wrapper()
        self.assertEqual(result.returncode, 70, result.stderr)
        self.assertIn("assigned export refusal", result.stderr)
        calls = [json.loads(line) for line in self.calls.read_text().splitlines()]
        self.assertEqual([args.count("-allowProvisioningUpdates") for args in calls], [1, 1])
        self.assertTrue(self.archive.is_dir())
        self.assertFalse((self.export / "SHA256SUMS.txt").exists())

    def test_local_wrapper_rejects_upload_before_starting_xcode(self):
        self.options.write_bytes(plistlib.dumps({"method": "app-store-connect", "destination": "upload"},
                                               fmt=plistlib.FMT_BINARY))
        result = self.wrapper()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("local export", result.stderr)
        self.assertFalse(self.calls.exists())

    def test_rust_notice_must_match_the_build_toolchain_bytes(self):
        spec = importlib.util.spec_from_file_location("game_package", IOS / "package-game.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        notice = self.root / "COPYRIGHT-library.html"
        notice.write_bytes(b"first line\r\nsecond line\n")
        expected = module.digest(notice)
        installed = self.project / "rust-library.html"
        with self.assertRaises(FileNotFoundError):
            module.verify_rust_notice(self.project, expected)
        installed.write_bytes(notice.read_bytes().replace(b"\r", b""))
        with self.assertRaisesRegex(ValueError, "Rust library notice"):
            module.verify_rust_notice(self.project, expected)
        installed.write_bytes(notice.read_bytes())
        module.verify_rust_notice(self.project, expected)

    def test_astc_resources_follow_the_exact_prepared_game(self):
        spec = importlib.util.spec_from_file_location("game_package", IOS / "package-game.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        app = self.root / "fixture.app"
        app.mkdir()
        (app / "rust-library.html").write_bytes(b"rust")
        rust = module.digest(app / "rust-library.html")
        for name in ("scene.js", "bootstrap.js", "assets.json", "Quad.metal.txt", "World.metal.txt", "Shader2D.metal.txt",
                     "LICENSE", "NOTICE", "robust-predicates.LICENSE", "astc-pages.json", "astc-128x128-test.data"):
            for directory in (self.project, app):
                (directory / name).write_bytes(b"fixture")
        module.verify_content(app, self.project, rust)
        stale = app / "asset-stale.data"
        stale.write_bytes(b"unused")
        with self.assertRaisesRegex(ValueError, "unexpected or missing asset"):
            module.verify_content(app, self.project, rust)
        stale.unlink()
        (app / "astc-128x128-test.data").write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "differs"):
            module.verify_content(app, self.project, rust)
        (app / "astc-pages.json").unlink()
        with self.assertRaisesRegex(ValueError, "ASTC"):
            module.verify_content(app, self.project, rust)

    def test_each_checked_application_must_supply_its_own_signing_certificate(self):
        spec = importlib.util.spec_from_file_location("game_package", IOS / "package-game.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        app = self.root / "fixture.app"
        app.mkdir()
        identity, bundle = "EXAMPLE123", "org.example.game"
        full = identity + "." + bundle
        entitlements = {"application-identifier": full, "com.apple.developer.team-identifier": identity,
                        "get-task-allow": True}
        profile = {"Entitlements": entitlements, "TeamIdentifier": [identity], "Platform": ["iOS"],
                   "ProvisionedDevices": ["fixture"], "ApplicationIdentifierPrefix": [identity],
                   "ExpirationDate": datetime.datetime(2090, 1, 1), "DeveloperCertificates": [b"first-app-leaf"]}
        (app / "Info.plist").write_bytes(plistlib.dumps({"CFBundleIdentifier": bundle, "CFBundleExecutable": "Game"}))
        (self.root / "certificate-0").write_bytes(b"first-app-leaf")
        for name in ("scene.js", "bootstrap.js", "assets.json", "Quad.metal.txt", "World.metal.txt", "Shader2D.metal.txt",
                     "LICENSE", "NOTICE", "robust-predicates.LICENSE"):
            (app / name).write_bytes(b"fixture")

        def apple_output(argv, **unused):
            # Ad hoc codesign --extract-certificates can return success with no new leaf.
            if "--entitlements" in argv:
                return plistlib.dumps(entitlements)
            if "cms" in argv:
                return plistlib.dumps(profile)
            return b"arm64" if "-archs" in argv else b""

        with patch.object(module.subprocess, "check_output", side_effect=apple_output):
            with self.assertRaisesRegex(ValueError, "signing certificate"):
                module.verify_app(app, bundle, identity, app, self.root, None, "unused")

    def test_project_name_is_plist_data_and_an_unnamed_game_keeps_the_host_name(self):
        spec = importlib.util.spec_from_file_location("game_package", IOS / "package-game.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        original = self.root / "unsigned.plist"
        original.write_bytes(plistlib.dumps({"CFBundleName": "Egret Runtime", "CFBundleExecutable": "EgretPlayer",
                                            "CFBundleIdentifier": "org.example.game"}))
        target = self.root / "GameInfo.plist"
        descriptor = self.project / "project.json"
        descriptor.write_text("{}")
        self.assertEqual(module.archive_display_name(self.project, original, target), ("Egret Runtime", False))
        self.assertFalse(target.exists())
        name = '庭院 & <Gate> "$(PRODUCT_NAME)"'
        descriptor.write_text(json.dumps({"name": name}))
        self.assertEqual(module.archive_display_name(self.project, original, target), (name, True))
        info = plistlib.loads(target.read_bytes())
        self.assertEqual(info["CFBundleDisplayName"], name)
        self.assertEqual(info["CFBundleName"], "Egret Runtime")
        self.assertEqual(info["CFBundleIdentifier"], "org.example.game")
        self.assertNotIn("CFBundleDisplayName", plistlib.loads(original.read_bytes()))

    def test_verification_requires_the_named_game_in_each_signed_app(self):
        spec = importlib.util.spec_from_file_location("game_package", IOS / "package-game.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        app = self.root / "wrong-title.app"
        app.mkdir()
        wanted = "Fodder Yard Parties"
        for displayed in (None, "Egret Runtime"):
            with self.subTest(displayed=displayed):
                info = {"CFBundleIdentifier": "org.example.game", "CFBundleName": wanted}
                if displayed is not None:
                    info["CFBundleDisplayName"] = displayed
                (app / "Info.plist").write_bytes(plistlib.dumps(info))
                with self.assertRaisesRegex(ValueError, "signed display name"):
                    module.verify_app(app, "org.example.game", "EXAMPLE123", app, self.root, None, "unused", wanted, True)

    def test_landscape_game_requires_both_signed_landscape_orientations(self):
        spec = importlib.util.spec_from_file_location("game_package", IOS / "package-game.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        app = self.root / "orientation.app"
        app.mkdir()
        (self.project / "orientation.txt").write_text("landscape\n", encoding="utf-8")
        for orientations in (None, ["UIInterfaceOrientationPortrait"], ["UIInterfaceOrientationLandscapeLeft"]):
            with self.subTest(orientations=orientations):
                info = {"CFBundleIdentifier": "org.example.game"}
                if orientations is not None:
                    info["UISupportedInterfaceOrientations"] = orientations
                (app / "Info.plist").write_bytes(plistlib.dumps(info))
                with patch.object(module.subprocess, "check_output") as codesign:
                    with self.assertRaisesRegex(ValueError, "signed game orientation"):
                        module.verify_app(app, "org.example.game", "EXAMPLE123", self.project, self.root, None, "unused")
                    codesign.assert_not_called()

    def test_archiving_compiled_plist_does_not_expand_xcode_variables_in_the_name(self):
        literal = '庭院 & <Gate> "$(PRODUCT_NAME)"'
        info = self.root / "Game Info.plist"
        info.write_bytes(plistlib.dumps({"CFBundleDisplayName": literal}))
        self.env["EGRET_IOS_ARCHIVE_INFO_PLIST"] = str(info)
        result = self.wrapper()
        self.assertEqual(result.returncode, 0, result.stderr)
        archive, export = [json.loads(line) for line in self.calls.read_text().splitlines()]
        self.assertIn("INFOPLIST_FILE=" + str(info), archive)
        self.assertIn("INFOPLIST_EXPAND_BUILD_SETTINGS=NO", archive)
        self.assertNotIn(literal, " ".join(archive + export))
        self.assertNotIn("INFOPLIST_EXPAND_BUILD_SETTINGS=NO", export)

    def game(self, out):
        return subprocess.run([sys.executable, "-B", str(IOS / "package-game.py"),
                               "--project", str(self.project), "--esbuild", str(self.root),
                               "--out", str(out), "--bundle-id", "org.example.game",
                               "--team-id", "EXAMPLE123"], env=self.env, capture_output=True, text=True)

    def test_one_command_preserves_existing_output(self):
        marker = self.export / "existing"
        self.export.mkdir()
        marker.write_text("customer output")
        result = self.game(self.export)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("new output", result.stderr)
        self.assertEqual(marker.read_text(), "customer output")
        self.assertFalse(self.calls.exists())

    def test_one_command_retains_prepare_failure_without_build_or_success_receipt(self):
        result = self.game(self.export)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("prepare", result.stderr)
        self.assertTrue((self.export / "prepare.log").is_file())
        self.assertIn("project.json", (self.export / "prepare.log").read_text())
        self.assertFalse((self.export / "package-receipt.json").exists())
        self.assertFalse(self.calls.exists())


if __name__ == "__main__":
    unittest.main()
