#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Only prepared fixtures and unsigned builds. No device, account or store calls.
set -euo pipefail
if [[ $# != 2 || $1 != /* || $2 != /* || ! -f $2/scene.js ]]; then
  echo 'Usage: bash test-apple-services-link.sh /absolute/private-output /absolute/prepared-scene' >&2
  exit 2
fi
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
scratch=$(mktemp -d "$1/apple-services.XXXXXXXX")
scene="$scratch/scene"
app="$scratch/build/device/product/EgretPlayer.app"
project="$scratch/build/device/EgretIosPlayer.xcodeproj/project.pbxproj"
for mode in all store login login-store center-store center-login center disabled; do
  python3 -B - "$here" "$scratch" "$2" "$mode" <<'PY'
import json, plistlib, shutil, sys
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from ios_plugins import stage_extensions
scratch=Path(sys.argv[2]).resolve()
source=Path(sys.argv[3]).resolve()
mode=sys.argv[4]
if source==scratch or source in scratch.parents or (source/'ios-plugins.json').exists():
    raise ValueError("Use a separate, plugin-free prepared fixture")
scene=scratch/'scene'
if mode=='all':
    shutil.copytree(source,scene)
else:
    for name in ('ios-plugins.json','Game.entitlements'):
        (scene/name).rename(scratch/(mode+'-previous-'+name))
settings=scratch/mode/'native/ios'
settings.mkdir(parents=True)
data={"schemaVersion":1}
grants={}
if mode=='all' or 'store' in mode:
    data['storeKit']={"productIDs":["fixture.coins"]}
if mode=='all' or 'login' in mode:
    data['signInWithApple']={}
    grants['com.apple.developer.applesignin']=['Default']
if mode=='all' or 'center' in mode:
    data['gameCenter']={"leaderboardIDs":["fixture.high"],"achievementIDs":[]}
    grants['com.apple.developer.game-center']=True
(settings/'plugins.json').write_bytes((json.dumps(data)+'\n').encode())
stage_extensions(scratch/mode,scene)
if mode!='disabled' and plistlib.loads((scene/'Game.entitlements').read_bytes())!=grants:
    raise ValueError("Unexpected grants in Apple plugin fixture")
PY
  bash "$here/build.sh" device "$scratch/build" "$scene"
  libs="$scratch/$mode.libraries"
  xcrun otool -L "$app/EgretPlayer" > "$libs"
  test ! -e "$app/Game.entitlements"
  if [[ $mode == disabled ]]; then
    test ! -e "$app/ios-plugins.json"
    if grep -Fq 'Game.entitlements' "$project"; then
      echo 'Disabled build retained the plugin grants' >&2; exit 1
    fi
  else
    cmp "$scene/ios-plugins.json" "$app/ios-plugins.json"
  fi
  if [[ $mode == disabled || $mode == center ]]; then
    if grep -Eq 'AppleServices.swift|EgretPlayer-Swift.h' "$project"; then
      echo 'Swift plugin remained in a disabled build' >&2; exit 1
    fi
  else
    grep -Fq 'AppleServices.swift' "$project"
  fi
  for framework in GameKit StoreKit AuthenticationServices; do
    case "$mode/$framework" in
      all/*|*center*/GameKit|*store*/StoreKit|*login*/AuthenticationServices)
        grep -Fq "/$framework.framework/$framework " "$libs" ;;
      *)
        if grep -Fq "/$framework.framework/" "$libs"; then
          echo "Unexpected $framework in $mode build" >&2; exit 1
        fi ;;
    esac
  done
  echo "Verified Apple plugin links for $mode"
done
