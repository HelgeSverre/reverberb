#pragma once
#include "Parameters.hpp"

#include <string_view>

namespace reverberb::comic {
constexpr float W = 1672, H = 1008, PanelHeight = 941;
constexpr float Turn = 6.2831853071795864769f;
struct XY {
    float x, y;
};

struct Tag {
    const char *title;
    XY center;
    float width, degrees;
    bool primary;
    const char *hint;
    float angle() const { return degrees * Turn / 360; }
};
constexpr std::array<Tag, ControlCount> Tags{{
    {"MIX", {468, 452}, 142, -8, false, "Flood the dry outlines with yellow"},
    {"OUTPUT", {318, 668}, 220, -8, false, "Inflate the glove and the blast"},
    {"MORPH", {1271, 892}, 238, -4, true, "Blend the poses · 0% is 1, 50% is 2, 100% is 3"},
    {"DECAY", {1254, 442}, 180, -17, true, "Pull either side of the O out to extend the echo trail"},
    {"DAMPING", {1370, 264}, 203, -8, false, "Fade the last letters into the paper"},
    {"PREDELAY", {569, 245}, 219, -10, true, "Open the gap between KA and DOOM"},
    {"LOW CUT", {126, 471}, 224, -8, false, "Raise the cutoff to thin the waves on the gong"},
    {"DIFFUSION", {1421, 132}, 233, -14, true, "Scatter the dots behind the echoes"},
    {"DEPTH", {819, 395}, 176, -8, false, "Bend the letters off their baseline"},
    {"RATE", {569, 753}, 191, -8, false, "Change the speed of the punches"},
    {"WIDTH", {702, 630}, 180, -8, false, "Pull the red and black ink plates apart"},
    {"HI CUT", {635, 94}, 233, -8, false, "Lower the cutoff to extinguish the lightning"},
    {"FREEZE", {1538, 452}, 191, -12, true, "Grow ice on the punctuation and stop the action"},
    {"SIZE", {1170, 98}, 190, -8, true, "Pull the top or bottom of the O out to enlarge the room"},
}};

// The renderer and pointer handling share a pose, including the transformed
// handle locations. The origin of each letter is its optical center.
struct Pose {
    Targets p;
    float phase, live, kick, swing, gap, x, y, sx, sy, tilt, end, run;

