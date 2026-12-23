use tauri::menu::{Menu, MenuBuilder, MenuEvent, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Wry};

/// Builds the custom native desktop menu so Cmd/Ctrl+W closes only the active tab
/// and Cmd/Ctrl+S dispatches context-aware saving (Request or Environment).
pub fn build_app_menu(app: &AppHandle<Wry>) -> tauri::Result<Menu<Wry>> {
    let new_tab_item = MenuItemBuilder::with_id("new-tab", "New Request Tab")
        .accelerator("CmdOrCtrl+T")
        .build(app)?;
    let close_tab_item = MenuItemBuilder::with_id("close-tab", "Close Tab")
        .accelerator("CmdOrCtrl+W")
        .build(app)?;
    let save_item = MenuItemBuilder::with_id("save-active", "Save")
        .accelerator("CmdOrCtrl+S")
        .build(app)?;

    let app_submenu = SubmenuBuilder::new(app, "Velloz")
        .item(&PredefinedMenuItem::about(app, None, None)?)
        .separator()
        .item(&PredefinedMenuItem::hide(app, None)?)
        .item(&PredefinedMenuItem::hide_others(app, None)?)
        .item(&PredefinedMenuItem::show_all(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::quit(app, None)?)
        .build()?;

    let file_submenu = SubmenuBuilder::new(app, "File")
        .item(&new_tab_item)
        .item(&close_tab_item)
        .separator()
        .item(&save_item)
        .build()?;

    let edit_submenu = SubmenuBuilder::new(app, "Edit")
        .item(&PredefinedMenuItem::undo(app, None)?)
        .item(&PredefinedMenuItem::redo(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, None)?)
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .build()?;

    let window_submenu = SubmenuBuilder::new(app, "Window")
        .item(&PredefinedMenuItem::minimize(app, None)?)
        .item(&PredefinedMenuItem::maximize(app, None)?)
        .build()?;

    MenuBuilder::new(app)
        .item(&app_submenu)
        .item(&file_submenu)
        .item(&edit_submenu)
        .item(&window_submenu)
        .build()
}

pub fn handle_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        "close-tab" => {
            let _ = app.emit("shortcut:close-tab", ());
        }
        "new-tab" => {
            let _ = app.emit("shortcut:new-tab", ());
        }
        "save-active" => {
            let _ = app.emit("shortcut:save", ());
        }
        _ => {}
    }
}
