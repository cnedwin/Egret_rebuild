// SPDX-License-Identifier: Apache-2.0
/**
 * The names of Cocos Creator 3.8 that tell something about a game, and how they hang together. TypeScript reads a game
 * with it, as the declarations of the editor do not come with a project. It is written for that alone: whatever is not
 * named here is `any`, and nothing can be built with it.
 */
declare module 'cc' {
  type Answer = (...given: any[]) => any;
  type Kind<T> = abstract new (...given: any[]) => T;

  export class EventTarget {
    on(type: any, answer: Answer, target?: any, more?: any): any;
    once(type: any, answer: Answer, target?: any, more?: any): any;
    off(type: any, answer?: Answer, target?: any, more?: any): void;
    targetOff(target: any): void;
    emit(type: any, ...given: any[]): void;
    [name: string]: any;
  }
  export class CCObject {
    name: string;
    readonly isValid: boolean;
    destroy(): boolean;
    [name: string]: any;
  }
  export class Asset extends CCObject {
    readonly uuid: string;
    addRef(): Asset;
    decRef(autoRelease?: boolean): Asset;
  }

  // Nodes and scenes

  export enum NodeEventType {
    TOUCH_START,
    TOUCH_MOVE,
    TOUCH_END,
    TOUCH_CANCEL,
    MOUSE_DOWN,
    MOUSE_MOVE,
    MOUSE_UP,
    MOUSE_WHEEL,
    MOUSE_ENTER,
    MOUSE_LEAVE,
    TRANSFORM_CHANGED,
    SIZE_CHANGED,
    ANCHOR_CHANGED,
    COLOR_CHANGED,
    CHILD_ADDED,
    CHILD_REMOVED,
    PARENT_CHANGED,
    NODE_DESTROYED,
    LAYER_CHANGED,
    SIBLING_ORDER_CHANGED,
    ACTIVE_IN_HIERARCHY_CHANGED,
    MOBILITY_CHANGED,
    ACTIVE_CHANGED,
    COMPONENT_ADDED,
    COMPONENT_REMOVED
  }
  export class Node extends CCObject {
    static EventType: typeof NodeEventType;
    constructor(name?: string);
    active: boolean;
    readonly activeInHierarchy: boolean;
    parent: Node | null;
    readonly children: Node[];
    readonly components: Component[];
    readonly scene: Scene;
    layer: number;
    position: Vec3;
    worldPosition: Vec3;
    rotation: Quat;
    eulerAngles: Vec3;
    angle: number;
    scale: Vec3;
    on(type: any, answer: Answer, target?: any, capture?: any): any;
    once(type: any, answer: Answer, target?: any, capture?: any): any;
    off(type: any, answer?: Answer, target?: any, capture?: any): void;
    targetOff(target: any): void;
    emit(type: any, ...given: any[]): void;
    dispatchEvent(event: Event): void;
    getComponent<T extends Component>(kind: Kind<T>): T | null;
    getComponent(name: string): any;
    getComponents<T extends Component>(kind: Kind<T>): T[];
    getComponentInChildren<T extends Component>(kind: Kind<T>): T | null;
    getComponentInChildren(name: string): any;
    getComponentsInChildren<T extends Component>(kind: Kind<T>): T[];
    addComponent<T extends Component>(kind: Kind<T>): T;
    addComponent(name: string): any;
    removeComponent(component: any): void;
    getChildByName(name: string): Node | null;
    getChildByPath(path: string): Node | null;
    addChild(child: Node): void;
    insertChild(child: Node, index: number): void;
    removeChild(child: Node): void;
    removeAllChildren(): void;
    removeFromParent(): void;
    destroyAllChildren(): void;
    setParent(parent: Node | null, keepsPlace?: boolean): void;
    getSiblingIndex(): number;
    setSiblingIndex(index: number): void;
    setPosition(x: any, y?: number, z?: number): void;
    setWorldPosition(x: any, y?: number, z?: number): void;
    setScale(x: any, y?: number, z?: number): void;
    setRotationFromEuler(x: any, y?: number, z?: number): void;
    getPosition(out?: Vec3): Vec3;
    getWorldPosition(out?: Vec3): Vec3;
    getScale(out?: Vec3): Vec3;
  }
  export class Scene extends Node {}
  export class Component extends CCObject {
    node: Node;
    enabled: boolean;
    readonly enabledInHierarchy: boolean;
    getComponent<T extends Component>(kind: Kind<T>): T | null;
    getComponent(name: string): any;
    getComponents<T extends Component>(kind: Kind<T>): T[];
    getComponentInChildren<T extends Component>(kind: Kind<T>): T | null;
    getComponentInChildren(name: string): any;
    getComponentsInChildren<T extends Component>(kind: Kind<T>): T[];
    addComponent<T extends Component>(kind: Kind<T>): T;
    addComponent(name: string): any;
    schedule(answer: Answer, interval?: number, repeat?: number, delay?: number): void;
    scheduleOnce(answer: Answer, delay?: number): void;
    unschedule(answer: Answer): void;
    unscheduleAllCallbacks(): void;
    protected __preload?(): void;
    protected onLoad?(): void;
    protected start?(): void;
    protected onEnable?(): void;
    protected onDisable?(): void;
    protected onDestroy?(): void;
    protected update?(seconds: number): void;
    protected lateUpdate?(seconds: number): void;
    protected onRestore?(): void;
    resetInEditor?(): void;
    onFocusInEditor?(): void;
    onLostFocusInEditor?(): void;
  }
  export class EventHandler {
    target: Node | null;
    component: string;
    handler: string;
    customEventData: string;
    static emitEvents(events: EventHandler[], ...given: any[]): void;
    emit(given: any[]): void;
    [name: string]: any;
  }
  export class Event {
    readonly type: string;
    target: any;
    currentTarget: any;
    propagationStopped: boolean;
    [name: string]: any;
  }
  export class EventTouch extends Event {}
  export class EventMouse extends Event {}
  export class EventKeyboard extends Event {}
  export class EventAcceleration extends Event {}
  export class EventGamepad extends Event {}
  export class Touch {
    [name: string]: any;
  }
  export function instantiate<T>(original: T): T;
  export function find(path: string, from?: Node): Node | null;
  export function isValid(value: any, isStrict?: boolean): boolean;
  export class NodePool {
    constructor(answer?: any);
    put(node: Node): void;
    get(...given: any[]): Node | null;
    size(): number;
    clear(): void;
    [name: string]: any;
  }
  export class Pool<T = any> {
    constructor(...given: any[]);
    alloc(): T;
    free(value: T): void;
    [name: string]: any;
  }

