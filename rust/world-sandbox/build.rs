use std::{env, fs, path::PathBuf};

const ACTORS: &[(&str, &str)] = &[
    ("counter", "actors/counter.wat"),
    ("effect", "actors/effect.wat"),
    ("endless", "actors/endless.wat"),
    ("forbidden_import", "actors/forbidden-import.wat"),
];

fn main() {
    let out_dir = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo provides OUT_DIR"));

    for (name, source) in ACTORS {
        println!("cargo:rerun-if-changed={source}");
        let wasm = wat::parse_file(source)
            .unwrap_or_else(|error| panic!("failed to compile sandbox actor {source}: {error}"));
        fs::write(out_dir.join(format!("{name}.wasm")), wasm)
            .unwrap_or_else(|error| panic!("failed to write generated actor {name}: {error}"));
    }
}
