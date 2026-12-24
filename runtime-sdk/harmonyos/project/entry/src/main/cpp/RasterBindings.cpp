// SPDX-License-Identifier: Apache-2.0
#include "RasterBindings.h"
#include <multimedia/image_framework/image/image_source_native.h>
#include <multimedia/image_framework/image/pixelmap_native.h>
#include <native_drawing/drawing_bitmap.h>
#include <native_drawing/drawing_canvas.h>
#include <native_drawing/drawing_error_code.h>
#include <native_drawing/drawing_font_collection.h>
#include <native_drawing/drawing_pen.h>
#include <native_drawing/drawing_text_typography.h>
#include <unicode/ubrk.h>
#include <dlfcn.h>
#include <algorithm>
#include <cmath>
#include <cstring>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
constexpr uint32_t MaxDimension = 4096;
constexpr size_t MaxImagePixels = 4 * 1024 * 1024;
constexpr size_t MaxTextPixels = 1024 * 1024;
constexpr size_t MaxImageBytes = 16 * 1024 * 1024;
constexpr size_t MaxRuns = 256;
constexpr size_t MaxRunBytes = 131072;

void Check(JSVM_Status status) {
    if (status != JSVM_OK) throw std::runtime_error("Invalid Harmony raster bridge argument");
}
void ImageCheck(Image_ErrorCode code) {
    if (code != IMAGE_SUCCESS) throw std::runtime_error("Harmony image decode failed");
}
void DrawingCheck() {
    if (OH_Drawing_ErrorCodeGet() != OH_DRAWING_SUCCESS)
        throw std::runtime_error("Harmony text drawing failed");
}
void Dimensions(uint32_t width, uint32_t height, size_t limit) {
    if (!width || !height || width > MaxDimension || height > MaxDimension ||
        uint64_t(width) * height > limit) throw std::runtime_error("Harmony raster exceeds pixel budget");
}
struct RasterImage {
    uint32_t width, height;
    std::vector<uint8_t> pixels;
};

// All native pixel owners are retired before bytes are returned to JSVM.
template <typename T, auto release>
using Owner = std::unique_ptr<T, decltype(release)>;

void StraightAlpha(std::vector<uint8_t>& bytes) {
    for (size_t i = 0; i < bytes.size(); i += 4) {
        const unsigned a = bytes[i + 3];
        if (a == 255) continue;
        for (unsigned c = 0; c < 3; ++c)
            bytes[i + c] = a ? std::min(255u, (unsigned(bytes[i + c]) * 255 + a / 2) / a) : 0;
    }
}

uint32_t LittleEndian32(const uint8_t* p) {
    return uint32_t(p[0]) | uint32_t(p[1]) << 8 | uint32_t(p[2]) << 16 | uint32_t(p[3]) << 24;
}

// Animated WebP is not a native texture: refuse it rather than silently selecting frame zero.
bool StillWebP(const uint8_t* p, size_t n) {
    if (n < 20 || LittleEndian32(p + 4) != n - 8) return false;
    size_t offset = 12, imageCount = 0;
    while (offset < n) {
        if (n - offset < 8) return false;
        const uint8_t* chunk = p + offset;
        size_t length = LittleEndian32(chunk + 4);
        if (length > n - offset - 8 || (length & 1) > n - offset - 8 - length) return false;
        if (!memcmp(chunk, "ANIM", 4) || !memcmp(chunk, "ANMF", 4)) return false;
        if (!memcmp(chunk, "VP8X", 4) && (length != 10 || (chunk[8] & 2))) return false;
        if (!memcmp(chunk, "VP8 ", 4) || !memcmp(chunk, "VP8L", 4)) ++imageCount;
        offset += 8 + length + (length & 1);
    }
    return imageCount == 1;
}

