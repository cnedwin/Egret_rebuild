// SPDX-License-Identifier: Apache-2.0
//! The business backend grants one seat after login. Only a socket ticket enters a room.
use crate::{layout::Layout, room::valid_id};
use hmac::{Hmac, Mac};
use serde_json::{Value, json};
use sha2::Sha256;

const SOCKET: &str = "egs-v1";
const GRANT: &str = "egs-login-v1";
pub(super) const LOGIN_SECONDS: u64 = 3600;
const ADMISSION_SECONDS: u64 = 120;

pub(super) struct Credentials<'a> {
    pub(super) secret: &'a str,
    pub(super) layout: Option<Layout>,
    pub(super) game: &'a str,
}

// What a credential says about its room layout before any key is used.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Claim {
    // This release names the layout that keys the signature.
    Layout(Layout),
    // The shape of 0.4.3 and of hosts without a layout.
    Absent,
    // Neither shape. Refuse it without reading storage.
    Invalid,
}

// A layout host ends new claims with `l{players}-{min}-{teams}`. The signature
// already covers the layout, so the field lets a verifier choose its key input
// without reading storage. Verifiers of 0.4.3 ignore fields after the expiry.
fn layout_field(layout: Layout) -> String {
    format!(
        "l{}-{}-{}",
        layout.player_count, layout.min_players, layout.team_count
    )
}

fn parse_layout(field: &str) -> Option<Layout> {
    let mut numbers = field.strip_prefix('l')?.split('-');
    let mut number = || numbers.next()?.parse::<u8>().ok();
    let layout = Layout {
        player_count: number()?,
        min_players: number()?,
        team_count: number()?,
    };
    // Only the exact spelling a signer writes, for a layout a host can serve.
    if layout_field(layout) != field {
        return None;
    }
    layout.validate().ok()
}

pub(super) fn claim(token: &str) -> Claim {
    let Some((claims, _)) = token.rsplit_once('.') else {
        return Claim::Invalid;
    };
    let mut fields = claims.split('.');
    if fields.by_ref().take(3).count() < 3 {
        return Claim::Invalid;
    }
    match (fields.next(), fields.next()) {
        (None, _) => Claim::Absent,
        (Some(field), None) => parse_layout(field).map_or(Claim::Invalid, Claim::Layout),
        _ => Claim::Invalid,
    }
}

// A 0.4.3 credential lives at most LOGIN_SECONDS. Only a current one of that
// exact shape may cost the single unqueued storage read of its room layout.
pub(super) fn current(token: &str, now: u64) -> bool {
    let hex =
        |text: &str, len: usize| text.len() == len && text.bytes().all(|b| b.is_ascii_hexdigit());
    let Some((claims, signature)) = token.rsplit_once('.') else {
        return false;
    };
    let mut fields = claims.split('.');
    let (Some(seat), Some(expiry), Some(nonce), None) =
        (fields.next(), fields.next(), fields.next(), fields.next())
    else {
        return false;
    };
    hex(signature, 64)
        && hex(nonce, 32)
        && (seat == "spectator" || crate::seats::PLAYERS.contains(&seat))
        && expiry
            .parse::<u64>()
            .is_ok_and(|expiry| expiry > now && expiry <= now + LOGIN_SECONDS)
}

