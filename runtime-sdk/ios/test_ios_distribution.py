# SPDX-License-Identifier: Apache-2.0
"""Offline negative controls for the two separate iOS signing routes."""
from copy import deepcopy
import datetime
import importlib.util
from pathlib import Path
import plistlib
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from ios_distribution import check_grants, inspect_release, store_options, stage_privacy, check_manifest_copy

IOS = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("game_package", IOS / "package-game.py")
game = importlib.util.module_from_spec(spec)
spec.loader.exec_module(game)


class DistributionTests(unittest.TestCase):
    team = "TEAM012345"
    bundle = "net.example.adventure"

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.app = self.root / "Player.app"
        self.app.mkdir()
        self.profile = {"DeveloperCertificates": [b"one"], "TeamIdentifier": [self.team], "ApplicationIdentifierPrefix": ["PREFIX1234"],
                        "Platform": ["iOS"], "ExpirationDate": datetime.datetime(2090, 1, 1),
                        "Entitlements": {"application-identifier": "PREFIX1234." + self.bundle,
                                         "get-task-allow": False, "beta-reports-active": True,
                                         "com.apple.developer.team-identifier": self.team}}
        self.entitlements = dict(self.profile["Entitlements"])

    def test_distribution_cannot_accept_another_team_development_adhoc_or_enterprise(self):
        check_grants(self.profile, self.entitlements, self.bundle, self.team, True)
        for path, value in [
            (["DeveloperCertificates"], [b"one", b"two"]), (["TeamIdentifier"], ["OTHER12345"]), (["Platform"], ["OSX"]),
            (["ExpirationDate"], datetime.datetime(2020, 1, 1)), (["ProvisionedDevices"], ["one"]),
            (["ProvisionsAllDevices"], True), (["Entitlements", "application-identifier"], "PREFIX1234.*"),
            (["Entitlements", "get-task-allow"], True), (["Entitlements", "beta-reports-active"], False),
            (["Entitlements", "com.apple.developer.team-identifier"], "OTHER12345")
        ]:
            changed = deepcopy(self.profile)
            target = changed if len(path) == 1 else changed[path[0]]
            target[path[-1]] = value
            with self.subTest(path=path), self.assertRaises(ValueError):
                check_grants(changed, self.entitlements, self.bundle, self.team, True)
        for key, value in [("get-task-allow", True), ("beta-reports-active", False),
                           ("application-identifier", "PREFIX1234.net.example.other"),
                           ("com.apple.developer.team-identifier", "OTHER12345"), ("aps-environment", "development")]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                check_grants(self.profile, {**self.entitlements, key: value}, self.bundle, self.team, True)

    def test_distribution_claims_are_a_typed_subset_of_grants(self):
        key = "keychain-access-groups"
        self.profile["Entitlements"].update({key: ["PREFIX1234.*", "SHARED"],
                                             "com.apple.developer.game-center": True,
                                             "com.apple.developer.associated-domains": "*"})
        self.entitlements.update({key: ["PREFIX1234.game"], "com.apple.developer.game-center": True,
                                  "com.apple.developer.associated-domains": ["applinks:example.org"]})
        check_grants(self.profile, self.entitlements, self.bundle, self.team, True)
        for name, value in [(key, ["PREFIX1234.game", "OTHER.foo"]), (key, "PREFIX1234.game"),
                            (key, ["PREFIX1234.*"]), (key, ["PREFIX1234."]),
                            ("com.apple.developer.game-center", 1), ("com.apple.developer.applesignin", ["Default"]),
                            ("com.apple.security.application-groups", ["group.other"])]:
            with self.subTest(claim=name), self.assertRaises(ValueError):
                check_grants(self.profile, {**self.entitlements, name: value}, self.bundle, self.team, True)

    def test_development_requires_its_own_grant(self):
        with self.assertRaises(ValueError):
            check_grants(self.profile, self.entitlements, self.bundle, self.team, False)
        self.profile["ProvisionedDevices"] = ["one"]
        self.profile["Entitlements"].update({"application-identifier": "PREFIX1234.*", "get-task-allow": True})
        self.entitlements["get-task-allow"] = True
        check_grants(self.profile, self.entitlements, self.bundle, self.team, False)
        with self.assertRaises(ValueError):
            check_grants(self.profile, self.entitlements, self.bundle, self.team, True)

    def test_store_is_local_only_and_requires_complete_metadata(self):
        options = store_options(self.team)
        self.assertEqual(options["destination"], "export")
        self.assertEqual(options["method"], "app-store-connect")
        self.assertFalse(options["manageAppVersionAndBuildNumber"])
        args = SimpleNamespace(format="app-store", team_id=self.team, bundle_id=self.bundle,
                               display_name="Island", version="1.0.1", orientation="portrait", build_number=3,
                               app_icon=None)
        with self.assertRaisesRegex(ValueError, "icon"):
            game.validate_options(args)
        args.app_icon = self.root / "icon.png"
        game.validate_options(args)
        args.bundle_id = "org.example.game"
        with self.assertRaisesRegex(ValueError, "bundle ID"):
            game.validate_options(args)

    def test_staging_and_comparing_reviewed_privacy_manifest(self):
        src = self.root / "developer.xcprivacy"
        manifest = {"NSPrivacyTracking": False, "NSPrivacyCollectedDataTypes": [],
                    "NSPrivacyAccessedAPITypes": []}
        src.write_bytes(plistlib.dumps(manifest))
        stage_privacy(src, self.app)
        baked = self.app / "PrivacyInfo.xcprivacy"
        self.assertEqual(src.read_bytes(), baked.read_bytes())
        packaged = self.root / "signed"
        packaged.mkdir()
        with self.assertRaises(ValueError):
            check_manifest_copy(self.app, packaged)
        other = packaged / baked.name
        other.write_bytes(plistlib.dumps(manifest, fmt=plistlib.FMT_BINARY))
        check_manifest_copy(self.app, packaged)
        other.write_bytes(plistlib.dumps({**manifest, "NSPrivacyTracking": True}))
        with self.assertRaises(ValueError):
            check_manifest_copy(self.app, packaged)
        other.unlink()
        src.write_bytes(b"bad")
        with self.assertRaises(ValueError):
            stage_privacy(src, packaged)

    def test_inspection_cannot_turn_an_unsigned_archive_into_distribution(self):
        info = {"CFBundleIdentifier": self.bundle, "CFBundleExecutable": "EgretPlayer",
                "CFBundleSupportedPlatforms": ["iPhoneOS"], "UILaunchScreen": {},
                "DTSDKName": "iphoneos27.2", "MinimumOSVersion": "16.4",
                "CFBundleIcons": {"CFBundlePrimaryIcon": {"CFBundleIconName": "AppIcon"}}}
        (self.app / "Info.plist").write_bytes(plistlib.dumps(info))
        (self.app / "Assets.car").write_bytes(b"fixture")
        with patch("ios_distribution.inspect_privacy", return_value={"ok": True, "issues": []}):
            report = inspect_release(self.app)
            self.assertTrue(report["ok"], report)
            self.assertFalse(report["appleValidated"])
            for extra in [{"UIFileSharingEnabled": True}, {"DTSDKName": "iphoneos24.1"},
                          {"CFBundleSupportedPlatforms": ["iPhoneSimulator"]},
                          {"NSAppTransportSecurity": {"NSAllowsArbitraryLoads": True}},
                          {"CFBundleIcons": {}}]:
                (self.app / "Info.plist").write_bytes(plistlib.dumps({**info, **extra}))
                self.assertFalse(inspect_release(self.app)["ok"])
            (self.app / "Info.plist").write_bytes(plistlib.dumps(info))
            (self.app / "debug.js.map").write_text("debug")
            self.assertFalse(inspect_release(self.app)["ok"])
        (self.app / "debug.js.map").unlink()
        (self.app / "EgretPlayer").write_bytes(b"fixture")
        # A reason for the location and a player that can look for it come together, or not at all.
        for symbols, purpose, ok in [(["_malloc"], None, True), (["_malloc"], "Where you are", False),
                                     (["_OBJC_CLASS_$_CLLocationManager"], None, False),
                                     (["_OBJC_CLASS_$_CLLocationManager"], "Where you are", True)]:
            changed = {**info, **({"NSLocationWhenInUseUsageDescription": purpose} if purpose else {})}
            (self.app / "Info.plist").write_bytes(plistlib.dumps(changed))
            with self.subTest(symbols=symbols, purpose=purpose), \
                    patch("ios_distribution.inspect_privacy", return_value={"ok": True, "issues": []}), \
                    patch("ios_privacy._tool", return_value=symbols):
                report = inspect_release(self.app)
                self.assertEqual([issue["code"] for issue in report["issues"]], [] if ok else ["location-purpose"])
                self.assertEqual(any("PreciseLocation" in line for line in report["manualReview"]), purpose is not None)
        (self.app / "EgretPlayer").unlink()
        with patch("ios_distribution.inspect_privacy", return_value={"ok": False, "issues": [{"code": "missing"}]}):
            report = inspect_release(self.app)
            self.assertFalse(report["ok"])
            self.assertEqual(report["privacy"]["issues"][0]["code"], "missing")
