#include "Comic.hpp"
#include "Plate.hpp"
#include "Preview.hpp"
#include <cstdio>
#include <cstdlib>

namespace {
using namespace reverberb;
using namespace reverberb::comic;

void check(bool pass, const char *what) {
    if (pass)
        return;
    std::fprintf(stderr, "Failed: %s\n", what);
    std::exit(1);
}

void parameters() {
    auto p = defaults();
    for (unsigned i = 0; i < ParamCount; ++i) {
        const auto key = controlOf(i);
        check(p[i] == Specs[key].initial, "bank default");
        check(indexOf(key, i < Globals ? 0 : (i - Globals) / PerBank) == i,
              "round-trip host parameter index");
        const auto n = normalize(key, p[i]);
        check(std::abs(denormalize(key, n) - p[i]) < .002f, "round-trip drag range");
    }
    p[indexOf(Decay, 0)] = .125f;
    p[indexOf(Decay, 1)] = .375f;
    p[indexOf(Decay, 2)] = .875f;
    for (float m : {0.f, .25f, .5f, .75f, 1.f}) {
        p[Morph] = m;
        const float left = .125f + std::min(m, .5f) * .5f;
        check(morph(p, 2)[Decay] == left, "bank two holds past midpoint");
        check(morph(p, 3)[Decay] == left + std::max(m - .5f, 0.f), "three-bank interpolation");
        check(morph(p, 3)[Mix] == p[Mix], "global mix unaffected");
    }
    float v;
    check(parse(Output, "-6.25", v) && v == -6.25f, "signed dB");
    check(parse(Width, "175", v) && v == 1.75f, "width above 100 percent");
    check(parse(RoomSize, "1,25", v) && v == 1.25f, "decimal comma");
    check(parse(HighCut, "23000", v) && v == 20000, "clamp out-of-range value");
    check(!parse(Freeze, ".", v) && !parse(Freeze, "1.2.3", v) && !parse(Mix, "nan", v),
          "invalid entry");
}

void controls() {
    auto t = morph(defaults(), 2);
    for (float limit : {0.f, 1.f}) {
        t[Decay] = t[Depth] = limit;
        t[RoomSize] = .5f + 1.5f * limit;
        t[Predelay] = 250 * limit;
        for (int frame = 0; frame < 32; ++frame) {
            const Pose pose(t, Turn * frame / 32);
            for (unsigned i = 0; i < ControlCount; ++i) {
                for (bool labels : {true, false})
                    check(hitTest(Tags[i].center, pose, 2, labels).key == i, "every label is reachable");
            }
            for (float side : {-1.f, 1.f}) {
                const auto edge = hitTest(pose.handle(Decay, side), pose, 3, true);
                const auto cap = hitTest(pose.handle(RoomSize, side), pose, 3, true);
                check(edge.key == Decay && edge.delta(side, 0) > 0 && edge.delta(0, side) == 0,
                      "horizontal handle");
                check(cap.key == RoomSize && cap.delta(0, side) > 0 && cap.delta(side, 0) == 0,
                      "vertical handle");
            }
        }
    }
    for (unsigned count : {2u, 3u})
        for (unsigned i = 0; i < count; ++i) {
            const float x = cardX(i, count);
            check(swipe(x, count) == i * .5f, "snapshot swipe");
            const Hit card = hitTest({x, 745}, Pose(t, 0), count, true);
            check(card.action == Action::Card && card.card == i, "snapshot hit");
        }
}

// Reference values from the original plate, stereo unit impulse, one
// second, wet only. Allow for differences between standard math libraries.
void impulse(float rate, double expectedEnergy, bool modulated = false) {
    Plate plate;
    plate.prepare(rate);
    auto p = morph(defaults(), 2);
    if (modulated) {
        p[RoomSize] = 1.72f;
        p[Predelay] = 3.456f;
        p[Depth] = .4f;
        p[Rate] = 3.4f;
        p[LowCut] = 37;
        p[HighCut] = 17324;
        p[Width] = 1.84f;
        p[Damping] = .45f;
        p[Decay] = .8f;
        p[Diffusion] = .9f;
    }
    double energy = 0;
    for (int i = 0; i < int(rate); ++i) {
        const float x = i == 0 ? 1.f : 0.f;
        const auto y = plate.tick(x, x, p);
        energy += y[0] * y[0] + y[1] * y[1];
        if (!modulated && rate == 48000 && i == 2880)
            check(std::abs(y[0] - .0036344146f) < 1e-6f, "left impulse sample");
        if (!modulated && rate == 48000 && i == 5760)
            check(std::abs(y[1] + .00014014542f) < 1e-6f, "right impulse sample");
    }
    check(std::abs(energy - expectedEnergy) < .0002, "reference impulse energy");
    plate.reset();
    for (int i = 0; i < rate * .4; ++i)
        check(plate.tick(0, 0, p) == std::array<float, 2>{}, "reset clears delay memory");
}

void audition() {
    Engine engine;
    engine.prepare(48000);
    preview::Player player;
    for (auto source : {preview::Pluck, preview::Snare, preview::Click}) {
        engine.reset(defaults(), 2);
        player.reset(48000, source, false);
        double attack = 0, tail = 0, repeat = 0;
        for (unsigned i = 0; i < 65800; ++i) {
            const auto y = player.tick(engine, source, false);
            if (i < 960)
                attack += y[0] * y[0];
            // All three mono sources have ended by 720 ms.
            if (i >= 35000 && i < 62400)
                tail += (y[0] - y[1]) * (y[0] - y[1]);
            if (i >= 64800)
                repeat += y[0] * y[0];
        }
        check(attack > .01 && repeat > .01, "preview starts and repeats");
        check(tail > 1e-9, "preview has a stereo reverb tail");
        for (int i = 0; i < 480; ++i)
            player.tick(engine, preview::Mute, false);
        check(player.tick(engine, preview::Mute, false) == std::array<float, 2>{},
              "mute fades to silence");
    }

    // Switch away from mute. Dry monitoring must let the plate keep ringing.
    double dry = 0, wet = 0;
    for (int i = 0; i < 9600; ++i) {
        const auto y = player.tick(engine, preview::Click, i < 4800);
        if (i < 960)
            dry += y[0] * y[0];
        else if (i < 4800)
            check(y == std::array<float, 2>{}, "dry click ends without a tail");
        else
            wet += y[0] * y[0];
    }
    check(dry > .001 && wet > .00001, "switching back from dry reveals the tail");
}

void dynamics() {
    Engine engine;
    engine.prepare(48000);
    auto p = defaults();
    p[Mix] = 0;
    engine.reset(p, 2);
    check(engine.tick(.5f, -.25f) == std::array<float, 2>{.5f, -.25f}, "dry signal");
    p[Output] = -20;
    engine.retarget(p, 2);
    for (int i = 0; i < 2400; ++i) {
        const float y = engine.tick(1, 0)[0];
        if (i == 1199)
            check(std::abs(y - std::sqrt(.1f)) < .0001f, "log gain halfway");
        if (i == 2399)
            check(std::abs(y - .1f) < .00001f, "gain ramp time");
    }

    p = defaults();
    p[Mix] = 1;
    p[Decay] = .9f;
    engine.reset(p, 2);
    double late = 0;
    for (int i = 0; i < 144000; ++i) {
        if (i == 6000) {
            p[Freeze] = 1;
            engine.retarget(p, 2);
        }
        const float x = i == 0 ? 1.f : 0.f;
        const auto y = engine.tick(x, x);
        if (i > 120000)
            late += y[0] * y[0] + y[1] * y[1];
    }
    check(late > 1e-6 && std::isfinite(late), "freeze sustains the tail");
    for (auto sr : {22050.f, 192000.f}) {
        engine.prepare(sr);
        for (unsigned i = Globals; i < ControlCount; ++i) {
            p[i] = Specs[i].min;
            p[i + PerBank] = Specs[i].max;
            p[i + 2 * PerBank] = Specs[i].max;
        }
        p[Freeze + PerBank] = 0;
        engine.reset(p, 3);
        for (int i = 0; i < 200000; ++i) {
            if (i % 20000 == 0) {
                p[Morph] = float((i / 20000) % 3) * .5f;
                engine.retarget(p, 3);
            }
            for (float y : engine.tick(i % 8000 == 0 ? .25f : 0.f, 0))
                check(std::isfinite(y) && std::abs(y) < 10, "finite morph at extremes");
        }
    }
}
} // namespace

int main() {
    parameters();
    controls();
    impulse(44100, .6305142917);
    impulse(48000, .6887590143);
    impulse(96000, .5316814174);
    impulse(44100, 2.3983498682, true);
    impulse(48000, 2.8132564209, true);
    impulse(96000, 2.2695500553, true);
    dynamics();
    audition();
}
