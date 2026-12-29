// SPDX-License-Identifier: Apache-2.0
// The whole worker of a tiled navigation mesh. Import maps do not reach into workers, so it names the file itself;
// a bundled application imports '@egret/engine/world3d'.
import { serveNavigation3D } from '../../../packages/engine/dist/rendering/world3d/index.js';

serveNavigation3D(self);
