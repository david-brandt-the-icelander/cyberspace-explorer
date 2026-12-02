// Reads and checks a zspace (docs/standard): its shape, against the standard's JSON Schema, and its integrity.
// The Rust twin of docs/standard/tools/check.py: the same rules, reported the same way, for draft 7 only.
pub mod bundle;
mod json;

use jsonschema::{Registry, Validator};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

pub use json::{parse_json, read_json};

// The standard's two schemas, built in so that a zspace can be checked anywhere.
const ENTRY_SCHEMA: &str = include_str!("../../../docs/standard/zspace.schema.json");
const DOCUMENT_SCHEMA: &str = include_str!("../../../docs/standard/document.schema.json");

// Where a repository keeps its zspace's entry document.
pub const DEFAULT_ENTRY: &str = ".zazzcat-com/zspace.json";

// Arrays whose items have an id that a reference can name, and arrays whose ids must be unique.
const RECORDS: [&str; 5] = ["entities", "components", "types", "states", "nodes"];
const UNIQUE: [&str; 8] = [
    "entities",
    "components",
    "types",
    "states",
    "nodes",
    "artifacts",
    "flow",
    "stages",
];
const NODE_KINDS: [&str; 6] = [
    "process",
    "host",
    "database",
    "cache",
    "external-service",
    "client",
];
// The kinds of document whose records a backlog item may be anchored to (the anchor rule).
const ANCHOR_KINDS: [&str; 8] = [
    "capability",
    "feature",
    "user-journey",
    "use-case",
    "operation",
    "component",
    "requirements",
    "quality-requirements",
];

// The outcome of a check: how many documents were read and every problem found, as "where: what" lines.
#[derive(Debug, Default, serde::Serialize)]
pub struct Report {
    pub documents: usize,
    pub problems: Vec<String>,
}

// One document of a zspace: where it was read from, and its JSON with its area and id filled in.
#[derive(Debug, Clone)]
pub struct Document {
    pub place: String,
    pub file: Option<PathBuf>,
    pub value: Value,
}

impl Document {
    // The area this document is about, or "" when it has none.
    pub fn area(&self) -> &str {
        self.value["area"].as_str().unwrap_or_default()
    }
    // The document's id: its own, or its kind.
    pub fn id(&self) -> &str {
        self.value["id"]
            .as_str()
            .or_else(|| self.value["kind"].as_str())
            .unwrap_or_default()
    }
    // The document's kind.
    pub fn kind(&self) -> &str {
        self.value["kind"].as_str().unwrap_or_default()
    }
}

// A zspace as read: its entry document, its documents, and the problems met while reading them.
pub struct Zspace {
    pub entry_path: PathBuf,
    pub entry: Value,
    pub documents: Vec<Document>,
    pub problems: Vec<String>,
}

// The entry document of a repository, or the file itself when `target` is a file.
pub fn entry_path(target: &Path) -> PathBuf {
    if target.is_dir() {
        target.join(DEFAULT_ENTRY)
    } else {
        target.to_path_buf()
    }
}

// Reads the entry document and every document it holds, in the form it holds them.
pub fn load(target: &Path) -> Result<Zspace, String> {
    let entry_path = entry_path(target);
    let entry = read_json(&entry_path).map_err(|e| format!("{}: {e}", entry_path.display()))?;
    let mut problems = Vec::new();
    let mut documents = Vec::new();
    let base = entry_path.parent().unwrap_or(Path::new("."));
    match &entry["documents"] {
        Value::Object(map) if map.contains_key("directory") => {
            let name = map["directory"].as_str().unwrap_or_default();
            let root = base.join(name);
            if !root.is_dir() {
                problems.push(format!("documents: directory {name} does not exist"));
            } else {
                let mut files = Vec::new();
                json_files(&root, &mut files);
                files.sort();
                for path in files {
                    read_directory_document(&root, &path, &mut documents, &mut problems);
                }
            }
        }
        Value::Array(items) => {
            for (index, item) in items.iter().enumerate() {
                if let Some(name) = item.get("file").and_then(Value::as_str) {
                    let path = base.join(name);
                    if !path.is_file() {
                        problems.push(format!("documents/{index}: file {name} does not exist"));
                        continue;
                    }
                    match read_json(&path) {
                        Ok(value) if value.is_object() => documents.push(Document {
                            place: path.display().to_string(),
                            file: Some(path),
                            value,
                        }),
                        Ok(_) => problems.push(format!("{}: not a JSON object", path.display())),
                        Err(e) => problems.push(format!("{}: {e}", path.display())),
                    }
                } else {
                    documents.push(Document {
                        place: format!("documents/{index}"),
                        file: None,
                        value: item.clone(),
                    });
                }
            }
        }
        _ => {}
    }
    Ok(Zspace {
        entry_path,
        entry,
        documents,
        problems,
    })
}

