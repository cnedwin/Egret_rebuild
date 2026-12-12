// SPDX-License-Identifier: Apache-2.0
mod cluster;
mod gateway;
mod model;
mod project;
mod replay;
mod room;
mod runtime;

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
    #[arg(long)]
    game: Option<String>,
    #[arg(long, default_value_t = 42)]
    seed: u32,
}
impl Game {
    fn settings(&self, root: &Path, rules: &Rules) -> Result<Settings> {
        let manifest: Value = serde_json::from_slice(&project::read(root, "game.json")?)?;
        ensure!(
            manifest["version"] == 1
                && matches!(manifest["game"].as_str(), Some("buzzer" | "dribble"))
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
    /// Copy an editable project, including the browser runtime and rule tests.
    New {
        directory: PathBuf,
        #[arg(long, conflicts_with = "description")]
        template: Option<String>,
        #[arg(long)]
        description: Option<String>,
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
    /// Simulate matches using only the players' views.
    Test {
        #[command(flatten)]
        options: Game,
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
        #[arg(long)]
        room_id: String,
        #[arg(long)]
        output: PathBuf,
    },
}
#[tokio::main]
async fn main() -> Result<()> {
    let cli = Cli::parse();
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
    let result = match cli.command {
        Command::New {
            directory,
            template,
            description,
        } => project::create(&root, &rules, &directory, template, description).await?,
        Command::Build { output } => project::build(&root, &rules, &output).await?,
        Command::Dev(args) => return gateway::serve(&root, rules, args, true).await,
        Command::Serve(args) => return gateway::serve(&root, rules, args, false).await,
        Command::Test {
            options,
            games,
            record,
        } => {
            replay::simulate(
                &rules,
                &options.settings(&root, &rules)?,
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
            room_id,
            output,
        } => {
            ensure!(room::valid_id(&room_id), "Invalid room ID");
            let settings = options.settings(&root, &rules)?;
            let db =
                cluster::Cluster::connect(&std::env::var("EGS_DATABASE_URL")?, "export").await?;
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
