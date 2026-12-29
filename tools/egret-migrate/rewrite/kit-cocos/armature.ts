// Characters with bones, as an `ArmatureDisplay` of Cocos Creator 3.8 shows them:
//
//   const hero = armature(ui, cast, { in: yard, centerX: 0, bottom: 40, rig: rigOf('actor-hero'), clip: 'idle' });
//   hero.actor.play('attack', { times: 1, then: 'idle' });
//   picture(ui, { in: hero.socket('hand'), picture: 'sword', centerX: 0, centerY: 0 });
//
// It is a box as large as the node was. `hero.actor` does all that a figure can do: see `Actor` in `actor.ts`.
import type { SkinBox, SkinPartOptions, SkinUi } from '@egret/2d';
import { Actor, Cast, type Rig } from './actor.ts';
import { isShown } from './frame.ts';

/** A box that goes with a bone. */
interface Socket {
  readonly actor: Actor;
  readonly bone: string;
  readonly box: SkinBox;
}
/**
 * Puts a box where its bone is. A node of Cocos cannot lean: on a bone that does, it takes a way between the two sides, as
 * the engine works that out. One that is turned over is so from side to side.
 */
function follow({ actor, bone, box }: Socket): void {
  const [a, b, c, d, x, y] = actor.boneMatrix(bone),
    wide = a * d < b * c ? -Math.hypot(a, b) : Math.hypot(a, b),
    high = Math.hypot(c, d),
    isFlat = wide * high === 0,
    across = isFlat ? 1 : (a / wide + d / high) / 2,
    down = isFlat ? 0 : (b / wide - c / high) / 2,
    along = across > 0 ? 1 - down ** 2 / (1 + across) : across,
    size = Math.hypot(along, down);
  Object.assign(box, { x: actor.x + x, y: actor.y + y, scaleX: wide * size, scaleY: high * size });
  box.rotation = (Math.atan2(down, along) * 180) / Math.PI;
}

/**
 * The clock of all figures, which the frame steps: they move after every `update` and before the timers, and what hangs on
 * their bones follows after every `lateUpdate`. As in the original, one that is hidden rests and goes on where it was.
 */
export class Armatures extends Cast {
  readonly order = Infinity;
  readonly #sockets = new Set<Socket>();

  override update(seconds: number): void {
    const passed = this.paused ? 0 : seconds * this.speed,
      shown = [...this.actors].filter(isShown);
    for (const actor of shown) actor.step(passed);
    // What is told of one may change another, so all have moved by then.
    for (const actor of shown) if (!actor.isDisposed) actor.tell();
  }
  lateUpdate(): void {
    for (const one of this.#sockets)
      if (one.box.isDisposed) this.#sockets.delete(one);
      else if (isShown(one.actor)) follow(one);
  }
  /** @internal */
  hang(socket: Socket): void {
    this.#sockets.add(socket);
    follow(socket);
  }
}

export interface Armature extends SkinBox {
  readonly actor: Actor;
  /**
   * A box that goes with a bone, turned and scaled as that is: what is put in it hangs there, before the figure. A bone has
   * one, whoever asks for it.
   */
  readonly socket: (bone: string) => SkinBox;
}
export interface ArmatureOptions extends SkinPartOptions {
  readonly rig: Rig;
  /** What it plays from the beginning. Without one it stands as it was drawn. */
  readonly clip?: string;
  /** How often it plays that: 0 for ever, and as its skeleton says unless given. */
  readonly times?: number;
  readonly speed?: number;
  readonly tint?: number;
  /** Where in the box its own point lies, from the left and from the top, as shares: in the middle unless given. */
  readonly origin?: readonly [x: number, y: number];
}
export function armature(ui: SkinUi, cast: Armatures, options: ArmatureOptions): Armature {
  const { rig, clip, times, speed = 1, tint, origin: [across, down] = [0.5, 0.5], ...place } = options,
    actor = cast.add(new Actor(rig)),
    sockets = new Map<string, SkinBox>(),
    box = Object.assign(ui.box(place), {
      actor,
      socket(bone: string): SkinBox {
        const known = sockets.get(bone);
        if (known !== undefined && !known.isDisposed) return known;
        const made = ui.box({ in: box, width: 0, height: 0, name: bone });
        sockets.set(bone, made);
        cast.hang({ actor, bone, box: made });
        return made;
      }
    }),
    stand = (): void => void Object.assign(actor, { x: box.area.width * across, y: box.area.height * down });
  actor.speed = speed;
  if (tint !== undefined) actor.paint(tint);
  if (clip !== undefined) actor.play(clip, times === undefined ? {} : { times });
  box.addChildAt(actor, 0);
  box.onSize(stand);
  stand();
  return box;
}
