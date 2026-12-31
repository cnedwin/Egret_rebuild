// SPDX-License-Identifier: Apache-2.0
// Foot positions in actor space, in metres. Action clocks never depend on the draw rate.
export const extraMoves = ['brake', 'turn', 'crouch', 'wave', 'point', 'guard', 'hit', 'jump', 'meditate', 'hold'];
const curve = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const span = (t, a, b) => curve((t - a) / (b - a));
const pulse = (t, a, b, c, d) => span(t, a, b) - span(t, c, d);
const { sin, cos, PI } = Math;
export function cue(name, time, scale, thin, motor = false) {
  if (!extraMoves.includes(name)) return null;
  const t =
    time % (name === 'turn' ? 4.2 : name === 'wave' ? 3.6 : name === 'guard' ? 2.65 : name === 'hit' ? 2.37 : 3.3);
  const quiet = 0.007 * sin(t * 3.9),
    signal = sin(t * 4.5);
  let x = 0,
    down = 0.016,
    z = 0,
    angle = 0,
    tilt = 0,
    twist = 0,
    bend = 0,
    nod = 0,
    look = 0,
    open = 0,
    stride = 0,
    rotate = 0;
  let arm = 0,
    stroke = 0,
    air = 0,
    flight = 0;
  if (name === 'jump') {
    const v = time % 2.15;
    const crouch = pulse(v, 0.06, 0.31, 0.31, 0.494),
      landing = pulse(v, 1.03, 1.19, 1.23, 1.68);
    flight = Math.max(0, Math.min(0.54, v - 0.49));
    // A motor already moved the root. Keep the leg tuck without adding
    // the authored vertical trajectory a second time.
    air = motor ? 0 : 4.905 * flight * (0.54 - flight);
    arm = pulse(v, 0.226, 0.6, 0.82, 1.225);
    stroke = crouch + landing;
    down = 0.012 + 0.142 * stroke - air;
    z = -0.048 * stroke;
    tilt = 0.41 * stroke + 0.18 * arm;
    twist = 0.121 * arm;
    nod = -0.19 * stroke - 0.14 * arm;
    open = 0.019;
  } else if (name === 'meditate') {
    arm = 1;
    down = 0;
    tilt = 0.031 + quiet;
    nod = 0.117 + quiet;
    look = 0.011 * signal;
  } else if (name === 'hold') {
    arm = 0.88;
    down = 0.045 + 0.003 * signal;
    angle = 0.146;
    twist = 0.028;
    look = -angle;
    stride = 0.123;
    open = 0.024;
    tilt = 0.024;
  } else if (name === 'wave') {
    arm = pulse(t, 0.08, 0.66, 2.36, 3.01);
    stroke = arm * sin((t - 0.56) * 8.1) * pulse(t, 0.4, 0.8, 2.22, 2.57);
    x = 0.015 * arm;
    angle = 0.058 * arm;
    twist = 0.13 * arm;
    bend = -0.045 * arm;
    nod = -0.07 * arm + 0.08 * arm * sin(3.8 * t);
    look = -0.12 * arm;
  } else if (name === 'point') {
    arm = pulse(t, 0.11, 0.76, 2.26, 2.96);
    const lead = pulse(t, 0, 0.38, 2.3, 2.88);
    stroke = pulse(t, 0.4, 0.89, 1.21, 2.08);
    x = -0.017 * arm;
    angle = -0.083 * arm;
    twist = -0.16 * arm;
    look = -0.27 * lead;
    tilt = 0.067 * stroke;
    nod = -0.072 * lead;
  } else if (name === 'guard') {
    const press = pulse(t, 0.36, 0.68, 0.81, 1.41),
      shift = pulse(t, 1.33, 1.76, 1.85, 2.55);
    arm = 0.8 + 0.2 * press;
    stroke = press;
    x = 0.018 * (shift - press);
    down = 0.075 + 0.038 * press + 0.009 * shift;
    z = 0.04 * (shift - press);
    angle = 0.19 + 0.08 * press;
    tilt = 0.12 + 0.071 * press;
    twist = 0.1 - 0.145 * press;
    nod = -0.09;
    look = -angle - twist;
    open = 0.033;
    stride = 0.147;
  } else if (name === 'hit') {
    const impact = pulse(t, 0.34, 0.49, 0.5, 0.95),
      settle = pulse(t, 0.58, 0.99, 1.08, 1.91);
    arm = impact + 0.35 * settle;
    stroke = settle;
    x = -0.038 * impact + 0.018 * settle;
    down = 0.047 + 0.023 * impact + 0.066 * settle;
    z = -0.094 * impact;
    angle = -0.084 * impact;
    tilt = -0.25 * impact + 0.26 * settle;
    twist = -0.23 * impact + 0.078 * settle;
    bend = 0.086 * impact;
    nod = -0.13 * pulse(t, 0.38, 0.53, 0.55, 0.84) + 0.12 * settle;
    look = -0.14 * impact;
    open = 0.04;
    stride = 0.108;
  } else if (name === 'crouch') {
    arm = pulse(t, 0.16, 0.96, 2.08, 2.96);
    down = 0.025 + 0.276 * arm;
    z = -0.157 * arm;
    open = 0.066;
    tilt = arm * (0.51 + quiet);
    nod = -0.34 * arm;
    twist = 0.034 * signal * arm;
    look = 0.15 * signal * arm;
  } else if (name === 'turn') {
    // Unweight the stepping foot first. The eye and shoulder lead the two foot plants.
    const lead = pulse(t, 0.0, 0.55, 2.05, 2.61);
    rotate = pulse(t, 0.21, 1.08, 2.21, 3.08);
    const turn = lead - rotate;
    angle = -1.18 * rotate;
    twist = -0.36 * turn;
    look = -0.4 * turn;
    stroke = turn;
    x =
      0.023 *
      (sin((2 * PI * (t - 0.08)) / 1.22) * pulse(t, 0, 0.28, 0.94, 1.37) -
        sin((2 * PI * (t - 2.08)) / 1.22) * pulse(t, 2, 2.28, 2.94, 3.37));
    down = 0.023 + 0.016 * Math.abs(turn);
    tilt = 0.044 * Math.abs(turn);
  } else {
    // One recovery beat. Hold the final stance until the next request.
    const load = pulse(time, 0, 0.32, 0.37, 0.91),
      stop = 1 - span(time, 0.29, 0.86);
    arm = stop;
    stroke = load;
    x = -0.023 * load;
    down = 0.014 + 0.05 * stop + 0.04 * load;
    z = 0.072 * load;
    stride = -0.207 * stop;
    open = 0.017 * stop;
    angle = 0.082 * stop;
    twist = -0.144 * stop;
    tilt = 0.18 * stop - 0.24 * load;
    nod = -0.08 * stop + 0.09 * load;
  }
  function pose(b, hips) {
    b.hips.setPosition(x, name === 'meditate' ? 0.159 * scale : hips[1] - down * scale, z * scale);
    b.hips.setRotation(0, angle, 0);
    b.spine1.setRotation(tilt * 0.36, twist * 0.33, bend * 0.27);
    b.spine2.setRotation(tilt * 0.36, twist * 0.35, bend * 0.45);
    b.spine3.setRotation(tilt * 0.28 + quiet, twist * 0.32, bend * 0.28);
    b.neck2.setRotation(nod * 0.37, look * 0.35, 0);
    b.head.setRotation(nod * 0.63 + quiet, look * 0.65, -bend * 0.41);
  }
  function foot(at, s) {
    let a = 0,
      h = 0;
    if (name === 'meditate') {
      at[0] = -0.095 * s * scale;
      at[1] = (s > 0 ? 0.1 : 0.135) * scale;
      at[2] = (s > 0 ? 0.43 : 0.31) * scale;
      return s * 1.22;
    }
    if (name === 'jump') {
      const arch = (4 * flight * (0.54 - flight)) / (0.54 * 0.54);
      at[1] += air * scale + 0.223 * arch * (s > 0 ? 0.6 : 1) * scale;
      at[2] += arch * (s > 0 ? -0.219 : 0.222) * scale;
    }
    if (name === 'turn') {
      const step = s < 0 ? pulse(t, 0.19, 0.62, 2.67, 3.13) : pulse(t, 0.67, 1.13, 2.19, 2.62);
      a = -1.18 * step;
      h = 0.052 * sin(PI * step);
    }
    if (name === 'brake' && s > 0) {
      const step = span(time, 0.29, 0.74);
      h = 0.071 * sin(PI * step);
      at[2] -= 0.207 * scale * (1 - step - stopValue(time));
    }
    at[0] += s * open;
    at[2] += s * stride * scale;
    const x = at[0],
      z = at[2];
    at[0] = x * cos(a) + z * sin(a);
    at[2] = z * cos(a) - x * sin(a);
    at[1] += h * scale;
    return a;
  }
  function hands(limb, upperZ, lowerZ, rest, closed, spread) {
    const { sign: s, upper, fore, hand, digits } = limb;
    let shoulder = 0.045 + 0.017 * s,
      elbow = -0.27,
      side = upperZ + (thin ? 0.05 : 0.036),
      yaw = 0,
      roll = 0;
    let wrist = 0.09,
      twist = -s * 0.61,
      fan = -s * 0.084,
      grip = 0;
    const primary = s < 0;
    if (name === 'jump') {
      shoulder += 0.76 * stroke - arm * (primary ? -0.32 : 1.48);
      side += 0.15 * stroke + arm * 0.28;
      elbow -= arm * (primary ? 0.78 : 0.55);
      grip = 0.39 * arm;
    } else if (name === 'meditate') {
      shoulder = -0.25;
      elbow = -1.19;
      side += 0.09;
      wrist = 0.11;
      twist = -s * 1.29;
      fan = -s * 0.05;
      grip = 0.125;
    } else if (name === 'wave' && primary) {
      shoulder -= 1.09 * arm;
      side += 0.57 * arm;
      elbow -= 1.74 * arm;
      roll = 0.24 * arm - 0.24 * stroke;
      wrist -= 0.24 * arm;
      twist += 0.9 * arm;
      fan += 0.37 * stroke;
      grip = -0.69 * arm;
    } else if (name === 'point' && primary) {
      shoulder -= 1.32 * arm + 0.116 * stroke;
      yaw = -0.21 * arm;
      elbow += 0.068 * arm;
      side += 0.15 * arm;
      wrist -= 0.18 * arm;
      twist -= 0.43 * arm;
      grip = 0.71 * arm;
    } else if ((name === 'guard' || name === 'hold') && primary) {
      upper.setRotation(name === 'hold' ? -0.37 : -1.05 - 0.19 * stroke, 0.055, name === 'hold' ? 0.07 : -0.1);
      fore.setRotation(name === 'hold' ? -0.57 : -1.07, name === 'hold' ? -0.17 : 0.64 + 0.31 * stroke, 0.01);
      hand.setRotation(name === 'hold' ? 0.48 : 0.27, 0.04, 0.02);
      return; // existing grip already holds the sword
    } else if (name === 'guard') {
      shoulder = -0.49 - 0.13 * stroke;
      side += 0.17;
      elbow = -1.32 - 0.17 * stroke;
      yaw = -s * 0.23;
      roll = s * 0.13;
      grip = 0.21;
      wrist = -0.17;
      twist = -s * 0.17;
    } else if (name === 'hit') {
      shoulder -= 0.89 * arm + 0.31 * stroke;
      elbow -= 0.78 * arm;
      side += 0.45 * arm;
      grip = 0.45 * stroke - 0.48 * arm;
      fan += s * 0.28 * arm;
    } else if (name === 'crouch') {
      shoulder -= 0.71 * arm;
      elbow -= 0.68 * arm;
      side += 0.047 * arm;
      wrist += 0.074 * arm;
      twist -= s * 0.26 * arm;
      grip = 0.48 * arm;
    } else if (name === 'brake') {
      shoulder += s * 0.53 * arm - 0.14 * stroke;
      elbow -= 0.744 * arm;
      side += 0.29 * stroke;
      grip = 0.47 * arm;
    } else if (name === 'turn') {
      shoulder += s * 0.29 * stroke;
      elbow -= 0.15 * Math.abs(stroke);
      side += 0.062 * Math.abs(stroke);
    }
    upper.setRotation(shoulder, yaw, s * side);
    fore.setRotation(elbow, roll, s * lowerZ);
    hand.setRotation(wrist, twist, fan);
    for (let i = 0; i < 15; i++) {
      const index = i >= 3 && i <= 5,
        w = name === 'point' && primary && index ? -0.95 * arm : grip;
      const curl = rest[i] + (w < 0 ? rest[i] : closed[i] - rest[i]) * w;
      digits[i].setRotation(
        i < 3 ? [0.21, 0.16, 0.075][i] : i % 3 === 0 ? spread[i / 3] * (1 - w) : 0,
        i === 0 ? -s * 0.39 : 0,
        -s * curl
      );
    }
  }
  return { pose, foot, hands, angle, turn: name === 'turn', bend: arm, down, air };
}
function stopValue(time) {
  return 1 - span(time, 0.29, 0.86);
}
