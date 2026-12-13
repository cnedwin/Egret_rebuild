#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
set -euo pipefail
if [[ $# -ne 4 && !( $# -eq 3 && $3 == --archive-only ) ]]; then
  echo 'Usage: APPLE_TEAM_ID=<owned-team> bash runtime-sdk/ios/package-device.sh /absolute/project.xcodeproj /absolute/archive.xcarchive [/absolute/export-dir /absolute/export-options.plist | --archive-only]' >&2
  exit 2
fi
project=$1
archive=$2
export_path=$3
options=${4:-}
if [[ $project != /* || $archive != /* || ! -d $project || -e $archive || -L $archive ||
      -z ${APPLE_TEAM_ID:-} || ( $# == 4 && ( $export_path != /* || $options != /* ||
      ! -f $options || -e $export_path || -L $export_path ) ) ]]; then
  echo 'Use a generated Xcode project, new absolute output paths, an existing export options plist and your own Apple team.' >&2
  exit 2
fi
if [[ $# == 4 ]]; then
python3 - "$options" <<'PY'
import plistlib
import sys
with open(sys.argv[1], 'rb') as options:
    settings = plistlib.load(options)
if not isinstance(settings, dict) or settings.get('destination', 'export') != 'export':
    sys.exit('This command requires a local export destination.')
PY
fi
archive_args=(archive -project "$project" -scheme EgretPlayer -configuration Release
  -destination 'generic/platform=iOS' -archivePath "$archive" "DEVELOPMENT_TEAM=$APPLE_TEAM_ID")
export_args=(-exportArchive -archivePath "$archive" -exportOptionsPlist "$options" -exportPath "$export_path")
if [[ -n ${EGRET_IOS_ARCHIVE_INFO_PLIST:-} ]]; then
  if [[ $EGRET_IOS_ARCHIVE_INFO_PLIST != /* || ! -f $EGRET_IOS_ARCHIVE_INFO_PLIST ]]; then
    echo 'Use an existing absolute archive Info.plist path.' >&2
    exit 2
  fi
  archive_args+=("INFOPLIST_FILE=$EGRET_IOS_ARCHIVE_INFO_PLIST" INFOPLIST_EXPAND_BUILD_SETTINGS=NO)
fi
if [[ -n ${EGRET_IOS_DERIVED_DATA:-} ]]; then
  archive_args+=(-derivedDataPath "$EGRET_IOS_DERIVED_DATA")
fi
if [[ ${EGRET_ALLOW_PROVISIONING_UPDATES:-0} == 1 ]]; then
  archive_args+=(-allowProvisioningUpdates)
  export_args+=(-allowProvisioningUpdates)
fi
xcodebuild "${archive_args[@]}"
if [[ $# == 3 ]]; then
  test -d "$archive"
  exit 0
fi
xcodebuild "${export_args[@]}"
shopt -s nullglob
packages=("$export_path"/*.ipa)
if [[ ${#packages[@]} -eq 0 ]]; then
  echo 'Xcode did not export an IPA.' >&2; exit 1
fi
(cd "$export_path" && shasum -a 256 -- *.ipa > SHA256SUMS.txt)