RasterImage Decode(uint8_t* data, size_t length) {
    if (!data || !length || length > MaxImageBytes) throw std::runtime_error("Invalid encoded image size");
    if (length >= 12 && !memcmp(data, "RIFF", 4) && !memcmp(data + 8, "WEBP", 4) && !StillWebP(data, length))
        throw std::runtime_error("Invalid or animated WebP texture");
    OH_ImageSourceNative* raw = nullptr;
    ImageCheck(OH_ImageSourceNative_CreateFromData(data, length, &raw));
    Owner<OH_ImageSourceNative, OH_ImageSourceNative_Release> source(raw, OH_ImageSourceNative_Release);
    OH_ImageSource_Info* rawInfo = nullptr;
    ImageCheck(OH_ImageSourceInfo_Create(&rawInfo));
    Owner<OH_ImageSource_Info, OH_ImageSourceInfo_Release> info(rawInfo, OH_ImageSourceInfo_Release);
    ImageCheck(OH_ImageSourceNative_GetImageInfo(source.get(), 0, info.get()));
    uint32_t width = 0, height = 0;
    ImageCheck(OH_ImageSourceInfo_GetWidth(info.get(), &width));
    ImageCheck(OH_ImageSourceInfo_GetHeight(info.get(), &height));
    Dimensions(width, height, MaxImagePixels);

    OH_DecodingOptions* rawOptions = nullptr;
    ImageCheck(OH_DecodingOptions_Create(&rawOptions));
    Owner<OH_DecodingOptions, OH_DecodingOptions_Release> options(rawOptions, OH_DecodingOptions_Release);
    ImageCheck(OH_DecodingOptions_SetPixelFormat(options.get(), PIXEL_FORMAT_RGBA_8888));
    ImageCheck(OH_DecodingOptions_SetDesiredDynamicRange(options.get(), IMAGE_DYNAMIC_RANGE_SDR));
    // The color-space option arrived in API 20. Resolving it optionally keeps
    // the API 12 package loadable, including when this game never decodes images.
    using SetColor = Image_ErrorCode (*)(OH_DecodingOptions*, int32_t);
    const auto setColor = reinterpret_cast<SetColor>(dlsym(RTLD_DEFAULT, "OH_DecodingOptions_SetDesiredColorSpace"));
    if (setColor) ImageCheck(setColor(options.get(), 4)); // ColorSpaceName::SRGB (API 20).
    OH_PixelmapNative* rawMap = nullptr;
    ImageCheck(OH_ImageSourceNative_CreatePixelmap(source.get(), options.get(), &rawMap));
    Owner<OH_PixelmapNative, OH_PixelmapNative_Release> map(rawMap, OH_PixelmapNative_Release);
    OH_Pixelmap_ImageInfo* rawMapInfo = nullptr;
    ImageCheck(OH_PixelmapImageInfo_Create(&rawMapInfo));
    Owner<OH_Pixelmap_ImageInfo, OH_PixelmapImageInfo_Release> mapInfo(rawMapInfo, OH_PixelmapImageInfo_Release);
    ImageCheck(OH_PixelmapNative_GetImageInfo(map.get(), mapInfo.get()));
    ImageCheck(OH_PixelmapImageInfo_GetWidth(mapInfo.get(), &width));
    ImageCheck(OH_PixelmapImageInfo_GetHeight(mapInfo.get(), &height));
    Dimensions(width, height, MaxImagePixels);
    int32_t pixelFormat = 0, alpha = 0;
    ImageCheck(OH_PixelmapImageInfo_GetPixelFormat(mapInfo.get(), &pixelFormat));
    // The legacy GetAlphaType returns the info object default, not the current decoded mode.
    // API 20 exposes the actual pixel-map alpha mode. Fail closed for unknown modes.
    using GetAlpha = Image_ErrorCode (*)(OH_Pixelmap_ImageInfo*, int32_t*);
    if (auto getAlpha = reinterpret_cast<GetAlpha>(dlsym(RTLD_DEFAULT, "OH_PixelmapImageInfo_GetAlphaMode")))
        ImageCheck(getAlpha(mapInfo.get(), &alpha));
    else ImageCheck(OH_PixelmapImageInfo_GetAlphaType(mapInfo.get(), &alpha));
    uint32_t rowStride = 0;
    ImageCheck(OH_PixelmapImageInfo_GetRowStride(mapInfo.get(), &rowStride));
    if (pixelFormat != PIXEL_FORMAT_RGBA_8888 || alpha < PIXELMAP_ALPHA_TYPE_OPAQUE ||
        alpha > PIXELMAP_ALPHA_TYPE_UNPREMULTIPLIED)
        throw std::runtime_error("Unexpected Harmony decoded pixel format: format=" + std::to_string(pixelFormat) +
            " alpha=" + std::to_string(alpha) + " rowBytes=" + std::to_string(rowStride) +
            " size=" + std::to_string(width) + "x" + std::to_string(height));
    RasterImage image{width, height, std::vector<uint8_t>(size_t(width) * height * 4)};
    size_t copied = image.pixels.size();
    // ReadPixels removes native row-alignment padding and writes packed RGBA.
    ImageCheck(OH_PixelmapNative_ReadPixels(map.get(), image.pixels.data(), &copied));
    if (copied != image.pixels.size()) throw std::runtime_error("Incomplete decoded image");
    if (alpha == PIXELMAP_ALPHA_TYPE_PREMULTIPLIED) StraightAlpha(image.pixels);
    if (alpha == PIXELMAP_ALPHA_TYPE_OPAQUE)
        for (size_t i = 3; i < image.pixels.size(); i += 4) image.pixels[i] = 255;
    return image;
}

