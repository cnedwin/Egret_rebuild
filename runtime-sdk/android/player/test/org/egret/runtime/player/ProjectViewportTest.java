// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

/** CPU-only native measurement policy fixture; no Android surface is synthesized. */
public final class ProjectViewportTest {
    private static void check(boolean value) { if (!value) throw new AssertionError("viewport"); }
    public static void main(String[] args) {
        // Padded application content: system insets have already been excluded.
        ProjectViewport a = ProjectViewport.measure(null, 700, 500, 2f, 40, 60, 800, 600, 40, 60, 60, 40);
        check(a.revision == 1 && a.left == 0 && a.top == 0 && a.right == 0 && a.bottom == 0);
        check(a.json.contains("\"width\":350.0") && a.json.contains("\"pixelRatio\":2.0"));
        check(ProjectViewport.measure(a, 700, 500, 2f, 40, 60, 800, 600, 40, 60, 60, 40) == a);
        // An edge-to-edge surface sees only the intersection of physical occlusion.
        ProjectViewport b = ProjectViewport.measure(a, 800, 600, 2f, 0, 0, 800, 600, 40, 60, 60, 40);
        check(b.revision == 2 && b.left == 40 && b.top == 60 && b.right == 60 && b.bottom == 40);
        check(b.json.contains("\"left\":20.0") && b.json.contains("\"bottom\":20.0"));
        check(ProjectViewport.measure(b, 0, 0, 2f, 0, 0, 800, 600, 0, 0, 0, 0) == b);
        // Layout and onSurfaceChanged can arrive in either order. Never stage
        // old frames while a different size or insets revision is current.
        check(ProjectViewport.ready(a, 700, 500));
        check(!ProjectViewport.ready(a, 800, 600));
        check(!ProjectViewport.ready(b, 700, 500));
        check(!ProjectViewport.ready(null, 800, 600));
        check(ProjectViewport.accepts(a, a, 700, 500));
        check(!ProjectViewport.accepts(a, b, 800, 600));
        check(!ProjectViewport.accepts(a, a, 800, 600));
        check(!ProjectViewport.accepts(b, b, 700, 500));
        ProjectViewport c = ProjectViewport.measure(b, 700, 500, 2f, 40, 60, 800, 600, 40, 60, 60, 40);
        check(c.revision == 3 && !ProjectViewport.accepts(a, c, 700, 500)); // ABA size change.
        ProjectViewport d = ProjectViewport.measure(c, 700, 500, 2f, 40, 60, 800, 600, 80, 60, 60, 40);
        check(d.revision == 4 && !ProjectViewport.accepts(c, d, 700, 500)); // Insets only.
        check(ProjectViewport.accepts(d, d, 700, 500));
        check(ProjectViewport.validStage(false, 320, 180, 320, 180));
        check(!ProjectViewport.validStage(false, 320, 180, 300, 500));
        check(ProjectViewport.validStage(true, 320, 180, 300, 500));
        check(!ProjectViewport.validStage(true, 320, 180, 4097, 2));
    }
}
