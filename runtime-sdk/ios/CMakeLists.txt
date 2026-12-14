# SPDX-License-Identifier: Apache-2.0
cmake_minimum_required(VERSION 3.24)
project(EgretIosPlayer LANGUAGES C OBJC)
if(NOT CMAKE_SYSTEM_NAME STREQUAL "iOS" OR NOT CMAKE_GENERATOR STREQUAL "Xcode")
  message(FATAL_ERROR "Use the Xcode generator with -DCMAKE_SYSTEM_NAME=iOS.")
endif()
set(EGRET_BUNDLE_ID "org.egret.runtime.ios.sample" CACHE STRING "Signing bundle identifier")
set(EGRET_SCENE_DIR "" CACHE PATH "Prepared scene resources")
set(EGRET_RUST_LIBRARY "" CACHE FILEPATH "Rust archive compiled for this exact Apple target")
if(NOT EXISTS "${EGRET_RUST_LIBRARY}" OR NOT EXISTS "${EGRET_SCENE_DIR}/scene.js" OR NOT EXISTS "${EGRET_SCENE_DIR}/assets.json")
  message(FATAL_ERROR "Build the Rust target and prepare the scene bundle first.")
endif()
option(EGRET_QA_RECEIPT "Auto-run reference diagnostics and share only the QA app Documents" OFF)
option(EGRET_JS_INSPECTOR "Allow Safari Web Inspector to attach to JSContext in development builds" OFF)
set(EGRET_QA_PLIST_SETTINGS "")
if(EGRET_QA_RECEIPT)
  set(EGRET_QA_PLIST_SETTINGS "<key>UIFileSharingEnabled</key><true/>")
endif()
set(portrait "<string>UIInterfaceOrientationPortrait</string>")
set(landscape "<string>UIInterfaceOrientationLandscapeLeft</string><string>UIInterfaceOrientationLandscapeRight</string>")
set(EGRET_ORIENTATIONS "${portrait}${landscape}")
if(EXISTS "${EGRET_SCENE_DIR}/orientation.txt")
  file(READ "${EGRET_SCENE_DIR}/orientation.txt" orientation)
  string(STRIP "${orientation}" orientation)
  if(orientation STREQUAL "landscape")
    set(EGRET_ORIENTATIONS "${landscape}")
  elseif(orientation STREQUAL "portrait")
    set(EGRET_ORIENTATIONS "${portrait}")
  else()
    message(FATAL_ERROR "Invalid prepared game orientation")
  endif()
