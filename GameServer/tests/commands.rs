// SPDX-License-Identifier: Apache-2.0
use std::process::Command;

#[test]
fn recorded_game_replays_and_rejects_corruption() {
    let output = tempfile::tempdir().unwrap();
    let path = output.path().join("quiz.egs");
    let cli = || Command::new(env!("CARGO_BIN_EXE_egs"));
    let result = cli()
        .args(["test", "--seed", "42", "--record"])
        .arg(&path)
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let run = || cli().arg("replay").arg(&path).output().unwrap();
    let replay = run();
    assert!(
        replay.status.success(),
        "{}",
        String::from_utf8_lossy(&replay.stderr)
    );
    let summary: serde_json::Value = serde_json::from_slice(&replay.stdout).unwrap();
    assert_eq!(summary["winner"], "p1");
    assert!(summary["steps"].as_u64().unwrap() >= 12);
    let bytes = std::fs::read_to_string(&path).unwrap();
    let mut rows: Vec<serde_json::Value> = bytes
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    rows[2]["hash"] = "tampered".into();
    std::fs::write(
        &path,
        rows.iter().map(|r| format!("{r}\n")).collect::<String>(),
    )
    .unwrap();
    let failed = run();
    assert!(!failed.status.success());
    assert!(String::from_utf8_lossy(&failed.stderr).contains("sequence 2"));
}
