// SPDX-License-Identifier: Apache-2.0
// A side-on grey wolf. All pieces share illustration coordinates. The long
// underlaps at the joints let the shins and paws turn independently.
type Point = [number, number];
type Part = { name: string; parent: string | null; pivot: Point; svg: string };
type Pose = Record<string, { x?: number; y?: number; rotate?: number; scaleY?: number }>;
const ink = '#172839';
const wool = '#e9e5d4';
const pearl = '#fff5d9';

function shape(fill: string, d: string, edge = 0) {
  return (
    '<path fill="' +
    fill +
    '" d="' +
    d +
    '"' +
    (edge ? ' stroke="' + ink + '" stroke-width="' + edge + '" stroke-linejoin="round"' : '') +
    '/>'
  );
}
function palette(far: boolean) {
  const colors = far
    ? ['#536272', '#374556', '#182536', '#a7b2af', '#556674']
    : ['#a6b6bd', '#63798b', '#314459', '#fff5db', '#abb9b9'];
  return (
    '<defs><linearGradient id="pelt" x2="25%" y2="100%"><stop stop-color="' +
    colors[0] +
    '"/><stop offset=".55" stop-color="' +
    colors[1] +
    '"/><stop offset="1" stop-color="' +
    colors[2] +
    '"/></linearGradient>' +
    '<linearGradient id="light" x2="0%" y2="100%"><stop stop-color="' +
    colors[3] +
    '"/><stop offset="1" stop-color="' +
    colors[4] +
    '"/></linearGradient></defs>'
  );
}
const coat = 'url(#pelt)';
const silver = 'url(#light)';

