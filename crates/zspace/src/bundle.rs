// Bundles (docs/standard/companion-bundle.md): a collection of zspaces served from one place, with a manifest, bundle.json.
// This reads and checks a manifest, builds one from zspaces on disk, and extracts the doc comments a bundle carries so that
// the zspace-explorer needs no source files to show them.
use crate::{parse_json, validate, Report};
use jsonschema::Validator;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

// The manifest's schema, built in so that a bundle can be checked anywhere.
const BUNDLE_SCHEMA: &str = include_str!("../../../docs/standard/bundle.schema.json");

// The name of a bundle's manifest, and of the file of doc comments kept beside a zspace.
pub const MANIFEST: &str = "bundle.json";
pub const DOC_COMMENTS: &str = "doc-comments.json";

// Source files that can carry XML doc comments: /// above a declaration (C-family, F#), or three single quotes (Visual Basic).
const DOC_EXTENSIONS: [&str; 9] = ["cs", "csx", "fs", "fsx", "vb", "cpp", "cc", "cxx", "h"];

// The languages whose doc comments a bundle carries. How the page reads the lines follows the file's extension.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Lang {
    Xml,
    Js,
    Rust,
    Python,
}

// The language of a file's doc comments, by its extension.
pub fn doc_lang(path: &str) -> Option<Lang> {
    let lower = path.to_ascii_lowercase();
    let (_, ext) = lower.rsplit_once('.')?;
    match ext {
        _ if DOC_EXTENSIONS.contains(&ext) || ext == "hpp" => Some(Lang::Xml),
        "js" | "mjs" | "cjs" | "jsx" | "ts" | "tsx" => Some(Lang::Js),
        "rs" => Some(Lang::Rust),
        "py" => Some(Lang::Python),
        _ => None,
    }
}

// Whether a manifest path is relative and stays below the manifest.
pub fn contained(path: &str) -> bool {
    !path.is_empty()
        && !path.starts_with('/')
        && !path.contains('\\')
        && !path.contains(':')
        && !path
            .split('/')
            .any(|s| s == ".." || s == "." || s.is_empty())
}

// Whether a file name can carry doc comments.
pub fn has_doc_comments(path: &str) -> bool {
    doc_lang(path).is_some()
}

