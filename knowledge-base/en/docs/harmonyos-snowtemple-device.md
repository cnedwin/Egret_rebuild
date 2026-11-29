# SnowTemple on a physical HarmonyOS phone

[简体中文](../../Cns/docs/harmonyos-snowtemple-device.md)

## Production-entry development package

On 2026-11-30 the actual [SnowTemple game revision `8b7db2a3`](https://github.com/cnedwin/PortedGamesEgret/tree/8b7db2a36a58499020aa93fe11bbedb29f96dffe/SnowTemple) was prepared and installed as an arm64 development-signed HAP using Egret source `aafd85e1`. It uses the original rules, compatible low-detail skinned models and native input, World3D/GLES3, HUD and app-private saves. The package includes the actual original audio banks and prepared PCM16 dialogue files. The 34,871,908-byte signed HAP ran on a physical HUAWEI Pura 70 Ultra with HarmonyOS 7.0.0.111 (API 26).

System touch actions opened the chapter from the landscape title, moved the hero along the road with six joystick drags, and issued a spear attack at the first Fodder Yard party. The live screenshot before saving showed 54 HP. The pause screen remained visible after four seconds on the Home screen and return to the same process. Independent decoded RGBA comparison of the 2,074 × 1,166 game viewport (2,418,284 pixels, excluding the letterbox and navigation row) found **zero changed channels** between the two pause captures.

The title's Continue button remained after a save-and-return-to-title operation, process force-stop and a new application process. The game viewport was black in a screenshot taken after the driver's eight-second sleep following relaunch. A later title capture matched the pre-stop saved title pixel for pixel. Tapping Continue returned to the first Fodder Yard party, where the live simulation had advanced and the hero displayed 43 HP. This confirms that the private save is usable to resume the same battle, not exact equality of HP at the save and screenshot instants. Startup time was not calibrated, and acoustic output was not independently heard.

[Package and screenshot fingerprints](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/harmonyos-snowtemple-v13.json) · [Prepare compatible SnowTemple dialogue](harmonyos-snowtemple-audio.md)

The normal game package does not contain the game test player. The opening route is distinct from a full-campaign diagnostic and does not certify a full two-tier clear, survival or an exact browser/native visual comparison, forced GPU loss, or the frame-time distribution. The portable view uses a native low-detail profile; advanced browser-only visual effects remain a separate parity goal. A complete diagnostic must use an explicitly separate application and retain its own result evidence.
