// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.ColorSpace;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Build;
import android.util.Base64;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** An isolated, bounded software painter; its straight RGBA output feeds native texture ownership. */
final class PlayerCanvasRaster {
    private static final long BITMAP_BUDGET = 96L << 20;
    private static final int MAX_SURFACES = 256, MAX_PIXELS = 8 * 1024 * 1024, MAX_READ_PIXELS = 1024 * 1024;
    private static final int MAX_APPEND = 4096, MAX_GRADIENTS = 4096, MAX_STOPS = 128, MAX_PATH = 65536;
    private static final int BLUR_RADIUS = 9;
    private static final double TAU = Math.PI * 2;
    private static final Pattern FONT = Pattern.compile("^\\s*(?:(normal|italic|oblique|[1-9]00|bold)\\s+)?(?:(normal|italic|oblique|[1-9]00|bold)\\s+)?([0-9]+(?:\\.[0-9]+)?)px\\s+(.+)$", Pattern.CASE_INSENSITIVE);
    private final ProjectAssets assets;
    private final Map<Integer,Surface> surfaces = new HashMap<>();
    private final LinkedHashMap<String,Bitmap> images = new LinkedHashMap<>(8,.75f,true);
    private int next = 1;
    private volatile long charged;
    private boolean closed;
    // Cumulative diagnostic reads are lock-free so the UI receipt never waits
    // for the worker's paint/read critical section.
    private volatile int liveSurfaces;
    private volatile long appendCalls,appendCommands,appendNanos,legacyReads,binaryReads,readBytes,readNanos,
        legacyReadWallNanos,binaryReadWallNanos;

    PlayerCanvasRaster(ProjectAssets assets) { this.assets=assets; }
    synchronized int version() { return closed ? 0 : 1; }

    static boolean validSurface(int width,int height) {
        return width>0 && height>0 && width<=4096 && height<=4096 && (long)width*height<=MAX_PIXELS;
    }

    synchronized JSONObject request(JSONObject job) throws JSONException,IOException {
        if(closed)throw invalid("Canvas service closed");
        String op=job.getString("op");
        switch(op) {
            case "canvasCreate": {
                int w=integer(job,"width",1,4096),h=integer(job,"height",1,4096);
                if(!validSurface(w,h)||surfaces.size()>=MAX_SURFACES||next>=Integer.MAX_VALUE)throw invalid("Canvas surface limit");
                Bitmap bitmap=allocate(w,h,null);
                int id=next++;
                try { surfaces.put(id,new Surface(bitmap)); }
                catch(RuntimeException|OutOfMemoryError failure){ retire(bitmap);throw failure; }
                liveSurfaces=surfaces.size();
                return new JSONObject().put("id",id);
            }
            case "canvasAppend": {
                int id=integer(job,"id",1,Integer.MAX_VALUE);
                Surface s=require(id);
                // A partially painted surface is never published after a failed transaction.
                long start=System.nanoTime();
                try {
                    JSONArray commands=job.getJSONArray("commands");
                    if(commands.length()>MAX_APPEND)throw invalid("Canvas append command limit");
                    for(int i=0;i<commands.length();i++)execute(s,commands.getJSONArray(i));
                    appendCalls++;appendCommands+=commands.length();appendNanos+=System.nanoTime()-start;
                } catch(JSONException|IOException|RuntimeException|OutOfMemoryError failure) {
                    release(id);throw failure;
                }
                return ok();
            }
            case "canvasRelease": release(integer(job,"id",1,Integer.MAX_VALUE));return ok();
            case "canvasRead": {
                Surface s=require(integer(job,"id",1,Integer.MAX_VALUE));
                int x=integer(job,"x",0,s.bitmap.getWidth()-1),y=integer(job,"y",0,s.bitmap.getHeight()-1);
                int w=integer(job,"width",1,s.bitmap.getWidth()),h=integer(job,"height",1,s.bitmap.getHeight());
                int count=checkedRead(s,x,y,w,h);
                long wall=System.nanoTime();byte[] rgba=new byte[count];long start=System.nanoTime();
                copyRgba(s,x,y,w,h,ByteBuffer.wrap(rgba));
                long copied=System.nanoTime()-start;
                JSONObject result=new JSONObject().put("width",w).put("height",h).put("pixels",Base64.encodeToString(rgba,Base64.NO_WRAP));
                legacyReads++;readBytes+=count;readNanos+=copied;legacyReadWallNanos+=System.nanoTime()-wall;
                return result;
            }
            default: throw invalid("Unknown Canvas raster operation");
        }
    }

    // A V8-owned ArrayBuffer is borrowed only during this synchronous call.
    // The same straight RGBA conversion is used by the older JSON/Base64 lane.
    synchronized void readBinary(int id,int x,int y,int w,int h,ByteBuffer destination) {
        if(closed)throw invalid("Canvas service closed");
        Surface s=require(id);int count=checkedRead(s,x,y,w,h);
        if(destination==null||!destination.isDirect()||destination.isReadOnly()||destination.remaining()!=count)
            throw invalid("Canvas binary read destination bounds");
        long start=System.nanoTime();copyRgba(s,x,y,w,h,destination);
        long elapsed=System.nanoTime()-start;
        binaryReads++;readBytes+=count;readNanos+=elapsed;binaryReadWallNanos+=elapsed;
    }

    private static int checkedRead(Surface s,int x,int y,int w,int h) {
        if(x<0||y<0||w<1||h<1||(long)w*h>MAX_READ_PIXELS||
            (long)x+w>s.bitmap.getWidth()||(long)y+h>s.bitmap.getHeight())throw invalid("Canvas read bounds");
        return w*h*4;
    }

