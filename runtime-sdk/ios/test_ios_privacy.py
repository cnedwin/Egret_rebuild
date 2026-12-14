# SPDX-License-Identifier: Apache-2.0
import json
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import ios_privacy as privacy


FILE = "NSPrivacyAccessedAPICategoryFileTimestamp"
BOOT = "NSPrivacyAccessedAPICategorySystemBootTime"
KEYBOARDS = "NSPrivacyAccessedAPICategoryActiveKeyboards"
SPACE = "NSPrivacyAccessedAPICategoryDiskSpace"
DEFAULTS = "NSPrivacyAccessedAPICategoryUserDefaults"


def manifest(*entries):
    return {"NSPrivacyAccessedAPITypes": [
        {"NSPrivacyAccessedAPIType": category, "NSPrivacyAccessedAPITypeReasons": [reason]}
        for category, reason in entries
    ]}


class PrivacyTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.archive = self.root / "Release.xcarchive"
        self.app = self.archive / "Products/Applications/Game.app"
        self.binary = self.bundle(self.app)
        self.file = self.app / "PrivacyInfo.xcprivacy"

    def bundle(self, path):
        path.mkdir(parents=True)
        (path / "Info.plist").write_bytes(plistlib.dumps({"CFBundleExecutable": path.stem}))
        (path / path.stem).write_bytes(b"\xcf\xfa\xed\xfe")
        return path / path.stem

    def test_strict_manifest_validation(self):
        valid = manifest((FILE, "C617.1"))
        valid.update(NSPrivacyTracking=True, NSPrivacyTrackingDomains=["tracker.example.org"],
                     NSPrivacyCollectedDataTypes=[{
                         "NSPrivacyCollectedDataType": "NSPrivacyCollectedDataTypeProductInteraction",
                         "NSPrivacyCollectedDataTypeLinked": False,
                         "NSPrivacyCollectedDataTypeTracking": True,
                         "NSPrivacyCollectedDataTypePurposes": ["NSPrivacyCollectedDataTypePurposeAnalytics"]}])
        for fmt in (plistlib.FMT_BINARY, plistlib.FMT_XML):
            self.file.write_bytes(plistlib.dumps(valid, fmt=fmt))
            self.assertEqual(privacy.validate_manifest(self.file), [])
        invalid = [[], {"unexpected": True}, {"NSPrivacyTracking": 1}, {"NSPrivacyTracking": True},
                   {"NSPrivacyTracking": True, "NSPrivacyTrackingDomains": ["https://invalid.test/path"]},
                   {"NSPrivacyCollectedDataTypes": [{}]}, {"NSPrivacyAccessedAPITypes": {}},
                   {"NSPrivacyAccessedAPITypes": [{"NSPrivacyAccessedAPIType": FILE,
                                                   "NSPrivacyAccessedAPITypeReasons": []}]},
                   manifest((FILE, "CA92.1")), manifest((BOOT, "35F9.1"), (BOOT, "35F9.1")),
                   manifest((DEFAULTS, "C56D.1")), manifest((FILE, "0A2A.1")),
                   manifest(("NSPrivacyAccessedAPICategoryUnknown", "C617.1"))]
        for item in invalid:
            with self.subTest(item=item):
                self.file.write_bytes(plistlib.dumps(item))
                self.assertTrue(privacy.validate_manifest(self.file))
        for raw in (b"not a plist", b"<plist><dict><unknown/></dict></plist>",
                    b"<plist><dict/><dict/></plist>",
                    b"<plist><dict><key>NSPrivacyTracking</key><false/>"
                    b"<key>NSPrivacyTracking</key><true/></dict></plist>"):
            self.file.write_bytes(raw)
            self.assertTrue(privacy.validate_manifest(self.file))

    @patch.object(privacy, "_scan_symbols", return_value={FILE: ["_fstat"]})
    def test_ownership_and_archive_paths(self, scan):
        widget = self.app / "PlugIns/Widget.appex"
        sdk = widget / "Frameworks/GameKitAdapter.framework"
        self.bundle(widget)
        self.bundle(sdk)
        self.file.write_bytes(plistlib.dumps(manifest((FILE, "C617.1"))))
        before = privacy.inspect_privacy(self.archive)
        self.assertEqual(scan.call_count, 3)
        self.assertFalse(before["ok"])
        self.assertEqual(len(before["issues"]), 2)
        self.assertNotIn(str(self.root), json.dumps(before))
        self.assertTrue(all("_fstat" in x["message"] for x in before["issues"]))
        for bundle, reason in ((widget, "C617.1"), (sdk, "0A2A.1")):
            (bundle / self.file.name).write_bytes(plistlib.dumps(manifest((FILE, reason))))
        self.assertTrue(privacy.inspect_privacy(self.app)["ok"])
        (sdk / self.file.name).write_bytes(plistlib.dumps(manifest((BOOT, "35F9.1"))))
        self.assertFalse(privacy.inspect_privacy(self.app)["ok"])
        asset = self.app / "Extras.bundle"
        asset.mkdir()
        (asset / self.file.name).write_bytes(b"broken")
        self.assertGreaterEqual(len(privacy.inspect_privacy(self.app)["issues"]), 2)

    @patch.object(privacy, "_scan_symbols", return_value={})
    def test_no_inferred_claim_and_no_owner_escape(self, scan):
        result = privacy.inspect_privacy(self.app)
        self.assertTrue(result["ok"])
        self.assertIsNone(result["bundles"][0]["manifest"])
        self.assertFalse(self.file.exists())
        scan.reset_mock()
        (self.app / "Info.plist").write_bytes(plistlib.dumps({"CFBundleExecutable": "../Game"}))
        self.assertFalse(privacy.inspect_privacy(self.app)["ok"])
        scan.assert_not_called()
        self.binary.unlink()
        self.binary.symlink_to(self.root / "external")
        self.assertFalse(privacy.inspect_privacy(self.app)["ok"])
        self.bundle(self.app.parent / "Other.app")
        self.assertFalse(privacy.inspect_privacy(self.archive)["ok"])
        self.assertFalse(privacy.inspect_privacy(self.root)["ok"])

    @patch.object(privacy, "_scan_symbols", return_value={FILE: ["_fstat"]})
    def test_loose_library_and_unowned_manifest(self, scan):
        self.file.write_bytes(plistlib.dumps(manifest((FILE, "C617.1"))))
        library = self.app / "Library.dylib"
        library.write_bytes(b"image")
        report = privacy.inspect_privacy(self.app)
        self.assertFalse(report["ok"])
        self.assertEqual(report["issues"][0]["path"], "Library.dylib")
        self.assertEqual(scan.call_count, 2)
        library.unlink()
        other = self.app / "SDKResources"
        other.mkdir()
        (other / self.file.name).write_bytes(self.file.read_bytes())
        self.assertFalse(privacy.inspect_privacy(self.app)["ok"])

    @patch.object(privacy.subprocess, "run")
    def test_shared_symbol_and_exact_matching(self, run):
        run.side_effect = [subprocess.CompletedProcess([], 0, b"MH_MAGIC_64 ARM64 ALL 0x00 EXECUTE\n", b""),
                           subprocess.CompletedProcess([], 0, b"_getattrlist\n_stat$INODE64\n_statfs_extra\n"
                                                     b"_OBJC_CLASS_$_NSUserDefaultsAlias\n", b"")]
        hits = privacy.inspect_privacy(self.app)["bundles"][0]["accesses"]
        self.assertEqual(hits, {FILE: ["_getattrlist", "_stat$INODE64"], SPACE: ["_getattrlist"]})

    @patch.object(privacy.subprocess, "run")
    def test_failed_or_unrecognized_tools_never_pass(self, run):
        run.side_effect = FileNotFoundError()
        self.assertFalse(privacy.inspect_privacy(self.app)["ok"])
        run.side_effect = None
        run.return_value = subprocess.CompletedProcess([], 0, b"", b"")
        self.assertFalse(privacy.inspect_privacy(self.app)["ok"])
        run.return_value = subprocess.CompletedProcess([], 0, b"unrecognized", b"warning")
        self.assertFalse(privacy.inspect_privacy(self.app)["ok"])

    @unittest.skipUnless(sys.platform == "darwin", "requires the iPhoneOS SDK and Mach-O tools")
    def test_real_device_binary_and_read_only_cli(self):
        source = b"""
#import <UIKit/UIKit.h>
#import <sys/mount.h>
#import <sys/stat.h>
int main(void) {
    struct stat s;
    struct statfs d;
    return fstat(0, &s) + statfs("/", &d) + UITextInputMode.activeInputModes.count +
           (int)NSProcessInfo.processInfo.systemUptime + [NSUserDefaults.standardUserDefaults boolForKey:@"sound"];
}
"""
        subprocess.run(["/usr/bin/xcrun", "--sdk", "iphoneos", "clang", "-arch", "arm64",
                        "-mios-version-min=16.4", "-x", "objective-c", "-", "-framework", "UIKit",
                        "-framework", "Foundation", "-o", self.binary], input=source, check=True)
        cmd = [sys.executable, "-B", privacy.__file__, str(self.archive), "--json"]
        failed = subprocess.run(cmd, capture_output=True)
        self.assertEqual(failed.returncode, 2)
        report = json.loads(failed.stdout)
        self.assertNotIn(str(self.root), failed.stdout.decode())
        hits = report["bundles"][0]["accesses"]
        self.assertEqual(set(hits), {FILE, BOOT, KEYBOARDS, SPACE, DEFAULTS})
        self.assertIn("_fstat", hits[FILE])
        self.assertFalse(self.file.exists())
        self.file.write_bytes(plistlib.dumps(manifest((FILE, "C617.1"), (SPACE, "E174.1"),
                                                     (BOOT, "35F9.1"), (DEFAULTS, "CA92.1"),
                                                     (KEYBOARDS, "54BD.1"))))
        clean = json.loads(subprocess.check_output(cmd))
        self.assertTrue(clean["ok"])
        self.assertEqual(clean["bundles"][0]["accesses"], hits)
        self.assertIn("scope", clean)


if __name__ == "__main__":
    unittest.main()
