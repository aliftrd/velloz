fn main() {
    println!("cargo:rerun-if-env-changed=VELLOZ_GOOGLE_CLIENT_ID");
    println!("cargo:rerun-if-env-changed=VELLOZ_GOOGLE_CLIENT_SECRET");
    println!("cargo:rerun-if-env-changed=VELLOZ_FIREBASE_DATABASE_URL");
    println!("cargo:rerun-if-env-changed=VELLOZ_FIREBASE_API_KEY");
    tauri_build::build()
}