JSVM_Value Get(JSVM_Env env, JSVM_Value owner, const char* name) {
    JSVM_Value value;
    Check(OH_JSVM_GetNamedProperty(env, owner, name, &value));
    return value;
}
std::string Text(JSVM_Env env, JSVM_Value value, size_t limit) {
    size_t length = 0;
    Check(OH_JSVM_GetValueStringUtf8(env, value, nullptr, 0, &length));
    if (length > limit) throw std::runtime_error("Harmony raster text exceeds UTF-8 limit");
    std::string result(length + 1, '\0');
    size_t copied = 0;
    Check(OH_JSVM_GetValueStringUtf8(env, value, result.data(), result.size(), &copied));
    if (copied != length) throw std::runtime_error("Incomplete Harmony raster text");
    result.resize(length);
    if (result.find('\0') != std::string::npos) throw std::runtime_error("Embedded NUL in Harmony raster text");
    return result;
}
double Number(JSVM_Env env, JSVM_Value value, double lower, double upper) {
    double result;
    Check(OH_JSVM_GetValueDouble(env, value, &result));
    if (!std::isfinite(result) || result < lower || result > upper)
        throw std::runtime_error("Invalid Harmony raster number");
    return result;
}
uint32_t Unsigned(JSVM_Env env, JSVM_Value value, uint32_t lower, uint32_t upper) {
    const auto result = Number(env, value, lower, upper);
    if (std::floor(result) != result) throw std::runtime_error("Expected integral Harmony raster number");
    return static_cast<uint32_t>(result);
}

struct TextRun {
    std::string text, family;
    double size = 0, x = 0, y = 0, maxWidth = 0, strokeWidth = 0;
    uint32_t weight = 400, color = 0xffffffff, strokeColor = 0xff000000;
    bool italic = false;
};

std::vector<TextRun> Runs(JSVM_Env env, JSVM_Value list, bool painted) {
    uint32_t count = 0;
    Check(OH_JSVM_GetArrayLength(env, list, &count));
    if (count > MaxRuns) throw std::runtime_error("Too many Harmony raster runs");
    size_t totalBytes = 0;
    std::vector<TextRun> runs;
    runs.reserve(count);
    for (uint32_t i = 0; i < count; ++i) {
        JSVM_Value value;
        Check(OH_JSVM_GetElement(env, list, i, &value));
        TextRun run;
        run.text = Text(env, Get(env, value, "text"), 12288);
        run.family = Text(env, Get(env, value, "fontFamily"), 768);
        totalBytes += run.text.size() + run.family.size();
        if (totalBytes > MaxRunBytes || run.family.empty()) throw std::runtime_error("Harmony text run budget exceeded");
        run.size = Number(env, Get(env, value, "size"), 1, 256);
        run.weight = Unsigned(env, Get(env, value, "weight"), 1, 1000);
        Check(OH_JSVM_GetValueBool(env, Get(env, value, "italic"), &run.italic));
        if (painted) {
            run.x = Number(env, Get(env, value, "x"), -4096, 4096);
            run.y = Number(env, Get(env, value, "y"), -4096, 4096);
            run.maxWidth = Number(env, Get(env, value, "maxWidth"), 0, MaxDimension);
            run.strokeWidth = Number(env, Get(env, value, "strokeWidth"), 0, 512);
            run.color = Unsigned(env, Get(env, value, "color"), 0, 0xffffffff);
            run.strokeColor = Unsigned(env, Get(env, value, "strokeColor"), 0, 0xffffffff);
        }
        runs.push_back(std::move(run));
    }
    return runs;
}

