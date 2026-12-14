// SPDX-License-Identifier: Apache-2.0
//! Validate the trusted authored MSL stage and its explicitly provided resources.
//! Metal still compiles the source; this is structural admission, not isolation.
use alloc::vec::Vec;
fn identifier(s:&str)->bool{let mut b=s.bytes();b.next().is_some_and(|v|v==b'_'||v.is_ascii_alphabetic())&&b.all(|v|v==b'_'||v.is_ascii_alphanumeric())}
fn tokens(source:&str)->Option<Vec<&str>>{
    let b=source.as_bytes();if b.is_empty()||b.len()>16384||b.iter().any(|&c|!matches!(c,b'\t'|b'\n'|b'\r'|b' '..=b'~')){return None;}
    let mut out=Vec::new();let mut i=0;
    while i<b.len(){let c=b[i];if c.is_ascii_whitespace(){i+=1;continue;}
        if b.get(i..i+2)==Some(b"//"){i+=2;while i<b.len()&&!matches!(b[i],b'\r'|b'\n'){i+=1;}continue;}
        if b.get(i..i+2)==Some(b"/*"){i+=2;while i+1<b.len()&&b.get(i..i+2)!=Some(b"*/"){i+=1;}if i+1>=b.len(){return None;}i+=2;continue;}
        if c==b'#'||b.get(i..i+2)==Some(b"*/"){return None;}
        let at=i;i+=1;if c==b'_'||c.is_ascii_alphabetic(){while i<b.len()&&(b[i]==b'_'||b[i].is_ascii_alphanumeric()){i+=1;}}
        out.push(&source[at..i]);
    }
    if out.windows(2).any(|v|v==["[","["]){return None;}Some(out)
}
fn resource(s:&str)->bool{
    matches!(s,"main"|"vertex"|"fragment"|"kernel"|"device"|"threadgroup"|"threadgroup_imageblock"|"ray_data"|"object_data"|"sampler"|"buffer"|"argument_buffer")||
        s.starts_with("texture")||s.starts_with("atomic")||s.strip_prefix("depth").is_some_and(|v|v.as_bytes().first().is_some_and(u8::is_ascii_digit))
}
/// Material stages 0 fragment, 1 normal, 2 vertex; independent post stage 3.
pub(crate) fn valid_stage(source:&str,stage:usize)->bool{
    valid_stage_and_surface(source,stage).is_some()
}
/// Return the admitted surface flag to the catalog parser without lexing twice.
pub(crate) fn valid_stage_and_surface(source:&str,stage:usize)->Option<bool>{
    let tokens=tokens(source)?;
    let surface = stage == 0 && tokens.windows(2).any(|pair|pair==["customSurface","("]);
    if !surface && source.len() > 8192 { return None; }
    let (name,sig):(&str,&[&str])=match stage{
        0 if surface=>("customSurface",&["float4","customSurface","(","float4","",",","float3","",",","float3","",",","float2","",",","float4","",",","float3","",",","constant","float4","*","parameters",")","{"]),
        0=>("customFragment",&["float4","customFragment","(","float4","",",","float3","",",","float3","",",","float2","",",","constant","float4","*","parameters",")","{"]),
        1=>("customNormal",&["float3","customNormal","(","float3","",",","float3","",",","float2","",",","constant","float4","*","parameters",")","{"]),
        2=>("customVertex",&["float3","customVertex","(","float3","",",","float3","",",","float3","",",","float2","",",","float4","",",","constant","float4","*","parameters",")","{"]),
        3=>("customPost",&["float3","customPost","(","float3","",",","float2","",",","constant","float4","*","parameters",",","texture2d","<","float",">","scene",",","depth2d","<","float",">","depth",",","constant","float4x4","&","inverseProjection",")","{"]),
        _=>return None,
    };
    let mut found=tokens.iter().enumerate().filter_map(|(i,t)|(*t==name).then_some(i));
    let index=found.next()?;if index<1||found.next().is_some(){return None;}
    let begin=index-1;let open=begin+sig.len()-1;
    let actual=tokens.get(begin..open+1)?;
    if !sig.iter().zip(actual).all(|(&want,&got)|if want.is_empty(){identifier(got)}else{want==got}){return None;}
    let mut stack=Vec::new();let mut end=None;let mut discard=Vec::new();
    for(i,&t)in tokens.iter().enumerate(){
        let signature=i>=begin&&i<open;
        if i!=index&&(matches!(t,"customFragment"|"customNormal"|"customVertex"|"customPost")||
            (t=="customSurface"&&tokens.get(i+1)==Some(&"("))){return None;}
        if i==index&&!stack.is_empty(){return None;}
        if !signature&&(resource(t)||t=="constant"){return None;}
        if !signature&&t=="parameters"&&!tokens.get(i+1..i+4).is_some_and(|s|s[0]=="["&&matches!(s[1],"0"|"1"|"2"|"3")&&s[2]=="]"){return None;}
        if t=="discard_fragment"{discard.push(i);}
        if !signature&&stage==3&&matches!(t,"sample"|"read"|"get_width"|"get_height"|"write"){return None;}
        match t{"("|"["|"{"=>stack.push(t),")"|"}"|"]"=>{
            let expected=match t{")"=>"(","}"=>"{",_=>"["};if stack.pop()!=Some(expected){return None;}
            if t=="}"&&stack.is_empty()&&i>open&&end.is_none(){end=Some(i);}
        },_=>{}}
    }
    let close=end?;
    (stack.is_empty()&&close>open&&discard.into_iter().all(|i|stage==0&&i>open&&i<close)).then_some(surface)
}

