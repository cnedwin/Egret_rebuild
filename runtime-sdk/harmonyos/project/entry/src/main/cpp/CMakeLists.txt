# SPDX-License-Identifier: Apache-2.0
cmake_minimum_required(VERSION 3.24)
project(EgretRuntimeHarmony LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(EGRET_NATIVE "${CMAKE_CURRENT_SOURCE_DIR}/../../../../native-rust")
set(EGRET_ARCHIVE "${CMAKE_CURRENT_SOURCE_DIR}/prebuilt/arm64-v8a/libegret_runtime_native.a")
if(NOT EXISTS "${EGRET_ARCHIVE}")
  message(FATAL_ERROR "Run node build.mjs --native before the vendor build.")
endif()
add_library(egret_rust STATIC IMPORTED)
set_target_properties(egret_rust PROPERTIES IMPORTED_LOCATION "${EGRET_ARCHIVE}")
add_library(egret_runtime SHARED JsScene.cpp RuntimeHost.cpp Napi.cpp SaveBindings.cpp ShaderBindings.cpp RasterBindings.cpp AudioBindings.cpp LogBindings.cpp)
target_include_directories(egret_runtime PRIVATE "${EGRET_NATIVE}/include")
# A package for tests goes through the pixels of pictures and words as fast as one for release. Without this it takes ten times as long.
target_compile_options(egret_runtime PRIVATE $<$<CONFIG:Debug>:-O2>)
# A package for tests writes the console of the game to the log of the system. One for release does not.
target_compile_definitions(egret_runtime PRIVATE $<$<CONFIG:Debug>:EGRET_HARMONY_LOG=1>)
# Rust prints these native-static-libs for aarch64-unknown-linux-ohos, in order.
target_link_libraries(egret_runtime PRIVATE egret_rust unwind c libGLESv3.so
  libace_napi.z.so libjsvm.so libnative_window.so libEGL.so
  libimage_source.so libpixelmap.so libnative_drawing.so dl librawfile.z.so libohaudio.so libhilog_ndk.z.so)