using FontCollection = Owner<OH_Drawing_FontCollection, OH_Drawing_DestroyFontCollection>;
using Paragraph = Owner<OH_Drawing_Typography, OH_Drawing_DestroyTypography>;

Paragraph Layout(const TextRun& run, OH_Drawing_FontCollection* fonts, bool stroke = false) {
    Owner<OH_Drawing_TypographyStyle, OH_Drawing_DestroyTypographyStyle> style(
        OH_Drawing_CreateTypographyStyle(), OH_Drawing_DestroyTypographyStyle);
    Owner<OH_Drawing_TextStyle, OH_Drawing_DestroyTextStyle> text(
        OH_Drawing_CreateTextStyle(), OH_Drawing_DestroyTextStyle);
    Owner<OH_Drawing_Pen, OH_Drawing_PenDestroy> pen(nullptr, OH_Drawing_PenDestroy);
    if (!style || !text || !fonts) throw std::runtime_error("Cannot create Harmony typography");
    OH_Drawing_SetTypographyTextAlign(style.get(), TEXT_ALIGN_LEFT);
    OH_Drawing_SetTypographyTextMaxLines(style.get(), 1);
    OH_Drawing_SetTextStyleFontSize(text.get(), run.size);
    // Native Typography uses enum weights 100–900. Preserve the nearest weight.
    const int weight = std::clamp(int((run.weight + 50) / 100), 1, 9);
    OH_Drawing_SetTextStyleFontWeight(text.get(), FONT_WEIGHT_100 + weight - 1);
    OH_Drawing_SetTextStyleFontStyle(text.get(), run.italic ? FONT_STYLE_ITALIC : FONT_STYLE_NORMAL);
    if (run.family != "sans-serif") {
        const char* families[] = {run.family.c_str()};
        OH_Drawing_SetTextStyleFontFamilies(text.get(), 1, families);
    }
    OH_Drawing_SetTextStyleColor(text.get(), run.color);
    if (stroke) {
        pen.reset(OH_Drawing_PenCreate());
        if (!pen) throw std::runtime_error("Cannot create Harmony text outline");
        OH_Drawing_PenSetAntiAlias(pen.get(), true);
        OH_Drawing_PenSetColor(pen.get(), run.strokeColor);
        OH_Drawing_PenSetWidth(pen.get(), float(run.strokeWidth * 2));
        OH_Drawing_PenSetJoin(pen.get(), LINE_ROUND_JOIN);
        OH_Drawing_SetTextStyleForegroundPen(text.get(), pen.get());
    }
    Owner<OH_Drawing_TypographyCreate, OH_Drawing_DestroyTypographyHandler> builder(
        OH_Drawing_CreateTypographyHandler(style.get(), fonts), OH_Drawing_DestroyTypographyHandler);
    if (!builder) throw std::runtime_error("Cannot create Harmony typography builder");
    OH_Drawing_TypographyHandlerPushTextStyle(builder.get(), text.get());
    OH_Drawing_TypographyHandlerAddText(builder.get(), run.text.c_str());
    OH_Drawing_TypographyHandlerPopTextStyle(builder.get());
    Paragraph result(OH_Drawing_CreateTypography(builder.get()), OH_Drawing_DestroyTypography);
    if (!result) throw std::runtime_error("Cannot create Harmony text paragraph");
    // The host contract is a single shaped run, with width compression at paint time.
    OH_Drawing_TypographyLayout(result.get(), 2097152.);
    DrawingCheck();
    return result;
}

bool EndsWithSpace(const std::string& text) {
    const auto size = text.size();
    if (!size) return false;
    if (text.back() == ' ' || text.back() == '\t') return true;
    // The spaces of a typographer, U+2000 to U+200A, and the one as wide as a Chinese character, U+3000.
    return size >= 3 && (!text.compare(size - 3, 3, "\xe3\x80\x80") ||
        (!text.compare(size - 3, 2, "\xe2\x80") && uint8_t(text.back()) <= 0x8a));
}
// A line is as wide as what it shows, without the spaces at its end. The run after it starts behind them.
double Advance(OH_Drawing_Typography* paragraph, const TextRun& run, OH_Drawing_FontCollection* fonts) {
    if (!EndsWithSpace(run.text)) return OH_Drawing_TypographyGetLineWidth(paragraph, 0);
    TextRun closed = run, mark = run;
    closed.text += '.';
    mark.text = ".";
    const auto whole = Layout(closed, fonts), stop = Layout(mark, fonts);
    return std::max(0., OH_Drawing_TypographyGetLineWidth(whole.get(), 0) - OH_Drawing_TypographyGetLineWidth(stop.get(), 0));
}