#[cfg(test)]
mod tests{
 use super::*;
 #[test]
 fn surface_has_a_single_extended_fragment_signature_and_budget() {
     let surface = "/* customFragment */ float4 customSurface(float4 c,float3 p,float3 n,float2 uv,float4 tint,float3 eye,constant float4* parameters){if(tint.a<0.5f)discard_fragment();return float4(tint.rgb+eye*parameters[3].x,c.a);}";
     let legacy = "// customSurface\nfloat4 customFragment(float4 c,float3 p,float3 n,float2 uv,constant float4* parameters){return c;}";
     assert_eq!(valid_stage_and_surface(&format!("{surface:<16384}"), 0), Some(true));
     assert!(!valid_stage(&format!("{surface:<16385}"), 0));
     assert_eq!(valid_stage_and_surface(&format!("{legacy:<8192}"), 0), Some(false));
     assert!(!valid_stage(&format!("{legacy:<8193}"), 0));
     let local=legacy.replace("return c;","float customSurface=1.0f;return c*customSurface;");
     assert_eq!(valid_stage_and_surface(&local,0),Some(false));
     assert!(!valid_stage(&format!("{local:8193}"),0));
     for stage in 1..=3 { assert!(!valid_stage(surface, stage)); }
     for invalid in [
         format!("{surface}{legacy}"), format!("{surface}{surface}"),
         surface.replace("float4 tint", "float3 tint"), surface.replace("float3 eye", "float4 eye"),
         surface.replace("[3]", "[4]"), surface.replace("[3]", "[i]"),
         surface.replace("return float4", "texture2d<float> other;return float4"),
     ] { assert!(!valid_stage(&invalid, 0)); }
 }
 #[test]fn authored_stage_has_exact_host_arguments(){
   let f="float4 customFragment(float4 color,float3 position,float3 normal,float2 uv,constant float4* parameters){if(uv.x<.25f)discard_fragment();return float4(parameters[0].rgb,color.a);}";
   assert!(valid_stage(f,0));assert!(!valid_stage(&f.replace("[0]","[8]"),0));
   assert!(!valid_stage(&format!("fragment {f}"),0));assert!(!valid_stage(&f.replace("return float4","texture2d<float> illegal;return float4"),0));
   let p="float3 customPost(float3 color,float2 uv,constant float4* parameters,texture2d<float> scene,depth2d<float> depth,constant float4x4& inverseProjection){return color+sceneColor(scene,uv)*parameters[0].x+float3(sceneDepth(depth,uv,inverseProjection));}";
   assert!(valid_stage(p,3));assert!(!valid_stage(&p.replace("return color","discard_fragment();return color"),3));
 }
}
