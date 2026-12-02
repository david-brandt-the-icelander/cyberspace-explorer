// The conformance cases of docs/standard/companion-validation.md: each is a small change to a valid zspace (the examples
// in docs/standard/examples) with the verdict the standard gives. The Rust checker is held to it, and, where python3 and
// jsonschema are installed, so is the reference checker docs/standard/tools/check.py: both must reach the same verdict.
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Command;

// The repository root this crate lives in.
fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap()
}

// Copies a directory tree.
fn copy(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap().flatten() {
        let (src, dst) = (entry.path(), to.join(entry.file_name()));
        if entry.file_type().unwrap().is_dir() {
            copy(&src, &dst)
        } else {
            std::fs::copy(&src, &dst).unwrap();
        }
    }
}

// A fresh copy of one of the examples, "single" or "directory", in a temporary folder named after the case.
struct Fixture {
    dir: PathBuf,
}

impl Fixture {
    fn new(example: &str, case: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("zspace-{}-{case}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        copy(&repo().join("docs/standard/examples").join(example), &dir);
        Self { dir }
    }
    fn entry(&self) -> PathBuf {
        self.dir.join("zspace.json")
    }
    // Edits a JSON file of the fixture.
    fn edit(&self, file: &str, change: impl FnOnce(&mut Value)) {
        let path = self.dir.join(file);
        let mut value: Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        change(&mut value);
        std::fs::write(path, serde_json::to_string_pretty(&value).unwrap()).unwrap();
    }
    // Edits the entry document.
    fn entry_edit(&self, change: impl FnOnce(&mut Value)) {
        self.edit("zspace.json", change);
    }
    // Edits one embedded document, found by kind and area.
    fn document(&self, kind: &str, area: &str, change: impl FnOnce(&mut Value)) {
        self.entry_edit(|v| change(find(v, kind, area)));
    }
    // The problems the Rust checker reports.
    fn rust(&self) -> Vec<String> {
        zspace::validate(&self.entry()).unwrap().problems
    }
    // Whether the reference checker finds the zspace valid; None where it cannot run.
    fn python(&self) -> Option<bool> {
        let has = Command::new("python3")
            .args(["-c", "import jsonschema, referencing"])
            .output()
            .ok()?
            .status
            .success();
        has.then(|| {
            Command::new("python3")
                .arg(repo().join("docs/standard/tools/check.py"))
                .arg(self.entry())
                .output()
                .unwrap()
                .status
                .success()
        })
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

// The embedded document of a kind and an area.
fn find<'a>(zspace: &'a mut Value, kind: &str, area: &str) -> &'a mut Value {
    zspace["documents"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|d| d["kind"] == kind && d["area"] == area)
        .unwrap_or_else(|| panic!("no {kind} in {area}"))
}

// A valid zspace is valid for both checkers.
fn valid(f: &Fixture, why: &str) {
    let problems = f.rust();
    assert!(problems.is_empty(), "{why}: Rust said {problems:?}");
    if let Some(ok) = f.python() {
        assert!(ok, "{why}: the reference checker refused it");
    }
}

// An invalid zspace is invalid for both checkers, and Rust names the problem.
fn invalid(f: &Fixture, expected: &str, why: &str) {
    let problems = f.rust();
    assert!(
        problems.iter().any(|p| p.contains(expected)),
        "{why}: wanted {expected:?}, Rust said {problems:?}"
    );
    if let Some(ok) = f.python() {
        assert!(!ok, "{why}: the reference checker accepted it");
    }
}

// Embeds a made-up state diagram and deployment diagram, which the examples do not hold.
fn with_more_kinds(f: &Fixture) {
    f.entry_edit(|v| {
        let docs = v["documents"].as_array_mut().unwrap();
        docs.push(json!({
            "kind": "state", "id": "Order", "area": "api", "title": "Order", "description": "An order's life.",
            "sources": [{"path": "api/orders.js", "symbol": "Order"}], "machine": "Order", "initialState": "Placed",
            "states": [{"id": "Placed", "description": "Taken."}, {"id": "Ready", "description": "Baked.", "terminal": true}],
            "transitions": [{"from": "Placed", "to": "Ready", "trigger": "bake"}, {"from": "Ready", "to": "Ready", "trigger": "wait"}]
        }));
        docs.push(json!({
            "kind": "deployment", "area": ".", "title": "Where it runs", "description": "One process.",
            "sources": [{"path": "api/server.js", "symbol": "server"}],
            "nodes": [{"id": "n1", "name": "Server", "kind": "process", "description": "Runs the API.", "condition": "When there are orders."}],
            "artifacts": [{"id": "a1", "name": "API", "source": "api/server.js", "deployedTo": "n1", "description": "The API."}],
            "relationships": []
        }));
    });
}

// Embeds the work kinds of draft 7: two anchored backlog items, a task with a subtask, and two teams.
fn with_work(f: &Fixture) {
    f.entry_edit(|v| {
        let docs = v["documents"].as_array_mut().unwrap();
        docs.push(json!({
            "kind": "backlog", "area": "api", "title": "Wanted in the API",
            "entities": [
                {"id": "sms", "title": "Text the customer", "summary": "Send an SMS when an order is ready.",
                 "type": "feature", "status": "ready", "rank": 1, "origin": "The baker asked.",
                 "relationships": [{"relation": "affects", "ref": "api#use-case/place-order"}],
                 "comments": [{"by": "u_7Kq2:agent-1", "at": "2026-12-02T10:00:00Z", "text": "Needs **a** provider."}]},
                {"id": "retry", "title": "Retry a declined card", "summary": "A declined card can be tried again.",
                 "type": "defect", "origin": "A customer wrote in.",
                 "relationships": [{"relation": "relates-to", "ref": "api#decisions/sms-or-email"},
                                   {"relation": "affects", "ref": "api#component/payments"}]}
            ]
        }));
        docs.push(json!({
            "kind": "tasks", "area": "api", "title": "Being done in the API",
            "entities": [
                {"id": "sms-provider", "title": "Pick a provider", "summary": "Choose who sends the texts.",
                 "state": "doing", "partOf": {"ref": "api#backlog/sms"},
                 "assignee": {"kind": "team", "ref": ".#teams/kitchen"}, "claimedUntil": "2026-12-03T10:00:00Z", "rank": 0.5,
                 "branch": "sms", "comments": [{"by": "u_1", "at": "2026-12-02T11:00:00Z", "text": "Two candidates."}]},
                {"id": "sms-price", "title": "Price it", "summary": "What one text costs.",
                 "state": "ready", "partOf": {"ref": "api#tasks/sms-provider"}, "assignee": {"kind": "agent", "id": "u_7Kq2:agent-1"}},
                {"id": "retry-fix", "title": "Fix it", "summary": "Allow a second try.",
                 "state": "review", "partOf": {"ref": "api#backlog/retry"}, "assignee": {"kind": "person", "id": "u_1"}}
            ]
        }));
        docs.push(json!({
            "kind": "teams", "area": ".", "title": "Who takes the work",
            "entities": [
                {"id": "bakery", "title": "The bakery", "summary": "Everyone.", "members": [], "owns": ["."]},
                {"id": "kitchen", "title": "The kitchen", "summary": "Builds the API.", "members": ["u_1", "u_7Kq2:agent-1"],
                 "parent": {"ref": ".#teams/bakery"}, "owns": ["api"]}
            ]
        }));
    });
}

// An edit to a JSON value, boxed so that cases can be listed.
type Change = Box<dyn FnOnce(&mut Value)>;

// ── valid ──────────────────────────────────────────────────────────────

#[test]
fn the_examples_hold_one_zspace_in_two_forms() {
    for (example, why) in [("single", "single"), ("directory", "directory")] {
        valid(&Fixture::new(example, &format!("ex-{example}")), why);
    }
}

#[test]
fn this_repository_describes_itself_validly() {
    let report = zspace::validate(&repo()).unwrap();
    assert!(report.problems.is_empty(), "{:?}", report.problems);
    assert!(report.documents > 0);
}

#[test]
fn every_diagram_kind_is_accepted() {
    let f = Fixture::new("single", "kinds");
    with_more_kinds(&f);
    valid(&f, "a state and a deployment diagram");
}

#[test]
fn the_work_kinds_are_accepted() {
    let f = Fixture::new("single", "work");
    with_work(&f);
    valid(&f, "backlog, tasks and teams, anchored and assigned");
}

#[test]
fn an_empty_zspace_with_related_ones_is_valid() {
    let f = Fixture::new("single", "empty");
    f.entry_edit(|v| {
        v["documents"] = json!([]);
        v["related"] = json!([{"zspace": "#billing", "relation": "service"}, {"zspace": "api#zspace"}, {"location": "https://example.com/.well-known/zazzcat-com/zspace.json"}]);
    });
    valid(&f, "no documents, related by name and by location");
}

#[test]
fn extensions_with_an_owner_id_are_allowed() {
    let f = Fixture::new("single", "x");
    f.entry_edit(|v| {
        v["x-34141341-owner"] = json!("me");
        v["documents"][0]["x-34141341-foobar"] = json!(1);
        v["documents"][0]["entities"][0]["x-34141341-note"] = json!("n");
        v["documents"][2]["sources"][0]["x-34141341-why"] = json!("w");
        v["documents"].as_array_mut().unwrap().push(
            json!({"kind": "x-34141341-sketch", "area": ".", "title": "A sketch", "anything": [1]}),
        );
    });
    valid(&f, "x-<id>-<name> fields and an x-<id>-<name> kind");
}

#[test]
fn locators_need_not_resolve_and_text_may_link() {
    let f = Fixture::new("single", "locators");
    f.document("decisions", "api", |d| {
        d["entities"][0]["relationships"] =
            json!([{"relation": "documents", "path": "no/such/file.md"}]);
        d["entities"][0]["details"] =
            json!("See [nothing](nowhere#at-all) and [the vision](.#vision/pre-orders).");
    });
    f.document("component", ".", |d| {
        d["sources"][0]["path"] = json!("not/there.js")
    });
    f.document("component", ".", |d| {
        d["evidenceStatus"] = json!("proposed")
    });
    f.document("use-case", "api", |d| {
        d["entities"][0]["evidenceStatus"] = json!("documented")
    });
    valid(&f, "locators, links in text and evidenceStatus on views");
}

// ── invalid: shape ─────────────────────────────────────────────────────

#[test]
fn the_entry_document_is_checked() {
    for (case, expected, change) in [
        (
            "v2",
            "zspace",
            Box::new(|v: &mut Value| v["zspace"] = json!(2)) as Box<dyn FnOnce(&mut Value)>,
        ),
        (
            "nodraft",
            "draft",
            Box::new(|v: &mut Value| {
                v.as_object_mut().unwrap().remove("draft");
            }),
        ),
        (
            "olddraft",
            "draft",
            Box::new(|v: &mut Value| v["draft"] = json!(5)),
        ),
        (
            "draft6",
            "draft",
            Box::new(|v: &mut Value| v["draft"] = json!(6)),
        ),
        (
            "noname",
            "name",
            Box::new(|v: &mut Value| {
                v.as_object_mut().unwrap().remove("name");
            }),
        ),
        (
            "nodocs",
            "documents",
            Box::new(|v: &mut Value| {
                v.as_object_mut().unwrap().remove("documents");
            }),
        ),
        (
            "unknown",
            "foo",
            Box::new(|v: &mut Value| v["foo"] = json!(1)),
        ),
        (
            "noowner",
            "x-",
            Box::new(|v: &mut Value| v["x-foobar"] = json!(1)),
        ),
        (
            "relatedneither",
            "related",
            Box::new(|v: &mut Value| v["related"] = json!([{"relation": "service"}])),
        ),
        (
            "relatedbad",
            "related",
            Box::new(|v: &mut Value| v["related"] = json!([{"cyberspace": "no-hash"}])),
        ),
    ] {
        let f = Fixture::new("single", case);
        f.entry_edit(change);
        invalid(&f, expected, case);
    }
}

#[test]
fn a_document_is_checked_against_its_kind() {
    let cases: Vec<(&str, &str, &str, &str, Change)> = vec![
        (
            "unknownkind",
            "vision",
            ".",
            "kind",
            Box::new(|d| d["kind"] = json!("sketch")),
        ),
        (
            "oldactors",
            "actor",
            ".",
            "kind",
            Box::new(|d| d["kind"] = json!("actors")),
        ),
        (
            "oldfolder",
            "vision",
            ".",
            "kind",
            Box::new(|d| d["kind"] = json!("folder")),
        ),
        (
            "xkindnoowner",
            "vision",
            ".",
            "kind",
            Box::new(|d| d["kind"] = json!("x-sketch")),
        ),
        (
            "notitle",
            "vision",
            ".",
            "title",
            Box::new(|d| {
                d.as_object_mut().unwrap().remove("title");
            }),
        ),
        (
            "unknownfield",
            "vision",
            ".",
            "foo",
            Box::new(|d| d["foo"] = json!(1)),
        ),
        (
            "recordfield",
            "vision",
            ".",
            "foo",
            Box::new(|d| d["entities"][0]["foo"] = json!(1)),
        ),
        (
            "noresponsibility",
            "component",
            ".",
            "responsibility",
            Box::new(|d| {
                d["components"][0]
                    .as_object_mut()
                    .unwrap()
                    .remove("responsibility");
            }),
        ),
        (
            "badrelkind",
            "component",
            ".",
            "kind",
            Box::new(|d| d["relationships"][0]["kind"] = json!("owns")),
        ),
        (
            "nogoal",
            "use-case",
            "api",
            "goal",
            Box::new(|d| {
                d["entities"][0].as_object_mut().unwrap().remove("goal");
            }),
        ),
        (
            "badactorkind",
            "actor",
            ".",
            "actorKind",
            Box::new(|d| d["entities"][0]["actorKind"] = json!("robot")),
        ),
        (
            "nosource",
            "component",
            ".",
            "sources",
            Box::new(|d| d["sources"] = json!([])),
        ),
        (
            "badarea",
            "vision",
            ".",
            "area",
            Box::new(|d| d["area"] = json!("../x")),
        ),
        (
            "badarea2",
            "vision",
            ".",
            "area",
            Box::new(|d| d["area"] = json!("a/../b")),
        ),
        (
            "badarea3",
            "vision",
            ".",
            "area",
            Box::new(|d| d["area"] = json!("a#b")),
        ),
        (
            "badid",
            "vision",
            ".",
            "id",
            Box::new(|d| d["id"] = json!("a/b")),
        ),
        (
            "noarea",
            "vision",
            ".",
            "area",
            Box::new(|d| {
                d.as_object_mut().unwrap().remove("area");
            }),
        ),
        (
            "details",
            "use-case",
            "api",
            "details",
            Box::new(|d| d["entities"][0]["details"] = json!("")),
        ),
    ];
    for (case, kind, area, expected, change) in cases {
        let f = Fixture::new("single", case);
        f.document(kind, area, change);
        invalid(&f, expected, case);
    }
}

#[test]
fn the_work_kinds_are_checked_against_their_shape() {
    let cases: Vec<(&str, &str, &str, &str, Change)> = vec![
        (
            "badtype",
            "backlog",
            "api",
            "type",
            Box::new(|d| d["entities"][0]["type"] = json!("bug")),
        ),
        (
            "notype",
            "backlog",
            "api",
            "type",
            Box::new(|d| {
                d["entities"][0].as_object_mut().unwrap().remove("type");
            }),
        ),
        (
            "badrank",
            "backlog",
            "api",
            "rank",
            Box::new(|d| d["entities"][0]["rank"] = json!("first")),
        ),
        (
            "commentnoby",
            "backlog",
            "api",
            "comments",
            Box::new(|d| {
                d["entities"][0]["comments"] = json!([{"at": "2026-12-02T10:00:00Z", "text": "x"}])
            }),
        ),
        (
            "commentbadat",
            "backlog",
            "api",
            "comments",
            Box::new(|d| d["entities"][0]["comments"][0]["at"] = json!("2026-12-02 10:00")),
        ),
        (
            "commentbadby",
            "backlog",
            "api",
            "comments",
            Box::new(|d| d["entities"][0]["comments"][0]["by"] = json!("Ann Baker")),
        ),
        (
            "badstate",
            "tasks",
            "api",
            "state",
            Box::new(|d| d["entities"][0]["state"] = json!("done")),
        ),
        (
            "nopartof",
            "tasks",
            "api",
            "partOf",
            Box::new(|d| {
                d["entities"][1].as_object_mut().unwrap().remove("partOf");
            }),
        ),
        (
            "partofpath",
            "tasks",
            "api",
            "partOf",
            Box::new(|d| d["entities"][1]["partOf"] = json!({"path": "api/orders.js"})),
        ),
        (
            "assigneename",
            "tasks",
            "api",
            "assignee",
            Box::new(|d| d["entities"][2]["assignee"] = json!({"kind": "person", "name": "Ann"})),
        ),
        (
            "assigneebadid",
            "tasks",
            "api",
            "assignee",
            Box::new(|d| d["entities"][2]["assignee"] = json!({"kind": "person", "id": "a b"})),
        ),
        (
            "assigneeteamid",
            "tasks",
            "api",
            "assignee",
            Box::new(|d| d["entities"][2]["assignee"] = json!({"kind": "team", "id": "u_1"})),
        ),
        (
            "badclaim",
            "tasks",
            "api",
            "claimedUntil",
            Box::new(|d| d["entities"][0]["claimedUntil"] = json!("tomorrow")),
        ),
        (
            "nomembers",
            "teams",
            ".",
            "members",
            Box::new(|d| {
                d["entities"][0].as_object_mut().unwrap().remove("members");
            }),
        ),
        (
            "badowns",
            "teams",
            ".",
            "owns",
            Box::new(|d| d["entities"][0]["owns"] = json!(["../x"])),
        ),
    ];
    for (case, kind, area, expected, change) in cases {
        let f = Fixture::new("single", case);
        with_work(&f);
        f.document(kind, area, change);
        invalid(&f, expected, case);
    }
}

#[test]
fn a_file_entry_stays_inside_the_entry_directory() {
    for (case, file) in [
        ("up", "../x.json"),
        ("root", "/x.json"),
        ("mid", "a/../b.json"),
    ] {
        let f = Fixture::new("single", case);
        f.entry_edit(|v| v["documents"] = json!([{"file": file}]));
        invalid(&f, "file", case);
    }
}

#[test]
fn a_state_diagram_needs_its_machine_as_id() {
    let f = Fixture::new("single", "stateid");
    with_more_kinds(&f);
    f.document("state", "api", |d| {
        d.as_object_mut().unwrap().remove("id");
    });
    invalid(&f, "id", "a state diagram with no id");
}

// ── invalid: integrity ─────────────────────────────────────────────────

#[test]
fn documents_and_ids_are_unique() {
    let f = Fixture::new("single", "dupdoc");
    f.entry_edit(|v| {
        let first = v["documents"][0].clone();
        v["documents"].as_array_mut().unwrap().push(first);
    });
    invalid(&f, "appears 2 times", "two documents with one area and id");
    let f = Fixture::new("single", "dupcomp");
    f.document("component", "api", |d| {
        let first = d["components"][0].clone();
        d["components"].as_array_mut().unwrap().push(first);
    });
    invalid(&f, "duplicate id", "two components with one id");
    let f = Fixture::new("single", "dupstep");
    f.document("use-case", "api", |d| {
        let first = d["entities"][0]["flow"][0].clone();
        d["entities"][0]["flow"].as_array_mut().unwrap().push(first);
    });
    invalid(&f, "duplicate id", "two steps with one id");
}

#[test]
fn files_and_directories_must_exist() {
    let f = Fixture::new("single", "nofile");
    f.entry_edit(|v| v["documents"] = json!([{"file": "nope.json"}]));
    invalid(&f, "does not exist", "a file entry that does not exist");
    let f = Fixture::new("single", "listfile");
    std::fs::write(f.dir.join("list.json"), "[1]").unwrap();
    f.entry_edit(|v| v["documents"] = json!([{"file": "list.json"}]));
    invalid(&f, "list.json", "a file that holds a list");
    let f = Fixture::new("directory", "nodir");
    f.entry_edit(|v| v["documents"] = json!({"directory": "elsewhere"}));
    invalid(&f, "does not exist", "a directory that does not exist");
}

#[test]
fn in_a_directory_the_path_says_the_area_and_the_id() {
    let f = Fixture::new("directory", "area");
    f.edit("parts/api/use-case.json", |d| d["area"] = json!("web"));
    invalid(&f, "disagrees", "an area that differs from the path");
    let f = Fixture::new("directory", "id");
    f.edit("parts/api/use-case.json", |d| d["id"] = json!("other"));
    invalid(&f, "disagrees", "an id that differs from the path");
    let f = Fixture::new("directory", "bare");
    f.edit("parts/api/use-case.json", |d| {
        d.as_object_mut().unwrap().remove("area");
    });
    valid(
        &f,
        "a file with no area in a directory takes it from the path",
    );
}

#[test]
fn references_name_something_in_the_zspace() {
    for (case, expected, change) in [
        (
            "nodoc",
            "unresolved reference",
            Box::new(|v: &mut Value| {
                find(v, "decisions", "api")["entities"][0]["relationships"][0]["ref"] =
                    json!(".#nothing")
            }) as Box<dyn FnOnce(&mut Value)>,
        ),
        (
            "norecord",
            "no record",
            Box::new(|v: &mut Value| {
                find(v, "decisions", "api")["entities"][0]["relationships"][0]["ref"] =
                    json!(".#vision/nothing")
            }),
        ),
        (
            "noactor",
            "no record",
            Box::new(|v: &mut Value| {
                find(v, "use-case", "api")["entities"][0]["actorRef"] = json!(".#actor/ghost")
            }),
        ),
        (
            "nostepactor",
            "no record",
            Box::new(|v: &mut Value| {
                find(v, "use-case", "api")["entities"][0]["flow"][0]["actorRef"] =
                    json!(".#actor/ghost")
            }),
        ),
        (
            "nocomponentactor",
            "no record",
            Box::new(|v: &mut Value| {
                find(v, "component", ".")["components"][2]["actor"] = json!(".#actor/ghost")
            }),
        ),
        (
            "nodiagram",
            "unresolved reference",
            Box::new(|v: &mut Value| {
                find(v, "component", ".")["components"][1]["diagram"] = json!("api#nothing")
            }),
        ),
        (
            "norelated",
            "unresolved reference",
            Box::new(|v: &mut Value| {
                find(v, "use-case", "api")["relatedViews"][0]["ref"] = json!(".#nothing")
            }),
        ),
    ] {
        let f = Fixture::new("single", case);
        f.entry_edit(change);
        invalid(&f, expected, case);
    }
}

#[test]
fn edges_and_steps_name_something_in_their_document() {
    let f = Fixture::new("single", "edge");
    f.document("component", ".", |d| {
        d["relationships"][0]["to"] = json!("zzz")
    });
    invalid(&f, "names nothing", "a relationship to nothing");
    let f = Fixture::new("single", "branch");
    f.document("use-case", "api", |d| {
        d["entities"][0]["alternatives"][0]["atStep"] = json!("nope")
    });
    invalid(&f, "not a step", "an alternative at no step");
    let f = Fixture::new("single", "initial");
    with_more_kinds(&f);
    f.document("state", "api", |d| d["initialState"] = json!("Nowhere"));
    invalid(&f, "initialState", "an initial state that is not a state");
    let f = Fixture::new("single", "transition");
    with_more_kinds(&f);
    f.document("state", "api", |d| {
        d["transitions"][0]["to"] = json!("Nowhere")
    });
    invalid(&f, "names nothing", "a transition to nothing");
    let f = Fixture::new("single", "deployed");
    with_more_kinds(&f);
    f.document("deployment", ".", |d| {
        d["artifacts"][0]["deployedTo"] = json!("nope")
    });
    invalid(&f, "not a node", "an artifact deployed to nothing");
}

#[test]
fn a_step_has_an_actor_reference_only_when_an_actor_takes_it() {
    let f = Fixture::new("single", "stepnoref");
    f.document("use-case", "api", |d| {
        d["entities"][0]["flow"][0]
            .as_object_mut()
            .unwrap()
            .remove("actorRef");
    });
    invalid(&f, "actorRef", "a step by an actor without one");
    let f = Fixture::new("single", "systemref");
    f.document("use-case", "api", |d| {
        d["entities"][0]["flow"][1]["actorRef"] = json!(".#actor/customer")
    });
    invalid(&f, "actorRef", "a step by the system with one");
}

#[test]
fn a_component_that_is_not_external_names_its_area() {
    let f = Fixture::new("single", "noarea");
    f.document("component", "api", |d| {
        d["components"][0].as_object_mut().unwrap().remove("area");
    });
    invalid(&f, "area", "a component with no area");
}

#[test]
fn every_backlog_item_has_an_anchor() {
    let cases: Vec<(&str, Change)> = vec![
        (
            "noanchor",
            Box::new(|d| {
                d["entities"][0]
                    .as_object_mut()
                    .unwrap()
                    .remove("relationships");
            }),
        ),
        (
            "anchordecision",
            Box::new(|d| {
                d["entities"][0]["relationships"] =
                    json!([{"relation": "affects", "ref": "api#decisions/sms-or-email"}])
            }),
        ),
        (
            "anchordocument",
            Box::new(|d| {
                d["entities"][0]["relationships"] =
                    json!([{"relation": "affects", "ref": "api#use-case"}])
            }),
        ),
        (
            "anchorrelates",
            Box::new(|d| {
                d["entities"][0]["relationships"] =
                    json!([{"relation": "relates-to", "ref": "api#use-case/place-order"}])
            }),
        ),
        (
            "anchorpath",
            Box::new(|d| {
                d["entities"][0]["relationships"] =
                    json!([{"relation": "affects", "path": "api/orders.js"}])
            }),
        ),
    ];
    for (case, change) in cases {
        let f = Fixture::new("single", case);
        with_work(&f);
        f.document("backlog", "api", change);
        invalid(&f, "anchor rule", case);
    }
    let f = Fixture::new("single", "anchorrequirement");
    with_work(&f);
    f.entry_edit(|v| {
        v["documents"].as_array_mut().unwrap().push(json!({
            "kind": "requirements", "area": "api", "title": "What the API must do",
            "entities": [{"id": "notify", "title": "Tell the customer", "summary": "The customer hears when the order is ready.",
                          "statement": "The customer is told when the order is ready."}]
        }));
        find(v, "backlog", "api")["entities"][0]["relationships"] =
            json!([{"relation": "affects", "ref": "api#requirements/notify"}]);
    });
    valid(&f, "an item anchored to a requirement");
}

#[test]
fn tasks_are_part_of_work_and_teams_are_teams() {
    let cases: Vec<(&str, &str, &str, &str, Change)> = vec![
        (
            "partofdecision",
            "tasks",
            "api",
            "is not a backlog or tasks record",
            Box::new(|d| d["entities"][1]["partOf"] = json!({"ref": "api#decisions/sms-or-email"})),
        ),
        (
            "partofdocument",
            "tasks",
            "api",
            "is not a backlog or tasks record",
            Box::new(|d| d["entities"][1]["partOf"] = json!({"ref": "api#backlog"})),
        ),
        (
            "partofmissing",
            "tasks",
            "api",
            "is not a backlog or tasks record",
            Box::new(|d| d["entities"][1]["partOf"] = json!({"ref": "api#backlog/nothing"})),
        ),
        (
            "teamactor",
            "tasks",
            "api",
            "is not a teams record",
            Box::new(|d| {
                d["entities"][0]["assignee"] = json!({"kind": "team", "ref": ".#actor/baker"})
            }),
        ),
        (
            "parentactor",
            "teams",
            ".",
            "is not a teams record",
            Box::new(|d| d["entities"][1]["parent"] = json!({"ref": ".#actor/baker"})),
        ),
    ];
    for (case, kind, area, expected, change) in cases {
        let f = Fixture::new("single", case);
        with_work(&f);
        f.document(kind, area, change);
        invalid(&f, expected, case);
    }
}
