fn main() {
    println!("cargo:rerun-if-changed=app");
    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("app/icons/icon.ico");
        res.set("ProductName", "ProjectHub");
        res.set("FileDescription", "ProjectHub");
        res.compile()
            .expect("Symbol konnte nicht eingebettet werden");
    }
}
