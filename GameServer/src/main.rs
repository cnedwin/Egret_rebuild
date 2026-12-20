// SPDX-License-Identifier: Apache-2.0
mod agent;
mod cluster;
mod games;
mod gateway;
mod layout;
mod model;
mod project;
mod quest;
mod replay;
mod room;
mod runtime;
mod seats;
mod services;
mod timings;
mod wire;

use anyhow::{Result, ensure};
use clap::{Args, Parser, Subcommand};
use runtime::*;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

#[derive(Parser)]
#[command(version, about = "Egret Game Server")]
struct Cli {
    /// Root of a local EGS project, including its private rules.
    #[arg(long, global = true)]
    project: Option<PathBuf>,
    #[command(subcommand)]
    command: Command,
}
#[derive(Args)]
struct Game {
    /// Play another registered game with its default rules.
    #[arg(long, value_parser = clap::builder::PossibleValuesParser::new(games::names()))]
    game: Option<String>,
    #[arg(long, default_value_t = 42)]
    seed: u32,
}
impl Game {
    fn settings(&self, root: &Path, rules: &Rules) -> Result<Settings> {
        self.settings_bytes(&project::read(root, "game.json")?, rules)
    }

    fn settings_bytes(&self, bytes: &[u8], rules: &Rules) -> Result<Settings> {
        let manifest: Value = serde_json::from_slice(bytes)?;
        ensure!(
            manifest["version"] == 1
                && manifest["game"].as_str().and_then(games::find).is_some()
                && manifest["config"].is_object(),
            "Expected EGS project version 1 with game and config"
        );
        let game = self
            .game
            .as_deref()
            .unwrap_or_else(|| manifest["game"].as_str().unwrap());
        let config = if game == manifest["game"] {
            manifest["config"].clone()
        } else {
            json!({})
        };
        Settings::new(game, self.seed, config, rules)
    }
}
#[derive(Subcommand)]
enum Command {
    /// Run one persistent-in-memory multiplayer map on a loopback port.
    World(gateway::world::Options),
    /// Run an isolated chat server with its own connections and budgets.
    Chat(gateway::world::ChatOptions),
    /// Report local model readiness without opening a project. Only --probe contacts a provider.
    Capabilities {
        #[arg(long, value_parser=clap::builder::PossibleValuesParser::new(games::names()))]
        template: Option<String>,
        /// Send one fixed, possibly billable request. No project data is sent.
        #[arg(long, value_parser=["author","bot"])]
        probe: Option<String>,
    },
    /// Print the portable project and API context for tools.
    Inspect,
    /// Simulate a proposed configuration change without touching the project.
    Plan {
        #[arg(long)]
        patch: String,
    },
    /// Apply a validated change to a new copy of the project.
    Fork {
        #[arg(long)]
        patch: String,
        #[arg(long)]
        source_id: String,
        #[arg(long)]
        output: PathBuf,
    },
    /// Copy an editable project, including the browser runtime and rule tests.
    #[command(
        after_help = "Examples\n  egs new relay --template firefly\n  egs new night --description \"Firefly, 11 lights, 3 per turn, no repeats\""
    )]
    New {
        directory: PathBuf,
        #[command(flatten)]
        room: layout::Options,
        /// Start from a registered template. Defaults to buzzer.
        #[arg(long, conflicts_with = "description", value_parser = clap::builder::PossibleValuesParser::new(games::names()))]
        template: Option<String>,
        /// Select a template with a short description, such as "firefly".
        #[arg(long)]
        description: Option<String>,
        /// Generate a turn-based game from a JSON scene graph, offline.
        #[arg(long, conflicts_with_all=["description","template","brief"])]
        design: Option<String>,
        /// Ask the configured author model for a validated scene graph.
        #[arg(long, conflicts_with_all=["description","template"])]
        brief: Option<String>,
    },
    /// Validate a project and emit a new deployment package.
    Build {
        #[arg(long, default_value = "dist")]
        output: PathBuf,
    },
    /// Open a loopback game and print private play links.
    Dev(gateway::Listen),
    /// Serve a configured game. Issue tickets through the admin endpoint.
    Serve(gateway::Listen),
    /// Start a loopback router and a bounded group of local game processes.
    Fleet(gateway::fleet::Options),
    /// Read current room and connection headroom from a local fleet.
    Capacity(gateway::fleet::Target),
    /// Set a local fleet's desired size. Occupied nodes drain first.
    Scale(gateway::fleet::Scale),
    /// Simulate matches using only the players' views.
    Test {
        #[command(flatten)]
        options: Game,
        #[command(flatten)]
        room: layout::Options,
        #[arg(long, default_value_t = 1)]
        games: u32,
        #[arg(long)]
        record: Option<PathBuf>,
    },
    /// Check a private recording in a fresh rules process.
    Replay {
        file: PathBuf,
        #[arg(long)]
        compare: bool,
    },
    /// Export committed inputs and seat hashes from the configured database.
    ExportReplay {
        #[command(flatten)]
        options: Game,
        #[command(flatten)]
        room: layout::Options,
        #[arg(long)]
        room_id: String,
        #[arg(long)]
        output: PathBuf,
    },
}
fn parse_patch(text: &str) -> Result<Value> {
    ensure!(text.len() <= 1024, "Patch exceeds 1024 bytes");
    struct Fields;
    impl<'de> serde::de::Visitor<'de> for Fields {
        type Value = Value;
        fn expecting(&self, fmt: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            fmt.write_str("an object with unique field names")
        }
        fn visit_map<M: serde::de::MapAccess<'de>>(self, mut map: M) -> Result<Value, M::Error> {
            let mut result = serde_json::Map::new();
            while let Some((key, value)) = map.next_entry::<String, Value>()? {
                if result.insert(key, value).is_some() {
                    return Err(serde::de::Error::custom("Repeated patch field"));
                }
            }
            Ok(Value::Object(result))
        }
    }
    let mut json = serde_json::Deserializer::from_str(text);
    let patch = serde::Deserializer::deserialize_map(&mut json, Fields)?;
    json.end()?;
    Ok(patch)
}

