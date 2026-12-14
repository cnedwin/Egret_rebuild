// SPDX-License-Identifier: Apache-2.0
use super::*;

#[test]
fn transaction_ids_are_canonical() {
    for bad in [
        "",
        "0",
        "003",
        "-1",
        "42/3",
        "12?a=1",
        "18446744073709551616",
    ] {
        assert!(!transaction_id(bad));
    }
    assert!(transaction_id("20000000123456"));
}

use base64::{
    Engine,
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD as URL},
};
use ring::{
    rand::SystemRandom,
    signature::{
        ECDSA_P256_SHA256_FIXED, ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair, KeyPair,
        UnparsedPublicKey,
    },
};

fn config() -> Config {
    serde_json::from_value(json!({
        "issuerID":"01234567-89ab-cdef-0123-456789abcdef","keyID":"ABCDEFGHIJ",
        "bundleID":"com.example.game","environment":"Sandbox",
        "rootCertificateFile":"unused.cer","privateKeyFile":"unused.p8",
        "products":{"coins":"Consumable","unlock":"Non-Consumable","gold":"Auto-Renewable Subscription"}
    })).unwrap()
}

fn order(token: &str, txn: &str, product: &str, now: i64) -> Value {
    json!({"transactionId":txn,"originalTransactionId":txn,"productId":product,
        "environment":"Sandbox","appAccountToken":token,"bundleId":"com.example.game",
        "type":config().products[product],"inAppOwnershipType":"PURCHASED",
        "quantity":1,"purchaseDate":now-1000,"signedDate":now})
}

#[test]
fn merchant_tokens_are_short_lived_and_bound_to_one_api_and_app() {
    let mut cfg = config();
    cfg.validate().unwrap();
    let key = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &SystemRandom::new())
        .unwrap();
    let pem = format!(
        "-----BEGIN PRIVATE KEY-----\n{}\n-----END PRIVATE KEY-----",
        STANDARD.encode(key.as_ref())
    );
    let signer = crypto::key(pem.as_bytes()).unwrap();
    let jwt = crypto::jwt(&cfg, &signer, 1200).unwrap();
    let (body, signature) = jwt.rsplit_once('.').unwrap();
    let verify = UnparsedPublicKey::new(&ECDSA_P256_SHA256_FIXED, signer.public_key());
    let signature = URL.decode(signature).unwrap();
    verify.verify(body.as_bytes(), &signature).unwrap();
    assert!(verify.verify(b"altered", &signature).is_err());
    let (header, payload) = body.split_once('.').unwrap();
    let decode = |data: &str| serde_json::from_slice::<Value>(&URL.decode(data).unwrap()).unwrap();
    assert_eq!(
        decode(header),
        json!({"alg":"ES256","typ":"JWT","kid":cfg.key_id})
    );
    assert_eq!(
        decode(payload),
        json!({"iat":1200,"exp":1500,"bid":cfg.bundle_id,"iss":cfg.issuer_id,"aud":"appstoreconnect-v1"})
    );
    assert!(cfg.endpoint("1/2").is_none());
    assert_eq!(
        cfg.endpoint("14").unwrap(),
        "https://api.storekit-sandbox.apple.com/inApps/v1/transactions/14"
    );
    cfg.environment = "Production".into();
    assert_eq!(
        cfg.endpoint("14").unwrap(),
        "https://api.storekit.apple.com/inApps/v1/transactions/14"
    );
    cfg.environment = "Xcode".into();
    assert!(cfg.validate().is_err() && cfg.endpoint("14").is_none());
}

