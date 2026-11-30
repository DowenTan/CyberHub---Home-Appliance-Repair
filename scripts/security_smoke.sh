#!/usr/bin/env bash
# =============================================================================
# CyberHub FastAPI Security Smoke Test Suite (C6)
# =============================================================================
# Usage:
#   bash scripts/security_smoke.sh [BASE_URL]
# Default BASE_URL: http://127.0.0.1:8000

set -euo pipefail

BASE_URL="${1:-http://127.0.0.1:8000}"
PASS=0
FAIL=0

echo "=========================================================="
echo " Starting CyberHub Security Smoke Tests against $BASE_URL"
echo "=========================================================="

assert_header() {
    local endpoint="$1"
    local header_name="$2"
    local expected_val="$3"

    echo -n "Checking $endpoint for $header_name... "
    local headers
    headers=$(curl -sI -X GET "$BASE_URL$endpoint" || true)

    if echo "$headers" | grep -iq "^$header_name:.*$expected_val"; then
        echo -e "\e[32m[PASS]\e[0m"
        PASS=$((PASS + 1))
    else
        echo -e "\e[31m[FAIL]\e[0m (Expected '$header_name' containing '$expected_val')"
        FAIL=$((FAIL + 1))
    fi
}

assert_status() {
    local method="$1"
    local endpoint="$2"
    local expected_code="$3"
    shift 3
    local extra_args=("$@")

    echo -n "Checking $method $endpoint returns HTTP $expected_code... "
    local http_code
    http_code=$(curl -s -o /dev/null -w "%{http_code}" -X "$method" "$BASE_URL$endpoint" "${extra_args[@]}" || true)

    if [ "$http_code" -eq "$expected_code" ]; then
        echo -e "\e[32m[PASS]\e[0m (Got $http_code)"
        PASS=$((PASS + 1))
    else
        echo -e "\e[31m[FAIL]\e[0m (Got $http_code, expected $expected_code)"
        FAIL=$((FAIL + 1))
    fi
}

# 1. Security Headers Verification
echo ""
echo "--- 1. Security Headers ---"
assert_header "/api/admin/branches" "X-Content-Type-Options" "nosniff"
assert_header "/api/admin/branches" "X-Frame-Options" "DENY"
assert_header "/api/admin/branches" "Referrer-Policy" "same-origin"
assert_header "/api/admin/branches" "Content-Security-Policy" "frame-ancestors 'none'"
assert_header "/api/admin/branches" "X-Request-ID" ""

# 2. CORS Preflight Check
echo ""
echo "--- 2. CORS Security ---"
echo -n "Checking CORS preflight for authorized origin (http://localhost:5173)... "
CORS_RESP=$(curl -sI -X OPTIONS "$BASE_URL/api/me" \
    -H "Origin: http://localhost:5173" \
    -H "Access-Control-Request-Method: GET" || true)

if echo "$CORS_RESP" | grep -iq "Access-Control-Allow-Origin: http://localhost:5173"; then
    echo -e "\e[32m[PASS]\e[0m"
    PASS=$((PASS + 1))
else
    echo -e "\e[31m[FAIL]\e[0m (Missing or mismatched Access-Control-Allow-Origin)"
    FAIL=$((FAIL + 1))
fi

# 3. Payload Body Size Limit (HTTP 413)
echo ""
echo "--- 3. Payload Capping ---"
assert_status "POST" "/api/auth/audit" 413 \
    -H "Content-Type: application/json" \
    -H "Content-Length: 2000000" \
    --data "{}"

# 4. Binary Magic Byte Validation
echo ""
echo "--- 4. Upload Magic Byte Enforcement ---"
echo -n "Testing spoofed JPEG file upload... "
UPLOAD_RESP=$(curl -s -X POST "$BASE_URL/api/media/upload" \
    -H "X-Repair-Request-Id: smoke-req-1" \
    -H "Content-Type: image/jpeg" \
    -H "X-Dev-User: admin@cyberhub.my" \
    -H "X-Dev-Role: admin" \
    --data-raw "NOT_A_REAL_JPEG_IMAGE_CONTENT" || true)

if echo "$UPLOAD_RESP" | grep -iq "invalid_magic_bytes"; then
    echo -e "\e[32m[PASS]\e[0m (Rejected spoofed image/jpeg)"
    PASS=$((PASS + 1))
else
    echo -e "\e[31m[FAIL]\e[0m (Expected invalid_magic_bytes error, got: $UPLOAD_RESP)"
    FAIL=$((FAIL + 1))
fi

# 5. Summary
echo ""
echo "=========================================================="
echo " Security Smoke Tests Completed"
echo " Passed: $PASS, Failed: $FAIL"
echo "=========================================================="

if [ "$FAIL" -gt 0 ]; then
    exit 1
fi
exit 0