endif()
# Only the local packager writes these validated, XML-escaped plist fields.
set(EGRET_BUNDLE_METADATA "<key>CFBundleName</key><string>Egret Runtime</string>
    <key>CFBundleVersion</key><string>1</string>
    <key>CFBundleShortVersionString</key><string>1.0</string>")
if(EXISTS "${EGRET_SCENE_DIR}/app-settings.xml")
  file(READ "${EGRET_SCENE_DIR}/app-settings.xml" EGRET_BUNDLE_METADATA)
endif()
configure_file(app/Info.plist "${CMAKE_CURRENT_BINARY_DIR}/EgretInfo.plist" @ONLY)
# A prebuilt Rust library may supply its matching notice directly. Otherwise use the active compiler.
set(EGRET_RUST_NOTICE "" CACHE FILEPATH "COPYRIGHT-library.html from the Rust toolchain used for the static library")
if(NOT EGRET_RUST_NOTICE)
  set(rustc "$ENV{RUSTC}")
  if(NOT rustc)
    set(rustc rustc)
  endif()
  execute_process(COMMAND "${rustc}" --print sysroot OUTPUT_VARIABLE rust_sysroot
    OUTPUT_STRIP_TRAILING_WHITESPACE COMMAND_ERROR_IS_FATAL ANY)
  set(EGRET_RUST_NOTICE "${rust_sysroot}/share/doc/rust/COPYRIGHT-library.html")
endif()
configure_file("${EGRET_RUST_NOTICE}" "${CMAKE_CURRENT_BINARY_DIR}/rust-library.html" COPYONLY)
set(resources "${CMAKE_CURRENT_BINARY_DIR}/rust-library.html")
foreach(file scene.js bootstrap.js Quad.metal.txt World.metal.txt LICENSE NOTICE robust-predicates.LICENSE assets.json)
  list(APPEND resources "${EGRET_SCENE_DIR}/${file}")
endforeach()
if(EXISTS "${EGRET_SCENE_DIR}/spine-core-4.3.13.LICENSE")
  list(APPEND resources "${EGRET_SCENE_DIR}/spine-core-4.3.13.LICENSE")
endif()
# Reconfigure an existing Xcode project when the staged privacy manifest appears
# or disappears. The signed product is checked independently by package-game.py.
file(GLOB privacy_manifest CONFIGURE_DEPENDS "${EGRET_SCENE_DIR}/PrivacyInfo.xcprivacy")
if(privacy_manifest)
  if(NOT privacy_manifest STREQUAL "${EGRET_SCENE_DIR}/PrivacyInfo.xcprivacy" OR
     IS_SYMLINK "${privacy_manifest}" OR IS_DIRECTORY "${privacy_manifest}")
    message(FATAL_ERROR "Expected a regular staged PrivacyInfo.xcprivacy")
  endif()
  list(APPEND resources "${privacy_manifest}")
endif()
# The local packager emits the plugin profile and its entitlement as one unit.
# Reconfiguring the same Xcode project must also remove a disabled plugin.
file(GLOB plugin_files CONFIGURE_DEPENDS "${EGRET_SCENE_DIR}/ios-plugins.json" "${EGRET_SCENE_DIR}/Game.entitlements")
set(game_center OFF)
if(plugin_files)
  foreach(name ios-plugins.json Game.entitlements)
    set(staged "${EGRET_SCENE_DIR}/${name}")
    if(NOT EXISTS "${staged}" OR IS_SYMLINK "${staged}" OR IS_DIRECTORY "${staged}")
      message(FATAL_ERROR "Expected regular staged ios-plugins.json and Game.entitlements")
    endif()
  endforeach()
  file(READ "${EGRET_SCENE_DIR}/ios-plugins.json" plugins LIMIT 65537)
  string(JSON plugin_version GET "${plugins}" schemaVersion)
  string(JSON center_type TYPE "${plugins}" gameCenter)
  if(NOT plugin_version STREQUAL "1" OR NOT center_type STREQUAL "OBJECT")
    message(FATAL_ERROR "Invalid staged Game Center plugin")
  endif()
  set(game_center ON)
  list(APPEND resources "${EGRET_SCENE_DIR}/ios-plugins.json")
endif()
file(GLOB asset_pack_profile CONFIGURE_DEPENDS "${EGRET_SCENE_DIR}/asset-packs.json")
if(asset_pack_profile)
  if(NOT asset_pack_profile STREQUAL "${EGRET_SCENE_DIR}/asset-packs.json" OR
     IS_SYMLINK "${asset_pack_profile}" OR IS_DIRECTORY "${asset_pack_profile}")
    message(FATAL_ERROR "Expected a regular staged asset-packs.json")
  endif()
  list(APPEND resources "${asset_pack_profile}")
endif()
if(EXISTS "${EGRET_SCENE_DIR}/network-profile.json")
  list(APPEND resources "${EGRET_SCENE_DIR}/network-profile.json")
endif()
if(EXISTS "${EGRET_SCENE_DIR}/frame-rate.txt")
  list(APPEND resources "${EGRET_SCENE_DIR}/frame-rate.txt")
endif()
file(GLOB asset_resources "${EGRET_SCENE_DIR}/asset-*.data")
list(APPEND resources ${asset_resources})
if(EXISTS "${EGRET_SCENE_DIR}/astc-pages.json")
  file(GLOB astc_resources "${EGRET_SCENE_DIR}/astc-*.data")
  list(APPEND resources "${EGRET_SCENE_DIR}/astc-pages.json" ${astc_resources})
endif()
if(EXISTS "${EGRET_SCENE_DIR}/Assets.xcassets/AppIcon.appiconset/Contents.json")
  list(APPEND resources "${EGRET_SCENE_DIR}/Assets.xcassets")
  set(CMAKE_XCODE_ATTRIBUTE_ASSETCATALOG_COMPILER_APPICON_NAME "AppIcon")
endif()
# Only libraries from this target's private build directory are eligible.
if(EGRET_METAL_LIBRARIES_DIR)
  file(GLOB metal_libraries "${EGRET_METAL_LIBRARIES_DIR}/*.metallib")
  list(APPEND resources ${metal_libraries})
endif()
set_source_files_properties(${resources} PROPERTIES MACOSX_PACKAGE_LOCATION Resources)
add_executable(EgretPlayer MACOSX_BUNDLE app/main.m app/GameHost.m app/GlyphAtlas.m app/RunRaster.m app/RunRasterBindings.m app/MetalFrame.m app/MetalWorld.m
  app/NativeTextEditor.m app/NativeNetwork.m app/GameAudio.m app/AssetReads.m app/FrameBuffers.m app/ImageDecoder.m app/MetalProject2D.m ${resources})
if(game_center)
  target_sources(EgretPlayer PRIVATE app/GameCenter.m)
  target_compile_definitions(EgretPlayer PRIVATE EGRET_GAME_CENTER=1)
  target_link_libraries(EgretPlayer PRIVATE "-framework GameKit")
  set_target_properties(EgretPlayer PROPERTIES XCODE_ATTRIBUTE_CODE_SIGN_ENTITLEMENTS "${EGRET_SCENE_DIR}/Game.entitlements")
endif()
if(asset_pack_profile)
  target_sources(EgretPlayer PRIVATE app/AssetPacks.m)
  target_compile_definitions(EgretPlayer PRIVATE EGRET_ASSET_PACKS=1)
endif()
# The playable device application uses the same production renderer as the
# simulator. Only the simulator and explicitly configured QA bundle carry its duel oracle.
string(TOLOWER "${CMAKE_OSX_SYSROOT}" egret_apple_sdk)
if(egret_apple_sdk MATCHES "iphonesimulator" OR EGRET_QA_RECEIPT)
  target_sources(EgretPlayer PRIVATE app/StreamDuelCheck.m app/YardChainCheck.m app/NativeEditorCheck.m)
  target_compile_definitions(EgretPlayer PRIVATE EGRET_DUEL_DIAGNOSTICS=1)
else()
  target_compile_definitions(EgretPlayer PRIVATE EGRET_DUEL_DIAGNOSTICS=0)
endif()
set_target_properties(EgretPlayer PROPERTIES
  MACOSX_BUNDLE_INFO_PLIST "${CMAKE_CURRENT_BINARY_DIR}/EgretInfo.plist"
  XCODE_ATTRIBUTE_PRODUCT_BUNDLE_IDENTIFIER "${EGRET_BUNDLE_ID}"
  # Xcode archives only installed products; CMake leaves an executable target's install path empty.
  XCODE_ATTRIBUTE_INSTALL_PATH "/Applications"
  XCODE_ATTRIBUTE_SKIP_INSTALL NO
  XCODE_ATTRIBUTE_TARGETED_DEVICE_FAMILY "1,2"
  XCODE_ATTRIBUTE_GCC_GENERATE_DEBUGGING_SYMBOLS YES
  XCODE_ATTRIBUTE_DEBUG_INFORMATION_FORMAT "dwarf-with-dsym"
  # CMake overrides CONFIGURATION_BUILD_DIR. Xcode only collects symbols under
  # its archive build products root, even if the matching dSYM exists elsewhere.
  XCODE_ATTRIBUTE_DWARF_DSYM_FOLDER_PATH "$(BUILD_DIR)/$(CONFIGURATION)$(EFFECTIVE_PLATFORM_NAME)"
  XCODE_ATTRIBUTE_CLANG_ENABLE_OBJC_ARC YES
  XCODE_GENERATE_SCHEME YES)
target_compile_definitions(EgretPlayer PRIVATE
  EGRET_QA_RECEIPT=$<BOOL:${EGRET_QA_RECEIPT}>
  EGRET_JS_INSPECTOR=$<OR:$<CONFIG:Debug>,$<BOOL:${EGRET_JS_INSPECTOR}>>)
target_include_directories(EgretPlayer PRIVATE "../native/include")
target_link_libraries(EgretPlayer PRIVATE "${EGRET_RUST_LIBRARY}" "-framework AVFoundation" "-framework UIKit" "-framework Foundation" "-framework CoreFoundation"
  "-framework Accelerate" "-framework ImageIO" "-framework CoreText" "-framework CoreGraphics" "-framework QuartzCore" "-framework JavaScriptCore" "-framework Metal" "-framework MetalKit" "-framework Security"
  "-framework CoreFoundation" "-liconv")
