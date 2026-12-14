# SPDX-License-Identifier: Apache-2.0
import hashlib,json,pathlib,re,subprocess,sys,zlib

if not __debug__:
    raise RuntimeError('Run without Python optimization to enable the ELF checks')

def digest(data):
    return hashlib.sha256(data).hexdigest()

def inspect(path):
    def tool(*args):
        return subprocess.check_output([*args, path]).decode()
    raw=pathlib.Path(path).read_bytes()
    assert raw[:6]==b"\x7fELF\x02\x01" and raw[16:20]==b"\x03\x00\xb7\x00"
    readelf=tool('llvm-readelf','-W','-d','-l','-S')
    notes=tool('llvm-readelf','-n', '-W')
    metadata=bytes.fromhex(re.search(r'description data: ((?:[0-9a-fA-F]{2} )+)',notes).group(1))
    api=int.from_bytes(metadata[:4],'little')
    ndk=metadata[4:68].split(b'\0')[0].decode()
    assert api==29 and ndk=='r30',(api,ndk)
    dyn=[l.split()[-1] for l in tool('llvm-nm','-D','--defined-only').splitlines() if l.strip()]
    jni=sorted(x for x in dyn if x.startswith(('Java_','JNI_')))
    manifest=digest(('\n'.join(jni)+'\n').encode())
    assert manifest=='d718668aebcf7a710a5f9ad48fe1c76cf3fce448f974714b4b48aa999b5c6e8a'
    loads=[l.split() for l in readelf.splitlines() if l.lstrip().startswith('LOAD ')]
    stack=[l.split() for l in readelf.splitlines() if l.lstrip().startswith('GNU_STACK ')]
    assert loads and all(int(l[-1],16)>=16384 and (int(l[2],16)-int(l[1],16))%16384==0 and not ('W' in ''.join(l[6:-1]) and 'E' in ''.join(l[6:-1])) for l in loads)
    assert len(stack)==1 and stack[0][6:-1]==['RW']
    assert 'BIND_NOW' in readelf and 'GNU_RELRO' in readelf and 'TEXTREL' not in readelf
    assert not re.search(r'\.debug_|\.symtab|\.strtab',readelf)
    assert re.findall(r'\(SONAME\).*?\[(.*?)\]',readelf)==['libjavet-v8-android.v.6.0.4.so']
    deps=sorted(re.findall(r'\(NEEDED\).*?\[(.*?)\]',readelf))
    assert deps==['libc.so','libdl.so','liblog.so','libm.so'],deps
    assert len(jni)==215 and len(set(jni))==len(jni) and 'JNI_OnLoad' in jni and 'JNI_OnUnload' in jni
    fields={k:int(v,16) for k,v in re.findall(r'\[\s*\d+\]\s+(\.\S+)\s+\w+\s+\w+\s+\w+\s+(\w+)',readelf)}
    sec={k:fields.get(k,0) for k in ['.dynsym','.dynstr','.gnu.hash','.rela.dyn','.rela.plt','.relr.dyn','.rodata','.eh_frame','.text','.plt','.got','.got.plt']}
    compressor=zlib.compressobj(6,zlib.DEFLATED,-15)
    print(json.dumps(dict(path=path,api=api,ndk=ndk,needed=deps,sha256=digest(raw),size=len(raw),deflate6=len(compressor.compress(raw)+compressor.flush()),dynsym=len(dyn),jni=len(jni),jniSha256=manifest,loads=[int(l[-1],16) for l in loads],sections=sec)))
    return jni,dyn
baseline,_=inspect(sys.argv[1])
for p in sys.argv[2:]:
    jni,dyn=inspect(p)
    assert jni==baseline
    if pathlib.Path(p).name != 'control.so':
        assert sorted(dyn)==jni,set(dyn)-set(jni)
