// SPDX-License-Identifier: Apache-2.0
// Original layered bird study. The local edition and an AI fan use exactly the
// same feather, joint and motion compiler, with no external images or SVG input.
import { animate, unfold } from './rig-craft.mjs';
export function phoenixPlan(prompt = '', style) {
  const hot = /火凤|火焰|烈焰|赤红|朱雀|fire|flame/i.test(prompt);
  const [ink, dark, mid, ice, pearl, gold] =
    style?.palette ??
    (hot
      ? ['#511832', '#962344', '#e74627', '#ffae31', '#fff3b2', '#ffcd64']
      : ['#142052', '#223182', '#3174ce', '#54e8ef', '#dbffff', '#ffcd64']);
  const white = '#fffef7';
  const rainbow = /七彩|彩虹|虹彩|彩色|rainbow/i.test(prompt);
  const scheme =
    style?.plumes ??
    (rainbow
      ? [ice, '#4299ff', '#7167ef', '#c472ff', '#fa83ba', '#ffb969', '#9bf7bb']
      : [ice, mid, hot ? '#ff8030' : '#8b89fc', ice]);
  const fan = (count, base, tips, width, curve, eye = false, far = false) => ({
    // Vary the envelope without moving the covered roots away from the shoulders.
    count: style ? (eye ? style.train : style.primaries - Number(far)) : count,
    base,
    tips: style
      ? tips.map(([x, y], i) =>
          [
            Math.round(x + (eye ? 16 : far ? -1 : 1) * style.sweep * (eye ? i - 1 : 12)),
            Math.round(y + style.sweep * (eye ? -22 : 20) * (i - 1))
          ].map((v, axis) => Math.max(1, Math.min(axis ? 599 : 799, v)))
        )
      : tips,
    width,
    curve: curve * (1 + (style?.sweep ?? 0) * 0.6),
    eye,
    colors: far ? [dark, mid, scheme[2]] : scheme,
    shade: ink,
    light: far ? ice : pearl
  });
  const parts = [];
  function layer(name, parent, x, y, paths, extra = {}) {
    parts.push({ name, parent, pivot: [x, y], paths, ...extra });
  }
  const fill = (d, fill, opacity = 1) => ({ d, fill, opacity });
  const grad = (d, fill, gradient, stroke = ink, lineWidth = 2.3) => ({ d, fill, gradient, stroke, lineWidth });
  const gem = (x, y, w, h, col = gold) =>
    grad(
      'M' +
        x +
        ' ' +
        (y - h) +
        ' Q' +
        (x + w) +
        ' ' +
        y +
        ' ' +
        x +
        ' ' +
        (y + h) +
        ' Q' +
        (x - w) +
        ' ' +
        y +
        ' ' +
        x +
        ' ' +
        (y - h) +
        ' Z',
      white,
      [x, y - h, x, y + h, col, dark],
      ink,
      1.6
    );
  // The far wing exits behind the neck. The shoulder covers the bases through a complete upstroke.
  layer(
    'wing_right',
    'body',
    426,
    268,
    [
      grad(
        'M398 274 Q459 168 525 155 Q580 143 614 118 Q641 158 626 194 Q606 249 522 260 L552 242 Q495 284 425 292 Z',
        ice,
        [558, 140, 527, 262, mid, ink]
      ),
      fill('M432 258 Q478 183 591 162 Q524 188 522 199 Q480 202 432 258 Z', pearl),
      fill('M447 266 Q556 206 606 178 Q577 215 507 240 L519 222 Z', ice, 0.78),
      fill('M566 163 Q615 138 655 72 Q634 148 581 173 Z', pearl)
    ],
    {
      fan: fan(
        10,
        [
          [589, 146],
          [575, 208]
        ],
        [
          [694, 25],
          [799, 98],
          [685, 263]
        ],
        54,
        -0.31,
        false,
        true
      )
    }
  );
  layer(
    'tail',
    'body',
    359,
    320,
    [
      grad('M398 322 Q334 395 255 402 L271 381 Q189 411 119 388 Q236 370 281 329 Q327 296 398 310 Z', ink, [
        355,
        314,
        241,
        394,
        mid,
        pearl
      ]),
      fill('M359 327 Q301 400 200 386 Q281 373 359 327 Z', ice),
      fill('M338 321 Q252 370 177 358 Q246 379 338 321 Z', gold)
    ],
    {
      fan: fan(
        9,
        [
          [298, 337],
          [346, 355]
        ],
        [
          [34, 391],
          [51, 555],
          [338, 567]
        ],
        48,
        -0.72,
        true
      )
    }
  );
  layer(
    'ribbon',
    'tail',
    321,
    354,
    [
      grad(
        'M335 345 C256 519 130 412 69 560 C80 485 134 465 206 446 Q257 438 320 343 Z',
        dark,
        [314, 368, 89, 544, ice, pearl],
        mid,
        1.5
      ),
      fill('M313 376 C219 489 136 422 69 560 C128 424 220 471 313 376 Z', white)
    ],
    { bend: [197, 456, 73, 548] }
  );
  layer(
    'train',
    'tail',
    342,
    342,
    [
      grad('M324 330 C362 385 419 453 333 556 C402 454 332 412 301 359 Z', pearl, [323, 358, 359, 525, ice, dark]),
      fill('M329 387 Q389 409 376 477 Q374 429 329 387 Z', gold)
    ],
    { bend: [367, 453, 340, 546] }
  );
  layer('talon_far', 'body', 404, 317, [
    grad('M425 318 Q422 361 399 372 L386 392 L395 362 L376 373 L405 347 L405 319 Z', gold, [410, 330, 396, 388, ink])
  ]);
  layer('body', null, 400, 290, [
    grad(
      'M275 332 C330 330 320 264 410 252 Q473 216 481 257 C496 327 416 362 359 342 L370 363 Q338 354 320 340 L264 354 Z',
      white,
      [423, 252, 409, 345, ice, dark]
    ),
    fill('M305 329 Q400 291 466 267 Q423 330 323 341 L348 327 Z', mid),
    fill('M307 330 Q370 273 428 278 L370 312 L387 287 Z', pearl),
    fill('M349 337 Q450 326 477 277 Q463 329 410 344 L418 333 Z', ice),
    fill('M323 310 Q387 266 416 259 Q360 264 323 310 Z', gold)
  ]);
  layer('talon', 'body', 391, 326, [
    grad('M401 326 Q400 345 380 359 L364 382 L373 359 L354 365 L371 350 Q379 346 381 329 Z', gold, [
      391,
      329,
      365,
      371,
      mid,
      ink
    ]),
    fill('M373 354 L391 336 L383 354 L363 372 Z', pearl)
  ]);
  layer('neck', 'body', 443, 273, [
    grad('M412 283 Q431 273 429 227 Q425 185 477 177 L505 199 C465 230 510 296 425 324 L442 303 L407 307 Z', white, [
      455,
      211,
      487,
      299,
      pearl,
      mid
    ]),
    fill('M446 222 C420 278 513 258 417 318 Q467 281 426 267 Z', mid),
    fill('M467 195 C391 221 480 272 386 295 Q444 269 417 243 Q396 208 467 195 Z', ice),
    fill('M430 241 Q475 268 467 292 Q484 273 430 241 Z', ink, 0.64),
    fill('M446 239 Q484 278 476 243 Q477 290 446 239 Z', gold),
    gem(451, 277, 15, 23, ice)
  ]);
  layer(
    'crest',
    'head',
    472,
    185,
    [
      grad('M486 187 C446 140 395 201 361 101 Q415 160 463 140 L436 120 Q493 128 506 178 Z', dark, [
        384,
        135,
        493,
        170,
        ice,
        pearl
      ]),
      fill('M485 167 Q426 175 400 149 Q449 164 476 154 Z', white),
      fill('M497 164 Q482 142 450 113 Q499 133 497 164 Z', gold),
      fill('M457 171 Q413 193 387 163 Q422 208 477 181 Z', mid)
    ],
    { bend: [430, 153, 371, 109] }
  );
  layer('beak', 'head', 511, 193, [
    grad('M507 190 Q522 211 554 196 L533 200 L511 181 Z', gold, [517, 186, 536, 206, ink])
  ]);
  layer('head', 'neck', 474, 204, [
    grad(
      'M443 214 L453 196 L430 199 Q453 182 456 164 L437 142 L487 156 Q515 149 533 175 L527 197 Q492 230 458 220 L467 208 L425 227 Z',
      pearl,
      [484, 155, 470, 226, ice, mid]
    ),
    fill('M445 215 Q506 191 526 172 Q512 210 474 201 L481 193 Z', ink),
    fill('M435 195 Q466 186 499 163 L468 184 L490 178 L459 199 Z', white),
    grad(
      'M519 186 Q539 158 570 189 Q557 182 540 196 L513 195 Z',
      white,
      [548, 173, 534, 195, gold, '#b85738'],
      ink,
      2.4
    ),
    fill('M529 183 Q531 179 536 181 L529 185 Z', ink),
    fill('M474 178 Q495 192 522 175 Q512 212 474 178 Z', ink),
    fill('M491 186 L515 180 Q511 198 491 186 Z', gold),
    gem(506, 186, 5, 5, ink),
    fill('M509 183 L507 187 L504 184 Z', white),
    fill('M486 174 Q503 175 533 164 Q514 182 486 174 Z', white),
    gem(510, 165, 9, 14),
    fill('M462 209 Q496 215 519 196 Q496 223 462 209 Z', pearl)
  ]);

  layer(
    'wing_left',
    'body',
    383,
    274,
    [
      grad(
        'M412 280 C382 157 299 191 239 96 Q222 155 251 197 L223 183 Q211 226 273 264 L241 268 Q289 303 365 299 L352 310 Q413 316 412 280 Z',
        pearl,
        [304, 146, 283, 292, ice, dark]
      ),
      fill('M397 253 C320 164 289 210 227 83 Q239 184 326 209 L300 191 Z', white),
      fill('M254 152 Q267 202 342 222 Q265 225 224 147 L248 167 L225 115 Z', mid),
      fill('M381 282 Q339 216 258 216 L301 236 L254 231 Q289 269 351 272 Z', dark),
      fill('M368 292 Q330 304 236 268 Q252 291 272 291 L250 297 Q311 316 368 292 Z', ice),
      fill('M232 216 L297 245 Q263 242 232 216 Z', pearl)
    ],
    {
      fan: fan(
        11,
        [
          [271, 167],
          [292, 248]
        ],
        [
          [123, 28],
          [5, 105],
          [115, 314]
        ],
        51,
        0.39
      )
    }
  );
  const shields = [];
  for (let i = 0; i < 7; i++) {
    const x = 233 + i * 20,
      y = 181 + i * 14 - Math.round(9 * Math.sin(i * 0.83));
    shields.push(
      grad(
        'M' +
          x +
          ' ' +
          y +
          ' Q' +
          (x + 24) +
          ' ' +
          (y + 12) +
          ' ' +
          (x + 52) +
          ' ' +
          (y + 25) +
          ' Q' +
          (x + 42) +
          ' ' +
          (y + 58) +
          ' ' +
          x +
          ' ' +
          y +
          ' Z',
        white,
        [x, y, x + 44, y + 38, ice, mid],
        ink,
        1.4
      )
    );
  }
  layer('coverts', 'wing_left', 367, 267, [
    ...shields,
    grad('M410 281 Q392 209 319 207 Q350 232 383 257 L332 245 Q363 292 410 281 Z', ice, [351, 219, 377, 282, mid, ink]),
    fill('M414 289 Q388 226 329 214 Q389 224 414 289 Z', gold),
    gem(387, 267, 24, 19, gold),
    gem(387, 267, 11, 10, ice)
  ]);
  const clip = (name, duration, loop, frames) => ({
    name,
    duration: duration / (style?.tempo ?? 1),
    loop,
    keys: frames.map(([at, lift, wing, neck, trail, lean, reach = 0, jaw = 0]) => ({
      at,
      pose: {
        body: { y: lift, x: reach, rotate: lean },
        wing_left: { rotate: -wing * (style?.stroke ?? 1) },
        wing_right: { rotate: wing * 0.86 * (style?.stroke ?? 1) },
        neck: { rotate: neck },
        head: { rotate: -neck * 0.46 - lean * 0.68 },
        tail: { rotate: trail },
        train: { rotate: -trail * 0.61 },
        ribbon: { rotate: trail * 0.36 },
        crest: { rotate: trail * 0.57 },
        coverts: { rotate: wing * 0.18 },
        beak: { rotate: -jaw },
        talon: { rotate: -wing * 0.7 },
        talon_far: { rotate: -wing * 0.45 }
      }
    }))
  });
  return {
    title: style?.title ?? (hot ? '赤霄 · 凤凰' : '霁雪 · 凤凰'),
    width: 800,
    height: 600,
    parts,
    clips: [
      clip('idle', 3.4, true, [
        [0.17, 9, 5, 3, -3, 1],
        [0.36, 14, 2, 1, -5, 2],
        [0.58, 2, -4, -4, -1, 0],
        [0.78, -9, -2, -1, 6, -2],
        [0.92, -5, 1, 1, 3, -1]
      ]),
      clip('move', 1.18, true, [
        [0.16, -7, 16, 4, 1, 3],
        [0.34, 4, -7, -4, -7, 1],
        [0.49, 20, -26, -8, -3, -3],
        [0.68, 26, -8, -3, 6, -2],
        [0.86, 9, 6, 2, 7, 1]
      ]),
      clip('attack', 1.28, false, [
        [0.22, 15, 10, 12, 7, 9, -32],
        [0.35, 26, 16, 14, 8, 12, -41],
        [0.5, -8, -16, -18, -12, -16, 72, 17],
        [0.58, -11, -21, -13, -16, -14, 84, 16],
        [0.72, 8, -6, 1, 6, -6, 43, 5],
        [0.86, 5, 4, 4, 7, 2, -7]
      ]),
      clip('hit', 0.66, false, [
        [0.12, 7, -12, 11, -4, 13, -36],
        [0.34, -8, 9, 7, -8, 7, -28],
        [0.64, -14, 2, -4, 6, -4, 5],
        [0.86, 2, -2, 3, 2, 1]
      ]),
      clip('rise', 1.6, false, [
        [0.2, -30, 14, -9, 8, -8],
        [0.45, 46, -21, 12, -16, 18],
        [0.62, 67, -4, 10, -14, 15],
        [0.82, 19, 7, 3, 6, 3]
      ]),
      clip('dive', 1.32, false, [
        [0.26, 31, 11, 6, 9, 4, -22],
        [0.48, 3, 18, -12, -10, -18, 14],
        [0.63, -46, 12, -8, -17, -25, 53],
        [0.85, -7, -18, 4, 10, 2, 6]
      ]),
      clip('land', 1.73, false, [
        [0.27, 18, -15, 6, 4, 9, -8],
        [0.53, -32, 14, -10, 15, -3, 6],
        [0.74, -6, -12, 4, -5, 3, 3],
        [0.88, 2, 3, 2, 4, 2]
      ])
    ]
  };
}
export function localPhoenix(prompt) {
  const plan = phoenixPlan(prompt);
  const parts = unfold(plan.parts);
  return { ...plan, parts, clips: animate(parts, plan.clips).map(c => ({ ...c, units: 'world' })) };
}
