// cyberspace-generator: checks and lists a repository's zspace, the description the zspace-explorer shows.
use clap::{Parser, Subcommand};
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

/// Check and list a zspace: the description of a system that the zspace-explorer shows.
#[derive(Parser)]
#[command(version, about)]
struct Cli {
    #[command(subcommand)]
    command: Cmd,
}

// The subcommands.
#[derive(Subcommand)]
enum Cmd {
    /// Check a zspace: the shape of every document against the standard's schema, and that its references and ids hold together.
    Validate {
        /// A repository root, or the entry document (zspace.json) itself.
        #[arg(default_value = ".")]
        target: PathBuf,
        /// Print a JSON report.
        #[arg(long)]
        json: bool,
    },
    /// Make a bundle: zspaces collected into one folder with a manifest, bundle.json, to serve from anywhere; the zspace-explorer opens it with ?bundle=<its URL>.
    Bundle {
        /// The zspaces, each ID=TARGET: an id for the bundle's addresses, and a repository root or an entry document (zspace.json).
        #[arg(required = true, value_name = "ID=TARGET")]
        zspaces: Vec<String>,
        /// The folder to make the bundle in.
        #[arg(long, default_value = "bundle")]
        out: PathBuf,
        /// The bundle's name.
        #[arg(long)]
        name: Option<String>,
        /// The id of the zspace opened first, the hub. The first one given by default.
        #[arg(long)]
        default: Option<String>,
        /// Where a zspace comes from, ID=URL: a repository or site its source links point to. Repeat for each.
        #[arg(long = "source", value_name = "ID=URL")]
        sources: Vec<String>,
    },
    /// List each area's documents by kind, and the areas that have no `area` document.
    Scan {
        /// A repository root, or the entry document (zspace.json) itself.
        #[arg(default_value = ".")]
        target: PathBuf,
        /// Print JSON.
        #[arg(long)]
        json: bool,
    },
    /// List the documents that cite files changed since a git revision and were not themselves changed.
    Stale {
        /// The git revision to compare the working tree with.
        #[arg(default_value = "origin/main")]
        base: String,
        /// Repository root.
        #[arg(long, default_value = ".")]
        root: PathBuf,
        /// Print JSON.
        #[arg(long)]
        json: bool,
    },
}

// Runs the chosen subcommand and turns its outcome into an exit code.
fn main() -> ExitCode {
    let result = match Cli::parse().command {
        Cmd::Validate { target, json } => validate(&target, json),
        Cmd::Bundle {
            zspaces,
            out,
            name,
            default,
            sources,
        } => bundle(
            &zspaces,
            &out,
            name.as_deref(),
            default.as_deref(),
            &sources,
        ),
        Cmd::Scan { target, json } => scan(&target, json),
        Cmd::Stale { base, root, json } => stale(&root, &base, json),
    };
    match result {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::FAILURE,
        Err(e) => {
            eprintln!("cyberspace-generator: {e}");
            ExitCode::from(2)
        }
    }
}

// Checks the zspace; true when nothing is wrong.
fn validate(target: &Path, as_json: bool) -> Result<bool, String> {
    // A bundle's manifest is checked as a bundle, with every zspace in it.
    let report = if target
        .file_name()
        .is_some_and(|n| n == zspace::bundle::MANIFEST)
    {
        zspace::bundle::validate_bundle(target)?
    } else {
        zspace::validate(target)?
    };
    let ok = report.problems.is_empty();
    if as_json {
        println!("{}", json!({ "ok": ok, "zspace": report }));
    } else {
        for problem in &report.problems {
            println!("{problem}");
        }
        println!(
            "{} documents, {} problems",
            report.documents,
            report.problems.len()
        );
    }
    Ok(ok)
}

