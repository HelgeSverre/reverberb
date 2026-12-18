#include "Artwork.hpp"
#ifdef REVERBERB_PREVIEW
#include "Preview.hpp"
#endif
#include <chrono>
#include <cstdio>
#include <cstring>
#include <string>

namespace reverberb::comic {

class Editor final : public Artwork {
#ifdef REVERBERB_PREVIEW
    static constexpr float EditorHeight = H + 80;
    preview::Source source = preview::Pluck;
    bool dry = false;
    // Button bounds are shared between the preview strip and its hit test.
    struct PreviewButton {
        float x, width;
        const char *name;
    };
    static constexpr PreviewButton buttons[] = {{220, 190, "PLUCK"}, {416, 190, "SNARE"},
                                                {612, 190, "CLICK"}, {808, 190, "MUTE"},
                                                {1212, 180, "DRY"},  {1398, 250, "REVERBERB"}};
    void previewClick(float x) {
        for (unsigned i = 0; i < std::size(buttons); ++i) {
            if (x < buttons[i].x || x >= buttons[i].x + buttons[i].width)
                continue;
            if (i <= preview::Mute) {
                source = preview::Source(i);
                setState(preview::SourceKey, preview::Names[source]);
            } else {
                dry = i == 4;
                setState(preview::DryKey, dry ? "1" : "0");
            }
            return;
        }
    }
    void previewStrip() {
        box(0, H, W, 80, Color(42, 38, 34));
        label("TEST SIGNAL", {110, H + 40}, 26, 170, paper, false);
        label("MONITOR", {1105, H + 40}, 26, 158, paper, false);
        for (unsigned i = 0; i < std::size(buttons); ++i) {
            const auto &b = buttons[i];
            const bool selected = i <= preview::Mute ? i == source : i == (dry ? 4u : 5u);
            const Color accent = i == preview::Mute ? red : i <= preview::Mute ? yellow : cyan;
            box(b.x, H + 10, b.width, 60, selected ? accent : ink);
            label(b.name, {b.x + b.width / 2, H + 40}, 28, b.width - 30, selected ? ink : paper);
        }
    }
#else
    static constexpr float EditorHeight = H;
#endif
    using Clock = std::chrono::steady_clock;
    Clock::time_point lastFrame = Clock::now();
    Parameters values = defaults();
    unsigned count = 2, edit = 0;
    int copyTo = -1;
    bool paused = false, labels = false;
    float phase = 0;
    Pose pose{morph(values, count), phase};
    Hit hover;
    Control typing = ControlCount, lastClick = ControlCount;
    std::string textInput;
    uint32_t clickTime = 0;
    struct Drag {
        Hit hit;
        unsigned index;
        XY last;
        float normalized;
        bool started;
    } drag{};

    Control active() const {
        if (typing != ControlCount)
            return typing;
        if (drag.hit.action != Action::None)
            return drag.hit.key;
        return hover.action == Action::Parameter ? hover.key : ControlCount;
    }
    XY logical(double x, double y) const {
        return {float(x) * W / getWidth(), float(y) * EditorHeight / getHeight()};
    }
    void change(unsigned index, float value) {
        values[index] = bounded(controlOf(index), value);
        setParameterValue(index, values[index]);
    }
    void set(unsigned index, float value) {
        editParameter(index, true);
        change(index, value);
        editParameter(index, false);
        repaint();
    }
    void setCount(unsigned n) {
        if (count == n)
            return;
        endDrag(false);
        typing = ControlCount;
        copyTo = -1;
        hover = {};
        count = n;
        edit = std::min(edit, count - 1);
        repaint();
    }
    void parameterChanged(uint32_t i, float value) override {
        if (i >= ParamCount || values[i] == value)
            return;
        values[i] = bounded(controlOf(i), value);
        repaint();
    }
    void stateChanged(const char *key, const char *value) override {
        if (std::strcmp(key, SnapshotKey) == 0)
            setCount(std::strcmp(value, "3") == 0 ? 3 : 2);
    }
    void uiIdle() override {
        const auto now = Clock::now();
        const float elapsed = std::chrono::duration<float>(now - lastFrame).count();
        if (elapsed < 1.f / 65)
            return;
        lastFrame = now;
        const float speed = pose.p[Rate] * (1 - pose.p[Freeze]);
        if (paused || speed <= 0)
            return;
        phase = std::fmod(phase + Turn * std::min(.05f, elapsed) * speed, Turn);
        repaint();
    }

