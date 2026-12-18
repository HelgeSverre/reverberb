#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>

namespace reverberb {
enum Control : unsigned {
    Mix,
    Output,
    Morph,
    Decay,
    Damping,
    Predelay,
    LowCut,
    Diffusion,
    Depth,
    Rate,
    Width,
    HighCut,
    Freeze,
    RoomSize,
    ControlCount
};

constexpr unsigned Globals = 3;
constexpr unsigned PerBank = ControlCount - Globals;
constexpr unsigned ParamCount = Globals + 3 * PerBank;
static_assert(ParamCount == 36);
constexpr char SnapshotKey[] = "snapshot-count";

enum class Unit { Percent, Db, Hz, Ms, Ratio };
struct Spec {
    const char *name;
    const char *symbol;
    Unit unit;
    float min, max, initial, rampMs;
};
constexpr std::array<Spec, ControlCount> Specs{{
    {"Mix", "mix", Unit::Percent, 0, 1, .35f, 20},
    {"Output Gain", "output_gain", Unit::Db, -30, 12, 0, 50},
    {"Morph", "morph", Unit::Percent, 0, 1, 0, 0},
    {"Decay", "decay", Unit::Percent, 0, 1, .5f, 30},
    {"Damping", "damping", Unit::Percent, 0, 1, .3f, 30},
    {"Predelay", "predelay", Unit::Ms, 0, 250, 10, 100},
    {"Low Cut", "low_cut", Unit::Hz, 20, 1000, 250, 30},
    {"Diffusion", "diffusion", Unit::Percent, 0, 1, .75f, 30},
    {"Mod Depth", "mod_depth", Unit::Percent, 0, 1, .25f, 30},
    {"Mod Rate", "mod_rate", Unit::Hz, .01f, 8, .9f, 30},
    {"Width", "width", Unit::Percent, 0, 2, 1, 30},
    {"Input High Cut", "input_high_cut", Unit::Hz, 1000, 20000, 10000, 30},
    {"Freeze", "freeze", Unit::Percent, 0, 1, 0, 100},
    {"Size", "size", Unit::Ratio, .5f, 2, 1, 200},
}};

constexpr unsigned indexOf(Control key, unsigned bank) noexcept {
    return key < Globals ? unsigned(key) : key + bank * PerBank;
}
constexpr Control controlOf(unsigned index) noexcept {
    return Control(index < Globals ? index : Globals + (index - Globals) % PerBank);
}
constexpr const char *unitName(Unit unit) noexcept {
    switch (unit) {
    case Unit::Db:
        return "dB";
    case Unit::Hz:
        return "Hz";
    case Unit::Ms:
        return "ms";
    case Unit::Ratio:
        return "x";
    case Unit::Percent:
        return "%";
    }
    return "";
}
inline float bounded(Control key, float value) noexcept {
    const auto &spec = Specs[key];
    return std::isfinite(value) ? std::clamp(value, spec.min, spec.max) : spec.initial;
}

using Parameters = std::array<float, ParamCount>;
using Targets = std::array<float, ControlCount>;
constexpr Parameters defaults() noexcept {
    Parameters p{};
    for (unsigned i = 0; i < ParamCount; ++i)
        p[i] = Specs[controlOf(i)].initial;
    return p;
}

// The picture and the plate use the same lane. In two-bank mode the last
// half holds bank 2, so adding bank 3 never rescales existing automation.
inline Targets morph(const Parameters &p, unsigned count) noexcept {
    Targets t{};
    t[Mix] = p[Mix];
    t[Output] = p[Output];
    t[Morph] = std::min(p[Morph], count == 3 ? 1.f : .5f);
    const unsigned first = t[Morph] <= .5f ? 0 : 1;
    const float amount = t[Morph] * 2.f - float(first);
    for (unsigned i = Globals; i < ControlCount; ++i) {
        const float a = p[i + first * PerBank];
        const float b = p[i + (first + 1) * PerBank];
        t[i] = amount == 1.f ? b : a + (b - a) * amount;
    }
    return t;
}
} // namespace reverberb