  // Values

  export class Vec2 {
    constructor(x?: any, y?: number);
    x: number;
    y: number;
    length(): number;
    [name: string]: any;
  }
  export class Vec3 {
    constructor(x?: any, y?: number, z?: number);
    static distance(one: any, other: any): number;
    x: number;
    y: number;
    z: number;
    length(): number;
    [name: string]: any;
  }
  export class Vec4 {
    constructor(x?: any, y?: number, z?: number, w?: number);
    [name: string]: any;
  }
  export class Quat {
    constructor(x?: any, y?: number, z?: number, w?: number);
    [name: string]: any;
  }
  export class Mat4 {
    [name: string]: any;
  }
  export class Size {
    constructor(width?: any, height?: number);
    width: number;
    height: number;
    [name: string]: any;
  }
  export class Rect {
    constructor(x?: any, y?: number, width?: number, height?: number);
    x: number;
    y: number;
    width: number;
    height: number;
    [name: string]: any;
  }
  export class Color {
    constructor(r?: any, g?: number, b?: number, a?: number);
    r: number;
    g: number;
    b: number;
    a: number;
    [name: string]: any;
  }
  export function v2(x?: any, y?: number): Vec2;
  export function v3(x?: any, y?: number, z?: number): Vec3;
  export function size(width?: any, height?: number): Size;
  export function rect(x?: any, y?: number, width?: number, height?: number): Rect;
  export function color(r?: any, g?: number, b?: number, a?: number): Color;
  export const math: any;
  export const misc: any;
  export const js: any;
  export const macro: any;
  export const _decorator: any;
  export const CCInteger: any;
  export const CCFloat: any;
  export const CCBoolean: any;
  export const CCString: any;
  export function Enum<T>(values: T): T;
  export function randomRange(least: number, most: number): number;
  export function randomRangeInt(least: number, most: number): number;
  export function random(): number;
  export function lerp(from: number, to: number, ratio: number): number;
  export function clamp(value: number, least: number, most: number): number;
  export function clamp01(value: number): number;
  export function log(...given: any[]): void;
  export function warn(...given: any[]): void;
  export function error(...given: any[]): void;

  // What a player sees

