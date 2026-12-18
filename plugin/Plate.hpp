#pragma once
#include "Parameters.hpp"
#include <vector>

namespace reverberb {
constexpr float Tau = 6.2831853071795864769f;

// Reads count backwards from the next write. All storage is allocated at
// sample-rate changes, including headroom for the largest room and LFO swing.
class Delay {
    std::vector<float> buffer;
    size_t cursor = 0;

  public:
    void prepare(float capacity) {
        buffer.assign(static_cast<size_t>(std::ceil(capacity)) + 2, 0.f);
        cursor = 0;
    }
    void reset() noexcept {
        std::fill(buffer.begin(), buffer.end(), 0.f);
        cursor = 0;
    }
    void push(float x) noexcept {
        buffer[cursor] = x;
        if (++cursor == buffer.size())
            cursor = 0;
    }
    float tap(float samples) const noexcept {
        const auto size = buffer.size();
        samples = std::clamp(samples, 1.f, float(size - 1));
        const auto whole = static_cast<size_t>(samples);
        const auto i = cursor >= whole ? cursor - whole : cursor + size - whole;
        const auto j = i ? i - 1 : size - 1;
        const float fraction = samples - float(whole);
        return buffer[i] * (1.f - fraction) + buffer[j] * fraction;
    }
    float allpass(float input, float delay, float gain) noexcept {
        const float z = tap(delay);
        const float v = input + gain * z;
        push(v);
        return z - gain * v;
    }
};

class Plate {
    static constexpr float diffusionRefs[] = {142, 107, 379, 277};
    static constexpr float modRefs[] = {672, 908};
    static constexpr float firstRefs[] = {4453, 4217};
    static constexpr float allpassRefs[] = {1800, 2656};
    static constexpr float lastRefs[] = {3720, 3163};
    static constexpr float taps[2][7] = {{266, 2974, 1913, 1996, 1990, 187, 1066},
                                         {353, 3627, 1228, 2673, 2111, 335, 121}};
    struct Branch {
        Delay modulated, first, allpass, last;
        float lowpass = 0, feedback = 0, lowCut = 0;
        void reset() noexcept {
            modulated.reset();
            first.reset();
            allpass.reset();
            last.reset();
            lowpass = feedback = lowCut = 0;
        }
    };
    Branch tank[2];
    Delay predelay, diffusers[4];
    float sampleRate = 0, scale = 0, inputLP = 0, phase = 0;

    float coefficient(float hz) const noexcept { return 1.f - std::exp(-Tau * hz / sampleRate); }
    float output(unsigned side, float factor, float cut) noexcept {
        const auto &t = taps[side];
        auto &a = tank[side];
        const auto &b = tank[1 - side];
        const float wet = .6f * (b.first.tap(t[0] * factor) + b.first.tap(t[1] * factor) -
                                 b.allpass.tap(t[2] * factor) + b.last.tap(t[3] * factor) -
                                 a.first.tap(t[4] * factor) - a.allpass.tap(t[5] * factor) -
                                 a.last.tap(t[6] * factor));
        a.lowCut += cut * (wet - a.lowCut);
        return wet - a.lowCut;
    }

