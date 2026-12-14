// SPDX-License-Identifier: Apache-2.0
//! Bounded trusted GLES hook catalog and immutable draw-local uniform snapshots.
//! This independently checks the JS wire; it is not shader-language isolation.
use alloc::{borrow::ToOwned, string::String, vec::Vec};
// The shared parser uses only array and str from the standard prelude's
// library. Resolve these paths to core on the allocation-only iOS target.
#[cfg(all(target_os = "ios", panic = "abort", not(test)))]
use core as std;
const HEADER:usize=16; const ENTRY:usize=20; const ROW:usize=72;
const MAX_PLAIN:usize=16; const MAX_SOURCES:usize=28; const MAX_EXPANDED:usize=96*1024; const MAX_VARIANTS:u32=32; const MAX_SOURCE:usize=8192; const MAX_SURFACE:usize=16384; const MAX_BYTES:usize=65532;
fn word(bytes:&[u8],at:usize)->Option<u32>{Some(u32::from_le_bytes(bytes.get(at..at.checked_add(4)?)?.try_into().ok()?))}
fn ident(token:&str)->bool{let mut c=token.bytes();c.next().is_some_and(|x|x==b'_'||x.is_ascii_alphabetic())&&c.all(|x|x==b'_'||x.is_ascii_alphanumeric())}
fn forbidden(s:&str)->bool{
    matches!(s,"main"|"uniform"|"layout"|"buffer"|"shared"|"attribute"|"varying"|"precision"|"subroutine") ||
    ["gl_","sampler","isampler","usampler","texture","texelFetch","image","iimage","uimage"].iter().any(|prefix|s.starts_with(prefix))
}
fn tokens(source:&str)->Option<Vec<&str>>{
    let b=source.as_bytes();if b.is_empty()||b.len()>MAX_SURFACE||b.iter().any(|&c|!matches!(c,b'\t'|b'\n'|b'\r'|b' '..=b'~')){return None;}
    let mut out=Vec::new();let mut i=0;
    while i<b.len(){
        let c=b[i];if c.is_ascii_whitespace(){i+=1;continue;}
        if b.get(i..i+2)==Some(b"//"){i+=2;while i<b.len()&&!matches!(b[i],b'\r'|b'\n'){i+=1;}continue;}
        if b.get(i..i+2)==Some(b"/*"){i+=2;while i+1<b.len()&&b.get(i..i+2)!=Some(b"*/"){i+=1;}if i+1>=b.len(){return None;}i+=2;continue;}
        if c==b'#'||b.get(i..i+2)==Some(b"*/"){return None;}
        let at=i;i+=1;if c==b'_'||c.is_ascii_alphabetic(){while i<b.len()&&(b[i]==b'_'||b[i].is_ascii_alphanumeric()){i+=1;}}
        let t=&source[at..i];if forbidden(t){return None;}out.push(t);
    }Some(out)
}
// Return the validated entry so the GLES compiler never has to guess from comments.
fn stage_entry(source:&str,stage:usize)->Option<&'static str>{
    let tokens=tokens(source)?;
    let surface=stage==0&&tokens.windows(2).any(|pair|pair==["customSurface","("]);
    if !surface&&source.len()>MAX_SOURCE{return None;}
    let (name,sig):(&str,&[&str])=match stage{
        0 if surface=>("customSurface",&["vec4","customSurface","(","vec4","",",","vec3","",",","vec3","",",","vec2","",",","vec4","",",","vec3","",")","{"]),
        0=>("customFragment",&["vec4","customFragment","(","vec4","",",","vec3","",",","vec3","",",","vec2","",")","{"]),
        1=>("customNormal",&["vec3","customNormal","(","vec3","",",","vec3","",",","vec2","",")","{"]),
        2=>("customVertex",&["vec3","customVertex","(","vec3","",",","vec3","",",","vec3","",",","vec2","",",","vec4","",")","{"]),
        _=>return None,
    };
    let mut stack=Vec::new();let mut open=None;let mut end=None;let mut discards=Vec::new();
    for (i,&t) in tokens.iter().enumerate(){
        if stack.is_empty()&&matches!(t,"in"|"out"|"inout"){return None;}
        if t=="uCustom"&&!tokens.get(i+1..i+4).is_some_and(|s|s[0]=="["&&matches!(s[1],"0"|"1"|"2"|"3")&&s[2]=="]"){return None;}
        if matches!(t,"customFragment"|"customNormal"|"customVertex")||
           (t=="customSurface"&&tokens.get(i+1)==Some(&"(")){
            if t!=name||open.is_some()||!stack.is_empty()||i==0{return None;}
            let actual=tokens.get(i-1..i-1+sig.len())?;
            if !sig.iter().zip(actual).all(|(&want,&got)|if want.is_empty(){ident(got)}else{want==got}){return None;}
            open=Some(i+sig.len()-2);
        }
        if t=="discard"{discards.push(i);}
        match t{"("|"["|"{"=>stack.push(t),")"|"}"|"]"=>{
            let expected=match t{")"=>"(","}"=>"{",_=>"["};if stack.pop()!=Some(expected){return None;}
            if t=="}"&&stack.is_empty()&&open.is_some_and(|at|i>at)&&end.is_none(){end=Some(i);}
        },_=>{}}
    }
    let (Some(open),Some(end))=(open,end)else{return None;};
    (stack.is_empty()&&end>open&&discards.into_iter().all(|i|stage==0&&i>open&&i<end)).then_some(name)
}
// LZH1 replaces the row payload, never the HKS1 header. Expand a single
// bounded block before normal row, source and variant admission. A match
// may overlap its own output, but can never refer to a future byte.
fn unpack(bytes:&[u8],count:usize)->Option<Vec<u8>>{
    if bytes.get(16..20)?!=b"LZH1"{return None;}
    let expected=word(bytes,20)? as usize;
    if !(count*ENTRY..=MAX_EXPANDED).contains(&expected)||expected%4!=0{return None;}
    let end=28usize.checked_add(word(bytes,24)? as usize)?;
    if end.checked_add(3)?&!3!=bytes.len()||bytes.get(end..)?.iter().any(|&b|b!=0){return None;}
    let src=bytes.get(28..end)?;
    let mut output=Vec::with_capacity(expected);
    let mut at=0;
    while at<src.len(){
        let tag=src[at] as usize;at+=1;
        if tag<128{
            let n=tag+1;
            if output.len()+n>expected{return None;}
            output.extend_from_slice(src.get(at..at+n)?);at+=n;
        }else{
            let n=(tag&127)+4;
            let distance=u16::from_le_bytes(src.get(at..at+2)?.try_into().ok()?)as usize;at+=2;
            if distance==0||distance>output.len()||output.len()+n>expected{return None;}
            for _ in 0..n{output.push(output[output.len()-distance]);}
        }
    }
    (output.len()==expected).then_some(output)
}
#[derive(Clone,Debug,PartialEq,Eq)]
pub(crate) struct HookProgram {pub id:u32,pub variants:u32,pub surface:bool,pub fragment:String,pub normal:String,pub vertex:String}
#[derive(Clone,Debug,PartialEq,Eq)]
pub(crate) struct HookCatalog {pub dialect:u32,pub programs:Vec<HookProgram>}
impl HookCatalog{
    pub fn parse(bytes:&[u8])->Option<Self>{
        if !(HEADER..=MAX_BYTES).contains(&bytes.len())||bytes.get(..4)!=Some(b"HKS1")||word(bytes,8)? as usize!=bytes.len()||word(bytes,12)?>1{return None;}
        let dialect=word(bytes,12)?;
        let count=word(bytes,4)? as usize;if !(1..=MAX_SOURCES).contains(&count){return None;}
        let expanded;
        let bytes=if count>MAX_PLAIN{
            expanded=unpack(bytes,count)?;
            expanded.as_slice()
        }else{&bytes[HEADER..]};
        let mut programs:Vec<HookProgram>=Vec::with_capacity(count);let mut variants=0;let mut at=0;
        for index in 1..=count{
            let id=word(bytes,at)?;let mask=word(bytes,at+4)?;let lengths=[word(bytes,at+8)? as usize,word(bytes,at+12)? as usize,word(bytes,at+16)? as usize];at=at.checked_add(ENTRY)?;
            if id as usize!=index||!(1..=15).contains(&mask)||lengths.iter().all(|&n|n==0)||lengths[0]>MAX_SURFACE||lengths[1..].iter().any(|&n|n>MAX_SOURCE){return None;}
            variants+=mask.count_ones();if variants>MAX_VARIANTS{return None;}
            let mut surface=false;
            let mut stages:[String;3]=std::array::from_fn(|_|String::new());
            for (i,&length) in lengths.iter().enumerate(){
                let end=at.checked_add(length)?;let next=at.checked_add(length.checked_add(3)?&!3)?;
                let source=std::str::from_utf8(bytes.get(at..end)?).ok()?;
                if bytes.get(end..next)?.iter().any(|&c|c!=0){return None;}
                if length!=0{
                    surface|=if dialect==0{stage_entry(source,i)?=="customSurface"}
                        else{crate::world_metal_source::valid_stage_and_surface(source,i)?};
                }
                stages[i]=source.to_owned();at=next;
            }
            let [fragment,normal,vertex]=stages;
            if programs.iter().any(|p|p.fragment==fragment&&p.normal==normal&&p.vertex==vertex){return None;}
            programs.push(HookProgram{id,variants:mask,surface,fragment,normal,vertex});
        }
        if count>MAX_PLAIN&&!programs.iter().any(|p|p.surface){return None;}
        (at==bytes.len()).then_some(Self{dialect,programs})
    }
    pub fn program(&self,id:u32)->Option<&HookProgram>{self.programs.get(id.checked_sub(1)? as usize)}
}
#[derive(Clone,Debug)]
pub(crate) struct HookDraw {pub draw:usize,pub id:u32,pub variant:usize,pub uniforms:[f32;16]}
/// Validate order and finite snapshots once; each variant is derived from the decoded draw, not trusted row flags.
pub(crate) fn parse_draws(bytes:&[u8],count:usize,instance:impl Fn(usize)->bool,lit:bool,catalog:Option<&HookCatalog>)->Option<Vec<HookDraw>>{
    if bytes.len()<HEADER||bytes.len()>MAX_BYTES||bytes.get(..4)!=Some(b"HKD1")||word(bytes,4)? as usize!=count||word(bytes,12)?!=0{return None;}
    let n=word(bytes,8)? as usize;if n>count||bytes.len()!=HEADER.checked_add(n.checked_mul(ROW)?)?{return None;}
    let mut out:Vec<HookDraw>=Vec::with_capacity(n);
    for row in bytes[HEADER..].chunks_exact(ROW){
        let draw=word(row,0)? as usize;let id=word(row,4)?;
        if draw>=count||id==0||out.last().is_some_and(|d|d.draw>=draw){return None;}
        let variant=usize::from(lit)+2*usize::from(instance(draw));
        if catalog.is_some_and(|c|c.program(id).is_none_or(|p|p.variants&(1<<variant)==0)){return None;}
        let mut uniforms=[0.;16];for (i,u) in uniforms.iter_mut().enumerate(){*u=f32::from_bits(word(row,8+4*i)?);if !u.is_finite(){return None;}}
        out.push(HookDraw{draw,id,variant,uniforms});
    }Some(out)
}
#[cfg(test)]
mod tests{
 use super::*;
 const FRAG:&str="float helper(float f){return f;} vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){if(uv.x<0.2)discard; return c*helper(uCustom[0].x);}";
 const NORMAL:&str="vec3 customNormal(vec3 n,vec3 p,vec2 uv){return n+vec3(helper(uCustom[1].x));}";
 const VERTEX:&str="vec3 customVertex(vec3 p,vec3 q,vec3 n,vec2 uv,vec4 c){return p+vec3(uCustom[2].x);}";
 fn valid_stage(source:&str,stage:usize)->bool{stage_entry(source,stage).is_some()}
 fn catalog()->Vec<u8>{catalog_with(FRAG)}
 fn catalog_with(fragment:&str)->Vec<u8>{let mut b=b"HKS1".to_vec();for n in [1u32,0,0,1,5,fragment.len()as u32,NORMAL.len()as u32,VERTEX.len()as u32]{b.extend(n.to_le_bytes());}for s in [fragment,NORMAL,VERTEX]{b.extend(s.bytes());b.resize((b.len()+3)&!3,0);}let len=b.len()as u32;b[8..12].copy_from_slice(&len.to_le_bytes());b}
 #[test]fn surface_fragment_uses_the_existing_slot_and_a_separate_limit(){
    let fragment="/* customFragment */ vec4 customSurface(vec4 c,vec3 p,vec3 n,vec2 uv,vec4 raw,vec3 camera){if(uv.x<.1)discard;return c*raw+vec4(camera-p,0.)*uCustom[3].x;}";
    let source=format!("{fragment:16384}");
    let accepted=HookCatalog::parse(&catalog_with(&source)).expect("surface declaration");
    let p=accepted.program(1).unwrap();
    assert_eq!(p.fragment,source);assert!(p.surface);
    let old=format!("// customSurface\n{FRAG}");
    assert!(!HookCatalog::parse(&catalog_with(&old)).unwrap().program(1).unwrap().surface);
    let local=FRAG.replacen("{","{float customSurface=1.;",1);
    assert_eq!(stage_entry(&local,0),Some("customFragment"));
    assert!(!valid_stage(&format!("{local:8193}"),0));
    for bad in [source+" ",format!("{old:8193}"),format!("{fragment}{FRAG}"),
        fragment.replace("vec4 raw","vec3 raw"),fragment.replace("[3]","[4]"),fragment.replace("raw+","texture(other,uv)+")]{
        assert!(HookCatalog::parse(&catalog_with(&bad)).is_none());
    }
    assert!(!valid_stage(fragment,1));
    assert!(!valid_stage(&format!("{VERTEX:8193}"),2));
 }
 // Encode a hand-authored stream independently of the JS compressor. Each row
 // reuses the first shader and changes a two-digit comment to keep identities unique.
 fn packed(source:&str,mask:u32)->Vec<u8>{
    let mut stream=Vec::new();
    let size=source.len()+4;
    let stride=20+((size+3)&!3);
    for id in 1u32..=17{
        stream.push(19);
        for n in [id,mask,size as u32,0,0]{stream.extend(n.to_le_bytes());}
        if id==1{stream.push((source.len()-1)as u8);stream.extend(source.bytes());}
        else{stream.push(128+(source.len()-4)as u8);stream.extend((stride as u16).to_le_bytes());}
        stream.push((stride-20-source.len()-1)as u8);stream.extend(format!("//{id:02}").bytes());
        stream.resize(stream.len()+stride-20-size,0);
    }
    let mut data=b"HKS1".to_vec();
    for n in [17u32,0,0,0x31485a4c,(17*stride)as u32,stream.len()as u32]{data.extend(n.to_le_bytes());}
    data.extend(stream);data.resize((data.len()+3)&!3,0);
    let len=data.len()as u32;data[8..12].copy_from_slice(&len.to_le_bytes());data
 }
 #[test]fn packed_catalog_rechecks_references_limits_and_every_expanded_stage(){
    let source="vec4 customSurface(vec4 c,vec3 p,vec3 n,vec2 uv,vec4 raw,vec3 camera){return c*raw+vec4(camera,0.);}";
    let bytes=packed(source,1);
    let parsed=HookCatalog::parse(&bytes).expect("packed surface catalog");
    assert_eq!(parsed.programs.len(),17);
    for p in parsed.programs{assert_eq!(p.fragment,format!("{source}//{:02}",p.id));}
    for (offset,value) in [(4,16u32),(4,29),(16,1),(20,96*1024+4),(20,20*17),(24,0),(24,u32::MAX)]{
        let mut invalid=bytes.clone();invalid[offset..offset+4].copy_from_slice(&value.to_le_bytes());
        assert!(HookCatalog::parse(&invalid).is_none());
    }
    let mut bad=bytes.clone();bad[28]=128;
    assert!(HookCatalog::parse(&bad).is_none());
    let mut bad=bytes.clone();bad[28..31].copy_from_slice(&[128,0,0]);
    assert!(HookCatalog::parse(&bad).is_none());
    let end=28+word(&bytes,24).unwrap()as usize;
    assert!(end<bytes.len());
    let mut bad=bytes;bad[end]=1;assert!(HookCatalog::parse(&bad).is_none());
    assert!(HookCatalog::parse(&packed(source,3)).is_none());
    assert!(HookCatalog::parse(&packed(&source.replace("vec4 raw","vec3 raw"),1)).is_none());
    assert!(HookCatalog::parse(&packed("/* customSurface */ vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){return c;}",1)).is_none());
 }
 #[test]fn trusted_hook_catalog_parser_keeps_exact_stages_and_refuses_invalid_symbols(){
    let b=catalog();let c=HookCatalog::parse(&b).unwrap();let p=c.program(1).unwrap();assert_eq!((&p.fragment[..],&p.normal[..],&p.vertex[..],p.variants),(FRAG,NORMAL,VERTEX,5));
    assert!(!valid_stage(&FRAG.replace("return f","discard;return f"),0));assert!(!valid_stage(&NORMAL.replace("return n","discard;return n"),1));
    assert!(!valid_stage(&VERTEX.replace("uCustom[2]","uCustom[4]"),2));assert!(!valid_stage(&FRAG.replace("return c","return texture(foreign,uv)*c"),0));
    let mut draws=vec![0;88];draws[..4].copy_from_slice(b"HKD1");draws[4..8].copy_from_slice(&1u32.to_le_bytes());draws[8..12].copy_from_slice(&1u32.to_le_bytes());draws[20..24].copy_from_slice(&1u32.to_le_bytes());
    assert!(parse_draws(&draws,1,|_|true,false,Some(&c)).is_some());assert!(parse_draws(&draws,1,|_|true,true,Some(&c)).is_none());
    draws[24..28].copy_from_slice(&f32::NAN.to_bits().to_le_bytes());assert!(parse_draws(&draws,1,|_|false,false,Some(&c)).is_none());
 }
}
