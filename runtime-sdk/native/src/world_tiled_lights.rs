// SPDX-License-Identifier: Apache-2.0
//! Per-view overflow point lights. The wire carries only finite light rows;
//! each native backend builds the same bounded tile table for its actual viewport.
use alloc::vec::Vec;
#[cfg(all(target_os = "ios", panic = "abort", not(test)))]
use crate::ios_runtime::Float64;
use super::{floats,word};
pub(crate) const TABLE_WIDTH:usize=512;
pub(crate) const TABLE_ROWS:usize=17;
pub(crate) const TABLE_FLOATS:usize=TABLE_WIDTH*TABLE_ROWS*4;
const MAX_LIGHTS:usize=256;
const MAX_TILES:usize=4096;
const MAX_PER_TILE:usize=32;
const MAX_INDICES:usize=16384;
const HEAD_BASE:usize=MAX_LIGHTS*2;
const INDEX_BASE:usize=HEAD_BASE+MAX_TILES;

pub(crate) type Point=[f32;7];
#[derive(Debug)]
pub(crate) struct TiledLights {
    pub main:Vec<Point>,
    pub mirror:Option<(Vec<Point>,Vec<Point>)>,
}
impl TiledLights {
    pub fn parse(bytes:&[u8],direct:&[Point],reflection:bool)->Option<Self> {
        if bytes.len()<20 || &bytes[..4]!=b"TIL1" {return None;}
        let [main,flags,mirror_direct,mirror_tiled]=core::array::from_fn(|i|word(bytes,4+i*4)as usize);
        if flags>1 || (flags==1)!=reflection || main>MAX_LIGHTS || mirror_tiled>MAX_LIGHTS || mirror_direct>8 ||
            (flags==0 && (mirror_direct!=0 || mirror_tiled!=0)) || (main!=0 && direct.len()!=8) ||
            (mirror_tiled!=0 && mirror_direct!=8) || bytes.len()!=20+28*(main+mirror_direct+mirror_tiled) {return None;}
        let rows=|start:usize,count:usize,ranged:bool|->Option<Vec<Point>> {
            (start..start+count).map(|i|{
                let p=floats::<7>(bytes,20+28*i)?;
                if p[3..].iter().any(|x|*x<0.) || (ranged && p[3]<=0.) {return None;}
                Some(p)
            }).collect()
        };
        let main_rows=rows(0,main,true)?;
        let mirror=if flags==1 {Some((rows(main,mirror_direct,false)?,rows(main+mirror_direct,mirror_tiled,true)?))} else {None};
        if main==0 && mirror.as_ref().is_none_or(|(base,extra)|base==direct && extra.is_empty()) {return None;}
        Some(Self {main:main_rows,mirror})
    }
    pub fn for_view<'a>(&'a self,main_direct:&'a [Point],mirror:bool)->(&'a [Point],&'a [Point]) {
        if mirror {if let Some((direct,extra))=&self.mirror{return (direct,extra);}}
        (main_direct,&self.main)
    }
}

