// SPDX-License-Identifier: Apache-2.0
//! Bounded trusted GLES hook catalog and immutable draw-local uniform snapshots.
//! This independently checks the JS wire; it is not shader-language isolation.
use alloc::{borrow::ToOwned, string::String, vec::Vec};
// The shared parser uses only array and str from the standard prelude's
// library. Resolve these paths to core on the allocation-only iOS target.
#[cfg(all(target_os = "ios", panic = "abort", not(test)))]
use core as std;
const HEADER:usize=16; const ENTRY:usize=20; const ROW:usize=72;
const MAX_SOURCES:usize=16; const MAX_VARIANTS:u32=32; const MAX_SOURCE:usize=8192; const MAX_BYTES:usize=65532;
fn word(bytes:&[u8],at:usize)->Option<u32>{Some(u32::from_le_bytes(bytes.get(at..at.checked_add(4)?)?.try_into().ok()?))}
fn ident(token:&str)->bool{let mut c=token.bytes();c.next().is_some_and(|x|x==b'_'||x.is_ascii_alphabetic())&&c.all(|x|x==b'_'||x.is_ascii_alphanumeric())}
fn forbidden(s:&str)->bool{
    matches!(s,"main"|"uniform"|"layout"|"buffer"|"shared"|"attribute"|"varying"|"precision"|"subroutine") ||
    ["gl_","sampler","isampler","usampler","texture","texelFetch","image","iimage","uimage"].iter().any(|prefix|s.starts_with(prefix))
}
fn tokens(source:&str)->Option<Vec<&str>>{
    let b=source.as_bytes();if b.is_empty()||b.len()>MAX_SOURCE||b.iter().any(|&c|!matches!(c,b'\t'|b'\n'|b'\r'|b' '..=b'~')){return None;}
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
fn valid_stage(source:&str,stage:usize)->bool{
    let Some(tokens)=tokens(source)else{return false;};
    let (name,sig):(&str,&[&str])=match stage{
        0=>("customFragment",&["vec4","customFragment","(","vec4","",",","vec3","",",","vec3","",",","vec2","",")","{"]),
        1=>("customNormal",&["vec3","customNormal","(","vec3","",",","vec3","",",","vec2","",")","{"]),
        2=>("customVertex",&["vec3","customVertex","(","vec3","",",","vec3","",",","vec3","",",","vec2","",",","vec4","",")","{"]),
        _=>return false,
    };
    let mut stack=Vec::new();let mut open=None;let mut end=None;let mut discards=Vec::new();
    for (i,&t) in tokens.iter().enumerate(){
        if stack.is_empty()&&matches!(t,"in"|"out"|"inout"){return false;}
        if t=="uCustom"&&!tokens.get(i+1..i+4).is_some_and(|s|s[0]=="["&&matches!(s[1],"0"|"1"|"2"|"3")&&s[2]=="]"){return false;}
        if matches!(t,"customFragment"|"customNormal"|"customVertex"){
            if t!=name||open.is_some()||!stack.is_empty()||i==0{return false;}
            let Some(actual)=tokens.get(i-1..i-1+sig.len())else{return false;};
            if !sig.iter().zip(actual).all(|(&want,&got)|if want.is_empty(){ident(got)}else{want==got}){return false;}
            open=Some(i+sig.len()-2);
        }
        if t=="discard"{discards.push(i);}
        match t{"("|"["|"{"=>stack.push(t),")"|"}"|"]"=>{
            let expected=match t{")"=>"(","}"=>"{",_=>"["};if stack.pop()!=Some(expected){return false;}
            if t=="}"&&stack.is_empty()&&open.is_some_and(|at|i>at)&&end.is_none(){end=Some(i);}
        },_=>{}}
    }
    let (Some(open),Some(end))=(open,end)else{return false;};
    stack.is_empty()&&end>open&&discards.into_iter().all(|i|stage==0&&i>open&&i<end)
}
#[derive(Clone,Debug,PartialEq,Eq)]
pub(crate) struct HookProgram {pub id:u32,pub variants:u32,pub fragment:String,pub normal:String,pub vertex:String}
#[derive(Clone,Debug,PartialEq,Eq)]
pub(crate) struct HookCatalog {pub dialect:u32,pub programs:Vec<HookProgram>}
impl HookCatalog{
    pub fn parse(bytes:&[u8])->Option<Self>{
        if !(HEADER..=MAX_BYTES).contains(&bytes.len())||bytes.get(..4)!=Some(b"HKS1")||word(bytes,8)? as usize!=bytes.len()||word(bytes,12)?>1{return None;}
        let dialect=word(bytes,12)?;
        let count=word(bytes,4)? as usize;if !(1..=MAX_SOURCES).contains(&count){return None;}
        let mut programs:Vec<HookProgram>=Vec::with_capacity(count);let mut variants=0;let mut at=HEADER;
        for index in 1..=count{
            let id=word(bytes,at)?;let mask=word(bytes,at+4)?;let lengths=[word(bytes,at+8)? as usize,word(bytes,at+12)? as usize,word(bytes,at+16)? as usize];at=at.checked_add(ENTRY)?;
            if id as usize!=index||!(1..=15).contains(&mask)||lengths.iter().all(|&n|n==0)||lengths.iter().any(|&n|n>MAX_SOURCE){return None;}
            variants+=mask.count_ones();if variants>MAX_VARIANTS{return None;}
            let mut stages:[String;3]=std::array::from_fn(|_|String::new());
            for (i,&length) in lengths.iter().enumerate(){
                let end=at.checked_add(length)?;let next=at.checked_add(length.checked_add(3)?&!3)?;
                let source=std::str::from_utf8(bytes.get(at..end)?).ok()?;
                if (length!=0&&!(if dialect==0{valid_stage(source,i)}else{crate::world_metal_source::valid_stage(source,i)}))||bytes.get(end..next)?.iter().any(|&c|c!=0){return None;}
                stages[i]=source.to_owned();at=next;
            }
            let [fragment,normal,vertex]=stages;
            if programs.iter().any(|p|p.fragment==fragment&&p.normal==normal&&p.vertex==vertex){return None;}
            programs.push(HookProgram{id,variants:mask,fragment,normal,vertex});
        }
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
 fn catalog()->Vec<u8>{let mut b=b"HKS1".to_vec();for n in [1u32,0,0,1,5,FRAG.len()as u32,NORMAL.len()as u32,VERTEX.len()as u32]{b.extend(n.to_le_bytes());}for s in [FRAG,NORMAL,VERTEX]{b.extend(s.bytes());b.resize((b.len()+3)&!3,0);}let len=b.len()as u32;b[8..12].copy_from_slice(&len.to_le_bytes());b}
 #[test]fn trusted_hook_catalog_parser_keeps_exact_stages_and_refuses_invalid_symbols(){
    let b=catalog();let c=HookCatalog::parse(&b).unwrap();let p=c.program(1).unwrap();assert_eq!((&p.fragment[..],&p.normal[..],&p.vertex[..],p.variants),(FRAG,NORMAL,VERTEX,5));
    assert!(!valid_stage(&FRAG.replace("return f","discard;return f"),0));assert!(!valid_stage(&NORMAL.replace("return n","discard;return n"),1));
    assert!(!valid_stage(&VERTEX.replace("uCustom[2]","uCustom[4]"),2));assert!(!valid_stage(&FRAG.replace("return c","return texture(foreign,uv)*c"),0));
    let mut draws=vec![0;88];draws[..4].copy_from_slice(b"HKD1");draws[4..8].copy_from_slice(&1u32.to_le_bytes());draws[8..12].copy_from_slice(&1u32.to_le_bytes());draws[20..24].copy_from_slice(&1u32.to_le_bytes());
    assert!(parse_draws(&draws,1,|_|true,false,Some(&c)).is_some());assert!(parse_draws(&draws,1,|_|true,true,Some(&c)).is_none());
    draws[24..28].copy_from_slice(&f32::NAN.to_bits().to_le_bytes());assert!(parse_draws(&draws,1,|_|false,false,Some(&c)).is_none());
 }
}
