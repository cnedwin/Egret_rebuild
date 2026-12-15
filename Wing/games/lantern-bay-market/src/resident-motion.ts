import type { Guest } from './state.ts'

// At the counter the steamer lip sits 16 units to the right of the keeper.
export const keeperOffsetX=-35

// The painted residents face right. Grip coordinates follow the raised hand,
// book, basket or instrument in a 29 x 45 portrait, relative to the feet.
type Manner = { step:number; rise:number; sway:number; bow:number; hop:number; grip:[number,number] }
const ordinary:Manner={step:12,rise:1.4,sway:2.2,bow:6,hop:0,grip:[9,-15]}
const manners=new Map<string,Manner>([
  ['boatman',     {step:13,rise:1.0,sway:2.5,bow:7,hop:0,grip:[8,-13]}],
  ['bookbinder',  {step:12,rise:1.1,sway:1.5,bow:9,hop:0,grip:[8,-12]}],
  ['courier',     {step:10,rise:2.0,sway:3.3,bow:4,hop:2,grip:[11,-19]}],
  ['papercutter', {step:14,rise:.85,sway:1.7,bow:5,hop:0,grip:[9,-16]}],
  ['kiteflyer',   {step:10,rise:2.5,sway:3.8,bow:3,hop:4,grip:[11,-19]}],
  ['musician',    {step:13,rise:1.6,sway:3.1,bow:6,hop:1,grip:[7,-12]}],
])

function ease(t:number) {
  const x=Math.max(0,Math.min(1,t))
  return x*x*(3-2*x)
}

/** A visit's street clock survives saves. Only the idle sway needs the scene clock on the title screen. */
export function residentMotion(guest:Guest,streetMs:number,clock:number,speed:number,calm:boolean) {
  const style=manners.get(guest.id)??ordinary
  const leaving=guest.phase==='leaving',waiting=guest.phase==='waiting'
  const age=waiting?0:Math.max(0,streetMs-guest.startedAt)
  // The first leg down to the road can be vertical. Its direction flag
  // alone would turn the boatman to the right, then back to the left.
  const right=leaving && guest.entry==='west'
  const turn=right ? (calm?1:ease((age-280)/220)) : 0
  const facing=waiting?-1:leaving?(turn<.5?-1:1):guest.direction
  const stride=age*speed*Math.PI/(1000*style.step)
  const walk=calm||waiting?0:leaving?ease((age-260)/260):ease((guest.endsAt-streetMs)/180)
  const breath=waiting&&!calm?Math.sin(clock*2.1+guest.visit):0
  const receive=leaving&&!calm
  const nod=receive?ease(age/170)*(1-ease((age-170)/240)):0
  const joy=receive?ease((age-100)/160)*(1-ease((age-380)/260)):0
  const joyLift=joy?ease((age-100)/540)*13:0
  // Ruo offers the steamer, then draws it back as the guest takes the parcel.
  const catchBeat=receive?ease((age-190)/110)*(1-ease((age-300)/170)):0
  const keeperBow=receive?ease(age/100)*(1-ease((age-150)/150))-.25*catchBeat:0
  const hop=style.hop*catchBeat
  const lift=walk*style.rise*Math.sin(stride)**2+hop
  const angle=calm?0:walk*style.sway*Math.cos(stride)+breath*style.sway*.4-nod*style.bow

  // Receive at the steamer, settle into the hand and trail the next step.
  // Keep the parcel outside the mirrored pose so a turn cannot teleport it.
  const offerX=keeperOffsetX+16
  // Briefly share the weight at the rim before the parcel settles in the grip.
  const take=receive ? .46*ease((age-56)/64)+.54*ease((age-152)/96) : 1
  const [gripX,gripY]=style.grip
  const parcelX=offerX+take*(gripX*(2*turn-1)-offerX)
  const parcelY=-20+take*(20+gripY)-3*Math.sin(take*Math.PI)-lift*.65
  const parcelAngle=calm?0:12*(1-take)-6*nod+walk*6*Math.sin(stride-.45)
  const parcelAlpha=leaving?(calm?1:ease(age/90)):0
  return { facing,angle,lift,joy,joyLift,keeperBow,parcelX,parcelY,parcelAngle,parcelAlpha }
}
