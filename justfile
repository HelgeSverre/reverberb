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
