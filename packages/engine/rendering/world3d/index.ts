// SPDX-License-Identifier: Apache-2.0
// Optional DOM-free 3D entry: scene graph, geometry, materials, lights,
// cameras, animation, picking and glTF loading. Rendering backends live in
// separate explicit entries and consume these objects without mutating them.
export { World3DError } from './core3D.js';
export type { World3DErrorCode, DisposeListener3D } from './core3D.js';
export { Resource3D } from './core3D.js';
export * from './math3D.js';
export { Object3D, Scene3D, WORLD3D_LIMITS } from './Object3D.js';
export type { Object3DKind, Fog3D } from './Object3D.js';
export {
  Texture3D,
  CubeTexture3D,
  RenderTarget3D,
  createSolidTexture3D,
  createGradientCubeTexture3D,
  isTexturePixels3D,
  TEXTURE3D_LIMITS
} from './Texture3D.js';
export type {
  TextureWrap3D,
  TextureFilter3D,
  TextureColorSpace3D,
  TexturePixels3D,
  TextureSource3D,
  TextureOptions3D,
  RenderTargetOptions3D,
  RenderTargetFormat3D
} from './Texture3D.js';
export { Attribute3D, Geometry3D, createGeometry3D, ATTRIBUTE_3D, GEOMETRY3D_LIMITS } from './Geometry3D.js';
export type { AttributeArray3D, Topology3D, GeometryGroup3D, MorphTarget3D, GeometryInput3D } from './Geometry3D.js';
export {
  createBoxGeometry3D,
  createPlaneGeometry3D,
  createSphereGeometry3D,
  createCylinderGeometry3D,
  createConeGeometry3D,
  createTorusGeometry3D,
  createCapsuleGeometry3D,
  createQuadGeometry3D
} from './primitives3D.js';
export type {
  BoxGeometryOptions3D,
  PlaneGeometryOptions3D,
  SphereGeometryOptions3D,
  CylinderGeometryOptions3D,
  TorusGeometryOptions3D,
  CapsuleGeometryOptions3D
} from './primitives3D.js';
export {
  Material3D,
  setColor3D,
  createUnlitMaterial3D,
  createLambertMaterial3D,
  createPhongMaterial3D,
  createStandardMaterial3D,
  createMaterialPreset3D,
  createGlassMaterial3D,
  createCustomShader3D,
  createToonMaterial3D,
  createMatcapMaterial3D,
  createSpriteMaterial3D
} from './Material3D.js';
export type {
  Shading3D,
  MaterialPreset3D,
  MaterialPresetOptions3D,
  CustomShader3D,
  Side3D,
  AlphaMode3D,
  Blending3D,
  ColorInput3D,
  MaterialOptions3D,
  PhongMaterialOptions3D,
  StandardMaterialOptions3D,
  SpriteMaterialOptions3D
} from './Material3D.js';
export { Camera3D, createPerspectiveCamera3D, createOrthographicCamera3D } from './Camera3D.js';
export type { PerspectiveCameraOptions3D, OrthographicCameraOptions3D } from './Camera3D.js';
export { fitCamera3D } from './Camera3D.js';
export type { CameraFit3D, CameraFitOptions3D, CameraClip3D } from './Camera3D.js';
export {
  Light3D,
  createAmbientLight3D,
  createHemisphereLight3D,
  createDirectionalLight3D,
  createPointLight3D,
  createSpotLight3D,
  LIGHT3D_LIMITS
} from './Light3D.js';
export type { LightType3D, LightShadow3D, LightOptions3D, PointLightOptions3D, SpotLightOptions3D } from './Light3D.js';
export { MAX_MORPH_INFLUENCES_3D } from './morphInfluences3D.js';
export type { CharacterPart3D, CharacterSource3D, CharacterAssembly3D } from './Mesh3D.js';
export {
  createCharacterAssembly3D,
  Mesh3D,
  InstancedMesh3D,
  Sprite3D,
  createSprite3D,
  Bone3D,
  Skeleton3D,
  MESH3D_LIMITS
} from './Mesh3D.js';
export {
  AnimationClip3D,
  AnimationAction3D,
  AnimationMixer3D,
  createAnimationClip3D,
  sampleAnimationTrack3D,
  ANIMATION3D_LIMITS
} from './Animation3D.js';
export type {
  AnimationPath3D,
  AnimationInterpolation3D,
  AnimationLoop3D,
  AnimationTrackInput3D,
  AnimationTrack3D
} from './Animation3D.js';
export { Raycaster3D } from './Raycast3D.js';
export type { RaycastHit3D, RaycastOptions3D } from './Raycast3D.js';
export { RenderList3D } from './RenderList3D.js';
export type { RenderItem3D, RenderStats3D } from './RenderList3D.js';
export { loadGltf3D } from './Gltf3D.js';
export type { GltfImageRequest3D, GltfLoadOptions3D, GltfAsset3D } from './Gltf3D.js';
export { ParticleEmitter3D, createParticleEmitter3D, PARTICLES3D_LIMITS } from './Particles3D.js';
export type { ParticleShape3D, ParticleEmitterOptions3D } from './Particles3D.js';
export {
  ContactShadows3D,
  Lod3D,
  ScreenLayer3D,
  createScreenLayer3D,
  createGridGeometry3D,
  createAxesGeometry3D,
  createBoxEdgesGeometry3D,
  createLineMaterial3D,
  createGridHelper3D,
  createAxesHelper3D
} from './helpers3D.js';
export type { ContactShadowOptions3D, ScreenLayerOptions3D } from './helpers3D.js';
export {
  createCrowdHandoff3D,
  type CrowdHandoff3D,
  type CrowdHandoffOptions3D,
  type CrowdHandoffReason3D
} from './CrowdHandoff3D.js';
export { SparseLod3D } from './helpers3D.js';
export type { SparseLodLevel3D, SparseLodRequest3D } from './helpers3D.js';
export { isCompressedPixels3D, isBlockPixels3D, COMPRESSED_BLOCK_BYTES_3D, BLOCK_BYTES_3D } from './Texture3D.js';
export type { CompressedFormat3D, CompressedPixels3D, BlockFormat3D, BlockPixels3D } from './Texture3D.js';
export { isKtx23D, parseKtx23D, parseKtx2Cube3D, parseKtx2Desktop3D, parseKtx2DesktopCube3D } from './Ktx23D.js';
export type {
  Ktx2Info3D,
  Ktx2Result3D,
  Ktx2Options3D,
  Ktx2CubeResult3D,
  DesktopKtx2Result3D,
  DesktopKtx2CubeResult3D
} from './Ktx23D.js';
export type { GltfMeshoptRequest3D, GltfDracoRequest3D, GltfDracoResult3D } from './Gltf3D.js';
export {
  SCENE_DOCUMENT_FORMAT_3D,
  SCENE_DOCUMENT_VERSION_3D,
  SERIALIZE3D_LIMITS,
  serializeScene3D,
  deserializeScene3D
} from './Serialize3D.js';
export type { SceneDocument3D, SerializeOptions3D, DeserializeOptions3D, DeserializedScene3D } from './Serialize3D.js';
export { disposeSubtree3D, disposeSubtreeWithArrays3D } from './Dispose3D.js';
export type { DisposeSubtreeOptions3D, DisposedResources3D, OwnedResource3D } from './Dispose3D.js';
export { STATE_MACHINE3D_LIMITS, AnimationStateMachine3D, createAnimationStateMachine3D } from './StateMachine3D.js';
export type {
  StateParameter3D,
  StateConditionOperator3D,
  StateCondition3D,
  StateBlendEntry3D,
  StateOptions3D,
  TransitionOptions3D
} from './StateMachine3D.js';
export { Joint3D } from './Physics3D.js';
export type { JointType3D, JointOptions3D } from './Physics3D.js';
export type { CompoundChild3D, PhysicsContact3D, PhysicsShapeCastHit3D } from './Physics3D.js';
export { Jelly3D, createJelly3D, createJellyShader3D } from './Jelly3D.js';
export type { JellyOptions3D } from './Jelly3D.js';
export { RAGDOLL3D_LIMITS, Ragdoll3D, createRagdoll3D } from './Ragdoll3D.js';
export type { RagdollJoint3D, RagdollOptions3D, RagdollPart3D } from './Ragdoll3D.js';
export { VEHICLE3D_LIMITS, Vehicle3D, createVehicle3D } from './Vehicle3D.js';
export type { VehicleOptions3D, Wheel3D, WheelOptions3D } from './Vehicle3D.js';
export { CLOTH3D_LIMITS, Cloth3D, Rope3D, createCloth3D, createRope3D } from './Cloth3D.js';
export type { ClothOptions3D, RopeOptions3D, StrandOptions3D } from './Cloth3D.js';
export { PhysicsClient3D, RemoteBody3D, RemoteJoint3D, connectPhysics3D, servePhysics3D } from './PhysicsRemote3D.js';
export type {
  PhysicsPort3D,
  RemoteBodyOptions3D,
  RemoteJointOptions3D,
  RemoteRaycastHit3D,
  RemoteShape3D
} from './PhysicsRemote3D.js';
export {
  PHYSICS3D_LIMITS,
  RigidBody3D,
  PhysicsWorld3D,
  CharacterController3D,
  createPhysicsWorld3D,
  createCharacterController3D
} from './Physics3D.js';
export type {
  BodyType3D,
  ShapeDefinition3D,
  RigidBodyOptions3D,
  PhysicsRaycastHit3D,
  PhysicsWorldOptions3D,
  CharacterControllerOptions3D
} from './Physics3D.js';
export {
  CURVE3D_LIMITS,
  Curve3D,
  LineCurve3D,
  QuadraticBezierCurve3D,
  CubicBezierCurve3D,
  CatmullRomCurve3D,
  CurvePath3D,
  Path2D3D,
  Shape3D,
  signedArea2D,
  triangulateShape3D
} from './Curves3D.js';
export type { Point3D, Point2D, CatmullRomKind3D } from './Curves3D.js';
export {
  createCircleGeometry3D,
  createRingGeometry3D,
  createTorusKnotGeometry3D,
  createPolyhedronGeometry3D,
  createTetrahedronGeometry3D,
  createOctahedronGeometry3D,
  createIcosahedronGeometry3D,
  createDodecahedronGeometry3D,
  createLatheGeometry3D,
  createTubeGeometry3D,
  createShapeGeometry3D,
  createExtrudeGeometry3D,
  createWireframeGeometry3D,
  createEdgesGeometry3D,
  toNonIndexedGeometry3D,
  mergeGeometries3D,
  mergeVertices3D,
  transformGeometry3D
} from './geometries3D.js';
export type {
  CircleGeometryOptions3D,
  RingGeometryOptions3D,
  TorusKnotGeometryOptions3D,
  PolyhedronOptions3D,
  LatheGeometryOptions3D,
  TubeGeometryOptions3D,
  ExtrudeGeometryOptions3D
} from './geometries3D.js';
export {
  computeObjectBounds3D,
  LineHelper3D,
  BoxHelper3D,
  ArrowHelper3D,
  CameraHelper3D,
  LightHelper3D,
  SkeletonHelper3D,
  createBoxHelper3D,
  createArrowHelper3D,
  createCameraHelper3D,
  createLightHelper3D,
  createSkeletonHelper3D
} from './debug3D.js';
export { HDR3D_LIMITS, parseRgbe3D, createCubeTextureFromEquirect3D } from './Hdr3D.js';
export type { HdrImage3D, EquirectOptions3D } from './Hdr3D.js';
export { PHYSICS_MESH3D_LIMITS, TriangleMeshShape3D, createMeshShape3D } from './PhysicsMesh3D.js';
export type { TriangleMeshBuffers3D } from './PhysicsMesh3D.js';
export { BATCH3D_LIMITS, BatchedMesh3D, FatLine3D, createBatchedMesh3D, createFatLine3D } from './Batch3D.js';
export type { FatLineOptions3D } from './Batch3D.js';
export { PHYSICS_HULL3D_LIMITS, ConvexHullShape3D, createConvexHullShape3D } from './PhysicsHull3D.js';
export {
  TEXT3D_LIMITS,
  Font3D,
  parseTypefaceFont3D,
  parseTrueTypeFont3D,
  createTextShapes3D,
  createTextGeometry3D
} from './Text3D.js';
export type { GlyphOutline3D, FontSource3D, TextLayoutOptions3D, TextGeometryOptions3D } from './Text3D.js';
export { TransformGizmo3D, createTransformGizmo3D } from './Gizmo3D.js';
export type { GizmoMode3D, GizmoSpace3D, GizmoHandle3D, TransformGizmoOptions3D } from './Gizmo3D.js';
export { CharacterMotor3D, FollowCamera3D, createCharacterMotor3D, createFollowCamera3D } from './Character3D.js';
export type { CharacterMotorOptions3D, FollowCameraOptions3D } from './Character3D.js';
export { MESHOPT3D_LIMITS, decodeMeshopt3D } from './Meshopt3D.js';
export type { MeshoptMode3D, MeshoptFilter3D } from './Meshopt3D.js';
export { COMPRESSION3D_LIMITS, inflate3D, decompressZstd3D } from './Compression3D.js';
export { createDracoDecoder3D, createBasisTranscoder3D } from './decoders3D.js';
export type { DracoModule3D, BasisModule3D } from './decoders3D.js';
export {
  NAVIGATION3D_LIMITS,
  NavMesh3D,
  NavAgent3D,
  NavCrowd3D,
  createNavMesh3D,
  createNavCrowd3D,
  findGridPath3D
} from './Navigation3D.js';
export type {
  NavPoint3D,
  NavMeshOptions3D,
  NavLocation3D,
  NavPathOptions3D,
  NavPath3D,
  NavAgentOptions3D,
  GridPathOptions3D
} from './Navigation3D.js';
export {
  HeightField3D,
  Terrain3D,
  TerrainStream3D,
  createHeightField3D,
  createHeightFieldFromPixels3D,
  createTerrain3D,
  createTerrainMaterial3D,
  createTerrainStream3D,
  TERRAIN3D_LIMITS,
  type HeightFieldOptions3D,
  type HeightImageOptions3D,
  type TerrainOptions3D,
  type TerrainMaterialOptions3D,
  type TerrainStreamOptions3D,
  type TerrainLoadContext3D,
  type TerrainTile3D
} from './Terrain3D.js';
export {
  PlanarReflection3D,
  Water3D,
  createWater3D,
  createWaterMaterial3D,
  isBuiltinWaterMaterial3D,
  type PlanarReflectionPass3D,
  type ReflectionRenderer3D,
  type WaterOptions3D
} from './Water3D.js';
export { waterPreset3D, type WaterPreset3D } from './WaterWind3D.js';
export {
  createRiver3D,
  type River3D,
  type RiverPoint3D,
  type RiverObstacle3D,
  type RiverOptions3D,
  type RiverSample3D
} from './River3D.js';
export { Wake3D, createWake3D, type WakeOptions3D, type WakeContact3D } from './Wake3D.js';
export {
  AnimationTexture3D,
  SkinnedInstancedMesh3D,
  bakeAnimationTexture3D,
  createSkinnedInstancedMesh3D,
  ANIMATION_TEXTURE3D_LIMITS,
  type BakedClip3D,
  type BakeAnimationOptions3D,
  type InstanceClipOptions3D,
  type InstanceBlendOptions3D
} from './AnimationTexture3D.js';
export { Trail3D, createTrail3D, TRAIL3D_LIMITS, type TrailOptions3D } from './Trail3D.js';
export { createDecalGeometry3D, createDecal3D, DECAL3D_LIMITS, type DecalOptions3D } from './Decal3D.js';
export { GpuParticles3D, createGpuParticles3D, type GpuParticlesOptions3D } from './GpuParticles3D.js';
export { VolumetricFog3D, createVolumetricFog3D, type VolumetricFogOptions3D } from './VolumetricFog3D.js';
export { createGeometryBuilder3D, linearColor3D, projectToViewport3D } from './GeometryBuilder3D.js';
export type { GeometryBuilder3D, GeometryPart3D, ViewportPoint3D } from './GeometryBuilder3D.js';
export { appendLoft3D, createLoftGeometry3D } from './GeometryBuilder3D.js';
export type { LoftGeometryOptions3D, LoftSection3D } from './GeometryBuilder3D.js';
export {
  SdfShape3D,
  createSdfGeometry3D,
  sdfBox,
  sdfCapsule,
  sdfCone,
  sdfCylinder,
  sdfDisplace,
  sdfEllipsoid,
  sdfExtrude,
  sdfIntersect,
  sdfLathe,
  sdfMirror,
  sdfPattern,
  sdfRound,
  sdfShell,
  sdfSphere,
  sdfSubtract,
  sdfTorus,
  sdfUnion
} from './Sdf3D.js';
export type {
  SdfDisplaceOptions3D,
  SdfGroupOptions3D,
  SdfMeshOptions3D,
  SdfOptions3D,
  SdfPatternOptions3D
} from './Sdf3D.js';
export { sdfSweep, type SdfSweepOptions3D } from './SdfSweep3D.js';
export { sdfField, type SdfFieldOptions3D } from './SdfField3D.js';
export { checkSdfGeometry3D, type SdfGeometryReport3D, type SdfThinPart3D } from './SdfCheck3D.js';
export { simplifyGeometry3D } from './Simplify3D.js';
export { exportGlb3D } from './Export3D.js';
export { createSdfRig3D } from './Rig3D.js';
export { createSdfLod3D } from './SdfLod3D.js';
export { createSurfaceMaterial3D, surfaceShaderSources3D } from './SurfaceMaterial3D.js';
export type { SurfaceKind3D, SurfaceMaterialOptions3D, SurfaceSpace3D } from './SurfaceMaterial3D.js';
export type { SdfLodOptions3D } from './SdfLod3D.js';
export type { SdfBone3D, SdfPoseKey3D, SdfRig3D, SdfRigOptions3D } from './Rig3D.js';
export type { GlbExportOptions3D, GlbLoss3D } from './Export3D.js';
export type { SimplifyOptions3D, SimplifyResult3D } from './Simplify3D.js';
export { FootIK3D, createBoneSocket3D, type FootIKOptions3D } from './FootIK3D.js';
export { retargetAnimationClip3D } from './Retarget3D.js';
export type { RetargetOptions3D } from './Retarget3D.js';