  export class UITransform extends Component {
    contentSize: Size;
    width: number;
    height: number;
    anchorX: number;
    anchorY: number;
    anchorPoint: Vec2;
    priority: number;
    setContentSize(width: any, height?: number): void;
    setAnchorPoint(x: any, y?: number): void;
    getBoundingBox(): Rect;
    getBoundingBoxToWorld(): Rect;
    convertToNodeSpaceAR(place: Vec3, out?: Vec3): Vec3;
    convertToWorldSpaceAR(place: Vec3, out?: Vec3): Vec3;
  }
  export { UITransform as UITransformComponent };
  export class UIOpacity extends Component {
    opacity: number;
  }
  export class UIRenderer extends Component {
    color: Color;
    customMaterial: Material | null;
  }
  export { UIRenderer as Renderable2D, UIRenderer as UIRenderable, UIRenderer as RenderComponent };
  export class Sprite extends UIRenderer {
    spriteFrame: SpriteFrame | null;
    grayscale: boolean;
    fillRange: number;
    fillStart: number;
    type: number;
    sizeMode: number;
  }
  export { Sprite as SpriteComponent };
  export class Label extends UIRenderer {
    string: string;
    fontSize: number;
    lineHeight: number;
    font: Font | null;
    overflow: number;
  }
  export { Label as LabelComponent };
  export class LabelOutline extends Component {}
  export class LabelShadow extends Component {}
  export class RichText extends Component {
    string: string;
  }
  export { RichText as RichTextComponent };
  export class Graphics extends UIRenderer {
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    bezierCurveTo(...given: number[]): void;
    quadraticCurveTo(...given: number[]): void;
    arc(...given: any[]): void;
    ellipse(...given: number[]): void;
    circle(...given: number[]): void;
    rect(...given: number[]): void;
    roundRect(...given: number[]): void;
    fillRect(...given: number[]): void;
    close(): void;
    fill(): void;
    stroke(): void;
    clear(): void;
  }
  export { Graphics as GraphicsComponent };
  export class Mask extends Component {
    type: number;
    inverted: boolean;
  }
  export { Mask as MaskComponent };
  export class Canvas extends Component {}
  export class Widget extends Component {
    updateAlignment(): void;
  }
  export { Widget as WidgetComponent };
  export class Layout extends Component {
    updateLayout(force?: boolean): void;
  }
  export { Layout as LayoutComponent };
  export class SafeArea extends Component {}
  export class BlockInputEvents extends Component {}
  export class Camera extends Component {
    orthoHeight: number;
    screenToWorld(place: Vec3, out?: Vec3): Vec3;
    worldToScreen(place: Vec3, out?: Vec3): Vec3;
    convertToUINode(place: Vec3, node: Node, out?: Vec3): Vec3;
  }
  export { Camera as CameraComponent };
  export class MotionStreak extends Component {}

  // What a player touches

  export namespace Button {
    enum EventType {
      CLICK
    }
    enum Transition {
      NONE,
      COLOR,
      SPRITE,
      SCALE
    }
  }
  export class Button extends Component {
    clickEvents: EventHandler[];
    interactable: boolean;
  }
  export { Button as ButtonComponent };
  export namespace Toggle {
    enum EventType {
      TOGGLE
    }
  }
  export class Toggle extends Button {
    isChecked: boolean;
    checkEvents: EventHandler[];
  }
  export { Toggle as ToggleComponent };
  export class ToggleContainer extends Component {
    checkEvents: EventHandler[];
  }
  export class Slider extends Component {
    progress: number;
    slideEvents: EventHandler[];
  }
  export class ProgressBar extends Component {
    progress: number;
  }
  export namespace ScrollView {
    enum EventType {
      SCROLL_TO_TOP,
      SCROLL_TO_BOTTOM,
      SCROLL_TO_LEFT,
      SCROLL_TO_RIGHT,
      SCROLLING,
      BOUNCE_BOTTOM,
      BOUNCE_LEFT,
      BOUNCE_RIGHT,
      BOUNCE_TOP,
      SCROLL_ENDED,
      TOUCH_UP,
      SCROLL_ENG_WITH_THRESHOLD,
      SCROLL_BEGAN
    }
  }
  export class ScrollView extends Component {
    content: Node | null;
    scrollEvents: EventHandler[];
    scrollToTop(seconds?: number, eases?: boolean): void;
    scrollToBottom(seconds?: number, eases?: boolean): void;
    scrollToLeft(seconds?: number, eases?: boolean): void;
    scrollToRight(seconds?: number, eases?: boolean): void;
    scrollToOffset(offset: Vec2, seconds?: number, eases?: boolean): void;
    stopAutoScroll(): void;
  }
  export { ScrollView as ScrollViewComponent };
  export namespace PageView {
    enum EventType {
      PAGE_TURNING
    }
  }
  export class PageView extends ScrollView {
    pageEvents: EventHandler[];
    scrollToPage(index: number, seconds?: number): void;
    addPage(page: Node): void;
  }
  export namespace EditBox {
    enum EventType {
      EDITING_DID_BEGAN,
      EDITING_DID_ENDED,
      TEXT_CHANGED,
      EDITING_RETURN
    }
  }
  export class EditBox extends Component {
    string: string;
    placeholder: string;
    maxLength: number;
    inputMode: number;
    inputFlag: number;
    returnType: number;
    focus(): void;
    setFocus(): void;
    blur(): void;
  }
  export { EditBox as EditBoxComponent };
  export namespace Input {
    enum EventType {
      TOUCH_START,
      TOUCH_MOVE,
      TOUCH_END,
      TOUCH_CANCEL,
      MOUSE_DOWN,
      MOUSE_MOVE,
      MOUSE_UP,
      MOUSE_WHEEL,
      MOUSE_LEAVE,
      KEY_DOWN,
      KEY_PRESSING,
      KEY_UP,
      DEVICEMOTION,
      GAMEPAD_INPUT,
      GAMEPAD_CHANGE,
      HANDLE_INPUT,
      HANDLE_POSE_INPUT
    }
  }
  export class Input extends EventTarget {
    setAccelerometerEnabled(isOn: boolean): void;
    setAccelerometerInterval(milliseconds: number): void;
  }
  export const input: Input;
  export const systemEvent: Input;
  export { Input as SystemEvent };
  export enum SystemEventType {
    TOUCH_START,
    TOUCH_MOVE,
    TOUCH_END,
    TOUCH_CANCEL,
    MOUSE_DOWN,
    MOUSE_MOVE,
    MOUSE_UP,
    MOUSE_WHEEL,
    MOUSE_ENTER,
    MOUSE_LEAVE,
    KEY_DOWN,
    KEY_UP,
    DEVICEMOTION
  }
  export const KeyCode: any;

