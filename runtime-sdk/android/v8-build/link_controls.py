# SPDX-License-Identifier: Apache-2.0
"""Relink the same generated object list, varying export policy only."""
import hashlib,os,pathlib,shlex,subprocess,sys

root=pathlib.Path(sys.argv[1]).resolve(strict=True)
directory=root/'jni-build'
ndk=pathlib.Path(os.environ['ANDROID_NDK_HOME']).resolve()
clang=ndk/'toolchains/llvm/prebuilt/darwin-x86_64/bin/clang++'
library='libjavet-v8-android.v.6.0.4.so'
cmd=shlex.split((directory/'CMakeFiles/Javet.dir/link.txt').read_text())
if not os.path.samefile(cmd[0],clang) or cmd[cmd.index('-o')+1]!=library:
    raise ValueError('Unrecognized CMake link command')
idx=next(i for i,v in enumerate(cmd) if v.startswith('-Wl,--version-script='))
prefix='-Wl,--version-script='+str(root/'jni.map')+','
if not cmd[idx].startswith(prefix):
    raise ValueError('Unexpected version script')
for variant in ('control','icf'):
    args=list(cmd)
    if variant=='control':
        args[idx]='-Wl,'+cmd[idx].removeprefix(prefix)
    else:
        args[idx]+=',--icf=safe'
    args[args.index('-o')+1]=variant+'.so'
    subprocess.run(args,cwd=directory,check=True)
    raw=(directory/(variant+'.so')).read_bytes()
    print(variant,len(raw),hashlib.sha256(raw).hexdigest(),flush=True)
