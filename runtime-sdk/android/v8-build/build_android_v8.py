# SPDX-License-Identifier: Apache-2.0
"""Internal Javet 6.0.4 / V8 15.8.62.52 Android arm64 build, Mac arm64 only.

Run resolve_sources.py into a fresh directory under the repository's work/.
Use a different directory for each profile. Third-party archives stay intact.
"""
import argparse, hashlib, json, os, platform, shutil, subprocess, sys
from pathlib import Path

parser=argparse.ArgumentParser()
parser.add_argument('directory', type=Path)
parser.add_argument('--jobs', type=int, default=8)
parser.add_argument('--js-size', action='store_true',help='Disable WebAssembly and ask GN to optimize for size.')
parser.add_argument('--configure-only', action='store_true')
parser.add_argument('--jni-thinlto', action='store_true')
args=parser.parse_args()
repo=Path(subprocess.check_output(['git','rev-parse','--show-toplevel'],text=True).strip()).resolve()
root=args.directory.resolve(strict=True)
root.relative_to((repo/'work').resolve())
ndk=Path(os.environ['ANDROID_NDK_HOME']).resolve(strict=True)
java=Path(os.environ['JAVA_HOME']).resolve(strict=True)
if platform.system()!='Darwin' or platform.machine()!='arm64':
    raise SystemExit('This recipe targets the pinned Mac arm64 build tools.')
if 'Pkg.Revision = 30.0.16248370' not in (ndk/'source.properties').read_text():
    raise SystemExit('Android NDK r30 is required for the C++20 headers.')
if not (java/'include/darwin/jni_md.h').exists():
    raise SystemExit('Set JAVA_HOME to an arm64 macOS JDK.')
if not 1<=args.jobs<=64:
    raise SystemExit('Set --jobs within [1,64].')

os.chdir(root)
v8=root/'v8'
out=Path('out.gn.android.non-i18n/arm64.release')
ndkbin=ndk/'toolchains/llvm/prebuilt/darwin-x86_64/bin'
os.environ['PATH']=os.pathsep.join(map(str,[root/'localbin/gn',root/'localbin/ninja',root/'localbin/py/bin',ndkbin,os.environ['PATH']]))
os.environ['CARGO_TARGET_DIR']=str(root/'cargo-out')
os.environ['CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER']=str(ndkbin/'aarch64-linux-android29-clang')
os.environ.pop('RUSTC_BOOTSTRAP',None)

def run(*cmd,cwd=root):
    subprocess.run(list(map(str,cmd)),cwd=cwd,check=True)

def write(file,text):
    path=(root/file).resolve()
    path.relative_to(root)
    path.parent.mkdir(parents=True,exist_ok=True)
    if path.exists() and path.read_bytes()==text.rstrip('\n').encode()+b'\n':
        return
    subprocess.run(['node','tools/write-repository-text.mjs','--path',path.relative_to(repo).as_posix()],
                   cwd=repo,input=text.encode(),check=True)

def replace(file,before,after,count=1):
    text=Path(file).read_text()
    if text.count(after)==count:
        return
    if text.count(before)!=count:
        raise SystemExit('Source drift: '+file)
    write(file,text.replace(before,after))

def link(path,destination):
    if path.is_symlink() and path.resolve()==destination:
        return
    path.parent.mkdir(parents=True,exist_ok=True)
    path.symlink_to(destination,target_is_directory=True)

profile='js-size' if args.js_size else 'wasm'
if (root/'profile').exists() and (root/'profile').read_text().strip()!=profile:
    raise SystemExit('Choose a new source and build directory for each profile.')
write('profile',profile)
link(v8/'third_party/android_toolchain/ndk',ndk)
link(v8/'third_party/cpython3/host',root/'localbin/py')
write('v8/build/config/gclient_args.gni','android_ndk_version = "2@30.0.16248370"\ncheckout_src_internal = false\n')
# The pinned Chromium and Javet versions gate host support even though
# the NDK ships universal macOS executables in its darwin-x86_64 folder.
replace('v8/build/config/BUILDCONFIG.gn',
        'assert(host_os == "linux", "Android builds are only supported on Linux.")',
        'assert(host_os == "linux" || host_os == "mac", "Expected Linux or macOS.")')
replace('src/cpp/CMakeLists.txt',
        'CMAKE_SYSTEM_NAME STREQUAL "Android" AND CMAKE_HOST_SYSTEM_PROCESSOR STREQUAL "x86_64"',
        'CMAKE_SYSTEM_NAME STREQUAL "Android" AND CMAKE_HOST_SYSTEM_PROCESSOR MATCHES "(arm64|x86_64)"')