  // What moves

  export function tween<T extends object = any>(target?: T): Tween<T>;
  export class Tween<T extends object = any> {
    constructor(target?: T | null);
    static stopAll(): void;
    static stopAllByTag(tag: number, target?: object): void;
    static stopAllByTarget(target?: object): void;
    tag(tag: number): this;
    to(seconds: number, props: any, options?: any): this;
    by(seconds: number, props: any, options?: any): this;
    set(props: any): this;
    delay(seconds: number): this;
    call(answer: Answer, target?: any, more?: any): this;
    sequence(...motions: Tween<any>[]): this;
    parallel(...motions: Tween<any>[]): this;
    repeat(times: number, motion?: Tween<any>): this;
    repeatForever(motion?: Tween<any>): this;
    reverseTime(motion?: any): this;
    union(from?: number): this;
    then(motion: Tween<any>): this;
    hide(): this;
    show(): this;
    removeSelf(): this;
    target(target: any): Tween<any>;
    clone(target?: any): Tween<any>;
    start(at?: number): this;
    stop(): this;
    [name: string]: any;
  }
  export class TweenSystem {
    static readonly instance: TweenSystem;
    readonly ActionManager: any;
    [name: string]: any;
  }
  export const easing: any;
  export namespace Animation {
    enum EventType {
      PLAY,
      STOP,
      PAUSE,
      RESUME,
      LASTFRAME,
      FINISHED
    }
  }
  export class Animation extends Component {
    clips: (AnimationClip | null)[];
    defaultClip: AnimationClip | null;
    playOnLoad: boolean;
    play(name?: string): void;
    crossFade(name: string, seconds?: number): void;
    pause(): void;
    resume(): void;
    stop(): void;
    getState(name: string): AnimationState;
    createState(clip: AnimationClip, name?: string): AnimationState;
    addClip(clip: AnimationClip, name?: string): AnimationState;
    on(type: any, answer: Answer, target?: any, more?: any): any;
    once(type: any, answer: Answer, target?: any, more?: any): any;
    off(type: any, answer?: Answer, target?: any): void;
  }
  export { Animation as AnimationComponent };
  export class AnimationState {
    readonly clip: AnimationClip;
    name: string;
    speed: number;
    time: number;
    wrapMode: number;
    repeatCount: number;
    delay: number;
    readonly duration: number;
    play(): void;
    pause(): void;
    resume(): void;
    stop(): void;
    setTime(seconds: number): void;
    sample(): any;
    [name: string]: any;
  }
  export class AnimationClip extends Asset {
    static WrapMode: any;
    readonly duration: number;
    speed: number;
    wrapMode: number;
  }
  export class SkeletalAnimation extends Animation {}
  export class ParticleSystem extends Component {
    play(): void;
    pause(): void;
    stop(): void;
    clear(): void;
  }
  export { ParticleSystem as ParticleSystemComponent };
  export class ParticleSystem2D extends Component {
    resetSystem(): void;
    stopSystem(): void;
  }
  export namespace animation {
    class AnimationController extends Component {
      setValue(name: string, value: any): void;
      getValue(name: string): any;
    }
  }
  export namespace sp {
    class Skeleton extends Component {
      animation: string;
      loop: boolean;
      timeScale: number;
      paused: boolean;
      setAnimation(track: number, name: string, loop?: boolean): any;
      addAnimation(track: number, name: string, loop?: boolean, delay?: number): any;
      setSkin(name: string): void;
      setAttachment(slot: string, attachment: string): void;
      setMix(from: string, to: string, seconds: number): void;
      clearTrack(track: number): void;
      clearTracks(): void;
      setToSetupPose(): void;
      setStartListener(answer: Answer): void;
      setInterruptListener(answer: Answer): void;
      setEndListener(answer: Answer): void;
      setDisposeListener(answer: Answer): void;
      setCompleteListener(answer: Answer): void;
      setEventListener(answer: Answer): void;
    }
    class SkeletonData extends Asset {}
  }
  export namespace dragonBones {
    class ArmatureDisplay extends UIRenderer {
      dragonAsset: DragonBonesAsset | null;
      armatureName: string;
      animationName: string;
      timeScale: number;
      playTimes: number;
      _armature: Armature;
      playAnimation(name: string, times?: number): any;
      armature(): Armature;
      on(type: any, answer: Answer, target?: any): void;
      once(type: any, answer: Answer, target?: any): void;
      off(type: any, answer?: Answer, target?: any): void;
      addEventListener(type: any, answer: Answer, target?: any): void;
      removeEventListener(type: any, answer: Answer, target?: any): void;
    }
    class DragonBonesAsset extends Asset {}
    class DragonBonesAtlasAsset extends Asset {}
    class Armature {
      animation: Animation;
      getBone(name: string): Bone;
      getSlot(name: string): Slot;
      [name: string]: any;
    }
    class Animation {
      timeScale: number;
      play(name?: string, times?: number): any;
      stop(name?: string): void;
      fadeIn(name: string, ...more: any[]): any;
      gotoAndPlayByTime(name: string, ...more: any[]): any;
      gotoAndPlayByFrame(name: string, ...more: any[]): any;
      gotoAndPlayByProgress(name: string, ...more: any[]): any;
      gotoAndStopByTime(name: string, time?: number): any;
      gotoAndStopByFrame(name: string, frame?: number): any;
      gotoAndStopByProgress(name: string, progress?: number): any;
      [name: string]: any;
    }
    class Bone {
      offset: Transform;
      global: Transform;
      visible: boolean;
      invalidUpdate(): void;
      [name: string]: any;
    }
    class Slot {
      displayIndex: number;
      displayController: string | null;
      display: any;
      visible: boolean;
      invalidUpdate(): void;
      [name: string]: any;
    }
    class Transform {
      x: number;
      y: number;
      rotation: number;
      skew: number;
      scaleX: number;
      scaleY: number;
    }
    class EventObject {
      static readonly START: string;
      static readonly LOOP_COMPLETE: string;
      static readonly COMPLETE: string;
      static readonly FADE_IN: string;
      static readonly FADE_IN_COMPLETE: string;
      static readonly FADE_OUT: string;
      static readonly FADE_OUT_COMPLETE: string;
      static readonly FRAME_EVENT: string;
      static readonly SOUND_EVENT: string;
      type: string;
      name: string;
      [name: string]: any;
    }
  }
  type TiledProperties = Record<string, string | number>;
  interface TiledObject {
    id: number | string;
    name: string;
    type: number;
    x: number;
    y: number;
    width: number;
    height: number;
    offset: Vec2;
    rotation: number;
    visible: boolean;
    gid: number;
    text: string;
    points: { x: number; y: number }[];
    polylinePoints: { x: number; y: number }[] | null;
    properties: TiledProperties;
    [name: string]: any;
  }
  export class TiledMap extends Component {
    tmxAsset: TiledMapAsset | null;
    enableCulling: boolean;
    getMapSize(): Size;
    getTileSize(): Size;
    getMapOrientation(): number;
    getLayers(): TiledLayer[];
    getLayer(name: string): TiledLayer | null;
    getObjectGroups(): TiledObjectGroup[];
    getObjectGroup(name: string): TiledObjectGroup | null;
    getProperties(): TiledProperties;
    getProperty(name: string): string | number;
    getPropertiesForGID(gid: number): TiledProperties | undefined;
    enableTexelOffset(enable: boolean): void;
  }
  export class TiledLayer extends UIRenderer {
    enableCulling: boolean;
    getLayerName(): string;
    setLayerName(name: string): void;
    getLayerSize(): Size;
    getMapTileSize(): Size;
    getLayerOrientation(): number | null;
    getProperties(): TiledProperties | undefined;
    getProperty(name: string): string | number;
    getPositionAt(x: any, y?: number): Vec2 | null;
    getTileGIDAt(x: number, y: number): number | null;
    getTileFlagsAt(x: number, y: number): number | null;
    setTileGIDAt(gid: number, x: number, y: number, flags?: number): void;
    setTilesGIDAt(gids: number[], column: number, row: number, columns: number): void;
    getTiledTileAt(x: number, y: number, create?: boolean): TiledTile | null;
    setTiledTileAt(x: number, y: number, tile: TiledTile | null): TiledTile | null;
    addUserNode(node: Node): boolean;
    removeUserNode(node: Node): boolean;
    destroyUserNode(node: Node): void;
    updateViewPort(x: number, y: number, width: number, height: number): void;
  }
  export class TiledObjectGroup extends Component {
    readonly offset: Vec2;
    getGroupName(): string | undefined;
    getPositionOffset(): Vec2 | undefined;
    getObjects(): TiledObject[];
    getObject(name: string): TiledObject | null;
    getProperties(): TiledProperties | undefined;
    getProperty(name: string): string | number;
  }
  export class TiledTile extends Component {
    x: number;
    y: number;
    grid: number;
    updateInfo(): void;
  }
  export class TiledMapAsset extends Asset {}

