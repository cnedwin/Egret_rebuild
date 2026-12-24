// SPDX-License-Identifier: Apache-2.0
// Original 2D shaders in the ways people write them: a beginner's page, a dense Shadertoy line, integer and matrix
// arithmetic, macros, and filters of Egret 5. They are kept as they were typed, short names and missing spaces
// included, because reading such text is what they are for. shader2d-browser.mjs draws each with the browser's own
// GLSL, with WebGL2 and with WebGPU.
const shader = (name, fragment, extra = {}) => ({ name, fragment, ...extra });
const inside = body => `vec4 customFragment(vec4 color, vec2 uv) {\n${body}\n}`;

/** `native: false` marks text that uses words GLSL reserves, which this language gives back to the author. */
export const shaderStyles2D = [
// Beginner's pages
shader('style-b-gray',inside(`float g = (color.r+color.g+color.b)/3.0; color.rgb = vec3(g); return color;`)),
shader('style-b-noif',inside(`if(uv.x>.5) color.r=1.; else if(uv.y>.5) color.g=1.; else color.b=1.;
return color;`)),
shader('style-b-mutparam',inside(`uv.x += sin(uv.y*20.0+time)*0.02; uv = clamp(uv,0.,1.); color=texture(source,uv); return color;`)),
shader('style-b-intloop',inside(`float s=0.0; int n=0; for(int i=0;i<10;i++){ n+=i*2; if(i==7) break; if(i%2==1) continue; s+=float(n)*0.01; } return vec4(s,float(n)/100.0,uv);`)),
shader('style-b-shadow',inside(`float x=uv.x; { float x=x*2.0; color.r=fract(x); } for(int x=0;x<3;x++){ color.g+=float(x)*0.1; } color.b=x; return color;`)),
shader('style-b-swz',inside(`vec4 c=vec4(uv,0.25,1.0); c.xy=c.yx; c.zw=c.ww*c.z; c.bgr=c.rgb; c.w*=0.5; c.stp+=vec3(0.1,0.2,0.3); c.xz-=uv; return c;`)),
shader('style-b-tern',inside(`float a = uv.x>0.5 ? uv.y>0.5 ? 1.0 : 0.75 : uv.y>0.25 ? 0.5 : 0.25; bool q = uv.x>0.3 ? uv.y<0.5 : uv.y>0.6; return vec4(a, q?1.0:0.0, !q && a>0.4 ? 1. : 0., 1.0);`)),
shader('style-b-ternsel',inside(`float a=uv.x,b=uv.y,c=color.r; bool r = c > 0.5 ? a < b : false; bool k = a > b ? a < c : b < c; return vec4(float(r),float(k),0.0,1.0);`)),
shader('style-b-shorttex',inside(`float a=0.0; if(uv.x<0.5 && texture(source,uv).r>0.5) a=1.0; if(uv.y<0.5 || texture(source,uv.yx).g>0.4) a+=0.5; while(a<3.0 && texture(source,uv*a*0.3).b>0.2) a+=0.7; return vec4(a*0.25);`)),
shader('style-b-terntex',inside(`vec4 c = uv.x<0.5 ? texture(source,uv.yx) : uv.y<0.5 ? texture(source,uv*0.5) : color; float k=(uv.x>0.2?texture(source,uv).r:0.0)+(uv.y>0.7?texture(source,uv).g:0.5); return c*0.5+k*0.25;`)),
// Whole numbers
shader('style-i-neg',inside(`int a=int(floor(uv.x*20.0))-10; int b=int(uv.y*6.0)+1; return vec4(float(a/b),float(a)-float(b)*floor(float(a)/float(b)),mod(float(a),float(b)),mod(-uv.x*7.0,2.5));`)),
shader('style-i-mod',inside(`vec3 v=vec3(uv,-uv.x)*9.0-4.0; return vec4(mod(v,3.0),mod(v,vec3(2.0,-3.0,1.5)).y);`)),
shader('style-i-bits',inside(`uint h=uint(uv.x*64.0)*73856093u ^ uint(uv.y*64.0)*19349663u; h^=h>>13; h*=0x5bd1e995u; h^=h>>15u; int s=int(h)>>3; return vec4(float(h&255u)/255.0, float((h>>8)&0xffu)/255.0, float(s&63)/63.0, float(~s&15)/15.0);`)),
shader('style-i-ivec',inside(`ivec3 p=ivec3(uv*32.0,5); p.xy=p.yx; p%=ivec3(7,5,3); p+=1; p<<=ivec3(1,2,0); ivec3 q=p&6|1; return vec4(vec3(p-q)/32.0,float(p.x>q.y));`)),
shader('style-i-prec',inside(`int a=int(uv.x*16.0),b=int(uv.y*16.0),c=5; int r=a+b*c-a/3%4; int s=a|b&c^a; int t=a<<1+1; bool u=a<b==b<c; int v=-a- -b; bool z=a==b||a<c&&b>c^^a>3; return vec4(r,s,t,v)/64.0+vec4(u,z,!u,!z);`)),
shader('style-i-uconv',inside(`uvec2 g=uvec2(uv*40.0); uint k=g.x*g.y+7u; k=k%11u; return vec4(float(k)/11.0,float(g.x/3u),float(g.y>>1),float(k==3u||g.x!=g.y));`)),
shader('style-i-incr',inside(`int a=0; a++; ++a; a--; a+=5; a*=3; a-=1; a/=2; float q=0.0; q++; vec2 v=uv; v--; v*=v; int b=a; b<<=2; b>>=1; b|=1; b^=3; b&=14; return vec4(float(a)*0.1,q,v.x,float(b)*0.05);`)),
// Matrices
shader('style-m-rot',inside(`float a=time; mat2 r=mat2(cos(a),sin(a),-sin(a),cos(a)); vec2 p=uv-0.5; return vec4(r*p,p*r);`)),
shader('style-m-order',inside(`mat3 a=mat3(1.0,2.0,3.0,uv.x,5.0,6.0,7.0,uv.y,9.0), b=mat3(2.0); b[1]=vec3(uv,1.0); b[2][0]=uv.x; vec3 v=vec3(uv,1.0); v*=a; mat3 c=a*b; c*=a; return vec4((c*v)*0.001,(v*c).x*0.001);`)),
shader('style-m-func',inside(`mat3 m=mat3(vec3(1.0,uv),vec3(uv.y,2.0,0.3),vec3(0.1,uv.x,3.0)); mat3 i=inverse(m)*m; mat2 k=outerProduct(uv,vec2(2.0,3.0)); mat2 j=matrixCompMult(k,mat2(m)); return vec4(i[0][0],determinant(m)*0.1,transpose(k)[0].y,j[1][1]);`)),
shader('style-m-dyn',inside(`mat3 m=mat3(uv,1.0,uv.yx,0.5,vec3(0.25)); int i=int(uv.x*3.0); int j=int(uv.y*5.0); m[i][j]=0.9; vec3 c=m[i]; c[j]*=0.5; m[i].yz=vec2(0.2,uv.x); return vec4(c,(m*vec3(1.0))[i]);`)),
shader('style-m-scale',inside(`mat2 m=mat2(uv,1.0,2.0); m/=2.0; m=-m; m+=mat2(1.0); m=m-0.5*mat2(uv,uv); return vec4(m[0],m[1]);`)),
shader('style-m-neg',inside(`mat2 m=-mat2(uv,1.0,2.0); mat4 q=mat4(m); mat4 z=mat4(vec4(uv,uv),vec4(1.0),vec4(uv.x),vec4(uv.y)); return -(q*vec4(uv,1.0,2.0))+z*vec4(0.1);`)),
// Arrays
shader('style-a-const',`const vec3 pal[4]=vec3[4](vec3(1.,0.,0.),vec3(0.,1.,0.),vec3(0.,0.,1.),vec3(1.,1.,0.));\nconst float g[]=float[](0.1,0.2,0.3);\n`+inside(`int i=int(uv.x*4.0); vec3 s=vec3(0.0); for(int k=0;k<4;k++) s+=pal[k]*0.1; return vec4(pal[i]*g[int(uv.y*3.0)]+s,g[1]);`)),
shader('style-a-ret',`float[3] three(float x){ float r[3]; r[0]=x; r[1]=x*x; r[2]=1.0-x; return r; }\nvoid fill(out vec2 a[2], in vec2 b){ a[0]=b; a[1]=b.yx; }\n`+inside(`float t[3]=three(uv.x); vec2 q[2]; fill(q,uv); int i=int(uv.y*3.0); return vec4(t[i],three(uv.y)[i],q[1]);`)),
shader('style-a-len',inside(`float w[5]=float[5](0.1,0.2,0.4,0.2,0.1); vec4 s=vec4(0.0); for(int i=0;i<w.length();i++) s+=texture(source,uv+vec2(float(i-2),0.0)*pixelSize)*w[i]; return s;`)),
// Functions
shader('style-f-inout',`void swap(inout float a, inout float b){float t=a;a=b;b=t;}\nbool hit(vec2 p,out float d){d=length(p-0.5);return d<0.3;}\n`+inside(`float d; bool h=hit(uv,d); swap(color.r,color.b); vec2 v=uv; swap(v.x,v.y); float z=0.0; if(h){z=d;} return vec4(v,z,color.r);`)),
shader('style-f-global',`float acc=0.0; vec2 last; float base2=0.7;\nvoid add(float x){acc+=x; last=vec2(x,acc);}\n`+inside(`for(int i=0;i<5;i++) add(uv.x*float(i)); add(uv.y); return vec4(acc*0.1,last*0.1,base2);`)),
shader('style-f-early',`float f(float x){ if(x>0.7) return 1.0; for(int i=0;i<4;i++){ if(x*float(i)>1.0) return float(i)*0.2; } return x; }\n`+inside(`return vec4(f(uv.x),f(uv.y),f(uv.x+uv.y),1.0);`)),
shader('style-f-order',`float later(float x);\n`+inside(`return vec4(later(uv.x),later(uv.y),0.,1.);`)+`\nfloat later(float x){return x*x;}`),
shader('style-f-overload',`float n(float x){return fract(sin(x*91.7)*357.13);}\nvec2 n(vec2 p){return vec2(n(p.x),n(p.y*2.0));}\nvec3 n(vec3 p){return p*0.5;}\n`+inside(`return vec4(n(uv),n(vec3(uv,1.0)).xz);`)),
shader('style-f-texparam',`vec4 blur(sampler2D t, vec2 p, float r){vec4 s=vec4(0.0);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)s+=texture(t,p+vec2(x,y)*r*pixelSize);return s/9.0;}\n`+inside(`return mix(blur(source,uv,2.0),blur(grain,uv,3.0),0.5);`),{textures:{grain:{wrap:'repeat'}}}),
// Macros
shader('style-p-macro',`#define PI 3.14159265\n#define S(a,b,t) smoothstep(a,b,t)\n#define sat(x) clamp(x,0.,1.)\n#define SQ(x) x*x\n#define ROT(a) mat2(cos(a),-sin(a),\\\n  sin(a),cos(a))\n#if defined(GL_ES) && __VERSION__ >= 300\n#define K 0.5\n#else\n#define K 0.1\n#endif\n`+inside(`vec2 p=(uv-K)*ROT(PI/4.0); float d=S(.4,.38,length(p)); return vec4(sat(d*2.0-0.3),SQ(uv.x+0.5),max(sat(uv.x),(K)),1.0);`)),
shader('style-p-rescan',`#define G(x) (x*2.0)\n#define H G\n#define A(f,x) f(x)\n#define T vec2\n`+inside(`T q=T(H(uv.x),A(G,uv.y)); return vec4(q,A(sin,uv.x),1.0);`)),
// Dense lines
shader('style-s-plasma', inside(`vec2 p=uv*7.0; float a=sin(p.x*1.3+time)+cos(p.y*0.9-time); float b=length(p-vec2(3.0,2.0)+0.5*vec2(cos(time),sin(time))); a=(a+sin(b*2.0))/3.0; return vec4(a*0.5+0.5,abs(a),fract(b),1.0);`)),
shader('style-s-march',`float map(vec3 p){ vec3 q=mod(p+1.0,2.0)-1.0; return min(length(q)-0.5, p.y+0.9); }\nvec3 nrm(vec3 p){ vec2 e=vec2(0.01,0.0); return normalize(vec3(map(p+e.xyy)-map(p-e.xyy),map(p+e.yxy)-map(p-e.yxy),map(p+e.yyx)-map(p-e.yyx))); }\n`+inside(`vec2 p=uv*2.0-1.0; vec3 ro=vec3(0.0,0.0,-1.0),rd=normalize(vec3(p,1.5)); float t=0.0; for(int i=0;i<40;i++){ float d=map(ro+rd*t); if(d<0.001||t>10.0) break; t+=d*0.8; } vec3 n=nrm(ro+rd*t); return vec4(n*0.5+0.5,1.0)*exp(-t*0.1);`)),
shader('style-s-fbm', `float grid(vec2 c){uvec2 q=uvec2(ivec2(c)+64);uint h=q.x*2654435761u^q.y*2246822519u;h^=h>>15;return float(h>>8)/16777216.;}\nfloat soft(vec2 p){vec2 c=floor(p),t=p-c;t*=t*(3.-2.*t);float l=mix(grid(c),grid(c+vec2(0,1)),t.y),r=mix(grid(c+vec2(1,0)),grid(c+1.),t.y);return mix(l,r,t.x);}\nfloat layers(vec2 p){float sum=0.,part=.5;for(int i=0;i<4;++i){sum+=part*soft(p);p=p*2.+vec2(1.7,.3);part*=.5;}return sum;}\n`+inside(`return vec4(vec3(layers(uv*5.+time)),1.);`)),
shader('style-s-mandel',inside(`vec2 c=(uv-vec2(.7,.5))*2.5,z=vec2(0);int n=0;for(int i=0;i<64;i++){z=vec2(z.x*z.x-z.y*z.y,2.*z.x*z.y)+c;if(dot(z,z)>4.)break;n++;}return vec4(float(n)/64.,sin(float(n)*vec2(.1,.2)),1.);`)),
shader('style-s-while',inside(`float x=uv.x*10.0; int n=0; while(x>1.0){ x=x*0.5; n++; if(n>20) return vec4(1.0);} return vec4(x,float(n)*0.1,0.,1.);`)),
shader('style-s-pal', `vec3 tone(float t){return clamp(abs(fract(t+vec3(0,.33,.67))*6.-3.)-1.,0.,1.);}\n`+inside(`vec2 p=uv*2.-1.;vec3 o=vec3(0);for(float i=1.;i<4.;i++){float r=length(p)-i*.25,k=.02/(abs(r)+.02);o+=tone(i*.3+atan(p.y,p.x+3.))*k;p=p.yx*vec2(1,-1)+.05*i;}return vec4(o,1);`)),
shader('style-s-floatloop',inside(`float s=0.; for(float a=0.;a<1.;a+=.1) s+=sin(a*6.28+uv.x)*.1; for(float r=1.0;r>0.0;r-=0.25) s+=r*uv.y*.1; return vec4(s,s*s,0.,1.);`)),
// Built-in functions, names, loops and small print
shader('style-x-common',inside(`vec3 v=vec3(uv,0.3)*2.0-0.7; return vec4(dot(sign(v),abs(v)),length(ceil(v)-trunc(v)),reflect(v,normalize(vec3(1.0,uv))).x,faceforward(v,v.zxy,vec3(0.0,1.0,0.0)).y);`)),
shader('style-x-bvec',inside(`bvec3 b=lessThan(vec3(uv,0.5),vec3(0.5,uv)); bvec3 c=not(b); bool a=any(b)&&!all(b); bvec2 e=equal(b.xy,c.yz); bvec2 g=greaterThanEqual(ivec2(uv*4.0),ivec2(2)); vec3 m=mix(vec3(0.1),vec3(uv,0.9),b); return vec4(m.x,float(a),vec2(e)+0.5*vec2(g));`)),
shader('style-x-edge',inside(`return vec4(smoothstep(0.8,0.2,uv.x),smoothstep(vec2(0.1),vec2(0.6),uv).y,step(uv.x,uv.y),clamp(uv.x*3.0-1.0,0.0,1.0));`)),
shader('style-x-hyp',inside(`float x=uv.x*2.0-1.0; return vec4(sinh(x),tanh(x*3.0),asinh(x),atanh(x*0.9))+vec4(acosh(1.0+uv.y),cosh(x),atan(x,uv.y),atan(x));`)),
shader('style-x-deriv',inside(`float d=length(uv-0.5)-0.3; float a=fwidth(d); vec2 g=vec2(dFdx(uv.x*uv.y),dFdy(uv.y*uv.y)); return vec4(smoothstep(-a,a,d),g*32.0,1.0);`)),
shader('style-x-round',inside(`vec2 q=uv*7.3-3.1; return vec4(round(q),roundEven(q.x),exp2(uv.x)*log2(uv.y+1.0));`)),
shader('style-x-conv',inside(`vec4 c=vec4(ivec4(vec4(uv,uv.yx)*5.5-2.0)); bvec4 b=bvec4(c); vec3 t=vec3(vec4(b)); return vec4(t.xy,float(bool(int(uv.x*3.0))),vec2(c).y)+float(true);`)),
shader('style-x-bitsf',inside(`int i=floatBitsToInt(uv.x+1.0); return vec4(intBitsToFloat(i+(1<<20)),float(floatBitsToUint(uv.y)>>24),uintBitsToFloat(0x3f800000u),1.0);`)),
shader('style-u-odd',inside(`return vec4(edge,k9_)*glow1+vec4(sample_.xy,active,common);`),{native:false,uniforms:{edge:{type:'color',value:0x336699},k9_:{type:'float',value:.5},glow1:{type:'vec4',value:[.1,.2,.3,.4]},sample_:{type:'vec3',value:[.01,.02,.03]},active:{type:'float',value:.25},common:{type:'float',value:.75}}}),
shader('style-u-reserved',inside(`return vec4(half,filter,double,select)+vec4(var,fn,let_,kernel)*thread;`),{native:false,uniforms:Object.fromEntries('half filter double select var fn let_ kernel thread'.split(' ').map((n,i)=>[n,{type:'float',value:(i+1)/10}]))}),
shader('style-k-locals',inside(`float var=uv.x,let=uv.y,fn=0.1,override=0.2,ptr=0.3,array=0.4,f32=0.5,vec2f=0.6,thread=0.7,device=0.8,constant=0.9,kernel=1.0,main=0.1,loop=0.2,select=0.3,S2D=0.4,x1_color=0.5,s2d_uv=0.6; return vec4(var+fn+ptr+f32+thread+constant+main+select+x1_color,let+override+array+vec2f,device+kernel+loop,S2D+s2d_uv)*0.2;`),{native:false}),
shader('style-l-and',inside(`float s=0.0;for(int i=0;i<8 && s<uv.x*4.0;i++){for(int j=0;j<20;j++) s+=0.02;}for(int k=0;k<40&&s<uv.y*9.0;k++)for(int j=0;j<30&&s<8.0;j++)s+=0.1;return vec4(s*0.1);`)),
shader('style-l-multi',inside(`float s=0.0; for(int i=0,j=10;i<j;i++,j--) s+=float(i*j)*0.01; for(;;){ s+=0.3; if(s>uv.x*5.0) break; } return vec4(s*0.1);`)),
shader('style-l-nestbreak',inside(`float s=0.;for(int i=0;i<6;i++){for(int j=0;j<6;j++){if(j>i)break;if((i+j)%3==0)continue;s+=uv.x*float(j);}if(s>3.0)break;}return vec4(s*0.1);`)),
shader('style-l-tern',inside(`float s=0.0; for(int i=0;i<4;i+=uv.x>0.5?2:1){ s+=0.2; } for(int i=0; i<(uv.y>0.5?5:2); i++) s+=texture(source,uv).r*0.1; return vec4(s);`)),
shader('style-l-termtex',inside(`float s=0.0; for(float i=0.0; i<4.0; i += uv.x>0.5?texture(source,uv).r+0.5:1.0){ s+=0.2; if(s>9.0) continue; } return vec4(s);`)),
shader('style-d-discard',`float cut(float a){ if(a<0.5) discard; return a; }\n`+inside(`float a=cut(color.a); if(uv.x>0.8){ discard; } return vec4(uv,a,1.0);`)),
shader('style-v-modf',inside(`vec3 a=vec3(1); a.zyx=vec3(uv,.2).yxz; vec4 k=vec4(a,1).wzyx; k.xyzw.zw.x=.77; return k;`)),
shader('style-v-comma',inside(`float a,b=uv.x,c; a=b; c=a=b*2.; a+=c-=.1; return vec4(a,b,c,1.);`)),
shader('style-v-constfold',inside(`const int N=3+4*2-1; const float A=float(N)/4.0, B=A*A; float s=0.; for(int i=0;i<N;i++) s+=B*.01; return vec4(s,A*uv.x,float(N%4),1.0/3.0-pow(2.0,0.5)*sin(1.0));`)),
shader('style-v-matcols',inside(`mat4 m=mat4(1.0); m[3]=vec4(uv,0.5,1.0); m[0].xz=uv.yx; vec4 p=m*vec4(0.5,0.5,0.0,1.0); vec4 q=vec4(0.5,0.5,0.0,1.0)*m; return p*0.5+q.wzyx*0.25;`)),
];