// Makes a bundle, then checks it; true when it is valid.
fn bundle(
    zspaces: &[String],
    out: &Path,
    name: Option<&str>,
    default: Option<&str>,
    sources: &[String],
) -> Result<bool, String> {
    let pair = |text: &str, what: &str| {
        text.split_once('=')
            .filter(|(a, b)| !a.is_empty() && !b.is_empty())
            .map(|(a, b)| (a.to_owned(), b.to_owned()))
            .ok_or_else(|| format!("{text:?}: expected {what}"))
    };
    let mut specs = Vec::new();
    for text in zspaces {
        let (id, target) = pair(text, "ID=TARGET")?;
        specs.push(zspace::bundle::Spec {
            id,
            target: PathBuf::from(target),
            source: None,
        });
    }
    for text in sources {
        let (id, url) = pair(text, "ID=URL")?;
        specs
            .iter_mut()
            .find(|s| s.id == id)
            .ok_or_else(|| format!("--source {id}: no such zspace"))?
            .source = Some(url);
    }
    let manifest = zspace::bundle::build(out, &specs, name, default, &today())?;
    let report = zspace::bundle::validate_bundle(&out.join(zspace::bundle::MANIFEST))?;
    for problem in &report.problems {
        println!("{problem}");
    }
    println!(
        "{}: {} zspaces, {} documents, {} problems",
        out.join(zspace::bundle::MANIFEST).display(),
        manifest["zspaces"].as_array().map_or(0, Vec::len),
        report.documents,
        report.problems.len()
    );
    Ok(report.problems.is_empty())
}

// Today's date in UTC as YYYY-MM-DD, or that of SOURCE_DATE_EPOCH for a build that can be repeated.
fn today() -> String {
    let secs = std::env::var("SOURCE_DATE_EPOCH")
        .ok()
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or_else(|| {
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_secs() as i64)
        });
    // Days since 1970-01-01 to a civil date.
    let z = secs.div_euclid(86_400) + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

// Lists each area's documents by kind; false when an area has documents but no `area` document.
fn scan(target: &Path, as_json: bool) -> Result<bool, String> {
    let space = zspace::load(target)?;
    let mut areas: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for document in &space.documents {
        areas
            .entry(document.area().to_owned())
            .or_default()
            .insert(document.kind().to_owned());
    }
    let missing: Vec<&String> = areas
        .iter()
        .filter(|(_, kinds)| !kinds.contains("area"))
        .map(|(area, _)| area)
        .collect();
    if as_json {
        println!(
            "{}",
            json!({ "areas": areas, "missingAreaDocument": missing })
        );
    } else {
        for (area, kinds) in &areas {
            println!(
                "{area}: {}",
                kinds.iter().cloned().collect::<Vec<_>>().join(", ")
            );
        }
        for area in &missing {
            println!("{area}: no area document");
        }
        println!(
            "{} areas, {} without an area document",
            areas.len(),
            missing.len()
        );
    }
    Ok(missing.is_empty())
}

// Lists stale documents; false when any are found.
fn stale(root: &Path, base: &str, as_json: bool) -> Result<bool, String> {
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let git = |args: &[&str]| {
        Command::new("git")
            .arg("-C")
            .arg(&root)
            .args(args)
            .output()
            .map_err(|e| format!("git: {e}"))
    };
    let diff = git(&["diff", "--name-only", base, "--"])?;
    if !diff.status.success() {
        return Err(String::from_utf8_lossy(&diff.stderr).trim().to_owned());
    }
    let prefix = git(&["rev-parse", "--show-prefix"])
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
        .unwrap_or_default();
    let changed: BTreeSet<String> = String::from_utf8_lossy(&diff.stdout)
        .lines()
        .filter_map(|l| l.strip_prefix(prefix.as_str()))
        .map(str::to_owned)
        .collect();
    let space = zspace::load(&root)?;
    let relative = |path: &Path| {
        path.canonicalize()
            .ok()
            .and_then(|p| {
                p.strip_prefix(&root)
                    .ok()
                    .map(|r| r.to_string_lossy().into_owned())
            })
            .unwrap_or_default()
    };
    // A document held in the entry document changes with it.
    let entry = relative(&space.entry_path);
    let mut found: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for document in &space.documents {
        let place = document
            .file
            .as_deref()
            .map(relative)
            .unwrap_or_else(|| entry.clone());
        if changed.contains(&place) {
            continue;
        }
        let mut refs = BTreeSet::new();
        zspace::cited(&document.value, &mut refs);
        let hits: Vec<String> = refs.into_iter().filter(|r| changed.contains(r)).collect();
        if !hits.is_empty() {
            found.insert(format!("{}#{}", document.area(), document.id()), hits);
        }
    }
    if as_json {
        println!("{}", json!({ "base": base, "stale": found }));
    } else {
        for (document, hits) in &found {
            println!("{document}: cites changed {}", hits.join(", "));
        }
        println!("{} documents may be stale since {base}", found.len());
    }
    Ok(found.is_empty())
}