    Pose(const Targets &values, float time) : p(values), phase(time) {
        live = 1 - p[Freeze];
        kick = std::pow(.5f + .5f * std::cos(phase), 5.f) * live;
        swing = live * p[Depth] * std::sin(phase);
        gap = (p[Predelay] - 42) * .58f;
        x = 946 + gap * .39f + 17 * swing;
        y = 344 + 20 * swing - 9 * kick;
        sx = .55f + p[Decay] * .6f;
        const float size = (p[RoomSize] - .5f) / 1.5f;
        sy = (y - 23) / 290 * (.5f + .5f * size * (1.65f - .65f * size));
        tilt = p[Depth] * .078f + .101f * swing;
        end = 1418 + p[Decay] * 198;
        run = (end - x) / 655;
    }
    float wobble(float i) const { return live * (1 + p[Depth] * 36) * std::sin(phase + i * .64f); }
    float rise(float i) const { return y - 18 - i * 8.4f + wobble(i); }
    XY dash() const { return {621 + gap * .23f, 416 - wobble(2)}; }
    XY bang() const { return {end, rise(6) - 44}; }
    XY anchor(Control key, float side) const {
        return key == Decay ? XY{89 * side * sx, -13 * sy} : XY{-11 * side * sx, 290 * side * sy};
    }
    XY handle(Control key, float side) const {
        const auto a = anchor(key, side);
        const float c = std::cos(tilt), s = std::sin(tilt);
        return {x + a.x * c - a.y * s, y + a.y * c + a.x * s};
    }
};

enum class Action { None, Parameter, Card, Pause, Labels, Count };
struct Hit {
    Action action = Action::None;
    Control key = ControlCount;
    unsigned card = 0;
    float side = 0;
    static Hit param(Control key, float side = 0) { return {Action::Parameter, key, 0, side}; }
    float delta(float dx, float dy) const {
        if (side != 0)
            return side * (key == Decay ? dx / 205 : dy / 245);
        return (dx - dy) / 440;
    }
};
constexpr float cardX(unsigned i, unsigned count) {
    return 1523.f - (count - 1 - i) * 247.f;
}
inline float swipe(float x, unsigned count) {
    return std::clamp((x - cardX(0, count)) / 494.f, 0.f, (count - 1) * .5f);
}

inline Hit hitTest(XY pos, const Pose &pose, unsigned count, bool all, Control expanded = ControlCount) {
    const float x = pos.x, y = pos.y;
    if (y >= H)
        return {};
    if (y >= PanelHeight) {
        if (x < 151)
            return {Action::Pause};
        if (x < 388)
            return {Action::Labels};
        if (x < 635)
            return {Action::Count};
        return {};
    }
    const auto near = [&](XY p, float r) { return std::hypot(p.x - x, p.y - y) < r; };
    for (float side : {-1.f, 1.f})
        for (Control key : {Decay, RoomSize})
            if (near(pose.handle(key, side), 34))
                return Hit::param(key, side);

    for (unsigned i = 0; i < ControlCount; ++i) {
        const Tag &t = Tags[i];
        if (!t.primary && !all && expanded != i) {
            if (near(t.center, 34))
                return Hit::param(Control(i));
            continue;
        }
        const float dx = x - t.center.x, dy = y - t.center.y, c = std::cos(t.angle()),
                    s = std::sin(t.angle());
        if (std::abs(dx * c + dy * s) <= t.width * .5f + 5 && std::abs(dy * c - dx * s) <= 31)
            return Hit::param(Control(i));
    }
    if (y > 641 && y <= 867)
        for (unsigned i = 0; i < count; ++i)
            if (std::abs(x - cardX(i, count)) < 123.5f)
                return {Action::Card, Morph, i};

    // A silent band still has a target when its last wave or bolt disappears.
    if (x < 258 && y >= 282 && y < 660)
        return Hit::param(LowCut);
    if (x >= 477 && x < 802 && y < 196)
        return Hit::param(HighCut);
    if (near(pose.bang(), 77))
        return Hit::param(Freeze);
    if (near(pose.dash(), 65) || (x >= 467 && x < 720 && y >= 265 && y < 313))
        return Hit::param(Predelay);
    if (near({pose.x + 243 * pose.run, pose.rise(2)}, 73))
        return Hit::param(Decay);
    if (near({360, 685}, 109))
        return Hit::param(Output);
    return {};
}

// Match the original editor's skew for the time and frequency controls.
inline bool skewed(Control key) {
    return key == Predelay || key == Rate || key == LowCut || key == HighCut;
}
inline float normalize(Control key, float v) {
    const auto &s = Specs[key];
    const float n = (bounded(key, v) - s.min) / (s.max - s.min);
    return skewed(key) ? std::sqrt(n) : n;
}
inline float denormalize(Control key, float n) {
    const auto &s = Specs[key];
    return s.min + (s.max - s.min) * (skewed(key) ? n * n : n);
}
inline float displayValue(Control key, float v) {
    return Specs[key].unit == Unit::Percent ? v * 100 : v;
}

// Only decimal numbers are accepted. Parsing is independent of host locale.
inline bool parse(Control key, std::string_view text, float &value) {
    bool negative = false, point = false, digit = false;
    float n = 0, place = .1f;
    if (!text.empty() && (text.front() == '-' || text.front() == '+')) {
        negative = text.front() == '-';
        text.remove_prefix(1);
    }
    for (char ch : text) {
        if ((ch == '.' || ch == ',') && !point) {
            point = true;
            continue;
        }
        if (ch < '0' || ch > '9')
            return false;
        digit = true;
        if (point) {
            n += (ch - '0') * place;
            place *= .1f;
        } else
            n = n * 10 + float(ch - '0');
    }
    if (!digit || !std::isfinite(n))
        return false;
    value = bounded(key, (negative ? -n : n) / displayValue(key, 1));
    return true;
}
} // namespace reverberb::comic