    void endDrag(bool click) {
        if (drag.hit.action == Action::None)
            return;
        if (drag.started)
            editParameter(drag.index, false);
        else if (click) {
            if (drag.hit.action == Action::Card) {
                edit = drag.hit.card;
                set(Morph, edit * .5f);
            } else {
                typing = drag.hit.key;
                textInput.clear();
            }
        }
        drag = {};
        repaint();
    }
    void uiFocus(bool focus, DGL_NAMESPACE::CrossingMode) override {
        if (!focus) {
            endDrag(false);
            typing = ControlCount;
            copyTo = -1;
            hover = {};
            repaint();
        }
    }
    bool onMouse(const MouseEvent &e) override {
        const bool right = e.button == DGL_NAMESPACE::kMouseButtonRight;
        if (!right && e.button != DGL_NAMESPACE::kMouseButtonLeft)
            return false;
        if (!e.press) {
            if (!right)
                endDrag(true);
            return true;
        }
        endDrag(false);
        const auto pos = logical(e.pos.getX(), e.pos.getY());
        hover = hitTest(pos, pose, count, labels, active());
        const bool twice = hover.action == Action::Parameter && hover.key == lastClick && clickTime &&
                           e.time >= clickTime && e.time - clickTime <= 350;
        clickTime = twice || right ? 0 : e.time;
        lastClick = hover.action == Action::Parameter ? hover.key : ControlCount;
        typing = ControlCount;
        const int dest = copyTo;
        copyTo = -1;
        repaint();
#ifdef REVERBERB_PREVIEW
        if (!right && pos.y >= H) {
            previewClick(pos.x);
            return true;
        }
#endif
        if (right) {
            if (hover.action == Action::Card)
                copyTo = int(hover.card);
            else if (hover.action == Action::Parameter)
                set(indexOf(hover.key, edit), Specs[hover.key].initial);
            return true;
        }
        switch (hover.action) {
        case Action::Pause:
            paused = !paused;
            return true;
        case Action::Labels:
            labels = !labels;
            return true;
        case Action::Count:
            setCount(5 - count);
            setState(SnapshotKey, count == 3 ? "3" : "2");
            return true;
        case Action::Card:
            if (dest >= 0) {
                edit = unsigned(dest);
                if (hover.card != edit)
                    for (unsigned i = Globals; i < ControlCount; ++i)
                        set(indexOf(Control(i), edit), values[indexOf(Control(i), hover.card)]);
                return true;
            }
            if (e.mod & DGL_NAMESPACE::kModifierShift) {
                edit = hover.card;
                return true;
            }
            break;
        case Action::Parameter:
            if (twice) {
                set(indexOf(hover.key, edit), Specs[hover.key].initial);
                return true;
            }
            break;
        case Action::None:
            return false;
        }
        const unsigned index = indexOf(hover.key, edit);
        drag = {hover, index, pos, normalize(hover.key, values[index]), false};
        return true;
    }

    bool onMotion(const MotionEvent &e) override {
        const auto pos = logical(e.pos.getX(), e.pos.getY());
        hover = hitTest(pos, pose, count, labels, active());
        repaint();
        if (drag.hit.action == Action::None)
            return false;
        const float dx = pos.x - drag.last.x, dy = pos.y - drag.last.y;
        const bool cards = drag.hit.action == Action::Card;
        float delta = cards ? dx / 494 : drag.hit.delta(dx, dy);
        if (!drag.started) {
            if (std::abs(delta) < .009f)
                return true;
            editParameter(drag.index, true);
            drag.started = true;
            clickTime = 0;
        }
        if (e.mod & DGL_NAMESPACE::kModifierShift)
            delta *= .1f;
        drag.last = pos;
        drag.normalized = cards ? swipe(pos.x, count) : std::clamp(drag.normalized + delta, 0.f, 1.f);
        change(drag.index, denormalize(drag.hit.key, drag.normalized));
        return true;
    }

