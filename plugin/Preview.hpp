#pragma once

#include "Plate.hpp"

namespace reverberb::preview {

enum Source : unsigned { Pluck, Snare, Click, Mute };
constexpr const char *Names[] = {"Pluck", "Snare", "Click", "Mute"};
constexpr char SourceKey[] = "preview-source";
constexpr char DryKey[] = "preview-dry";

// Mono transients leave room to hear the stereo tail. Keep the same plate
// running during dry comparison so switching back reveals the current tail.
class Player {
    unsigned frame = 0, note = 0, period = 0;
    uint32_t seed = 371;
    float rate = 48000, fade = 0, volume = 0, dryMix = 0;
    Source current = Pluck;

    float sample() noexcept {
        constexpr float notes[] = {220.f, 329.6276f, 440.f, 293.6648f};
        const float t = float(frame) / rate;
        if (++frame >= period) {
            frame = 0;
            note = (note + 1) % 4;
        }
        switch (current) {
        case Pluck: {
            if (t >= .72f)
                return 0;
            const float a = Tau * notes[note] * t;
            return .23f * std::min(1.f, t * 900) *
                   (std::sin(a) * std::exp(-8 * t) + .5f * std::sin(2.01f * a) * std::exp(-15 * t) +
                    .23f * std::sin(4.97f * a) * std::exp(-34 * t));
        }
        case Snare: {
            if (t >= .38f)
                return 0;
            seed = 1664525u * seed + 1013904223u;
            const float noise = float(seed >> 8) / 8388608.f - 1;
            return .22f * noise * std::exp(-19 * t) + .18f * std::sin(Tau * 178 * t) * std::exp(-32 * t);
        }
        case Click:
            return t < .012f ? .38f * std::sin(Tau * 1350 * t) * std::exp(-440 * t) : 0.f;
        case Mute:
            return 0;
        }
        return 0;
    }

  public:
    void reset(float sampleRate, Source source, bool dry) noexcept {
        rate = sampleRate;
        period = unsigned(1.35f * rate);
        fade = 1.f / (.008f * rate);
        frame = note = 0;
        dryMix = dry ? 1.f : 0.f;
        current = source;
        volume = source == Mute ? 0.f : 1.f;
    }

    std::array<float, 2> tick(Engine &engine, Source source, bool dry) noexcept {
        if (source != current) {
            volume = std::max(0.f, volume - fade);
            if (volume == 0.f) {
                current = source;
                frame = note = 0;
            }
        } else if (source != Mute) {
            volume = std::min(1.f, volume + fade);
        }
        dryMix = std::clamp(dryMix + (dry ? fade : -fade), 0.f, 1.f);
        const float x = sample();
        auto y = engine.tick(x, x);
        for (float &s : y)
            s = std::clamp(volume * (s + (x - s) * dryMix), -.9f, .9f);
        return y;
    }
};
} // namespace reverberb::preview