export {
  cascadeSplits3D,
  planShadowAtlas3D,
  type ShadowAtlasPlan3D,
  type ShadowAtlasTile3D,
  type ShadowCascadePlan3D,
  type ShadowPointPlan3D
} from './ShadowPlan3D.js';

export { GROVE3D_LIMITS, GroveTerrainUnavailable3D, createGrovePlan3D } from './GrovePlan3D.js';
export type {
  GroveAge3D,
  GrovePlan3D,
  GrovePlanOptions3D,
  GrovePoint3D,
  GroveSample3D,
  GroveSpecies3D
} from './GrovePlan3D.js';
export { createRockGeometry3D, type RockGeometryOptions3D, type RockKind3D } from './RockGeometry3D.js';
export { createRockMaterial3D, type RockMaterialOptions3D } from './RockMaterial3D.js';
export {
  createRockPlan3D,
  fitRock3D,
  RockTerrainUnavailable3D,
  type RockFit3D,
  type RockFitOptions3D,
  type RockPlan3D,
  type RockPlanOptions3D,
  type RockPoint3D,
  type RockRule3D,
  type RockSample3D
} from './RockPlan3D.js';
export { createGroveInstances3D } from './GroveInstances3D.js';
export type { GroveInstances3D, GroveInstancesOptions3D, GroveModel3D } from './GroveInstances3D.js';
export { MassInstances3D, createMassInstances3D } from './MassInstances3D.js';
export { createPlainMass3D } from './massPlain3D.js';
export type { PlainMass3D } from './massPlain3D.js';
export type { MassInstancesOptions3D, MassInstancesStats3D, MassLevel3D } from './MassInstances3D.js';
export { IMPOSTOR3D_LIMITS, Impostor3D, createImpostor3D } from './Impostor3D.js';
export type { ImpostorData3D } from './Impostor3D.js';
// Motion on top of clips: root motion, additive layers, look-at, limb IK, spring bones, and the order they run in.
export { RootMotion3D, createRootMotion3D } from './RootMotion3D.js';
export type { RootMotionOptions3D, RootMotionParts3D } from './RootMotion3D.js';
export { AdditiveLayer3D, createAdditiveClip3D, createAdditiveLayer3D } from './AdditiveLayer3D.js';
export type { AdditiveClipOptions3D } from './AdditiveLayer3D.js';
export { LookAt3D, createLookAt3D } from './LookAt3D.js';
export type { LookAtJoint3D, LookAtOptions3D } from './LookAt3D.js';
export { LimbIK3D, createLimbIK3D } from './LimbIK3D.js';
export type { LimbIKOptions3D } from './LimbIK3D.js';
export { SPRING_BONES3D_LIMITS, SpringBones3D, createSpringBones3D } from './SpringBones3D.js';
export type { SpringBonesOptions3D, SpringChain3D, SpringCollider3D, SpringTuning3D } from './SpringBones3D.js';
export { PoseStack3D, createPoseStack3D } from './PoseStack3D.js';
export type { PoseStep3D } from './PoseStack3D.js';
export {
  CUTSCENE3D_LIMITS,
  CUTSCENE_FORMAT_3D,
  CUTSCENE_VERSION_3D,
  Cutscene3D,
  parseCutscene3D,
  type CutsceneAnimationTrack3D,
  type CutsceneCameraTrack3D,
  type CutsceneClip3D,
  type CutsceneCurve3D,
  type CutsceneDocument3D,
  type CutsceneEase3D,
  type CutsceneEffectTrack3D,
  type CutsceneEvent3D,
  type CutsceneEventTrack3D,
  type CutsceneFaceTrack3D,
  type CutsceneFollow3D,
  type CutsceneKey3D,
  type CutsceneObjectTrack3D,
  type CutscenePose3D,
  type CutsceneShake3D,
  type CutsceneShot3D,
  type CutsceneSound3D,
  type CutsceneSoundTrack3D,
  type CutsceneSubtitle3D,
  type CutsceneSubtitleTrack3D,
  type CutsceneTrack3D,
  type CutsceneVector3D
} from './CutsceneDocument3D.js';
export {
  CutscenePlayer3D,
  createCutscenePlayer3D,
  createParticleEffect3D,
  type CutsceneActor3D,
  type CutsceneEffect3D,
  type CutsceneEnd3D,
  type CutsceneLens3D,
  type CutsceneMoment3D,
  type CutscenePlayerOptions3D,
  type CutsceneSoundPort3D,
  type CutsceneState3D
} from './Cutscene3D.js';
export {
  FACE3D_LIMITS,
  FACE_SHAPES_3D,
  FaceLayer3D,
  FacePlayer3D,
  createFacePlayer3D,
  type FaceIdleOptions3D,
  type FaceOptions3D,
  type FacePose3D,
  type FaceShape3D
} from './Face3D.js';
export {
  NAV_TILES3D_LIMITS,
  NavLink3D,
  NavObstacle3D,
  NavSourceHandle3D,
  TiledNavMesh3D,
  createTiledNavMesh3D,
  type NavFieldOptions3D,
  type NavLinkOptions3D,
  type NavObstacleOptions3D,
  type NavPathLink3D,
  type NavSourceOptions3D,
  type NavTilePath3D,
  type NavTilePathOptions3D,
  type NavTileStats3D,
  type TiledNavMeshOptions3D
} from './NavigationTiles3D.js';
export { serveNavigation3D, type NavPort3D } from './navTileCore3D.js';
export {
  NavTileAgent3D,
  TiledNavCrowd3D,
  createTiledNavCrowd3D,
  type NavLinkUse3D,
  type NavTileAgentOptions3D
} from './NavigationCrowd3D.js';
export { isHalfFloatPixels3D } from './Texture3D.js';
export type { HalfFloatPixels3D } from './Texture3D.js';
export { decodeBlockTexture3D } from './BlockDecode3D.js';
export { StreamedTexture3D, createStreamedTexture3D } from './StreamedTexture3D.js';
export type { StreamedTextureOptions3D, TextureRangeReader3D, TextureReadSignal3D } from './StreamedTexture3D.js';
export { Weather3D, createWeather3D } from './Weather3D.js';
export type { WeatherOptions3D } from './Weather3D.js';
export { TEXTURE_ARRAY3D_LIMITS, TextureArray3D, createTextureArray3D } from './TextureArray3D.js';
export type { TextureArrayOptions3D } from './TextureArray3D.js';
export {
  CharacterHead3D,
  CharacterMaterial3D,
  createCharacterHead3D,
  createEyeMaterial3D,
  createHairMaterial3D,
  createSilkMaterial3D,
  createSkinMaterial3D
} from './CharacterMaterial3D.js';
export type {
  CharacterHeadOptions3D,
  CharacterKind3D,
  EyeMaterialOptions3D,
  HairMaterialOptions3D,
  SilkMaterialOptions3D,
  SkinMaterialOptions3D,
  StylizationOptions3D
} from './CharacterMaterial3D.js';

