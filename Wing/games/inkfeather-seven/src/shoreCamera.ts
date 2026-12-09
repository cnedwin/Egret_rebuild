/** Fixed viewing axes: positive X runs right, positive Z runs towards the bottom edge. */
export const shoreCamera = { fov: 50, y: 6.7, z: 13.45, lookY: 1.89 };
/** Where the unshaken centre ray through the follow target crosses the ground plane. */
export const groundCenterZ = -shoreCamera.z * shoreCamera.lookY / (shoreCamera.y - shoreCamera.lookY);