const vertex = 'attribute vec2 aVertexPosition;attribute vec2 aTextureCoord;attribute vec4 aColor;uniform vec2 projectionVector;varying vec2 vTextureCoord;varying vec4 vColor;const vec2 center=vec2(-1.0,1.0);void main(void){gl_Position=vec4((aVertexPosition/projectionVector)+center,0.0,1.0);vTextureCoord=aTextureCoord;vColor=aColor;}';
export const filterStyles2D = [{name:'style-gray',fragment:`precision mediump float;\nvarying vec2 vTextureCoord;\nvarying vec4 vColor;\nuniform sampler2D uSampler;\nuniform float amount;\nvoid main(void){\n vec4 fg = texture2D(uSampler, vTextureCoord);\n float g = dot(fg.rgb, vec3(0.299,0.587,0.114));\n gl_FragColor = vec4(mix(fg.rgb, vec3(g), amount), fg.a) * vColor;\n}`,uniforms:{amount:0.6}},
 {name:'style-pixel',fragment:`precision lowp float;\nvarying vec2 vTextureCoord;\nuniform sampler2D uSampler;\nuniform vec2 uTextureSize;\nuniform vec2 cell;\nvoid main(){\n vec2 p = vTextureCoord*uTextureSize;\n p = floor(p/cell)*cell+cell*0.5;\n vec4 texture = texture2D(uSampler, p/uTextureSize);\n gl_FragColor.rgb = texture.rgb;\n gl_FragColor.a = texture.a;\n if (gl_FragColor.a < 0.1) discard;\n}`,uniforms:{cell:{x:4,y:6}}},
 {name:'style-deriv',native:false,fragment:`#extension GL_OES_standard_derivatives : enable\nprecision highp float;varying vec2 vTextureCoord;uniform sampler2D uSampler;uniform mat3 m;uniform int mode;uniform bool on;\nvoid main(){vec4 c=texture2D(uSampler,vTextureCoord);if(mode==2&&on)c.rgb=m*c.rgb;float d=dFdy(vTextureCoord.y)*32.0;gl_FragColor=vec4(c.rgb,d*c.a);}`,uniforms:{m:[.2,.3,.4,.5,.1,.2,.3,.6,.9],mode:2,on:true}},
].map(filter => ({ vertex, ...filter }));
