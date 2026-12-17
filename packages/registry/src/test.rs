#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{storage::Persistent as _, Address as _, Events as _},
    vec, Event as _,
};

struct Setup<'a> {
    env: Env,
    admin: Address,
    client: RegistryClient<'a>,
    id: Address,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    let admin = Address::generate(&env);
    let id = env.register(Registry, (&admin,));
    let client = RegistryClient::new(&env, &id);
    Setup { env, admin, client, id }
}

// Illustrative values: addresses are generated, numbers made up.
fn key(env: &Env, scenario: Scenario) -> Key {
    Key { pool: Address::generate(env), collateral: Address::generate(env), debt: Address::generate(env), scenario }
}

fn risk(tier: Tier, safe: i128) -> Risk {
    Risk {
        c_factor: 9_000_000,
        sdex_priced: true,
        deployed: Guarded { tier, safe_usd: Bound::Value(safe), binding: Binding::Liquidation, max_safe_liquidity: Some(57_366_0000000) },
        anchored: Guarded { tier: Tier::Ok, safe_usd: Bound::Value(safe), binding: Binding::Liquidation, max_safe_liquidity: None },
        safe_anchored_cap: Cap::Value(4_814_815),
    }
}

fn hash(env: &Env, b: u8) -> BytesN<32> {
    BytesN::from_array(env, &[b; 32])
}

#[test]
fn constructor_sets_the_admin() {
    let s = setup();
    assert_eq!(s.client.admin(), s.admin);
    assert_eq!(s.client.latest(), None);
}

#[test]
fn publish_then_read_a_record() {
    let s = setup();
    s.env.mock_all_auths();
    let k = key(&s.env, Scenario::WhatIf);
    let r = risk(Tier::Critical, 71_211_7782917);
    let p = s.client.publish(&hash(&s.env, 1), &66_041_085, &vec![&s.env, Entry { key: k.clone(), risk: r.clone() }]);
    assert_eq!(p.entries, 1);
    assert_eq!(p.ledger, 66_041_085);

    let rec = s.client.get(&k).unwrap();
    assert_eq!(rec, Record { risk: r, ledger: 66_041_085, snapshot: hash(&s.env, 1) });
    assert_eq!(s.client.get_current(&k), Some(rec));
    assert_eq!(s.client.get(&key(&s.env, Scenario::Actual)), None);
}

#[test]
fn publish_requires_the_admin() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.publish(&hash(&s.env, 1), &1, &vec![&s.env]);
    let auths = s.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, s.admin);
}

#[test]
#[should_panic]
fn publish_without_auth_fails() {
    let s = setup();
    s.client.publish(&hash(&s.env, 1), &1, &vec![&s.env]);
}

#[test]
fn batches_of_one_snapshot_accumulate() {
    let s = setup();
    s.env.mock_all_auths();
    let (a, b) = (key(&s.env, Scenario::Actual), key(&s.env, Scenario::WhatIf));
    s.client.publish(&hash(&s.env, 1), &10, &vec![&s.env, Entry { key: a.clone(), risk: risk(Tier::Ok, 1) }]);
    let p = s.client.publish(&hash(&s.env, 1), &10, &vec![&s.env, Entry { key: b.clone(), risk: risk(Tier::Watch, 2) }]);
    assert_eq!(p.entries, 2);
    assert!(s.client.get_current(&a).is_some() && s.client.get_current(&b).is_some());
}

#[test]
fn an_older_scan_or_a_conflicting_snapshot_is_refused() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.publish(&hash(&s.env, 1), &10, &vec![&s.env]);
    assert_eq!(s.client.try_publish(&hash(&s.env, 2), &9, &vec![&s.env]), Err(Ok(Error::OlderScan)));
    assert_eq!(s.client.try_publish(&hash(&s.env, 2), &10, &vec![&s.env]), Err(Ok(Error::SnapshotMismatch)));
}

#[test]
fn a_record_missing_from_a_newer_scan_is_stale() {
    let s = setup();
    s.env.mock_all_auths();
    let (gone, kept) = (key(&s.env, Scenario::Actual), key(&s.env, Scenario::Actual));
    s.client.publish(&hash(&s.env, 1), &10, &vec![&s.env,
        Entry { key: gone.clone(), risk: risk(Tier::Ok, 1) },
        Entry { key: kept.clone(), risk: risk(Tier::Ok, 1) }]);
    let p = s.client.publish(&hash(&s.env, 2), &11, &vec![&s.env, Entry { key: kept.clone(), risk: risk(Tier::Watch, 5) }]);
    assert_eq!(p.entries, 1);
    assert_eq!(s.client.get(&gone).unwrap().snapshot, hash(&s.env, 1));
    assert_eq!(s.client.get_current(&gone), None);
    assert_eq!(s.client.get_current(&kept).unwrap().risk.deployed.tier, Tier::Watch);
}

#[test]
fn unbounded_and_missing_values_round_trip() {
    let s = setup();
    s.env.mock_all_auths();
    let k = key(&s.env, Scenario::Actual);
    let mut r = risk(Tier::NotApplicable, 0);
    r.deployed.safe_usd = Bound::Unbounded;
    r.deployed.binding = Binding::NotCollateral;
    r.deployed.max_safe_liquidity = None;
    r.safe_anchored_cap = Cap::NotApplicable;
    s.client.publish(&hash(&s.env, 1), &1, &vec![&s.env, Entry { key: k.clone(), risk: r.clone() }]);
    assert_eq!(s.client.get(&k).unwrap().risk, r);
}

#[test]
fn publish_emits_an_event() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.publish(&hash(&s.env, 7), &42, &vec![&s.env, Entry { key: key(&s.env, Scenario::Actual), risk: risk(Tier::Ok, 1) }]);
    assert_eq!(
        s.env.events().all(),
        [Published { snapshot: hash(&s.env, 7), ledger: 42, entries: 1 }.to_xdr(&s.env, &s.id)],
    );
}

#[test]
fn records_are_kept_alive_for_the_maximum_ttl() {
    let s = setup();
    s.env.mock_all_auths();
    let k = key(&s.env, Scenario::Actual);
    s.client.publish(&hash(&s.env, 1), &1, &vec![&s.env, Entry { key: k.clone(), risk: risk(Tier::Ok, 1) }]);
    let (ttl, max) = s.env.as_contract(&s.id, || {
        (s.env.storage().persistent().get_ttl(&risk_key(&s.env, k.clone())), s.env.storage().max_ttl())
    });
    assert_eq!(ttl, max);
}

#[test]
fn set_admin_needs_both_keys_and_hands_over() {
    let s = setup();
    s.env.mock_all_auths();
    let next = Address::generate(&s.env);
    s.client.set_admin(&next);
    assert_eq!(s.env.auths().len(), 2);
    assert_eq!(s.client.admin(), next);
}