    bool onScroll(const ScrollEvent &e) override {
        if (drag.started || typing != ControlCount)
            return false;
        hover = hitTest(logical(e.pos.getX(), e.pos.getY()), pose, count, labels, active());
        if (hover.action != Action::Parameter || e.delta.getY() == 0)
            return false;
        const auto index = indexOf(hover.key, edit);
        const float step = (e.mod & DGL_NAMESPACE::kModifierShift) ? .001f : .01f;
        const float n = normalize(hover.key, values[index]) + float(e.delta.getY()) * step;
        set(index, denormalize(hover.key, std::clamp(n, 0.f, 1.f)));
        return true;
    }
    bool onKeyboard(const KeyboardEvent &e) override {
        if (e.press && e.key == DGL_NAMESPACE::kKeyEscape &&
            (typing != ControlCount || copyTo >= 0 || drag.hit.action != Action::None)) {
            endDrag(false);
            typing = ControlCount;
            copyTo = -1;
            repaint();
            return true;
        }
        if (typing == ControlCount)
            return false;
        if (!e.press)
            return true;
        if (e.key == DGL_NAMESPACE::kKeyEnter) {
            float value;
            if (parse(typing, textInput, value)) {
                set(indexOf(typing, edit), value);
                typing = ControlCount;
            } else if (textInput.empty())
                typing = ControlCount;
        } else if ((e.key == DGL_NAMESPACE::kKeyBackspace || e.key == DGL_NAMESPACE::kKeyDelete) &&
                   !textInput.empty())
            textInput.pop_back();
        repaint();
        return true;
    }
    bool onCharacterInput(const CharacterInputEvent &e) override {
        if (typing == ControlCount)
            return false;
        if (e.character < 128 && e.character > 0 && textInput.size() < 9 &&
            std::strchr("0123456789+.,-", int(e.character))) {
            textInput += char(e.character);
            repaint();
        }
        return true;
    }

