#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 MERIT MONITOR — 모니터링 상태 저장소 (미션 §36·§57·§61)

Product Master를 어지럽히지 않는다 — 별모니터링 테이블(§57 권고)로 sqlite 단일 DB에
보관한다. 라이브 가격의 유일한 변이 경로는 HERMES → Product Master → API → storefront이며
(§61), 이 저장소는 그 경로를 위한 '대장'이지 가격 저장소가 아니다.
"""
import json
import os
import sqlite3
from typing import Optional

MONITOR_FIELDS = [
    "product_id", "monitor_status", "last_competitor_check_at",
    "best_competitor_name", "best_competitor_product_id", "best_competitor_url",
    "best_competitor_price", "best_competitor_shipping", "best_competitor_effective_price",
    "similarity_score", "similarity_basis",
    "current_n1_price", "suggested_n1_price", "suggested_discount_won", "suggested_discount_pct",
    "contribution_margin_before", "contribution_margin_after",
    "absolute_contribution_before", "absolute_contribution_after",
    "price_action", "approval_request_id", "approval_status",
    "last_price_change_at", "replacement_status", "replacement_candidate_id",
    "pair_impact", "last_monitor_cycle_id",
]

DB_DIR = "state"
DB_PATH = "state/monitor.sqlite"


class MonitorStore:
    def __init__(self, db_dir: str = DB_DIR, db_path: str = DB_PATH):
        os.makedirs(db_dir, exist_ok=True)
        self.conn = sqlite3.connect(db_path)
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS monitor ("
            "product_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL)")
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS price_history ("
            "seq INTEGER PRIMARY KEY AUTOINCREMENT, product_id TEXT NOT NULL, record TEXT NOT NULL)")
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS replacement_history ("
            "seq INTEGER PRIMARY KEY AUTOINCREMENT, product_id TEXT NOT NULL, record TEXT NOT NULL)")
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS competitor_cache ("
            "cache_key TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL)")
        self.conn.commit()

    # ── §57 품목 모니터 레코드 ──
    def upsert(self, record: dict, now_iso: str):
        rec = {k: record.get(k) for k in MONITOR_FIELDS}
        self.conn.execute("INSERT OR REPLACE INTO monitor (product_id, data, updated_at) VALUES (?, ?, ?)",
                          (rec["product_id"], json.dumps(rec, ensure_ascii=False), now_iso))
        self.conn.commit()

    def get(self, product_id: str) -> Optional[dict]:
        row = self.conn.execute("SELECT data FROM monitor WHERE product_id = ?", (product_id,)).fetchone()
        return json.loads(row[0]) if row else None

    def all(self):
        rows = self.conn.execute("SELECT data FROM monitor ORDER BY product_id").fetchall()
        return [json.loads(r[0]) for r in rows]

    # ── §36 이력 — 결정 트레일 보존 ──
    def add_price_history(self, product_id: str, record: dict):
        self.conn.execute("INSERT INTO price_history (product_id, record) VALUES (?, ?)",
                          (product_id, json.dumps(record, ensure_ascii=False)))
        self.conn.commit()

    def add_replacement_history(self, product_id: str, record: dict):
        self.conn.execute("INSERT INTO replacement_history (product_id, record) VALUES (?, ?)",
                          (product_id, json.dumps(record, ensure_ascii=False)))
        self.conn.commit()

    def price_history(self, product_id: str):
        rows = self.conn.execute(
            "SELECT record FROM price_history WHERE product_id = ? ORDER BY seq", (product_id,)).fetchall()
        return [json.loads(r[0]) for r in rows]

    # ── §5 비교 후보 캐시 — 전체 웹을 6시간마다 재발견하지 않는다 ──
    def cache_put(self, cache_key: str, data: dict, now_iso: str):
        self.conn.execute("INSERT OR REPLACE INTO competitor_cache (cache_key, data, updated_at) VALUES (?, ?, ?)",
                          (cache_key, json.dumps(data, ensure_ascii=False), now_iso))
        self.conn.commit()

    def cache_get(self, cache_key: str) -> Optional[dict]:
        row = self.conn.execute("SELECT data, updated_at FROM competitor_cache WHERE cache_key = ?",
                                (cache_key,)).fetchone()
        if not row:
            return None
        d = json.loads(row[0])
        d["cached_updated_at"] = row[1]
        return d
