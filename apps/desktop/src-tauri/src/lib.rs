//! ForgeCAD desktop shell. M0: hosts the web frontend unchanged.
//! Native file access, auto-update and the native kernel sidecar come later.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running ForgeCAD");
}
