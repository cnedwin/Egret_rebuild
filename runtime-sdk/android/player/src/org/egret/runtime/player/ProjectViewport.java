// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

/** Immutable UI-thread measurements. Insets are the intersection with the game
 * surface, not window-global padding applied a second time. */
final class ProjectViewport {
    final int revision, width, height, left, top, right, bottom;
    final float density;
    final String json;

    private ProjectViewport(int revision, int width, int height, float density,
                            int left, int top, int right, int bottom) {
        this.revision = revision;
        this.width = width;
        this.height = height;
        this.density = density;
        this.left = left;
        this.top = top;
        this.right = right;
        this.bottom = bottom;
        double scale = density;
        json = "{\"revision\":" + revision + ",\"width\":" + width / scale + ",\"height\":" + height / scale +
            ",\"pixelWidth\":" + width + ",\"pixelHeight\":" + height + ",\"pixelRatio\":" + scale +
            ",\"insets\":{\"left\":" + left / scale + ",\"top\":" + top / scale +
            ",\"right\":" + right / scale + ",\"bottom\":" + bottom / scale + "}}";
    }

    static ProjectViewport measure(ProjectViewport previous, int width, int height, float density,
                                   int x, int y, int windowWidth, int windowHeight,
                                   int insetLeft, int insetTop, int insetRight, int insetBottom) {
        if (width <= 0 || height <= 0 || width > 16384 || height > 16384 ||
            windowWidth <= 0 || windowHeight <= 0 || !Float.isFinite(density) || density <= 0 || density > 16 ||
            insetLeft < 0 || insetTop < 0 || insetRight < 0 || insetBottom < 0) return previous;
        int left = clamp((long)insetLeft - x, width);
        int top = clamp((long)insetTop - y, height);
        int right = clamp((long)x + width - windowWidth + insetRight, width - left);
        int bottom = clamp((long)y + height - windowHeight + insetBottom, height - top);
        if (previous != null && previous.width == width && previous.height == height && previous.density == density &&
            previous.left == left && previous.top == top && previous.right == right && previous.bottom == bottom)
            return previous;
        return new ProjectViewport(previous == null ? 1 : Math.addExact(previous.revision, 1),
            width, height, density, left, top, right, bottom);
    }

    /** UI measurement and the owner GL surface must describe the same target. */
    static boolean ready(ProjectViewport measured, int surfaceWidth, int surfaceHeight) {
        return measured != null && surfaceWidth > 0 && surfaceHeight > 0
            && measured.width == surfaceWidth && measured.height == surfaceHeight;
    }

    static boolean accepts(ProjectViewport captured, ProjectViewport measured, int surfaceWidth, int surfaceHeight) {
        return captured == measured && ready(captured, surfaceWidth, surfaceHeight);
    }

    static boolean validStage(boolean dynamic, int fixedWidth, int fixedHeight, int width, int height) {
        return dynamic ? width > 0 && height > 0 && width <= 4096 && height <= 4096
            : width == fixedWidth && height == fixedHeight;
    }

    private static int clamp(long value, int maximum) {
        return (int)Math.max(0L, Math.min(value, (long)maximum));
    }
}
