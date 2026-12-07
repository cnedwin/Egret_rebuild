function presentation(still: boolean) {
    return {
        still,
        arcSegments: still ? 1 : 5,
        shellTrail: !still,
        fallRate: (normal: number) => still ? 1 : normal,
        lamps: (lit: number, falling: boolean, clock: number, delay: number) =>
            falling && !still && clock < delay ? 0 : lit
    };
}

const full = presentation(false);
const reduced = presentation(true);

// Both Wing's setting and the platform preference apply on the next frame.
export function battleMotion(calm: boolean, reducedMotion: boolean) {
    return calm || reducedMotion ? reduced : full;
}