  // What a player hears

  export namespace AudioSource {
    enum EventType {
      STARTED,
      ENDED
    }
  }
  export class AudioSource extends Component {
    clip: AudioClip | null;
    loop: boolean;
    playOnAwake: boolean;
    volume: number;
    currentTime: number;
    readonly duration: number;
    readonly playing: boolean;
    play(): void;
    pause(): void;
    stop(): void;
    playOneShot(clip: AudioClip, volume?: number): void;
  }
  export { AudioSource as AudioSourceComponent };
  export class AudioClip extends Asset {
    getDuration(): number;
  }
  export namespace VideoPlayer {
    enum EventType {
      META_LOADED,
      READY_TO_PLAY,
      PLAYING,
      PAUSED,
      STOPPED,
      COMPLETED,
      CLICKED,
      ERROR
    }
  }
  export class VideoPlayer extends Component {
    play(): void;
    pause(): void;
    resume(): void;
    stop(): void;
  }
  export class WebView extends Component {
    url: string;
  }

  // What bumps

  export enum Contact2DType {
    BEGIN_CONTACT,
    END_CONTACT,
    PRE_SOLVE,
    POST_SOLVE
  }
  export class Collider2D extends Component {
    on(type: any, answer: Answer, target?: any): any;
    once(type: any, answer: Answer, target?: any): any;
    off(type: any, answer?: Answer, target?: any): void;
  }
  export class BoxCollider2D extends Collider2D {}
  export class CircleCollider2D extends Collider2D {}
  export class PolygonCollider2D extends Collider2D {}
  export class RigidBody2D extends Component {
    linearVelocity: Vec2;
    angularVelocity: number;
    gravityScale: number;
    applyForce(...given: any[]): void;
    applyForceToCenter(...given: any[]): void;
    applyTorque(...given: any[]): void;
    applyLinearImpulse(...given: any[]): void;
    applyLinearImpulseToCenter(...given: any[]): void;
    applyAngularImpulse(...given: any[]): void;
  }
  export class PhysicsSystem2D extends EventTarget {
    static readonly instance: PhysicsSystem2D;
    enable: boolean;
    gravity: Vec2;
    raycast(...given: any[]): any;
    testPoint(place: Vec2): Collider2D[];
    testAABB(area: Rect): Collider2D[];
  }
  export class Collider extends Component {
    on(type: any, answer: Answer, target?: any, more?: any): any;
    once(type: any, answer: Answer, target?: any): any;
    off(type: any, answer?: Answer, target?: any): any;
  }
  export class BoxCollider extends Collider {}
  export class SphereCollider extends Collider {}
  export class CapsuleCollider extends Collider {}
  export class MeshCollider extends Collider {}
  export class RigidBody extends Component {
    setLinearVelocity(value: Vec3): void;
    setAngularVelocity(value: Vec3): void;
    applyForce(...given: any[]): void;
    applyImpulse(...given: any[]): void;
    applyTorque(...given: any[]): void;
  }
  export class PhysicsSystem {
    static readonly instance: PhysicsSystem;
    enable: boolean;
    gravity: Vec3;
    raycast(...given: any[]): boolean;
    raycastClosest(...given: any[]): boolean;
    [name: string]: any;
  }