#[test]
fn signed_records_still_need_matching_account_store_and_catalog() {
    let cfg = config();
    let lookup: Lookup =
        parse(br#"{"transactionID":"15","productID":"coins","jws":"opaque"}"#).unwrap();
    let token = "1C23FE45-6789-4321-8901-0123456789AB";
    let accepts = |v: Value| {
        serde_json::from_value::<Purchase>(v)
            .is_ok_and(|p| p.matches(&cfg, &lookup, &token.to_lowercase()))
    };
    let record = order(token, "15", "coins", 2000);
    assert!(accepts(record.clone()));
    for (key, value) in [
        ("appAccountToken", json!("other")),
        ("environment", json!("Production")),
        ("transactionId", json!("16")),
        ("originalTransactionId", json!("14")),
        ("productId", json!("unlock")),
        ("bundleId", json!("com.example.other")),
        ("type", json!("Non-Consumable")),
        ("quantity", json!(0)),
        ("quantity", json!(11)),
        ("expiresDate", json!(9000)),
        ("inAppOwnershipType", json!("FAMILY_SHARED")),
        ("purchaseDate", json!(3000)),
    ] {
        let mut wrong = record.clone();
        wrong[key] = value;
        assert!(!accepts(wrong), "{key}");
    }
    assert!(
        parse::<Lookup>(br#"{"transactionID":"15","productID":"coins","playerID":"other"}"#)
            .is_err()
    );
    assert!(parse::<Lookup>(br#"{"transactionID":"15","productID":"coins","jws":null}"#).is_err());
}

// Build a temporary, private test CA using the local OpenSSL CLI. No signing
// key or certificate fixture is distributed. Never trust this root at startup.
#[cfg(unix)]
#[test]
fn verify_apple_style_chain_and_raw_es256_signature() {
    use std::{fs, process::Command};
    let folder = tempfile::tempdir().unwrap();
    let dir = folder.path();
    let openssl = |options: String| {
        let out = Command::new("openssl")
            .current_dir(dir)
            .args(options.split_whitespace())
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
    };
    fs::write(dir.join("extensions"),"[root]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n\
        [intermediate]\nbasicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\n\
        1.2.840.113635.100.6.2.1=DER:05:00\n\
        [leaf]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n\
        1.2.840.113635.100.6.11.1=DER:05:00\n\
        [other]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n\
        1.2.3.4=DER:06:0A:2a:86:48:86:f7:63:64:06:0b:01\n").unwrap();
    for (role, issuer) in [
        ("root", ""),
        ("intermediate", "root"),
        ("leaf", "intermediate"),
        ("other", "intermediate"),
    ] {
        openssl(format!(
            "ecparam -name prime256v1 -genkey -noout -out {role}.key"
        ));
        openssl(format!(
            "req -new -key {role}.key -subj /CN={role} -out {role}.csr"
        ));
        let sign = if issuer.is_empty() {
            format!("-signkey {role}.key")
        } else {
            format!("-CA {issuer}.pem -CAkey {issuer}.key")
        };
        openssl(format!(
            "x509 -req -in {role}.csr -set_serial 42 -days 2 -sha256 -extfile extensions -extensions {role} {sign} -out {role}.pem"
        ));
        openssl(format!("x509 -in {role}.pem -outform DER -out {role}.der"));
    }
    let cert = |role: &str| fs::read(dir.join(format!("{role}.der"))).unwrap();
    let root = cert("root");
    assert!(crypto::check_root(&root).is_err());
    let now = seconds().unwrap() as i64 * 1000;
    let transaction = order("user", "15", "coins", now);
    let sign = |leaf: &str, alg: &str| {
        openssl(format!(
            "pkcs8 -topk8 -nocrypt -in {leaf}.key -out signer.p8"
        ));
        let key = crypto::key(&fs::read(dir.join("signer.p8")).unwrap()).unwrap();
        let chain = [leaf, "intermediate", "root"].map(|r| STANDARD.encode(cert(r)));
        let header = json!({"alg":alg,"x5c":chain});
        let input = format!(
            "{}.{}",
            URL.encode(header.to_string()),
            URL.encode(transaction.to_string())
        );
        let signature = key.sign(&SystemRandom::new(), input.as_bytes()).unwrap();
        format!("{input}.{}", URL.encode(signature.as_ref()))
    };
    let jws = sign("leaf", "ES256");
    assert!(crypto::verify(&jws, &root, now, true).is_some());
    assert!(crypto::verify(&jws, &root, now, false).is_some());
    let altered = format!(
        "{}.{}.{}",
        jws.split('.').next().unwrap(),
        URL.encode(order("other", "15", "coins", now).to_string()),
        jws.rsplit('.').next().unwrap()
    );
    assert!(crypto::verify(&altered, &root, now, true).is_none());
    assert!(crypto::verify(&jws, &cert("intermediate"), now, true).is_none());
    assert!(crypto::verify(&jws, &root, now + 259200000, true).is_none());
    assert!(crypto::verify(&sign("leaf", "HS256"), &root, now, true).is_none());
    assert!(crypto::verify(&sign("other", "ES256"), &root, now, true).is_none());
}

// Set EGS_STOREKIT_TEST_DATABASE_URL only for an isolated, disposable PostgreSQL
// cluster. Separate pools exercise DB serialization, not a process-local lock.
#[tokio::test]
#[ignore = "requires a disposable loopback PostgreSQL database"]
async fn durable_grants_spends_revocations_and_renewals() -> Result<()> {
    let url = env::var("EGS_STOREKIT_TEST_DATABASE_URL")?;
    let namespace = format!("apple_{}", rand::random::<u64>());
    let cfg = config();
    let scope = format!("{namespace}:com.example.game:Sandbox");
    let db = Saves::connect(&url, &namespace).await?;
    let peer = Saves::connect(&url, &namespace).await?;
    ledger::initialize(&db).await?;
    let run = async |pool: &Saves, player: &str, action: Action| {
        ledger::apply(pool, &namespace, &scope, &cfg, player, None, action).await
    };
    let token = |v: Value| v["appAccountToken"].as_str().unwrap().to_string();
    let alice = token(run(&db, "alice", Action::Account).await.unwrap());
    let bob = token(run(&db, "bob", Action::Account).await.unwrap());
    assert_ne!(alice, bob);
    assert_eq!(
        alice,
        token(run(&peer, "alice", Action::Account).await.unwrap())
    );
    let first = run(&peer, "new_player", Action::List).await.unwrap();
    assert_eq!(first["balances"], json!({}));
    assert_eq!(first["entitlements"], json!([]));
    let now = seconds().unwrap() as i64 * 1000;
    let mut coins = order(&alice, "201", "coins", now);
    coins["quantity"] = json!(3);
    let apply = |v: &Value| Action::Record(serde_json::from_value(v.clone()).unwrap());
    let (one, two) = tokio::join!(
        run(&db, "alice", apply(&coins)),
        run(&peer, "alice", apply(&coins))
    );
    let one = one.unwrap();
    let two = two.unwrap();
    assert_ne!(one["granted"], two["granted"]);
    assert!(one["finish"] == true && two["finish"] == true);
    assert_eq!(
        run(&db, "bob", apply(&coins)).await.unwrap_err(),
        Status::FORBIDDEN
    );
    let mut other = coins.clone();
    other["appAccountToken"] = json!(bob);
    assert_eq!(
        run(&db, "bob", apply(&other)).await.unwrap_err(),
        Status::CONFLICT
    );
    let mut reuse = coins.clone();
    reuse["quantity"] = json!(1);
    assert_eq!(
        run(&db, "alice", apply(&reuse)).await.unwrap_err(),
        Status::CONFLICT
    );
    let restored = Saves::connect(&url, &namespace).await?;
    ledger::initialize(&restored).await?;
    assert_eq!(
        run(&restored, "alice", apply(&coins)).await.unwrap()["granted"],
        false
    );
    let summary = run(&restored, "alice", Action::List).await.unwrap();
    assert_eq!(summary["entitlements"], json!([]));
    assert_eq!(summary["balances"]["coins"], 3);
    let spend = |id: &str, quantity| {
        Action::Consume(Spend {
            request: id.into(),
            product: "coins".into(),
            quantity,
        })
    };
    let (one, two) = tokio::join!(
        run(&restored, "alice", spend("a", 2)),
        run(&peer, "alice", spend("a", 2))
    );
    assert_ne!(one.unwrap()["spent"], two.unwrap()["spent"]);
    assert_eq!(
        run(&db, "alice", spend("a", 1)).await.unwrap_err(),
        Status::CONFLICT
    );
    assert_eq!(
        run(&db, "alice", spend("b", 2)).await.unwrap_err(),
        Status::CONFLICT
    );
    let mut refund = coins.clone();
    refund["revocationDate"] = json!(now);
    refund["signedDate"] = json!(now + 1);
    assert_eq!(
        run(&db, "alice", apply(&refund)).await.unwrap()["active"],
        false
    );
    assert_eq!(
        run(&db, "alice", apply(&coins)).await.unwrap_err(),
        Status::CONFLICT
    );
    assert_eq!(
        run(&db, "alice", Action::List).await.unwrap()["balances"]["coins"],
        -2
    );
    // A tie must favor a refund regardless of arrival order. An independently
    // verified, newer reversal restores credit without granting a second order.
    let mut reversal = coins.clone();
    reversal["signedDate"] = refund["signedDate"].clone();
    assert_eq!(
        run(&peer, "alice", apply(&reversal)).await.unwrap()["active"],
        false
    );
    reversal["signedDate"] = json!(now + 2);
    let restored = run(&peer, "alice", apply(&reversal)).await.unwrap();
    assert_eq!(restored["active"], true);
    assert_eq!(restored["granted"], false);
    assert_eq!(
        run(&db, "alice", apply(&refund)).await.unwrap_err(),
        Status::CONFLICT
    );
    assert_eq!(
        run(&db, "alice", Action::List).await.unwrap()["balances"]["coins"],
        1
    );
    let mut query = Lookup {
        transaction: "201".into(),
        product: "coins".into(),
        jws: None,
    };
    for player in [None, Some("alice")] {
        assert_eq!(
            ledger::owner(&db, &scope, player, &query).await.unwrap(),
            ("alice".to_string(), alice.clone())
        );
    }
    // A missing or foreign order never authorizes a receipt-free lookup.
    assert_eq!(
        ledger::owner(&db, &scope, Some("bob"), &query)
            .await
            .unwrap_err(),
        Status::NOT_FOUND
    );
    let production = format!("{namespace}:com.example.game:Production");
    assert_eq!(
        ledger::owner(&db, &production, Some("alice"), &query)
            .await
            .unwrap_err(),
        Status::NOT_FOUND
    );
    for (id, product) in [("201", "unlock"), ("987", "coins")] {
        query.transaction = id.into();
        query.product = product.into();
        for player in [None, Some("alice")] {
            assert_eq!(
                ledger::owner(&db, &scope, player, &query)
                    .await
                    .unwrap_err(),
                Status::NOT_FOUND
            );
        }
    }
    // Only a player's signed confirmation may start a new order.
    query.jws = Some("unverified".into());
    assert_eq!(
        ledger::owner(&db, &scope, Some("alice"), &query)
            .await
            .unwrap()
            .1,
        alice
    );
    assert_eq!(
        ledger::owner(&db, &scope, None, &query).await.unwrap_err(),
        Status::FORBIDDEN
    );
    let mut item = order(&alice, "301", "unlock", now);
    assert_eq!(
        run(&db, "alice", apply(&item)).await.unwrap()["granted"],
        true
    );
    let mut recovered = item.clone();
    recovered["transactionId"] = json!("302");
    assert_eq!(
        run(&peer, "alice", apply(&recovered)).await.unwrap()["granted"],
        false
    );
    assert_eq!(
        run(&db, "alice", Action::List).await.unwrap()["entitlements"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    item["revocationReason"] = json!(1);
    assert_eq!(
        run(&db, "alice", apply(&item)).await.unwrap()["active"],
        false
    );
    assert_eq!(
        run(&db, "alice", Action::List).await.unwrap()["entitlements"],
        json!([])
    );
    let mut reactivated = item.clone();
    reactivated
        .as_object_mut()
        .unwrap()
        .remove("revocationReason");
    assert_eq!(
        run(&peer, "alice", apply(&reactivated)).await.unwrap()["active"],
        false
    );
    reactivated["signedDate"] = json!(now + 1);
    assert_eq!(
        run(&db, "alice", apply(&reactivated)).await.unwrap()["granted"],
        false
    );
    assert_eq!(
        run(&db, "alice", Action::List).await.unwrap()["entitlements"][0]["productID"],
        "unlock"
    );
    let mut expired = order(&alice, "401", "gold", now - 3000);
    expired["expiresDate"] = json!(now - 1000);
    assert_eq!(
        run(&db, "alice", apply(&expired)).await.unwrap()["granted"],
        false
    );
    let mut renewal = order(&alice, "402", "gold", now);
    renewal["expiresDate"] = json!(now + 600000);
    renewal["originalTransactionId"] = json!("401");
    assert_eq!(
        run(&db, "alice", apply(&renewal)).await.unwrap()["active"],
        true
    );
    assert_eq!(
        run(&db, "alice", Action::List).await.unwrap()["entitlements"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|record| record["transactionID"] == "402")
            .count(),
        1
    );
    assert_eq!(
        ledger::apply(
            &db,
            &namespace,
            &scope,
            &cfg,
            "alice",
            Some("missing-device"),
            Action::List
        )
        .await
        .unwrap_err(),
        Status::UNAUTHORIZED
    );
    Ok(())
}
