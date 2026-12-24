// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), sources = path.join(here, 'project/entry/src/main/cpp');
const compiler = ['clang++', 'g++'].find(name => spawnSync(name, ['--version'], { stdio: 'ignore' }).status === 0);
const skip = compiler === undefined && 'no C++ compiler on this machine';

async function newFolder(t) {
  const folder = await mkdtemp(path.join(tmpdir(), 'egret-harmony-host-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}
function compile(folder, ...files) {
  const program = path.join(folder, 'host');
  const made = spawnSync(compiler, ['-std=c++17', '-pthread', '-I', folder, '-I', path.join(here, '../native/include'),
    ...files.map(file => path.join(folder, file)), '-ldl', '-o', program], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  return program;
}

/** Compiles the packaged RuntimeHost.cpp with a script, an EGL and a renderer that only take notes. */
async function build(t) {
  const folder = await newFolder(t);
  for (const name of ['RuntimeHost.cpp', 'RuntimeHost.h', 'RuntimeProfile.h', 'FrameTimes.h']) await cp(path.join(sources, name), path.join(folder, name));
  for (const name of ['JsScene.h', 'EGL/egl.h', 'native_window/external_window.h']) {
    await mkdir(path.dirname(path.join(folder, name)), { recursive: true });
    await writeFile(path.join(folder, name), '#include "native-host.fixture.cpp"\n');
  }
  await cp(path.join(here, 'native-host.fixture.cpp'), path.join(folder, 'native-host.fixture.cpp'));
  await writeFile(path.join(folder, 'main.cpp'), '#define EGRET_HOST_MAIN 1\n#include "native-host.fixture.cpp"\n');
  const program = compile(folder, 'main.cpp', 'RuntimeHost.cpp');
  /** What the host asked for after each command. What it frees as the program ends is left out. */
  return (...commands) => {
    const run = spawnSync(program, { input: commands.join('\n') + '\n', encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.split('> ').slice(1, -1).map(part => part.trimEnd().split('\n').slice(1));
  };
}

test('the native HarmonyOS host shows, repeats and gives up frames as the script expects', { skip }, async t => {
  const host = await build(t), start = ['surface 7', 'active 1'];

  await t.test('a game that fills the window hears of each frame that the player saw, and never of another', () => {
    assert.deepEqual(host('open 1', 'viewport 1', ...start, 'tick', 'tick'), [['open 1', 'pause'], ['viewport 1 1260x2720'], ['let go'], ['resume'],
      ['renderer', 'pages', 'frame 0 of context 1', 'seen 0'], ['frame 1 of context 1', 'seen 1']]);
    assert.deepEqual(host('open 1', 'place', 'close', 'place').slice(1), [['place part'], ['close'], ['place']], 'the page hears where the game is on it');
  });
  await t.test('a frame that a lost context took away is asked for under another number, in a new context', () => {
    const lost = ['frame 1 of context 1', 'renderer abandoned'], next = ['renderer', 'pages', 'frame 2 of context 2', 'seen 2'];
    for (const failure of ['swap-fails', 'draw-fails 3'])
      assert.deepEqual(host('open 1', ...start, 'tick', failure, 'tick', 'viewport 2', 'tick', 'tick').slice(5), [lost, ['viewport 2 1260x2720'], next, ['frame 3 of context 2', 'seen 3']]);
  });
  await t.test('custom shaders are built one step for each frame, before the first one too, and known to every new context', () => {
    const [building, first, drawn, , next] = host('open 1', ...start, 'opening 1', 'shaders 2', 'format 9', 'tick', 'opening 0', 'tick', 'tick', 'swap-fails', 'tick', 'tick')
      .filter((_, i) => [6, 8, 9, 11, 12].includes(i));
    assert.deepEqual([building, first, drawn], [['renderer', 'shader built', 'not ready'], ['shader built', 'pages', 'frame 0 of context 1', 'seen 0'],
      ['shaders known', 'frame 1 of context 1', 'seen 1']]);
    assert.deepEqual(next, ['renderer', 'pages', 'shaders known', 'frame 3 of context 2', 'seen 3']);
    const old = host('open 1', ...start, 'shaders 0', 'format 9', 'shader-version 0', 'tick').at(-1);
    assert.ok(!old.includes('seen 0'), 'a renderer without custom shaders is given no frame that has them');
  });
  await t.test('a game between bars gets the same frame again', () => {
    assert.deepEqual(host('open 0', ...start, 'tick', 'swap-fails', 'tick', 'tick').slice(3), [['renderer', 'pages', 'frame 0 of context 1'], [],
      ['frame 1 of context 1', 'renderer abandoned'], ['renderer', 'pages', 'frame 1 of context 2']]);
    assert.deepEqual(host('open 0', 'viewport 1', 'place').slice(1), [[], ['place']], 'and is told of no surface, nor asked for a part of it');
  });
  await t.test('three failures in a row end the game, and one frame that is seen starts the count again', () => {
    const fails = ['draw-fails 3', 'tick'], errors = commands => host('open 1', ...start, 'tick', ...commands).flat().filter(line => line.startsWith('error'));
    assert.deepEqual(errors([...fails, ...fails, 'tick', ...fails, ...fails]), []);
    assert.deepEqual(errors([...fails, ...fails, ...fails]), ['error: Harmony GLES recovery exhausted']);
    assert.deepEqual(errors(['draw-fails 1', 'tick']), ['error: Rust rejected Harmony frame']);
  });
  await t.test('a game that gives way to a small graphics card has more contexts to do so', () => {
    const fails = Array.from({ length: 15 }, () => ['draw-fails 3', 'tick']).flat(), errors = commands =>
      host('open 1', ...start, 'tick', 'gives-way 1', ...commands).flat().filter(line => line.startsWith('error'));
    assert.deepEqual(errors([...fails, 'tick', ...fails]), []);
    assert.deepEqual(errors([...fails, 'draw-fails 3', 'tick']), ['error: Harmony GLES recovery exhausted']);
    assert.deepEqual(host('open 1', 'memory', ...start, 'tick', 'memory').filter((_, i) => i === 1 || i === 5), [[], ['memory critical']]);
  });
  await t.test('a hidden page frees its context and draws nothing until it is shown', () => {
    assert.deepEqual(host('open 1', ...start, 'tick', 'active 0', 'tick', 'touch', 'active 1', 'tick').slice(4), [['renderer freed', 'pause'], ['not ready'], [], ['resume'],
      ['renderer', 'pages', 'frame 1 of context 2', 'seen 1']]);
  });
  await t.test('touches need a surface and a game, and another surface lets every finger go', () => {
    assert.deepEqual(host('open 1', ...start, 'touch', 'tick', 'touch', 'lose-surface 7', 'touch', 'tick', 'surface 8', 'tick').slice(3), [[], ['renderer', 'pages', 'frame 0 of context 1', 'seen 0'],
      ['down 1 at 5,6'], ['let go', 'renderer freed'], [], [], ['let go'], ['renderer', 'pages', 'frame 1 of context 2', 'seen 1']]);
  });
  await t.test('a closed host frees everything once and hears nothing more', () => {
    assert.deepEqual(host('open 1', ...start, 'tick', 'close', 'viewport 2', 'touch', 'tick', 'close').slice(4), [['renderer freed', 'close'], [], [], ['not ready'], []]);
  });
});

test('a package for tests tells every two seconds how long each step of its frames took, and how much they drew', { skip }, async t => {
  const folder = await newFolder(t);
  await cp(path.join(sources, 'FrameTimes.h'), path.join(folder, 'FrameTimes.h'));
  // The clock stands still but for what each step is said to take. A step inside another is not counted as a part of it.
  await writeFile(path.join(folder, 'main.cpp'), `#include "FrameTimes.h"
struct HeldClock {
    using duration = std::chrono::duration<double, std::milli>;
    using rep = double;
    using period = std::milli;
    using time_point = std::chrono::time_point<HeldClock>;
    static constexpr bool is_steady = true;
    static inline double at = 0;
    static time_point now() { return time_point(duration(at)); }
};
int main() {
    using Times = FrameTimes<HeldClock>;
    Times times;
    const auto spend = [&](Times::Step step, double ms) { const Times::Span span(times, step); HeldClock::at += ms; };
    for (int frame = 0; frame < 250; ++frame) {
        HeldClock::at += 3;
        spend(Times::Timers, 1);
        {
            const Times::Span script(times, Times::Script);
            HeldClock::at += frame == 40 ? 9 : 4;
            spend(Times::Pages, frame == 7 ? 10 : 0);
            if (frame != 90) times.Holds(180 + frame % 2);
            spend(Times::Draw, 6);
            HeldClock::at += 1;
        }
        spend(Times::Swap, 5);
        const auto line = times.Shown(2);
        if (!line.empty()) std::printf("%d %s\\n", frame, line.c_str());
    }
}
`);
  const said = spawnSync(compile(folder, 'main.cpp'), { encoding: 'utf8' }).stdout.trimEnd().split('\n');
  assert.deepEqual(said, [
    '99 49.6 frames a second | ms, mean and longest: timers 1.0 1.0, script 5.0 10.0, pictures 0.1 10.0, drawing 6.0 6.0, showing 5.0 5.0, rest 3.0 3.0 | ' +
      '2D draws: mean 179, fewest 0, none in 1 of 100 frames | context 2',
    '199 50.0 frames a second | ms, mean and longest: timers 1.0 1.0, script 5.0 5.0, pictures 0.0 0.0, drawing 6.0 6.0, showing 5.0 5.0, rest 3.0 3.0 | ' +
      '2D draws: mean 180, fewest 180, none in 0 of 100 frames | context 2'
  ]);
});

test('the native text rules know a space at the end of a text and the fonts of a list, and find each character with the ICU of the system', { skip }, async t => {
  const folder = await newFolder(t);
  await cp(path.join(sources, 'TextRules.h'), path.join(folder, 'TextRules.h'));
  await mkdir(path.join(folder, 'unicode'));
  // What the rules take from the header of the HarmonyOS SDK. The library of macOS has the same functions.
  await writeFile(path.join(folder, 'unicode/ubrk.h'), String.raw`#pragma once
#include <cstdint>
struct UBreakIterator;
enum UBreakIteratorType { UBRK_CHARACTER = 0 };
enum UErrorCode { U_ZERO_ERROR = 0 };
#define UBRK_DONE (-1)
#define U_FAILURE(status) ((status) > U_ZERO_ERROR)
extern "C" {
UBreakIterator* ubrk_open(UBreakIteratorType, const char*, const char16_t*, int32_t, UErrorCode*);
int32_t ubrk_next(UBreakIterator*);
void ubrk_close(UBreakIterator*);
}
`);
  // A line is "space" or "fonts" and the bytes of a text in UTF-8, or "ends" and its units in UTF-16.
  await writeFile(path.join(folder, 'main.cpp'), String.raw`#include <dlfcn.h>
#include <cstdlib>
inline void* OpenSystemLibrary(const char*, int flags) { return dlopen(std::getenv("ICU"), flags); }
#define dlopen OpenSystemLibrary
#include "TextRules.h"
#include <cstdio>
#include <iostream>
#include <sstream>
/** Reads a line whose ink is one box, given from its pen, and tells the box that was found, the tiles and the largest of them. */
void Ink(const std::string& line) {
    std::istringstream words(line);
    std::string name;
    double advance, ascent, descent, size;
    int left, top, right, bottom, tiles = 0;
    size_t largest = 0;
    words >> name >> advance >> ascent >> descent >> size >> left >> top >> right >> bottom;
    try {
        const auto box = FindInk(advance, ascent, descent, size, [&](uint32_t width, uint32_t height, double x, double baseline) {
            std::vector<uint8_t> pixels(size_t(width) * height * 4);
            ++tiles;
            largest = std::max(largest, size_t(width) * height);
            for (int64_t at = std::max(0., baseline + top); at < std::min(double(height), baseline + bottom); ++at)
                for (int64_t to = std::max(0., x + left); to < std::min(double(width), x + right); ++to) pixels[size_t(at * width + to) * 4 + 3] = 255;
            return pixels;
        });
        std::printf("%g %g %g %g %d %zu", box.left, box.top, box.right, box.bottom, tiles, largest);
    } catch (const std::exception& error) { std::printf("%s", error.what()); }
}
int main() {
    std::printf("%d\n", FindsCharacters());
    std::string line;
    while (std::getline(std::cin, line)) {
        std::istringstream words(line);
        std::string name;
        std::string bytes;
        std::u16string units;
        words >> name >> std::hex;
        for (unsigned unit; words >> unit;) {
            bytes.push_back(char(unit));
            units.push_back(char16_t(unit));
        }
        if (name == "space") std::printf("%d", EndsWithSpace(bytes));
        else if (name == "fonts") for (const auto& font : FontNames(bytes)) std::printf("[%s]", font.c_str());
        else if (name == "ink") Ink(line);
        else for (const auto end : CharacterEnds(units)) std::printf("%u ", end);
        std::printf("\n");
    }
}
`);
  const program = compile(folder, 'main.cpp');
  const ask = (library, ...lines) => {
    const run = spawnSync(program, { input: lines.join('\n') + '\n', encoding: 'utf8', env: { ...process.env, ICU: library } });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.split('\n').slice(0, -1).map(line => line.trimEnd());
  };
  const hex = units => Array.from(units, unit => unit.toString(16)).join(' ');
  const units = text => Array.from({ length: text.length }, (_, index) => text.charCodeAt(index));

  const spaces = [['a ', 1], ['a\t', 1], ['\u706f\u3000', 1], ['\u706f\u2009', 1], ['', 0], ['a', 0], [' a', 0], ['\u706f', 0], ['\u706f\u3002', 0], ['\u2026', 0]];
  assert.deepEqual(ask('/no/such/library', ...spaces.map(([text]) => 'space ' + hex(Buffer.from(text)))), ['0', ...spaces.map(([, last]) => String(last))],
    'a system without the library still opens the game');

  const fonts = [['sans-serif', ''], ['Menlo, monospace', '[Menlo][monospace]'], ['"PingFang SC","Microsoft YaHei",sans-serif', '[PingFang SC][Microsoft YaHei]'],
    [" 'Noto Serif' ,, serif,sans-serif,monospace", '[Noto Serif][serif]'], ['system-ui, Arial', ''], ['"', '["]'], ['\u9ed1\u4f53', '[\u9ed1\u4f53]'], [' , ', '']];
  assert.deepEqual(ask('/no/such/library', ...fonts.map(([list]) => 'fonts ' + hex(Buffer.from(list)))).slice(1), fonts.map(([, names]) => names));

  // An H of 256 pixels is what the skin interface measures first. Its probe was refused as too large, and no label was shown.
  const inks = [['20 19 5 20 1 -14 18 0', '1 -14 18 0 1 10400'], ['188 238 62 256 20 -182 168 0', '20 -182 168 0 4 1048576'],
    ['3000 238 62 256 20 -182 2990 60', '20 -182 2990 60 8 1048576'], ['10 19 5 20 0 0 0 0', '0 0 0 0 1 9360'],
    ['20 19 5 20 1 -70 18 0', 'Harmony ink probe clipped'], ['70000 238 62 256 20 -182 168 0', 'Harmony ink probe exceeds raster budget']];
  assert.deepEqual(ask('/no/such/library', ...inks.map(([line]) => 'ink ' + line)).slice(1), inks.map(([, found]) => found));

  await t.test('as Intl.Segmenter does', { skip: process.platform !== 'darwin' && 'the ICU of this system has other names' }, () => {
    const texts = ['\u706f\u5854 No. 7', 'e\u0301te\u0301', '\u{1f469}\u200d\u{1f680}\u{1f44d}\u{1f3fd}!', '\u{1f1e8}\u{1f1f3}\u{1f1ef}\u{1f1f5}', '\u0e19\u0e49\u0e33', '\u304b\u3099\r\n\u2764\ufe0f', ''];
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const expected = texts.map(text => [...segmenter.segment(text)].map(({ index, segment }) => index + segment.length).join(' '));
    assert.deepEqual(ask('/usr/lib/libicucore.dylib', ...texts.map(text => 'ends ' + hex(units(text)))), ['1', ...expected]);
  });
});
