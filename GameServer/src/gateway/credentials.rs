// SPDX-License-Identifier: Apache-2.0
//! The business backend grants one seat after login. Only a socket ticket enters a room.
use crate::room::valid_id;
use hmac::{Hmac, Mac};
use serde_json::{Value, json};
use sha2::Sha256;

const SOCKET: &str = "egs-v1";
const GRANT: &str = "egs-login-v1";
pub(super) const LOGIN_SECONDS: u64 = 3600;
const ADMISSION_SECONDS: u64 = 120;

pub(super) struct Credentials<'a> {
    pub(super) secret: &'a str,
    pub(super) layout: Option<crate::layout::Layout>,
    pub(super) game: &'a str,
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
        let claims = format!("{seat}.{expiry}.{:032x}", rand::random::<u128>());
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
        self.mac(domain, room, claims).verify_slice(&bytes).ok()?;
        let mut fields = claims.split('.');
        let seat = fields.next()?;
        let expiry = fields.next()?.parse::<u64>().ok()?;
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
}