struct Metrics { double advance, ascent, descent, baseline; };
Metrics Measure(OH_Drawing_Typography* paragraph, const TextRun& run, OH_Drawing_FontCollection* fonts) {
    if (run.text.empty()) return {0, 0, 0, 0};
    OH_Drawing_LineMetrics line{};
    if (!OH_Drawing_TypographyGetLineMetricsAt(paragraph, 0, &line))
        throw std::runtime_error("Cannot measure Harmony text line");
    const Metrics value{Advance(paragraph, run, fonts), line.ascender, line.descender,
                        OH_Drawing_TypographyGetAlphabeticBaseline(paragraph)};
    if (!std::isfinite(value.advance) || !std::isfinite(value.ascent) || !std::isfinite(value.descent) ||
        !std::isfinite(value.baseline) || value.advance < 0 || value.ascent < 0 || value.descent < 0)
        throw std::runtime_error("Invalid Harmony font metrics");
    return value;
}

class Canvas {
public:
    Canvas(uint32_t width, uint32_t height)
        : image{width, height, std::vector<uint8_t>(size_t(width) * height * 4)},
          bitmap_(nullptr, OH_Drawing_BitmapDestroy), canvas_(nullptr, OH_Drawing_CanvasDestroy) {
        OH_Drawing_Image_Info info{int32_t(width), int32_t(height), COLOR_FORMAT_RGBA_8888, ALPHA_FORMAT_PREMUL};
        bitmap_.reset(OH_Drawing_BitmapCreateFromPixels(&info, image.pixels.data(), width * 4));
        canvas_.reset(OH_Drawing_CanvasCreate());
        if (!bitmap_ || !canvas_) throw std::runtime_error("Cannot create Harmony text canvas");
        OH_Drawing_CanvasBind(canvas_.get(), bitmap_.get());
        OH_Drawing_CanvasClear(canvas_.get(), 0);
        DrawingCheck();
    }
    void Paint(OH_Drawing_Typography* paragraph, double x, double y, double scale) {
        OH_Drawing_CanvasSave(canvas_.get());
        OH_Drawing_CanvasTranslate(canvas_.get(), float(x), float(y));
        OH_Drawing_CanvasScale(canvas_.get(), float(scale), 1.f);
        OH_Drawing_TypographyPaint(paragraph, canvas_.get(), 0, 0);
        OH_Drawing_CanvasRestore(canvas_.get());
        DrawingCheck();
    }
    RasterImage Finish() {
        // Retire the canvas and bitmap before returning their borrowed backing store.
        canvas_.reset();
        bitmap_.reset();
        StraightAlpha(image.pixels);
        return std::move(image);
    }
    RasterImage image;
private:
    Owner<OH_Drawing_Bitmap, OH_Drawing_BitmapDestroy> bitmap_;
    Owner<OH_Drawing_Canvas, OH_Drawing_CanvasDestroy> canvas_;
};

RasterImage Draw(uint32_t width, uint32_t height, const std::vector<TextRun>& runs, OH_Drawing_FontCollection* fonts) {
    Canvas canvas(width, height);
    for (const auto& run : runs) {
        if (run.text.empty() || !run.maxWidth) continue;
        auto paragraph = Layout(run, fonts);
        const auto metrics = Measure(paragraph.get(), run, fonts);
        if (!metrics.advance) continue;
        const double scale = std::min(1., run.maxWidth / metrics.advance);
        const double top = run.y + metrics.ascent - metrics.baseline;
        if (run.strokeWidth > 0) {
            auto outline = Layout(run, fonts, true);
            canvas.Paint(outline.get(), run.x, top, scale);
        }
        canvas.Paint(paragraph.get(), run.x, top, scale);
    }
    return canvas.Finish();
}

