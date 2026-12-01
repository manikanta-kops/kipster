fn main() {
  if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
    println!("cargo:rerun-if-changed=src/permission_panel.m");
    cc::Build::new()
      .file("src/permission_panel.m")
      .flag("-fobjc-arc")
      .compile("permission_panel");
    println!("cargo:rustc-link-lib=framework=AppKit");
    println!("cargo:rustc-link-lib=framework=CoreGraphics");
  }
  tauri_build::build()
}
