// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.util.Arrays;
import java.nio.ByteBuffer;
import java.util.Map;
import org.json.JSONObject;
import android.util.Base64;

/** Host arithmetic or, with "device", real Android Canvas pixels and lifetime. */
public final class PlayerCanvasRasterTest {
    private static void check(boolean result, String message) {
        if (!result) throw new AssertionError(message);
    }

    public static void main(String[] args) throws Exception {
        check(PlayerCanvasRaster.cssColor("#f008") == 0x88ff0000, "CSS RGBA order");
        check(PlayerCanvasRaster.cssColor("#01234567") == 0x67012345, "CSS eight-digit order");
        check(PlayerCanvasRaster.cssColor("rgba(10,20,30,.5)") == 0x800a141e, "fractional alpha");
        check(PlayerCanvasRaster.cssColor("rgb(100%,0%,50%)") == 0xffff0080, "CSS percentage");
        check(PlayerCanvasRaster.cssColor("transparent") == 0, "transparent");
        binaryPageOwnership();
        check(PlayerCanvasRaster.validSurface(4096,2048) && !PlayerCanvasRaster.validSurface(4096,2049) && !PlayerCanvasRaster.validSurface(4096,4096)
            && !PlayerCanvasRaster.validSurface(4097,1) && !PlayerCanvasRaster.validSurface(0,1), "surface bounds");
        float[] radii = PlayerCanvasRaster.scaledRadii(8,4,new float[]{8,8,8,8});
        check(Arrays.equals(radii,new float[]{2,2,2,2}), "roundRect radii shrink together");
        double[] kernel = PlayerCanvasRaster.gaussianKernel();
        double sum=0;
        for (int i=0;i<kernel.length;i++) { sum+=kernel[i]; check(kernel[i]==kernel[kernel.length-1-i],"symmetric blur"); }
        check(kernel.length==19 && Math.abs(sum-1)<1e-12,"normalized sigma3 Gaussian");
        if (args.length!=0 && args[0].equals("device")) androidPixels();
        System.out.println("PlayerCanvasRasterTest passed" + (args.length==0 ? " (host arithmetic)" : " (Android Canvas pixels)"));
    }
    private static void binaryPageOwnership() {
        PlayerGraphics.Pages owner=new PlayerGraphics.Pages();
        ByteBuffer source=ByteBuffer.allocateDirect(12);
        source.put(4,(byte)123);source.put(5,(byte)23);source.put(6,(byte)222);source.put(7,(byte)99);
        source.position(4);source.limit(8);
        check(owner.publishBinary(1,1,1,source),"binary page accepted");
        Map<Integer,PlayerGraphics.Page> old=owner.snapshot();
        check(source.position()==4&&source.limit()==8,"borrowed buffer view preserved");
        check(old.get(1).data.get(0)==123&&(old.get(1).data.get(2)&255)==222&&old.get(1).data.get(3)==99,
            "binary page exact straight RGBA bytes");
        source.put(4,(byte)10);check(old.get(1).data.get(0)==123,"page cannot borrow V8 lifetime");
        try{owner.publishBinary(1,2,1,source);throw new AssertionError("short binary page accepted");}
        catch(IllegalArgumentException expected){}
        check(owner.snapshot()==old,"rejected page must not replace owner/snapshot");
        try{owner.publishBinary(256,1,1,source);throw new AssertionError("out of range slot accepted");}
        catch(IllegalArgumentException expected){}
        check(owner.publishBinary(1,1,1,source),"binary replacement accepted");
        check(owner.snapshot()!=old&&owner.snapshot().get(1).data.get(0)==10&&old.get(1).data.get(0)==123,"old captured pages stay immutable after replacement");
        owner.release(1);check(owner.snapshot().isEmpty()&&old.size()==1,"retired slot leaves captured snapshot valid");
        owner.close();check(!owner.publishBinary(1,1,1,source),"closed owner refuses binary publication");
    }

