# SPDX-License-Identifier: Apache-2.0
"""Collect unmodified build inputs and license hashes inside the private build root."""
import argparse,hashlib,io,json,os,pathlib,subprocess,tarfile,tomllib,zipfile

Path=pathlib.Path
parser=argparse.ArgumentParser()
parser.add_argument('directory',type=Path)
parser.add_argument('--aar',required=True,type=Path)
args=parser.parse_args()
repo=Path(subprocess.check_output(['git','rev-parse','--show-toplevel'],text=True).strip())
root=args.directory.resolve(strict=True)
root.relative_to((repo/'work').resolve())
provenance=json.loads((repo/'runtime-sdk/android/v8-provenance.json').read_text())
licenses=root/'legal'
licenses.mkdir(exist_ok=True)
record={}
def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def write_bundle():
    """Frame the legal originals without changing any of their bytes."""
    entries = []
    for name, info in sorted(record.items()):
        raw = (licenses / name).read_bytes()
        if len(raw) != info['bytes'] or digest(raw) != info['sha256']:
            raise ValueError('Legal input changed: ' + name)
        header = ('[' + name + ']\nSource ' + info['source'] + '\n').encode('ascii')
        entries.extend((header, raw, b'\n\n'))
    data = b''.join(entries)
    if any(marker in data for marker in (b'/Users/', b'/home/', b'\\Users\\', str(root).encode())):
        raise ValueError('Unexpected absolute host path in legal inputs')
    (root / 'v8-android.NOTICES').write_bytes(data)
    return dict(bytes=len(data),sha256=digest(data),entries=len(record))

def legal_source(path):
    if path.startswith('javet/'):
        return 'pkg:maven/com.caoccao.javet/javet-v8-android@6.0.4?type=aar#META-INF/' + path[6:]
    if path.startswith('temporal/'):
        return 'https://github.com/boa-dev/temporal/blob/c003cc92325e19b26f8ee2f85e4a47d98cbcc781/' + path[9:]
    if path.startswith('crates/'):
        _,key,name = path.split('/')
        package = locked[key]
        return 'pkg:cargo/' + package['name'] + '@' + package['version'] + '#' + name
    if path.startswith('ndk/'):
        return 'https://dl.google.com/android/repository/android-ndk-r30-darwin.zip#android-ndk-r30/' + path[4:]
    if path.startswith('rust/'):
        return 'pkg:generic/rust-std@1.100.0#share/doc/' + path
    for source in origins:
        prefix = source['to']
        if path == prefix:
            return source['url']
        if path.startswith(prefix + '/'):
            return source['url'] + '#' + path[len(prefix)+1:]
    raise ValueError('Missing legal source: ' + path)

origins=sorted(json.loads(Path(__file__).with_name('source-index.json').read_text()),
               key=lambda x:len(x['to']),reverse=True)
if 'Pkg.Revision = 30.0.16248370' not in (Path(os.environ['ANDROID_NDK_HOME'])/'source.properties').read_text():
    raise ValueError('Expected Android NDK r30.')
if subprocess.check_output(['rustc','--version'],text=True).split()[1] != '1.100.0':
    raise ValueError('Expected Rust 1.100.0.')

def include(path,raw,expected=None):
    fingerprint=digest(raw)
    if expected and fingerprint!=expected:
        raise ValueError('Unexpected bytes in '+path)
    dest=(licenses/path).resolve()
    dest.relative_to(licenses)
    dest.parent.mkdir(exist_ok=True,parents=True)
    if dest.exists() and dest.read_bytes()!=raw:
        raise ValueError('Conflicting legal source '+path)
    dest.write_bytes(raw)
    record[path]=dict(bytes=len(raw),sha256=fingerprint,source=legal_source(path))

if digest(args.aar.read_bytes())!=provenance['profiles']['trimmed']['sha256']:
    raise ValueError('Expected the pinned non-i18n Javet AAR.')
with zipfile.ZipFile(args.aar) as aar:
    for name in ('LICENSE','LICENSE.v8','LICENSE.node'):
        include('javet/'+name,aar.read('META-INF/'+name))
    if aar.read('META-INF/LICENSE')!=(root/'src/LICENSE').read_bytes():
        raise ValueError('Javet license differs from source archive')