// Every .json file below a directory.
fn json_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            json_files(&path, out);
        } else if path.extension().is_some_and(|e| e == "json") {
            out.push(path);
        }
    }
}

// Reads one file of the directory form: its area and id are those of its place, and must agree with its own.
fn read_directory_document(
    root: &Path,
    path: &Path,
    documents: &mut Vec<Document>,
    problems: &mut Vec<String>,
) {
    let mut value = match read_json(path) {
        Ok(v) if v.is_object() => v,
        Ok(_) => return problems.push(format!("{}: not a JSON object", path.display())),
        Err(e) => return problems.push(format!("{}: {e}", path.display())),
    };
    let relative = path.strip_prefix(root).unwrap_or(path).with_extension("");
    let parts: Vec<String> = relative
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();
    let id = parts.last().cloned().unwrap_or_default();
    let area = if parts.len() == 1 {
        ".".to_owned()
    } else {
        parts[..parts.len() - 1].join("/")
    };
    for (field, expected) in [("area", &area), ("id", &id)] {
        match value.get(field).and_then(Value::as_str) {
            Some(own) if own != expected => problems.push(format!(
                "{}: {field} {own:?} disagrees with its place {expected:?}",
                path.display()
            )),
            _ => {}
        }
        if value.get(field).is_none() {
            value[field] = json!(expected);
        }
    }
    documents.push(Document {
        place: path.display().to_string(),
        file: Some(path.to_path_buf()),
        value,
    });
}

// The four validators a check needs, all from the standard's schemas.
struct Validators {
    entry: Validator,
    file: Validator,
    embedded: Validator,
    document: Validator,
}

impl Validators {
    // Compiles the standard's schemas, which refer to one another by $id.
    fn new() -> Result<Self, String> {
        let entry: Value = parse_json(ENTRY_SCHEMA)?;
        let document: Value = parse_json(DOCUMENT_SCHEMA)?;
        let id = entry["$id"].as_str().unwrap_or_default().to_owned();
        let registry = Registry::new()
            .extend([
                (id.clone(), entry.clone()),
                (
                    document["$id"].as_str().unwrap_or_default().to_owned(),
                    document.clone(),
                ),
            ])
            .and_then(|b| b.prepare())
            .map_err(|e| format!("The standard's schemas: {e}"))?;
        let build = |schema: &Value| {
            jsonschema::options()
                .with_registry(&registry)
                .should_validate_formats(false)
                .build(schema)
                .map_err(|e| format!("The standard's schemas: {e}"))
        };
        Ok(Self {
            file: build(&json!({ "$ref": format!("{id}#/$defs/documentFile") }))?,
            embedded: build(&json!({ "$ref": format!("{id}#/$defs/embeddedDocument") }))?,
            entry: build(&entry)?,
            document: build(&document)?,
        })
    }
}

// Every shape error of `value`, as "place: where: what".
fn shape(validator: &Validator, place: &str, value: &Value) -> Vec<String> {
    validator
        .iter_errors(value)
        .map(|e| {
            let at = e.instance_path().to_string();
            let at = if at.is_empty() {
                "(document)".into()
            } else {
                at
            };
            let text: String = e.to_string().chars().take(200).collect();
            format!("{place}: {at}: {text}")
        })
        .collect()
}

