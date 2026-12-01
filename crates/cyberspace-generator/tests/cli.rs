// The cyberspace-generator command line, on the standard's example zspaces.
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

// The repository root this crate lives in.
fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap()
}

// Runs cyberspace-generator with arguments.
fn run(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_cyberspace-generator"))
        .args(args)
        .output()
        .unwrap()
}

// Text of an output's stdout.
fn out(o: &Output) -> String {
    String::from_utf8_lossy(&o.stdout).into_owned()
}

// The entry document of the example in one of its two forms.
fn example(form: &str) -> String {
    repo()
        .join("docs/standard/examples")
        .join(form)
        .join("zspace.json")
        .display()
        .to_string()
}

#[test]
fn validate_accepts_the_examples_and_this_repository() {
    for target in [
        example("single"),
        example("directory"),
        repo().display().to_string(),
    ] {
        let o = run(&["validate", &target]);
        assert!(o.status.success(), "{target}: {}", out(&o));
        assert!(out(&o).contains(" 0 problems"), "{}", out(&o));
    }
}

#[test]
fn validate_refuses_a_broken_zspace_and_says_what_is_wrong() {
    let dir = std::env::temp_dir().join(format!("cyberspace-generator-cli-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let text = std::fs::read_to_string(example("single"))
        .unwrap()
        .replace("\"zspace\": 1", "\"zspace\": 2");
    std::fs::write(dir.join("zspace.json"), text).unwrap();
    let target = dir.join("zspace.json").display().to_string();
    let o = run(&["validate", &target]);
    assert_eq!(o.status.code(), Some(1), "{}", out(&o));
    assert!(out(&o).contains("zspace"), "{}", out(&o));
    let o = run(&["validate", "--json", &target]);
    assert!(out(&o).contains("\"ok\":false"), "{}", out(&o));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn validate_without_a_zspace_is_an_error_not_a_pass() {
    let dir =
        std::env::temp_dir().join(format!("cyberspace-generator-none-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let o = run(&["validate", &dir.display().to_string()]);
    assert_eq!(o.status.code(), Some(2));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn scan_lists_areas_and_those_without_an_area_document() {
    let o = run(&["scan", "--json", &example("single")]);
    let text = out(&o);
    assert!(text.contains("\"areas\""), "{text}");
    assert!(
        text.contains("\"missingAreaDocument\":[\".\",\"api\"]"),
        "{text}"
    );
    assert_eq!(o.status.code(), Some(1));
    let o = run(&["scan", &repo().display().to_string()]);
    assert!(o.status.success(), "{}", out(&o));
}

#[test]
fn bundle_collects_zspaces_and_validate_checks_it() {
    let src = repo().join("test/fixtures/bundle-src");
    let dir = std::env::temp_dir().join(format!(
        "cyberspace-generator-bundle-{}",
        std::process::id()
    ));
    let _ = std::fs::remove_dir_all(&dir);
    let hub = format!("hub={}", src.join("hub").display());
    let api = format!("api={}", src.join("api").display());
    let outdir = dir.display().to_string();
    let o = run(&[
        "bundle",
        &hub,
        &api,
        "--out",
        &outdir,
        "--name",
        "T",
        "--default",
        "api",
        "--source",
        "hub=https://github.com/o/r",
    ]);
    assert!(o.status.success(), "{}", out(&o));
    assert!(
        out(&o).contains("2 zspaces") && out(&o).contains(" 0 problems"),
        "{}",
        out(&o)
    );
    let manifest = dir.join("bundle.json").display().to_string();
    let m: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&manifest).unwrap()).unwrap();
    assert_eq!(m["default"], "api");
    assert_eq!(m["name"], "T");
    assert_eq!(m["zspaces"][0]["source"], "https://github.com/o/r");
    assert!(m["zspaces"][1].get("source").is_none());
    let o = run(&["validate", &manifest]);
    assert!(o.status.success(), "{}", out(&o));
    // A bad id, a default that is not one of them and a source for a zspace not given are refused with nothing made.
    for args in [
        vec!["bundle", "-bad=x"],
        vec!["bundle", "a b=x"],
        vec!["bundle", &hub, "--default", "zzz"],
        vec!["bundle", &hub, "--source", "zzz=http://x"],
    ] {
        let o = run(&[args.as_slice(), &["--out", &format!("{outdir}-no")]].concat());
        assert_eq!(o.status.code(), Some(2), "{args:?}: {}", out(&o));
    }
    // A manifest that lies is not valid.
    std::fs::write(
        &manifest,
        m.to_string()
            .replace("\"default\":\"api\"", "\"default\":\"zzz\""),
    )
    .unwrap();
    let o = run(&["validate", &manifest]);
    assert_eq!(o.status.code(), Some(1), "{}", out(&o));
    std::fs::remove_dir_all(&dir).unwrap();
    let _ = std::fs::remove_dir_all(format!("{outdir}-no"));
}