  public:
    void prepare(float rate) {
        sampleRate = rate;
        scale = rate / 29761.f;
        predelay.prepare(.25f * rate);
        for (unsigned i = 0; i < 4; ++i)
            diffusers[i].prepare(diffusionRefs[i] * scale);
        for (unsigned i = 0; i < 2; ++i) {
            tank[i].modulated.prepare((modRefs[i] * 2.f + 48.f) * scale);
            tank[i].first.prepare(firstRefs[i] * 2.f * scale);
            tank[i].allpass.prepare(allpassRefs[i] * 2.f * scale);
            tank[i].last.prepare(lastRefs[i] * 2.f * scale);
        }
        reset();
    }
    void reset() noexcept {
        predelay.reset();
        for (auto &ap : diffusers)
            ap.reset();
        for (auto &branch : tank)
            branch.reset();
        phase = inputLP = 0;
    }
    std::array<float, 2> tick(float left, float right, const Targets &p) noexcept {
        const float freeze = p[Freeze];
        const float decay = std::min(p[Decay], .98f);
        const float feedback = decay + (1.f - decay) * freeze;
        const float damp = p[Damping] * .8f * (1.f - freeze);
        const float size = p[RoomSize];
        const float delayed = predelay.tap(p[Predelay] / 1000.f * sampleRate);
        predelay.push(.5f * (left + right));
        inputLP += coefficient(p[HighCut]) * (delayed - inputLP);
        float x = inputLP;
        const float diffusion = std::min(p[Diffusion], .96f);
        for (unsigned i = 0; i < 4; ++i)
            x = diffusers[i].allpass(x, diffusionRefs[i] * scale,
                                     i < 2 ? diffusion : diffusion * (.625f / .75f));
        x *= std::max(0.f, 1.f - 1.25f * freeze);

        const float lfo[] = {std::sin(phase), std::cos(phase)};
        phase += Tau * p[Rate] / sampleRate;
        if (phase > Tau)
            phase -= Tau;
        const float excursion = p[Depth] * 48.f * scale;
        // Fractional interpolation leaks energy on every pass through the
        // feedback loop. At full freeze use integer taps inside the tank.
        const auto snap = [freeze](float n) { return n + (std::round(n) - n) * freeze; };
        for (unsigned i = 0; i < 2; ++i) {
            auto &b = tank[i];
            const float len = std::max(1.f, modRefs[i] * scale * size + excursion * lfo[i]);
            const float a = b.modulated.allpass(x + tank[1 - i].feedback * feedback, snap(len), .7f);
            const float d = b.first.tap(snap(firstRefs[i] * scale * size));
            b.first.push(a);
            b.lowpass += (1.f - damp) * (d - b.lowpass);
            const float v =
                b.allpass.allpass(b.lowpass * feedback, snap(allpassRefs[i] * scale * size), .5f);
            b.feedback = b.last.tap(snap(lastRefs[i] * scale * size));
            b.last.push(v);
        }
        const float cut = coefficient(p[LowCut]);
        const float l = output(0, scale * size, cut);
        const float r = output(1, scale * size, cut);
        const float mid = .5f * (l + r), side = .5f * (l - r) * p[Width];
        return {mid + side, mid - side};
    }
};

// Ramp the already-morphed values. Delay times are the actual moving read
// heads, so smoothing them preserves the glide of the original instrument.
class Engine {
    Plate plate;
    Targets current{}, goal{}, step{};
    std::array<unsigned, ControlCount> duration{}, remaining{};
    static Targets audioTargets(const Parameters &p, unsigned count) noexcept {
        auto result = morph(p, count);
        result[Output] = std::pow(10.f, result[Output] / 20.f);
        return result;
    }

  public:
    void prepare(float sampleRate) {
        plate.prepare(sampleRate);
        for (unsigned i = 0; i < ControlCount; ++i)
            duration[i] = std::max(1u, unsigned(std::round(Specs[i].rampMs * .001f * sampleRate)));
    }
    void reset(const Parameters &p, unsigned count) noexcept {
        plate.reset();
        current = goal = audioTargets(p, count);
        remaining.fill(0);
    }
    void retarget(const Parameters &p, unsigned count) noexcept {
        const auto target = audioTargets(p, count);
        for (unsigned i = 0; i < ControlCount; ++i) {
            if (goal[i] == target[i])
                continue;
            goal[i] = target[i];
            remaining[i] = duration[i];
            step[i] = i == Output ? std::pow(goal[i] / current[i], 1.f / float(duration[i]))
                                  : (goal[i] - current[i]) / float(duration[i]);
        }
    }
    std::array<float, 2> tick(float l, float r) noexcept {
        for (unsigned i = 0; i < ControlCount; ++i) {
            if (!remaining[i])
                continue;
            if (--remaining[i] == 0)
                current[i] = goal[i];
            else if (i == Output)
                current[i] *= step[i];
            else
                current[i] += step[i];
        }
        const auto wet = plate.tick(l, r, current);
        return {(l + (wet[0] - l) * current[Mix]) * current[Output],
                (r + (wet[1] - r) * current[Mix]) * current[Output]};
    }
};
} // namespace reverberb
