fn main() {
    // Скорость и тон (2.3.1): Signalsmith Stretch, один файл C++.
    println!("cargo:rerun-if-changed=native/stretch");
    cc::Build::new()
        .cpp(true)
        .std("c++14")
        .include("native/stretch")
        .file("native/stretch/glow_stretch.cpp")
        .warnings(false)
        .flag_if_supported("/utf-8")
        // Без оптимизации он в отладочной сборке не успевает за музыкой.
        .opt_level(2)
        .compile("glow_stretch");
    tauri_build::build()
}
