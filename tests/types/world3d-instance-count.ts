// SPDX-License-Identifier: Apache-2.0
// A strict consumer of InstancedMesh3D.count. It is a plain field, as it was in 7.2, so a subclass may declare it again
// or give it its own initial value; and one thing it may not do.
import {InstancedMesh3D,createBoxGeometry3D,createStandardMaterial3D} from '@egret/engine/world3d';
class Pool extends InstancedMesh3D {
  override count = 0;
}
class Declared extends InstancedMesh3D {
  declare count: number;
}
const pool:Pool=new Pool(createBoxGeometry3D({}),createStandardMaterial3D({}),8);
const declared:Declared=new Declared(createBoxGeometry3D({}),createStandardMaterial3D({}),8);
pool.count=3;declared.count=pool.count+1;
const mesh:InstancedMesh3D=declared;
mesh.count=12;
const read:number=mesh.count;void read;
// @ts-expect-error the capacity is read, not written
pool.capacity=16;
