//! MAPTLE risk registry (MAPTLE.md §10, "target").
//!
//! Stores, for each (pool, collateral, debt, scenario) of a MAPTLE scan, the tier and safe
//! listing size under the oracle guard the pool really has and under an anchored guard,
//! so pools, curators, wallets and other contracts can read them on chain.
//!
//! Every record carries the mainnet ledger the scan read and the sha256 of the snapshot
//! file it came from: the same hash as the memo of the scan's testnet attestation, so a
//! record can be traced to the published JSON. A record is current when its snapshot
//! equals `latest().snapshot`; records of reserves missing from a later scan stay readable
//! but are then stale.
//!
//! Only the admin writes. The contract has no upgrade function: its code cannot change.
//!
//! Units: USD amounts and fractions are i128 with 7 decimals (Stellar's convention).

#![no_std]

use soroban_sdk::{contract, contracterror, contractevent, contractimpl, contracttype, xdr::ToXdr, Address, BytesN, Env, Vec};

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Scenario {
    /// The pool's configuration as read on chain.
    Actual,
    /// Hypothetical: the collateral listed at the `c_factor` given (MAPTLE.md §3).
    WhatIf,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Tier {
    NotApplicable,
    Ok,
    Watch,
    High,
    Critical,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Binding {
    /// Manipulating the oracle bounds the safe size.
    Manipulation,
    /// Bids to sell seized collateral into bound it.
    Liquidation,
    /// c·l = 0: deposits back no borrowing.
    NotCollateral,
}

/// A quantity that may have no finite limit. Value has 7 decimals.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Bound {
    Unbounded,
    Value(i128),
}

/// The safe anchored deviation cap. Value has 7 decimals (0.10 = 1_000_000).
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Cap {
    /// The scan computed no cap for this row.
    NotApplicable,
    /// No cap is needed: extraction can't pay at any deviation.
    Unbounded,
    Value(i128),
}

/// Result under one reading of the oracle guard.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Guarded {
    pub tier: Tier,
    /// Most collateral, in USD, the pool can accept.
    pub safe_usd: Bound,
    pub binding: Binding,
    /// Pool liquidity above which manipulation pays, in USD; None when not applicable.
    pub max_safe_liquidity: Option<i128>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Key {
    pub pool: Address,
    /// Stellar Asset Contract of the collateral.
    pub collateral: Address,
    /// Stellar Asset Contract of the borrowed asset.
    pub debt: Address,
    pub scenario: Scenario,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Risk {
    /// Collateral factor used, 7 decimals (Blend's own scale).
    pub c_factor: i128,
    /// Whether the pool's oracle prices this collateral from SDEX trades.
    pub sdex_priced: bool,
    /// The guard deployed wrappers have: the latest price compared with the previous one.
    pub deployed: Guarded,
    /// Hypothetical: a guard anchored to an independent price (the fix).
    pub anchored: Guarded,
    /// Largest anchored deviation cap under which extraction can't pay, 7 decimals.
    pub safe_anchored_cap: Cap,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Entry {
    pub key: Key,
    pub risk: Risk,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    pub risk: Risk,
    /// Mainnet ledger the scan read.
    pub ledger: u32,
    /// sha256 of the snapshot file (= memo of its testnet attestation).
    pub snapshot: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Publication {
    pub snapshot: BytesN<32>,
    pub ledger: u32,
    /// Records written for this snapshot so far (a large scan is published in batches).
    pub entries: u32,
    /// Close time of the ledger that wrote the last batch.
    pub published_at: u64,
}

#[contracttype]
enum DataKey {
    Admin,
    Latest,
    /// sha256 of the Key's XDR: a Key of three addresses (288 bytes) exceeds the
    /// network's 250-byte limit on storage keys.
    Risk(BytesN<32>),
}

fn risk_key(env: &Env, key: Key) -> DataKey {
    DataKey::Risk(env.crypto().sha256(&key.to_xdr(env)).to_bytes())
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// The scan read an older mainnet ledger than the latest publication.
    OlderScan = 1,
    /// Same mainnet ledger as the latest publication, but a different snapshot.
    SnapshotMismatch = 2,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Published {
    #[topic]
    pub snapshot: BytesN<32>,
    pub ledger: u32,
    pub entries: u32,
}

#[contract]
pub struct Registry;

fn keep_alive(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage().instance().extend_ttl(max / 2, max);
}

#[contractimpl]
impl Registry {
    pub fn __constructor(env: &Env, admin: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        keep_alive(env);
    }

    pub fn admin(env: &Env) -> Address {
        env.storage().instance().get(&DataKey::Admin).unwrap()
    }

    /// Hands the registry to a new admin. Both keys must sign.
    pub fn set_admin(env: &Env, new_admin: Address) {
        Self::admin(env).require_auth();
        new_admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
        keep_alive(env);
    }

    /// Writes one batch of a scan. Batches of the same snapshot may follow one another;
    /// a scan of an older mainnet ledger is refused.
    pub fn publish(env: &Env, snapshot: BytesN<32>, ledger: u32, entries: Vec<Entry>) -> Result<Publication, Error> {
        Self::admin(env).require_auth();

        let latest: Option<Publication> = env.storage().instance().get(&DataKey::Latest);
        let already = match &latest {
            Some(p) if ledger < p.ledger => return Err(Error::OlderScan),
            Some(p) if ledger == p.ledger && snapshot != p.snapshot => return Err(Error::SnapshotMismatch),
            Some(p) if snapshot == p.snapshot => p.entries,
            _ => 0,
        };

        let max = env.storage().max_ttl();
        for e in entries.iter() {
            let key = risk_key(env, e.key);
            let rec = Record { risk: e.risk, ledger, snapshot: snapshot.clone() };
            env.storage().persistent().set(&key, &rec);
            env.storage().persistent().extend_ttl(&key, max / 2, max);
        }

        let p = Publication {
            snapshot: snapshot.clone(),
            ledger,
            entries: already + entries.len(),
            published_at: env.ledger().timestamp(),
        };
        env.storage().instance().set(&DataKey::Latest, &p);
        keep_alive(env);
        Published { snapshot, ledger, entries: entries.len() }.publish(env);
        Ok(p)
    }

    pub fn latest(env: &Env) -> Option<Publication> {
        env.storage().instance().get(&DataKey::Latest)
    }

    /// The last record written for this key, current or stale.
    pub fn get(env: &Env, key: Key) -> Option<Record> {
        env.storage().persistent().get(&risk_key(env, key))
    }

    /// The record only if it belongs to the latest publication.
    pub fn get_current(env: &Env, key: Key) -> Option<Record> {
        let latest = Self::latest(env)?;
        Self::get(env, key).filter(|r| r.snapshot == latest.snapshot)
    }
}

#[cfg(test)]
mod test;
