set shell := ["bash", "-eu", "-o", "pipefail", "-c"]
set windows-shell := ["powershell.exe", "-NoLogo", "-NoProfile", "-Command"]

bundle_dir := "output"
build_dir := "build"
cmake_flags := env("REVERBERB_CMAKE_FLAGS", "")
sources := "plugin/Artwork.hpp plugin/Comic.hpp plugin/DistrhoPluginInfo.h plugin/Parameters.hpp plugin/Plate.hpp plugin/Preview.hpp plugin/ReverberbPlugin.cpp plugin/ReverberbUI.cpp tests/Test.cpp"

default:
    @just --list

# Configure the native build and fetch the pinned DPF source on the first run.
configure:
    cmake -S . -B {{build_dir}} -G Ninja -DCMAKE_BUILD_TYPE=Release {{cmake_flags}}

# Build the VST3 and CLAP bundles in output/.
bundle: configure
    cmake --build {{build_dir}} --target Reverberb-vst3 Reverberb-clap

alias build := bundle

_configure-standalone:
    cmake -S . -B {{build_dir}} -G Ninja -DCMAKE_BUILD_TYPE=Release -DREVERBERB_STANDALONE=ON {{cmake_flags}}

# Build the standalone application with live stereo input.
standalone: _configure-standalone
    cmake --build {{build_dir}} --target Reverberb-jack

# Build the preview with its own sound source.
preview: _configure-standalone
    cmake --build {{build_dir}} --target ReverberbPreview-jack

# Play the built-in test signals through the reverb.
[unix]
ui: preview
    exec {{build_dir}}/bin/ReverberbPreview

[windows]
ui: preview
    & {{build_dir}}/bin/ReverberbPreview.exe

fmt:
    clang-format -i {{sources}}

fmt-check:
    clang-format --dry-run --Werror {{sources}}

# Exercise the plate, motion, control mapping, and snapshot interpolation.
test: configure
    cmake --build {{build_dir}} --target reverberb-tests
    ctest --test-dir {{build_dir}} --output-on-failure

check: fmt-check test bundle

clean:
    cmake -E rm -rf {{build_dir}} {{bundle_dir}}

# Copy the bundles from `output/` to the plugin folders of the current user.
[unix]
install: bundle
    #!/usr/bin/env bash
    set -euo pipefail
    if [ "$(uname)" = Darwin ]; then
        vst3_dir="$HOME/Library/Audio/Plug-Ins/VST3"
        clap_dir="$HOME/Library/Audio/Plug-Ins/CLAP"
    else
        vst3_dir="$HOME/.vst3"
        clap_dir="$HOME/.clap"
    fi
    mkdir -p "$vst3_dir" "$clap_dir"
    rm -rf "$vst3_dir/Reverberb.vst3" "$clap_dir/Reverberb.clap"
    cp -R {{quote(bundle_dir)}}/Reverberb.vst3 "$vst3_dir/"
    cp -R {{quote(bundle_dir)}}/Reverberb.clap "$clap_dir/"
    echo "installed to $vst3_dir and $clap_dir"

# Run pluginval at strictness 10 on the VST3 and clap-validator on the CLAP. Tools that are not installed are skipped.
[unix]
validate-hosts: bundle
    #!/usr/bin/env bash
    set -euo pipefail
    pluginval="$(command -v pluginval || true)"
    [ -n "$pluginval" ] || pluginval=/Applications/pluginval.app/Contents/MacOS/pluginval
    if [ -x "$pluginval" ]; then
        "$pluginval" --strictness-level 10 --validate-in-process \
            --validate {{quote(bundle_dir)}}/Reverberb.vst3 | tail -1
    else
        echo "pluginval not found: skipped (github.com/Tracktion/pluginval)"
    fi
    if command -v clap-validator >/dev/null 2>&1; then
        clap-validator validate --only-failed {{quote(bundle_dir)}}/Reverberb.clap | tail -1
    else
        echo "clap-validator not found: skipped (github.com/free-audio/clap-validator)"
    fi

# Sign the bundles in `output/` with a Developer ID identity and the hardened runtime.
[macos]
sign identity: bundle
    #!/usr/bin/env bash
    set -euo pipefail
    cd {{quote(bundle_dir)}}
    for item in Reverberb.vst3 Reverberb.clap; do
        codesign --force --timestamp --options runtime --sign {{quote(identity)}} "$item"
        codesign --verify --strict "$item"
        echo "signed $item"
    done

# Send the signed bundles to the Apple notary service and staple the tickets. `profile` is a keychain profile from `xcrun notarytool store-credentials`.
[macos]
notarize profile:
    #!/usr/bin/env bash
    set -euo pipefail
    cd {{quote(bundle_dir)}}
    archive="$(mktemp -d)/Reverberb-macOS.zip"
    zip -qry "$archive" Reverberb.vst3 Reverberb.clap
    xcrun notarytool submit "$archive" --keychain-profile {{quote(profile)}} --wait
    for bundle in Reverberb.vst3 Reverberb.clap; do
        xcrun stapler staple "$bundle"
    done
