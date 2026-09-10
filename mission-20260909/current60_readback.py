#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""§1 — 현재 60품 리드백 분류 (read-only, 라이브 Products 탭)
분류: DOMEGGOOK_ONLY / DOMEMAE_LISTED_ONLY / DOMEMAE_SINGLE_UNIT_CANDIDATE /
      DROPSHIP_QUALIFIED / OTHER_DROPSHIP_QUALIFIED / UNVERIFIED
증거 없는 추론 금지 — 현재 시트에 자격 증거 필드가 없으므로 전품 소스상 DOMEGGOOK_ONLY."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from google.oauth2.service_account import Credentials as SACredentials  # noqa: E402
import google.auth  # noqa: E402

def load_env_local():
    root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    p = os.path.join(root, ".env.local")
    env = {}
    lines = open(p, encoding="utf-8").read().splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            k = k.strip(); v = v.strip()
            if v.startswith('"'):
                while not v.endswith('"') and i + 1 < len(lines):
                    i += 1; v += "\n" + lines[i]
                v = v[1:-1].replace("\\n", "\n")
            env.setdefault(k, v)
        i += 1
    return env

def main():
    env = load_env_local()
    from google.oauth2 import service_account
    import googleapiclient.discovery
    import io as _io
    # google-spreadsheet 대신 경량 sheets v4 사용 (python 환경 의존 최소화)
    info = None
    cred_json = None
    email = env.get("GOOGLE_SERVICE_ACCOUNT_EMAIL", "")
    key = (env.get("GOOGLE_PRIVATE_KEY") or "").replace("\\n", "\n")
    from google.oauth2 import service_account as sa
    creds = sa.Credentials.from_service_account_info(
        {"client_email": email, "private_key": key, "token_uri": "https://oauth2.googleapis.com/token"},
        scopes=["https://www.googleapis.com/auth/spreadsheets.readonly"],
    )
    import googleapiclient.discovery as disc
    svc = disc.build("sheets", "v4", credentials=creds, cache_discovery=False)
    sheet_id = env["N1_SHEET_ID"]
    meta = svc.spreadsheets().get(spreadsheetId=sheet_id).execute()
    products = next(s for s in meta["sheets"] if s["properties"]["title"] == "Products")
    grid = products["properties"]["gridProperties"]
    rng = f"Products!A1:{chr(ord('A')+min(grid['columnCount'],60)-1)}{grid['rowCount']+5}"
    vals = svc.spreadsheets().values().get(spreadsheetId=sheet_id, range=rng).execute().get("values", [])
    headers = vals[0]
    col = {h: i for i, h in enumerate(headers)}

    def g(row, name):
        i = col.get(name)
        return str(row[i]) if i is not None and i < len(row) else ""

    rows_out = []
    for row in vals[1:]:
        pid = g(row, "상품ID")
        if not pid:
            continue
        supplier = g(row, "공급사명")
        url = g(row, "공급사URL")
        # §1 분류 — 증거 기준. 현재 시트에 자격 증거 필드가 없으므로 소스 분류만 확정한다.
        if supplier.replace(" ", "") == "도매꾹":
            cls = "DOMEGGOOK_ONLY"
        elif supplier:
            cls = "UNVERIFIED"
        else:
            cls = "UNVERIFIED"
        rows_out.append({
            "product_id": pid,
            "name": g(row, "상품명")[:30],
            "gender": g(row, "성별"),
            "supplier_platform": supplier,
            "supplier_channel": "DOMEGGOOK_BULK" if cls == "DOMEGGOOK_ONLY" else "UNKNOWN",
            "source_url": url,
            "dropship_supported": "UNKNOWN",
            "single_unit_order_supported": "UNKNOWN",
            "end_customer_direct_shipping": "UNKNOWN",
            "qualification_evidence": None,
            "qualification_status": "UNVERIFIED",
            "classification": cls,
        })
    from collections import Counter
    summary = {
        "total": len(rows_out),
        "classification": dict(Counter(r["classification"] for r in rows_out)),
        "qualification_status": dict(Counter(r["qualification_status"] for r in rows_out)),
        "supplier_platform": dict(Counter(r["supplier_platform"] for r in rows_out)),
        "note": "도매매 등록 여부는 채널 접근 확인 후 DOMEMAE_* 재분류 (현재 증거 0 — 추론 금지)",
    }
    json.dump({"summary": summary, "rows": rows_out},
              open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "N1_CURRENT60_READBACK.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    print(json.dumps(summary, ensure_ascii=False, indent=1))

if __name__ == "__main__":
    main()