void Set(JSVM_Env env, JSVM_Value object, const char* name, double number) {
    JSVM_Value value;
    Check(OH_JSVM_CreateDouble(env, number, &value));
    Check(OH_JSVM_SetNamedProperty(env, object, name, value));
}
JSVM_Value ToJsImage(JSVM_Env env, const RasterImage& image) {
    JSVM_Value object, buffer, pixels;
    void* destination = nullptr;
    Check(OH_JSVM_CreateObject(env, &object));
    Check(OH_JSVM_CreateArraybuffer(env, image.pixels.size(), &destination, &buffer));
    std::memcpy(destination, image.pixels.data(), image.pixels.size());
    Check(OH_JSVM_CreateTypedarray(env, JSVM_UINT8_ARRAY, image.pixels.size(), buffer, 0, &pixels));
    Set(env, object, "width", image.width);
    Set(env, object, "height", image.height);
    Check(OH_JSVM_SetNamedProperty(env, object, "pixels", pixels));
    return object;
}

JSVM_Value Ink(JSVM_Env env, OH_Drawing_Typography* paragraph, const Metrics& metrics, const TextRun& run) {
    JSVM_Value object;
    Check(OH_JSVM_CreateObject(env, &object));
    Set(env, object, "width", metrics.advance);
    Set(env, object, "ascent", metrics.ascent);
    Set(env, object, "descent", metrics.descent);
    double left = 0, top = 0, right = 0, bottom = 0;
    if (metrics.advance > 0) {
        const auto padding = static_cast<uint32_t>(std::ceil(run.size * 2));
        const auto width = std::ceil(metrics.advance) + padding * 2;
        const auto height = std::ceil(metrics.ascent + metrics.descent) + padding * 2;
        if (width > MaxDimension || height > MaxDimension) throw std::runtime_error("Harmony ink probe exceeds raster budget");
        Dimensions(uint32_t(width), uint32_t(height), MaxTextPixels);
        Canvas canvas{uint32_t(width), uint32_t(height)};
        const double baseline = padding + metrics.ascent;
        canvas.Paint(paragraph, padding, baseline - metrics.baseline, 1);
        auto minX = canvas.image.width, minY = canvas.image.height;
        uint32_t maxX = 0, maxY = 0;
        for (uint32_t y = 0; y < canvas.image.height; ++y) {
            for (uint32_t x = 0; x < canvas.image.width; ++x) {
                if (!canvas.image.pixels[(size_t(y) * canvas.image.width + x) * 4 + 3]) continue;
                minX = std::min(minX, x); minY = std::min(minY, y);
                maxX = std::max(maxX, x + 1); maxY = std::max(maxY, y + 1);
            }
        }
        if (minX < maxX && minY < maxY) {
            if (!minX || !minY || maxX == canvas.image.width || maxY == canvas.image.height)
                throw std::runtime_error("Harmony ink probe clipped");
            left = double(minX) - padding;
            right = double(maxX) - padding;
            top = double(minY) - baseline;
            bottom = double(maxY) - baseline;
        }
    }
    Set(env, object, "left", left); Set(env, object, "top", top);
    Set(env, object, "right", right); Set(env, object, "bottom", bottom);
    return object;
}