    // Execute on ART, never android.jar's nonfunctional desktop graphics stubs.
    private static JSONObject job(PlayerCanvasRaster raster,String value) throws Exception {
        return new JSONObject(raster.request(new JSONObject(value)).toString());
    }
    private static byte[] pixels(PlayerCanvasRaster raster,int id) throws Exception {
        return Base64.decode(job(raster,"{\"op\":\"canvasRead\",\"id\":"+id+
            ",\"x\":0,\"y\":0,\"width\":4,\"height\":4}").getString("pixels"), Base64.NO_WRAP);
    }
    private static void androidPixels() throws Exception {
        PlayerCanvasRaster raster = new PlayerCanvasRaster(null);
        int id=job(raster,"{\"op\":\"canvasCreate\",\"width\":4,\"height\":4}").getInt("id");
        job(raster,"{\"op\":\"canvasAppend\",\"id\":"+id+",\"commands\":[[\"set\",\"fillStyle\",\"#f00\"],"+
            "[\"fillRect\",0,0,4,4],[\"save\"],[\"translate\",2,0],[\"set\",\"fillStyle\",\"#00f\"],"+
            "[\"fillRect\",0,0,2,4],[\"restore\"],[\"set\",\"globalCompositeOperation\",\"destination-in\"],"+
            "[\"set\",\"fillStyle\",\"#fff\"],[\"fillRect\",0,0,4,2]]}");
        byte[] rgba=pixels(raster,id);
        ByteBuffer binary=ByteBuffer.allocateDirect(4*4*4);
        raster.readBinary(id,0,0,4,4,binary);
        byte[] decoded=new byte[rgba.length];binary.flip();binary.get(decoded);
        check(Arrays.equals(rgba,decoded),"Canvas binary tile has exact legacy straight RGBA bytes");
        ByteBuffer partial=ByteBuffer.allocateDirect(2*2*4);
        raster.readBinary(id,1,1,2,2,partial);partial.flip();
        byte[] crop=new byte[16];partial.get(crop);
        byte[] expectedCrop=new byte[16];System.arraycopy(rgba,(1*4+1)*4,expectedCrop,0,8);
        System.arraycopy(rgba,(2*4+1)*4,expectedCrop,8,8);check(Arrays.equals(expectedCrop,crop),"Canvas binary offset/stride");
        try {raster.readBinary(id,0,0,4,4,ByteBuffer.allocateDirect(63));throw new AssertionError("short binary tile accepted");}
        catch(IllegalArgumentException expected){}
        try {raster.readBinary(id,0,0,4,4,ByteBuffer.allocateDirect(64).asReadOnlyBuffer());throw new AssertionError("read-only tile accepted");}
        catch(IllegalArgumentException expected){}
        check((rgba[0]&255)==255&&(rgba[3]&255)==255&&(rgba[10]&255)==255&&(rgba[11]&255)==255,
            "transformed red/blue content");
        check((rgba[35]&255)==0&&(rgba[63]&255)==0,"destination-in clears the full outside extent");
        try { job(raster,"{\"op\":\"canvasAppend\",\"id\":"+id+",\"commands\":[[\"unsupported\"]]}");
            throw new AssertionError("invalid command accepted"); }
        catch (IllegalArgumentException expected) { /* The entire damaged owner is retired. */ }
        try { pixels(raster,id); throw new AssertionError("invalidated surface live"); }
        catch (IllegalArgumentException expected) { }
        int other=job(raster,"{\"op\":\"canvasCreate\",\"width\":1,\"height\":1}").getInt("id");
        check(other!=id,"surface identities are never reused");
        int gradient=job(raster,"{\"op\":\"canvasCreate\",\"width\":4,\"height\":4}").getInt("id");
        job(raster,"{\"op\":\"canvasAppend\",\"id\":"+gradient+",\"commands\":[[\"save\"],[\"translate\",2,0],"+
            "[\"createLinearGradient\",1,0,0,2,0],[\"addColorStop\",1,0,\"#f00\"],[\"addColorStop\",1,1,\"#00f\"],"+
            "[\"restore\"],[\"set\",\"fillStyle\",{\"gradient\":1}],[\"fillRect\",0,0,4,4]]}");
        rgba=pixels(raster,gradient);
        check((rgba[0]&255)==255&&(rgba[2]&255)==0&&(rgba[14]&255)>(rgba[12]&255),"Gradient retains creation CTM");
        int copied=job(raster,"{\"op\":\"canvasCreate\",\"width\":4,\"height\":4}").getInt("id");
        job(raster,"{\"op\":\"canvasAppend\",\"id\":"+copied+",\"commands\":[[\"drawImage\",{\"surface\":"+gradient+"},0,0]]}");
        check(Arrays.equals(rgba,pixels(raster,copied)),"drawImage same-size straight RGBA");
        job(raster,"{\"op\":\"canvasAppend\",\"id\":"+copied+",\"commands\":[[\"clearRect\",0,0,4,4],"+
            "[\"set\",\"fillStyle\",\"#f00\"],[\"beginPath\"],[\"moveTo\",0,0],[\"lineTo\",4,0],"+
            "[\"setTransform\",2,0,0,2,0,0],[\"lineTo\",2,2],[\"setTransform\",1,0,0,1,0,0],"+
            "[\"lineTo\",0,4],[\"closePath\"],[\"fill\"]]}");
        rgba=pixels(raster,copied);for(int i=0;i<rgba.length;i+=4)check((rgba[i]&255)==255&&(rgba[i+3]&255)==255,"Path retains each command CTM");
        job(raster,"{\"op\":\"canvasAppend\",\"id\":"+copied+",\"commands\":[[\"set\",\"globalCompositeOperation\",\"destination-in\"],"+
            "[\"set\",\"filter\",\"blur(3px)\"],[\"set\",\"fillStyle\",\"#fff\"],[\"fillRect\",1,1,2,2]]}");
        rgba=pixels(raster,copied);
        check((rgba[3]&255)>0&&(rgba[23]&255)>(rgba[3]&255)&&(rgba[23]&255)<255,"premultiplied Gaussian mask has physical edge falloff");
        check(raster.version()==1,"live host version");
        raster.close();
        check(raster.version()==0,"closed host version");
        try { job(raster,"{\"op\":\"canvasCreate\",\"width\":1,\"height\":1}"); throw new AssertionError("closed owner accepted"); }
        catch (IllegalArgumentException expected) { }
    }
}
