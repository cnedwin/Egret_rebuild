# SPDX-License-Identifier: Apache-2.0
import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("verify_simulator", Path(__file__).with_name("verify-simulator.py"))
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)


class SimulatorReadinessTests(unittest.TestCase):
    def test_profile_preserves_one_process_and_complete_windows(self):
        first = dict(schemaVersion=1, pid=532, window=1, frames=601, intervals=600, activeSeconds=10,
                     submissionsPerSecond=60, p50Ms=17, p95Ms=18, p99Ms=21, maxMs=41.2,
                     footprintBytes=None, thermalState=0, targetHz=60, interruptions=0)
        next_row = dict(first, window=2, frames=1202, intervals=1200, activeSeconds=20,
                        interruptions=1, footprintBytes=12345)
        verify.validate_sample(first, 532)
        verify.validate_sample(next_row, 532, first)
        for change in [dict(pid=531), dict(window=3), dict(p95Ms=22), dict(thermalState=False),
                       dict(footprintBytes=-1), dict(maxMs=40), dict(activeSeconds=float("nan")),
                       dict(intervals=1100), dict(frames=1201), dict(submissionsPerSecond=59)]:
            with self.assertRaises(RuntimeError):
                verify.validate_sample({**next_row, **change}, 532, first)

    def test_profile_stops_at_heat_and_terminates_even_on_failure(self):
        import json
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            (out / "Documents").mkdir()
            row = dict(schemaVersion=1, pid=84, window=1, frames=301, intervals=300, activeSeconds=10,
                       submissionsPerSecond=30, p50Ms=34, p95Ms=34, p99Ms=44, maxMs=44,
                       footprintBytes=5000, thermalState=2, targetHz=30, interruptions=0)
            (out / "Documents/egret-submissions.json").write_text(json.dumps(row))
            with patch.object(verify, "sim", side_effect=[folder, "game: 84", ""]) as sim:
                with self.assertRaisesRegex(RuntimeError, "thermal pressure"):
                    verify.observe_submissions("ios", "game", out, 10)
                sim.assert_called_with("terminate", "ios", "game")
            self.assertEqual(json.loads((out / "submissions.jsonl").read_text()), row)

    def test_pinned_runtime_and_phone_do_not_silently_drift(self):
        devices = {"devices": {
            "com.apple.CoreSimulator.SimRuntime.iOS-26-2": [
                {"name": "iPad (A16)", "deviceTypeIdentifier": "padA16", "isAvailable": True},
                {"name": "iPhone 17", "deviceTypeIdentifier": "phone17", "isAvailable": True},
                {"name": "iPhone 16", "deviceTypeIdentifier": "phone16", "isAvailable": True}],
            "com.apple.CoreSimulator.SimRuntime.iOS-27-0": [
                {"name": "iPhone 16", "deviceTypeIdentifier": "future16", "isAvailable": True}]}}
        runtimes = {"runtimes": [
            {"identifier": "com.apple.CoreSimulator.SimRuntime.iOS-26-2", "version": "26.2", "isAvailable": True},
            {"identifier": "com.apple.CoreSimulator.SimRuntime.iOS-27-0", "version": "27.0", "isAvailable": True}]}
        def inventory(*args, **kwargs):
            import json
            return json.dumps(devices if args[1] == "devices" else runtimes)
        with patch.object(verify, "sim", side_effect=inventory):
            self.assertEqual(verify.choose_simulator("26.2"),
                             ("phone17", "com.apple.CoreSimulator.SimRuntime.iOS-26-2"))
            self.assertEqual(verify.choose_simulator("26.2", "iPad (A16)"),
                             ("padA16", "com.apple.CoreSimulator.SimRuntime.iOS-26-2"))
            with self.assertRaisesRegex(RuntimeError, "iPad"):
                verify.choose_simulator("27.0", "iPad (A16)")
            self.assertEqual(verify.choose_simulator("26.2", "iPhone 16"),
                             ("phone16", "com.apple.CoreSimulator.SimRuntime.iOS-26-2"))
            with self.assertRaisesRegex(RuntimeError, "26.1"):
                verify.choose_simulator("26.1", "iPhone 16")
            with self.assertRaisesRegex(RuntimeError, "iPhone 15"):
                verify.choose_simulator("26.2", "iPhone 15")

    def test_boot_readiness_requires_a_live_springboard_and_records_delayed_start(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder) / "launchd.txt"
            replies = [subprocess.TimeoutExpired(["simctl"], 15),
                       "PID\tStatus\tLabel\n-\t0\tcom.apple.SpringBoard",
                       "PID\tStatus\tLabel\n121\t0\tcom.apple.SpringBoard"]
            with patch.object(verify, "sim", side_effect=replies) as sim, patch.object(verify.time, "sleep"):
                verify.wait_boot_ready("fresh-device", out)
                self.assertEqual(sim.call_count, 3)
                self.assertEqual([c.kwargs["timeout"] for c in sim.call_args_list], [15, 45, 15])
                self.assertEqual(sim.call_args.args, ("spawn", "fresh-device", "launchctl", "list"))
                self.assertEqual(sim.call_args.kwargs["timeout"], 15)
            evidence = out.read_text(encoding="utf-8")
            self.assertIn("timed out", evidence)
            self.assertIn("121", evidence)

    def test_slow_probes_keep_the_deadline_and_refuse_missing_live_pid(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder) / "launchd.txt"
            with patch.object(verify, "sim", side_effect=subprocess.TimeoutExpired(["simctl"], 45)) as sim, \
                    patch.object(verify.time, "sleep"):
                with self.assertRaisesRegex(RuntimeError, "SpringBoard"):
                    verify.wait_boot_ready("fresh-device", out)
                self.assertEqual([c.kwargs["timeout"] for c in sim.call_args_list], [15, 45, 45, 45, 45, 45])
            self.assertEqual(out.read_text(encoding="utf-8").count("timed out"), 6)

    def test_boot_readiness_is_bounded_and_never_substitutes_a_fixture_pass(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder) / "launchd.txt"
            with patch.object(verify, "sim", return_value="-\t0\tcom.apple.SpringBoard") as sim, patch.object(verify.time, "sleep"):
                with self.assertRaisesRegex(RuntimeError, "SpringBoard"):
                    verify.wait_boot_ready("fresh-device", out)
                self.assertEqual(sim.call_count, 6)
            self.assertEqual(out.read_text(encoding="utf-8").count("attempt "), 6)

if __name__ == "__main__":
    unittest.main()