#[tokio::main]
async fn main() -> Result<()> {
    let cli = Cli::parse();
    match &cli.command {
        Command::Chat(opts) => return gateway::world::run_chat(opts).await,
        Command::World(opts) => return gateway::world::run(opts).await,
        Command::Capabilities { template, probe } => {
            let report = model::capabilities(template.as_deref(), probe.as_deref()).await;
            println!("{report}");
            return Ok(());
        }
        Command::Capacity(target) => return target.call(None).await,
        Command::Scale(scale) => return scale.target.call(Some(scale.nodes)).await,
        _ => {}
    }
    let root = cli
        .project
        .unwrap_or_else(|| {
            if Path::new("GameServer/game.json").is_file() && !Path::new("game.json").is_file() {
                PathBuf::from("GameServer")
            } else {
                PathBuf::from(".")
            }
        })
        .canonicalize()?;
    let rules = Rules::load(&root)?;
    project::verify(&root, &rules)?;
    let selected = || {
        Game {
            game: None,
            seed: 42,
        }
        .settings(&root, &rules)
    };
    let result = match cli.command {
        Command::Inspect => agent::inspect(&root, &rules, &selected()?)?,
        Command::Plan { patch } => {
            agent::plan(&root, &rules, &selected()?, parse_patch(&patch)?).await?
        }
        Command::Fork {
            patch,
            source_id,
            output,
        } => {
            let settings = selected()?;
            ensure!(source_id == settings.id(), "Project changed since the plan");
            ensure!(
                !root.join("manifest.json").exists(),
                "Cannot fork a deployment package"
            );
            let mut proposal = agent::plan(&root, &rules, &settings, parse_patch(&patch)?).await?;
            project::fork(&root, &rules, &output, &proposal["after"])?;
            proposal["writes"] = json!(["game.json"]);
            proposal
        }
        Command::New {
            directory,
            template,
            description,
            design,
            brief,
            room,
        } => {
            ensure!(
                !root.join("manifest.json").exists(),
                "Use an editable project or the source kit to create a game"
            );
            let source = if let Some(data) = design {
                quest::parse(&data)?
            } else if let Some(prompt) = brief {
                let mut config = json!({"playerCount":2});
                room.apply(&mut config);
                let layout = layout::Layout::parse("quest", &config)?.unwrap_or(layout::LEGACY);
                model::compose(&prompt, layout.player_count).await?
            } else if let Some(text) = description {
                model::generate(&text).await?
            } else {
                model::preset(template.as_deref().unwrap_or("buzzer"))?
            };
            project::create(&root, &rules, &directory, source, room).await?
        }
        Command::Build { output } => project::build(&root, &rules, &output).await?,
        Command::Chat(_)
        | Command::World(_)
        | Command::Capabilities { .. }
        | Command::Capacity(_)
        | Command::Scale(_) => unreachable!(),
        Command::Fleet(options) => {
            drop(rules);
            return gateway::fleet::run(root, options).await;
        }
        Command::Dev(args) => return gateway::serve(&root, rules, args, true).await,
        Command::Serve(args) => return gateway::serve(&root, rules, args, false).await,
        Command::Test {
            options,
            room,
            games,
            record,
        } => {
            replay::simulate(
                &rules,
                &room.configure(options.settings(&root, &rules)?)?,
                games,
                record.as_deref(),
            )
            .await?
        }
        Command::Replay { file, compare } => {
            let comparison = compare
                .then(|| {
                    Game {
                        game: None,
                        seed: 0,
                    }
                    .settings(&root, &rules)
                })
                .transpose()?;
            replay::replay(&file, &rules, comparison).await?
        }
        Command::ExportReplay {
            options,
            room,
            room_id,
            output,
        } => {
            ensure!(room::valid_id(&room_id), "Invalid room ID");
            let settings = room.configure(options.settings(&root, &rules)?)?;
            let db =
                cluster::Cluster::connect(&std::env::var("EGS_DATABASE_URL")?, "export").await?;
            let settings = match db.layout(&room_id, None).await? {
                Some(layout) => settings.with_layout(layout)?,
                None => settings,
            };
            db.check_build(&room_id, &settings.id()).await?;
            let records = db.history(&room_id).await?;
            ensure!(!records.is_empty(), "No committed records");
            let mut trace = replay::Trace::create(&output, &settings)?;
            for value in records {
                trace.push(&serde_json::from_value(value)?)?;
            }
            drop(trace);
            replay::replay(&output, &rules, None).await?
        }
    };
    println!("{result}");
    Ok(())
}