    void label(const char *str, XY center, float size, float width, Color color, bool italic = true) {
        save();
        translate(center.x, center.y);
        fontFace(italic ? "italic" : "bold");
        fontSize(size * 1.32f);
        textAlign(ALIGN_CENTER | ALIGN_MIDDLE);
        DGL_NAMESPACE::Rectangle<float> bounds;
        const float length = textBounds(0, 0, str, nullptr, bounds);
        if (length > width)
            scale(width / length, 1);
        fillColor(color);
        text(0, 0, str, nullptr);
        restore();
    }
    void tag(Control key, bool hot) {
        const auto &t = Tags[key];
        save();
        translate(t.center.x, t.center.y);
        if (!hot && !labels && !t.primary) {
            rotate(.17f);
            box(-14, -14, 28, 28, white);
            box(-9, -9, 18, 18, cyan, 4);
            restore();
            return;
        }
        rotate(t.angle());
        const float w = t.width / 2, h = key == RoomSize || key == Morph ? 29 : 24;
        Color bg = paper;
        if (hot) {
            box(-w + 7, -h + 8, w * 2, h * 2, cyan);
            bg = white;
        } else if (key == RoomSize) {
            polygon({{-w + 12, 0}, {-w - 45, 47}, {-w + 14, 22}}, ink);
            box(-w, -h, w * 2, h * 2, ink, 13);
            bg = ink;
        } else if (key == Morph)
            bg = Color(255, 234, 202);
        else if (key == Predelay || key == Freeze)
            bg = cyan;
        box(-w, -h, w * 2, h * 2, bg);
        const bool neg = !hot && key == RoomSize;
        line(neg ? white : ink, 4);
        if (!hot && !neg && key != Freeze && key != Predelay)
            polygon({{-w - 6, h + 11},
                     {-w * .3f, h + 1},
                     {w + 5, h + 1},
                     {w * .78f, h + 10},
                     {w * .8f, h + 6},
                     {-w * .18f, h + 10},
                     {0, h + 6}},
                    red);
        const float value = displayValue(key, values[indexOf(key, edit)]);
        char number[32], str[64];
        if (typing == key)
            std::snprintf(number, sizeof(number), "%s|", textInput.c_str());
        else {
            const int decimals = key == Rate || key == RoomSize     ? 2
                                 : key == Output || key == Predelay ? 1
                                                                    : 0;
            std::snprintf(number, sizeof(number), "%.*f", decimals, double(value));
        }
        std::snprintf(str, sizeof(str), "%s %s%s", t.title, number, unitName(Specs[key].unit));
        label(str, {0, -1}, h * 1.38f, t.width - 19, neg ? white : ink);
        restore();
    }
    void cards() {
        for (unsigned i = 0; i < count; ++i) {
            const bool over = hover.action == Action::Card && hover.card == i;
            const float weight = std::max(0.f, 1 - std::abs(pose.p[Morph] * 2 - i));
            save();
            translate(cardX(i, count) - 120, 680 - 17 * weight - (over ? 7 : 0));
            polygon({{34, 20}, {249, 3}, {220, 170}, {0, 190}}, ink);
            sprite(poses[i], 0, 0);
            if (edit == i || over) {
                beginPath();
                for (float x : {9.f, 231.f})
                    for (float y : {7.f, 173.f}) {
                        moveTo(x + (x > 120 ? -32 : 32), y);
                        lineTo(x, y);
                        lineTo(x, y + (y > 90 ? -32 : 32));
                    }
                line(ink, 17);
                line(over ? cyan : white, 10);
            }
            translate(53, 28);
            rotate(-.14f);
            box(-30, -25, 60, 50, copyTo == int(i) ? red : edit == i ? cyan : paper, 5);
            const char number[] = {char('1' + i), 0};
            label(number, {0, -2}, 46, 50, ink);
            restore();
        }
    }
    void footer() {
        box(0, PanelHeight, W, H - PanelHeight, ink);
        const auto button = [&](Action action, float x, float w, const char *str) {
            const bool over = hover.action == action;
            if (over)
                box(x, PanelHeight, w, H - PanelHeight, cyan);
            label(str, {x + w * .5f, 974}, 23, w - 36, over ? ink : paper, false);
            box(x + w - 1, 956, 2, 36, Color(88, 82, 75));
        };
#ifdef REVERBERB_PREVIEW
        button(Action::Pause, 0, 151, paused ? "ANIM OFF" : "ANIM ON");
#else
        button(Action::Pause, 0, 151, paused ? "PLAY" : "PAUSE");
#endif
        button(Action::Labels, 151, 237, labels ? "LABELS · ALL" : "LABELS · FOCUS");
        button(Action::Count, 388, 247, count == 3 ? "3 SNAPSHOTS" : "2 SNAPSHOTS");
        char status[100]{};
        const char *hint =
            "Drag to shape · Shift for fine control · Click to type · Double-click to reset";
        if (copyTo >= 0) {
            std::snprintf(status, sizeof(status), "Copy to %d · Click a source snapshot or press Esc",
                          copyTo + 1);
            hint = status;
        } else if (typing != ControlCount) {
            std::snprintf(status, sizeof(status), "Type %s in %s · Enter to apply · Esc to cancel",
                          Tags[typing].title, unitName(Specs[typing].unit));
            hint = status;
        } else if (hover.action == Action::Card)
            hint = "Recall · Drag to morph · Shift-click to edit · Right-click to copy";
        else if (active() != ControlCount)
            hint = Tags[active()].hint;
        label(hint, {1048, 974}, 22, 768, paper, false);
        std::snprintf(status, sizeof(status), "EDIT %u", edit + 1);
        label(status, {1540, 974}, 28, 137, cyan);
    }

    void onNanoDisplay() override {
        glStencilMask(0xffffffffu);
        glClearStencil(0);
        glClear(GL_STENCIL_BUFFER_BIT);
        save();
        scale(float(getWidth()) / W, float(getHeight()) / EditorHeight);
        lineJoin(ROUND);
        pose = Pose(morph(values, count), phase);
        drawComic(pose);
        cards();
        const auto hot = active();
        for (unsigned i = 0; i < ControlCount; ++i)
            if (hot != i)
                tag(Control(i), false);
        if (hot != ControlCount)
            tag(hot, true);
        footer();
#ifdef REVERBERB_PREVIEW
        previewStrip();
#endif
        restore();
    }
};
} // namespace reverberb::comic

START_NAMESPACE_DISTRHO
UI *createUI() {
    return new reverberb::comic::Editor;
}
END_NAMESPACE_DISTRHO
