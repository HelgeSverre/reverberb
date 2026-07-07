default: check

check: fmt-check clippy test

fmt-check:
    cargo fmt --all --check

clippy:
    cargo clippy --workspace --all-targets -- -D warnings

test:
    cargo test --workspace

bundle:
    cargo xtask bundle reverberb --release

# Rebuild, bundle, and launch the test host against the fresh build.
test-host: bundle
    cargo run -p test-host --release -- target/bundled/Reverberb.vst3
