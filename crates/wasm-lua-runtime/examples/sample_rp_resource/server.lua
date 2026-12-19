local resName = GetCurrentResourceName()
print("Booting RP resource: " .. resName)

local balances = {
    [1] = 25000,
    [2] = 10000,
}

RegisterNetEvent("wsc:playerJoined", function(player)
    local timer = InvokeNative(0x9CD27B0045628463)
    print("Player joined: " .. tostring(player.username) .. " (" .. tostring(player.wsc_id) .. ") at tick " .. tostring(timer))
    TriggerClientEvent("wsc:notify", player.source, "Chào mừng đến với WSC City Roleplay!")
end)

RegisterCommand("pay", function(source, args, raw)
    local targetId = tonumber(args[1])
    local amount = tonumber(args[2])
    if not targetId or not amount or amount <= 0 then
        print("Usage: /pay <targetId> <amount>")
        return
    end
    local current = balances[source] or 0
    if current < amount then
        TriggerClientEvent("wsc:notify", source, "Không đủ tiền!")
        return
    end
    balances[source] = current - amount
    balances[targetId] = (balances[targetId] or 0) + amount
    print("Transferred $" .. amount .. " from #" .. source .. " to #" .. targetId)
    TriggerClientEvent("wsc:notify", targetId, "Bạn vừa nhận được $" .. amount)
end, false)

CreateThread(function()
    print("Background RP thread initialized inside Rust/WASM sandbox.")
end)