impl Credentials<'_> {
    fn mac(&self, domain: &str, room: &str, claims: &str) -> Hmac<Sha256> {
        let mut mac = Hmac::<Sha256>::new_from_slice(self.secret.as_bytes()).unwrap();
        // Legacy signatures stay byte compatible. New tickets are scoped to the configured host.
        if let Some(layout) = self.layout {
            mac.update(b"egs-layout-v1/");
            mac.update(&[layout.player_count, layout.min_players, layout.team_count]);
        }
        mac.update(format!("{domain}/{}/{room}/{claims}", self.game).as_bytes());
        mac
    }

    pub(super) fn admin_matches(&self, expected: &str, actual: &str) -> bool {
        let tag = |key: &str| self.mac("egs-admin-v1", "admin", key);
        tag(expected)
            .verify_slice(&tag(actual).finalize().into_bytes())
            .is_ok()
    }

    fn sign(&self, domain: &str, room: &str, seat: &str, expiry: u64) -> String {
        let mut claims = format!("{seat}.{expiry}.{:032x}", rand::random::<u128>());
        if let Some(layout) = self.layout {
            claims = format!("{claims}.{}", layout_field(layout));
        }
        let signature = self.mac(domain, room, &claims).finalize().into_bytes();
        format!("{claims}.{signature:x}")
    }

    fn verify<'a>(
        &self,
        domain: &str,
        room: &str,
        token: &'a str,
        now: u64,
    ) -> Option<(&'a str, u64)> {
        let (claims, signature) = token.rsplit_once('.')?;
        if signature.len() != 64 || !signature.is_ascii() {
            return None;
        }
        let mut bytes = [0; 32];
        for (n, byte) in bytes.iter_mut().enumerate() {
            *byte = u8::from_str_radix(&signature[n * 2..n * 2 + 2], 16).ok()?;
        }
        let mut fields = claims.split('.');
        let seat = fields.next()?;
        let expiry = fields.next()?.parse::<u64>().ok()?;
        // A named layout must be the one that keys this verifier's MAC.
        if let Some(field) = fields.nth(1)
            && Some(field) != self.layout.map(layout_field).as_deref()
        {
            return None;
        }
        self.mac(domain, room, claims).verify_slice(&bytes).ok()?;
        (self.valid_seat(seat) && expiry > now).then_some((seat, expiry))
    }

    pub(super) fn ticket(&self, room: &str, seat: &str, expiry: u64) -> String {
        self.sign(SOCKET, room, seat, expiry)
    }

    pub(super) fn admit(&self, room: &str, ticket: &str, now: u64) -> Option<String> {
        self.verify(SOCKET, room, ticket, now)
            .map(|(seat, _)| seat.to_owned())
    }

    pub(super) fn grant(&self, room: &str, seat: &str, now: u64) -> Option<Value> {
        if !valid_id(room) || !self.valid_seat(seat) {
            return None;
        }
        let expiry = now + LOGIN_SECONDS;
        let token = self.sign(GRANT, room, seat, expiry);
        Some(json!({"game":self.game, "roomId":room, "seat":seat,
            "grant":format!("{room}.{token}"), "expiresAt":expiry}))
    }

    pub(super) fn exchange(&self, grant: &str, now: u64) -> Option<Value> {
        let (room, token) = grant.split_once('.')?;
        if !valid_id(room) {
            return None;
        }
        let (seat, limit) = self.verify(GRANT, room, token, now)?;
        let expiry = limit.min(now + ADMISSION_SECONDS);
        Some(json!({"game":self.game,"roomId":room,"seat":seat,
            "ticket":self.ticket(room,seat,expiry),"expiresAt":expiry}))
    }

    fn valid_seat(&self, seat: &str) -> bool {
        seat == "spectator"
            || self
                .layout
                .unwrap_or(crate::layout::LEGACY)
                .players()
                .contains(&seat)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renewal_is_scoped_and_cannot_extend_the_business_login() {
        let credentials = Credentials {
            secret: "unit-test-only",
            layout: None,
            game: "buzzer",
        };
        let login = credentials.grant("lobby", "p2", 1000).unwrap();
        let bound = login["expiresAt"].as_u64().unwrap();
        let grant = login["grant"].as_str().unwrap();
        let token = grant.split_once('.').unwrap().1;
        assert!(credentials.admit("lobby", token, 1000).is_none());
        assert!(
            credentials
                .exchange(&format!("elsewhere.{token}"), 1000)
                .is_none()
        );
        let first = credentials.exchange(grant, 1000).unwrap();
        let ticket = first["ticket"].as_str().unwrap();
        assert_eq!(first["expiresAt"], 1120);
        assert_eq!(
            credentials.admit("lobby", ticket, 1119).as_deref(),
            Some("p2")
        );
        assert!(credentials.admit("lobby", ticket, 1120).is_none());
        assert!(
            credentials
                .exchange(&format!("lobby.{ticket}"), 1119)
                .is_none()
        );
        let last = credentials.exchange(grant, bound - 1).unwrap();
        assert_eq!(last["expiresAt"], bound);
        let final_ticket = last["ticket"].as_str().unwrap();
        assert_eq!(
            credentials
                .admit("lobby", final_ticket, bound - 1)
                .as_deref(),
            Some("p2")
        );
        assert!(credentials.admit("lobby", final_ticket, bound).is_none());
        assert!(credentials.exchange(grant, bound).is_none());
    }

    const LAYOUT: Layout = Layout {
        player_count: 4,
        min_players: 2,
        team_count: 0,
    };

    // The claim lets a host verify a credential from the secret alone. It
    // cannot be altered or respelled, and renewal keeps it in the new ticket.
    #[test]
    fn a_layout_claim_verifies_without_storage_and_cannot_be_altered() {
        let host = Credentials {
            secret: "unit-test-only",
            layout: Some(LAYOUT),
            game: "buzzer",
        };
        let ticket = host.ticket("lobby", "p3", 2000);
        assert_eq!(claim(&ticket), Claim::Layout(LAYOUT));
        assert_eq!(host.admit("lobby", &ticket, 1000).as_deref(), Some("p3"));
        let other = Layout {
            player_count: 8,
            ..LAYOUT
        };
        let elsewhere = Credentials {
            layout: Some(other),
            ..host
        };
        assert!(elsewhere.admit("lobby", &ticket, 1000).is_none());
        let altered = ticket.replace(".l4-2-0.", ".l8-2-0.");
        assert_eq!(claim(&altered), Claim::Layout(other));
        assert!(elsewhere.admit("lobby", &altered, 1000).is_none());
        assert!(host.admit("lobby", &altered, 1000).is_none());
        for field in [
            "l04-2-0", "l4-2-0-0", "l17-2-0", "l4-5-0", "l6-2-1", "4-2-0", "l+4-2-0",
        ] {
            let respelled = ticket.replace("l4-2-0", field);
            assert_eq!(claim(&respelled), Claim::Invalid, "{field}");
            assert!(host.admit("lobby", &respelled, 1000).is_none(), "{field}");
        }
        assert_eq!(claim("p1.2000.x"), Claim::Invalid);
        assert_eq!(claim("x"), Claim::Invalid);
        let login = host.grant("lobby", "p2", 1000).unwrap();
        let renewed = host
            .exchange(login["grant"].as_str().unwrap(), 1000)
            .unwrap();
        assert_eq!(
            claim(renewed["ticket"].as_str().unwrap()),
            Claim::Layout(LAYOUT)
        );
    }

    // Either release verifies the other's credentials. 0.4.3 keys the same MAC
    // over all claims and reads only the seat and expiry; this release checks
    // a 0.4.3 credential with the layout it is given.
    #[test]
    fn layout_claims_interoperate_with_043_credentials() {
        let host = Credentials {
            secret: "unit-test-only",
            layout: Some(LAYOUT),
            game: "buzzer",
        };
        let claims = format!("p2.2000.{:032x}", 7u128);
        let tag = host.mac(SOCKET, "lobby", &claims).finalize().into_bytes();
        let old = format!("{claims}.{tag:x}");
        assert_eq!(claim(&old), Claim::Absent);
        assert_eq!(host.admit("lobby", &old, 1000).as_deref(), Some("p2"));
        let legacy = Credentials {
            layout: None,
            ..host
        };
        assert!(legacy.admit("lobby", &old, 1000).is_none());
        let ticket = host.ticket("lobby", "p4", 2000);
        let (claims, signature) = ticket.rsplit_once('.').unwrap();
        let expected = host.mac(SOCKET, "lobby", claims).finalize().into_bytes();
        assert_eq!(format!("{expected:x}"), signature);
        let mut fields = claims.split('.');
        assert_eq!((fields.next(), fields.next()), (Some("p4"), Some("2000")));
        assert!(legacy.admit("lobby", &ticket, 1000).is_none());
        // Only a current credential of the 0.4.3 shape may cost a lookup.
        assert!(current(&old, 1000));
        assert!(!current(&old, 2000));
        let far = format!("p2.10000.{:032x}.{}", 7u128, "0".repeat(64));
        assert!(!current(&far, 1000));
        assert!(current(&far, 10000 - LOGIN_SECONDS));
        assert!(!current(&ticket, 1000));
        assert!(!current(&old.replacen("p2.", "p17.", 1), 1000));
        assert!(!current(&format!("{old}0"), 1000));
    }
}