  // The game, its scenes and its files

  export class Game extends EventTarget {
    static readonly EVENT_HIDE: string;
    static readonly EVENT_SHOW: string;
    static readonly EVENT_PAUSE: string;
    static readonly EVENT_RESUME: string;
    static readonly EVENT_LOW_MEMORY: string;
    static readonly EVENT_CLOSE: string;
    static readonly EVENT_RESTART: string;
    static readonly EVENT_GAME_INITED: string;
    static readonly EVENT_ENGINE_INITED: string;
    static readonly EVENT_RENDERER_INITED: string;
    frameRate: number | string;
    canvas: HTMLCanvasElement | null;
    pause(): void;
    resume(): void;
    restart(): Promise<void>;
    end(): void;
    addPersistRootNode(node: Node): void;
    removePersistRootNode(node: Node): void;
  }
  export const game: Game;
  export class Director extends EventTarget {
    static readonly instance: Director;
    static readonly EVENT_BEFORE_SCENE_LOADING: string;
    static readonly EVENT_BEFORE_SCENE_LAUNCH: string;
    static readonly EVENT_AFTER_SCENE_LAUNCH: string;
    static readonly EVENT_BEFORE_UPDATE: string;
    static readonly EVENT_AFTER_UPDATE: string;
    static readonly EVENT_BEFORE_DRAW: string;
    static readonly EVENT_AFTER_DRAW: string;
    static readonly EVENT_BEFORE_PHYSICS: string;
    static readonly EVENT_AFTER_PHYSICS: string;
    static readonly EVENT_BEGIN_FRAME: string;
    static readonly EVENT_END_FRAME: string;
    loadScene(name: string, answer?: Answer, more?: Answer): boolean;
    preloadScene(name: string, ...given: any[]): void;
    runScene(scene: any, ...given: any[]): void;
    runSceneImmediate(scene: any, ...given: any[]): void;
    getScene(): Scene | null;
    getScheduler(): Scheduler;
    addPersistRootNode(node: Node): void;
    removePersistRootNode(node: Node): void;
    pause(): void;
    resume(): void;
    isPaused(): boolean;
    getTotalTime(): number;
    getDeltaTime(): number;
  }
  export const director: Director;
  export class Scheduler {
    schedule(answer: Answer, target: any, interval: number, repeat?: number, delay?: number, paused?: boolean): void;
    unschedule(answer: Answer, target: any): void;
    unscheduleAll(): void;
    unscheduleAllForTarget(target: any): void;
    setTimeScale(scale: number): void;
    [name: string]: any;
  }
  export namespace AssetManager {
    class Bundle {
      readonly name: string;
      load(path: any, ...given: any[]): any;
      loadDir(path: string, ...given: any[]): any;
      loadScene(name: string, ...given: any[]): any;
      preload(path: any, ...given: any[]): any;
      preloadDir(path: string, ...given: any[]): any;
      preloadScene(name: string, ...given: any[]): any;
      get<T = any>(path: string, kind?: any): T | null;
      release(path: string, kind?: any): void;
      releaseAll(): void;
      getInfoWithPath(path: string, kind?: any): any;
      getDirWithPath(path: string, kind?: any): any[];
      [name: string]: any;
    }
  }
  export class AssetManager {
    readonly bundles: any;
    readonly assets: any;
    loadBundle(name: string, ...given: any[]): any;
    getBundle(name: string): AssetManager.Bundle | null;
    removeBundle(bundle: AssetManager.Bundle): void;
    loadRemote(address: string, ...given: any[]): any;
    loadAny(given: any, ...more: any[]): any;
    preloadAny(given: any, ...more: any[]): any;
    releaseAsset(asset: Asset): void;
    releaseAll(): void;
    [name: string]: any;
  }
  export const assetManager: AssetManager;
  export const resources: AssetManager.Bundle;
  export const loader: any;
  export class ImageAsset extends Asset {}
  export class Texture2D extends Asset {}
  export class RenderTexture extends Asset {}
  export class SpriteFrame extends Asset {
    texture: any;
    readonly rect: Rect;
    readonly originalSize: Size;
  }
  export class SpriteAtlas extends Asset {
    getSpriteFrame(name: string): SpriteFrame | null;
    getSpriteFrames(): (SpriteFrame | null)[];
  }
  export class Prefab extends Asset {
    readonly data: any;
  }
  export class SceneAsset extends Asset {}
  export class Font extends Asset {}
  export class TTFFont extends Font {}
  export class BitmapFont extends Font {}
  export class JsonAsset extends Asset {
    json: any;
  }
  export class TextAsset extends Asset {
    text: string;
  }
  export class BufferAsset extends Asset {
    buffer(): ArrayBuffer;
  }
  export class EffectAsset extends Asset {}
  export class Material extends Asset {
    setProperty(name: string, value: any, pass?: number): void;
    getProperty(name: string, pass?: number): any;
    initialize(given: any): void;
  }
  export class MeshRenderer extends Component {
    mesh: any;
    material: Material | null;
    getMaterial(index: number): Material | null;
    getMaterialInstance(index: number): any;
    setMaterial(material: Material | null, index: number): void;
  }
  export class SkinnedMeshRenderer extends MeshRenderer {}
  export class Mesh extends Asset {}