    private static void copyRgba(Surface s,int x,int y,int w,int h,ByteBuffer destination) {
        int[] row=new int[w];int rowBytes=w*4;
        // The legacy heap array remains a single allocation. For a direct V8
        // destination reuse one row rather than creating a full Java pixel copy.
        boolean heap=destination.hasArray();
        byte[] rgba=heap?destination.array():new byte[rowBytes];
        int start=heap?destination.arrayOffset()+destination.position():0;
        for(int yy=0;yy<h;yy++){
            s.bitmap.getPixels(row,0,w,x,y+yy,w,1);
            int offset=heap?start+yy*rowBytes:0;
            for(int xx=0;xx<w;xx++){
                int c=row[xx],at=offset+xx*4;
                rgba[at]=(byte)(c>>>16);rgba[at+1]=(byte)(c>>>8);rgba[at+2]=(byte)c;rgba[at+3]=(byte)(c>>>24);
            }
            if(!heap)destination.put(rgba);
        }
        if(heap)destination.position(destination.position()+rowBytes*h);
    }

    String diagnostics(){
        return "{\"appendCalls\":"+appendCalls+",\"appendCommands\":"+appendCommands+",\"appendNanos\":"+appendNanos+
            ",\"legacyReads\":"+legacyReads+",\"binaryReads\":"+binaryReads+",\"readBytes\":"+readBytes+",\"readNanos\":"+readNanos+
            ",\"legacyReadWallNanos\":"+legacyReadWallNanos+",\"binaryReadWallNanos\":"+binaryReadWallNanos+
            ",\"liveSurfaces\":"+liveSurfaces+",\"chargedBitmapBytes\":"+charged+"}";
    }
    private static JSONObject ok() throws JSONException { return new JSONObject().put("ok",true); }
    private static IllegalArgumentException invalid(String label){return new IllegalArgumentException(label);}
    private Surface require(int id){Surface s=surfaces.get(id);if(s==null)throw invalid("Unknown Canvas surface");return s;}
    private void release(int id){Surface s=surfaces.remove(id);if(s!=null){s.canvas.setBitmap(null);retire(s.bitmap);}liveSurfaces=surfaces.size();}
    synchronized void close(){
        if(closed)return;closed=true;
        for(Integer id:new ArrayList<>(surfaces.keySet()))release(id);
        for(Bitmap image:images.values())retire(image);
        images.clear();
    }

