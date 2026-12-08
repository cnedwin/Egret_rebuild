type Lesson='throttle'|'steer'|'brake'|'drift'|'item';
export function lessonFor(done:Record<Lesson,boolean>,s:{finished:boolean;held:boolean;speed:number;bend:number;drifting:boolean;grounded:boolean;minDrift:number}):Lesson|undefined{
  if(s.finished)return;
  if(s.held && !done.item)return 'item';
  if(!done.throttle && s.speed<1)return 'throttle';
  if(!s.grounded)return;
  if(!done.steer && s.bend>.014)return 'steer';
  if(!done.drift && s.speed>=s.minDrift && (s.drifting || s.bend>.022))return 'drift';
  if(!done.brake && s.speed>8 && s.bend>.04)return 'brake';
}

export type DrivingLessons=Record<Lesson,boolean>;
export function finishedLessons(done:Partial<DrivingLessons>){
  return !!(done.throttle && done.steer && done.brake && done.drift && done.item);
}