export function beastParts() {
  const parts: Part[] = [];
  function add(name: string, parent: string | null, pivot: Point, art: string, dx = 0, dy = 0, far = false) {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">' +
      palette(far) +
      '<g transform="translate(' +
      dx +
      ' ' +
      dy +
      ')">' +
      art +
      '</g></svg>';
    parts.push({ name, parent, pivot: [pivot[0] + dx, pivot[1] + dy], svg });
  }
  function legs(far: boolean) {
    const prefix = far ? 'far_' : '';
    const shine = far ? '#819093' : wool;
    const shade = far ? '#223345' : '#46596b';
    function place(name: string, parent: string, pivot: Point, art: string) {
      add(
        prefix + name,
        parent === 'body' ? parent : prefix + parent,
        pivot,
        art,
        far ? (name.startsWith('hind') ? 70 : -64) : 0,
        far ? -14 : 0,
        far
      );
    }
    function paw(front: boolean) {
      const x = front ? 594 : 237;
      const name = front ? 'fore' : 'hind';
      place(
        name + '_paw',
        name + '_shin',
        [x, 495],
        '<g transform="translate(' +
          x +
          ' 495)">' +
          shape(silver, 'M-15 0 Q-9 -20 9 -12 L17 1 Q22 10 38 13 Q52 16 53 29 Q51 36 40 36 L-9 36 Q-22 35 -21 22Z', 3) +
          shape(shine, 'M-5 10 Q6 4 21 12 L38 16 Q47 19 49 24 Q34 19 15 24 L19 20 Q7 23 -9 20Z') +
          shape(
            ink,
            'M-20 23 Q-13 34 8 31 Q9 21 15 20 Q11 24 13 31 L28 31 Q27 23 33 21 Q30 24 32 31 L44 30 L42 25 Q51 28 56 35 L-5 37 Q-21 37 -20 23Z'
          ) +
          '</g>'
      );
    }
    paw(false);
    place(
      'hind_shin',
      'hind_calf',
      [262, 429],
      shape(silver, 'M241 425 Q247 401 271 411 Q290 417 277 443 L250 498 Q243 511 225 502 Q218 496 226 481Z', 3) +
        shape(shade, 'M244 421 L275 418 L267 446 L266 435 Q244 456 231 491 L224 491Z') +
        shape(shine, 'M274 444 L249 497 L242 497 Q248 474 274 444Z')
    );
    place(
      'hind_calf',
      'hind_leg',
      [350, 355],
      shape(
        coat,
        'M324 339 Q357 316 376 344 Q391 369 355 392 Q311 411 276 445 Q258 455 241 436 L232 437 L243 422 L238 424 Q275 394 300 359Z'
      ) +
        shape(silver, 'M379 348 Q389 370 353 391 Q299 408 277 435 L261 432 Q322 365 336 361 L321 363Z') +
        shape(ink, 'M379 346 Q395 366 367 385 Q309 413 275 446 L270 445 Q306 409 353 387 Q385 370 379 346Z')
    );
    place(
      'hind_leg',
      'body',
      [311, 267],
      shape(
        coat,
        'M256 246 Q279 187 349 220 C389 240 376 277 376 299 Q375 334 385 350 Q379 377 353 378 L333 365 L324 367 L327 354 L302 367 L298 357 Q279 357 264 337 L267 350 Q244 327 241 295 Q240 265 256 246Z'
      ) +
        shape(
          far ? '#495565' : '#6a8193',
          'M256 238 L290 208 L284 215 Q336 197 382 235 L363 228 L386 258 L371 250 L376 271 L355 249 L359 259 Q333 236 310 242Z'
        ) +
        shape(shade, 'M249 271 Q263 313 308 320 L293 308 Q321 324 320 354 L278 340 L289 351 Q237 337 249 271Z') +
        shape(
          silver,
          'M364 281 Q365 328 381 349 Q381 366 354 377 L337 367 L345 350 L327 360 Q355 334 352 304 L360 316Z'
        ) +
        shape(
          shine,
          'M252 256 Q266 217 337 221 L321 224 Q347 227 370 252 Q333 234 307 242 L317 235 L285 244 L292 234Z'
        ) +
        shape(
          far ? '#3e4d5c' : '#8196a4',
          'M262 264 Q276 243 308 243 L283 256 L300 251 L266 270 L278 257Z M312 258 L339 250 L351 265 L331 258 L335 263Z'
        ) +
        shape(shade, 'M262 295 L294 311 L285 298 L327 329 L315 323 L320 342 L297 316 L301 329Z') +
        shape(ink, 'M377 319 Q393 361 376 370 Q382 360 377 339Z M242 281 L253 319 L246 314 L254 338 Q234 311 242 281Z')
    );
    paw(true);
    place(
      'fore_shin',
      'fore_leg',
      [549, 365],
      shape(
        silver,
        'M521 361 Q524 337 556 342 Q576 349 579 383 Q582 429 608 485 Q613 509 583 505 L571 496 L576 494 Q558 426 525 381Z',
        3
      ) +
        shape(shade, 'M522 365 L567 353 L570 401 L556 388 L561 413 L550 400 Q571 450 582 492 L575 484Z') +
        shape(shine, 'M573 394 Q579 436 605 486 L592 495 Q569 435 573 394Z')
    );
    place(
      'fore_leg',
      'body',
      [572, 267],
      shape(
        coat,
        'M518 249 Q545 209 586 220 Q632 237 614 289 Q599 332 575 380 L555 398 L555 386 L540 394 L516 385 L506 389 L515 370 Q530 341 513 307 Q501 274 518 249Z'
      ) +
        shape(
          far ? '#4c5b68' : '#748a98',
          'M512 241 Q554 200 594 219 L562 246 L557 233 L535 260 L537 251 L512 282 L519 252 L508 265Z'
        ) +
        shape(
          shade,
          'M518 251 Q503 308 559 324 L540 304 Q582 337 574 353 L531 376 L520 366 Q527 337 510 308 Q499 277 518 251Z'
        ) +
        shape(silver, 'M600 278 L606 302 Q592 337 576 379 L555 395 L558 379 L539 398 Q563 364 570 318 L581 337Z') +
        shape(
          far ? '#606e78' : '#95a9b6',
          'M522 280 Q526 261 550 247 L543 264 L557 256 L544 282 L546 270 L534 279 L539 266Z M546 289 L556 268 L551 301Z'
        ) +
        shape(
          ink,
          'M511 287 Q515 307 532 323 L519 319 L530 341 L523 337 Q528 360 512 382 L524 376 L516 387 L503 391 Q528 345 511 306Z M609 303 L577 380 L569 386Z'
        )
    );
  }
  add(
    'tail',
    'body',
    [263, 256],
    shape(
      coat,
      'M297 234 C210 190 162 251 136 302 L134 284 Q85 350 99 401 L88 389 Q88 418 109 437 L94 434 Q123 471 178 467 Q145 440 165 396 L168 408 Q191 369 186 337 L197 353 Q197 312 232 300 L277 282Z',
      4
    ) +
      shape(
        '#283d51',
        'M255 227 Q166 214 131 339 L127 322 Q87 382 115 419 L113 399 Q125 416 136 419 Q112 367 170 311 L156 338 Q213 252 261 256Z'
      ) +
      shape(
        '#c2ceca',
        'M213 286 Q187 308 185 340 L175 327 Q184 383 151 397 L158 379 L131 409 Q147 361 175 328 L163 335Z'
      ) +
      shape(
        '#748d9b',
        'M232 237 Q154 250 132 363 L142 345 L136 370 L160 316 L149 329 L176 282 L171 296Z M107 388 L119 359 L114 377 L124 363 L115 397 L113 381Z'
      ) +
      shape(
        silver,
        'M101 410 L131 435 L125 414 L139 429 L142 403 L149 410 L161 394 Q144 438 173 464 Q125 463 99 438 L120 445Z'
      )
  );
  legs(true);
  add(
    'body',
    null,
    [425, 267],
    shape(
      coat,
      'M244 223 C285 156 389 201 452 187 Q508 178 563 147 L551 162 Q589 135 636 135 C677 150 709 214 677 252 L656 295 L656 279 Q633 348 592 361 L596 351 Q525 374 484 346 L487 359 L453 339 Q385 318 327 346 L339 338 Q283 357 244 309 L241 321 Q210 273 244 223Z',
      4
    ) +
      shape(
        silver,
        'M278 305 Q341 329 398 296 L395 307 Q437 285 471 298 L453 281 Q481 290 519 316 Q574 356 632 308 Q586 388 494 343 L499 353 Q444 325 382 331 L353 340 L364 330 L313 343Z'
      ) +
      shape(
        '#283c51',
        'M235 245 Q258 178 344 192 Q468 212 553 162 L522 204 L537 202 L477 231 L498 231 Q455 255 383 238 L400 247 L327 221 Q270 203 235 245Z'
      ) +
      shape(
        '#41586d',
        'M299 201 Q385 216 426 209 L379 218 L450 226 L425 232 Q463 234 501 216 L462 243 L482 241 Q434 269 385 245 L395 253Z'
      ) +
      shape('#91a3ad', 'M362 274 Q419 298 472 262 L459 282 L481 274 Q453 296 418 291 L429 296 L388 289Z') +
      shape(
        '#798e9e',
        'M387 268 Q417 279 448 267 L438 274 L468 264 L442 280 L445 274 Q407 284 387 268Z M403 231 L426 237 L418 237 L445 243 L431 244Z'
      ) +
      shape('#d8d8c8', 'M246 221 Q271 183 332 190 L398 196 Q296 188 271 212 L283 201Z')
  );
  legs(false);
  // The chest mantle overlaps the shoulder. It follows the neck, leaving
  // the cheek free to move against it during the downward part of a stride.
  add(
    'ruff',
    'body',
    [594, 241],
    shape('#879da7', 'M540 208 Q603 117 655 157 L663 256 L603 279 L579 257Z') +
      shape(
        coat,
        'M661 99 Q617 103 569 139 L582 136 Q546 144 510 180 L535 175 Q504 194 489 225 L510 214 Q491 231 487 269 L526 242 L517 262 L551 251 Q585 307 564 341 L601 315 L591 343 Q630 333 649 294 L649 310 Q687 264 692 215Z'
      ) +
      shape(
        ink,
        'M656 97 Q620 100 568 139 L580 137 Q538 151 503 184 L529 179 Q502 195 489 226 L500 210 L531 188 L525 199 L570 165 L539 174 L594 141 L594 148 L621 127Z'
      ) +
      shape(
        '#45596a',
        'M639 116 Q584 143 555 201 L571 185 L530 239 L554 226 L544 240 L560 237 Q563 276 604 289 L603 264 L652 221Z'
      ) +
      shape(
        silver,
        'M650 167 L675 193 Q697 239 652 297 L654 276 Q641 315 598 337 L611 304 L575 333 Q589 286 562 244 L587 259 L576 240 L604 254 Q593 206 650 167Z'
      ) +
      shape(
        '#9baeb5',
        'M626 224 L680 213 L661 238 L663 232 L643 252 L645 242 L621 255 L624 247 L607 254 L610 240 L598 235 L610 223Z'
      ) +
      shape(
        pearl,
        'M663 200 Q686 225 660 268 L662 253 L630 295 L632 274 L607 294 L614 271 L596 249 Q628 276 663 200Z'
      ) +
      shape('#acbfc6', 'M616 137 Q560 161 541 194 L577 173 L535 220 L562 201 L546 225 L591 192 L580 210Z') +
      shape(
        wool,
        'M495 217 L541 181 L524 201 L540 192 L511 219 L517 209Z M523 236 L550 222 L538 235 L549 231 L519 253 L524 242 L494 260Z'
      )
  );
  add(
    'far_ear',
    'head',
    [690, 115],
    shape('#425568', 'M654 104 Q680 75 706 42 Q714 36 718 59 Q726 101 717 127 L680 142Z', 4) +
      shape(ink, 'M683 97 L710 60 L714 120Z') +
      shape('#bccac7', 'M696 77 L709 56 L711 74 L707 70Z')
  );
  add(
    'head',
    'ruff',
    [647, 174],
    shape(
      coat,
      'M585 158 Q603 109 654 100 Q695 87 732 126 L727 114 Q748 127 752 153 L764 169 Q781 177 823 179 Q838 191 818 211 L806 214 Q794 243 744 236 L695 235 L652 258 L663 242 L610 248 L625 230 L571 230 L590 208 L563 215 Q569 183 595 164Z',
      4
    ) +
      shape(
        '#283d52',
        'M596 157 Q644 77 704 108 L686 106 L718 121 L703 117 L735 139 L693 133 L705 143 Q670 135 630 179 L646 173 L594 206 L605 189 L579 201 Q602 165 627 153 L606 159 L625 135Z'
      ) +
      shape(
        silver,
        'M576 227 Q622 196 659 153 L653 170 L688 149 L684 160 L714 157 L735 170 L767 174 L817 184 Q835 204 803 211 Q793 239 749 232 L693 231 L657 252 L673 235 L615 244 L635 226Z'
      ) +
      shape('#91a2a9', 'M738 137 L761 170 Q747 182 741 195 L736 180 L713 167 L683 181 L697 163 L725 148Z') +
      shape('#fff2ca', 'M689 152 Q703 133 728 142 L738 149 L711 145Z') +
      shape(
        pearl,
        'M613 219 Q656 204 667 178 L670 186 L687 173 L677 193 L694 185 Q676 208 649 214 L664 205Z M735 206 Q773 210 802 189 L802 202 L791 210 L765 213Z'
      ) +
      shape('#fff6db', 'M752 183 Q767 171 818 183 L807 204 Q779 207 754 200 L762 196 L740 197Z') +
      shape('#263c50', 'M691 144 Q712 137 746 153 Q746 173 722 167 L694 183 L704 169 L697 171 L708 157Z') +
      shape('#0e1c2d', 'M697 145 Q716 146 742 154 L752 150 L742 161 Q722 172 709 154Z') +
      shape('#f4a535', 'M712 151 L739 155 Q732 165 720 160Z') +
      shape('#fff0a2', 'M718 157 L738 155 Q731 164 718 157Z') +
      '<ellipse cx="729" cy="155" rx="4.5" ry="5.5" fill="#1b2731"/><circle cx="732" cy="153" r="2.1" fill="#fff"/>' +
      shape(
        ink,
        'M693 211 Q711 193 743 208 Q766 216 804 205 L819 203 L805 215 L794 214 Q768 225 740 212 Q720 200 693 211Z'
      ) +
      shape('#8b9da6', 'M743 219 Q770 232 797 217 Q774 237 751 228Z M684 214 L713 212 L694 220 L707 221 L676 233Z') +
      shape('#152335', 'M803 177 Q837 166 833 188 Q830 197 815 203 L805 199 L799 186Z', 2) +
      shape('#667b87', 'M803 182 Q812 173 827 180 Q815 180 810 186Z') +
      shape('#070f19', 'M827 186 Q827 198 814 195 Q815 187 827 186Z') +
      '<g fill="#5a6e75"><circle cx="776" cy="192" r="1.8"/><circle cx="786" cy="196" r="1.6"/><circle cx="767" cy="196" r="1.3"/><circle cx="779" cy="201" r="1.4"/></g>' +
      shape('#c5cdcb', 'M697 111 Q727 118 737 138 L715 121 L722 132Z M758 161 L780 175 L809 179 L793 182 L766 178Z')
  );
  add(
    'ear',
    'head',
    [643, 124],
    shape(coat, 'M608 139 Q588 105 598 39 Q602 35 622 51 Q659 71 676 119 L652 138 L637 127 L620 149 L621 129Z', 4) +
      shape(ink, 'M619 129 Q603 94 604 54 Q641 77 665 115 L638 103 L644 116 L622 104Z') +
      shape('#aa7666', 'M617 98 L612 70 L637 94 L629 92 L637 107Z') +
      shape(
        silver,
        'M610 66 L615 99 L620 95 L622 107 L628 103 L630 119 L648 113 L640 124 L664 110 L651 132 L642 127 L624 141 L628 121 L616 131Z'
      ) +
      shape('#d8dfcf', 'M604 43 Q652 70 675 115 L644 78 L649 90Z')
  );
  return { width: 900, height: 600, parts, clips: motions() };
}

