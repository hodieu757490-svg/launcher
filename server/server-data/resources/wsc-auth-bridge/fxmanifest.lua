fx_version 'cerulean'
game 'gta5'

author 'WSC Platform Team'
description 'Verifies Ed25519 Join Tickets from WSC Rust Backend, enforces Whitelist & Bans, and pushes server heartbeats.'
version '1.0.0'

lua54 'yes'

server_scripts {
    'server.lua'
}
