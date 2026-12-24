// SPDX-License-Identifier: Apache-2.0
import abilityAccessCtrl from '@ohos.abilityAccessCtrl';
import type common from '@ohos.app.ability.common';
import type { BusinessError } from '@ohos.base';
import geoLocationManager from '@ohos.geoLocationManager';
import { PhoneSense, SenseAnswer, SenseFeed, SenseQuestion, SenseReply } from './PhoneSenses';

/** The codes of a page. */
const DENIED = 1, UNAVAILABLE = 2;
/** The system says so of a call without the permission. */
const NO_PERMISSION = 201;

interface PermissionAnswer {
  granted: boolean;
}
interface PlaceAnswer extends SenseAnswer {
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  timestamp?: number;
  altitude?: number;
  altitudeAccuracy?: number;
  heading?: number;
  speed?: number;
  error?: number;
  message?: string;
}

export class PhoneLocation implements PhoneSense {
  readonly name: string = 'location';
  private readonly context: common.UIAbilityContext;
  private readonly reply: SenseReply;
  private readonly feed: SenseFeed;
  private isWanted: boolean = false;
  private isExact: boolean = false;
  private isOn: boolean = false;
  private readonly onPlace = (place: geoLocationManager.Location): void => {
    // The system has a zero for what it does not know, such as the height of a place that the network gave.
    const accuracy = place.altitudeAccuracy ?? 0;
    const answer: PlaceAnswer = {
      at: 0, latitude: place.latitude, longitude: place.longitude, accuracy: place.accuracy, timestamp: place.timeStamp,
      altitude: accuracy > 0 || place.altitude !== 0 ? place.altitude : undefined,
      altitudeAccuracy: accuracy > 0 ? accuracy : undefined,
      heading: place.speed > 0 ? place.direction : undefined,
      speed: place.speed > 0 || (place.speedAccuracy ?? 0) > 0 ? place.speed : undefined
    };
    this.feed.publish(answer);
  };
  private readonly onError = (cause: geoLocationManager.LocationError): void => {
    const denied = cause === geoLocationManager.LocationError.LOCATING_FAILED_LOCATION_PERMISSION_DENIED;
    this.fail(denied ? DENIED : UNAVAILABLE, 'The phone does not know where it is');
  };

  constructor(context: common.UIAbilityContext, reply: SenseReply) {
    this.context = context;
    this.reply = reply;
    this.feed = new SenseFeed(reply);
  }
  ask(request: number, question: SenseQuestion): void {
    if (question.permission === true) {
      this.permit(request);
      return;
    }
    const after = question.after ?? 0, isOver = question.stop === true;
    if (isOver || after === 0) {
      this.stop();
      this.feed.clear();
      this.isWanted = !isOver;
      this.isExact = question.highAccuracy === true;
      this.resume();
    }
    if (isOver) this.reply(request, true, 'true');
    else this.feed.answer(request, after);
  }
  cancel(request: number): void { this.feed.cancel(request); }
  stop(): void {
    this.isOn = false;
    try { geoLocationManager.off('locationError', this.onError); } catch { /* It was not on. */ }
    try { geoLocationManager.off('locationChange', this.onPlace); } catch { /* It was not on. */ }
  }
  resume(): void {
    if (!this.isWanted || this.isOn) return;
    this.isOn = true;
    const request: geoLocationManager.ContinuousLocationRequest = {
      interval: 1,
      locationScenario: this.isExact ? geoLocationManager.UserActivityScenario.NAVIGATION :
        geoLocationManager.UserActivityScenario.DAILY_LIFE_SERVICE
    };
    try {
      geoLocationManager.on('locationError', this.onError);
      geoLocationManager.on('locationChange', request, this.onPlace);
    } catch (error) {
      const cause = error as BusinessError;
      this.fail(cause.code === NO_PERMISSION ? DENIED : UNAVAILABLE, cause.message);
    }
  }
  /** The system asks its user the first time, and from then on tells what the answer was. */
  private async permit(request: number): Promise<void> {
    try {
      const result = await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(this.context,
        ['ohos.permission.APPROXIMATELY_LOCATION', 'ohos.permission.LOCATION']);
      const answer: PermissionAnswer = { granted: result.authResults.indexOf(0) !== -1 };
      this.reply(request, true, JSON.stringify(answer));
    } catch (error) { this.reply(request, false, String(error)); }
  }
  private fail(code: number, message: string): void {
    const answer: PlaceAnswer = { at: 0, error: code, message: message };
    this.feed.publish(answer);
  }
}
