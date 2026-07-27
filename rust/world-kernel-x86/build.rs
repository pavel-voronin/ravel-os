use std::{env, path::PathBuf};

fn main() {
    println!("cargo::rerun-if-changed=linker.ld");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("none") {
        let linker = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").expect("manifest directory"))
            .join("linker.ld");
        println!("cargo::rustc-link-arg=-T{}", linker.display());
    }
}
