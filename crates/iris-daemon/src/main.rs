// The daemon has no window of its own. A release build must not open a
// console window when the manager starts it.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Err(err) = iris_daemon::run() {
        eprintln!("iris-daemon: {err}");
        std::process::exit(1);
    }
}
