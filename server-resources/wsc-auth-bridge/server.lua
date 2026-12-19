-- ==============================================================================
-- WAVE ROLEPLAY — Auth & txAdmin Bridge (`wsc-auth-bridge`)
-- Supports BOTH Custom CitizenFX Fork (+wsc_ticket) AND FiveM launched from Wave Launcher!
-- Provides live Whitelist management directly inside txAdmin Live Console.
-- ==============================================================================

local BACKEND_URL = GetConvar('wsc_backend_url', 'http://127.0.0.1:8080')
local SERVER_SECRET = GetConvar('wsc_server_secret', '')
local SERVER_SLUG = GetConvar('wsc_server_slug', 'main-rp')
local REQUIRE_TICKET = GetConvar('wsc_require_ticket', 'true') == 'true'

local verifiedPlayers = {}

local function backendRequest(method, path, bodyObj, cb)
    local headers = {
        ['Content-Type'] = 'application/json',
        ['X-Server-Secret'] = SERVER_SECRET
    }
    local payload = bodyObj and json.encode(bodyObj) or ''
    PerformHttpRequest(BACKEND_URL .. path, function(status, text)
        local parsed = (text and text ~= '') and json.decode(text) or nil
        if cb then cb(status, parsed, text) end
    end, method, payload, headers)
end

local function extractDiscordId(src)
    for _, id in ipairs(GetPlayerIdentifiers(src)) do
        if id:sub(1, 8) == 'discord:' then
            return id:sub(9)
        end
    end
    return nil
end

-- 1. Verify Wave Launcher Join Ticket on playerConnecting
AddEventHandler('playerConnecting', function(name, setKickReason, deferrals)
    local src = source
    if not REQUIRE_TICKET then
        return
    end

    deferrals.defer()
    Wait(0)
    deferrals.update('[WAVE ROLEPLAY] Đang xác thực vé vào thành phố từ Wave Launcher...')

    local explicitTicket = GetPlayerToken(src, 0)
    if explicitTicket and not explicitTicket:find('%.') then
        -- Standard FiveM tokens do not have Ed25519 "<payload>.<sig>" format -> use Launcher Pre-Auth mode
        explicitTicket = nil
    end

    local discordId = extractDiscordId(src)
    local endpoint = GetPlayerEndpoint(src) or ''

    backendRequest('POST', '/api/v1/tickets/verify-connection', {
        ticket = explicitTicket,
        server_slug = SERVER_SLUG,
        discord_id = discordId,
        player_ip = endpoint
    }, function(status, data)
        if status == 200 and data and data.valid then
            verifiedPlayers[src] = {
                account_id = data.account_id,
                username = data.username,
                discord_id = data.discord_id or discordId,
                role = data.role,
                mode = data.mode
            }
            print(('^2[WAVE-AUTH] Verified %s -> wsc:%s (mode=%s, role=%s)^0'):format(
                name, tostring(data.account_id), tostring(data.mode), tostring(data.role)
            ))
            deferrals.done()
            return
        end

        local errMsg = 'Vui lòng mở Wave Launcher và bấm VÀO GAME NGAY để nhận vé vào thành phố!'
        if data and data.error and data.error.message then
            errMsg = '[WAVE ROLEPLAY] ' .. data.error.message
        end
        deferrals.done(errMsg)
    end)
end)

AddEventHandler('playerDropped', function()
    verifiedPlayers[source] = nil
end)

exports('GetWscPlayer', function(src)
    return verifiedPlayers[src]
end)

-- 2. txAdmin Live Console Commands
RegisterCommand('wave_status', function(src)
    if src ~= 0 then return end
    backendRequest('GET', '/health', nil, function(status, data)
        if status == 200 and data then
            print(('^5[WAVE-AUTH] Backend ONLINE (%s v%s) | URL=%s | RequireTicket=%s | Players=%d^0'):format(
                tostring(data.service), tostring(data.version), BACKEND_URL, tostring(REQUIRE_TICKET), #GetPlayers()
            ))
        else
            print(('^1[WAVE-AUTH] ERROR: Cannot reach Rust Backend at %s (HTTP %s)^0'):format(BACKEND_URL, tostring(status)))
        end
    end)
end, true)

RegisterCommand('wave_wl_list', function(src, args)
    if src ~= 0 then return end
    local filter = args[1] or 'pending'
    backendRequest('GET', '/api/v1/whitelist/server/queue?status=' .. filter, nil, function(status, list)
        if status ~= 200 or type(list) ~= 'table' then
            print('^1[WAVE-WL] Failed to fetch whitelist queue (HTTP ' .. tostring(status) .. ')^0')
            return
        end
        print(('^5=== WAVE WHITELIST QUEUE (%s: %d) ===^0'):format(filter, #list))
        for _, app in ipairs(list) do
            print(('  #%d | %s (%dt) | user=@%s | status=%s | exp=%s'):format(
                app.id, app.character_name, app.age, app.username, app.status, app.rp_experience
            ))
        end
    end)
end, true)

RegisterCommand('wave_wl_approve', function(src, args)
    if src ~= 0 then return end
    local id = tonumber(args[1])
    if not id then
        print('Usage: wave_wl_approve <application_id> [note]')
        return
    end
    local note = table.concat(args, ' ', 2)
    if note == '' then note = 'Approved via txAdmin Console' end
    backendRequest('POST', ('/api/v1/whitelist/server/%d/review'):format(id), {
        decision = 'approved',
        note = note
    }, function(status, data)
        if status == 200 and data then
            print(('^2[WAVE-WL] APPROVED #%d (%s)^0'):format(id, tostring(data.character_name)))
        else
            print('^1[WAVE-WL] Approve failed (HTTP ' .. tostring(status) .. ')^0')
        end
    end)
end, true)

RegisterCommand('wave_wl_reject', function(src, args)
    if src ~= 0 then return end
    local id = tonumber(args[1])
    if not id then
        print('Usage: wave_wl_reject <application_id> [reason]')
        return
    end
    local note = table.concat(args, ' ', 2)
    if note == '' then note = 'Rejected via txAdmin Console' end
    backendRequest('POST', ('/api/v1/whitelist/server/%d/review'):format(id), {
        decision = 'rejected',
        note = note
    }, function(status, data)
        if status == 200 and data then
            print(('^3[WAVE-WL] REJECTED #%d (%s)^0'):format(id, tostring(data.character_name)))
        else
            print('^1[WAVE-WL] Reject failed (HTTP ' .. tostring(status) .. ')^0')
        end
    end)
end, true)

-- 3. Startup check + Periodic Heartbeat (updates Wave Launcher player count every 15s)
CreateThread(function()
    print('^5[WAVE-AUTH] wsc-auth-bridge initialized -> ' .. BACKEND_URL .. ' (slug=' .. SERVER_SLUG .. ')^0')
    print('^5[WAVE-AUTH] txAdmin Console commands: wave_status | wave_wl_list [pending|all] | wave_wl_approve <id> | wave_wl_reject <id>^0')
    while true do
        local currentPlayers = #GetPlayers()
        local maxPlayers = GetConvarInt('sv_maxclients', 48)
        backendRequest('POST', ('/api/v1/servers/%s/heartbeat'):format(SERVER_SLUG), {
            current_players = currentPlayers,
            max_players = maxPlayers,
            status = 'online'
        })
        Wait(15000)
    end
end)
