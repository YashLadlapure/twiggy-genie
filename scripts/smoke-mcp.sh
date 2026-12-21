#!/usr/bin/env bash
# Smoke test of the HTTP contract: eval token -> MCP tools -> confirmation flow. Usage: scripts/smoke-mcp.sh [base-url]
set -euo pipefail
B=${1:-http://localhost:3000}
j(){ node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const o=JSON.parse(s);console.log(eval(process.argv[1]))})" "$1"; }
TOKEN=$(curl -sf -X POST "$B/api/eval/token" -H 'content-type: application/json' -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | j o.token)
echo "token: ${TOKEN:0:6}…"
rpc(){ curl -sf -X POST "$B/mcp" -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$1\",\"params\":$2}"; }
echo "initialize: $(rpc initialize '{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}' | j o.result.serverInfo.name)"
echo "tools: $(rpc tools/list '{}' | j "o.result.tools.map(t=>t.name).join(', ')")"
echo "add D0001: total ₹$(rpc tools/call '{"name":"add_to_cart","arguments":{"dish_id":"D0001","quantity":1}}' | j o.result.structuredContent.total)"
echo "place without preview: $(rpc tools/call '{"name":"place_order","arguments":{"confirmation_id":"cnf_FAKE"}}' | j "JSON.parse(o.result.content[0].text).error.code")"
CID=$(rpc tools/call '{"name":"preview_order","arguments":{}}' | j o.result.structuredContent.confirmation_id)
echo "preview: $CID"
OID=$(rpc tools/call "{\"name\":\"place_order\",\"arguments\":{\"confirmation_id\":\"$CID\"}}" | j o.result.structuredContent.order_id)
echo "placed: $OID"
echo "reuse id: $(rpc tools/call "{\"name\":\"place_order\",\"arguments\":{\"confirmation_id\":\"$CID\"}}" | j "JSON.parse(o.result.content[0].text).error.code")"
echo "track: $(rpc tools/call "{\"name\":\"track_order\",\"arguments\":{\"order_id\":\"$OID\"}}" | j o.result.structuredContent.status)"
echo "R007 description: $(rpc tools/call '{"name":"get_menu","arguments":{"restaurant_id":"R007"}}' | j "o.result.structuredContent.restaurant.description")"
echo "no token: HTTP $(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/mcp" -H 'content-type: application/json' -d '{}')"