// Solve the two long segments against each planted paw, using angles
// measured from the downward axis. The hind hock adds a third lever.
function stride(pose: Pose, far: boolean, front: boolean, dx: number, lift: number, toe: number) {
  const leg = (far ? 'far_' : '') + (front ? 'fore' : 'hind');
  const round = (n: number) => Math.round(n * 100) / 100;
  const bend = front ? -1 : 1;
  const [ax, ay, bx, by] = front ? [-23, 98, 45, 130] : [39, 88, -88, 74];
  const rad = Math.PI / 180;
  const heel = front ? 0 : dx * 0.23 + lift * 0.47;
  const t = heel * rad;
  const x = ax + bx + dx + (front ? 0 : 25 * (Math.cos(t) - 1) - 66 * Math.sin(t));
  const y = ay + by - lift + (front ? 0 : 66 * (1 - Math.cos(t)) - 25 * Math.sin(t));
  const a = Math.hypot(ax, ay),
    b = Math.hypot(bx, by);
  const cosine = (x * x + y * y - a * a - b * b) / (2 * a * b);
  const joint = -bend * Math.acos(Math.max(-1, Math.min(1, cosine)));
  const upper = Math.atan2(x, y) - Math.atan2(b * Math.sin(joint), a + b * Math.cos(joint));
  const lower = (upper + joint - Math.atan2(bx, by)) / rad;
  const hip = (upper - Math.atan2(ax, ay)) / rad;
  pose[leg + '_leg'] = { rotate: round(hip) };
  pose[leg + (front ? '_shin' : '_calf')] = { rotate: round(lower - hip) };
  if (!front) pose[leg + '_shin'] = { rotate: round(heel - lower) };
  pose[leg + '_paw'] = { rotate: round(toe - (front ? lower : heel)) };
}

