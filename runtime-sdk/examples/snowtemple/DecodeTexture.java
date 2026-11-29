// SPDX-License-Identifier: Apache-2.0
import java.awt.image.BufferedImage;
import java.io.BufferedOutputStream;
import java.io.DataOutputStream;
import java.util.Iterator;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;

/** Offline decoder for the pinned game's JPEG maps. The native app needs no Java image codec. */
class DecodeTexture {
    public static void main(String[] args) throws Exception {
        int byteLimit = Integer.parseInt(args[0]);
        ImageIO.setUseCache(false);
        try (ImageInputStream input = ImageIO.createImageInputStream(System.in)) {
            Iterator<ImageReader> readers = ImageIO.getImageReadersByFormatName("JPEG");
            if (!readers.hasNext()) throw new IllegalStateException("Missing JDK JPEG provider");
            ImageReader reader = readers.next();
            try {
                reader.setInput(input, true, true);
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (width < 1 || height < 1 || width > 4096 || height > 4096 ||
                        (long) width * height * 4 > byteLimit)
                    throw new IllegalArgumentException("JPEG exceeds the portable RGBA budget");
                BufferedImage image = reader.read(0);
                try (DataOutputStream output = new DataOutputStream(new BufferedOutputStream(System.out))) {
                    output.writeInt(width);
                    output.writeInt(height);
                    int[] row = new int[width];
                    for (int y = 0; y < height; y++) {
                        image.getRGB(0, y, width, 1, row, 0, width);
                        for (int rgb : row) output.writeInt((rgb << 8) | 255);
                    }
                }
            } finally {
                reader.dispose();
            }
        }
    }
}