export {
  TERRAIN_LAYERS3D_LIMITS,
  createTerrainLayersMaterial3D,
  createTerrainWeights3D,
  packTerrainLayer3D,
  setTerrainLayers3D
} from './TerrainLayers3D.js';
export type {
  TerrainLayer3D,
  TerrainLayerMaps3D,
  TerrainLayerRule3D,
  TerrainLayersMaterialOptions3D,
  TerrainLayersSettings3D,
  TerrainWeights3D,
  TerrainWeightsOptions3D
} from './TerrainLayers3D.js';

// Indirect light: half-float environments, light probes and reflection probes.
export { BakeTask3D, type BakeProgress3D } from './BakeTask3D.js';
export {
  createLiveRays3D,
  createRayBudget3D,
  type RayTier3D,
  type RayBudget3D,
  type RayBudgetOptions3D,
  type LiveRayOptions3D,
  type LiveRayHost3D,
  type LiveRayView3D,
  type LiveRayStats3D,
  type LiveRays3D
} from './LiveRays3D.js';
export {
  BAKE3D_LIMITS,
  captureRayScene3D,
  type BakeSceneOptions3D,
  type BakeHit3D,
  type RayScene3D
} from './BakeGeometry3D.js';
export { HdrCubeTexture3D, createHdrCubeTexture3D, startHdrCubeTexture3D } from './EnvironmentMap3D.js';
export type { HdrCubeLevel3D, HdrCubeOptions3D } from './EnvironmentMap3D.js';
export { SkyLight3D } from './SkyLight3D.js';
export { LIGHT_PROBES3D_LIMITS, LightProbeVolume3D, startLightProbeBake3D } from './LightProbes3D.js';
export type { LightProbeBakeOptions3D, LightProbeVolumeOptions3D, ProbeSun3D } from './LightProbes3D.js';
export {
  REFLECTION_PROBES3D_LIMITS,
  ReflectionProbe3D,
  type ReflectionProbeOptions3D
} from './ReflectionProbe3D.js';
export { IndirectLight3D } from './IndirectLight3D.js';
export { createLightMapGeometry3D, type LightMapUvOptions3D } from './LightMapUv3D.js';
export { bakeLightMap3D, type LightMapBakeOptions3D, type LightMapBakeResult3D } from './LightMapBake3D.js';
