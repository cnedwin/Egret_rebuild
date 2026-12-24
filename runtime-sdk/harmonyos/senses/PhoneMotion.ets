// SPDX-License-Identifier: Apache-2.0
import type common from '@ohos.app.ability.common';
import sensor from '@ohos.sensor';
import { PhoneSense, SenseAnswer, SenseFeed, SenseQuestion, SenseReply } from './PhoneSenses';

/** Milliseconds between two events, as the browsers of phones have it. */
const INTERVAL = 16;
const RATE: sensor.Options = { interval: INTERVAL * 1000000 };

/** The axes and the units are those of a page: x to the right, y to the top and z out of the screen. */
interface MotionAnswer extends SenseAnswer {
  interval: number;
  /** The quaternion that turns the axes of the phone into those of the earth: east, north and up. */
  turned?: number[];
  acceleration?: number[];
  gravity?: number[];
  spin?: number[];
}

export class PhoneMotion implements PhoneSense {
  readonly name: string = 'motion';
  private readonly reply: SenseReply;
  private readonly feed: SenseFeed;
  private isMoving: boolean = false;
  private turned: number[] | undefined = undefined;
  private acceleration: number[] | undefined = undefined;
  private spin: number[] | undefined = undefined;
  private readonly onTurned = (value: sensor.RotationVectorResponse): void => {
    this.turned = [value.x, value.y, value.z, value.w];
    if (!this.isMoving) this.publish();
  };
  private readonly onAcceleration = (value: sensor.LinearAccelerometerResponse): void => {
    this.acceleration = [value.x, value.y, value.z];
  };
  private readonly onSpin = (value: sensor.GyroscopeResponse): void => { this.spin = [value.x, value.y, value.z]; };
  // This one has a value for each event, and the others are as new as they are by then.
  private readonly onGravity = (value: sensor.AccelerometerResponse): void => { this.publish([value.x, value.y, value.z]); };

  constructor(_context: common.UIAbilityContext, reply: SenseReply) {
    this.reply = reply;
    this.feed = new SenseFeed(reply);
  }
  ask(request: number, question: SenseQuestion): void {
    if (question.stop === true) {
      this.stop();
      this.reply(request, true, 'true');
      return;
    }
    const after = question.after ?? 0;
    if (after === 0) {
      this.stop();
      this.begin(question.orientation === true, question.motion === true);
    }
    this.feed.answer(request, after);
  }
  cancel(request: number): void { this.feed.cancel(request); }
  stop(): void {
    this.isMoving = false;
    this.turned = this.acceleration = this.spin = undefined;
    this.feed.clear();
    try { sensor.off(sensor.SensorId.ROTATION_VECTOR, this.onTurned); } catch { /* It was not on. */ }
    try { sensor.off(sensor.SensorId.LINEAR_ACCELEROMETER, this.onAcceleration); } catch { /* It was not on. */ }
    try { sensor.off(sensor.SensorId.GYROSCOPE, this.onSpin); } catch { /* It was not on. */ }
    try { sensor.off(sensor.SensorId.ACCELEROMETER, this.onGravity); } catch { /* It was not on. */ }
  }
  resume(): void { /* A game asks for this frame by frame, so it is not loading any more and asks anew. */ }
  /** A device may lack each of these. An event has nothing of one that it lacks, as in a page. */
  private begin(orientation: boolean, motion: boolean): void {
    this.isMoving = motion;
    if (orientation) {
      try { sensor.on(sensor.SensorId.ROTATION_VECTOR, this.onTurned, RATE); } catch { /* Not in this device. */ }
    }
    if (!motion) return;
    try { sensor.on(sensor.SensorId.LINEAR_ACCELEROMETER, this.onAcceleration, RATE); } catch { /* Not in this device. */ }
    try { sensor.on(sensor.SensorId.GYROSCOPE, this.onSpin, RATE); } catch { /* Not in this device. */ }
    try { sensor.on(sensor.SensorId.ACCELEROMETER, this.onGravity, RATE); } catch { this.isMoving = false; }
  }
  private publish(gravity?: number[]): void {
    const answer: MotionAnswer = {
      at: 0, interval: INTERVAL, turned: this.turned, acceleration: this.acceleration, gravity: gravity, spin: this.spin
    };
    this.feed.publish(answer);
  }
}