// Checks a zspace: the entry document's shape, each document's shape, and the integrity rules of the validation companion.
pub fn validate(target: &Path) -> Result<Report, String> {
    let validators = Validators::new()?;
    let mut zspace = load(target)?;
    let mut problems = std::mem::take(&mut zspace.problems);
    // The entry's own fields; each document is checked on its own below, so its errors are not repeated.
    let mut shell = zspace.entry.clone();
    if shell["documents"].is_array() {
        shell["documents"] = json!([]);
    }
    problems.extend(shape(&validators.entry, "entry", &shell));
    if let Some(items) = zspace.entry["documents"].as_array() {
        for (index, item) in items.iter().enumerate() {
            if item.get("file").is_some() {
                problems.extend(shape(&validators.file, &format!("documents/{index}"), item));
            }
        }
    }
    let mut keys: BTreeMap<(String, String), usize> = BTreeMap::new();
    let mut records: BTreeMap<(String, String), BTreeSet<String>> = BTreeMap::new();
    let mut kinds: BTreeMap<(String, String), String> = BTreeMap::new();
    for document in &zspace.documents {
        // A document in a directory has its area from its place; one in a list of files must say it.
        let embedded = document.file.is_none();
        let in_directory = zspace.entry["documents"].get("directory").is_some();
        let validator = if embedded {
            &validators.embedded
        } else {
            &validators.document
        };
        problems.extend(shape(validator, &document.place, &document.value));
        if !embedded && !in_directory && document.value.get("area").is_none() {
            problems.push(format!("{}: (document): area is required", document.place));
        }
        if !document.value["area"].is_string() {
            continue;
        }
        let key = (document.area().to_owned(), document.id().to_owned());
        *keys.entry(key.clone()).or_default() += 1;
        let mut ids = BTreeSet::new();
        for collection in RECORDS {
            ids.extend(ids_in(&document.value, collection));
        }
        records.insert(key.clone(), ids);
        kinds.insert(key, document.kind().to_owned());
        problems.extend(unique_ids(document));
        problems.extend(edges(document));
    }
    for ((area, id), n) in &keys {
        if *n > 1 {
            problems.push(format!("documents: {area}#{id} appears {n} times"));
        }
    }
    for document in &zspace.documents {
        let mut found = Vec::new();
        references(&document.value, &mut found);
        for value in found {
            let (area, rest) = value.split_once('#').unwrap_or((value.as_str(), ""));
            let (doc, record) = rest.split_once('/').unwrap_or((rest, ""));
            match records.get(&(area.to_owned(), doc.to_owned())) {
                None => problems.push(format!("{}: unresolved reference {value}", document.place)),
                Some(ids) if !record.is_empty() && !ids.contains(record) => problems.push(format!(
                    "{}: {area}#{doc} has no record {record}",
                    document.place
                )),
                _ => {}
            }
        }
    }
    let index = Index {
        records: &records,
        kinds: &kinds,
    };
    for document in &zspace.documents {
        problems.extend(work(document, &index));
    }
    Ok(Report {
        documents: zspace.documents.len(),
        problems,
    })
}

// What the work rules look up: each document's record ids and its kind, by area and id.
struct Index<'a> {
    records: &'a BTreeMap<(String, String), BTreeSet<String>>,
    kinds: &'a BTreeMap<(String, String), String>,
}

impl Index<'_> {
    // Whether a reference names a record that is there, in a document of one of the wanted kinds.
    fn names(&self, value: &Value, wanted: &[&str]) -> bool {
        let Some(value) = value.as_str() else {
            return false;
        };
        let (area, rest) = value.split_once('#').unwrap_or((value, ""));
        let (doc, record) = rest.split_once('/').unwrap_or((rest, ""));
        let key = (area.to_owned(), doc.to_owned());
        !record.is_empty()
            && self
                .kinds
                .get(&key)
                .is_some_and(|k| wanted.contains(&k.as_str()))
            && self
                .records
                .get(&key)
                .is_some_and(|ids| ids.contains(record))
    }
}

// The rules of the work kinds: the anchor rule, what a task is part of, and that teams are teams.
fn work(document: &Document, index: &Index) -> Vec<String> {
    let mut out = Vec::new();
    let place = &document.place;
    for entity in document.value["entities"].as_array().into_iter().flatten() {
        let name = entity["id"].as_str().unwrap_or_default();
        match document.kind() {
            "backlog" => {
                let anchored = entity["relationships"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|r| r["relation"] == "affects")
                    .any(|r| index.names(&r["ref"], &ANCHOR_KINDS));
                if !anchored {
                    out.push(format!("{place}: {name}: no affects relationship names a capability, feature, user-journey, use-case, operation, component or requirement record (the anchor rule)"));
                }
            }
            "tasks" => {
                let part = &entity["partOf"]["ref"];
                if !index.names(part, &["backlog", "tasks"]) {
                    out.push(format!(
                        "{place}: {name}: partOf {part} is not a backlog or tasks record"
                    ));
                }
                let assignee = &entity["assignee"];
                if assignee["kind"] == "team" && !index.names(&assignee["ref"], &["teams"]) {
                    out.push(format!(
                        "{place}: {name}: assignee {} is not a teams record",
                        assignee["ref"]
                    ));
                }
            }
            "teams" => {
                let parent = &entity["parent"];
                if parent.is_object() && !index.names(&parent["ref"], &["teams"]) {
                    out.push(format!(
                        "{place}: {name}: parent {} is not a teams record",
                        parent["ref"]
                    ));
                }
            }
            _ => {}
        }
    }
    out
}

// The ids of the items of one array of a document.
fn ids_in(value: &Value, collection: &str) -> Vec<String> {
    value[collection]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|r| r["id"].as_str().map(str::to_owned))
        .collect()
}