for notice in provenance['notices']:
    url=notice['url']
    if url.startswith('https://raw.githubusercontent.com/v8/v8/'):
        path=url.split('/'+provenance['v8']['commit']+'/')[1]
    else:
        path=url.split('/chromium/src/')[1].split('/+/')[0]+'/LICENSE'
    include('v8/'+path,(root/'v8'/path).read_bytes(),notice['sha256'])
include('v8/third_party/icu/LICENSE',(root/'v8/third_party/icu/LICENSE').read_bytes(),provenance['icu']['licenseSha256'])
# The archive includes Android cpu_features code, gtest_prod.h friend
# declarations and C++ headers from the Chromium Temporal C API. The
# separately linked Temporal static library has its own crate tree.
for dep in ('cpu_features/src','googletest/src','rust/chromium_crates_io/vendor/temporal_capi-v0_2',
            'dragonbox/src','fast_float/src','fp16/src','highway/src','llvm-libc/src','abseil-cpp','simdutf','zlib'):
    for path in sorted((root/'v8/third_party'/dep).iterdir()):
        if path.is_file() and path.name.upper().startswith(('LICENSE','NOTICE','COPYING')):
            include('v8/third_party/'+dep+'/'+path.name,path.read_bytes())
for name in ('LICENSE-Apache','LICENSE-MIT'):
    include('temporal/'+name,(root/'temporal'/name).read_bytes())
ndk=Path(os.environ['ANDROID_NDK_HOME'])
for name in ('NOTICE','NOTICE.toolchain'):
    include('ndk/'+name,(ndk/name).read_bytes())
sysroot=Path(subprocess.check_output(['rustc','--print','sysroot'],text=True).strip())
include('rust/COPYRIGHT-library.html',(sysroot/'share/doc/rust/COPYRIGHT-library.html').read_bytes())

cargo=Path(os.environ.get('CARGO_HOME',Path.home()/'.cargo'))
tree=subprocess.check_output(['cargo','tree','--offline','--locked','--target','aarch64-linux-android',
    '--package','temporal_capi','--features','compiled_data,zoneinfo64','--edges','normal',
    '--prefix','none','--format','{p}|{l}'],cwd=root/'patched/temporal',text=True)
locked={entry['name']+'-'+entry['version']:entry for entry in tomllib.loads((root/'temporal/Cargo.lock').read_text())['package']}
dependencies={}
for row in tree.splitlines():
    name,version=row.split()[:2]
    key=name+'-'+version.split('|')[0].removeprefix('v')
    if key in dependencies:continue
    dependencies[key]=row.split('|')[-1].replace(' (*)','')
    if key in ('temporal_rs-0.2.3','temporal_capi-0.2.3','timezone_provider-0.2.3'):continue
    archive=next((cargo/'registry/cache').glob('*/'+key+'.crate')).read_bytes()
    if digest(archive)!=locked[key]['checksum']:
        raise ValueError('Cargo input hash mismatch for '+key)
    count=0
    with tarfile.open(fileobj=io.BytesIO(archive),mode='r:gz') as crate:
        for entry in crate:
            p=pathlib.PurePosixPath(entry.name)
            if entry.isfile() and len(p.parts)==2 and p.parts[0]==key and p.name.upper().startswith(('LICENSE','NOTICE','COPYING','UNLICENSE')):
                include('crates/'+entry.name,crate.extractfile(entry).read())
                count+=1
    if count==0:
        raise ValueError('Missing crate notice '+key)
summary={'javet':provenance['javet'],'v8':provenance['v8'],'temporal':'c003cc92325e19b26f8ee2f85e4a47d98cbcc781',
         'temporalNormalDependencyTree':dependencies,'files':record,'bundle':write_bundle()}
subprocess.run(['node','tools/write-repository-text.mjs','--path',(root/'legal.json').relative_to(repo).as_posix()],
    cwd=repo,input=json.dumps(summary,sort_keys=True,indent=2).encode(),check=True)
print(summary['bundle'])
print(len(record),'originals,',len(dependencies),'normal dependency packages.')
