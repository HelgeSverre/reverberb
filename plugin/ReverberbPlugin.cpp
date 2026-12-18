#include "DistrhoPlugin.hpp"
#include "Plate.hpp"
#ifdef REVERBERB_PREVIEW
#include "Preview.hpp"
#endif

#include <atomic>
#include <cstdio>
#include <cstring>

START_NAMESPACE_DISTRHO
using namespace reverberb;

class ReverberbPlugin final : public Plugin {
    std::array<std::atomic<float>, ParamCount> parameters{};
    std::atomic<unsigned> snapshots{2};
    Engine engine;
#ifdef REVERBERB_PREVIEW
    static constexpr unsigned StateCount = 3;
    preview::Player player;
    std::atomic<preview::Source> source{preview::Pluck};
    std::atomic<bool> dry{false};
#else
    static constexpr unsigned StateCount = 1;
#endif

    Parameters read() const noexcept {
        Parameters values;
        for (unsigned i = 0; i < ParamCount; ++i)
            values[i] = parameters[i].load(std::memory_order_relaxed);
        return values;
    }

  public:
    ReverberbPlugin() : Plugin(ParamCount, 0, StateCount) {
        const auto initial = defaults();
        for (unsigned i = 0; i < ParamCount; ++i)
            parameters[i].store(initial[i], std::memory_order_relaxed);
        sampleRateChanged(getSampleRate());
    }

    const char *getLabel() const override { return "reverberb"; }
    const char *getDescription() const override { return "Morphing stereo plate reverb"; }
    const char *getMaker() const override { return "Helge Sverre Hessevik Liseth"; }
    const char *getHomePage() const override { return "https://helgesver.re"; }
    const char *getLicense() const override { return "GPL-3.0-or-later"; }
    uint32_t getVersion() const override { return d_version(0, 1, 0); }

    void initAudioPort(bool input, uint32_t index, AudioPort &port) override {
        port.groupId = kPortGroupStereo;
        Plugin::initAudioPort(input, index, port);
    }
    void initParameter(uint32_t i, Parameter &p) override {
        const auto &s = Specs[controlOf(i)];
        if (i < Globals) {
            p.name = s.name;
            p.symbol = s.symbol;
        } else {
            char name[64], symbol[64];
            const unsigned n = 1 + (i - Globals) / PerBank;
            std::snprintf(name, sizeof(name), "%u · %s", n, s.name);
            std::snprintf(symbol, sizeof(symbol), "p%u_%s", n, s.symbol);
            p.name = name;
            p.symbol = symbol;
        }
        p.unit = s.unit == Unit::Percent ? "" : unitName(s.unit);
        p.ranges.min = s.min;
        p.ranges.max = s.max;
        p.ranges.def = s.initial;
        p.hints = kParameterIsAutomatable;
    }
    void initState(uint32_t index, State &state) override {
#ifdef REVERBERB_PREVIEW
        if (index == 1) {
            state.key = preview::SourceKey;
            state.label = "Test signal";
            state.defaultValue = preview::Names[preview::Pluck];
            return;
        }
        if (index == 2) {
            state.key = preview::DryKey;
            state.label = "Dry comparison";
            state.defaultValue = "0";
            return;
        }
#else
        (void)index;
#endif
        state.key = SnapshotKey;
        state.label = "Snapshot count";
        state.defaultValue = "2";
    }
    String getState(const char *key) const override {
#ifdef REVERBERB_PREVIEW
        if (std::strcmp(key, preview::SourceKey) == 0)
            return String(preview::Names[source.load()]);
        if (std::strcmp(key, preview::DryKey) == 0)
            return String(dry.load() ? "1" : "0");
#endif
        if (std::strcmp(key, SnapshotKey) == 0)
            return String(snapshots.load(std::memory_order_relaxed) == 3 ? "3" : "2");
        return String();
    }
    void setState(const char *key, const char *value) override {
#ifdef REVERBERB_PREVIEW
        if (std::strcmp(key, preview::SourceKey) == 0) {
            for (unsigned i = 0; i <= preview::Mute; ++i)
                if (std::strcmp(value, preview::Names[i]) == 0)
                    source.store(preview::Source(i));
        }
        if (std::strcmp(key, preview::DryKey) == 0)
            dry.store(std::strcmp(value, "1") == 0);
#endif
        if (std::strcmp(key, SnapshotKey) == 0)
            snapshots.store(std::strcmp(value, "3") == 0 ? 3 : 2, std::memory_order_relaxed);
    }
    float getParameterValue(uint32_t i) const override {
        return i < ParamCount ? parameters[i].load(std::memory_order_relaxed) : 0.f;
    }
    void setParameterValue(uint32_t i, float value) override {
        if (i < ParamCount && std::isfinite(value))
            parameters[i].store(bounded(controlOf(i), value), std::memory_order_relaxed);
    }
    void sampleRateChanged(double rate) override {
        engine.prepare(float(rate));
        activate();
    }
    void activate() override {
        engine.reset(read(), snapshots.load(std::memory_order_relaxed));
#ifdef REVERBERB_PREVIEW
        player.reset(float(getSampleRate()), source.load(), dry.load());
#endif
    }
    void run(const float **inputs, float **outputs, uint32_t frames) override {
#ifdef REVERBERB_PREVIEW
        (void)inputs;
        const auto selected = source.load(std::memory_order_relaxed);
        const bool compare = dry.load(std::memory_order_relaxed);
#endif
        for (uint32_t i = 0; i < frames; ++i) {
            if (i % 64 == 0)
                engine.retarget(read(), snapshots.load(std::memory_order_relaxed));
#ifdef REVERBERB_PREVIEW
            const auto y = player.tick(engine, selected, compare);
#else
            const auto y = engine.tick(inputs[0][i], inputs[1][i]);
#endif
            outputs[0][i] = y[0];
            outputs[1][i] = y[1];
        }
    }
};
Plugin *createPlugin() {
    return new ReverberbPlugin;
}
END_NAMESPACE_DISTRHO