// Checks a bundle: the manifest's shape, its integrity, and every zspace in it as `validate` checks a zspace.
pub fn validate_bundle(manifest: &Path) -> Result<Report, String> {
    let text =
        std::fs::read_to_string(manifest).map_err(|e| format!("{}: {e}", manifest.display()))?;
    let value = parse_json(&text).map_err(|e| format!("{}: {e}", manifest.display()))?;
    let schema = parse_json(BUNDLE_SCHEMA)?;
    let validator: Validator = jsonschema::options()
        .should_validate_formats(false)
        .build(&schema)
        .map_err(|e| format!("The bundle schema: {e}"))?;
    let mut report = Report::default();
    for e in validator.iter_errors(&value) {
        let at = e.instance_path().to_string();
        let text: String = e.to_string().chars().take(200).collect();
        report.problems.push(format!(
            "bundle: {}: {text}",
            if at.is_empty() { "(document)" } else { &at }
        ));
    }
    if !report.problems.is_empty() {
        return Ok(report);
    }
    let base = manifest.parent().unwrap_or(Path::new("."));
    let zspaces = value["zspaces"].as_array().cloned().unwrap_or_default();
    let mut ids = BTreeSet::new();
    for z in &zspaces {
        let id = z["id"].as_str().unwrap_or_default();
        if !ids.insert(id.to_owned()) {
            report.problems.push(format!("{id}: id used twice"));
        }
        let paths: Vec<&str> = z["paths"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        let entry = z["entry"].as_str().unwrap_or_default();
        let mut seen = BTreeSet::new();
        for p in paths
            .iter()
            .copied()
            .chain(std::iter::once(entry))
            .chain(z["docComments"].as_str())
        {
            if !contained(p) {
                report.problems.push(format!(
                    "{id}: path {p:?} is not relative to the bundle and below it"
                ));
            } else if !base.join(p).is_file() {
                report.problems.push(format!("{id}: {p} is not a file"));
            }
        }
        for p in &paths {
            if !seen.insert(*p) {
                report.problems.push(format!("{id}: path {p} listed twice"));
            }
        }
        if !paths.contains(&entry) {
            report
                .problems
                .push(format!("{id}: entry {entry} is not among its paths"));
        }
        if contained(entry) && base.join(entry).is_file() {
            match validate(&base.join(entry)) {
                Ok(r) => {
                    report.documents += r.documents;
                    report
                        .problems
                        .extend(r.problems.into_iter().map(|p| format!("{id}: {p}")));
                }
                Err(e) => report.problems.push(format!("{id}: {e}")),
            }
        }
    }
    if let Some(d) = value["default"].as_str() {
        if !ids.contains(d) {
            report
                .problems
                .push(format!("default: {d} is not the id of a zspace"));
        }
    }
    Ok(report)
}

// One zspace to put in a bundle: its id, where it is on disk (a repository root or its entry document), and where it comes from.
pub struct Spec {
    pub id: String,
    pub target: PathBuf,
    pub source: Option<String>,
}

// The directory the paths of a zspace's documents are relative to: the repository root of a zspace in `.zazzcat-com`.
fn place_root(target: &Path, entry: &Path) -> PathBuf {
    if target.is_dir() {
        return target.to_path_buf();
    }
    let dir = entry.parent().unwrap_or(Path::new("."));
    if dir.file_name().is_some_and(|n| n == ".zazzcat-com") {
        dir.parent().unwrap_or(dir).to_path_buf()
    } else {
        dir.to_path_buf()
    }
}

// Makes a bundle in `out`: each zspace's entry document and documents under <id>/, their doc comments in <id>/doc-comments.json,
// and the manifest. `built_at` is a date. Returns the manifest.
pub fn build(
    out: &Path,
    specs: &[Spec],
    name: Option<&str>,
    default: Option<&str>,
    built_at: &str,
) -> Result<Value, String> {
    let mut seen = BTreeSet::new();
    for s in specs {
        let ok = !s.id.is_empty()
            && s.id.len() <= 64
            && s.id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
            && !s.id.starts_with(['.', '-', '_']);
        if !ok {
            return Err(format!(
                "{:?} is not an id: letters, digits, . _ -, starting with a letter or digit",
                s.id
            ));
        }
        if !seen.insert(&s.id) {
            return Err(format!("{} is given twice", s.id));
        }
    }
    if specs.is_empty() {
        return Err("a bundle needs at least one zspace".into());
    }
    if let Some(d) = default {
        if !seen.contains(&d.to_owned()) {
            return Err(format!("the default {d} is not one of the zspaces"));
        }
    }
    std::fs::create_dir_all(out).map_err(|e| format!("{}: {e}", out.display()))?;
    let mut zspaces = Vec::new();
    for s in specs {
        let space = crate::load(&s.target)?;
        if !space.problems.is_empty() {
            return Err(format!("{}: {}", s.id, space.problems.join("; ")));
        }
        let base = space
            .entry_path
            .parent()
            .unwrap_or(Path::new("."))
            .to_path_buf();
        let root = place_root(&s.target, &space.entry_path);
        let dir = out.join(&s.id);
        let _ = std::fs::remove_dir_all(&dir);
        let mut paths: Vec<String> = vec!["zspace.json".to_owned()];
        let mut files: Vec<PathBuf> = vec![space.entry_path.clone()];
        for d in &space.documents {
            if let Some(f) = &d.file {
                files.push(f.clone());
            }
        }
        files.dedup();
        for f in files.iter().skip(1) {
            let rel = f
                .strip_prefix(&base)
                .map_err(|_| format!("{}: {} is outside the zspace", s.id, f.display()))?;
            paths.push(
                rel.components()
                    .map(|c| c.as_os_str().to_string_lossy().into_owned())
                    .collect::<Vec<_>>()
                    .join("/"),
            );
        }
        for (f, p) in files.iter().zip(&paths) {
            let to = dir.join(p);
            std::fs::create_dir_all(to.parent().unwrap_or(&dir)).map_err(|e| e.to_string())?;
            std::fs::copy(f, &to).map_err(|e| format!("{}: {e}", f.display()))?;
        }
        // The doc comments of every symbol the documents cite in a file that can have them.
        let mut refs: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        doc_references(&space.entry, &mut refs);
        for d in &space.documents {
            doc_references(&d.value, &mut refs);
        }
        let mut comments = Map::new();
        for (path, symbols) in &refs {
            let clean = path.trim_start_matches("./");
            if !has_doc_comments(clean) || !contained(clean) {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(root.join(clean)) else {
                continue;
            };
            let mut found = Map::new();
            for symbol in symbols {
                if let Some(c) = doc_comment_in(clean, &text, symbol) {
                    found.insert(symbol.clone(), Value::String(c));
                }
            }
            if !found.is_empty() {
                comments.insert(clean.to_owned(), Value::Object(found));
            }
        }
        let mut z = Map::new();
        z.insert("id".into(), json!(s.id));
        z.insert(
            "name".into(),
            space.entry["name"]
                .as_str()
                .map_or(json!(s.id), |n| json!(n)),
        );
        if let Some(d) = space.entry["description"].as_str() {
            z.insert("description".into(), json!(d));
        }
        if let Some(src) = &s.source {
            z.insert("source".into(), json!(src));
        }
        z.insert("entry".into(), json!(format!("{}/zspace.json", s.id)));
        let mut listed: Vec<Value> = paths
            .iter()
            .map(|p| json!(format!("{}/{p}", s.id)))
            .collect();
        if !comments.is_empty() {
            let file = format!("{}/{DOC_COMMENTS}", s.id);
            std::fs::write(
                out.join(&file),
                serde_json::to_string_pretty(&Value::Object(comments)).unwrap() + "\n",
            )
            .map_err(|e| e.to_string())?;
            z.insert("docComments".into(), json!(file));
        }
        listed.sort_by(|a, b| a.as_str().cmp(&b.as_str()));
        z.insert("paths".into(), Value::Array(listed));
        zspaces.push(Value::Object(z));
    }
    let mut m = Map::new();
    m.insert(
        "$schema".into(),
        json!("https://zazzcat.com/pearls/zspace/bundle.schema.json"),
    );
    m.insert("bundle".into(), json!(1));
    if let Some(n) = name {
        m.insert("name".into(), json!(n));
    }
    m.insert("builtAt".into(), json!(built_at));
    m.insert("default".into(), json!(default.unwrap_or(&specs[0].id)));
    m.insert("zspaces".into(), Value::Array(zspaces));
    let manifest = Value::Object(m);
    std::fs::write(
        out.join(MANIFEST),
        serde_json::to_string_pretty(&manifest).unwrap() + "\n",
    )
    .map_err(|e| e.to_string())?;
    Ok(manifest)
}

// Every source reference with a symbol in a document: { "path": …, "symbol": … } anywhere in it.
pub fn doc_references(value: &Value, out: &mut BTreeMap<String, BTreeSet<String>>) {
    match value {
        Value::Object(map) => {
            if let (Some(Value::String(p)), Some(Value::String(s))) =
                (map.get("path"), map.get("symbol"))
            {
                out.entry(p.clone()).or_default().insert(s.clone());
            }
            map.values().for_each(|v| doc_references(v, out));
        }
        Value::Array(items) => items.iter().for_each(|v| doc_references(v, out)),
        _ => {}
    }
}

fn is_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

// Whether `name` stands in `line` as a whole word.
fn has_word(line: &str, name: &str) -> bool {
    line.match_indices(name).any(|(at, _)| {
        !line[..at].chars().next_back().is_some_and(is_word)
            && !line[at + name.len()..].chars().next().is_some_and(is_word)
    })
}

// The doc comment above the declaration of `symbol` (a name, `Type.Member`, or a signature) in a source file: its lines with
// the `///` (or `'''`) markers taken off. The same search as the page makes in a repository's file.
pub fn doc_comment(source: &str, symbol: &str) -> Option<String> {
    let bare = symbol
        .split('(')
        .next()
        .unwrap_or_default()
        .split('<')
        .next()
        .unwrap_or_default();
    let name = bare
        .split(|c: char| ".:#".contains(c) || c.is_whitespace())
        .rfind(|s| !s.is_empty())?;
    if !name.chars().all(is_word) {
        return None;
    }
    let lines: Vec<&str> = source.lines().collect();
    let marker = |l: &str| {
        let t = l.trim_start();
        t.starts_with("///") || t.starts_with("'''")
    };
    for (i, line) in lines.iter().enumerate() {
        let t = line.trim_start();
        if marker(line) || t.starts_with("//") || t.starts_with('[') || !has_word(line, name) {
            continue;
        }
        let mut j = i;
        while j > 0 && {
            let p = lines[j - 1].trim();
            p.starts_with('[') && p.ends_with(']')
        } {
            j -= 1;
        }
        let mut found = Vec::new();
        while j > 0 && marker(lines[j - 1]) {
            let t = lines[j - 1].trim_start();
            found.push(
                t.strip_prefix("///")
                    .or_else(|| t.strip_prefix("'''"))
                    .unwrap_or(t),
            );
            j -= 1;
        }
        found.reverse();
        let text = found.join("\n");
        if ["<summary", "<remarks", "<returns", "<param ", "<exception "]
            .iter()
            .any(|t| text.contains(t))
        {
            return Some(text);
        }
    }
    None
}

// The doc comment of `symbol` in a source file of this path, whatever its language: the comment's lines with the markers taken off.
// The page reads them as the file's extension says (index.html, docCommentIn).
pub fn doc_comment_in(path: &str, source: &str, symbol: &str) -> Option<String> {
    match doc_lang(path)? {
        Lang::Xml => doc_comment(source, symbol),
        lang => doc_lines(source, symbol, lang),
    }
}

// The name a symbol ends in (`Type.Member`, a signature with arguments), as one word.
fn symbol_name(symbol: &str) -> Option<&str> {
    let bare = symbol.split('(').next().unwrap_or_default();
    let bare = bare.split('<').next().unwrap_or_default();
    let name = bare
        .split(|c: char| ".:#".contains(c) || c.is_whitespace())
        .rfind(|s| !s.is_empty())?;
    name.chars().all(is_word).then_some(name)
}

// Takes off the blank lines at both ends; None when nothing is left.
fn tidy(mut lines: Vec<String>) -> Option<String> {
    while lines.first().is_some_and(|l| l.trim().is_empty()) {
        lines.remove(0);
    }
    while lines.last().is_some_and(|l| l.trim().is_empty()) {
        lines.pop();
    }
    (!lines.is_empty()).then(|| lines.join("\n"))
}

// The doc comment of JavaScript and TypeScript (/** */ above), Rust (/// above) and Python (a docstring below): the same search
// as the page's docLinesOf.
fn doc_lines(source: &str, symbol: &str, lang: Lang) -> Option<String> {
    let name = symbol_name(symbol)?;
    let lines: Vec<&str> = source.lines().collect();
    for (i, line) in lines.iter().enumerate() {
        if !has_word(line, name) {
            continue;
        }
        let t = line.trim();
        let found = match lang {
            Lang::Rust if !t.starts_with("//") && !t.starts_with('#') => rust_doc(&lines, i),
            Lang::Js if !t.starts_with("//") && !t.starts_with('*') && !t.starts_with("/*") => {
                js_doc(&lines, i)
            }
            Lang::Python if python_declares(t, name) => python_doc(&lines, i),
            _ => None,
        };
        if found.is_some() {
            return found;
        }
    }
    None
}

fn rust_doc(lines: &[&str], i: usize) -> Option<String> {
    let mut j = i;
    while j > 0 && {
        let p = lines[j - 1].trim();
        p.starts_with("#[") && p.ends_with(']')
    } {
        j -= 1;
    }
    let mut got = Vec::new();
    while j > 0 {
        let Some(rest) = lines[j - 1].trim().strip_prefix("///") else {
            break;
        };
        if rest.starts_with('/') {
            break;
        }
        got.push(rest.strip_prefix(' ').unwrap_or(rest).to_owned());
        j -= 1;
    }
    got.reverse();
    (!got.is_empty()).then(|| got.join("\n"))
}

fn js_doc(lines: &[&str], i: usize) -> Option<String> {
    let mut j = i;
    while j > 0 && {
        let p = lines[j - 1].trim();
        p.strip_prefix('@')
            .and_then(|r| r.chars().next())
            .is_some_and(is_word)
    } {
        j -= 1;
    }
    if j == 0 || !lines[j - 1].trim_end().ends_with("*/") {
        return None;
    }
    let mut k = j - 1;
    loop {
        if lines[k].trim().starts_with("/**") {
            break;
        }
        if (k < j - 1 && lines[k].contains("*/")) || k == 0 {
            return None;
        }
        k -= 1;
    }
    let joined = lines[k..j].join("\n");
    let body = joined.trim();
    let body = body.strip_prefix("/**").unwrap_or(body);
    let body = body.strip_suffix("*/").unwrap_or(body);
    let out = body
        .split('\n')
        .enumerate()
        .map(|(n, l)| {
            if n == 0 {
                return l.strip_prefix(' ').unwrap_or(l).trim_end().to_owned();
            }
            let l = l.trim_start();
            match l.strip_prefix('*') {
                Some(r) if !r.starts_with('/') => {
                    r.strip_prefix(' ').unwrap_or(r).trim_end().to_owned()
                }
                _ => l.trim_end().to_owned(),
            }
        })
        .collect();
    tidy(out)
}

// Whether a line declares `def name` or `class name`, with `async` before def allowed.
fn python_declares(t: &str, name: &str) -> bool {
    let t = match t.strip_prefix("async") {
        Some(r) if r.starts_with(char::is_whitespace) => r.trim_start(),
        _ => t,
    };
    let Some(rest) = t
        .strip_prefix("def")
        .or_else(|| t.strip_prefix("class"))
        .filter(|r| r.starts_with(char::is_whitespace))
    else {
        return false;
    };
    rest.trim_start()
        .strip_prefix(name)
        .is_some_and(|r| !r.chars().next().is_some_and(is_word))
}

fn ends_in_colon(line: &str) -> bool {
    line.match_indices(':').any(|(at, _)| {
        let rest = line[at + 1..].trim_start();
        rest.is_empty() || rest.starts_with('#')
    })
}

fn leading_space(line: &str) -> usize {
    line.len() - line.trim_start().len()
}

fn python_doc(lines: &[&str], i: usize) -> Option<String> {
    let mut k = i;
    while k < lines.len() && !ends_in_colon(lines[k]) {
        k += 1;
    }
    let first = lines.get(k + 1)?;
    let mut t = first.trim();
    if t.starts_with(['r', 'R', 'u', 'U'])
        && (t[1..].starts_with("\"\"\"") || t[1..].starts_with("'''"))
    {
        t = &t[1..];
    }
    let delim = if t.starts_with("\"\"\"") {
        "\"\"\""
    } else if t.starts_with("'''") {
        "'''"
    } else {
        return None;
    };
    let indent = leading_space(first);
    let mut got = Vec::new();
    let mut line = t[3..].to_owned();
    let mut n = k + 1;
    loop {
        if let Some(end) = line.find(delim) {
            got.push(line[..end].trim_end().to_owned());
            break;
        }
        got.push(line.trim_end().to_owned());
        if n >= lines.len() {
            break;
        }
        n += 1;
        let next = lines.get(n).copied().unwrap_or("");
        line = next[indent.min(leading_space(next))..].to_owned();
    }
    tidy(got)
}
