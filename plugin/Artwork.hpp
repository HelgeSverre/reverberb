#pragma once
#include "Comic.hpp"
#include "DistrhoUI.hpp"
#include "Art.hpp"

namespace reverberb::comic {
using DGL_NAMESPACE::Color;
using Image = DGL_NAMESPACE::NanoImage;
inline const Color ink(18, 15, 13), paper(255, 250, 240), white(255, 255, 255), cyan(0, 247, 252),
    yellow(255, 234, 0), red(255, 33, 18);

// Reseeding per shape keeps brush marks attached to the moving artwork.
struct Noise {
    uint32_t seed;
    float operator()() {
        seed = seed * 1664525u + 1013904223u;
        return float(seed >> 8) / 16777216.f;
    }
};

// Only static printed layers are textures. The type is printed three times
// from two white masks, so width, damping and mix remain independent.
class Artwork : public DISTRHO_NAMESPACE::UI {
    struct Glyph {
        Image plate, face;
    };
    Image title, ground, speed, tone, grain, gong, arm, shrimp, smoke;
    Glyph k, a, dash, d, o, echo, m, bang;

  protected:
    Image poses[3];
    Artwork() : UI(DISTRHO_UI_DEFAULT_WIDTH, DISTRHO_UI_DEFAULT_HEIGHT) {
        setGeometryConstraints(DISTRHO_UI_DEFAULT_WIDTH * 3 / 4, DISTRHO_UI_DEFAULT_HEIGHT * 3 / 4, true,
                               false);
        createFontFromMemory("bold", Art::boldData, Art::boldDataSize, false);
        createFontFromMemory("italic", Art::italicData, Art::italicDataSize, false);
#define IMAGE(name) createImageFromMemory(Art::name##Data, Art::name##DataSize, 0)
#define CEL(name) name = IMAGE(name)
#define LETTER(name)                                                                                    \
    name.plate = IMAGE(name##_plate);                                                                   \
    name.face = IMAGE(name)
        CEL(title);
        CEL(ground);
        CEL(speed);
        CEL(tone);
        CEL(grain);
        CEL(gong);
        CEL(arm);
        CEL(shrimp);
        CEL(smoke);
        LETTER(k);
        LETTER(a);
        LETTER(dash);
        LETTER(d);
        LETTER(o);
        LETTER(echo);
        LETTER(m);
        LETTER(bang);
        poses[0] = IMAGE(pose1);
        poses[1] = IMAGE(pose2);
        poses[2] = IMAGE(pose3);
#undef LETTER
#undef CEL
#undef IMAGE
    }

    void sprite(const Image &img, float x, float y, Color color = white) {
        if (!img.isValid())
            return;
        const auto size = img.getSize();
        const float w = float(size.getWidth()), h = float(size.getHeight());
        auto paint = imagePattern(x, y, w, h, 0, img, 1.f);
        paint.innerColor = paint.outerColor = color;
        beginPath();
        rect(x, y, w, h);
        fillPaint(paint);
        fill();
    }
    void line(Color color, float weight) {
        strokeColor(color);
        strokeWidth(weight);
        stroke();
    }
    void paint(Color color, float border = 0) {
        fillColor(color);
        fill();
        if (border > 0)
            line(ink, border);
    }
    void polygon(std::initializer_list<XY> points, Color color, float border = 0) {
        beginPath();
        auto p = points.begin();
        moveTo(p->x, p->y);
        for (++p; p != points.end(); ++p)
            lineTo(p->x, p->y);
        closePath();
        paint(color, border);
    }
    void box(float x, float y, float w, float h, Color color, float border = 0) {
        beginPath();
        rect(x, y, w, h);
        paint(color, border);
    }

    void drawComic(const Pose &v) {
        const auto &p = v.p;
        const float treble = std::log(p[HighCut] / 1000.f) / std::log(20.f);
        sprite(ground, 0, 0);
        sprite(speed, 0, 0, Color(255, 255, 255, treble));
        save();
        translate(1549, 276);
        const float spread = (.48f + p[Diffusion] * .89f) / 1.37f;
        scale(spread, spread);
        sprite(tone, -690, -470);
        restore();

        save();
        translate(169, 202);
        rotate(-.035f * v.kick);
        translate(-169, -202);
        sprite(gong, 0, 130);
        waves(v);
        restore();
        sprite(title, 0, 0);
        sprite(smoke, 333, 786);
        lightning(treble, v.phase);
        punch(v, treble);
        lettering(v);
        sprite(grain, 0, 0);
        guides(v);
    }

  private:
    void waves(const Pose &v) {
        const float weight = std::sqrt(std::log(1000.f / v.p[LowCut]) / std::log(50.f));
        const float reach = .18f + .82f * weight;
        save();
        translate(194, 500);
        rotate(-.23f);
        scale(.71f, 1);
        for (int i = 0; i < 7; ++i) {
            const float t = (i + v.phase / Turn) / 7;
            const float energy = std::min({t * 11, (reach - t) * 7, 1.f}) * weight;
            if (energy <= 0)
                continue;
            const float radius = 30 + 315 * t;
            globalAlpha(std::min(1.f, energy * 2));
            beginPath();
            arc(0, 0, radius, 1.56f, 5.64f, CW);
            arc(0, 0, radius - 16 * energy, 5.64f, 1.56f, CCW);
            closePath();
            paint(Color(255, int(130 + 103 * std::cos(t * 3.5f * Turn)), 12), 4 + 7 * energy);
            beginPath();
            arc(0, 0, radius + 5 * energy, 2.3f, 4.95f, CW);
            line(paper, 6 * energy);
        }
        restore();
    }
    void lightning(float treble, float phase) {
        for (int i = 0; i < 4; ++i) {
            const float s = std::min(1.f, treble * 1.7f - i * .23f);
            if (s <= 0)
                break;
            save();
            translate(448 + i * 73, 264 - i * 15);
            scale(s * (.9f + .1f * std::cos(phase * 2 + i)), s * (1 + .08f * std::sin(phase + i)));
            polygon({{0, 0}, {76, -116}, {43, -102}, {134, -260}, {202, -281}, {107, -148}, {154, -167}},
                    i % 2 ? cyan : yellow, 10);
            polygon({{27, -35}, {97, -131}, {70, -124}, {159, -253}, {92, -142}, {124, -155}}, paper);
            restore();
        }
    }
    void burst(float radius, float treble) {
        Noise random{645};
        beginPath();
        for (int i = 0; i < 33; ++i) {
            float angle = Turn * i / 33;
            float r = radius * (.54f + random() * .12f - treble * .12f);
            if (i == 0)
                moveTo(r, 0);
            else
                lineTo(r * std::cos(angle), r * std::sin(angle));
            angle += .45f * Turn / 33;
            r = radius * (.59f + treble * (.22f + random() * .65f));
            lineTo(r * std::cos(angle), r * std::sin(angle));
        }
        closePath();
        paint(paper, 6);
        beginPath();
        for (int i = 0; i < 115; ++i) {
            const float angle = random() * Turn, s = std::sin(angle), c = std::cos(angle);
            const float r = radius * (.12f + random() * .44f);
            const float length = (.1f + random() * .6f) * radius * (.1f + treble * 1.5f);
            const float w = .6f + std::pow(random(), 3.f) * 6;
            moveTo(r * c - s * w, r * s + c * w);
            lineTo((r + length) * c, (r + length) * s);
            lineTo(r * c + s * w, r * s - c * w);
            closePath();
        }
        paint(ink);
    }
    void punch(const Pose &v, float treble) {
        const float power = (v.p[Output] + 30) / 42;
        const float angle = (v.p[Morph] * 2 - 1) * .24f + (v.live - v.kick) * .32f;
        const float lift = power * .31f + .78f + v.kick * .07f;
        const float x = 232 + lift * (102 * std::cos(angle) + 130 * std::sin(angle));
        const float y = 814 + lift * (102 * std::sin(angle) - 130 * std::cos(angle));
        const float radius = 133 + power * 134 + v.kick * 56;
        save();
        translate(x - 28, y - 10);
        scale(1, .78f);
        burst(radius, treble);
        restore();
        Noise random{651};
        for (int i = 0; i < 4 + std::sqrt(v.p[Rate]) * 7; ++i) {
            const float angle2 = -.47f + random() * 1.26f;
            const float t = std::fmod(random() + v.phase / Turn, 1.f);
            const float distance = radius * (.35f + t * .81f);
            const float w = (11 + random() * 32) * std::sin(t * Turn * .5f);
            save();
            translate(x + distance * std::cos(angle2), y + distance * std::sin(angle2) * .84f);
            rotate(angle2 + t * 3.2f);
            scale(w, w);
            polygon({{-.6f, .4f}, {.2f, -.9f}, {.8f, .65f}, {-.3f, .78f}}, ink, .14f);
            polygon({{-.6f, .4f}, {.2f, -.9f}, {.15f, .23f}}, paper);
            polygon({{.24f, -.76f}, {.72f, .58f}, {.25f, .3f}}, yellow);
            restore();
        }
        save();
        translate(232, 814);
        rotate(angle);
        scale(lift, lift);
        sprite(arm, 203 - 232, 594 - 814);
        restore();
        sprite(shrimp, 0, 660);
    }

    void letter(const Glyph &glyph, XY pos, XY size, float angle, float split, Color color) {
        const auto dim = glyph.face.getSize();
        const float x = -.5f * dim.getWidth(), y = -.5f * dim.getHeight();
        save();
        translate(pos.x, pos.y);
        rotate(angle);
        scale(size.x, size.y);
        sprite(glyph.plate, x + split, y + split * 1.44f, red);
        sprite(glyph.plate, x, y + 5, ink);
        sprite(glyph.face, x, y, color);
        restore();
    }
    void lettering(const Pose &v) {
        const auto &p = v.p;
        const float split = p[Width] * 14.4f;
        const Color color(255, int(247 - p[Mix] * 25), int(233 * std::pow(1 - p[Mix], 3.f)));
        const auto fade = [&](float amount) { return Color(color, paper, amount * p[Damping]); };
        letter(k, {369 - v.gap * .16f, 415 - v.wobble(0)}, {1, .94f + v.kick * .06f}, -.018f, split,
               color);
        letter(a, {510 - v.gap * .27f, 450 - v.wobble(1)}, {1, .96f}, .07f, split, color);
        letter(dash, v.dash(), {1 + v.gap * .005f, 1}, 0, split, color);

        const float decay = .51f + p[Decay] * .63f;
        const auto mark = v.bang();
        letter(bang, mark, {v.run * decay, decay}, .047f, split * .47f, fade(.8f));
        if (p[Freeze] > 0)
            ice(mark, 228 * decay, p[Freeze]);
        letter(bang, {mark.x - v.run * 53, mark.y + 15}, {v.run * decay, decay}, .047f, split * .47f,
               fade(.8f));
        letter(m, {v.x + 496 * v.run, v.rise(5) + 17}, {v.run * .81f, .93f * decay}, .08f, split * .46f,
               fade(.7f));

        static constexpr float offset[] = {152, 265, 353, 426}, height[] = {1, .69f, .456f, .326f},
                               weight[] = {.97f, .69f, .56f, .44f};
        for (int i = 3; i >= 0; --i) {
            const float h = height[i] * (1 + (decay - 1) * (i + 1) * .31f) + .11f;
            letter(echo, {v.x + offset[i] * v.run, v.rise(i + 1) + (3 - i) * 5}, {weight[i] * v.run, h},
                   .014f * v.wobble(i) * p[Depth], split * height[i], fade((i + 1) * .18f));
        }
        letter(d, {757 + v.gap * .57f, 430 - v.wobble(3)}, {1 - v.gap * .001f, .94f + v.kick * .059f},
               -.033f, split, color);
        letter(o, {v.x, v.y}, {v.sx, v.sy}, v.tilt, split, color);
    }

    void ice(XY pos, float height, float freeze) {
        Noise random{91};
        const float reach = std::pow(freeze, .78f) * 221;
        for (float sign : {-1.f, 1.f}) {
            save();
            translate(pos.x - 21 * sign, pos.y + sign * height * .47f);
            scale(1, sign);
            for (int i = 1; i <= 7; ++i) {
                const float u = 14 - i * reach / 7, h = 3 + std::pow(random(), 1.3f) * reach * .92f,
                            w = 3 + reach * .105f;
                save();
                translate(u, u * .19f);
                polygon({{-w, -7}, {-.4f * w, h * .65f}, {0, h}, {w, 5}, {w * .6f, -19}},
                        Color(196, 252, 255), 4);
                polygon({{-w, -9}, {0, h}, {0, 11}, {w, 6}}, white);
                polygon({{w, 6}, {0, h}, {w * .3f, 23}}, Color(33, 158, 202));
                restore();
            }
            restore();
        }
    }
    void oval() {
        beginPath();
        moveTo(10, -290);
        bezierTo(78, -295, 96, -133, 89, -14);
        bezierTo(82, 105, 55, 284, -12, 290);
        bezierTo(-87, 298, -99, 133, -89, -13);
        bezierTo(-79, -159, -58, -283, 10, -290);
        closePath();
    }
    void guides(const Pose &v) {
        save();
        translate(v.x, v.y);
        rotate(v.tilt);
        save();
        translate(-86, 9);
        scale(.76f, .73f);
        oval();
        paint(Color(255, 249, 209, .32f));
        line(Color(255, 251, 206, .6f), 17);
        restore();
        save();
        scale(v.sx, v.sy);
        oval();
        line(ink, 13);
        line(cyan, 7);
        restore();
        for (float sign : {-1.f, 1.f}) {
            const auto [x, y] = v.anchor(RoomSize, sign);
            const float slope = std::min(37.f, v.y - 290 * v.sy - 15);
            beginPath();
            moveTo(x - 90, y + slope);
            lineTo(x + 90, y - slope);
            line(ink, 10);
            line(cyan, 5);
            for (float side : {-1.f, 1.f}) {
                beginPath();
                circle(x + 90 * side, y - slope * side, 11);
                paint(cyan, 3);
            }
            for (const auto key : {Decay, RoomSize}) {
                const auto pt = v.anchor(key, sign);
                box(pt.x - 12, pt.y - 12, 24, 24, cyan, 3);
            }
        }
        restore();

        save();
        translate(473 - v.gap * .27f, 300);
        rotate(-.17f);
        const float w = 196 + v.gap;
        beginPath();
        moveTo(0, 0);
        lineTo(w, 0);
        for (float u : {0.f, w}) {
            moveTo(u, -15);
            lineTo(u, 15);
        }
        line(ink, 9);
        line(cyan, 5);
        restore();
    }
};
} // namespace reverberb::comic