// Repeated ids among the records, the artifacts, and the steps of each flow and stages of each journey.
fn unique_ids(document: &Document) -> Vec<String> {
    let mut out = Vec::new();
    let repeated = |ids: Vec<String>| -> Vec<String> {
        let mut seen = BTreeSet::new();
        let mut twice = BTreeSet::new();
        for id in ids {
            if !seen.insert(id.clone()) {
                twice.insert(id);
            }
        }
        twice.into_iter().collect()
    };
    for collection in UNIQUE {
        for id in repeated(ids_in(&document.value, collection)) {
            out.push(format!(
                "{}: {collection}: duplicate id {id:?}",
                document.place
            ));
        }
    }
    for entity in document.value["entities"].as_array().into_iter().flatten() {
        for collection in ["flow", "stages"] {
            for id in repeated(ids_in(entity, collection)) {
                out.push(format!(
                    "{}: {}/{collection}: duplicate id {id:?}",
                    document.place,
                    entity["id"].as_str().unwrap_or_default()
                ));
            }
        }
    }
    out
}

// Every reference in a document: `ref`, `diagram` and `actorRef`, and `actor` on a component or a node.
fn references(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::Object(map) => {
            let names_actor = map.contains_key("responsibility")
                || map
                    .get("kind")
                    .and_then(Value::as_str)
                    .is_some_and(|k| NODE_KINDS.contains(&k));
            for (key, v) in map {
                match (key.as_str(), v) {
                    ("ref" | "diagram" | "actorRef", Value::String(s)) => out.push(s.clone()),
                    ("actor", Value::String(s)) if names_actor => out.push(s.clone()),
                    _ => references(v, out),
                }
            }
        }
        Value::Array(items) => items.iter().for_each(|v| references(v, out)),
        _ => {}
    }
}

// Edges that name nothing in their own document: relationships, transitions, the initial state, deployments and branches.
fn edges(document: &Document) -> Vec<String> {
    let value = &document.value;
    let mut out = Vec::new();
    let collection = ["components", "types", "states", "nodes"]
        .into_iter()
        .find(|c| value[*c].is_array());
    let ids: BTreeSet<String> = collection
        .map(|c| ids_in(value, c).into_iter().collect())
        .unwrap_or_default();
    for list in ["relationships", "transitions"] {
        for edge in value[list].as_array().into_iter().flatten() {
            if edge.get("from").is_some() {
                for side in ["from", "to"] {
                    let name = edge[side].as_str().unwrap_or_default();
                    if !ids.contains(name) {
                        out.push(format!(
                            "{}: {side} {name:?} names nothing in this document",
                            document.place
                        ));
                    }
                }
            }
        }
    }
    if document.kind() == "state" {
        let initial = value["initialState"].as_str().unwrap_or_default();
        if !ids.contains(initial) {
            out.push(format!(
                "{}: initialState {initial:?} is not a state",
                document.place
            ));
        }
    }
    if document.kind() == "deployment" {
        for artifact in value["artifacts"].as_array().into_iter().flatten() {
            let to = artifact["deployedTo"].as_str().unwrap_or_default();
            if !ids.contains(to) {
                out.push(format!(
                    "{}: artifact {:?} is deployedTo {to:?}, which is not a node",
                    document.place,
                    artifact["id"].as_str().unwrap_or_default()
                ));
            }
        }
    }
    for entity in value["entities"].as_array().into_iter().flatten() {
        let steps: BTreeSet<String> = ids_in(entity, "flow").into_iter().collect();
        for alternative in entity["alternatives"].as_array().into_iter().flatten() {
            let at = alternative["atStep"].as_str().unwrap_or_default();
            if !steps.contains(at) {
                out.push(format!(
                    "{}: {}: alternative at step {at:?}, which is not a step",
                    document.place,
                    entity["id"].as_str().unwrap_or_default()
                ));
            }
        }
    }
    out
}

// Every locator a document cites: the strings under `path`, `source` and `sources`, for finding what a change may have made stale.
pub fn cited(value: &Value, out: &mut BTreeSet<String>) {
    match value {
        Value::Object(map) => {
            for (key, v) in map {
                match (key.as_str(), v) {
                    ("path" | "source", Value::String(s)) => {
                        out.insert(s.clone());
                    }
                    ("sources", Value::Array(items)) => {
                        out.extend(items.iter().filter_map(Value::as_str).map(str::to_owned));
                    }
                    _ => {}
                }
                cited(v, out);
            }
        }
        Value::Array(items) => items.iter().for_each(|v| cited(v, out)),
        _ => {}
    }
}
