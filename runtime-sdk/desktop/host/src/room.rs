// SPDX-License-Identifier: Apache-2.0
//! The room that a window has for a game that fills it, as the scene is told
//! of it. A game made for one orientation stands upright in a window of the
//! other, with bars beside it, as a page shows it beside a mouse.
use crate::gpu::Viewport;

pub struct Room {
    /// The window, in physical pixels, and how many of them are in a point.
    window: (u32, u32),
    ratio: f64,
    /// The width of the game divided by its height, or 0 for a game that
    /// takes any shape.
    shape: f64,
    /// The colour of the bars, 0xRRGGBB.
    pub bars: u32,
    /// Grows with each change that the scene has to hear of.
    revision: u32,
}

impl Room {
    pub fn new(window: (u32, u32), ratio: f64) -> Self {
        Self { window: (window.0.max(1), window.1.max(1)), ratio, shape: 0.0, bars: 0, revision: 1 }
    }

    /// Takes the size of the window. One without a side has no room, and the
    /// game keeps what it had.
    pub fn measure(&mut self, window: (u32, u32), ratio: f64) {
        if window.0 > 0 && window.1 > 0 && ratio > 0.0 {
            self.change(|room| (room.window, room.ratio) = (window, ratio));
        }
    }

    /// Takes the shape of the game and the colour around it.
    pub fn fill(&mut self, shape: f64, bars: u32) {
        self.bars = bars;
        self.change(|room| room.shape = shape);
    }

    fn change(&mut self, change: impl FnOnce(&mut Self)) {
        let before = (self.place(), self.ratio);
        change(self);
        self.revision += u32::from(before != (self.place(), self.ratio));
    }

    /// Where the game is in the window.
    pub fn place(&self) -> Viewport {
        let (width, height) = self.window;
        let side = |length: f64, most: u32| (length.round() as u32).clamp(1, most);
        let (wide, high) = if self.shape <= 0.0 {
            self.window
        } else if self.shape < 1.0 && width > height {
            (side(height as f64 * self.shape, width), height)
        } else if self.shape > 1.0 && height > width {
            (width, side(width as f64 / self.shape, height))
        } else {
            self.window
        };
        Viewport { x: (width - wide) / 2, y: (height - high) / 2, width: wide, height: high }
    }

    /// The place as every player tells it: in points and in pixels, with
    /// nothing at the edges that covers a part of it.
    pub fn json(&self) -> String {
        let Viewport { width, height, .. } = self.place();
        format!("{{\"revision\":{},\"width\":{},\"height\":{},\"pixelWidth\":{width},\"pixelHeight\":{height},\"pixelRatio\":{},\
            \"insets\":{{\"left\":0,\"top\":0,\"right\":0,\"bottom\":0}}}}",
            self.revision, width as f64 / self.ratio, height as f64 / self.ratio, self.ratio)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_game_has_the_whole_window_and_hears_of_each_change_once() {
        let mut room = Room::new((1440, 2560), 2.0);
        assert_eq!(room.json(), "{\"revision\":1,\"width\":720,\"height\":1280,\"pixelWidth\":1440,\"pixelHeight\":2560,\
            \"pixelRatio\":2,\"insets\":{\"left\":0,\"top\":0,\"right\":0,\"bottom\":0}}");
        // It asks for what it has already.
        room.fill(0.0, 0x102030);
        room.measure((1440, 2560), 2.0);
        assert_eq!((room.revision, room.bars), (1, 0x102030));
        room.measure((2000, 1001), 2.0);
        assert_eq!((room.place(), room.revision), (Viewport::whole((2000, 1001)), 2));
        // The window goes to a screen with other pixels.
        room.measure((2000, 1001), 1.5);
        assert_eq!(room.revision, 3);
        // Minimised, it has no size.
        for size in [(0, 0), (0, 900), (2000, 0)] {
            room.measure(size, 1.5);
        }
        assert_eq!((room.place(), room.revision), (Viewport::whole((2000, 1001)), 3));
    }

    #[test]
    fn a_game_made_for_one_orientation_has_bars_in_a_window_of_the_other() {
        let (upright, across) = (720.0 / 1280.0, 1280.0 / 720.0);
        let place = |shape: f64, window: (u32, u32)| {
            let mut room = Room::new(window, 1.0);
            room.fill(shape, 0);
            let place = room.place();
            (place.x, place.y, place.width, place.height)
        };
        assert_eq!(place(upright, (1600, 900)), (547, 0, 506, 900));
        assert_eq!(place(across, (900, 1600)), (0, 547, 900, 506));
        // It fills any window of its own orientation, and a square one.
        assert_eq!(place(upright, (800, 1000)), (0, 0, 800, 1000));
        assert_eq!(place(across, (3000, 200)), (0, 0, 3000, 200));
        assert_eq!(place(upright, (900, 900)), (0, 0, 900, 900));
        assert_eq!(place(1.0, (900, 400)), (0, 0, 900, 400));
        // A side is never without a pixel.
        assert_eq!(place(0.001, (2, 1)), (0, 0, 1, 1));
    }
}
