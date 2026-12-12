// SPDX-License-Identifier: Apache-2.0
//! Share the opt-in lobby routes with offline project discovery. These names
//! describe the SDK contract and never grant a session or probe a deployment.
pub const PARTY: &[&str] = &[
    "createParty",
    "joinParty",
    "leaveParty",
    "disbandParty",
    "matchParty",
    "cancelParty",
    "partyStatus",
];

pub const SOCIAL: &[&str] = &[
    "friendRequest",
    "friendAccept",
    "friendRemove",
    "blockPlayer",
    "unblockPlayer",
    "friends",
    "createGuild",
    "joinGuild",
    "leaveGuild",
    "removeGuildMember",
    "guilds",
    "guildMembers",
    "sendMessage",
    "messages",
    "inbox",
    "readNotification",
];

pub const COMPETITION: &[&str] = &["leaderboard", "joinTournament", "seasons"];

pub const COMPETITION_ADMIN: &[&str] = &["createSeason", "recordScore", "closeSeason"];