# Javet Android workflow fixes. Apply them to temporary extracted sources only.
path='v8/src/compiler/turboshaft/wasm-shuffle-reducer.cc'
if 'max.value_or({})' in Path(path).read_text():
    write(path,Path(path).read_text().replace('max.value_or({})','max.value_or(uint8_t{})'))
for path in ('v8/src/execution/isolate.h','v8/src/heap/local-heap.h'):
    text=Path(path).read_text()
    if '__attribute__((tls_model(V8_TLS_MODEL)))' in text:
        write(path,text.replace('__attribute__((tls_model(V8_TLS_MODEL)))',' '))
flags=Path('src/scripts/v8/gn/android-arm64-non-i18n-args.gn').read_text()
if args.js_size:
    if flags.count('v8_enable_webassembly = true')!=1:
        raise SystemExit('Unexpected upstream Wasm configuration.')
    flags=flags.replace('v8_enable_webassembly = true','v8_enable_webassembly = false')
    flags+='\noptimize_for_size = true\n'
    # V8 explicitly uses :optimize_max even with optimize_for_size=true.
    # Select Chromium's normal size config for Android translation units.
    replace('v8/gni/v8.gni','if (v8_force_optimize_speed) {',
            'if (is_android && optimize_for_size) {\n  v8_add_configs += [ "//build/config/compiler:optimize" ]\n} else if (v8_force_optimize_speed) {')
    replace('src/cpp/cmake/JavetConfig.cmake',
            'add_definitions(-DV8_ENABLE_WEBASSEMBLY -DV8_ENABLE_LEAPTIERING)',
            'add_definitions(-DV8_ENABLE_LEAPTIERING)')
# Keep Apple CPU features out of the generated Android startup snapshot.
flags+='\nuse_siso = false\nv8_use_host_cpu_arm_features = false\ntreat_warnings_as_errors = false\n'
write(v8/out/'args.gn',flags)
run('gn','gen',out,cwd=v8)
if args.configure_only:
    sys.exit(0)
run('ninja','-C',out,'-j',args.jobs,'v8_monolith',cwd=v8)

temporal=root/'patched/temporal'
if not temporal.exists():
    shutil.copytree(root/'temporal',temporal)
for path in (temporal/'Cargo.toml',temporal/'temporal_capi/Cargo.toml'):
    replace(str(path),'[dependencies]','[lib]\ncrate-type = ["staticlib", "rlib"]\n\n[dependencies]')
# Panic source locations can survive -s. Normalize compiler paths in the
# source build before linking, never by rewriting ELF bytes.
cargo_home=Path(os.environ.get('CARGO_HOME',Path.home()/'.cargo')).resolve()
remaps=[(Path.home(),'/build'),(cargo_home,'/cargo'),(root,'/source')]
os.environ['CARGO_ENCODED_RUSTFLAGS']='\x1f'.join('--remap-path-prefix='+str(path)+'='+dest for path,dest in remaps)
run('cargo','build','--locked','--release','--target','aarch64-linux-android',
    '--package','temporal_capi','--features','compiled_data,zoneinfo64','-j',args.jobs,cwd=temporal)
shutil.copyfile(root/'cargo-out/aarch64-linux-android/release/libtemporal_capi.a',v8/out/'obj/libtemporal_capi.a')

write('jni.map','{\n  global:\n    JNI_*;\n    Java_*;\n  local:\n    *;\n};\n')
build='jni-thin' if args.jni_thinlto else 'jni-build'
(root/'src/android/javet-android/src/main/jniLibs/arm64-v8a').mkdir(parents=True,exist_ok=True)
run('cmake','-S','src/cpp','-B',build,'-DCMAKE_SYSTEM_NAME=Android','-DCMAKE_ANDROID_ARCH=arm64',
    '-DCMAKE_ANDROID_NDK='+str(ndk),'-DJAVET_VERSION=6.0.4','-DV8_DIR='+str(v8),'-DCMAKE_BUILD_TYPE=Release',
    '-DCMAKE_CXX_FLAGS=-I'+str(java/'include/darwin')+' -fdata-sections -ffunction-sections',
    '-DCMAKE_SHARED_LINKER_FLAGS=-Wl,--version-script='+str(root/'jni.map')+',--gc-sections,-z,max-page-size=16384,-s,--no-undefined,-z,relro,-z,now',
    '-DCMAKE_INTERPROCEDURAL_OPTIMIZATION_RELEASE='+('ON' if args.jni_thinlto else 'OFF'))
run('cmake','--build',build,'--target','Javet','-j',args.jobs)
lib=root/build/'libjavet-v8-android.v.6.0.4.so'
data=lib.read_bytes()
if any(marker in data for marker in (b'/Users/', b'/home/', b'\\Users\\', str(root).encode())):
    raise ValueError('Unexpected host source path in Android library')
print(profile,build,len(data),hashlib.sha256(data).hexdigest(),flush=True)
