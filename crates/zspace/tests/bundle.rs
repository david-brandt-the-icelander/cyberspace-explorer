// The bundle manifest (docs/standard/companion-bundle.md): what makes one valid, and the doc comments a bundle carries.
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use zspace::bundle::{build, contained, doc_comment, doc_comment_in, validate_bundle, Spec};

// The repository root this crate lives in.
fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap()
}

// A bundle of the fixture zspaces, made in a temporary folder named after the case.
struct Made {
    dir: PathBuf,
}

impl Made {
    fn new(case: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("zspace-bundle-{}-{case}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let src = repo().join("test/fixtures/bundle-src");
        let specs = [
            ("hub", None),
            ("api", Some("https://github.com/example/api")),
        ]
        .map(|(id, source)| Spec {
            id: id.into(),
            target: src.join(id),
            source: source.map(str::to_owned),
        });
        build(&dir, &specs, Some("Test"), Some("hub"), "2026-01-02").unwrap();
        Self { dir }
    }
    fn manifest(&self) -> PathBuf {
        self.dir.join("bundle.json")
    }
    fn edit(&self, change: impl FnOnce(&mut Value)) {
        let mut v: Value =
            serde_json::from_str(&std::fs::read_to_string(self.manifest()).unwrap()).unwrap();
        change(&mut v);
        std::fs::write(self.manifest(), v.to_string()).unwrap();
    }
    fn problems(&self) -> Vec<String> {
        validate_bundle(&self.manifest()).unwrap().problems
    }
}

impl Drop for Made {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[test]
fn a_bundle_of_valid_zspaces_is_valid() {
    let b = Made::new("valid");
    assert_eq!(b.problems(), Vec::<String>::new());
    let report = validate_bundle(&b.manifest()).unwrap();
    assert!(report.documents >= 10);
}

#[test]
fn the_checked_in_fixture_is_valid() {
    let report = validate_bundle(&repo().join("test/fixtures/bundle/bundle.json")).unwrap();
    assert_eq!(report.problems, Vec::<String>::new());
}

#[test]
fn the_manifest_is_checked_against_its_schema() {
    for (change, expected) in [
        (json!({ "bundle": 2 }), "bundle"),
        (json!({ "zspaces": [] }), "zspaces"),
        (json!({ "extra": true }), "extra"),
    ] {
        let b = Made::new("schema");
        b.edit(|v| {
            v.as_object_mut()
                .unwrap()
                .extend(change.as_object().unwrap().clone())
        });
        assert!(
            b.problems().iter().any(|p| p.contains(expected)),
            "{expected}: {:?}",
            b.problems()
        );
    }
}

#[test]
fn the_integrity_rules_hold() {
    type Case = (&'static str, Box<dyn Fn(&mut Value)>, &'static str);
    let cases: Vec<Case> = vec![
        (
            "default",
            Box::new(|v| v["default"] = json!("nope")),
            "default: nope",
        ),
        (
            "twice",
            Box::new(|v| v["zspaces"][1]["id"] = json!("hub")),
            "id used twice",
        ),
        (
            "entry",
            Box::new(|v| v["zspaces"][1]["entry"] = json!("api/parts/vision.json")),
            "entry",
        ),
        (
            "missing",
            Box::new(|v| {
                v["zspaces"][1]["paths"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!("api/gone.json"))
            }),
            "api/gone.json is not a file",
        ),
        (
            "up",
            Box::new(|v| {
                v["zspaces"][1]["paths"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!("../bundle.json"))
            }),
            "is not relative",
        ),
        (
            "abs",
            Box::new(|v| {
                v["zspaces"][1]["paths"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!("/etc/hosts"))
            }),
            "is not relative",
        ),
        (
            "url",
            Box::new(|v| {
                v["zspaces"][1]["paths"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!("https://example.com/x.json"))
            }),
            "is not relative",
        ),
        (
            "dup",
            Box::new(|v| {
                v["zspaces"][1]["paths"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!("api/zspace.json"))
            }),
            "listed twice",
        ),
        (
            "docs",
            Box::new(|v| v["zspaces"][0]["docComments"] = json!("hub/none.json")),
            "hub/none.json is not a file",
        ),
    ];
    for (case, change, expected) in cases {
        let b = Made::new(case);
        b.edit(change);
        assert!(
            b.problems().iter().any(|p| p.contains(expected)),
            "{case}: wanted {expected:?}, got {:?}",
            b.problems()
        );
    }
}

#[test]
fn a_broken_zspace_inside_is_reported_under_its_id() {
    let b = Made::new("broken");
    let entry = b.dir.join("api/zspace.json");
    let text = std::fs::read_to_string(&entry)
        .unwrap()
        .replace("\"zspace\": 1", "\"zspace\": 2");
    std::fs::write(entry, text).unwrap();
    assert!(
        b.problems().iter().any(|p| p.starts_with("api: ")),
        "{:?}",
        b.problems()
    );
}

#[test]
fn paths_are_contained_only_when_relative_and_below() {
    for ok in ["a.json", "a/b.json", "a b/c.json"] {
        assert!(contained(ok), "{ok}");
    }
    for bad in [
        "",
        "/a",
        "../a",
        "a/../b",
        "a//b",
        "./a",
        "a\\b",
        "c:/a",
        "https://x/y",
        "a/",
    ] {
        assert!(!contained(bad), "{bad}");
    }
}

#[test]
fn a_bundle_carries_the_doc_comments_of_the_symbols_it_cites() {
    let b = Made::new("docs");
    let text = std::fs::read_to_string(b.dir.join("hub/doc-comments.json")).unwrap();
    let v: Value = serde_json::from_str(&text).unwrap();
    let c = v["api/Orders.cs"]["Orders.CreateOrder"].as_str().unwrap();
    assert!(
        c.contains("<summary>Stores an order") && c.contains("<exception cref=\"CardDeclined\">"),
        "{c}"
    );
    assert!(!c.contains("///"), "{c}");
    let m: Value = serde_json::from_str(&std::fs::read_to_string(b.manifest()).unwrap()).unwrap();
    assert_eq!(m["zspaces"][0]["docComments"], "hub/doc-comments.json");
    assert!(
        m["zspaces"][1]["docComments"].is_null(),
        "a zspace citing no commented source has no file of them"
    );
}

#[test]
fn doc_comments_are_found_as_the_page_finds_them() {
    let src = "/// <summary>The class.</summary>\nclass Order {\n    /// <summary>One.</summary>\n    [Obsolete]\n    void Place() {}\n    // plain\n    void Placed() {}\n}\n''' <summary>Basic.</summary>\nSub Run()\n";
    assert_eq!(
        doc_comment(src, "Order").as_deref(),
        Some(" <summary>The class.</summary>")
    );
    assert_eq!(
        doc_comment(src, "Order.Place(int n)").as_deref(),
        Some(" <summary>One.</summary>")
    );
    assert_eq!(
        doc_comment(src, "Run").as_deref(),
        Some(" <summary>Basic.</summary>")
    );
    // A whole word only, and a comment with no doc tag counts for nothing.
    assert_eq!(doc_comment(src, "Plac"), None);
    assert_eq!(doc_comment(src, "Placed"), None);
    assert_eq!(doc_comment(src, "Missing"), None);
    assert_eq!(doc_comment(src, "(((("), None);
}

#[test]
fn doc_comments_of_javascript_rust_and_python_are_found_as_the_page_finds_them() {
    let dir = repo().join("test/fixtures/doc-langs");
    let expected: Value =
        serde_json::from_str(&std::fs::read_to_string(dir.join("expected.json")).unwrap()).unwrap();
    for case in expected.as_array().unwrap() {
        let file = case["file"].as_str().unwrap();
        let symbol = case["symbol"].as_str().unwrap();
        let text = std::fs::read_to_string(dir.join(file)).unwrap();
        assert_eq!(
            doc_comment_in(file, &text, symbol).as_deref(),
            case["lines"].as_str(),
            "{file} {symbol}"
        );
    }
    assert!(
        zspace::bundle::has_doc_comments("a/b.rs") && zspace::bundle::has_doc_comments("a/B.PY")
    );
    assert!(!zspace::bundle::has_doc_comments("a/b.json"));
}