function motions() {
  function step(at: number) {
    const y = Math.round(3 * Math.cos(at * 4 * Math.PI)) - 3;
    const pose: Pose = {
      body: { y },
      ruff: { rotate: -5 - y * 0.6 },
      head: { rotate: 2 + y * 0.35 },
      tail: { rotate: -11 + Math.round(6 * Math.sin(at * 2 * Math.PI)) }
    };
    for (const far of [false, true]) {
      for (const front of [true, false]) {
        const phase = (at + (front === far ? 0.75 : 0.25)) % 1;
        // Diagonally opposite paws land together. The plant covers half
        // a cycle, then the toes tuck and extend before the next landing.
        const swing = phase > 0.5 ? (phase - 0.5) * 2 : 0;
        const dx = swing ? -36 * Math.cos(swing * Math.PI) : 36 - 144 * phase;
        const lift = Math.round((front ? 32 : 25) * Math.sin(swing * Math.PI) ** 2);
        stride(pose, far, front, dx, lift - y, -lift * (1 - swing) * 1.25);
      }
    }
    return { at, pose };
  }
  function brace(at: number, x: number, y: number, neck: number, nod: number, tail: number, ear: number, paw = 0) {
    const pose: Pose = {
      body: { x, y },
      ruff: { rotate: neck },
      head: { rotate: nod },
      tail: { rotate: tail },
      ear: { rotate: ear }
    };
    for (const far of [false, true]) {
      stride(pose, far, false, -x, -y, 0);
      stride(pose, far, true, paw && !far ? paw : -x, -y + (far ? 0 : paw * 0.7), far ? 0 : paw * 0.25);
    }
    return { at, pose };
  }
  return [
    {
      name: 'idle',
      duration: 3.4,
      loop: true,
      units: 'world',
      keys: [
        { at: 0, pose: { ruff: { rotate: 0 }, head: { rotate: 0 }, ear: { rotate: 0 }, tail: { rotate: 0 } } },
        { at: 0.22, pose: { tail: { rotate: 4 }, ear: { rotate: 1 } } },
        { at: 0.39, pose: { ruff: { rotate: 2, y: 3 }, head: { rotate: 2 }, ear: { rotate: 16 } } },
        { at: 0.44, pose: { ear: { rotate: -4 } } },
        { at: 0.5, pose: { tail: { rotate: -5 }, ear: { rotate: 2 } } },
        { at: 0.68, pose: { ruff: { rotate: -1, y: 0 }, head: { rotate: -1 } } },
        { at: 0.81, pose: { ear: { rotate: 5 }, tail: { rotate: 2 } } }
      ]
    },
    {
      name: 'move',
      duration: 0.78,
      loop: true,
      units: 'world', // Ease into the first stride from a square stance. The compiler supplies both rest keys.
      keys: [0.0625, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 0.9375].map(step)
    },
    {
      name: 'attack',
      duration: 0.76,
      loop: false,
      units: 'world',
      keys: [
        brace(0.24, -25, -22, -9, 5, -11, 22),
        brace(0.36, -12, -15, -6, 2, -18, 22, 26),
        brace(0.55, 42, -5, -14, -11, 8, 34, 42),
        brace(0.68, 32, -12, -17, -7, 4, 20, 22),
        brace(0.85, 6, -4, -5, 3, -9, 8)
      ]
    },
    {
      name: 'hit',
      duration: 0.53,
      loop: false,
      units: 'world',
      keys: [
        brace(0.16, -32, -18, 10, 9, 15, 32),
        brace(0.39, -18, -21, 3, -6, 19, 24),
        brace(0.74, 3, -1, 1, 3, -4, 7)
      ]
    }
  ];
}
