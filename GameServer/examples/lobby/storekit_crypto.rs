// SPDX-License-Identifier: Apache-2.0
//! Two independent signatures: our short-lived API credential and Apple's JWS.
//! The trust anchor is provisioned locally. A response cannot select a root,
//! key URL, algorithm, storefront, endpoint, proxy or redirect.
use super::{Config, Purchase};
use anyhow::{Result, ensure};
use base64::{
    Engine,
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD as URL},
};
use ring::{
    rand::SystemRandom,
    signature::{
        ECDSA_P256_SHA256_FIXED, ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair, UnparsedPublicKey,
    },
};
use rustls_pki_types::{CertificateDer, UnixTime};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::time::Duration;
use webpki::{EndEntityCert, anchor_from_trusted_cert};

// SHA-256 of https://www.apple.com/certificateauthority/AppleRootCA-G3.cer
const G3: &str = "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179";

pub(super) fn check_root(root: &[u8]) -> Result<()> {
    ensure!(
        format!("{:x}", Sha256::digest(root)) == G3,
        "Expected Apple Root CA G3 (DER)"
    );
    Ok(())
}

pub(super) fn key(pem: &[u8]) -> Option<EcdsaKeyPair> {
    let pem = std::str::from_utf8(pem)
        .ok()?
        .trim()
        .strip_prefix("-----BEGIN PRIVATE KEY-----")?
        .strip_suffix("-----END PRIVATE KEY-----")?;
    let bytes = STANDARD
        .decode(pem.split_ascii_whitespace().collect::<String>())
        .ok()?;
    EcdsaKeyPair::from_pkcs8(
        &ECDSA_P256_SHA256_FIXED_SIGNING,
        &bytes,
        &SystemRandom::new(),
    )
    .ok()
}

pub(super) fn jwt(cfg: &Config, signer: &EcdsaKeyPair, now: u64) -> Option<String> {
    let header = json!({"alg":"ES256","kid":cfg.key_id,"typ":"JWT"});
    let claims = json!({"iss":cfg.issuer_id,"iat":now,"exp":now.checked_add(300)?,
        "aud":"appstoreconnect-v1","bid":cfg.bundle_id});
    let input = format!(
        "{}.{}",
        URL.encode(header.to_string()),
        URL.encode(claims.to_string())
    );
    let signature = signer.sign(&SystemRandom::new(), input.as_bytes()).ok()?;
    Some(format!("{input}.{}", URL.encode(signature.as_ref())))
}

#[derive(Deserialize)]
struct Header {
    alg: String,
    x5c: [String; 3],
    #[serde(flatten)]
    other: serde_json::Map<String, serde_json::Value>,
}

// webpki validates the DER certificate path. Its public API does not expose
// vendor extensions. Read just the designated extension fields of the verified
// TBSCertificate, never a byte substring of a name or another extension.
fn field<'a>(input: &mut &'a [u8], tag: u8) -> Option<&'a [u8]> {
    let (actual, rest) = input.split_first()?;
    let (first, mut tail) = rest.split_first()?;
    if *actual != tag {
        return None;
    }
    let length = match *first {
        n @ 0..=127 => n as usize,
        0x81 => {
            let (n, rest) = tail.split_first()?;
            tail = rest;
            *n as usize
        }
        0x82 => {
            let (n, rest) = tail.split_first_chunk::<2>()?;
            tail = rest;
            u16::from_be_bytes(*n) as usize
        }
        _ => return None,
    };
    let (value, rest) = tail.split_at_checked(length)?;
    *input = rest;
    Some(value)
}

fn purpose(mut cert: &[u8], oid: &[u8]) -> Option<()> {
    let mut outer = field(&mut cert, 0x30)?;
    let mut body = field(&mut outer, 0x30)?;
    for tag in [0xa0, 2, 0x30, 0x30, 0x30, 0x30, 0x30] {
        field(&mut body, tag)?;
    }
    let mut explicit = field(&mut body, 0xa3)?;
    let mut extensions = field(&mut explicit, 0x30)?;
    while !extensions.is_empty() {
        let mut item = field(&mut extensions, 0x30)?;
        if field(&mut item, 6)? == oid {
            return Some(());
        }
    }
    None
}

// Apple identifies signing and intermediate certificates by the extension
// OIDs 1.2.840.113635.100.6.11.1 and 1.2.840.113635.100.6.2.1, not TLS EKUs.
struct AppleSigning;
impl webpki::ExtendedKeyUsageValidator for AppleSigning {
    fn validate(&self, iter: webpki::KeyPurposeIdIter<'_, '_>) -> Result<(), webpki::Error> {
        for purpose in iter {
            purpose?;
        }
        Ok(())
    }
}

pub(super) fn verify(jws: &str, root: &[u8], now: i64, server: bool) -> Option<Purchase> {
    let (signed, signature) = jws.rsplit_once('.')?;
    let (header, payload) = signed.split_once('.')?;
    let Header { alg, x5c, other } = serde_json::from_slice(&URL.decode(header).ok()?).ok()?;
    if alg != "ES256" || other.contains_key("crit") || other.contains_key("b64") {
        return None;
    }
    let item: Purchase = serde_json::from_slice(&URL.decode(payload).ok()?).ok()?;
    // An unfinished purchase may predate a certificate rotation. Only the
    // independently fetched live response is allowed to update the ledger.
    if item.signed_date <= 0 || item.signed_date > now + 60_000 {
        return None;
    }
    let when = if server { now } else { item.signed_date };
    let trust = CertificateDer::from(root);
    if STANDARD.decode(&x5c[2]).ok()? != root {
        return None;
    }
    let leaf = CertificateDer::from(STANDARD.decode(&x5c[0]).ok()?);
    let mid = CertificateDer::from(STANDARD.decode(&x5c[1]).ok()?);
    let end = EndEntityCert::try_from(&leaf).ok()?;
    let anchors = [anchor_from_trusted_cert(&trust).ok()?];
    let intermediates = [mid];
    let verified = end
        .verify_for_usage(
            webpki::ALL_VERIFICATION_ALGS,
            &anchors,
            &intermediates,
            UnixTime::since_unix_epoch(Duration::from_millis(when.try_into().ok()?)),
            AppleSigning,
            None,
            None,
        )
        .ok()?;
    let intermediate = verified.intermediate_certificates().next()?;
    purpose(&leaf, b"\x2a\x86\x48\x86\xf7\x63\x64\x06\x0b\x01")?;
    purpose(
        &intermediate.der(),
        b"\x2a\x86\x48\x86\xf7\x63\x64\x06\x02\x01",
    )?;

    // JWS uses a fixed-width R || S signature. Bind its uncompressed public
    // point to the exact id-ecPublicKey and prime256v1 algorithm identifiers.
    let spki = end.subject_public_key_info();
    let point = spki.as_ref().strip_prefix(
        b"\x30\x59\x30\x13\x06\x07\x2a\x86\x48\xce\x3d\x02\x01\x06\x08\x2a\x86\x48\xce\x3d\x03\x01\x07\x03\x42\x00"
    )?;
    UnparsedPublicKey::new(&ECDSA_P256_SHA256_FIXED, point)
        .verify(signed.as_bytes(), &URL.decode(signature).ok()?)
        .ok()?;
    Some(item)
}