  // The device

  export class View extends EventTarget {
    setDesignResolutionSize(width: number, height: number, policy: any): void;
    getDesignResolutionSize(): Size;
    getVisibleSize(): Size;
    getVisibleOrigin(): Vec2;
    getFrameSize(): Size;
    getCanvasSize(): Size;
    getScaleX(): number;
    getScaleY(): number;
    getViewportRect(): Rect;
    getResolutionPolicy(): any;
    setResolutionPolicy(policy: any): void;
    setResizeCallback(answer: Answer | null): void;
    setOrientation(orientation: number): void;
    resizeWithBrowserSize(isOn: boolean): void;
  }
  export const view: View;
  export const ResolutionPolicy: any;
  export namespace screen {
    const windowSize: Size;
    const devicePixelRatio: number;
    const resolution: Size;
    const orientation: any;
    function fullScreen(): boolean;
    function supportsFullScreen(): boolean;
    function requestFullScreen(element?: any, answer?: any): Promise<any>;
    function exitFullScreen(): Promise<any>;
    function on(type: any, answer: Answer, target?: any): any;
    function once(type: any, answer: Answer, target?: any): any;
    function off(type: any, answer?: Answer, target?: any): void;
  }
  export namespace sys {
    const localStorage: Storage;
    const language: string;
    const languageCode: string;
    const os: string;
    const osVersion: string;
    const osMainVersion: number;
    const platform: string;
    const browserType: string;
    const browserVersion: string;
    const isNative: boolean;
    const isMobile: boolean;
    const isBrowser: boolean;
    const isLittleEndian: boolean;
    const Language: any;
    const OS: any;
    const Platform: any;
    const BrowserType: any;
    const NetworkType: any;
    const Feature: any;
    function getNetworkType(): any;
    function getBatteryLevel(): number;
    function getSafeAreaRect(symmetric?: boolean): Rect;
    function openURL(address: string): void;
    function now(): number;
    function garbageCollect(): void;
    function hasFeature(feature: any): boolean;
    function restartVM(): void;
  }
  export namespace native {
    const reflection: { callStaticMethod(...given: any[]): any };
    const bridge: any;
    const jsbBridgeWrapper: any;
    const fileUtils: any;
    const copyTextToClipboard: any;
  }
  export const profiler: any;
  export const Layers: any;
  export const geometry: any;
  export const gfx: any;
  export const utils: any;
  export const primitives: any;
  export const VERSION: string;
}

declare module 'cc/env' {
  export const EDITOR: boolean;
  export const PREVIEW: boolean;
  export const BUILD: boolean;
  export const DEV: boolean;
  export const DEBUG: boolean;
  export const JSB: boolean;
  export const NATIVE: boolean;
  export const HTML5: boolean;
  export const MINIGAME: boolean;
  export const WECHAT: boolean;
  export const WECHAT_MINI_PROGRAM: boolean;
  export const BYTEDANCE: boolean;
  export const XIAOMI: boolean;
  export const ALIPAY: boolean;
  export const TAOBAO: boolean;
  export const TAOBAO_MINIGAME: boolean;
  export const OPPO: boolean;
  export const VIVO: boolean;
  export const HUAWEI: boolean;
  export const HONOR: boolean;
  export const MIGU: boolean;
  export const COCOSPLAY: boolean;
  export const OPEN_HARMONY: boolean;
  export const ANDROID: boolean;
  export const IOS: boolean;
  export const MAC: boolean;
  export const WINDOWS: boolean;
  export const LINUX: boolean;
  export const OHOS: boolean;
  export const RUNTIME_BASED: boolean;
}
