// SPDX-License-Identifier: Apache-2.0
import java.awt.Color;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

// Produce a small fixed bitmap alphabet from the supplied, licensed font. The
// Java runtime is a build-time dependency only. Glyphs never use a fallback
// system font, so absent coverage is reported before a game is packaged.
class LanternLettering {
    public static void main(String[] args) throws Exception {
        Font font = Font.createFont(Font.TRUETYPE_FONT, new File(args[0])).deriveFont(Font.BOLD, 22f);
        var chars = Files.readAllLines(Path.of(args[1]), StandardCharsets.UTF_8);
        if (chars.isEmpty() || chars.size() > 180) throw new IOException("Invalid lettering page");
        int width = 512, height = 32 * ((chars.size() + 15) / 16);
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        Graphics2D graphics = image.createGraphics();
        StringBuilder metrics = new StringBuilder();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            graphics.setFont(font);
            graphics.setColor(new Color(0xf8dfaa));
            FontMetrics measured = graphics.getFontMetrics();
            for (int index = 0; index < chars.size(); index++) {
                String text = new String(Character.toChars(Integer.parseInt(chars.get(index), 16)));
                if (font.canDisplayUpTo(text) >= 0) throw new IOException("Missing font glyph " + chars.get(index));
                int x = (index % 16) * 32, y = (index / 16) * 32;
                int advance = measured.stringWidth(text);
                metrics.append(advance).append('\n');
                graphics.setClip(x + 1, y + 1, 30, 30);
                if (advance <= 30) {
                    graphics.drawString(text, x + 1, y + 1 + measured.getAscent());
                } else {
                    var previous = graphics.getTransform();
                    graphics.translate(x + 1, y + 1 + measured.getAscent());
                    graphics.scale(30.0 / advance, 1.0);
                    graphics.drawString(text, 0, 0);
                    graphics.setTransform(previous);
                }
            }
        } finally { graphics.dispose(); }
        Files.writeString(Path.of(args[3]), metrics, StandardCharsets.UTF_8);
        try (OutputStream output = Files.newOutputStream(Path.of(args[2]))) {
            byte[] row = new byte[width * 4];
            for (int y = 0; y < height; y++) {
                for (int x = 0; x < width; x++) {
                    int argb = image.getRGB(x, y), i = x * 4;
                    row[i] = (byte) (argb >> 16);
                    row[i + 1] = (byte) (argb >> 8);
                    row[i + 2] = (byte) argb;
                    row[i + 3] = (byte) (argb >> 24);
                }
                output.write(row);
            }
        }
    }
}