#[derive(Default)]
pub(crate) struct TileGrid {pub grid:[u32;4],pub data:Vec<f32>}
#[derive(PartialEq)]
struct Key {points:Vec<Point>,projection:[f32;16],size:[u32;2],y_down:bool}
#[derive(Default)]
pub(crate) struct TiledCache {
    key:Option<Key>,
    pub table:TileGrid,
    pub revision:u64,
    counts:Vec<u8>,rows:Vec<u16>,
}
impl TiledCache {
    /// Preserve buffers when the selected lights and physical projection have not changed.
    pub fn prepare(&mut self,points:&[Point],projection:&[f32;16],size:[u32;2],y_down:bool)->bool {
        if points.is_empty() {
            if self.key.take().is_none(){return false;}
            self.table.grid=[0;4];self.table.data.clear();self.revision=self.revision.wrapping_add(1);return true;
        }
        if self.key.as_ref().is_some_and(|k|k.points==points && k.projection==*projection && k.size==size && k.y_down==y_down){return false;}
        self.key=Some(Key {points:points.to_vec(),projection:*projection,size,y_down});
        self.revision=self.revision.wrapping_add(1);
        let [width,height]=size.map(|n|n as usize);
        if width==0||height==0 {self.table.grid=[0;4];self.table.data.clear();return true;}
        let mut tile=32;
        while width.div_ceil(tile)*height.div_ceil(tile)>MAX_TILES{tile*=2;}
        let [nx,ny]=[width.div_ceil(tile),height.div_ceil(tile)];let count=nx*ny;
        self.counts.resize(count,0);self.counts.fill(0);
        self.rows.resize(count*MAX_PER_TILE,0);
        self.table.grid=[nx as u32,ny as u32,tile as u32,points.len() as u32];
        self.table.data.resize(TABLE_FLOATS,0.);self.table.data.fill(0.);
        let m=projection.map(f64::from);
        for (i,point) in points.iter().enumerate(){
            self.table.data[i*8..i*8+7].copy_from_slice(point);
            let [x,y,z,r,_,_,_]=point.map(f64::from);
            let mut bounds=[f64::INFINITY,f64::INFINITY,f64::NEG_INFINITY,f64::NEG_INFINITY];
            let mut behind=false;let mut in_front=false;
            // Clip a conservative range cube. If it straddles the near eye plane,
            // use the whole screen instead of discarding affected fragments.
            for corner in 0..8 {
                let [cx,cy,cz]=[x+if corner&1!=0{r}else{-r},y+if corner&2!=0{r}else{-r},z+if corner&4!=0{r}else{-r}];
                let w=m[3]*cx+m[7]*cy+m[11]*cz+m[15];
                if w<=1e-6{behind=true;continue;}
                in_front=true;
                let px=(m[0]*cx+m[4]*cy+m[8]*cz+m[12])/w;
                let py=(m[1]*cx+m[5]*cy+m[9]*cz+m[13])/w;
                bounds=[bounds[0].min(px),bounds[1].min(py),bounds[2].max(px),bounds[3].max(py)];
            }
            if !in_front{continue;}
            if behind{bounds=[-1.,-1.,1.,1.];}
            let [min_x,min_y,max_x,max_y]=bounds;
            if max_x< -1. || min_x>1. || max_y< -1. || min_y>1. {continue;}
            let x_at=|p:f64|(((p+1.)*0.5*width as f64)/(tile as f64)).floor() as usize;
            let left=x_at(min_x.max(-1.));let right=x_at(max_x.min(1.)).min(nx-1);
            // Select origin before rounding partial edge tiles, never flip an already quantized row.
            let (lo,hi)=(min_y.max(-1.),max_y.min(1.));
            let (first,last)=if y_down{(1.-hi,1.-lo)}else{(1.+lo,1.+hi)};
            let y_at=|p:f64|((p*0.5*height as f64)/(tile as f64)).floor() as usize;
            let first_row=y_at(first);let last_row=y_at(last).min(ny-1);
            for row in first_row..=last_row{for col in left..=right{
                let cell=row*nx+col;let n=self.counts[cell] as usize;
                if n<MAX_PER_TILE {self.rows[cell*MAX_PER_TILE+n]=i as u16;self.counts[cell]+=1;}
            }}
        }
        let mut used=0;
        for i in 0..count {
            let take=(self.counts[i] as usize).min(MAX_INDICES-used);
            let head=(HEAD_BASE+i)*4;self.table.data[head]=used as f32;self.table.data[head+1]=take as f32;
            for n in 0..take{self.table.data[INDEX_BASE*4+used+n]=self.rows[i*MAX_PER_TILE+n]as f32;}
            used+=take;
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const ID:[f32;16]=[1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,1.];
    fn head(cache:&TiledCache,index:usize)->[f32;2]{cache.table.data[(HEAD_BASE+index)*4..(HEAD_BASE+index)*4+2].try_into().unwrap()}
    #[test]
    fn rows_and_origins_are_bounded_without_mirroring_partial_tiles(){
        let mut c=TiledCache::default();let light=[[0.,0.5,0.,0.1,1.,1.,1.]];
        assert!(c.prepare(&light,&ID,[96,65],false));assert_eq!(c.table.grid,[3,3,32,1]);
        assert_eq!(head(&c,4)[1],1.);assert_eq!(head(&c,1)[1],0.);
        let rev=c.revision;assert!(!c.prepare(&light,&ID,[96,65],false));assert_eq!(c.revision,rev);
        assert!(c.prepare(&light,&ID,[96,65],true));assert_eq!(head(&c,1)[1],1.);assert_eq!(head(&c,4)[1],0.);
        assert_eq!(c.table.data[INDEX_BASE*4],0.);
        let dense=[[0.,0.,0.,2.,1.,1.,1.];40];c.prepare(&dense,&ID,[16384,16384],false);
        assert_eq!(c.table.grid,[64,64,256,40]);assert_eq!(head(&c,0),[0.,32.]);
        assert_eq!(head(&c,511),[16352.,32.]);assert_eq!(head(&c,512),[16384.,0.]);
        assert_eq!(&c.table.data[INDEX_BASE*4..INDEX_BASE*4+32],&(0..32).map(|n|n as f32).collect::<Vec<_>>());
        assert!(c.prepare(&[],&ID,[96,65],false));assert!(c.table.data.is_empty());assert_eq!(c.table.grid,[0;4]);
    }
    #[test]
    fn lane_requires_direct_predecessor_ranged_rows_and_exact_mirror_shape(){
        let mut bytes=b"TIL1".to_vec();for word in [1u32,0,0,0]{bytes.extend(word.to_le_bytes());}
        for v in [1f32,2.,3.,4.,5.,6.,7.]{bytes.extend(v.to_le_bytes());}
        assert!(TiledLights::parse(&bytes,&[[0.;7];8],false).is_some());
        assert!(TiledLights::parse(&bytes,&[[0.;7];7],false).is_none());
        assert!(TiledLights::parse(&bytes,&[[0.;7];8],true).is_none());
        for (at,n) in [(4,257u32),(8,2),(12,9),(32,0),(32,f32::INFINITY.to_bits()),(36,(-1f32).to_bits())]{
            let mut bad=bytes.clone();bad[at..at+4].copy_from_slice(&n.to_le_bytes());assert!(TiledLights::parse(&bad,&[[0.;7];8],false).is_none());
        }
        assert!(TiledLights::parse(&bytes[..bytes.len()-1],&[[0.;7];8],false).is_none());
    }
}