    // Eviction applies only to reproducible decoded assets, never a live surface.
    private void reserve(long bytes,Bitmap pinned){
        Iterator<Map.Entry<String,Bitmap>> it=images.entrySet().iterator();
        while(charged+bytes>BITMAP_BUDGET&&it.hasNext()){
            Bitmap b=it.next().getValue();if(b==pinned)continue;
            it.remove();retire(b);
        }
        if(bytes<0||charged+bytes>BITMAP_BUDGET)throw invalid("Canvas bitmap budget");
    }
    private Bitmap admit(Bitmap bitmap,Bitmap pinned){
        if(bitmap==null)throw invalid("Canvas bitmap decode/allocation failed");
        try{long bytes=bitmap.getAllocationByteCount();reserve(bytes,pinned);charged+=bytes;return bitmap;}
        catch(RuntimeException|OutOfMemoryError failure){bitmap.recycle();throw failure;}
    }
    private Bitmap allocate(int w,int h,Bitmap pinned){
        reserve((long)w*h*4,pinned);
        return admit(Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888,true,ColorSpace.get(ColorSpace.Named.SRGB)),pinned);
    }
    private void retire(Bitmap bitmap){if(bitmap!=null&&!bitmap.isRecycled()){charged-=bitmap.getAllocationByteCount();bitmap.recycle();}}
    private Bitmap asset(String path) throws IOException {
        Bitmap existing=images.get(path);if(existing!=null)return existing;
        if(assets==null)throw invalid("No declared Canvas assets");
        byte[] data=assets.readDeclared(path,16<<20);
        BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;
        BitmapFactory.decodeByteArray(data,0,data.length,o);
        if(!validSurface(o.outWidth,o.outHeight)||!PlayerRaster.completeImage(data,o.outMimeType)||
            !("image/png".equals(o.outMimeType)||"image/jpeg".equals(o.outMimeType)||"image/webp".equals(o.outMimeType)))
            throw invalid("Unsupported declared Canvas image");
        reserve((long)o.outWidth*o.outHeight*4,null);
        o.inJustDecodeBounds=false;o.inScaled=false;o.inPremultiplied=true;o.inPreferredConfig=Bitmap.Config.ARGB_8888;
        o.inPreferredColorSpace=ColorSpace.get(ColorSpace.Named.SRGB);
        Bitmap b=admit(BitmapFactory.decodeByteArray(data,0,data.length,o),null);
        if(!validSurface(b.getWidth(),b.getHeight())){retire(b);throw invalid("Invalid decoded Canvas image");}
        images.put(path,b);return b;
    }

    private static int integer(JSONObject o,String key,int min,int max)throws JSONException {
        return intValue(o.get(key),min,max,key);
    }
    private static int intValue(Object value,int min,int max,String key){
        if(!(value instanceof Number))throw invalid("Invalid "+key);
        double n=((Number)value).doubleValue();
        if(!Double.isFinite(n)||n<min||n>max||n!=Math.floor(n))throw invalid("Invalid "+key);return (int)n;
    }
    private static double finite(Object value,String key){
        if(!(value instanceof Number))throw invalid("Invalid "+key);
        double n=((Number)value).doubleValue();
        if(!Double.isFinite(n)||Math.abs(n)>1.0e7)throw invalid("Invalid "+key);return n;
    }
    private static float number(JSONArray a,int i)throws JSONException{return (float)finite(a.get(i),"Canvas coordinate");}
    private static boolean bool(JSONArray a,int i)throws JSONException{
        Object value=a.get(i);if(!(value instanceof Boolean))throw invalid("Invalid Canvas boolean");return (Boolean)value;
    }
    private static String string(Object v){
        if(!(v instanceof String))throw invalid("Invalid Canvas string");return (String)v;
    }
    private static void length(JSONArray a,int... sizes){
        for(int n:sizes)if(a.length()==n)return;throw invalid("Canvas operand count");
    }
    private static float nonnegative(float f){if(f<0)throw invalid("Negative Canvas size");return f;}
    private static float positive(float f){if(!(f>0))throw invalid("Invalid positive Canvas size");return f;}

    static int cssColor(String raw){
        String s=raw.trim().toLowerCase(Locale.ROOT);
        if(s.equals("transparent"))return 0;
        if(s.equals("black"))return 0xff000000;
        if(s.equals("white"))return 0xffffffff;
        if(s.startsWith("#")){
            String hex=s.substring(1);int n=hex.length();
            if(!(n==3||n==4||n==6||n==8)||!hex.matches("[0-9a-f]+"))throw invalid("Invalid CSS hex");
            if(n<=4){StringBuilder full=new StringBuilder();for(int i=0;i<n;i++)full.append(hex.charAt(i)).append(hex.charAt(i));hex=full.toString();}
            long value=Long.parseLong(hex,16);return hex.length()==6?(int)value|0xff000000:(int)((value>>>8)|((value&255)<<24));
        }
        boolean rgba=s.startsWith("rgba(");
        if((rgba||s.startsWith("rgb("))&&s.endsWith(")")){
            String[] values=s.substring(s.indexOf('(')+1,s.length()-1).split(",",-1);
            if(values.length!=(rgba?4:3))throw invalid("Invalid CSS color");
            int r=component(values[0],false),g=component(values[1],false),b=component(values[2],false),a=rgba?component(values[3],true):255;
            return a<<24|r<<16|g<<8|b;
        }
        throw invalid("Unsupported CSS color: "+raw);
    }
    private static int component(String raw,boolean alpha){
        String s=raw.trim();boolean percent=s.endsWith("%");
        double n=Double.parseDouble(percent?s.substring(0,s.length()-1):s);
        if(!Double.isFinite(n))throw invalid("Invalid CSS color component");
        if(percent)n=n*255/100;else if(alpha)n*=255;
        return (int)Math.round(Math.max(0,Math.min(255,n)));
    }

    private static final class State {
        Matrix transform=new Matrix();
        Object fill="#000",stroke="#000";
        float width=1,alpha=1;
        Paint.Cap cap=Paint.Cap.BUTT;
        Paint.Join join=Paint.Join.MITER;
        String composite="source-over",font="10px sans-serif",align="start",baseline="alphabetic";
        boolean blur;
        float[] dash=new float[0];
        State copy(){State s=new State();s.transform=new Matrix(transform);s.fill=fill;s.stroke=stroke;
            s.width=width;s.alpha=alpha;s.cap=cap;s.join=join;s.composite=composite;s.font=font;s.align=align;s.baseline=baseline;s.blur=blur;s.dash=dash;return s;}
    }
    private static final class Stop {
        final float offset;final int color;Stop(float o,int c){offset=o;color=c;}
    }
    private static final class Gradient {
        final Matrix creation;final float[] coords;final boolean radial;
        final ArrayList<Stop> stops=new ArrayList<>();
        Gradient(Matrix matrix,float[] values,boolean circle){creation=new Matrix(matrix);coords=values;radial=circle;}
        Shader shader(Matrix current){
            if(stops.isEmpty())return null;
            ArrayList<Stop> sorted=new ArrayList<>(stops);sorted.sort(Comparator.comparingDouble(s->s.offset));
            ArrayList<Stop> adjusted=new ArrayList<>();
            if(radial){
                float r0=coords[2],r1=coords[5],outer=Math.max(r0,r1);
                if(outer==0||r0==r1)return null;
                for(Stop s:sorted)adjusted.add(new Stop((r0+s.offset*(r1-r0))/outer,s.color));
                adjusted.sort(Comparator.comparingDouble(s->s.offset));
            }else adjusted=sorted;
            if(adjusted.size()==1){Stop s=adjusted.get(0);adjusted=new ArrayList<>(Arrays.asList(new Stop(0,s.color),new Stop(1,s.color)));}
            int[] colors=new int[adjusted.size()];float[] offsets=new float[adjusted.size()];
            for(int i=0;i<colors.length;i++){colors[i]=adjusted.get(i).color;offsets[i]=adjusted.get(i).offset;}
            Shader shader;
            if(radial)shader=new RadialGradient(coords[0],coords[1],Math.max(coords[2],coords[5]),colors,offsets,Shader.TileMode.CLAMP);
            else {
                if(coords[0]==coords[2]&&coords[1]==coords[3])return null;
                shader=new LinearGradient(coords[0],coords[1],coords[2],coords[3],colors,offsets,Shader.TileMode.CLAMP);
            }
            Matrix inverse=new Matrix();if(!current.invert(inverse))throw invalid("Singular Canvas draw transform");
            inverse.preConcat(creation);shader.setLocalMatrix(inverse);return shader;
        }
    }
    private static final class Surface {
        final Bitmap bitmap;final Canvas canvas;final Path path=new Path();
        final Map<Integer,Gradient> gradients=new HashMap<>();
        final ArrayDeque<State> stack=new ArrayDeque<>();
        State s=new State();
        int verbs;
        float cx,cy,sx,sy;boolean hasPoint;
        Surface(Bitmap bitmap){this.bitmap=bitmap;canvas=new Canvas(bitmap);}
        float[] map(float... p){s.transform.mapPoints(p);for(float v:p)if(!Float.isFinite(v)||Math.abs(v)>1.0e9)throw invalid("Canvas transformed coordinate limit");return p;}
        void verb(){if(++verbs>MAX_PATH)throw invalid("Canvas path limit");}
        void move(float x,float y){float[] a=map(x,y);verb();path.moveTo(a[0],a[1]);sx=cx=a[0];sy=cy=a[1];hasPoint=true;}
        void line(float x,float y){if(!hasPoint){move(x,y);return;}float[] a=map(x,y);verb();path.lineTo(a[0],a[1]);cx=a[0];cy=a[1];}
        void quad(float x1,float y1,float x,float y){if(!hasPoint)move(x1,y1);float[] a=map(x1,y1,x,y);verb();path.quadTo(a[0],a[1],a[2],a[3]);cx=a[2];cy=a[3];}
        void cubic(float x1,float y1,float x2,float y2,float x,float y){if(!hasPoint)move(x1,y1);float[] a=map(x1,y1,x2,y2,x,y);
            verb();path.cubicTo(a[0],a[1],a[2],a[3],a[4],a[5]);cx=a[4];cy=a[5];}
        void close(){if(hasPoint){verb();path.close();cx=sx;cy=sy;}}
        void begin(){path.reset();hasPoint=false;verbs=0;}
    }
    private static Gradient gradient(Surface surface,Object value)throws JSONException{
        if(!(value instanceof JSONObject))throw invalid("Invalid Canvas gradient reference");
        JSONObject ref=(JSONObject)value;
        if(ref.length()!=1)throw invalid("Invalid Canvas gradient reference");
        Gradient g=surface.gradients.get(integer(ref,"gradient",1,Integer.MAX_VALUE));
        if(g==null)throw invalid("Unknown Canvas gradient");
        return g;
    }
    private static Object style(Surface surface,Object value)throws JSONException{
        if(value instanceof String){cssColor((String)value);return value;}
        return gradient(surface,value);
    }
    private static void property(Surface surface,String key,Object value)throws JSONException {
        State s=surface.s;
        switch(key){
            case "fillStyle":s.fill=style(surface,value);break;
            case "strokeStyle":s.stroke=style(surface,value);break;
            case "lineWidth":s.width=positive((float)finite(value,key));break;
            case "globalAlpha":s.alpha=(float)finite(value,key);if(s.alpha<0||s.alpha>1)throw invalid("Canvas alpha range");break;
            case "lineCap":
                switch(string(value)){case "butt":s.cap=Paint.Cap.BUTT;break;case "round":s.cap=Paint.Cap.ROUND;break;
                    case "square":s.cap=Paint.Cap.SQUARE;break;default:throw invalid("Canvas line cap");}break;
            case "lineJoin":
                switch(string(value)){case "miter":s.join=Paint.Join.MITER;break;case "round":s.join=Paint.Join.ROUND;break;
                    case "bevel":s.join=Paint.Join.BEVEL;break;default:throw invalid("Canvas line join");}break;
            case "globalCompositeOperation":
                s.composite=string(value);if(!Arrays.asList("source-over","destination-in","lighter").contains(s.composite))throw invalid("Canvas composite");break;
            case "filter":
                String f=string(value);if(!f.equals("none")&&!f.equals("blur(3px)"))throw invalid("Canvas filter");s.blur=!f.equals("none");break;
            case "font":
                String font=string(value);if(font.length()>512||!FONT.matcher(font).matches())throw invalid("Canvas font");
                s.font=font;break;
            case "textAlign":
                s.align=string(value);if(!Arrays.asList("start","end","left","right","center").contains(s.align))throw invalid("Canvas text alignment");break;
            case "textBaseline":
                s.baseline=string(value);if(!Arrays.asList("top","hanging","middle","alphabetic","ideographic","bottom").contains(s.baseline))throw invalid("Canvas text baseline");break;
            default:throw invalid("Unsupported Canvas property");
        }
    }
    private static Matrix transform(float a,float b,float c,float d,float e,float f){
        Matrix m=new Matrix();m.setValues(new float[]{a,c,e,b,d,f,0,0,1});return m;
    }
    private static void validateMatrix(Matrix m){
        float[] values=new float[9];m.getValues(values);
        for(float v:values)if(!Float.isFinite(v)||Math.abs(v)>1.0e7)throw invalid("Canvas transform limit");
        if(!m.invert(new Matrix()))throw invalid("Singular Canvas transform");
    }
    private static void concat(Surface surface,Matrix m){surface.s.transform.preConcat(m);validateMatrix(surface.s.transform);}
    private static void gradientCreate(Surface surface,JSONArray command,boolean radial)throws JSONException{
        length(command,radial?8:6);
        int id=intValue(command.get(1),1,Integer.MAX_VALUE,"gradient");
        if(surface.gradients.containsKey(id)||surface.gradients.size()>=MAX_GRADIENTS)throw invalid("Canvas gradient owner");
        float[] coords=new float[radial?6:4];
        for(int i=0;i<coords.length;i++)coords[i]=number(command,i+2);
        if(radial&&(coords[0]!=coords[3]||coords[1]!=coords[4]||coords[2]<0||coords[5]<0))throw invalid("Unsupported radial gradient geometry");
        surface.gradients.put(id,new Gradient(surface.s.transform,coords,radial));
    }
    private static void colorStop(Surface surface,JSONArray command)throws JSONException{
        length(command,4);Gradient g=surface.gradients.get(intValue(command.get(1),1,Integer.MAX_VALUE,"gradient"));
        float offset=number(command,2);
        if(g==null||g.stops.size()>=MAX_STOPS||offset<0||offset>1)throw invalid("Canvas gradient stop");
        g.stops.add(new Stop(offset,cssColor(string(command.get(3)))));
    }
    private static float[] ellipsePoint(float x,float y,float rx,float ry,double rotation,double angle){
        double cs=Math.cos(rotation),sn=Math.sin(rotation),u=rx*Math.cos(angle),v=ry*Math.sin(angle);
        return new float[]{(float)(x+u*cs-v*sn),(float)(y+u*sn+v*cs)};
    }
    private static float[] ellipseTangent(float rx,float ry,double rotation,double angle){
        double cs=Math.cos(rotation),sn=Math.sin(rotation),u=-rx*Math.sin(angle),v=ry*Math.cos(angle);
        return new float[]{(float)(u*cs-v*sn),(float)(u*sn+v*cs)};
    }
    // Cubics of at most 90 degrees preserve the complete affine path when
    // the author changes the CTM between commands (including ellipses).
    private static void ellipse(Surface s,float x,float y,float rx,float ry,double rotation,double start,double end,boolean ccw){
        nonnegative(rx);nonnegative(ry);double sweep=end-start;
        if(!ccw){if(sweep>=TAU)sweep=TAU;else if(sweep<0)sweep=(sweep%TAU+TAU)%TAU;}
        else{if(sweep<=-TAU)sweep=-TAU;else if(sweep>0)sweep=-((-sweep%TAU+TAU)%TAU);}
        float[] first=ellipsePoint(x,y,rx,ry,rotation,start);
        if(s.hasPoint)s.line(first[0],first[1]);else s.move(first[0],first[1]);
        int segments=(int)Math.ceil(Math.abs(sweep)/(Math.PI/2));if(segments==0)return;
        double span=sweep/segments;
        for(int i=0;i<segments;i++){
            double from=start+i*span,to=from+span,k=4.0/3*Math.tan(span/4);
            float[] a=ellipsePoint(x,y,rx,ry,rotation,from),b=ellipsePoint(x,y,rx,ry,rotation,to);
            float[] da=ellipseTangent(rx,ry,rotation,from),db=ellipseTangent(rx,ry,rotation,to);
            s.cubic((float)(a[0]+k*da[0]),(float)(a[1]+k*da[1]),(float)(b[0]-k*db[0]),(float)(b[1]-k*db[1]),b[0],b[1]);
        }
    }
    private static void arcTo(Surface s,float x1,float y1,float x2,float y2,float r){
        nonnegative(r);if(!s.hasPoint){s.move(x1,y1);return;}
        Matrix inverse=new Matrix();if(!s.s.transform.invert(inverse))throw invalid("Singular Canvas arcTo");
        float[] current={s.cx,s.cy};inverse.mapPoints(current);
        double ux=current[0]-x1,uy=current[1]-y1,vx=x2-x1,vy=y2-y1;
        double ul=Math.hypot(ux,uy),vl=Math.hypot(vx,vy);
        if(ul==0||vl==0||r==0){s.line(x1,y1);return;}
        ux/=ul;uy/=ul;vx/=vl;vy/=vl;
        double cross=ux*vy-uy*vx,dot=Math.max(-1,Math.min(1,ux*vx+uy*vy));
        if(Math.abs(cross)<1e-9){s.line(x1,y1);return;}
        double half=Math.acos(dot)/2,length=r/Math.tan(half),sum=Math.hypot(ux+vx,uy+vy),offset=r/Math.sin(half)/sum;
        float cx=(float)(x1+(ux+vx)*offset),cy=(float)(y1+(uy+vy)*offset);
        double start=Math.atan2(y1+uy*length-cy,x1+ux*length-cx),end=Math.atan2(y1+vy*length-cy,x1+vx*length-cx);
        ellipse(s,cx,cy,r,r,0,start,end,cross>0);
    }

    static float[] scaledRadii(float width,float height,float[] input){
        float[] r=input.clone();float scale=1;
        float[] sums={r[0]+r[1],r[3]+r[2],r[0]+r[3],r[1]+r[2]};
        float[] sides={width,width,height,height};
        for(int i=0;i<4;i++)if(sums[i]>0)scale=Math.min(scale,sides[i]/sums[i]);
        for(int i=0;i<4;i++)r[i]*=scale;return r;
    }
    private static void roundedRect(Surface s,JSONArray cmd)throws JSONException{
        length(cmd,5,6);
        float x=number(cmd,1),y=number(cmd,2),w=number(cmd,3),h=number(cmd,4);
        float[] values;
        if(cmd.length()==5)values=new float[]{0};
        else if(cmd.get(5) instanceof JSONArray){
            JSONArray a=cmd.getJSONArray(5);length(a,1,2,3,4);values=new float[a.length()];for(int i=0;i<values.length;i++)values[i]=nonnegative(number(a,i));
        }else values=new float[]{nonnegative(number(cmd,5))};
        float[] r={values[0],values.length>1?values[1]:values[0],values.length>2?values[2]:values[0],
            values.length>3?values[3]:values.length>1?values[1]:values[0]};
        if(w<0){x+=w;w=-w;r=new float[]{r[1],r[0],r[3],r[2]};}
        if(h<0){y+=h;h=-h;r=new float[]{r[3],r[2],r[1],r[0]};}
        r=scaledRadii(w,h,r);
        s.move(x+r[0],y);s.line(x+w-r[1],y);
        ellipse(s,x+w-r[1],y+r[1],r[1],r[1],0,-Math.PI/2,0,false);
        s.line(x+w,y+h-r[2]);ellipse(s,x+w-r[2],y+h-r[2],r[2],r[2],0,0,Math.PI/2,false);
        s.line(x+r[3],y+h);ellipse(s,x+r[3],y+h-r[3],r[3],r[3],0,Math.PI/2,Math.PI,false);
        s.line(x,y+r[0]);ellipse(s,x+r[0],y+r[0],r[0],r[0],0,Math.PI,Math.PI*1.5,false);s.close();
    }
    private static Paint paint(State s,boolean stroke,boolean image){
        Paint p=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
        if(image)p.setAlpha(Math.round(s.alpha*255));
        else {
            Object style=stroke?s.stroke:s.fill;
            if(style instanceof Gradient){
                Shader shader=((Gradient)style).shader(s.transform);
                if(shader==null)p.setColor(0);else{p.setShader(shader);p.setAlpha(Math.round(s.alpha*255));}
            }else{int color=cssColor((String)style);p.setColor(color);p.setAlpha(Math.round((color>>>24)*s.alpha));}
            p.setStyle(stroke?Paint.Style.STROKE:Paint.Style.FILL);
            if(stroke){p.setStrokeWidth(s.width);p.setStrokeCap(s.cap);p.setStrokeJoin(s.join);p.setStrokeMiter(10);
                if(s.dash.length>0)p.setPathEffect(new DashPathEffect(s.dash,0));}
        }
        return p;
    }
    private static PorterDuff.Mode composite(State s){
        return s.composite.equals("destination-in")?PorterDuff.Mode.DST_IN:s.composite.equals("lighter")?PorterDuff.Mode.ADD:PorterDuff.Mode.SRC_OVER;
    }
    private interface Painter {void draw(Canvas c,Paint paint);}
    private static void render(Canvas c,Matrix transform,Paint p,Painter drawing,int pad){
        int saved=c.save();
        try{
            Matrix m=new Matrix(transform);if(pad!=0)m.postTranslate(pad,pad);
            c.setMatrix(m);drawing.draw(c,p);
        }finally{c.restoreToCount(saved);}
    }
    private void draw(Surface surface,Paint p,Painter drawing,Bitmap pinned){
        State s=surface.s;PorterDuff.Mode mode=composite(s);
        // Destination-in operates over the entire destination, including the
        // transparent area outside the source shape. Blur is also a source
        // operation, performed before composition in physical canvas pixels.
        if(!s.blur&&mode!=PorterDuff.Mode.DST_IN){
            p.setXfermode(new PorterDuffXfermode(mode));render(surface.canvas,s.transform,p,drawing,0);return;
        }
        int pad=s.blur?BLUR_RADIUS:0,w=surface.bitmap.getWidth(),h=surface.bitmap.getHeight();
        Bitmap scratch=allocate(w+pad*2,h+pad*2,pinned);
        try{
            Canvas isolated=new Canvas(scratch);render(isolated,s.transform,p,drawing,pad);
            if(s.blur)blur(scratch);
            Paint transfer=new Paint();transfer.setXfermode(new PorterDuffXfermode(mode));
            // The source image covers every pixel; transparent samples erase
            // the uncovered destination under destination-in, as Canvas2D does.
            surface.canvas.drawBitmap(scratch,new Rect(pad,pad,pad+w,pad+h),new Rect(0,0,w,h),transfer);
        }finally{retire(scratch);}
    }
    static double[] gaussianKernel(){
        double[] k=new double[BLUR_RADIUS*2+1];double total=0;
        for(int i=-BLUR_RADIUS;i<=BLUR_RADIUS;i++){k[i+BLUR_RADIUS]=Math.exp(-i*i/18.0);total+=k[i+BLUR_RADIUS];}
        for(int i=0;i<k.length;i++)k[i]/=total;return k;
    }
    private static int premultiply(int c){int a=c>>>24;
        return a<<24|(((c>>>16&255)*a+127)/255)<<16|(((c>>>8&255)*a+127)/255)<<8|((c&255)*a+127)/255;}
    private static int straight(int c){int a=c>>>24;if(a==0)return 0;
        return a<<24|Math.min(255,((c>>>16&255)*255+a/2)/a)<<16|
            Math.min(255,((c>>>8&255)*255+a/2)/a)<<8|Math.min(255,((c&255)*255+a/2)/a);}
    private static int channels(double a,double r,double g,double b){
        return ((int)Math.round(a))<<24|((int)Math.round(r))<<16|((int)Math.round(g))<<8|(int)Math.round(b);
    }
    private static void horizontal(Bitmap bitmap,int y,int[] source,int[] out,double[] k){
        if(y<0||y>=bitmap.getHeight()){Arrays.fill(out,0);return;}
        int w=source.length;bitmap.getPixels(source,0,w,0,y,w,1);
        for(int i=0;i<w;i++)source[i]=premultiply(source[i]);
        for(int x=0;x<w;x++){
            double a=0,r=0,g=0,b=0;
            for(int i=-BLUR_RADIUS;i<=BLUR_RADIUS;i++){int p=x+i;if(p<0||p>=w)continue;int c=source[p];double weight=k[i+BLUR_RADIUS];
                a+=(c>>>24)*weight;r+=(c>>>16&255)*weight;g+=(c>>>8&255)*weight;b+=(c&255)*weight;}
            out[x]=channels(a,r,g,b);
        }
    }
    // A bounded 19-row rolling buffer avoids a second full-size CPU image.
    // Filter premultiplied sRGB samples, then export straight channels.
    private static void blur(Bitmap bitmap){
        int w=bitmap.getWidth(),h=bitmap.getHeight(),span=BLUR_RADIUS*2+1;
        double[] k=gaussianKernel();int[][] ring=new int[span][w];int[] source=new int[w],output=new int[w];
        for(int i=0;i<span;i++)horizontal(bitmap,i-BLUR_RADIUS,source,ring[i],k);
        int first=0;
        for(int y=0;y<h;y++){
            for(int x=0;x<w;x++){
                double a=0,r=0,g=0,b=0;
                for(int i=0;i<span;i++){int c=ring[(first+i)%span][x];double weight=k[i];
                    a+=(c>>>24)*weight;r+=(c>>>16&255)*weight;g+=(c>>>8&255)*weight;b+=(c&255)*weight;}
                output[x]=straight(channels(a,r,g,b));
            }
            bitmap.setPixels(output,0,w,0,y,w,1);
            horizontal(bitmap,y+BLUR_RADIUS+1,source,ring[first],k);first=(first+1)%span;
        }
    }
    private static RectF rect(float x,float y,float w,float h){
        return new RectF(Math.min(x,x+w),Math.min(y,y+h),Math.max(x,x+w),Math.max(y,y+h));
    }
    private void drawPath(Surface surface,boolean stroke,String fillRule){
        if(!surface.hasPoint)return;
        Matrix inverse=new Matrix();if(!surface.s.transform.invert(inverse))throw invalid("Singular path transform");
        Path local=new Path(surface.path);local.transform(inverse);
        if(!stroke)local.setFillType(fillRule.equals("evenodd")?Path.FillType.EVEN_ODD:Path.FillType.WINDING);
        draw(surface,paint(surface.s,stroke,false),(canvas,p)->canvas.drawPath(local,p),null);
    }
    private static void font(Paint paint,State s){
        Matcher m=FONT.matcher(s.font);if(!m.matches())throw invalid("Canvas font");
        int weight=400;boolean italic=false;
        for(int i=1;i<=2;i++){
            String value=m.group(i);if(value==null)continue;
            value=value.toLowerCase(Locale.ROOT);
            if(value.equals("italic")||value.equals("oblique"))italic=true;
            else if(value.equals("bold"))weight=700;
            else if(!value.equals("normal"))weight=Integer.parseInt(value);
        }
        float size=Float.parseFloat(m.group(3));if(!(size>0&&size<=512))throw invalid("Canvas font size");
        String family="sans-serif";Typeface base=null;
        for(String entry:m.group(4).split(",")){
            family=entry.trim().replaceAll("^[\"']|[\"']$","");String lower=family.toLowerCase(Locale.ROOT);
            if(lower.equals("system-ui"))family="sans-serif";
            Typeface candidate=Typeface.create(family,Typeface.NORMAL);
            if(!candidate.equals(Typeface.DEFAULT)||Arrays.asList("sans-serif","serif","monospace","system-ui").contains(lower)){
                base=candidate;break;
            }
        }
        if(base==null)base=Typeface.create(family,Typeface.NORMAL);
        paint.setTypeface(Build.VERSION.SDK_INT>=28?Typeface.create(base,weight,italic):
            Typeface.create(base,(weight>=600?Typeface.BOLD:Typeface.NORMAL)|(italic?Typeface.ITALIC:Typeface.NORMAL)));
        paint.setTextSize(size);paint.setSubpixelText(true);
        switch(s.align){
            case "center":paint.setTextAlign(Paint.Align.CENTER);break;
            case "end":case "right":paint.setTextAlign(Paint.Align.RIGHT);break;
            default:paint.setTextAlign(Paint.Align.LEFT);break;
        }
    }
    private void text(Surface surface,JSONArray cmd,boolean stroke)throws JSONException{
        length(cmd,4,5);String text=string(cmd.get(1));if(text.length()>4096)throw invalid("Canvas text length");
        float x=number(cmd,2),inputY=number(cmd,3);Paint p=paint(surface.s,stroke,false);font(p,surface.s);
        Paint.FontMetrics f=p.getFontMetrics();float baseline=inputY;
        switch(surface.s.baseline){
            case "top":baseline-=f.ascent;break;
            case "hanging":baseline-=f.ascent*.8f;break;
            case "middle":baseline-=(f.ascent+f.descent)/2;break;
            case "bottom":case "ideographic":baseline-=f.descent;break;
            default:break;
        }
        final float y=baseline,max=cmd.length()==5?positive(number(cmd,4)):Float.POSITIVE_INFINITY;
        draw(surface,p,(canvas,brush)->{
            float measured=brush.measureText(text);
            if(measured>max){int previous=canvas.save();canvas.scale(max/measured,1,x,y);
                try{canvas.drawText(text,x,y,brush);}finally{canvas.restoreToCount(previous);}}
            else canvas.drawText(text,x,y,brush);
        },null);
    }
    private void image(Surface target,JSONArray cmd)throws JSONException,IOException{
        length(cmd,4,6,10);JSONObject ref=cmd.getJSONObject(1);if(ref.length()!=1)throw invalid("Invalid Canvas image reference");
        Bitmap source;
        if(ref.has("asset"))source=asset(string(ref.get("asset")));
        else if(ref.has("surface"))source=require(integer(ref,"surface",1,Integer.MAX_VALUE)).bitmap;
        else throw invalid("Unknown Canvas image reference");
        Bitmap snapshot=null;
        if(source==target.bitmap){snapshot=allocate(source.getWidth(),source.getHeight(),source);
            try{new Canvas(snapshot).drawBitmap(source,0,0,null);source=snapshot;}
            catch(RuntimeException|OutOfMemoryError failure){retire(snapshot);throw failure;}}
        final Bitmap image=source;
        try{
            float sx=0,sy=0,sw=image.getWidth(),sh=image.getHeight(),dx,dy,dw=sw,dh=sh;
            if(cmd.length()==10){sx=number(cmd,2);sy=number(cmd,3);sw=number(cmd,4);sh=number(cmd,5);
                dx=number(cmd,6);dy=number(cmd,7);dw=number(cmd,8);dh=number(cmd,9);}
            else{dx=number(cmd,2);dy=number(cmd,3);if(cmd.length()==6){dw=number(cmd,4);dh=number(cmd,5);}}
            if(sw==0||sh==0||dw==0||dh==0)return;
            if(sw<0){sx+=sw;sw=-sw;}if(sh<0){sy+=sh;sh=-sh;}
            if(dw<0){dx+=dw;dw=-dw;}if(dh<0){dy+=dh;dh=-dh;}
            Matrix m=transform(dw/sw,0,0,dh/sh,dx-sx*dw/sw,dy-sy*dh/sh);validateMatrix(m);
            RectF crop=new RectF(dx,dy,dx+dw,dy+dh);
            draw(target,paint(target.s,false,true),(canvas,p)->{
                int saved=canvas.save();
                try{canvas.clipRect(crop);canvas.drawBitmap(image,m,p);}finally{canvas.restoreToCount(saved);}
            },image);
        }finally{if(snapshot!=null)retire(snapshot);}
    }
    private static void lineDash(Surface surface,JSONArray cmd)throws JSONException{
        length(cmd,2);JSONArray a=cmd.getJSONArray(1);
        if(a.length()>256)throw invalid("Canvas dash limit");
        int n=a.length(),count=n+(n%2)*n;float[] dash=new float[count];float total=0;
        for(int i=0;i<count;i++){dash[i]=nonnegative(number(a,i%n));total+=dash[i];}
        surface.s.dash=total>0?dash:new float[0];
    }
    private void execute(Surface surface,JSONArray cmd)throws JSONException,IOException{
        if(cmd.length()==0)throw invalid("Empty Canvas command");
        switch(string(cmd.get(0))){
            case "set":length(cmd,3);property(surface,string(cmd.get(1)),cmd.get(2));break;
            case "save":
                length(cmd,1);if(surface.stack.size()>=64)throw invalid("Canvas state depth");
                surface.stack.push(surface.s.copy());break;
            case "restore":
                length(cmd,1);if(surface.stack.isEmpty())throw invalid("Canvas restore without save");
                surface.s=surface.stack.pop();break;
            case "setTransform":
                length(cmd,7);
                surface.s.transform=transform(number(cmd,1),number(cmd,2),number(cmd,3),number(cmd,4),number(cmd,5),number(cmd,6));
                validateMatrix(surface.s.transform);break;
            case "scale":length(cmd,3);concat(surface,transform(number(cmd,1),0,0,number(cmd,2),0,0));break;
            case "translate":length(cmd,3);concat(surface,transform(1,0,0,1,number(cmd,1),number(cmd,2)));break;
            case "rotate":{
                length(cmd,2);float a=number(cmd,1),c=(float)Math.cos(a),s=(float)Math.sin(a);
                concat(surface,transform(c,s,-s,c,0,0));break;
            }
            case "beginPath":length(cmd,1);surface.begin();break;
            case "closePath":length(cmd,1);surface.close();break;
            case "moveTo":length(cmd,3);surface.move(number(cmd,1),number(cmd,2));break;
            case "lineTo":length(cmd,3);surface.line(number(cmd,1),number(cmd,2));break;
            case "quadraticCurveTo":
                length(cmd,5);surface.quad(number(cmd,1),number(cmd,2),number(cmd,3),number(cmd,4));break;
            case "bezierCurveTo":
                length(cmd,7);surface.cubic(number(cmd,1),number(cmd,2),number(cmd,3),number(cmd,4),number(cmd,5),number(cmd,6));break;
            case "arc":
                length(cmd,6,7);float radius=nonnegative(number(cmd,3));
                ellipse(surface,number(cmd,1),number(cmd,2),radius,radius,0,number(cmd,4),number(cmd,5),cmd.length()==7&&bool(cmd,6));break;
            case "arcTo":
                length(cmd,6);arcTo(surface,number(cmd,1),number(cmd,2),number(cmd,3),number(cmd,4),number(cmd,5));break;
            case "ellipse":
                length(cmd,8,9);ellipse(surface,number(cmd,1),number(cmd,2),number(cmd,3),number(cmd,4),number(cmd,5),
                    number(cmd,6),number(cmd,7),cmd.length()==9&&bool(cmd,8));break;
            case "roundRect":roundedRect(surface,cmd);break;
            case "setLineDash":lineDash(surface,cmd);break;
            case "createLinearGradient":gradientCreate(surface,cmd,false);break;
            case "createRadialGradient":gradientCreate(surface,cmd,true);break;
            case "addColorStop":colorStop(surface,cmd);break;
            case "fill":{
                length(cmd,1,2);String rule=cmd.length()==2?string(cmd.get(1)):"nonzero";
                if(!rule.equals("nonzero")&&!rule.equals("evenodd"))throw invalid("Canvas fill rule");
                drawPath(surface,false,rule);break;
            }
            case "stroke":length(cmd,1);drawPath(surface,true,"nonzero");break;
            case "fillRect":
            case "strokeRect":{
                length(cmd,5);boolean stroke=cmd.getString(0).equals("strokeRect");
                RectF bounds=rect(number(cmd,1),number(cmd,2),number(cmd,3),number(cmd,4));
                if(!stroke&&(bounds.isEmpty()))break;
                draw(surface,paint(surface.s,stroke,false),(canvas,p)->canvas.drawRect(bounds,p),null);break;
            }
            case "clearRect":{
                length(cmd,5);RectF bounds=rect(number(cmd,1),number(cmd,2),number(cmd,3),number(cmd,4));
                Paint clear=new Paint(Paint.ANTI_ALIAS_FLAG);clear.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.CLEAR));
                render(surface.canvas,surface.s.transform,clear,(canvas,p)->canvas.drawRect(bounds,p),0);break;
            }
            case "fillText":text(surface,cmd,false);break;
            case "strokeText":text(surface,cmd,true);break;
            case "drawImage":image(surface,cmd);break;
            default:throw invalid("Unsupported Canvas command: "+cmd.getString(0));
        }
    }
}