// The characters that a reader sees, by the Unicode data of the system. A JSVM may come without any of its own.
struct CharacterBreaks {
    decltype(&ubrk_open) open = nullptr;
    decltype(&ubrk_next) next = nullptr;
    decltype(&ubrk_close) close = nullptr;
};
const CharacterBreaks& SystemBreaks() {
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
std::vector<uint32_t> CharacterEnds(const std::u16string& text) {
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
bool FindsCharacters() noexcept {
    try { return CharacterEnds(u"e\u0301\u4e2d") == std::vector<uint32_t>{2, 3}; }
    catch (...) { return false; }
}
std::u16string Text16(JSVM_Env env, JSVM_Value value) {
    size_t length = 0;
    Check(OH_JSVM_GetValueStringUtf16(env, value, nullptr, 0, &length));
    if (length > 8192) throw std::runtime_error("Harmony text exceeds its limit of characters");
    std::u16string result(length + 1, u'\0');
    size_t copied = 0;
    Check(OH_JSVM_GetValueStringUtf16(env, value, result.data(), result.size(), &copied));
    if (copied != length) throw std::runtime_error("Incomplete Harmony text");
    result.resize(length);
    return result;
}

enum class Action { DecodeImage, MeasureText, MeasureInk, DrawText, Graphemes };
template <Action action>
JSVM_Value JSVM_CDECL RasterCall(JSVM_Env env, JSVM_CallbackInfo info) noexcept {
    try {
        JSVM_Value args[3];
        size_t count = 3;
        Check(OH_JSVM_GetCbInfo(env, info, &count, args, nullptr, nullptr));
        if (count != (action == Action::DrawText ? 3u : 1u)) throw std::runtime_error("Invalid Harmony raster arguments");
        if constexpr (action == Action::DecodeImage) {
            void* bytes = nullptr;
            size_t length = 0;
            Check(OH_JSVM_GetArraybufferInfo(env, args[0], &bytes, &length));
            return ToJsImage(env, Decode(static_cast<uint8_t*>(bytes), length));
        } else if constexpr (action == Action::Graphemes) {
            const auto ends = CharacterEnds(Text16(env, args[0]));
            JSVM_Value result;
            Check(OH_JSVM_CreateArrayWithLength(env, ends.size(), &result));
            for (size_t i = 0; i < ends.size(); ++i) {
                JSVM_Value end;
                Check(OH_JSVM_CreateUint32(env, ends[i], &end));
                Check(OH_JSVM_SetElement(env, result, uint32_t(i), end));
            }
            return result;
        } else {
            // Reset is available from API 18; keep the API 12 loader contract.
            using ResetDrawingError = void (*)();
            if (auto reset = reinterpret_cast<ResetDrawingError>(dlsym(RTLD_DEFAULT, "OH_Drawing_ErrorCodeReset")))
                reset();
            FontCollection fonts(OH_Drawing_CreateSharedFontCollection(), OH_Drawing_DestroyFontCollection);
            if (!fonts) throw std::runtime_error("Cannot create Harmony font collection");
            if constexpr (action == Action::DrawText) {
                const auto width = Unsigned(env, args[0], 1, MaxDimension);
                const auto height = Unsigned(env, args[1], 1, MaxDimension);
                Dimensions(width, height, MaxTextPixels);
                return ToJsImage(env, Draw(width, height, Runs(env, args[2], true), fonts.get()));
            } else {
                const auto runs = Runs(env, args[0], false);
                JSVM_Value result;
                Check(OH_JSVM_CreateArrayWithLength(env, runs.size(), &result));
                for (size_t i = 0; i < runs.size(); ++i) {
                    auto paragraph = Layout(runs[i], fonts.get());
                    const auto metric = Measure(paragraph.get(), runs[i], fonts.get());
                    JSVM_Value value;
                    if constexpr (action == Action::MeasureText)
                        Check(OH_JSVM_CreateDouble(env, metric.advance, &value));
                    else value = Ink(env, paragraph.get(), metric, runs[i]);
                    Check(OH_JSVM_SetElement(env, result, uint32_t(i), value));
                }
                return result;
            }
        }
    } catch (const std::exception& error) { OH_JSVM_ThrowError(env, nullptr, error.what()); }
      catch (...) { OH_JSVM_ThrowError(env, nullptr, "Unexpected Harmony raster failure"); }
    return nullptr;
}
}

void RasterBindings::Install(JSVM_Env env) {
    callbacks_[0] = {RasterCall<Action::DecodeImage>, nullptr};
    callbacks_[1] = {RasterCall<Action::MeasureText>, nullptr};
    callbacks_[2] = {RasterCall<Action::MeasureInk>, nullptr};
    callbacks_[3] = {RasterCall<Action::DrawText>, nullptr};
    callbacks_[4] = {RasterCall<Action::Graphemes>, nullptr};
    const char* names[] = {"decodeImage", "measureText", "measureTextInk", "drawText", "graphemes"};
    // The script finds the characters in its own way where the system does not.
    const size_t count = FindsCharacters() ? 5 : 4;
    JSVM_Value object, global;
    Check(OH_JSVM_CreateObject(env, &object));
    for (size_t i = 0; i < count; ++i) {
        JSVM_Value function;
        Check(OH_JSVM_CreateFunction(env, names[i], JSVM_AUTO_LENGTH, &callbacks_[i], &function));
        Check(OH_JSVM_SetNamedProperty(env, object, names[i], function));
    }
    Check(OH_JSVM_GetGlobal(env, &global));
    Check(OH_JSVM_SetNamedProperty(env, global, "EgretHarmonyRaster", object));
}
