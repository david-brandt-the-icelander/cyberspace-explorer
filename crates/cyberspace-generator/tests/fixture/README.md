# Fixture for the parity tests

A very small repository, a made-up one, that both the Rust and the Python validators accept. `parity.rs` copies it, with `dev/` renamed `.dev/` and `Meta/` from this repository added, breaks the copy in known ways, and checks that both validators report the same problem.

It is here as a folder named `dev`, not `.dev`, so that nothing treats it as a description of this repository.
