// SPDX-License-Identifier: Apache-2.0
//! Explicit, event-driven profile for four-seat managed matches. Reserve a
//! whole table on admission so later seat joins do not compete for room quota.
use anyhow::{Result, ensure};
use serde_json::{Value, json};

const TABLE_MIB: usize = 4;
const SEATS: usize = 4;
const OVERLAP: usize = 64;
const MAX_TABLES: usize = 256;

#[derive(Clone, Copy)]
pub struct TurnTables {
    requested: usize,
    budget: usize,
    pub rooms: usize,
}

impl TurnTables {
    pub fn configure(requested: Option<usize>, memory: Option<usize>) -> Result<Option<Self>> {
        let Some(requested) = requested else {
            ensure!(memory.is_none(), "--turn-memory-mib requires --turn-tables");
            return Ok(None);
        };
        ensure!(
            (1..=MAX_TABLES).contains(&requested),
            "Invalid --turn-tables count (1..={MAX_TABLES})"
        );
        let budget = memory.unwrap_or(requested * TABLE_MIB);
        ensure!(
            (TABLE_MIB..=MAX_TABLES * TABLE_MIB).contains(&budget),
            "Invalid --turn-memory-mib reservation"
        );
        Ok(Some(Self {
            requested,
            budget,
            rooms: requested.min(budget / TABLE_MIB),
        }))
    }

    pub fn sockets(self) -> usize {
        SEATS * self.rooms + OVERLAP
    }

    // Planning credits, not a claim that RSS or the interpreter heap is bounded by this value.
    pub fn usage(self, active: usize) -> Value {
        json!({"requested": self.requested, "seatsPerTable": SEATS, "overlapSlots": OVERLAP,
            "budgetMiB": self.budget, "perTableMiB": TABLE_MIB, "reservedMiB": active * TABLE_MIB,
            "remainingMiB": self.budget.saturating_sub(active * TABLE_MIB), "eventDriven": true})
    }
}

#[test]
fn reservations_reduce_admission_without_changing_legacy_limits() -> Result<()> {
    assert!(TurnTables::configure(None, None)?.is_none());
    assert!(TurnTables::configure(None, Some(32)).is_err());
    assert!(TurnTables::configure(Some(usize::MAX), None).is_err());
    assert!(TurnTables::configure(Some(1), Some(3)).is_err());
    let plan = TurnTables::configure(Some(256), Some(35))?.unwrap();
    assert_eq!((plan.rooms, plan.sockets()), (8, 96));
    assert_eq!(plan.usage(8)["remainingMiB"], 3);
    Ok(())
}
