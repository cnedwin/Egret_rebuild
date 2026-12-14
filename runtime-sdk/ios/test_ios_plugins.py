# SPDX-License-Identifier: Apache-2.0
import json
import plistlib
from pathlib import Path
import tempfile
import unittest

from ios_plugins import network_profile, stage_extensions, verify_extensions, verify_service_grants


class ExtensionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.project = self.root / "project"
        self.ios = self.project / "native/ios"
        self.ios.mkdir(parents=True)
        self.source = self.ios / "plugins.json"
        self.scene = self.root / "scene"
        self.scene.mkdir()
        self.app = self.root / "game.app"
        self.app.mkdir()
        self.config = {"schemaVersion": 1, "gameCenter": {"leaderboardIDs": ["best"], "achievementIDs": []}}
        self.entitlement = "com.apple.developer.game-center"

    def test_project_network_is_explicit_and_unambiguous(self):
        self.assertIsNone(network_profile(self.project, None))
        profile = self.ios / "network.json"
        profile.write_text(json.dumps({"schemaVersion": 2, "webSocketRedirects": "reject",
                                       "origins": ["https://play.example.org"]}))
        self.assertEqual(network_profile(self.project, None), profile)
        self.assertEqual(network_profile(self.project, profile), profile)
        alias = self.root / "network.json"
        alias.symlink_to(profile)
        for other in (alias, self.ios / ".." / "ios" / "network.json", profile.with_name("Network.json")):
            with self.subTest(other=other), self.assertRaises(ValueError):
                network_profile(self.project, other)
        with self.assertRaises(ValueError):
            network_profile(self.project, self.root / "other.json")
        profile.write_text('{"schemaVersion":1,"origins":[]}')
        with self.assertRaises(ValueError):
            network_profile(self.project, None)

    def test_unconfigured_games_remain_offline(self):
        self.assertEqual(stage_extensions(self.project, self.scene), {"iosPlugins": [], "privacyManifest": False})
        self.assertFalse(list(self.scene.iterdir()))
        self.assertEqual(verify_extensions(self.scene, self.app), [])
        with self.assertRaisesRegex(ValueError, "entitlement"):
            verify_service_grants(self.scene, {self.entitlement: True}, {self.entitlement: True})

    def test_persistent_project_inputs_and_exact_grants(self):
        self.source.write_text(json.dumps(self.config))
        (self.ios / "PrivacyInfo.xcprivacy").write_bytes(plistlib.dumps({"NSPrivacyTracking": False}))
        for path in (self.scene, self.root / "regenerated"):
            path.mkdir(exist_ok=True)
            self.assertEqual(stage_extensions(self.project, path), {"iosPlugins": ["gameCenter"], "privacyManifest": True})
            self.assertEqual(json.loads((path / "ios-plugins.json").read_bytes()), self.config)
            self.assertEqual(plistlib.loads((path / "Game.entitlements").read_bytes()), {self.entitlement: True})
        grants = {self.entitlement: True}
        verify_service_grants(self.scene, grants, grants)
        for allowed, actual in [({}, grants), (grants, {}), (grants, {self.entitlement: 1})]:
            with self.assertRaisesRegex(ValueError, "entitlement"):
                verify_service_grants(self.scene, allowed, actual)
        with self.assertRaises(ValueError):
            verify_extensions(self.scene, self.app)
        name = "ios-plugins.json"
        (self.app / name).write_bytes((self.scene / name).read_bytes())
        self.assertEqual(verify_extensions(self.scene, self.app), [name])
        (self.app / name).write_bytes(b"{}")
        with self.assertRaises(ValueError):
            verify_extensions(self.scene, self.app)

    def test_optional_store_and_account_services(self):
        self.source.write_text(json.dumps({**self.config, "signInWithApple": {}, "storeKit": {"productIDs": ["power"]}}))
        expected = ["gameCenter", "signInWithApple", "storeKit"]
        self.assertEqual(stage_extensions(self.project, self.scene)["iosPlugins"], expected)
        name = "com.apple.developer.applesignin"
        granted = {self.entitlement: True, name: ["Default"]}
        self.assertEqual(plistlib.loads((self.scene / "Game.entitlements").read_bytes()), granted)
        verify_service_grants(self.scene, granted, granted)
        for value in [None, ["Wrong"], True, ["Default", "extra"]]:
            with self.assertRaises(ValueError):
                verify_service_grants(self.scene, granted, {**granted, name: value})

    def test_purchases_do_not_enable_account_or_game_center(self):
        self.source.write_text(json.dumps({"schemaVersion": 1, "storeKit": {"productIDs": ["power"]}}))
        self.assertEqual(stage_extensions(self.project, self.scene)["iosPlugins"], ["storeKit"])
        self.assertEqual(plistlib.loads((self.scene / "Game.entitlements").read_bytes()), {})
        verify_service_grants(self.scene, {}, {})

    def test_reject_unknown_keys_conflicts_and_unsafe_identifiers(self):
        for key, value in [("schemaVersion", True), ("schemaVersion", 2), ("other", {}), ("gameCenter", None), ("signInWithApple", {"profile": True}),
                           ("storeKit", {"productIDs": []}), ("storeKit", {"productIDs": ["*", "x"]}),
                           ("gameCenter", {"leaderboardIDs": ["a", "a"], "achievementIDs": []}),
                           ("gameCenter", {"leaderboardIDs": ["../../key"], "achievementIDs": []}),
                           ("gameCenter", {"leaderboardIDs": [], "achievementIDs": [], "script": "run"})]:
            self.source.write_text(json.dumps({**self.config, key: value}))
            with self.subTest(key=key), self.assertRaises(ValueError):
                stage_extensions(self.project, self.scene)
        for data in [b'{"schemaVersion":1,"schemaVersion":1}', b" " * 65537, b"null"]:
            self.source.write_bytes(data)
            with self.assertRaises(ValueError):
                stage_extensions(self.project, self.scene)
        self.source.unlink()
        privacy = self.ios / "PrivacyInfo.xcprivacy"
        privacy.write_bytes(plistlib.dumps({}))
        with self.assertRaisesRegex(ValueError, "one privacy"):
            stage_extensions(self.project, self.scene, privacy)

    def test_reject_aliases_and_unrecognized_configuration(self):
        self.source.symlink_to(self.root / "missing")
        with self.assertRaises(ValueError):
            stage_extensions(self.project, self.scene)
        self.source.unlink()
        alias = self.ios / "Plugins.json"
        alias.write_bytes(b"{}")
        with self.assertRaises(ValueError):
            stage_extensions(self.project, self.scene)
        alias.unlink()
        self.ios.rmdir()
        self.ios.symlink_to(self.root, target_is_directory=True)
        with self.assertRaises(ValueError):
            stage_extensions(self.project, self.scene)
