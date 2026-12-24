// SPDX-License-Identifier: Apache-2.0
// What the text of a game needs beside a paragraph of the system. It touches no script, so a test runs it on any machine.
#pragma once
#include <unicode/ubrk.h>
#include <dlfcn.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

inline bool EndsWithSpace(const std::string& text) {
    const auto size = text.size();
    if (!size) return false;
    if (text.back() == ' ' || text.back() == '\t') return true;
    // The spaces of a typographer, U+2000 to U+200A, and the one as wide as a Chinese character, U+3000.
    return size >= 3 && (!text.compare(size - 3, 3, "\xe3\x80\x80") ||
        (!text.compare(size - 3, 2, "\xe2\x80") && uint8_t(text.back()) <= 0x8a));
}

/** The fonts of a list as a page has it, up to a name that stands for the font of the system. That one needs no name. */
inline std::vector<std::string> FontNames(const std::string& list) {
    std::vector<std::string> names;
    const auto trimmed = [](const std::string& text) {
        const auto first = text.find_first_not_of(" \t\r\n"), last = text.find_last_not_of(" \t\r\n");
        return first == std::string::npos ? std::string() : text.substr(first, last - first + 1);
    };
    for (size_t from = 0, to = 0; to != std::string::npos; from = to + 1) {
        to = list.find(',', from);
        auto name = trimmed(list.substr(from, to == std::string::npos ? to : to - from));
        if (name.size() > 1 && (name[0] == '"' || name[0] == '\'') && name[0] == name.back())
            name = trimmed(name.substr(1, name.size() - 2));
        if (name == "sans-serif" || name == "system-ui") break;
        if (!name.empty()) names.push_back(name);
    }
    return names;
}

/** Where the ink of a line is, in pixels from the start of its pen on its baseline. A line without ink has none. */
struct InkBox { double left = 0, top = 0, right = 0, bottom = 0; };
/**
 * Finds the ink of a line of this advance and size, whose pen has `ascent` above its baseline and `descent` below. The line is
 * painted on small tiles, so letters of any size are read in the memory of one: the skin interface measures an H of 256
 * pixels, which with its room does not fit in a drawing of text. `paint(width, height, x, baseline)` paints it on a new
 * transparent tile, its pen at that place, and returns the tile as RGBA.
 */
template <typename Paint>
InkBox FindInk(double advance, double ascent, double descent, double size, Paint paint) {
    constexpr int64_t Tile = 1024, MostTiles = 64;
    // Letters lean, and marks stand above and below them.
    const auto padding = int64_t(std::ceil(size * 2));
    const auto width = int64_t(std::ceil(advance)) + padding * 2, height = int64_t(std::ceil(ascent + descent)) + padding * 2;
    if ((width + Tile - 1) / Tile * ((height + Tile - 1) / Tile) > MostTiles)
        throw std::runtime_error("Harmony ink probe exceeds raster budget");
    const double baseline = double(padding) + ascent;
    int64_t minX = width, minY = height, maxX = 0, maxY = 0;
    for (int64_t top = 0; top < height; top += Tile) {
        for (int64_t left = 0; left < width; left += Tile) {
            const auto across = std::min(Tile, width - left), down = std::min(Tile, height - top);
            const std::vector<uint8_t> pixels = paint(uint32_t(across), uint32_t(down), double(padding - left), baseline - double(top));
            for (int64_t y = 0; y < down; ++y) {
                for (int64_t x = 0; x < across; ++x) {
                    if (!pixels[size_t(y * across + x) * 4 + 3]) continue;
                    minX = std::min(minX, left + x); minY = std::min(minY, top + y);
                    maxX = std::max(maxX, left + x + 1); maxY = std::max(maxY, top + y + 1);
                }
            }
        }
    }
    if (minX >= maxX || minY >= maxY) return {};
    if (!minX || !minY || maxX == width || maxY == height) throw std::runtime_error("Harmony ink probe clipped");
    return {double(minX - padding), double(minY) - baseline, double(maxX - padding), double(maxY) - baseline};
}

// The characters that a reader sees, by the Unicode data of the system. A JSVM may come without any of its own.
struct CharacterBreaks {
    decltype(&ubrk_open) open = nullptr;
    decltype(&ubrk_next) next = nullptr;
    decltype(&ubrk_close) close = nullptr;
};
inline const CharacterBreaks& SystemBreaks() {
    // Looked up as it runs, so that a system without the library still opens every game.
    static const CharacterBreaks breaks = [] {
        CharacterBreaks found;
        if (void* library = dlopen("libicu.so", RTLD_NOW)) {
            found.open = reinterpret_cast<decltype(found.open)>(dlsym(library, "ubrk_open"));
            found.next = reinterpret_cast<decltype(found.next)>(dlsym(library, "ubrk_next"));
            found.close = reinterpret_cast<decltype(found.close)>(dlsym(library, "ubrk_close"));
        }
        return found;
    }();
    return breaks;
}
/** Where each character ends, in units of UTF-16 as a script counts them. */
inline std::vector<uint32_t> CharacterEnds(const std::u16string& text) {
    const auto& breaks = SystemBreaks();
    if (!breaks.open || !breaks.next || !breaks.close) throw std::runtime_error("No Unicode data on this system");
    UErrorCode status = U_ZERO_ERROR;
    std::unique_ptr<UBreakIterator, decltype(breaks.close)> characters(
        breaks.open(UBRK_CHARACTER, "", text.data(), int32_t(text.size()), &status), breaks.close);
    if (U_FAILURE(status) || !characters) throw std::runtime_error("Cannot find the characters of a Harmony text");
    std::vector<uint32_t> ends;
    for (int32_t end = breaks.next(characters.get()); end != UBRK_DONE; end = breaks.next(characters.get()))
        ends.push_back(uint32_t(end));
    return ends;
}
inline bool FindsCharacters() noexcept {
    try { return CharacterEnds(u"e\u0301\u4e2d") == std::vector<uint32_t>{2, 3}; }
    catch (...) { return false; }
}
