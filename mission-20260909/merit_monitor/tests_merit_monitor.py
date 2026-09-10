#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""N1 MERIT MONITOR 단위 시험 (미션 §48·§49·§50·§51·§66)

실행: python -m merit_monitor.tests_merit_monitor   (mission-20260909/ 에서)
커버: §49 경제 케이스 1–4 · §50 가격 수학(배송·PG·반품준비금·반올림·부가세·
       마크업/총마진/기여마진 구별) · §12 클램프 · §15 하한 · §16 가격대 하한 ·
       §17 최대 인하 가드 · §7/§8 유사도 게이트(텍스트 전용 기각) · §21/§66 결정론 승인 ·
       §23 억제 · §40 PENDING 무변경 · §51 반올림 후 하한 재검사.
"""
import unittest
from datetime import datetime, timedelta

from merit_monitor import config, economics, price_policy, similarity
from merit_monitor import approval as appr

# §50 — TEST 비용 가정 (명시 선언; 운영 단정 아님)
COSTS = dict(SELLER_SHIPPING_COST_KRW=2600, PG_VARIABLE_RATE=0.035,
             PG_FIXED_FEE_KRW=100, RETURN_RESERVE_RATE=0.02, OTHER_VARIABLE_COST_KRW=300)


def with_costs(fn):
    def wrapper(*args, **kw):
        saved = {k: getattr(config, k) for k in COSTS}
        for k, v in COSTS.items():
            setattr(config, k, v)
        try:
            return fn(*args, **kw)
        finally:
            for k, v in saved.items():
                setattr(config, k, v)
    wrapper.__name__ = fn.__name__
    return wrapper


def comp(price, shipping, score=97, basis="VISION"):
    return similarity.Comparable("T", "X", "u", price, shipping, True, score, score, basis, "e", "t")


def verdict(price, cost, c):
    return price_policy.evaluate_price("P1", price, cost, c)


class TestEconomics(unittest.TestCase):
    @with_costs
    def test_contribution_math(self):
        """§50 — 순매출(부가세 분리)→기여이익 체인 수학."""
        price, cost = 39800, 12000
        c = economics.contribution(price, cost)
        net = price / 1.1
        expect = net - cost - 2600 - net * 0.035 - 100 - net * 0.02 - 300
        self.assertAlmostEqual(c.net_revenue, net, places=6)
        self.assertAlmostEqual(c.contribution, expect, places=6)
        self.assertAlmostEqual(c.margin_rate, expect / net, places=9)

    @with_costs
    def test_gross_margin_is_not_contribution(self):
        """§50·§14 — 총마진(price-cost)과 기여마진은 다르다. 혼용 금지."""
        price, cost = 30000, 12000
        c = economics.contribution(price, cost)
        gross = price - cost
        self.assertLess(c.contribution, gross * 0.9)  # 변동비 반영으로 유의미하게 작다

    def test_incomplete_cost_data(self):
        """§14 — 미설정 비용은 0이 아니라 ECONOMIC_DATA_INCOMPLETE."""
        self.assertIsNone(config.PG_VARIABLE_RATE)
        c = economics.contribution(20000, 8000)
        self.assertTrue(c.economic_data_incomplete)
        self.assertIn("pg_variable", c.missing)

    @with_costs
    def test_price_band_floor(self):
        """§16 — 플래그 활성 시 가격대별 하한 적용."""
        saved = config.PRICE_BAND_FLOOR_ENABLED
        try:
            config.PRICE_BAND_FLOOR_ENABLED = True
            self.assertEqual(economics.min_absolute_floor(18000), 5000)
            self.assertEqual(economics.min_absolute_floor(45000), 8000)
            self.assertEqual(economics.min_absolute_floor(150000), 12000)
        finally:
            config.PRICE_BAND_FLOOR_ENABLED = saved
        self.assertEqual(economics.min_absolute_floor(150000), 5000)  # 비활성 기본


class TestMarginCases(unittest.TestCase):
    """§49 — 경제 케이스 1–4."""

    @with_costs
    def test_case1_low_price_absolute_floor_blocks(self):
        # 15,000원 품목, 목표가 13,000: 30% 마진은 통과해도 절대 기여 < 5,000 → 인하 불가
        v = verdict(15000, 3000, comp(14000, 0, 98))
        if v.action == "PRICE_ADJUSTMENT_CANDIDATE":
            after = economics.contribution(v.target_n1_price, 3000)
            self.assertLess(after.contribution, 5000)  # 결코 이런 결과가 나오면 안 된다
            self.fail("CASE1 위반 — 절대 하한 미달 인하가 후보로 승격됨")
        self.assertIn(v.action, ("REPLACEMENT_CANDIDATE", "COMPETITIVE"))

    @with_costs
    def test_case2_adjustment_candidate(self):
        # 39,800원, 원가 12,000 vs 경쟁 37,500+0 — 인하 ~2,900원(7.3%) ≤ 10% 가드, 하한 충족
        v = verdict(39800, 12000, comp(37500, 0, 97))
        self.assertEqual(v.action, "PRICE_ADJUSTMENT_CANDIDATE")
        self.assertLessEqual(v.discount_won, 39800 * 0.10)  # §17 가드 내
        after = economics.contribution(v.target_n1_price, 12000)
        ok, reasons = economics.floors_ok(after)
        self.assertTrue(ok, reasons)
        self.assertGreaterEqual(v.discount_won, 700)  # §12 최소 우위

    @with_costs
    def test_case3_target_breaks_margin(self):
        # 목표가가 30% 미달이 되는 구조 → REPLACEMENT_CANDIDATE
        v = verdict(20000, 15500, comp(12900, 0, 98))
        self.assertEqual(v.action, "REPLACEMENT_CANDIDATE")
        after = economics.contribution(v.target_n1_price, 15500)
        self.assertLess(after.margin_rate, 0.30)

    @with_costs
    def test_case4_max_reduction_guard(self):
        # 마진은 넉넉하나 필요 인하 > 10% → 교체 검토 우선 (§17)
        v = verdict(30000, 5000, comp(20000, 0, 100))
        self.assertEqual(v.action, "REPLACEMENT_CANDIDATE")
        self.assertIn("§17", " ".join(v.reasons))


class TestPolicyGuards(unittest.TestCase):
    def test_advantage_clamp(self):
        """§12 — 4% 클램프(700, 3,000)."""
        self.assertEqual(price_policy.target_advantage_won(15000), 700)
        self.assertEqual(price_policy.target_advantage_won(30000), 1200)
        self.assertEqual(price_policy.target_advantage_won(50000), 2000)
        self.assertEqual(price_policy.target_advantage_won(90000), 3000)

    def test_rounding(self):
        """§51 — 100원 단위 내림."""
        self.assertEqual(price_policy.round_customer_price(38473), 38400)
        self.assertEqual(price_policy.round_customer_price(38500), 38500)

    @with_costs
    def test_rounding_then_floor_recheck(self):
        """§51 — 반올림 후 하한 재검사가 evaluate_price 안에서 이뤄진다(내림 후 하한 재통과)."""
        v = verdict(39800, 12000, comp(37500, 0, 97))
        after = economics.contribution(v.target_n1_price, 12000)
        ok, _ = economics.floors_ok(after)
        self.assertTrue(ok)

    def test_competitive_no_action(self):
        """§19A — 이미 우위면 무행동."""
        v = verdict(39800, 12000, comp(43000, 2500, 98))
        self.assertEqual(v.action, "COMPETITIVE")

    def test_effective_price_includes_shipping(self):
        """§10 — 실효 도착가 = 품목가 + 필수 배송비."""
        self.assertEqual(similarity.effective_price(15000, 2500), 17500)


class TestSimilarityGate(unittest.TestCase):
    def test_text_only_can_never_eligible(self):
        """§6 — 텍스트 유사도만으로는 결코 >=90 성립 불가."""
        c = comp(10000, 0, 99, basis="TEXT_ONLY")
        self.assertIsNone(similarity.final_similarity_score(c))
        self.assertEqual(similarity.classify(c), "NOT_COMPARABLE")
        elig, _, _ = similarity.action_eligible(c)
        self.assertFalse(elig)

    def test_below_80_not_comparable(self):
        self.assertEqual(similarity.classify(comp(0, 0, 70)), "NOT_COMPARABLE")

    def test_80_89_not_eligible(self):
        """§7 — 80–89는 유사하지만 행동 불가."""
        self.assertEqual(similarity.classify(comp(0, 0, 85)), "SIMILAR_NOT_ELIGIBLE")
        elig, _, _ = similarity.action_eligible(comp(0, 0, 85))
        self.assertFalse(elig)

    def test_90_95_requires_corroboration(self):
        """§8 — 90–95 단일 비교는 불충분, 이중 증거 필요."""
        c = comp(0, 0, 93)
        elig0, _, r0 = similarity.action_eligible(c, corroborations=0)
        self.assertFalse(elig0)
        elig1, _, _ = similarity.action_eligible(c, corroborations=1)
        self.assertTrue(elig1)

    def test_96_plus_single_strong_ok(self):
        """§8 — 검증 동일(>=96)은 단일 강한 비교로 승인 요청 가능."""
        elig, tier, _ = similarity.action_eligible(comp(0, 0, 97), corroborations=0)
        self.assertTrue(elig)
        self.assertEqual(tier, "NEAR_IDENTICAL")


class TestDeterministicApprovals(unittest.TestCase):
    """§21·§23·§40·§66 — 결정론 승인 매핑."""

    def test_request_id_deterministic_and_evidence_bound(self):
        a = appr.make_request_id("c1", "P1", "PRICE_ADJUSTMENT", "ev1")
        b = appr.make_request_id("c1", "P1", "PRICE_ADJUSTMENT", "ev1")
        c = appr.make_request_id("c1", "P1", "PRICE_ADJUSTMENT", "ev2")
        self.assertEqual(a, b)
        self.assertNotEqual(a, c)  # 증거가 바뀌면 새 요청

    def test_callback_roundtrip_exact_request(self):
        """§21 — O/X는 정확히 그 요청을 해석한다. 최근 메시지 휴리스틱 없음."""
        rid = appr.make_request_id("c1", "P1", "PRICE_ADJUSTMENT", "ev1")
        decision, parsed_rid = appr.parse_callback(appr.callback_data(rid, "O"))
        self.assertEqual((decision, parsed_rid), ("O", rid))
        self.assertIsNone(appr.parse_callback("n1ret:approve:abc"))   # 타 도메인 콜백 무시
        self.assertIsNone(appr.parse_callback("n1merit:Y:abc"))       # 비정의 응답 무시
        self.assertIsNone(appr.parse_callback("garbage"))

    def test_store_o_then_x_flow_and_suppression(self):
        store = appr.ApprovalStore(":memory:", ":memory:")
        req = appr.build_request("c1", "P1", "PRICE_ADJUSTMENT", 35000, "ev1")
        stored, should_send, _ = store.upsert(req)
        self.assertTrue(should_send)
        again, should_send2, why2 = store.upsert(req)
        self.assertFalse(should_send2)                      # §40 중복 스팸 금지
        self.assertEqual(why2, "ALREADY_PENDING — 중복 요청 금지 (§40)")
        store.attach_message(req.approval_request_id, 4242)
        resolved = store.resolve(appr.callback_data(req.approval_request_id, "X"))
        self.assertEqual(resolved["status"], "DECLINED")
        self.assertEqual(resolved["telegram_message_id"], 4242)
        # X 후 억제 기간 내 재요청 거부 (§23)
        _, should_send3, why3 = store.upsert(req)
        self.assertFalse(should_send3)
        self.assertIn("SUPPRESSED", why3)
        # 억제 해제 시점 이후(강제 과거화) 재요청 허용
        r = store._get(req.approval_request_id)
        r["suppression_until"] = (datetime.fromisoformat(r["suppression_until"]) - timedelta(hours=13)).isoformat()
        store._put(r)
        _, should_send4, _ = store.upsert(req)
        self.assertTrue(should_send4)

    def test_pending_never_authorizes_mutation(self):
        store = appr.ApprovalStore(":memory:", ":memory:")
        self.assertFalse(store.pending_mutations_allowed())

    def test_resolved_is_idempotent(self):
        store = appr.ApprovalStore(":memory:", ":memory:")
        req = appr.build_request("c1", "P1", "PRICE_ADJUSTMENT", 35000, "ev1")
        store.upsert(req)
        store.resolve(appr.callback_data(req.approval_request_id, "O"))
        again = store.resolve(appr.callback_data(req.approval_request_id, "X"))
        self.assertEqual(again["status"], "APPROVED")  # 이중 응답이 상태를 뒤집지 않는다


if __name__ == "__main__":
    unittest.main(verbosity=2)
